"""Emissão de NFS-e no Sistema Nacional (Sefin Nacional) com o certificado A1 do escritório.

Roda no GitHub Actions (OpenSSL), porque a Sefin pede o certificado de um jeito que o servidor
do sistema (Supabase/Deno) não suporta. Lê tudo de variáveis de ambiente; nunca imprime o
certificado nem a senha.

Variáveis:
  NFSE_PFX_B64, NFSE_PFX_SENHA   certificado A1 (segredos do GitHub)
  NFSE_AMBIENTE                  'restrita' (testes do governo, nota sem valor) ou 'producao'
  NFSE_SERIE, NFSE_NDPS          série e número da DPS (sequência própria do sistema)
  NFSE_VALOR, NFSE_DESCRICAO     valor do serviço e texto da descrição
  NFSE_TOMA_DOC, NFSE_TOMA_NOME  CPF/CNPJ e nome do tomador (opcionais)
  NFSE_COMPETENCIA               AAAA-MM-DD (opcional; padrão: hoje)
  NFSE_PTOTTRIBSN                % aproximado de tributos do Simples (alíquota efetiva)
Saída: JSON em stdout e no arquivo indicado por NFSE_SAIDA (se houver).
"""
import base64, gzip, json, os, re, sys, tempfile
from datetime import datetime, timedelta, timezone
from decimal import Decimal

import httpx
from cryptography import x509
from cryptography.hazmat.primitives.serialization import Encoding, NoEncryption, PrivateFormat, pkcs12
from lxml import etree
from signxml import XMLSigner, methods, namespaces

NS = "http://www.sped.fazenda.gov.br/nfse"
URLS = {"restrita": "https://sefin.producaorestrita.nfse.gov.br/SefinNacional",
        "producao": "https://sefin.nfse.gov.br/SefinNacional"}
COD_MUN = "3169703"          # Turmalina/MG (código IBGE): local do prestador e da prestação
C_TRIB_NAC = "171401"        # 17.14.01 Advocacia
VER_APLIC = "FinancasBB-1.0"


def env(nome, padrao=None):
    v = os.environ.get(nome)
    return v if v not in (None, "") else padrao


def carregar_certificado():
    pfx = base64.b64decode("".join(env("NFSE_PFX_B64", "").split()))
    chave, cert, extras = pkcs12.load_key_and_certificates(pfx, env("NFSE_PFX_SENHA", "").encode())
    cn = cert.subject.get_attributes_for_oid(x509.NameOID.COMMON_NAME)[0].value
    cnpj = re.sub(r"\D", "", cn.split(":")[-1])
    if len(cnpj) != 14:
        raise SystemExit("Não achei o CNPJ no certificado.")
    return chave, cert, list(extras or []), cnpj


def sub(pai, tag, texto=None):
    el = etree.SubElement(pai, f"{{{NS}}}{tag}")
    if texto is not None:
        el.text = str(texto)
    return el


def montar_dps(cnpj, amb):
    serie = str(int(env("NFSE_SERIE", "1")))
    ndps = str(int(env("NFSE_NDPS")))
    valor = Decimal(env("NFSE_VALOR")).quantize(Decimal("0.01"))
    descricao = env("NFSE_DESCRICAO").strip()[:2000]
    agora = datetime.now(timezone(timedelta(hours=-3))) - timedelta(minutes=1)
    compet = env("NFSE_COMPETENCIA", agora.strftime("%Y-%m-%d"))
    id_dps = "DPS" + COD_MUN + "2" + cnpj + serie.zfill(5) + ndps.zfill(15)

    raiz = etree.Element(f"{{{NS}}}DPS", nsmap={None: NS}, versao="1.01")
    inf = sub(raiz, "infDPS"); inf.set("Id", id_dps)
    sub(inf, "tpAmb", "2" if amb == "restrita" else "1")
    sub(inf, "dhEmi", agora.strftime("%Y-%m-%dT%H:%M:%S-03:00"))
    sub(inf, "verAplic", VER_APLIC)
    sub(inf, "serie", serie)
    sub(inf, "nDPS", ndps)
    sub(inf, "dCompet", compet)
    sub(inf, "tpEmit", "1")
    if amb == "restrita":           # leiaute novo (NT 009), já exigido na produção restrita
        sub(inf, "finNFSe", "0")    # finalidade: NFS-e regular
    sub(inf, "cLocEmi", COD_MUN)

    prest = sub(inf, "prest")
    sub(prest, "CNPJ", cnpj)
    reg = sub(prest, "regTrib")
    sub(reg, "opSimpNac", "3")      # optante do Simples Nacional, ME/EPP
    sub(reg, "regApTribSN", "1")    # tributos federais e municipal apurados pelo SN
    sub(reg, "regEspTrib", "0")     # nenhum regime especial

    doc = re.sub(r"\D", "", env("NFSE_TOMA_DOC", ""))
    nome = (env("NFSE_TOMA_NOME", "") or "").strip()
    if doc and nome:
        toma = sub(inf, "toma")
        sub(toma, "CPF" if len(doc) == 11 else "CNPJ", doc)
        sub(toma, "xNome", nome[:300])
    if amb == "restrita":
        sub(inf, "indDest", "0")    # destinatário é o próprio tomador

    serv = sub(inf, "serv")
    loc = sub(serv, "locPrest"); sub(loc, "cLocPrestacao", COD_MUN)
    cs = sub(serv, "cServ"); sub(cs, "cTribNac", C_TRIB_NAC); sub(cs, "xDescServ", descricao)

    val = sub(inf, "valores")
    vsp = sub(val, "vServPrest"); sub(vsp, "vServ", f"{valor:.2f}")
    trib = sub(val, "trib")
    tm = sub(trib, "tribMun"); sub(tm, "tribISSQN", "1"); sub(tm, "tpRetISSQN", "1")
    # ME/EPP do Simples: informa o percentual aproximado de tributos do Simples (alíquota efetiva do DAS)
    tt = sub(trib, "totTrib"); sub(tt, "pTotTribSN", f"{Decimal(env('NFSE_PTOTTRIBSN', '2.00')):.2f}")
    return raiz, id_dps


