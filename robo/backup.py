"""Cópia de segurança do banco por e-mail (workflow backup-email.yml).

1. Lê todas as tabelas do banco (Supabase) com a chave de administração.
2. Monta uma planilha Excel (uma aba por tabela) e um arquivo JSON completo (serve para restaurar).
3. Compacta os dois num .zip com senha (AES-256) e envia por e-mail (Gmail).
Não imprime dados no log (o log do GitHub é público) e não guarda o arquivo no GitHub.

Segredos usados: SUPABASE_SERVICE_KEY, BACKUP_EMAIL, BACKUP_GMAIL_SENHA_APP, BACKUP_ZIP_SENHA.
"""
import io, json, os, re, smtplib, ssl, sys
from datetime import datetime, timezone, timedelta
from email.message import EmailMessage
import httpx
import pyzipper
from openpyxl import Workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE

LIMITE_ANEXO = 24 * 1024 * 1024  # o Gmail aceita anexos de até 25 MB
BRT = timezone(timedelta(hours=-3))


def url_supabase():
    """Endereço do banco de produção, lido do próprio app-base.js do repositório."""
    if os.environ.get("BACKUP_SUPABASE_URL"):
        return os.environ["BACKUP_SUPABASE_URL"]
    txt = open(os.path.join(os.path.dirname(__file__), "..", "app-base.js"), encoding="utf-8").read()
    return re.search(r"const SUPABASE_URL = AMB_TESTE \? '([^']+)' : '([^']+)'", txt).group(2)


def ler_banco(url, chave):
    # chave antiga (service_role, um JWT "eyJ...") vai também no Authorization; a nova ("sb_secret_...") só no apikey
    h = {"apikey": chave, **({"Authorization": "Bearer " + chave} if chave.startswith("eyJ") else {})}
    with httpx.Client(timeout=120, headers=h) as cli:
        spec = cli.get(url + "/rest/v1/", headers={"Accept": "application/openapi+json"})
        spec.raise_for_status()
        defs = spec.json().get("definitions", {})
        tabelas = sorted(p.strip("/") for p in spec.json().get("paths", {}) if p != "/" and not p.startswith("/rpc/"))
        dados = {}
        for t in tabelas:
            cols = defs.get(t, {}).get("properties", {})
            ordem = "id" if "id" in cols else next(iter(cols), None)
            linhas, ini = [], 0
            while True:
                params = {"select": "*"}
                if ordem:
                    params["order"] = ordem
                r = cli.get(f"{url}/rest/v1/{t}", params=params, headers={"Range-Unit": "items", "Range": f"{ini}-{ini + 999}"})
                if r.status_code == 416:  # pediu além do fim
                    break
                r.raise_for_status()
                lote = r.json()
                linhas += lote
                if len(lote) < 1000:
                    break
                ini += 1000
            dados[t] = linhas
    return dados


def celula(v):
    if isinstance(v, (dict, list)):
        v = json.dumps(v, ensure_ascii=False)
    if isinstance(v, str):
        v = ILLEGAL_CHARACTERS_RE.sub("", v)[:32000]  # limite de texto de uma célula do Excel
    return v


def montar_excel(dados):
    wb = Workbook()
    wb.remove(wb.active)
    for t, linhas in dados.items():
        ws = wb.create_sheet(t[:31])
        cols = []
        for l in linhas:
            for k in l:
                if k not in cols:
                    cols.append(k)
        ws.append(cols or ["(tabela vazia)"])
        for l in linhas:
            ws.append([celula(l.get(c)) for c in cols])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def montar_zip(dados, senha, data):
    buf = io.BytesIO()
    with pyzipper.AESZipFile(buf, "w", compression=pyzipper.ZIP_DEFLATED, encryption=pyzipper.WZ_AES) as z:
        z.setpassword(senha.encode())
        z.writestr(f"copia-sistema-{data}.xlsx", montar_excel(dados))
        z.writestr(f"copia-sistema-{data}.json", json.dumps(dados, ensure_ascii=False, indent=1, default=str))
    return buf.getvalue()


def enviar(email, senha_app, assunto, texto, anexo=None, nome=None):
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = email, email, assunto
    msg.set_content(texto)
    if anexo:
        msg.add_attachment(anexo, maintype="application", subtype="zip", filename=nome)
    host, porta = os.environ.get("BACKUP_SMTP_HOST", "smtp.gmail.com"), int(os.environ.get("BACKUP_SMTP_PORTA", "465"))
    if porta == 465:
        with smtplib.SMTP_SSL(host, porta, context=ssl.create_default_context()) as s:
            s.login(email, senha_app)
            s.send_message(msg)
    else:  # só para teste local
        with smtplib.SMTP(host, porta) as s:
            s.send_message(msg)


def main():
    faltam = [k for k in ("SUPABASE_SERVICE_KEY", "BACKUP_EMAIL", "BACKUP_GMAIL_SENHA_APP", "BACKUP_ZIP_SENHA") if not os.environ.get(k)]
    if faltam:
        sys.exit("Faltam segredos no GitHub: " + ", ".join(faltam))
    email, senha_app = os.environ["BACKUP_EMAIL"].strip(), os.environ["BACKUP_GMAIL_SENHA_APP"].replace(" ", "")
    agora = datetime.now(BRT)
    data = agora.strftime("%Y-%m-%d")
    dados = ler_banco(url_supabase(), os.environ["SUPABASE_SERVICE_KEY"].strip())
    resumo = "\n".join(f"  {t}: {len(l)} registro(s)" for t, l in dados.items())
    arq = montar_zip(dados, os.environ["BACKUP_ZIP_SENHA"], data)
    nome = f"copia-sistema-{data}.zip"
    rodape = ("\n\nO arquivo .zip tem senha (criptografia AES-256). Para abrir use o 7-Zip (Windows) ou o Keka (Mac); "
              "o descompactador padrão do Windows não abre esse tipo de senha.\n"
              "Dentro há a planilha Excel (uma aba por tabela) e o arquivo .json completo, que serve para restaurar o banco.\n"
              "Documentos e PDFs guardados no sistema não vão no e-mail; continuam no Supabase.")
    if len(arq) > LIMITE_ANEXO:
        enviar(email, senha_app, f"⚠ Cópia do sistema {agora:%d/%m/%Y}: grande demais para o e-mail",
               f"A cópia de hoje ficou com {len(arq) / 1048576:.1f} MB, acima do limite de anexo do Gmail. "
               "Ela não foi enviada. É hora de mudar a forma de guardar as cópias.\n\nTabelas:\n" + resumo)
        print("Cópia grande demais para o e-mail; aviso enviado.")
        return
    enviar(email, senha_app, f"Cópia de segurança do sistema · {agora:%d/%m/%Y}",
           f"Cópia de segurança automática do banco de dados do sistema, feita em {agora:%d/%m/%Y às %H:%M}.\n\nTabelas:\n{resumo}{rodape}",
           arq, nome)
    print(f"Cópia enviada: {len(dados)} tabela(s), {len(arq) / 1048576:.2f} MB.")


if __name__ == "__main__":
    main()
