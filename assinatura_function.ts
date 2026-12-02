// Barbosa e Biondi Advogados · assinatura eletrônica própria
// Função pública: o signatário só acessa o próprio documento pelo token do link exclusivo.
import { createClient } from "npm:@supabase/supabase-js@2";
import { PDFDocument, StandardFonts, rgb, degrees } from "npm:pdf-lib@1.17.1";

const URL_SB = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(URL_SB, SERVICE);
const BUCKET = "assinaturas";
const SITE = "https://advmarcosjus-blip.github.io/sistema-bb/";
const ESCRITORIO = "Barbosa e Biondi Advogados";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const so = (s: string) => (s || "").replace(/\D/g, "");
const quando = (d: Date) => d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "medium" }) + " (horário de Brasília)";
const seguro = (s: string) => (s || "").normalize("NFC").replace(/[^\x20-\x7E\xA0-\xFF–—‘’“”•…]/g, "?");
const cpfFmt = (c: string) => { const d = so(c); return d.length === 11 ? `${d.slice(0,3)}.${d.slice(3,6)}.${d.slice(6,9)}-${d.slice(9)}` : c; };
async function sha256(buf: Uint8Array) {
  const h = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function ipDe(req: Request) {
  return (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || req.headers.get("cf-connecting-ip") || "não identificado";
}
async function urlAssinada(path: string, seg = 1800) {
  const { data } = await admin.storage.from(BUCKET).createSignedUrl(path, seg);
  return data?.signedUrl || null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const body = await req.json();
    const acao = body.acao;
    const ip = ipDe(req), ua = (req.headers.get("user-agent") || "").slice(0, 300);

    // ---------- verificação pública (código impresso no documento) ----------
    if (acao === "verificar") {
      const codigo = String(body.codigo || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (!codigo) return json({ erro: "Informe o código." }, 400);
      const { data: a } = await admin.from("assinaturas").select("titulo,status,signatario_nome,assinado_em,hash_original,hash_assinado").eq("codigo", codigo).maybeSingle();
      if (!a) return json({ encontrado: false });
      const hash = String(body.hash || "").toLowerCase();
      return json({
        encontrado: true, titulo: a.titulo, status: a.status, signatario: a.signatario_nome, assinado_em: a.assinado_em,
        hash_assinado: a.hash_assinado, confere: hash ? hash === a.hash_assinado : null, e_original: hash ? hash === a.hash_original : null,
      });
    }

    const token = String(body.token || "");
    if (token.length < 30) return json({ erro: "Link inválido." }, 400);
    const { data: a } = await admin.from("assinaturas").select("*").eq("token", token).maybeSingle();
    if (!a) return json({ erro: "Link inválido ou já removido." }, 404);
    const expirado = a.status === "pendente" && new Date(a.expira_em) < new Date();
    const eventos = Array.isArray(a.eventos) ? a.eventos : [];

    // ---------- abrir o documento ----------
    if (acao === "abrir") {
      const ult = eventos[eventos.length - 1];
      if (a.status === "pendente" && !(ult && ult.e === "visualizou" && ult.ip === ip && Date.now() - new Date(ult.t).getTime() < 10 * 60 * 1000)) {
        eventos.push({ t: new Date().toISOString(), e: "visualizou", ip, ua });
        await admin.from("assinaturas").update({ eventos }).eq("id", a.id);
      }
      return json({
        titulo: a.titulo, status: expirado ? "expirado" : a.status, signatario: a.signatario_nome, escritorio: ESCRITORIO,
        pede_cpf: !!a.signatario_cpf, pede_nasc: !!a.signatario_nasc, ancora: a.ancora || a.signatario_nome, codigo: a.codigo,
        assinado_em: a.assinado_em,
        pdf: await urlAssinada(a.status === "assinado" && a.arquivo_assinado ? a.arquivo_assinado : a.arquivo_original),
      });
    }

    // ---------- assinar ----------
    if (acao === "assinar") {
      if (a.status !== "pendente") return json({ erro: a.status === "assinado" ? "Este documento já foi assinado." : "Esta solicitação foi cancelada." }, 409);
      if (expirado) return json({ erro: "Este link expirou. Peça um novo ao escritório." }, 410);
      if (a.tentativas >= 5) return json({ erro: "Número de tentativas excedido. Fale com o escritório." }, 429);
      if (!body.aceite) return json({ erro: "É preciso concordar com a assinatura eletrônica." }, 400);
      const nome = String(body.nome || "").trim().replace(/\s+/g, " ");
      const falha = async (msg: string) => {
        eventos.push({ t: new Date().toISOString(), e: "tentativa_recusada", motivo: msg, ip, ua });
        await admin.from("assinaturas").update({ eventos, tentativas: a.tentativas + 1 }).eq("id", a.id);
        return json({ erro: msg }, 400);
      };
      if (nome.split(" ").length < 2) return falha("Digite seu nome completo.");
      if (a.signatario_cpf && so(body.cpf) !== so(a.signatario_cpf)) return falha("O CPF não confere com o cadastro do escritório.");
      if (a.signatario_nasc && String(body.nasc || "") !== String(a.signatario_nasc)) return falha("A data de nascimento não confere com o cadastro do escritório.");
      const img = String(body.imagem || "");
      if (!img.startsWith("data:image/png;base64,") || img.length > 600000) return json({ erro: "Desenhe sua assinatura." }, 400);
      const png = Uint8Array.from(atob(img.split(",")[1]), (c) => c.charCodeAt(0));

      const { data: orig, error: eDl } = await admin.storage.from(BUCKET).download(a.arquivo_original);
      if (eDl || !orig) return json({ erro: "Não foi possível abrir o documento original." }, 500);
      const origBytes = new Uint8Array(await orig.arrayBuffer());
      if ((await sha256(origBytes)) !== a.hash_original) return json({ erro: "O documento original foi alterado. Fale com o escritório." }, 409);

      const agora = new Date();
      const pdf = await PDFDocument.load(origBytes);
      const f = await pdf.embedFont(StandardFonts.Helvetica), fb = await pdf.embedFont(StandardFonts.HelveticaBold);
      const im = await pdf.embedPng(png);
      const paginas = pdf.getPages();

      // assinatura desenhada sobre o espaço acima do nome, nos blocos de assinatura encontrados pela página do signatário
      const pos = Array.isArray(body.posicoes) ? body.posicoes.slice(0, 20) : [];
      for (const p of pos) {
        const pg = paginas[Number(p.page)]; if (!pg) continue;
        const larg = Math.min(170, Math.max(90, Number(p.w) * 1.15 || 140));
        const alt = Math.min(48, larg * im.height / im.width);
        const w2 = alt * im.width / im.height;
        const cx = Number(p.x) + Number(p.w) / 2;
        pg.drawImage(im, { x: cx - w2 / 2, y: Number(p.y) + Number(p.h) + 2, width: w2, height: alt });
      }
      // carimbo lateral em todas as páginas
      const carimbo = seguro(`Assinado eletronicamente por ${nome} em ${agora.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })} · Código ${a.codigo} · Verifique em ${SITE}verificar.html`);
      for (const pg of paginas) {
        const { width } = pg.getSize();
        pg.drawText(carimbo, { x: width - 14, y: 40, size: 6.5, font: f, color: rgb(0.45, 0.45, 0.45), rotate: degrees(90) });
      }

      // página de registro (trilha de auditoria)
      const geo = body.geo && typeof body.geo.lat === "number" ? `${body.geo.lat.toFixed(5)}, ${body.geo.lon.toFixed(5)} (precisão ~${Math.round(body.geo.acc || 0)} m)` : "não autorizada pelo signatário";
      const fatores = ["Link exclusivo e pessoal enviado ao signatário", a.signatario_cpf ? "Confirmação do CPF" : "", a.signatario_nasc ? "Confirmação da data de nascimento" : "", "Nome completo digitado", "Assinatura desenhada na tela", "Aceite expresso dos termos"].filter(Boolean);
      eventos.push({ t: agora.toISOString(), e: "assinou", ip, ua });
      const nomeEv: Record<string, string> = { criado: "Documento enviado para assinatura", visualizou: "Documento aberto pelo signatário", tentativa_recusada: "Tentativa recusada", assinou: "Documento assinado", cancelado: "Solicitação cancelada" };

      let pg = pdf.addPage([595.28, 841.89]);
      let y = 790; const M = 50, W = 595.28 - 2 * M;
      const linha = (t: string, o: { b?: boolean; s?: number; c?: number } = {}) => {
        const s = o.s || 9.5, fo = o.b ? fb : f; const palavras = seguro(t).split(" "); let l = "";
        const sai = (x: string) => { if (y < 60) { pg = pdf.addPage([595.28, 841.89]); y = 790; } pg.drawText(x, { x: M, y, size: s, font: fo, color: rgb(o.c ?? 0.1, o.c ?? 0.1, o.c ?? 0.1) }); y -= s + 4; };
        for (const w of palavras) { const t2 = l ? l + " " + w : w; if (fo.widthOfTextAtSize(t2, s) > W) { sai(l); l = w; } else l = t2; }
        if (l) sai(l);
      };
      const gap = (n = 8) => { y -= n; };
      linha("Registro de assinatura eletrônica", { b: true, s: 16 }); gap(4);
      linha(`${ESCRITORIO} · documento assinado eletronicamente, nos termos da MP 2.200-2/2001 (art. 10, § 2º) e da Lei 14.063/2020 (art. 4º, II).`, { s: 8.5, c: 0.35 }); gap(10);
      linha("Documento", { b: true, s: 11 });
      linha(`Título: ${a.titulo}`);
      linha(`Código de verificação: ${a.codigo}`);
      linha(`Páginas do documento original: ${paginas.length}`);
      linha(`SHA-256 do original: ${a.hash_original}`, { s: 8 });
      linha(`Verificação: ${SITE}verificar.html?c=${a.codigo}`, { s: 8.5 }); gap(10);
      linha("Signatário", { b: true, s: 11 });
      linha(`Nome informado: ${nome}`);
      if (a.signatario_cpf) linha(`CPF confirmado: ${cpfFmt(a.signatario_cpf)}`);
      if (a.signatario_contato) linha(`Contato: ${a.signatario_contato}`);
      linha(`Data e hora da assinatura: ${quando(agora)}`);
      linha(`Endereço IP: ${ip}`);
      linha(`Geolocalização: ${geo}`);
      linha(`Dispositivo: ${ua || "não identificado"}`, { s: 8 });
      linha(`Autenticação: ${fatores.join("; ")}.`);
      gap(4);
      const ah = 55, aw = Math.min(220, ah * im.width / im.height);
      if (y - ah < 60) { pg = pdf.addPage([595.28, 841.89]); y = 790; }
      pg.drawImage(im, { x: M, y: y - ah, width: aw, height: ah }); y -= ah + 6;
      pg.drawLine({ start: { x: M, y }, end: { x: M + 240, y }, thickness: 0.5, color: rgb(0.6, 0.6, 0.6) }); y -= 12;
      linha("Assinatura desenhada pelo signatário", { s: 8, c: 0.4 }); gap(10);
      linha("Histórico", { b: true, s: 11 });
      for (const ev of eventos) linha(`${quando(new Date(ev.t))} · ${nomeEv[ev.e] || ev.e}${ev.ip ? " · IP " + ev.ip : ""}${ev.motivo ? " · " + ev.motivo : ""}`, { s: 8.5 });
      gap(10);
      linha("O código SHA-256 do arquivo assinado fica registrado no sistema do escritório e pode ser conferido na página de verificação: qualquer alteração no arquivo muda esse código.", { s: 8, c: 0.4 });

      pdf.setTitle(seguro(a.titulo)); pdf.setProducer(ESCRITORIO); pdf.setModificationDate(agora);
      const final = await pdf.save();
      const hashFinal = await sha256(final);
      const caminho = a.arquivo_original.replace(/[^/]+$/, "assinado.pdf");
      const { error: eUp } = await admin.storage.from(BUCKET).upload(caminho, final, { contentType: "application/pdf", upsert: true });
      if (eUp) return json({ erro: "Falha ao salvar o documento assinado." }, 500);
      const evid = { nome_informado: nome, cpf_confirmado: !!a.signatario_cpf, nasc_confirmada: !!a.signatario_nasc, ip, ua, geo: body.geo || null, posicoes: pos.length, tela: body.tela || null };
      await admin.from("assinaturas").update({ status: "assinado", assinado_em: agora.toISOString(), arquivo_assinado: caminho, hash_assinado: hashFinal, evidencias: evid, eventos }).eq("id", a.id);
      return json({ ok: true, pdf: await urlAssinada(caminho), codigo: a.codigo });
    }
    return json({ erro: "Ação inválida." }, 400);
  } catch (e) {
    return json({ erro: String((e as Error)?.message || e) }, 500);
  }
});