def assinar(raiz, id_dps, chave, cert):
    signer = XMLSigner(method=methods.enveloped, signature_algorithm="rsa-sha256", digest_algorithm="sha256",
                       c14n_algorithm="http://www.w3.org/2001/10/xml-exc-c14n#WithComments")
    signer.namespaces = {None: namespaces.ds}
    pem = cert.public_bytes(Encoding.PEM).decode()
    assinado = signer.sign(raiz, key=chave, cert=pem, reference_uri="#" + id_dps)
    return etree.tostring(assinado, encoding="utf-8", xml_declaration=True)


def _cliente(chave, cert, extras, d):
    cpath, kpath = os.path.join(d, "c.pem"), os.path.join(d, "k.pem")
    with open(cpath, "wb") as f:
        f.write(cert.public_bytes(Encoding.PEM) + b"".join(c.public_bytes(Encoding.PEM) for c in extras))
    with open(kpath, "wb") as f:
        f.write(chave.private_bytes(Encoding.PEM, PrivateFormat.PKCS8, NoEncryption()))
    return httpx.Client(cert=(cpath, kpath), timeout=90, http2=False)


def _json(r):
    try:
        return r.json()
    except Exception:
        return {"texto": r.text[:1000]}


def _ler_nfse(j):
    nx = gzip.decompress(base64.b64decode(j["nfseXmlGZipB64"])).decode("utf-8")
    m = re.search(r"<nNFSe>(\d+)</nNFSe>", nx)
    return nx, (m.group(1) if m else None)


def processar():
    """Monta, assina e envia a DPS. Devolve dict com ok, numero, chave, nfse_xml ou erro."""
    amb = env("NFSE_AMBIENTE", "restrita")
    chave, cert, extras, cnpj = carregar_certificado()
    raiz, id_dps = montar_dps(cnpj, amb)
    xml = assinar(raiz, id_dps, chave, cert)
    out = {"ambiente": amb, "idDps": id_dps}
    with tempfile.TemporaryDirectory() as d, _cliente(chave, cert, extras, d) as cli:
        corpo = {"dpsXmlGZipB64": base64.b64encode(gzip.compress(xml)).decode()}
        r = cli.post(URLS[amb] + "/nfse", json=corpo)
        j = _json(r)
        out["http"] = r.status_code
        if isinstance(j, dict) and j.get("nfseXmlGZipB64"):
            nx, num = _ler_nfse(j)
            out.update({"ok": True, "chave": j.get("chaveAcesso"), "numero": num, "nfse_xml": nx})
            return out
        # a DPS pode já ter virado nota (ex.: resposta perdida numa tentativa anterior): consulta pelo Id
        try:
            r2 = cli.get(URLS[amb] + "/dps/" + id_dps)
            ch = _json(r2).get("chaveAcesso") if r2.status_code == 200 else None
            if ch:
                r3 = cli.get(URLS[amb] + "/nfse/" + ch)
                j3 = _json(r3)
                if j3.get("nfseXmlGZipB64"):
                    nx, num = _ler_nfse(j3)
                    out.update({"ok": True, "chave": ch, "numero": num, "nfse_xml": nx, "recuperada": True})
                    return out
        except Exception:
            pass
    erros = j.get("erros") if isinstance(j, dict) else None
    txt = "; ".join(f"{e.get('Codigo') or e.get('codigo')}: {e.get('Descricao') or e.get('descricao')}" + (f" ({e.get('Complemento')})" if e.get('Complemento') else "") for e in (erros or []))
    out.update({"ok": False, "erro": txt or json.dumps(j, ensure_ascii=False)[:1500]})
    return out


def main():
    out = processar()
    resumo = {k: v for k, v in out.items() if k != "nfse_xml"}
    txt = json.dumps(resumo, ensure_ascii=False, indent=1)
    print(txt)
    if env("NFSE_SAIDA"):
        with open(env("NFSE_SAIDA"), "w", encoding="utf-8") as f:
            f.write(txt)
    return 0 if out.get("ok") else 1


if __name__ == "__main__":
    sys.exit(main())
