// Busca diária de publicações no DJEN (Comunica PJe), no servidor, para cada escritório.
// Roda todo dia pelo pg_cron. Registra as publicações e avisa por e-mail/notificação (função lembretes).
// O prazo só vai para a agenda quando a publicação é tratada no sistema.
import { createClient } from "npm:@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const DJEN = "https://comunicaapi.pje.jus.br/api/v1/comunicacao";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-user-token" };
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

// ===== INÍCIO DA REGRA DE PRAZOS: mesma regra do prazos.js do site (os testes automáticos conferem) =====
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDias = (s: string, n: number) => { const d = new Date(s + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const hojeSP = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
function pascoa(y: number) { const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1; return new Date(Date.UTC(y, mes - 1, dia, 12)); }
const _fer: Record<number, Set<string>> = {};
function feriados(y: number) { if (_fer[y]) return _fer[y]; const s = new Set(["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"].map((x) => y + "-" + x)); const p = pascoa(y); p.setUTCDate(p.getUTCDate() - 2); s.add(iso(p)); return (_fer[y] = s); }
const recesso = (s: string) => { const md = s.slice(5); return md >= "12-20" || md <= "01-20"; };
const diaUtilSemRecesso = (s: string) => { const w = new Date(s + "T12:00:00Z").getUTCDay(); return w !== 0 && w !== 6 && !feriados(+s.slice(0, 4)).has(s); };
const diaUtil = (s: string) => diaUtilSemRecesso(s) && !recesso(s);
const proxUtil = (s: string) => { let x = addDias(s, 1); while (!diaUtil(x)) x = addDias(x, 1); return x; };
const antUtil = (s: string) => { let x = addDias(s, -1); while (!diaUtil(x)) x = addDias(x, -1); return x; };
function calcPrazo(disp: string, dias: number, corridos = false, urgente = false) {
  if (!corridos) { const pub = proxUtil(disp); let fim = pub; for (let i = 0; i < dias; i++) fim = proxUtil(fim); return { fim, evento: antUtil(fim) }; }
  const util = (x: string) => diaUtilSemRecesso(x) && (urgente || !recesso(x));
  const prox = (x: string) => { let y = addDias(x, 1); while (!util(y)) y = addDias(y, 1); return y; };
  let fim = prox(prox(disp)), n = 1;
  while (n < dias) { fim = addDias(fim, 1); if (!urgente && recesso(fim)) continue; n++; }
  if (!util(fim)) fim = prox(fim);
  let evento = addDias(fim, -1); while (!util(evento)) evento = addDias(evento, -1);
  return { fim, evento };
}
const ehCriminal = (t: string) => /crim|penal|j[uú]ri|habeas|inqu[eé]rito|termo circunstanciado|viol[eê]ncia dom[eé]stica|flagrante|cust[oó]dia|seeu/i.test(t || "");
const NUM_EXT: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, "três": 3, cinco: 5, dez: 10, quinze: 15, vinte: 20, trinta: 30, sessenta: 60, noventa: 90, quarenta: 40 };
function extrairPrazo(texto: string) {
  const t = (texto || "").toLowerCase().replace(/\s+/g, " ");
  let m = t.match(/prazo (?:comum |legal |sucessivo )?de (\d{1,3}|[a-zêç]+)\s*(?:\([^)]*\))?\s*dias/); if (!m) m = t.match(/(?:no|em) (?:o )?prazo de (\d{1,3}|[a-zêç]+)/); if (!m) m = t.match(/(\d{1,3})\s*\([a-zêç ]+\)\s*dias/);
  if (!m) return null; const v = /^\d+$/.test(m[1]) ? +m[1] : NUM_EXT[m[1]]; return v && v <= 120 ? v : null;
}
// ===== FIM DA REGRA DE PRAZOS =====
const dig = (v: string) => (v || "").split("|")[0].replace(/\D/g, "");
const br = (s: string) => (s ? s.split("-").reverse().join("/") : "");

