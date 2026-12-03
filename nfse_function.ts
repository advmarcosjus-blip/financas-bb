// NFS-e: o sistema pede a emissão, o robô do GitHub (que tem o certificado A1) emite e devolve o resultado.
// Usuário: x-user-token (só o dono do escritório). Robô: x-robo-token = token OIDC do GitHub Actions.
import { createClient } from "npm:@supabase/supabase-js@2";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5.9.6";

const URL_SB = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(URL_SB, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const TESTE = URL_SB.includes("ayjmjiwzirswvfptmken");
const AMBIENTE = TESTE ? "restrita" : "producao";
const REPO = "advmarcosjus-blip/" + (TESTE ? "sistema-bb-teste" : "sistema-bb");
const WORKFLOW = "nfse-emitir.yml";
const SERIE = 1, NDPS_INICIAL = TESTE ? 10 : 1;
const JWKS = createRemoteJWKSet(new URL("https://token.actions.githubusercontent.com/.well-known/jwks"));
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-user-token, x-robo-token" };
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const dig = (v: unknown) => String(v ?? "").replace(/\D/g, "");

async function donoDaSessao(req: Request) {
  const { data: u } = await admin.auth.getUser(req.headers.get("x-user-token") || "");
  const uid = u?.user?.id; if (!uid) throw new Error("Sessão inválida. Entre de novo no sistema.");
  const { data: esc } = await admin.from("escritorio").select("dono_id").limit(1).maybeSingle();
  const dono = esc?.dono_id || uid;
  if (uid !== dono) throw new Error("Só o titular do escritório pode emitir nota fiscal.");
  return dono;
}

async function validarRobo(req: Request) {
  const { payload } = await jwtVerify(req.headers.get("x-robo-token") || "", JWKS, { issuer: "https://token.actions.githubusercontent.com", audience: "financas-bb" });
  if (payload.repository !== REPO || !String(payload.workflow_ref || "").startsWith(`${REPO}/.github/workflows/${WORKFLOW}@`)) throw new Error("Robô não autorizado.");
}

async function emitir(dono: string, body: any) {
  const { data: l } = await admin.from("lancamentos").select("*").eq("id", body.lancamento_id).eq("user_id", dono).maybeSingle();
  if (!l) throw new Error("Lançamento não encontrado.");
  if (l.tipo !== "receita" || l.escopo !== "escritorio") throw new Error("Só receitas do escritório geram nota fiscal.");
  if (l.nf_emitida) throw new Error("Este lançamento já tem nota fiscal" + (l.nf_numero ? " (nº " + l.nf_numero + ")" : "") + ".");
  if (!l.cliente_id) throw new Error("Vincule o cliente ao lançamento antes de emitir.");
  const { data: c } = await admin.from("clientes").select("nome,documento").eq("id", l.cliente_id).maybeSingle();
  const doc = dig(c?.documento);
  if (!c || ![11, 14].includes(doc.length)) throw new Error("O cadastro do cliente está sem CPF/CNPJ válido.");
  const { data: abertas } = await admin.from("nfse_emissoes").select("id,status,created_at").eq("lancamento_id", l.id).in("status", ["solicitada", "enviada", "emitida"]);
  const { data: canc } = await admin.from("nfse_emissoes").select("id").eq("lancamento_id", l.id).eq("cancel_status", "cancelada");
  const ativas = (abertas || []).filter((e) => !(canc || []).some((c) => c.id === e.id));
  if (ativas.some((e) => e.status === "emitida")) throw new Error("Já existe nota emitida para este lançamento.");
  if (ativas.some((e) => e.status !== "emitida" && Date.now() - Date.parse(e.created_at) < 10 * 60e3)) throw new Error("Já há uma emissão em andamento para este lançamento. Aguarde.");
  // no cartão a nota sai pelo preço cheio cobrado do cliente (a taxa da máquina é despesa do escritório)
  const valorNota = /cart/i.test(l.forma_pagamento || "") && l.valor_original != null && Number(l.valor_original) > Number(l.valor) ? Number(l.valor_original) : Number(l.valor);
  const descricao = String(body.descricao || "").trim();
  if (!descricao) throw new Error("Informe a descrição do serviço.");
  const competencia = /^\d{4}-\d{2}-\d{2}$/.test(body.competencia || "") ? body.competencia : new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
  let row: any = null;
  for (let t = 0; t < 3 && !row; t++) {
    const { data: ult } = await admin.from("nfse_emissoes").select("ndps").eq("user_id", dono).eq("ambiente", AMBIENTE).eq("serie", SERIE).order("ndps", { ascending: false }).limit(1).maybeSingle();
    const ndps = Math.max(NDPS_INICIAL, (ult?.ndps || 0) + 1);
    const { data, error } = await admin.from("nfse_emissoes").insert({ user_id: dono, lancamento_id: l.id, cliente_id: l.cliente_id, ambiente: AMBIENTE, serie: SERIE, ndps,
      valor: valorNota, descricao: descricao.slice(0, 2000), competencia, toma_doc: doc, toma_nome: c.nome }).select().single();
    if (!error) row = data; else if (!/duplicate|unique/i.test(error.message)) throw new Error(error.message);
  }
  if (!row) throw new Error("Não consegui reservar o número da DPS. Tente de novo.");
  const st = await acionarRobo(row.id, "emitir");
  if (st !== 204) {
    const msg = "Não consegui acionar o robô (GitHub " + st + ").";
    await admin.from("nfse_emissoes").update({ status: "erro", erro: msg, updated_at: new Date().toISOString() }).eq("id", row.id);
    throw new Error(msg);
  }
  return { id: row.id, ambiente: AMBIENTE, ndps: row.ndps };
}

async function acionarRobo(id: string, op: string) {
  const gh = Deno.env.get("GH_TOKEN"); if (!gh) throw new Error("Chave do GitHub (GH_TOKEN) não configurada no servidor.");
  const r = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches`, { method: "POST",
    headers: { Authorization: "Bearer " + gh, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "financas-bb" },
    body: JSON.stringify({ ref: "main", inputs: { id, op } }) });
  return r.status;
}

async function pedirCancelamento(dono: string, body: any) {
  const codigo = Number(body.codigo), motivo = String(body.motivo || "").trim();
  if (![1, 2, 9].includes(codigo)) throw new Error("Escolha o motivo do cancelamento.");
  if (motivo.length < 15) throw new Error("A justificativa precisa ter pelo menos 15 caracteres.");
  const { data: e } = await admin.from("nfse_emissoes").select("*").eq("user_id", dono).eq("lancamento_id", body.lancamento_id).eq("status", "emitida").order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!e) throw new Error("Não achei nota emitida pelo sistema para este lançamento.");
  if (e.cancel_status === "cancelada") throw new Error("Esta nota já foi cancelada.");
  if (["solicitado", "enviado"].includes(e.cancel_status) && Date.now() - Date.parse(e.cancel_pedido_em || e.updated_at) < 10 * 60e3) throw new Error("Já há um cancelamento em andamento. Aguarde.");
  await admin.from("nfse_emissoes").update({ cancel_status: "solicitado", cancel_codigo: codigo, cancel_motivo: motivo.slice(0, 255), cancel_erro: null, cancel_pedido_em: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", e.id);
  const st = await acionarRobo(e.id, "cancelar");
  if (st !== 204) {
    const msg = "Não consegui acionar o robô (GitHub " + st + ").";
    await admin.from("nfse_emissoes").update({ cancel_status: "erro", cancel_erro: msg }).eq("id", e.id);
    throw new Error(msg);
  }
  return { id: e.id };
}

// importação das notas emitidas fora do sistema (portal do governo): o robô lê o Ambiente Nacional
async function pedirImportacao(dono: string) {
  const { data: ab } = await admin.from("nfse_importacoes").select("id,created_at").eq("user_id", dono).in("status", ["solicitada", "enviada"]).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (ab && Date.now() - Date.parse(ab.created_at) < 10 * 60e3) return { id: ab.id };
  const { data: row, error } = await admin.from("nfse_importacoes").insert({ user_id: dono, ambiente: AMBIENTE }).select().single();
  if (error) throw new Error(error.message);
  const st = await acionarRobo(row.id, "importar");
  if (st !== 204) {
    const msg = "Não consegui acionar o robô (GitHub " + st + ").";
    await admin.from("nfse_importacoes").update({ status: "erro", erro: msg }).eq("id", row.id);
    throw new Error(msg);
  }
  return { id: row.id };
}
const tag = (x: string, t: string) => (x.match(new RegExp("<" + t + ">([^<]*)</" + t + ">")) || [])[1] || "";
async function concluirImportacao(imp: any, body: any) {
  const agora = new Date().toISOString();
  if (!body.ok) { await admin.from("nfse_importacoes").update({ status: "erro", erro: String(body.erro || "Erro sem descrição").slice(0, 2000), updated_at: agora }).eq("id", imp.id); return { ok: true }; }
  const dono = imp.user_id, notas: any[] = Array.isArray(body.notas) ? body.notas : [];
  const { data: lancs } = await admin.from("lancamentos").select("id,cliente_id,valor,nf_numero").eq("user_id", dono).eq("tipo", "receita").eq("escopo", "escritorio").not("nf_numero", "is", null);
  const { data: ems } = await admin.from("nfse_emissoes").select("id,lancamento_id,chave,status").eq("user_id", dono).eq("ambiente", imp.ambiente);
  const conhecidas = new Map((ems || []).filter((x) => x.chave).map((x) => [x.chave, x]));
  const ocupado = new Set((ems || []).filter((x) => x.status === "emitida").map((x) => x.lancamento_id));
  let ligadas = 0, ja = 0; const sem: any[] = [];
  for (const n of notas) {
    const chave = dig(n.chave), numero = String(parseInt(dig(n.numero)) || ""), xml = String(n.xml || "");
    if (chave.length !== 50 || !numero || !xml) continue;
    const toma = (xml.match(/<toma>([\s\S]*?)<\/toma>/) || [])[1] || "";
    const info = { numero, chave, tomador: tag(toma, "xNome"), valor: Number(tag(xml, "vServ")) || null, competencia: tag(xml, "dCompet") || null, cancelada: !!n.cancelada };
    const ex = conhecidas.get(chave);
    if (ex) { ja++; if (n.cancelada) await admin.from("nfse_emissoes").update({ cancel_status: "cancelada" }).eq("id", ex.id).neq("cancel_status", "cancelada"); continue; }
    const l = (lancs || []).find((x) => String(parseInt(dig(x.nf_numero)) || "") === numero && !ocupado.has(x.id));
    if (!l) { sem.push(info); continue; }
    const { error } = await admin.from("nfse_emissoes").insert({ user_id: dono, lancamento_id: l.id, cliente_id: l.cliente_id, ambiente: imp.ambiente, serie: 0, ndps: Number(numero),
      valor: info.valor ?? l.valor, descricao: (tag(xml, "xDescServ") || "Serviço").slice(0, 2000), competencia: info.competencia || agora.slice(0, 10),
      toma_doc: tag(toma, "CPF") || tag(toma, "CNPJ") || null, toma_nome: info.tomador || null, status: "emitida", numero, chave, nfse_xml: xml, origem: "importada",
      ...(n.cancelada ? { cancel_status: "cancelada" } : {}) });
    if (error) { sem.push({ ...info, erro: error.message.slice(0, 200) }); continue; }
    ocupado.add(l.id); ligadas++;
  }
  sem.sort((a, b) => Number(b.numero) - Number(a.numero));
  await admin.from("nfse_importacoes").update({ status: "concluida", resultado: { lidas: notas.length, ligadas, ja, sem: sem.slice(0, 300) }, updated_at: agora }).eq("id", imp.id);
  return { ok: true };
}

async function dados(body: any) {
  if (body.op === "importar") {
    const { data: imp } = await admin.from("nfse_importacoes").select("*").eq("id", body.id).maybeSingle();
    if (!imp || imp.status !== "solicitada" || Date.now() - Date.parse(imp.created_at) > 30 * 60e3) throw new Error("Importação inexistente, já processada ou expirada.");
    await admin.from("nfse_importacoes").update({ status: "enviada", updated_at: new Date().toISOString() }).eq("id", imp.id);
    return { ambiente: imp.ambiente };
  }
  const { data: e } = await admin.from("nfse_emissoes").select("*").eq("id", body.id).maybeSingle();
  if (body.op === "cancelar") {
    if (!e || e.status !== "emitida" || e.cancel_status !== "solicitado" || Date.now() - Date.parse(e.cancel_pedido_em) > 30 * 60e3) throw new Error("Cancelamento inexistente, já processado ou expirado.");
    await admin.from("nfse_emissoes").update({ cancel_status: "enviado" }).eq("id", e.id);
    return { ambiente: e.ambiente, chave: e.chave, codigo: e.cancel_codigo, motivo: e.cancel_motivo };
  }
  if (!e || e.status !== "solicitada" || Date.now() - Date.parse(e.created_at) > 30 * 60e3) throw new Error("Emissão inexistente, já processada ou expirada.");
  await admin.from("nfse_emissoes").update({ status: "enviada", updated_at: new Date().toISOString() }).eq("id", e.id);
  return { ambiente: e.ambiente, serie: e.serie, ndps: e.ndps, valor: e.valor, descricao: e.descricao, competencia: e.competencia, toma_doc: e.toma_doc, toma_nome: e.toma_nome };
}

async function resultado(body: any) {
  if (body.op === "importar") {
    const { data: imp } = await admin.from("nfse_importacoes").select("*").eq("id", body.id).maybeSingle();
    if (!imp || imp.status !== "enviada") throw new Error("Importação não está aguardando resultado.");
    return await concluirImportacao(imp, body);
  }
  const { data: e } = await admin.from("nfse_emissoes").select("*").eq("id", body.id).maybeSingle();
  if (body.op === "cancelar") {
    if (!e || e.cancel_status !== "enviado") throw new Error("Cancelamento não está aguardando resultado.");
    if (body.ok) {
      await admin.from("nfse_emissoes").update({ cancel_status: "cancelada", cancelada_em: new Date().toISOString(), cancel_erro: null, updated_at: new Date().toISOString() }).eq("id", e.id);
      if (e.lancamento_id) await admin.from("lancamentos").update({ nf_emitida: false, nf_numero: null }).eq("id", e.lancamento_id);
    } else await admin.from("nfse_emissoes").update({ cancel_status: "erro", cancel_erro: String(body.erro || "Erro sem descrição").slice(0, 2000) }).eq("id", e.id);
    return { ok: true };
  }
  if (!e || e.status !== "enviada") throw new Error("Emissão não está aguardando resultado.");
  const ok = !!body.ok && !!body.numero;
  await admin.from("nfse_emissoes").update({ status: ok ? "emitida" : "erro", numero: body.numero || null, chave: body.chave || null,
    erro: ok ? null : String(body.erro || "Erro sem descrição").slice(0, 2000), nfse_xml: body.nfse_xml || null, updated_at: new Date().toISOString() }).eq("id", e.id);
  if (ok && e.lancamento_id) await admin.from("lancamentos").update({ nf_emitida: true, nf_numero: String(body.numero) }).eq("id", e.lancamento_id);
  return { ok: true };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const body = await req.json().catch(() => ({}));
    if (body.acao === "emitir") return json(await emitir(await donoDaSessao(req), body));
    if (body.acao === "cancelar") return json(await pedirCancelamento(await donoDaSessao(req), body));
    if (body.acao === "importar") return json(await pedirImportacao(await donoDaSessao(req)));
    if (body.acao === "dados" || body.acao === "resultado") {
      try { await validarRobo(req); } catch { return json({ erro: "Robô não autorizado." }, 401); }
      return json(body.acao === "dados" ? await dados(body) : await resultado(body));
    }
    return json({ erro: "Ação desconhecida." }, 400);
  } catch (e) {
    return json({ erro: (e as Error).message }, 400);
  }
});
