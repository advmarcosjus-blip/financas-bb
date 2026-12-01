// Barbosa e Biondi Advogados · integração com a Efí (boletos)
// Segredos (Supabase › Edge Functions › Secrets): EFI_CLIENT_ID, EFI_CLIENT_SECRET, EFI_AMBIENTE ("homologacao" ou "producao")
import { createClient } from "npm:@supabase/supabase-js@2";

const URL_SB = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PROD = (Deno.env.get("EFI_AMBIENTE") || "homologacao") === "producao";
const BASE = PROD ? "https://cobrancas.api.efipay.com.br" : "https://cobrancas-h.api.efipay.com.br";
const MULTA = 1000;   // 10% (uma vez, após o vencimento)
const JUROS = 33;     // 0,033% ao dia = 1% ao mês pro rata die

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

let tokenCache: { t: string; exp: number } | null = null;
async function token() {
  if (tokenCache && tokenCache.exp > Date.now()) return tokenCache.t;
  const id = Deno.env.get("EFI_CLIENT_ID"), sec = Deno.env.get("EFI_CLIENT_SECRET");
  if (!id || !sec) throw new Error("Credenciais da Efí não configuradas no Supabase.");
  const r = await fetch(BASE + "/v1/authorize", {
    method: "POST",
    headers: { Authorization: "Basic " + btoa(id + ":" + sec), "Content-Type": "application/json" },
    body: JSON.stringify({ grant_type: "client_credentials" }),
  });
  const d = await r.json();
  if (!r.ok || !d.access_token) throw new Error("Efí recusou as credenciais: " + (d.error_description || d.error || r.status));
  tokenCache = { t: d.access_token, exp: Date.now() + ((d.expires_in || 600) - 60) * 1000 };
  return tokenCache.t;
}
async function efi(method: string, path: string, body?: unknown) {
  const r = await fetch(BASE + path, {
    method,
    headers: { Authorization: "Bearer " + (await token()), "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || (d.code && d.code !== 200)) {
    const msg = d.error_description?.message || d.error_description || d.message || d.error || ("erro " + r.status);
    throw new Error("Efí: " + (typeof msg === "string" ? msg : JSON.stringify(msg)));
  }
  return d.data ?? d;
}
const dig = (s?: string | null) => (s || "").replace(/\D/g, "");
const PAGO = ["paid", "settled", "identified"];

async function atualizarStatus(admin: ReturnType<typeof createClient>, lancId: string, status: string, valorPago?: number) {
  const upd: Record<string, unknown> = { boleto_status: status };
  if (PAGO.includes(status)) {
    const { data: l } = await admin.from("lancamentos").select("pago,valor").eq("id", lancId).single();
    if (l && !l.pago) {
      const hoje = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
      Object.assign(upd, { pago: true, data_pagamento: hoje });
      if (valorPago && Math.abs(valorPago - Number(l.valor)) > 0.004) Object.assign(upd, { valor_original: l.valor, valor: valorPago });
    }
  }
  await admin.from("lancamentos").update(upd).eq("id", lancId);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const admin = createClient(URL_SB, SERVICE);
  const url = new URL(req.url);

  // Aviso automático da Efí quando o status muda (pagamento, cancelamento...)
  if (url.searchParams.get("webhook") === "1") {
    try {
      const form = await req.formData();
      const tk = String(form.get("notification") || "");
      if (!tk) return new Response("sem token", { status: 400 });
      const evs = await efi("GET", "/v1/notification/" + tk);
      for (const ev of (Array.isArray(evs) ? evs : [])) {
        const st = ev.status?.current; const cid = ev.identifiers?.charge_id;
        if (!st || !cid) continue;
        const { data: l } = await admin.from("lancamentos").select("id").eq("efi_charge_id", cid).maybeSingle();
        const id = l?.id || (ev.identifiers?.carnet_id ? null : ev.custom_id);
        if (id) await atualizarStatus(admin, id, st, ev.value ? ev.value / 100 : undefined);
      }
      return new Response("ok");
    } catch (e) { return new Response(String(e), { status: 500 }); }
  }

  try {
    // Só o dono do escritório pode emitir, consultar ou cancelar
    const auth = req.headers.get("Authorization") || "";
    const user = createClient(URL_SB, ANON, { global: { headers: { Authorization: auth } } });
    const { data: dono } = await user.rpc("eh_dono");
    if (dono !== true) return json({ erro: "Sem permissão." }, 403);

    const { acao, lancamento_id, lancamento_ids } = await req.json();

    if (acao === "carne") {
      const ids: string[] = Array.isArray(lancamento_ids) ? lancamento_ids : [];
      if (ids.length < 2) return json({ erro: "Escolha ao menos 2 parcelas para o carnê." }, 400);
      const { data: L } = await admin.from("lancamentos").select("*").in("id", ids);
      if (!L || L.length !== ids.length) return json({ erro: "Parcelas não encontradas." }, 404);
      L.sort((a, b) => String(a.vencimento || a.data).localeCompare(String(b.vencimento || b.data)));
      if (L.some((x) => x.escopo !== "escritorio" || x.tipo !== "receita" || x.pago)) return json({ erro: "Só receitas do Escritório em aberto entram no carnê." }, 400);
      if (L.some((x) => x.efi_charge_id && !["canceled", "expired"].includes(x.boleto_status))) return json({ erro: "Alguma parcela já tem boleto. Cancele-o antes." }, 400);
      if (new Set(L.map((x) => x.cliente_id)).size !== 1 || !L[0].cliente_id) return json({ erro: "Todas as parcelas precisam ser do mesmo cliente." }, 400);
      if (new Set(L.map((x) => Number(x.valor).toFixed(2))).size !== 1) return json({ erro: "No carnê da Efí todas as parcelas têm o mesmo valor. Ajuste os valores ou emita boletos avulsos." }, 400);
      const { data: c } = await admin.from("clientes").select("*").eq("id", L[0].cliente_id).single();
      const doc = dig(c?.documento);
      if (!c || (doc.length !== 11 && doc.length !== 14)) return json({ erro: "O cliente precisa ter CPF ou CNPJ cadastrado." }, 400);
      const hoje = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
      const venc1 = L[0].vencimento || L[0].data;
      if (venc1 < hoje) return json({ erro: "O vencimento da primeira parcela já passou." }, 400);
      const customer: Record<string, unknown> = doc.length === 14 ? { juridical_person: { corporate_name: c.nome, cnpj: doc } } : { name: c.nome, cpf: doc };
      const tel = dig(c.telefone); if (tel.length >= 10 && tel.length <= 11) customer.phone_number = tel;
      if (c.email) customer.email = c.email;
      const body = {
        items: [{ name: String(L[0].descricao || "Honorários advocatícios").slice(0, 255), value: Math.round(Number(L[0].valor) * 100), amount: 1 }],
        customer, expire_at: venc1, repeats: L.length, split_items: false,
        metadata: { custom_id: L[0].id, notification_url: URL_SB + "/functions/v1/efi?webhook=1" },
        configurations: { fine: MULTA, interest: JUROS },
        message: "Barbosa & Biondi Advogados. Após o vencimento: multa de 10% e juros de 1% a.m.",
      };
      const d = await efi("POST", "/v1/carnet", body);
      const ch = (d.charges || []).sort((a: { parcel: number }, b: { parcel: number }) => a.parcel - b.parcel);
      for (let i = 0; i < L.length; i++) {
        const x = ch[i]; if (!x) continue;
        await admin.from("lancamentos").update({ efi_charge_id: x.charge_id, efi_carnet_id: d.carnet_id, boleto_parcela: x.parcel,
          boleto_link: x.parcel_link || x.url || null, boleto_pdf: x.pdf?.charge || null, boleto_linha: x.barcode || null,
          boleto_pix: x.pix?.qrcode || null, boleto_status: x.status || "waiting", boleto_venc: x.expire_at,
          boleto_carne_pdf: d.pdf?.carnet || d.link || null, vencimento: x.expire_at }).eq("id", L[i].id);
      }
      return json({ ok: true, carnet_id: d.carnet_id, parcelas: ch.length, pdf: d.pdf?.carnet || d.link, ambiente: PROD ? "producao" : "homologacao" });
    }

    const { data: l, error } = await admin.from("lancamentos").select("*").eq("id", lancamento_id).single();
    if (error || !l) return json({ erro: "Lançamento não encontrado." }, 404);
    if (l.escopo !== "escritorio" || l.tipo !== "receita") return json({ erro: "Boleto só para receitas do Escritório." }, 400);

    if (acao === "emitir") {
      if (l.efi_charge_id && !["canceled", "expired"].includes(l.boleto_status)) return json({ erro: "Este lançamento já tem boleto." }, 400);
      if (!l.cliente_id) return json({ erro: "Vincule um cliente ao lançamento antes de emitir o boleto." }, 400);
      const { data: c } = await admin.from("clientes").select("*").eq("id", l.cliente_id).single();
      const doc = dig(c?.documento);
      if (!c || (doc.length !== 11 && doc.length !== 14)) return json({ erro: "O cliente precisa ter CPF ou CNPJ cadastrado." }, 400);
      const venc = l.vencimento || l.data;
      const hoje = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
      if (venc < hoje) return json({ erro: "O vencimento já passou. Ajuste a data de vencimento do lançamento." }, 400);
      const customer: Record<string, unknown> = doc.length === 14
        ? { juridical_person: { corporate_name: c.nome, cnpj: doc } }
        : { name: c.nome, cpf: doc };
      const tel = dig(c.telefone); if (tel.length >= 10 && tel.length <= 11) customer.phone_number = tel;
      if (c.email) customer.email = c.email;
      const desc = (l.descricao || "Honorários advocatícios") + (l.total_parcelas > 1 ? ` (${l.parcela}/${l.total_parcelas})` : "");
      const body = {
        items: [{ name: desc.slice(0, 255), value: Math.round(Number(l.valor) * 100), amount: 1 }],
        metadata: { custom_id: l.id, notification_url: URL_SB + "/functions/v1/efi?webhook=1" },
        payment: { banking_billet: {
          customer, expire_at: venc,
          configurations: { fine: MULTA, interest: JUROS },
          message: "Barbosa & Biondi Advogados\nApós o vencimento: multa de 10% e juros de 1% ao mês pro rata die.",
        } },
      };
      const d = await efi("POST", "/v1/charge/one-step", body);
      const upd = { efi_charge_id: d.charge_id, boleto_link: d.link || d.billet_link || null, boleto_pdf: d.pdf?.charge || null,
        boleto_linha: d.barcode || null, boleto_pix: d.pix?.qrcode || null, boleto_status: d.status || "waiting", boleto_venc: d.expire_at || venc };
      await admin.from("lancamentos").update(upd).eq("id", l.id);
      return json({ ok: true, ...upd, ambiente: PROD ? "producao" : "homologacao" });
    }
    if (!l.efi_charge_id) return json({ erro: "Este lançamento não tem boleto." }, 400);
    if (acao === "consultar") {
      const d = await efi("GET", "/v1/charge/" + l.efi_charge_id);
      await atualizarStatus(admin, l.id, d.status, d.paid_value ? d.paid_value / 100 : undefined);
      return json({ ok: true, boleto_status: d.status });
    }
    if (acao === "cancelar") {
      if (l.efi_carnet_id && l.boleto_parcela) await efi("PUT", `/v1/carnet/${l.efi_carnet_id}/parcel/${l.boleto_parcela}/cancel`);
      else await efi("PUT", "/v1/charge/" + l.efi_charge_id + "/cancel");
      await admin.from("lancamentos").update({ boleto_status: "canceled" }).eq("id", l.id);
      return json({ ok: true, boleto_status: "canceled" });
    }
    return json({ erro: "Ação inválida." }, 400);
  } catch (e) {
    return json({ erro: String((e as Error).message || e) }, 500);
  }
});
