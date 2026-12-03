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
  if ((abertas || []).some((e) => e.status === "emitida")) throw new Error("Já existe nota emitida para este lançamento.");
  if ((abertas || []).some((e) => Date.now() - Date.parse(e.created_at) < 10 * 60e3)) throw new Error("Já há uma emissão em andamento para este lançamento. Aguarde.");
  const descricao = String(body.descricao || "").trim();
  if (!descricao) throw new Error("Informe a descrição do serviço.");
  const competencia = /^\d{4}-\d{2}-\d{2}$/.test(body.competencia || "") ? body.competencia : new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
  let row: any = null;
  for (let t = 0; t < 3 && !row; t++) {
    const { data: ult } = await admin.from("nfse_emissoes").select("ndps").eq("user_id", dono).eq("ambiente", AMBIENTE).eq("serie", SERIE).order("ndps", { ascending: false }).limit(1).maybeSingle();
    const ndps = Math.max(NDPS_INICIAL, (ult?.ndps || 0) + 1);
    const { data, error } = await admin.from("nfse_emissoes").insert({ user_id: dono, lancamento_id: l.id, cliente_id: l.cliente_id, ambiente: AMBIENTE, serie: SERIE, ndps,
      valor: l.valor, descricao: descricao.slice(0, 2000), competencia, toma_doc: doc, toma_nome: c.nome }).select().single();
    if (!error) row = data; else if (!/duplicate|unique/i.test(error.message)) throw new Error(error.message);
  }
  if (!row) throw new Error("Não consegui reservar o número da DPS. Tente de novo.");
  const gh = Deno.env.get("GH_TOKEN"); if (!gh) throw new Error("Chave do GitHub (GH_TOKEN) não configurada no servidor.");
  const r = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches`, { method: "POST",
    headers: { Authorization: "Bearer " + gh, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "financas-bb" },
    body: JSON.stringify({ ref: "main", inputs: { id: row.id } }) });
  if (r.status !== 204) {
    const msg = "Não consegui acionar o robô (GitHub " + r.status + ").";
    await admin.from("nfse_emissoes").update({ status: "erro", erro: msg, updated_at: new Date().toISOString() }).eq("id", row.id);
    throw new Error(msg);
  }
  return { id: row.id, ambiente: AMBIENTE, ndps: row.ndps };
}

async function dados(body: any) {
  const { data: e } = await admin.from("nfse_emissoes").select("*").eq("id", body.id).maybeSingle();
  if (!e || e.status !== "solicitada" || Date.now() - Date.parse(e.created_at) > 30 * 60e3) throw new Error("Emissão inexistente, já processada ou expirada.");
  await admin.from("nfse_emissoes").update({ status: "enviada", updated_at: new Date().toISOString() }).eq("id", e.id);
  return { ambiente: e.ambiente, serie: e.serie, ndps: e.ndps, valor: e.valor, descricao: e.descricao, competencia: e.competencia, toma_doc: e.toma_doc, toma_nome: e.toma_nome };
}

async function resultado(body: any) {
  const { data: e } = await admin.from("nfse_emissoes").select("*").eq("id", body.id).maybeSingle();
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
    if (body.acao === "dados" || body.acao === "resultado") {
      try { await validarRobo(req); } catch { return json({ erro: "Robô não autorizado." }, 401); }
      return json(body.acao === "dados" ? await dados(body) : await resultado(body));
    }
    return json({ erro: "Ação desconhecida." }, 400);
  } catch (e) {
    return json({ erro: (e as Error).message }, 400);
  }
});