async function djen(filtro: string, ini: string, fim: string, pagina: number) {
  const u = `${DJEN}?${filtro}&dataDisponibilizacaoInicio=${ini}&dataDisponibilizacaoFim=${fim}&pagina=${pagina}&itensPorPagina=100`;
  const r = await fetch(u, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (sistema Barbosa e Biondi)" } });
  const txt = await r.text();
  if (!r.ok) throw new Error(`DJEN ${r.status}: ${txt.slice(0, 120)}`);
  return JSON.parse(txt);
}

// grava várias publicações de uma vez (as que já existem são ignoradas) e devolve os djen_id gravados
async function gravarLote(lote: any[], erros: string[]) {
  if (!lote.length) return new Set<number>();
  const { data, error } = await admin.from("publicacoes").upsert(lote, { onConflict: "user_id,djen_id", ignoreDuplicates: true }).select("djen_id");
  if (error) { erros.push(error.message); return new Set<number>(); }
  return new Set((data || []).map((x: any) => Number(x.djen_id)));
}

// op.de/op.ate: período escolhido; op.escopo: só minhas, outros advogados ou clientes monitorados (busca manual)
async function buscarDono(dono: string, op: { de?: string | null; ate?: string | null; escopo?: string | null } = {}) {
  const { data: prefs } = await admin.from("preferencias").select("chave,valor").eq("user_id", dono).in("chave", ["oabs_djen", "nomes_djen", "oabs_djen_outros", "nomes_djen_outros", "djen_ultima_busca", "djen_inicio"]);
  const pref = (k: string) => prefs?.find((p) => p.chave === k)?.valor;
  const oabs: { num: string; uf: string }[] = pref("oabs_djen") || [{ num: "161542", uf: "MG" }];
  const nomes: string[] = pref("nomes_djen") || ["MARCOS VINICIUS BARBOSA LIMA"];
  const oabsO: { num: string; uf: string }[] = pref("oabs_djen_outros") || [], nomesO: string[] = pref("nomes_djen_outros") || [];
  const mk = (os: { num: string; uf: string }[], ns: string[], meu: boolean) => os.map((o) => ({ f: `numeroOab=${encodeURIComponent(o.num)}&ufOab=${encodeURIComponent(o.uf)}`, rot: o.num + "/" + o.uf, meu })).concat(ns.map((n) => ({ f: `nomeAdvogado=${encodeURIComponent(n)}`, rot: n, meu })));
  const esc = op.escopo || null;
  const fontes = mk(oabs, nomes, true).concat(mk(oabsO, nomesO, false)).filter((o) => !esc || (esc === "minha" && o.meu) || (esc === "outro" && !o.meu));
  const ult: string | null = pref("djen_ultima_busca") || null;
  // djen_inicio: data a partir da qual o escritório passou a controlar pelo sistema (a busca automática nunca volta antes dela)
  const inicio: string | null = pref("djen_inicio") || null;
  const hoje = hojeSP(); let ini = op.de || (ult ? addDias(ult, -2) : addDias(hoje, -10)); const fimB = op.ate || hoje;
  if (!op.de && inicio && ini < inicio) ini = inicio;
  if (ini > fimB) ini = fimB;
  const [{ data: procs }, { data: clis }] = await Promise.all([
    admin.from("processos").select("id,numero,numeros_vinculados,cliente_id,segredo,monitorar_djen,acao,vara").eq("user_id", dono),
    admin.from("clientes").select("id,nome").eq("user_id", dono),
  ]);
  const procPorNum = (n: string) => { const d = dig(n); if (!d) return null; return procs?.find((p) => dig(p.numero) === d) || procs?.find((p) => (p.numeros_vinculados || []).some((v: string) => dig(v) === d)) || null; };
  const nomeCli = (id: string | null) => clis?.find((c) => c.id === id)?.nome || "";
  let novos = 0, novosOut = 0; const erros: string[] = [], resumo: string[] = [], outros: string[] = [];
  for (const o of fontes) {
    let pagina = 1, total = Infinity;
    while ((pagina - 1) * 100 < total && pagina <= 10) {
      let j: any;
      try { j = await djen(o.f, ini, fimB, pagina); } catch (e) { erros.push(`${o.rot}: ${(e as Error).message}`); break; }
      total = j.count || 0; const itens = j.items || [];
      const ids = itens.map((it: any) => it.id);
      const { data: ja } = ids.length ? await admin.from("publicacoes").select("djen_id").eq("user_id", dono).in("djen_id", ids) : { data: [] };
      const jaSet = new Set((ja || []).map((x: any) => Number(x.djen_id)));
      const lote: any[] = [], msgs: [number, string][] = [];
      for (const it of itens) {
        if (jaSet.has(Number(it.id))) continue;
        const num = it.numeroprocessocommascara || it.numero_processo;
        const proc = procPorNum(num);
        const sig = !!proc?.segredo || /segredo de justi[çc]a|sigilos/i.test(it.texto || "");
        const pz = sig ? null : extrairPrazo(it.texto);
        const corr = ehCriminal([proc?.acao, proc?.vara, it.nomeClasse, it.nomeOrgao].join(" "));
        const fim = pz ? calcPrazo(it.data_disponibilizacao, pz, corr).fim : null;
        const cli = proc ? nomeCli(proc.cliente_id) : "";
        const pub = { user_id: dono, djen_id: it.id, data_disp: it.data_disponibilizacao, tribunal: it.siglaTribunal, orgao: it.nomeOrgao, tipo_comunicacao: it.tipoComunicacao, tipo_documento: it.tipoDocumento, classe: it.nomeClasse, numero: num, processo_id: proc?.id || null, texto: it.texto, link: it.link, destinatarios: it.destinatarios || null, oab: o.rot, prazo_dias: pz, prazo_presumido: !pz, prazo_corridos: corr, status: "nova", data_fim: fim, origem: o.meu ? "minha" : "outro" };
        lote.push(pub);
        const quando = pz ? `prazo de ${pz} dias ${corr ? "corridos" : "úteis"}, vence ${br(fim!)} (a confirmar)` : "prazo não identificado";
        msgs.push([Number(it.id), o.meu ? `${cli || num} · ${quando}` : `${o.rot} · ${num} · ${quando}`]);
      }
      const gravados = await gravarLote(lote, erros);
      for (const [id, m] of msgs) if (gravados.has(id)) { if (o.meu) { novos++; resumo.push(m); } else { novosOut++; outros.push(m); } }
      if (!itens.length) break; pagina++;
    }
  }
  // ---------- clientes monitorados (busca pelo nome da parte; não lança prazo, só alerta)
  const { data: monC } = esc && esc !== "cliente" ? { data: [] } : await admin.from("clientes").select("id,nome").eq("user_id", dono).eq("monitorar_djen", true);
  // processos marcados (busca pelo número) vêm antes dos clientes
  const mon = (esc && esc !== "cliente" ? [] : procs || []).filter((p) => p.monitorar_djen && dig(p.numero).length === 20).map((p) => ({ id: p.cliente_id, nome: nomeCli(p.cliente_id), filtro: "numeroProcesso=" + dig(p.numero), rot: "processo " + p.numero, proc: p }))
    .concat((monC || []).map((c) => ({ id: c.id, nome: c.nome, filtro: "nomeParte=" + encodeURIComponent(c.nome), rot: "cliente: " + c.nome, proc: null })));
  const norm = (t: string) => (t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  const alertas: string[] = []; let novosCli = 0;
  for (const c of mon || []) {
    let pagina = 1, total = Infinity;
    while ((pagina - 1) * 100 < total && pagina <= 5) {
      let j: any;
      try { j = await djen(c.filtro, ini, fimB, pagina); } catch (e) { erros.push(`${c.rot}: ${(e as Error).message}`); break; }
      total = j.count || 0; const itens = j.items || [];
      const ids = itens.map((it: any) => it.id);
      const { data: ja } = ids.length ? await admin.from("publicacoes").select("djen_id").eq("user_id", dono).in("djen_id", ids) : { data: [] };
      const jaSet = new Set((ja || []).map((x: any) => Number(x.djen_id)));
      const lote: any[] = [], msgs: [number, string][] = [];
      for (const it of itens) {
        if (jaSet.has(Number(it.id))) continue;
        const num = it.numeroprocessocommascara || it.numero_processo;
        const dest = !!c.nome && (it.destinatarios || []).some((d: any) => norm(d.nome) === norm(c.nome));
        const semAdv = dest && !(it.destinatarioadvogados || []).length;
        const tipo = it.tipoDocumento || it.tipoComunicacao || "Comunicação";
        const edital = /edital/i.test((it.tipoComunicacao || "") + " " + (it.tipoDocumento || ""));
        const proc = c.proc || procPorNum(num);
        lote.push({ user_id: dono, djen_id: it.id, data_disp: it.data_disponibilizacao, tribunal: it.siglaTribunal, orgao: it.nomeOrgao, tipo_comunicacao: it.tipoComunicacao, tipo_documento: it.tipoDocumento, classe: it.nomeClasse, numero: num, processo_id: proc?.id || null, texto: it.texto, link: it.link, destinatarios: it.destinatarios || null, oab: c.rot, prazo_dias: null, prazo_presumido: false, status: "nova", origem: "cliente", cliente_monitorado_id: c.id || null, sem_advogado: semAdv });
        msgs.push([Number(it.id), `${edital ? "EDITAL · " : ""}${semAdv ? "⚠ SEM ADVOGADO · " : ""}${c.nome || c.rot} · ${num} · ${it.siglaTribunal || ""} · ${tipo}`]);
      }
      const gravados = await gravarLote(lote, erros);
      for (const [id, m] of msgs) if (gravados.has(id)) { novosCli++; alertas.push(m); }
      if (!itens.length) break; pagina++;
    }
  }
  if (!erros.length && !op.de && !esc) await admin.from("preferencias").upsert({ user_id: dono, chave: "djen_ultima_busca", valor: hoje, updated_at: new Date().toISOString() });
  await admin.from("lembrete_log").insert({ user_id: dono, canal: "djen", ok: !erros.length, erro: erros.length ? erros.join(" | ").slice(0, 300) : `${novos + novosOut + novosCli} nova(s) de ${ini} a ${fimB}${esc ? " (" + esc + ")" : ""}` });
  // minhas publicações ainda não tratadas, disponibilizadas antes de hoje
  const { data: pend } = await admin.from("publicacoes").select("numero,data_disp,data_fim,processo_id").eq("user_id", dono).eq("status", "nova").or("origem.is.null,origem.eq.minha").lt("data_disp", hoje).order("data_disp");
  const pendentes = (pend || []).map((x: any) => { const pr = procs?.find((p) => p.id === x.processo_id); return `${br(x.data_disp)} · ${(pr && nomeCli(pr.cliente_id)) || x.numero}${x.data_fim ? " · vence " + br(x.data_fim) : ""}`; });
  return { dono, novos, resumo, novosCli, alertas, novosOut, outros, pendentes, erros, periodo: `${ini} a ${fimB}` };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const body = await req.json().catch(() => ({}));
    if (body.acao === "teste") { // só testa se o DJEN responde a partir do servidor
      const h = hojeSP(); const j = await djen("numeroOab=161542&ufOab=MG", addDias(h, -7), h, 1);
      return json({ ok: true, count: j.count ?? null, itens: (j.items || []).length });
    }
    if (body.acao === "buscar") { // "Buscar agora" e busca ao abrir o sistema: só o escritório de quem chamou
      const token = req.headers.get("x-user-token") || "";
      const { data: u } = await admin.auth.getUser(token);
      const uid = u?.user?.id; if (!uid) return json({ erro: "Sessão inválida. Entre de novo no sistema." }, 401);
      const { data: esc } = await admin.from("escritorio").select("dono_id").limit(1).maybeSingle();
      const dono = esc?.dono_id || uid;
      if (uid !== dono) {
        const { data: m } = await admin.from("membros").select("permissoes,ativo").eq("user_id", uid).maybeSingle();
        if (!m?.ativo || m.permissoes?.agenda?.editar !== true) return json({ erro: "Sem permissão para buscar publicações." }, 403);
      }
      const r = await buscarDono(dono, { de: body.de || null, ate: body.ate || null, escopo: body.escopo || null });
      return json({ novos: r.novos + r.novosOut + r.novosCli, erros: r.erros, periodo: r.periodo });
    }
    // escritórios: quem já buscou publicações ou configurou OABs
    const { data: ps } = await admin.from("preferencias").select("user_id").in("chave", ["djen_ultima_busca", "oabs_djen"]);
    const donos = [...new Set((ps || []).map((p) => p.user_id))];
    const res = [];
    for (const d of donos) {
      const r = await buscarDono(d); res.push(r);
      if (r.novosCli) {
        const anon = Deno.env.get("SUPABASE_ANON_KEY")!; const grave = r.alertas.some((x: string) => /EDITAL|SEM ADVOGADO/.test(x));
        await fetch(Deno.env.get("SUPABASE_URL") + "/functions/v1/lembretes", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + anon, apikey: anon },
          body: JSON.stringify({ acao: "aviso", chave: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), user_id: d, titulo: `${grave ? "⚠ " : ""}Clientes monitorados: ${r.novosCli} publicação(ões) nova(s)`, linhas: r.alertas }) }).catch(() => {});
      }
      if (r.novosOut) {
        const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
        await fetch(Deno.env.get("SUPABASE_URL") + "/functions/v1/lembretes", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + anon, apikey: anon },
          body: JSON.stringify({ acao: "aviso", chave: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), user_id: d, titulo: `Outros advogados: ${r.novosOut} publicação(ões) nova(s)`, linhas: r.outros }) }).catch(() => {});
      }
      if (r.novos || r.pendentes.length) {
        const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
        const titulo = [r.novos ? `${r.novos} publicação(ões) nova(s) no DJEN` : "", r.pendentes.length ? `⚠ ${r.pendentes.length} aguardando tratamento` : ""].filter(Boolean).join(" · ");
        const linhas = r.resumo.concat(r.pendentes.length ? ["", "Ainda não tratadas (o prazo só vai para a agenda depois de tratar):", ...r.pendentes.slice(0, 30), ...(r.pendentes.length > 30 ? [`e mais ${r.pendentes.length - 30}`] : [])] : []);
        await fetch(Deno.env.get("SUPABASE_URL") + "/functions/v1/lembretes", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + anon, apikey: anon },
          body: JSON.stringify({ acao: "aviso", chave: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), user_id: d, titulo, linhas }) }).catch(() => {});
      }
    }
    return json({ resultado: res });
  } catch (e) {
    return json({ erro: String((e as Error)?.message || e) }, 500);
  }
});
