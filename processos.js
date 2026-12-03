/* =====================================================================
   GESTÃO DE PROCESSOS · Barbosa e Biondi Advogados
   Clientes (cadastro único), processos, andamentos, agenda e documentos.
   ===================================================================== */

window.pode = (area, acao) => S.papel==='dono' || !!(S.membro && S.membro.ativo && S.membro.permissoes && S.membro.permissoes[area] && S.membro.permissoes[area][acao]);
const ehDono = () => S.papel==='dono';
const verFin = () => pode('financeiro','ver');
window.NAV_PROC = [
  {id:'p_painel', t:'Painel'},
  {id:'p_clientes', t:'Clientes', perm:['clientes','ver']},
  {id:'p_processos', t:'Processos', perm:['processos','ver']},
  {id:'p_agenda', t:'Agenda', perm:['agenda','ver']},
  {id:'p_publicacoes', t:'Publicações', perm:['agenda','ver']},
  {id:'p_etiquetas', t:'Etiquetas', perm:['processos','editar']},
  {sep:'Documentos'},
  {id:'p_documentos', t:'Gerar documentos', perm:['documentos','gerar']},
  {id:'p_contratos', t:'Contratos gerados', perm:['contratos','ver']},
  {id:'p_assinaturas', t:'Assinaturas', perm:['documentos','gerar']},
  {id:'p_modelos', t:'Modelos', perm:['modelos','gerenciar']},
  {sep:'Administração', perm:['admin','x']},
  {id:'p_usuarios', t:'Usuários', perm:['admin','x']},
];
window.PROC_PAI = { p_cliente:'p_clientes', p_processo:'p_processos' };

const STATUS_PROC = {andamento:'Em andamento', aguardando:'Aguardando distribuição', recurso:'Em grau de recurso', suspenso:'Suspenso', arquivado:'Arquivado / baixado', encerrado:'Encerrado'};
const STATUS_COR = {andamento:'wait', aguardando:'neu', recurso:'wait', suspenso:'neu', arquivado:'neu', encerrado:'ok'};
const SISTEMAS = ['eproc','PJe','PJe-JT','SEEU','Projudi','e-SAJ','SEI','Físico','Administrativo','Outro'];
const POLOS = ['Autor','Réu','Requerente','Requerido','Exequente','Executado','Terceiro interessado','Outro'];
const TIPOS_EV = {prazo:'Prazo', audiencia:'Audiência', impulso:'Impulso', reuniao:'Reunião', diligencia:'Diligência', outro:'Outro'};
const TIPOS_AND = {anotacao:'Anotação', despacho:'Despacho', decisao:'Decisão', sentenca:'Sentença', acordao:'Acórdão', intimacao:'Intimação', peticao:'Petição protocolada', audiencia:'Audiência', outro:'Outro'};
const ESTADOS_CIVIS = ['solteiro(a)','casado(a)','divorciado(a)','viúvo(a)','separado(a) judicialmente','em união estável'];
const LINK_SISTEMA = {eproc:'https://eproc1g.tjmg.jus.br/eproc/', PJe:'https://pje.tjmg.jus.br/pje/login.seam', 'PJe-JT':'https://pje.trt3.jus.br/primeirograu/login.seam', SEEU:'https://seeu.pje.jus.br/seeu/'};

Object.assign(S, {publicacoes:[], andamentos:[], eventos:[], modelos:[], contratos:[], procAtual:null, cliAtual:null, procAba:'dados'});
// busca sem acento e aproximada (tolera 1 letra errada em palavras de 4+ letras, 2 em 8+)
const buscaNorm=t=>String(t||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');
const buscaLev=(a,b,max)=>{ if(Math.abs(a.length-b.length)>max) return max+1; let v=[...Array(b.length+1).keys()]; for(let i=1;i<=a.length;i++){ const w=[i]; let mn=i; for(let j=1;j<=b.length;j++){ w[j]=Math.min(v[j]+1,w[j-1]+1,v[j-1]+(a[i-1]===b[j-1]?0:1)); if(w[j]<mn) mn=w[j]; } if(mn>max) return max+1; v=w; } return v[b.length]; };
window.buscaOk=(texto,q)=>{ const t=buscaNorm(texto), b=buscaNorm(q).trim(); if(!b) return true; if(t.includes(b)) return true;
  const pal=t.split(/[^a-z0-9]+/).filter(Boolean);
  return b.split(/\s+/).every(w=>{ if(t.includes(w)) return true; if(w.length<4) return false; const max=w.length>=8?2:1; return pal.some(x=>buscaLev(w,x,max)<=max || (x.length>w.length && buscaLev(w,x.slice(0,w.length),max)<=max)); }); };
const PF = {busca:'', status:'', comarca:'', sistema:'', etiqueta:''};
const CF = {busca:'', ativo:'1'};
const AG = {tipo:'', concluidos:false};

window.carregarProc = async () => {
  const vazio = Promise.resolve([]);
  const [a,e,m,c,mb] = await Promise.all([
    pode('processos','ver') ? q(sb.from('andamentos').select('*').order('data',{ascending:false})) : vazio,
    pode('agenda','ver') ? q(sb.from('eventos').select('*').order('data')) : vazio,
    (pode('documentos','gerar')||pode('modelos','gerenciar')) ? q(sb.from('modelos').select('*').order('ordem').order('nome')) : vazio,
    pode('contratos','ver') ? q(sb.from('contratos').select('*').order('created_at',{ascending:false})) : vazio,
    ehDono() ? q(sb.from('membros').select('*').order('nome')) : vazio,
    pode('processos','ver') ? q(sb.from('etiquetas').select('*').order('nome')) : vazio,
    pode('agenda','ver') ? sb.from('publicacoes').select('*').order('data_disp',{ascending:false}).limit(1000).then(r=>r.error?[]:r.data) : vazio,
  ]).then(r=>{ S.etiquetas=r[5]; S.publicacoes=r[6]||[]; return r; });
  if(ehDono() && lerPref('djen_ultima_busca')!==hoje()) setTimeout(()=>buscarPublicacoes(true).catch(()=>{}), 1500);
  Object.assign(S,{andamentos:a, eventos:e, modelos:m, contratos:c, membros:mb});
  if(window.carregarAssinaturas) await window.carregarAssinaturas();
};

window.tituloProc = () => {
  if(S.view==='p_cliente'){ return byId(S.clientes,S.cliAtual)?.nome || 'Cliente'; }
  if(S.view==='p_processo'){ const p=byId(S.processos,S.procAtual); return p ? (p.acao||'Processo') : 'Processo'; }
  return '';
};

window.botaoNovoProc = () => {
  const b=$('#btnNovo'); b.classList.remove('hidden');
  const map = {
    p_painel: pode('agenda','editar') && ['+ Prazo / compromisso',()=>formEvento()],
    p_clientes: pode('clientes','editar') && ['+ Cliente',()=>formCliente()],
    p_cliente: pode('processos','editar') && ['+ Processo',()=>formProcesso(null,{cliente_id:S.cliAtual})],
    p_processos: pode('processos','editar') && ['+ Processo',()=>formProcesso()],
    p_processo: pode('processos','editar') && ['+ Andamento',()=>formAndamento(S.procAtual)],
    p_agenda: pode('agenda','editar') && ['+ Prazo / compromisso',()=>formEvento()],
    p_usuarios: ehDono() && ['+ Usuário',()=>formMembro()],
    p_etiquetas: pode('processos','editar') && ['+ Etiqueta',()=>formEtiqueta()],
  };
  const it = map[S.view];
  if(!it){ b.classList.add('hidden'); return; }
  b.textContent=it[0]; b.onclick=it[1];
};

/* ---------- helpers ---------- */
const procsDoCli = id => S.processos.filter(p=>p.cliente_id===id);
const nomeProcCurto = p => p ? (p.numero || p.acao || 'Processo sem número') : '';
const ultimoAnd = pid => S.andamentos.filter(a=>a.processo_id===pid).sort((a,b)=>b.data.localeCompare(a.data))[0];
const diasEntre = (a,b) => Math.round((new Date(b+'T12:00')-new Date(a+'T12:00'))/86400000);
function validarCNJ(n){
  const d=(n||'').replace(/\D/g,''); if(d.length!==20) return false;
  const nn=d.slice(0,7), dv=d.slice(7,9), ano=d.slice(9,13), jtr=d.slice(13,16), orig=d.slice(16,20);
  const resto = BigInt(nn+ano+jtr+orig+'00') % 97n;
  return String(98n - resto).padStart(2,'0')===dv;
}
function mascaraCNJ(v){
  const d=v.replace(/\D/g,'').slice(0,20); if(d.length<20) return v;
  return `${d.slice(0,7)}-${d.slice(7,9)}.${d.slice(9,13)}.${d.slice(13,14)}.${d.slice(14,16)}.${d.slice(16)}`;
}
function mascaraDoc(v){
  const d=v.replace(/\D/g,'');
  if(d.length===11) return `${d.slice(0,3)}.${d.slice(3,6)}.${d.slice(6,9)}-${d.slice(9)}`;
  if(d.length===14) return `${d.slice(0,2)}.${d.slice(2,5)}.${d.slice(5,8)}/${d.slice(8,12)}-${d.slice(12)}`;
  return v;
}
function mascaraTel(v){
  const d=v.replace(/\D/g,'');
  if(d.length===11) return `(${d.slice(0,2)}) ${d.slice(2,7)}-${d.slice(7)}`;
  if(d.length===10) return `(${d.slice(0,2)}) ${d.slice(2,6)}-${d.slice(6)}`;
  return v;
}
const TIPOS_LOG = ['Rua','Avenida','Travessa','Praça','Alameda','Rodovia','Estrada','Beco','Largo','Viela','Vila','Conjunto','Quadra','Loteamento','Distrito','Sítio','Fazenda','Chácara','Comunidade','Povoado'];
const UFS = ['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];
function lerEnd(){ const v=i=>$('#'+i).value.trim()||null; const cep=(v('kCep')||'').replace(/\D/g,''); return {cep:cep.length===8?cep.slice(0,5)+'-'+cep.slice(5):v('kCep'),tipo_logradouro:v('kTipoLog'),logradouro:v('kLog'),numero:v('kNum'),complemento:v('kComp'),bairro:v('kBai'),cidade:v('kCid'),uf:v('kUf')}; }
function montarEndereco(e){
  if(!e.logradouro && !e.bairro && !e.cidade) return '';
  const p=[];
  if(e.logradouro) p.push(((e.tipo_logradouro?e.tipo_logradouro+' ':'')+e.logradouro) + ', ' + (e.numero && !/^s\/?n/i.test(e.numero) ? 'n.º '+e.numero : 's/n.º'));
  if(e.complemento) p.push(e.complemento);
  if(e.bairro) p.push('bairro '+e.bairro);
  if(e.cep) p.push('CEP '+e.cep);
  if(e.cidade) p.push(e.cidade+(e.uf?'/'+e.uf:''));
  return p.join(', ');
}
function dataExtenso(iso){ const [y,m,d]=iso.split('-').map(Number); return `${d} de ${MESES[m-1]} de ${y}`; }
const pillStatus = st => `<span class="pill ${STATUS_COR[st]||'neu'}">${STATUS_PROC[st]||st}</span>`;
function evStatus(e){
  if(e.concluido) return {cls:'ok',t:'Concluído'};
  const d=diasEntre(hoje(),e.data);
  if(d<0) return {cls:'late',t:`Atrasado ${-d} dia(s)`};
  if(d===0) return {cls:'late',t:'Hoje'};
  if(d<=3) return {cls:'wait',t:`Em ${d} dia(s)`};
  return {cls:'neu',t:`Em ${d} dias`};
}
(()=>{ const st=document.createElement('style'); st.textContent='.num-copiar{cursor:copy;border-bottom:1px dashed #8a9099}.num-copiar:hover{color:var(--accent)}'; document.head.appendChild(st); })();
window.copiar = (txt) => { try{ navigator.clipboard.writeText(txt); toast('Copiado: '+txt); }catch(e){} };

/* =====================================================================
   PAINEL
   ===================================================================== */
VIEWS.p_painel = () => painelRender('proc');
const procAtivo = p => !['arquivado','encerrado'].includes(p.status);
function procParados(dias=90){ return S.processos.filter(procAtivo).map(p=>{ const u=ultimoAnd(p.id); const ref=u?u.data:(p.distribuicao||p.created_at.slice(0,10)); return {p, ref, dias:diasEntre(ref,hoje())}; }).filter(x=>x.dias>=dias).sort((a,b)=>b.dias-a.dias); }
const evPend = () => S.eventos.filter(e=>!e.concluido);
const listaContagem = (titulo, pares, onclick) => `<h3>${titulo}</h3>${pares.map(([k,n,rot])=>`<div class="list-item" style="cursor:pointer" onclick="${onclick(k)}"><span class="grow">${esc(rot)}</span><b>${n}</b></div>`).join('')||'<div class="empty">Nada ainda.</div>'}`;
WIDGETS.proc = {
  cli_ativos:{t:'Clientes ativos',tam:'kpi',ok:()=>pode('clientes','ver'),f:()=>kpiHtml('Clientes ativos',S.clientes.filter(c=>c.ativo!==false).length,S.clientes.length+' no total'), ir:()=>{ Object.assign(CF,CF0(),{ativo:'1'}); S.view='p_clientes'; render(); }},
  proc_ativos:{t:'Processos ativos',tam:'kpi',ok:()=>pode('processos','ver'),f:()=>kpiHtml('Processos ativos',S.processos.filter(procAtivo).length,S.processos.length+' no total'), ir:()=>{ Object.assign(PF,PF0()); S.view='p_processos'; render(); }},
  prazos_atras:{t:'Prazos atrasados',tam:'kpi',ok:()=>pode('agenda','ver'),f:()=>{ const n=evPend().filter(e=>e.data<hoje()).length; return kpiHtml('Prazos e compromissos atrasados',n,'',n?'neg':''); }, ir:()=>{ AG.modo='lista'; S.view='p_agenda'; render(); }},
  prox15:{t:'Próximos 15 dias',tam:'kpi',ok:()=>pode('agenda','ver'),f:()=>kpiHtml('Próximos 15 dias',evPend().filter(e=>e.data>=hoje()&&diasEntre(hoje(),e.data)<=15).length), ir:()=>{ AG.modo='lista'; S.view='p_agenda'; render(); }},
  aud_30:{t:'Audiências nos próximos 30 dias',tam:'kpi',ok:()=>pode('agenda','ver'),f:()=>kpiHtml('Audiências (30 dias)',evPend().filter(e=>e.tipo==='audiencia'&&e.data>=hoje()&&diasEntre(hoje(),e.data)<=30).length), ir:()=>{ AG.tipo='audiencia'; AG.modo='lista'; S.view='p_agenda'; render(); }},
  parados_n:{t:'Processos sem andamento há 90 dias',tam:'kpi',ok:()=>pode('processos','ver'),f:()=>kpiHtml('Sem andamento há 90+ dias',procParados().length), ir:()=>{ Object.assign(PF,PF0(),{semAnd:'90'}); S.view='p_processos'; render(); }},
  lista_atras:{t:'Lista: atrasados',tam:'full',ok:()=>pode('agenda','ver'),f:()=>{ const a=evPend().filter(e=>e.data<hoje()).sort((x,y)=>x.data.localeCompare(y.data)); return `<h3 class="${a.length?'neg':''}">Atrasados</h3>${a.map(itemEvento).join('')||'<div class="empty">Nada atrasado.</div>'}`; }},
  lista_prox:{t:'Lista: próximos 15 dias',tam:'card',ok:()=>pode('agenda','ver'),f:()=>{ const a=evPend().filter(e=>e.data>=hoje()&&diasEntre(hoje(),e.data)<=15).sort((x,y)=>(x.data+(x.hora||'')).localeCompare(y.data+(y.hora||''))); return `<h3>Próximos 15 dias</h3>${a.map(itemEvento).join('')||'<div class="empty">Nada agendado.</div>'}`; }},
  lista_parados:{t:'Lista: processos sem andamento há 90 dias',tam:'card',ok:()=>pode('processos','ver'),f:()=>`<h3>Processos sem andamento há 90 dias ou mais</h3>${procParados().slice(0,12).map(x=>`<div class="list-item" style="cursor:pointer" onclick="abrirProcesso('${x.p.id}')"><span class="grow"><b>${esc(x.p.acao||'Processo')}</b><br><span class="muted">${esc(x.p.numero||'')} · ${esc(nomeCli(x.p.cliente_id))}</span></span><span class="pill wait">${x.dias} dias</span></div>`).join('')||'<div class="empty">Nenhum processo parado.</div>'}`},
  por_status:{t:'Lista: processos por situação',tam:'card',ok:()=>pode('processos','ver'),f:()=>listaContagem('Processos por situação',Object.keys(STATUS_PROC).map(k=>[k,S.processos.filter(p=>p.status===k).length,STATUS_PROC[k]]).filter(x=>x[1]),k=>`Object.assign(PF,PF0(),{status:'${k}'});S.view='p_processos';render()`)},
  por_etiqueta:{t:'Lista: processos por etiqueta',tam:'card',ok:()=>pode('processos','ver'),f:()=>listaContagem('Processos por etiqueta',(S.etiquetas||[]).map(e=>[e.nome,S.processos.filter(p=>(p.etiquetas||[]).includes(e.nome)).length,e.nome]).filter(x=>x[1]).sort((a,b)=>b[1]-a[1]),k=>`Object.assign(PF,PF0(),{status:'',etqs:['${esc(k)}']});S.view='p_processos';render()`)},
  por_comarca:{t:'Lista: processos ativos por comarca',tam:'card',ok:()=>pode('processos','ver'),f:()=>{ const c={}; S.processos.filter(procAtivo).forEach(p=>{ const k=p.comarca||'—'; c[k]=(c[k]||0)+1; }); return listaContagem('Processos ativos por comarca',Object.entries(c).sort((a,b)=>b[1]-a[1]).map(([k,n])=>[k,n,k==='—'?'Sem comarca':k]),k=>`Object.assign(PF,PF0(),{comarca:'${esc(k==='—'?'':k)}'});S.view='p_processos';render()`); }},
  ult_and:{t:'Lista: últimos andamentos',tam:'card',ok:()=>pode('processos','ver'),f:()=>`<h3>Últimos andamentos</h3>${S.andamentos.slice(0,10).map(a=>{ const p=byId(S.processos,a.processo_id); return `<div class="list-item" style="cursor:pointer" onclick="abrirProcesso('${a.processo_id}')"><span class="grow"><b>${esc(a.descricao.slice(0,70))}</b><br><span class="muted">${fdata(a.data)} · ${esc(p?.numero||'')} · ${esc(nomeCli(p?.cliente_id))}</span></span></div>`; }).join('')||'<div class="empty">Nenhum andamento.</div>'}`},
};
PAINEL_PADRAO.proc = ['cli_ativos','proc_ativos','prazos_atras','prox15','lista_atras','lista_prox','lista_parados','por_status'].map(id=>({id}));
const JANELA = {atrasados:'Atrasados', hoje:'Hoje', d7:'Próximos 7 dias', d15:'Próximos 15 dias', d30:'Próximos 30 dias', mes:'Neste mês', pend:'Todos pendentes', conc_mes:'Concluídos neste mês'};
function procFiltrar(c){
  const h=hoje();
  if(c.fonte==='eventos'){ let E=S.eventos.slice(); if(c.evTipo) E=E.filter(e=>e.tipo===c.evTipo);
    const j=c.janela||'pend', dd=e=>diasEntre(h,e.data);
    E = j==='conc_mes' ? E.filter(e=>e.concluido && (e.concluido_em||e.data).slice(0,7)===h.slice(0,7)) : E.filter(e=>!e.concluido).filter(e=> j==='atrasados'?e.data<h : j==='hoje'?e.data===h : j==='d7'?(e.data>=h&&dd(e)<=7) : j==='d15'?(e.data>=h&&dd(e)<=15) : j==='d30'?(e.data>=h&&dd(e)<=30) : j==='mes'?e.data.slice(0,7)===h.slice(0,7) : true);
    return E.sort((a,b)=>(a.data+(a.hora||'')).localeCompare(b.data+(b.hora||''))); }
  if(c.fonte==='clientes'){ let C=S.clientes.slice(); if(c.ativo!=='') C=C.filter(x=>String(x.ativo!==false?1:0)===(c.ativo??'1')); if(c.tipoCli) C=C.filter(x=>(x.tipo||'PF')===c.tipoCli); if(c.cidade) C=C.filter(x=>(x.cidade||'').toLowerCase()===c.cidade.toLowerCase()); return C; }
  if(c.fonte==='andamentos'){ const lim=addDias(h,-(Number(c.dias)||30)); let A=S.andamentos.filter(a=>a.data>=lim); if(c.andTipo) A=A.filter(a=>a.tipo===c.andTipo); return A; }
  let P=S.processos.slice();
  if(c.status==='ativos'||c.status==null) P=P.filter(procAtivo); else if(c.status) P=P.filter(p=>p.status===c.status);
  if(c.etqs?.length) P=P.filter(p=>c.etqs.some(e=>(p.etiquetas||[]).includes(e)));
  if(c.comarca) P=P.filter(p=>p.comarca===c.comarca); if(c.sistema) P=P.filter(p=>p.sistema===c.sistema);
  if(c.semAnd) P=P.filter(p=>{ const u=ultimoAnd(p.id); const ref=u?u.data:(p.distribuicao||p.created_at.slice(0,10)); return diasEntre(ref,h)>=Number(c.semAnd); });
  return P;
}
CUSTOM.proc = {
  widget: c => ({ t:c.titulo, tam:c.tam||'kpi', ok:()=>pode(c.fonte==='eventos'?'agenda':c.fonte==='clientes'?'clientes':'processos','ver'),
    f: c2 => { const R=procFiltrar(c2), tam=c2.tam||'kpi';
      if(tam==='kpi') return kpiHtml(c2.titulo, R.length, '', c2.fonte==='eventos'&&c2.janela==='atrasados'&&R.length?'neg':'');
      const itens = c2.fonte==='eventos' ? R.slice(0,15).map(itemEvento).join('')
        : c2.fonte==='clientes' ? R.slice(0,15).map(x=>`<div class="list-item" style="cursor:pointer" onclick="abrirCliente('${x.id}')"><span class="grow"><b>${esc(x.nome)}</b><br><span class="muted">${esc(x.cidade||'')}</span></span></div>`).join('')
        : c2.fonte==='andamentos' ? R.slice(0,15).map(a=>{ const p=byId(S.processos,a.processo_id); return `<div class="list-item" style="cursor:pointer" onclick="abrirProcesso('${a.processo_id}')"><span class="grow">${esc(a.descricao.slice(0,70))}<br><span class="muted">${fdata(a.data)} · ${esc(p?.numero||'')}</span></span></div>`; }).join('')
        : R.slice(0,15).map(p=>`<div class="list-item" style="cursor:pointer" onclick="abrirProcesso('${p.id}')"><span class="grow"><b>${esc(p.numero||'sem número')}</b><br><span class="muted">${esc(p.acao||'')} · ${esc(nomeCli(p.cliente_id))}</span></span>${pillStatus(p.status)}</div>`).join('');
      return `<h3>${esc(c2.titulo)} (${R.length})</h3>${itens||'<div class="empty">Nada.</div>'}${R.length>15?`<div class="muted" style="padding:6px 0">e mais ${R.length-15}…</div>`:''}`; },
    ir: c2 => { if(c2.fonte==='eventos'){ AG.tipo=c2.evTipo||''; AG.modo='lista'; S.view='p_agenda'; }
      else if(c2.fonte==='clientes'){ Object.assign(CF,CF0(),{ativo:c2.ativo??'1',tipo:c2.tipoCli||'',cidade:c2.cidade||''}); S.view='p_clientes'; }
      else if(c2.fonte==='processos'){ Object.assign(PF,PF0(),{status:c2.status??'ativos',etqs:c2.etqs||[],comarca:c2.comarca||'',sistema:c2.sistema||'',semAnd:c2.semAnd||''}); S.view='p_processos'; }
      else return; render(); } }),
  form: c => { const comarcas=[...new Set(S.processos.map(p=>p.comarca).filter(Boolean))].sort(), cidades=[...new Set(S.clientes.map(x=>x.cidade).filter(Boolean))].sort();
    const f=c.fonte||'processos';
    return `<div class="fgrid">
    <label class="f s2"><span>Nome do indicador</span><input id="ciT" value="${esc(c.titulo||'')}" placeholder="Ex.: Processos de família ativos"></label>
    <label class="f s2"><span>Contar</span><select id="ciF"><option value="processos">Processos</option><option value="eventos" ${f==='eventos'?'selected':''}>Prazos e compromissos</option><option value="clientes" ${f==='clientes'?'selected':''}>Clientes</option><option value="andamentos" ${f==='andamentos'?'selected':''}>Andamentos</option></select></label>
    <div class="s2" id="ciProc"><div class="fgrid">
      <label class="f"><span>Situação</span><select id="ciSt"><option value="ativos">Ativos</option><option value="" ${c.status===''?'selected':''}>Todas</option>${Object.entries(STATUS_PROC).map(([k,v])=>`<option value="${k}" ${c.status===k?'selected':''}>${v}</option>`).join('')}</select></label>
      <div class="f"><span style="display:block;font-size:12.5px;color:var(--ink2);margin-bottom:4px">Etiquetas</span>${msHtml('ciEtq',(S.etiquetas||[]).map(e=>[e.nome,e.nome]),c.etqs||[])}</div>
      <label class="f"><span>Comarca</span><select id="ciCom"><option value="">Todas</option>${comarcas.map(x=>`<option ${c.comarca===x?'selected':''}>${esc(x)}</option>`).join('')}</select></label>
      <label class="f"><span>Sistema</span><select id="ciSis"><option value="">Todos</option>${SISTEMAS.map(x=>`<option ${c.sistema===x?'selected':''}>${x}</option>`).join('')}</select></label>
      <label class="f"><span>Sem andamento há</span><select id="ciSem"><option value="">Qualquer</option>${[30,60,90,180,365].map(d=>`<option value="${d}" ${String(c.semAnd)===String(d)?'selected':''}>${d}+ dias</option>`).join('')}</select></label></div></div>
    <div class="s2" id="ciEv"><div class="fgrid">
      <label class="f"><span>Tipo</span><select id="ciEvT"><option value="">Todos</option>${Object.entries(TIPOS_EV).map(([k,v])=>`<option value="${k}" ${c.evTipo===k?'selected':''}>${v}</option>`).join('')}</select></label>
      <label class="f"><span>Quando</span><select id="ciJan">${Object.entries(JANELA).map(([k,v])=>`<option value="${k}" ${(c.janela||'pend')===k?'selected':''}>${v}</option>`).join('')}</select></label></div></div>
    <div class="s2" id="ciCli"><div class="fgrid">
      <label class="f"><span>Situação</span><select id="ciAt"><option value="1">Ativos</option><option value="0" ${c.ativo==='0'?'selected':''}>Inativos</option><option value="" ${c.ativo===''?'selected':''}>Todos</option></select></label>
      <label class="f"><span>Tipo</span><select id="ciTc"><option value="">PF e PJ</option><option ${c.tipoCli==='PF'?'selected':''}>PF</option><option ${c.tipoCli==='PJ'?'selected':''}>PJ</option></select></label>
      <label class="f"><span>Cidade</span><select id="ciCid"><option value="">Todas</option>${cidades.map(x=>`<option ${c.cidade===x?'selected':''}>${esc(x)}</option>`).join('')}</select></label></div></div>
    <div class="s2" id="ciAnd"><div class="fgrid">
      <label class="f"><span>Tipo</span><select id="ciAT"><option value="">Todos</option>${Object.entries(TIPOS_AND).map(([k,v])=>`<option value="${k}" ${c.andTipo===k?'selected':''}>${v}</option>`).join('')}</select></label>
      <label class="f"><span>Nos últimos</span><select id="ciDias">${[7,15,30,60,90].map(d=>`<option value="${d}" ${String(c.dias||30)===String(d)?'selected':''}>${d} dias</option>`).join('')}</select></label></div></div>
    <p class="muted s2" style="font-size:12.5px;margin:0">Em "Personalizar", o tamanho "Número" mostra só a contagem; "Médio" ou "Largura total" mostram a lista.</p></div>`; },
  ligar: () => { const t=()=>{ const f=$('#ciF').value; $('#ciProc').classList.toggle('hidden',f!=='processos'); $('#ciEv').classList.toggle('hidden',f!=='eventos'); $('#ciCli').classList.toggle('hidden',f!=='clientes'); $('#ciAnd').classList.toggle('hidden',f!=='andamentos'); }; $('#ciF').onchange=t; t(); },
  ler: () => { const f=$('#ciF').value, o={titulo:$('#ciT').value.trim(), fonte:f};
    if(f==='processos') Object.assign(o,{status:$('#ciSt').value, etqs:msLer('ciEtq'), comarca:$('#ciCom').value, sistema:$('#ciSis').value, semAnd:$('#ciSem').value});
    if(f==='eventos') Object.assign(o,{evTipo:$('#ciEvT').value, janela:$('#ciJan').value});
    if(f==='clientes') Object.assign(o,{ativo:$('#ciAt').value, tipoCli:$('#ciTc').value, cidade:$('#ciCid').value});
    if(f==='andamentos') Object.assign(o,{andTipo:$('#ciAT').value, dias:$('#ciDias').value});
    return o; },
};

function itemEvento(e){
  const st=evStatus(e), p=byId(S.processos,e.processo_id);
  return `<div class="list-item"><input type="checkbox" ${e.concluido?'checked':''} ${pode('agenda','editar')?'':'disabled'} title="Concluído" onchange="concluirComConfirma('${e.id}',this)">
    <span class="grow" style="cursor:pointer" onclick="${pode('agenda','editar')?`formEvento('${e.id}')`:''}"><b>${esc(e.titulo)}</b> <span class="pill" style="background:${(COR_EV[e.tipo]||'#5f6670')}22;color:${e.tipo==='prazo'?'#8a6500':(COR_EV[e.tipo]||'#5f6670')};border:1px solid ${(COR_EV[e.tipo]||'#5f6670')}66">${TIPOS_EV[e.tipo]||e.tipo}</span><br>
    <span class="muted">${fdata(e.data)}${e.hora?' às '+e.hora.slice(0,5):''}${p?' · '+esc(p.numero||p.acao||''):''}${(e.cliente_id||p?.cliente_id)?' · '+esc(nomeCli(e.cliente_id||p.cliente_id)):''}</span></span>
    <span class="pill ${st.cls}">${st.t}</span></div>`;
}

/* =====================================================================
   CLIENTES
   ===================================================================== */
const CF0 = () => ({busca:'', ativo:'1', tipo:'', cidade:'', uf:'', comProc:'', aReceber:'', etq:'', cad:'', aniv:'', rep:'', ordem:'nome'});
Object.assign(CF, CF0(), CF);
function nAtivosCF(){ const P=CF0(); return Object.keys(P).filter(k=>k!=='busca'&&k!=='ordem'&&CF[k]!==P[k]).length; }
VIEWS.p_clientes = () => {
  const cidades=[...new Set(S.clientes.map(c=>c.cidade).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
  const ufs=[...new Set(S.clientes.map(c=>c.uf).filter(Boolean))].sort();
  const sel=(id,opts,v)=>`<select id="${id}">${opts.map(([k,t])=>`<option value="${esc(k)}" ${String(v)===String(k)?'selected':''}>${esc(t)}</option>`).join('')}</select>`;
  $('#view').innerHTML = `<div class="filters">
    <input id="cfB" data-fid="cfB" placeholder="Buscar por nome, CPF, telefone, cidade, e-mail..." value="${esc(CF.busca)}" style="min-width:300px">
    <span class="grow"></span><span class="muted" id="cfN"></span>
    <button class="btn" onclick="exportarClientes('excel')">Exportar Excel</button><button class="btn" onclick="exportarClientes('pdf')">PDF / imprimir</button></div>
  ${caixaFiltros('cli', `<div class="card no-print" style="margin-bottom:14px"><div class="filters" style="margin:0">
    ${sel('cfA',[['1','Ativos'],['0','Inativos'],['','Ativos e inativos']],CF.ativo)}
    ${sel('cfT',[['','PF e PJ'],['PF','Pessoa física'],['PJ','Pessoa jurídica']],CF.tipo)}
    ${sel('cfCid',[['','Todas as cidades']].concat(cidades.map(c=>[c,c])),CF.cidade)}
    ${ufs.length>1?sel('cfUf',[['','Todos os estados']].concat(ufs.map(c=>[c,c])),CF.uf):''}
    ${sel('cfP',[['','Com ou sem processos'],['sim','Com processo ativo'],['qualquer','Com algum processo'],['nao','Sem processos']],CF.comProc)}
    ${(S.etiquetas||[]).length?sel('cfE',[['','Qualquer etiqueta']].concat(S.etiquetas.map(e=>[e.nome,'Processo com: '+e.nome])),CF.etq):''}
    ${verFin()?sel('cfR',[['','Com ou sem valores'],['sim','Com valores a receber'],['atraso','Com parcelas em atraso']],CF.aReceber):''}
    ${sel('cfC',[['','Cadastrados em qualquer data'],['30','Cadastrados nos últimos 30 dias'],['90','Nos últimos 90 dias'],['365','No último ano']],CF.cad)}
    ${sel('cfRep',[['','Representação: todos'],['revisar','Revisar: família/alimentos sem nascimento'],['sem','Menor/incapaz/PJ sem representante'],['com','Representados (menores, incapazes, PJ)']],CF.rep)}
    ${sel('cfAn',[['','Aniversário: todos'],['mes','Aniversariantes do mês'],['prox','Aniversário nos próximos 15 dias']],CF.aniv)}
    <span class="muted">Ordenar</span>${sel('cfO',[['nome','Nome (A-Z)'],['recentes','Cadastro mais recente'],['procs','Mais processos']],CF.ordem)}
    <button class="btn" id="cfLimpa">Limpar filtros</button></div></div>`, nAtivosCF())}
  <div class="card" style="padding:0"><div class="tbl-wrap" style="max-height:72vh"><table><thead><tr><th>Cliente</th><th>CPF / CNPJ</th><th>Contato</th><th>Cidade</th><th class="num">Processos</th>${verFin()?'<th class="num">A receber</th>':''}</tr></thead><tbody id="cfBody"></tbody></table></div></div>`;
  const aRec = c => S.lanc.filter(l=>l.cliente_id===c.id&&l.tipo==='receita'&&!l.pago);
  const pintar=()=>{
    const b=CF.busca.toLowerCase().trim(), bd=b.replace(/\D/g,''), h=hoje();
    let C=S.clientes.filter(c=> CF.ativo==='' || String(c.ativo!==false?1:0)===CF.ativo);
    if(CF.tipo) C=C.filter(c=>(c.tipo||'PF')===CF.tipo);
    if(CF.cidade) C=C.filter(c=>c.cidade===CF.cidade);
    if(CF.uf) C=C.filter(c=>c.uf===CF.uf);
    if(CF.comProc==='sim') C=C.filter(c=>procsDoCli(c.id).some(procAtivo)); else if(CF.comProc==='qualquer') C=C.filter(c=>procsDoCli(c.id).length); else if(CF.comProc==='nao') C=C.filter(c=>!procsDoCli(c.id).length);
    if(CF.etq) C=C.filter(c=>procsDoCli(c.id).some(p=>(p.etiquetas||[]).includes(CF.etq)));
    if(CF.aReceber==='sim') C=C.filter(c=>aRec(c).length); else if(CF.aReceber==='atraso') C=C.filter(c=>aRec(c).some(l=>(l.vencimento||l.data)<h));
    if(CF.cad) C=C.filter(c=>(c.created_at||'').slice(0,10)>=addDias(h,-Number(CF.cad)));
    const FAM=/aliment|fam[ií]lia|guarda|div[oó]rcio|investiga[cç][aã]o de paternidade|regulamenta[cç][aã]o de visita|ECA|inf[aâ]ncia/i;
    if(CF.rep==='revisar') C=C.filter(c=>(c.tipo||'PF')==='PF' && !c.nascimento && !c.representante_id && procsDoCli(c.id).some(p=>FAM.test((p.acao||'')+' '+(p.vara||''))));
    else if(CF.rep==='sem') C=C.filter(c=>precisaRep(c) && !c.representante_id);
    else if(CF.rep==='com') C=C.filter(c=>precisaRep(c));
    if(CF.aniv==='mes') C=C.filter(c=>c.nascimento && c.nascimento.slice(5,7)===h.slice(5,7));
    else if(CF.aniv==='prox') C=C.filter(c=>{ if(!c.nascimento) return false; for(let i=0;i<=15;i++){ if(addDias(h,i).slice(5)===c.nascimento.slice(5)) return true; } return false; });
    if(b) C=C.filter(c=>buscaOk(nomeCliExib(c)+' '+(c.cidade||'')+' '+(c.email||'')+' '+(c.bairro||'')+' '+(c.profissao||''),b) || (bd && ((c.documento||'').replace(/\D/g,'').includes(bd) || (c.telefone||'').replace(/\D/g,'').includes(bd))));
    C.sort(CF.ordem==='recentes'?(a,b)=>(b.created_at||'').localeCompare(a.created_at||''):CF.ordem==='procs'?(a,b)=>procsDoCli(b.id).length-procsDoCli(a.id).length:(a,b)=>a.nome.localeCompare(b.nome));
    $('#cfN').textContent=C.length+' cliente(s)'; CLI_FILTRADOS=C;
    $('#cfBody').innerHTML = C.map(c=>{ const aR=aRec(c).reduce((s,l)=>s+Number(l.valor),0);
      return `<tr style="cursor:pointer" onclick="abrirCliente('${c.id}')"><td><b>${esc(c.nome)}</b>${c.tipo==='PJ'?' <span class="pill neu">PJ</span>':''}${c.ativo===false?' <span class="pill neu">inativo</span>':''}${precisaRep(c)?(c.representante_id?` <span class="pill neu" title="Representado por ${esc(nomeCli(c.representante_id))}">${(c.tipo||'PF')==='PJ'?'PJ':'menor'}</span><br><span class="muted" style="font-size:12.5px">rep. ${esc(nomeCliPuro(c.representante_id))}${c.representante_qualidade?' ('+esc(c.representante_qualidade)+')':''}</span>`:' <span class="pill late">sem representante</span>'):''}</td><td>${esc(c.documento||'')}</td><td>${esc(c.telefone||'')}${c.email?'<br><span class="muted">'+esc(c.email)+'</span>':''}</td><td>${esc(c.cidade||'')}${c.uf?'/'+esc(c.uf):''}</td><td class="num">${procsDoCli(c.id).length||''}</td>${verFin()?`<td class="num">${aR?brl(aR):''}</td>`:''}</tr>`; }).join('') || '<tr><td colspan="6" class="empty">Nenhum cliente com esses filtros.</td></tr>';
  };
  const liga={cfRep:'rep',cfA:'ativo',cfT:'tipo',cfCid:'cidade',cfUf:'uf',cfP:'comProc',cfE:'etq',cfR:'aReceber',cfC:'cad',cfAn:'aniv',cfO:'ordem'};
  Object.entries(liga).forEach(([id,k])=>{ if($('#'+id)) $('#'+id).onchange=()=>{ CF[k]=$('#'+id).value; pintar(); }; });
  $('#cfLimpa').onclick=()=>{ Object.assign(CF,CF0(),{busca:CF.busca}); VIEWS.p_clientes(); };
  $('#cfB').oninput=()=>{ CF.busca=$('#cfB').value; pintar(); };
  pintar(); $('#cfB').focus();
};
let CLI_FILTRADOS=[];
/* colunas disponíveis para exportar/imprimir a lista de clientes */
function colunasCliente(){
  const h=hoje(), rep=c=>byId(S.clientes,c.representante_id), ab=c=>S.lanc.filter(l=>l.cliente_id===c.id&&l.tipo==='receita'&&!l.pago);
  const cols=[
    ['nome','Nome',c=>nomeCliExib(c)],['tipo','Tipo',c=>c.tipo||'PF'],['doc','CPF / CNPJ',c=>c.documento||''],['rg','RG',c=>[c.rg,c.orgao_rg].filter(Boolean).join(' ')],
    ['nasc','Nascimento',c=>fdata(c.nascimento)||''],['nac','Nacionalidade',c=>generoTexto(c,c.nacionalidade||'')],['ec','Estado civil',c=>generoTexto(c,c.estado_civil||'')],
    ['prof','Profissão',c=>generoTexto(c,c.profissao||'')],['tel','Telefone',c=>c.telefone||''],['email','E-mail',c=>c.email||''],
    ['end','Endereço',c=>c.endereco||montarEndereco(c)||''],['cid','Cidade/UF',c=>[c.cidade,c.uf].filter(Boolean).join('/')],['cep','CEP',c=>c.cep||''],
    ['rep','Representante',c=>rep(c)?[rep(c).nome,c.representante_qualidade].filter(Boolean).join(' · '):''],
    ['nproc','Processos',c=>procsDoCli(c.id).length],['nativ','Processos ativos',c=>procsDoCli(c.id).filter(procAtivo).length],
    ['nums','Nº dos processos',c=>procsDoCli(c.id).map(p=>p.numero).filter(Boolean).join('; ')],
    ['sit','Situação',c=>c.ativo===false?'Inativo':'Ativo'],['cad','Cadastrado em',c=>fdata((c.created_at||'').slice(0,10))],['obs','Observações',c=>c.obs||'']];
  if(verFin()) cols.push(['arec','A receber',c=>Math.round(ab(c).reduce((a,l)=>a+Number(l.valor),0)*100)/100,true],['atr','Em atraso',c=>Math.round(ab(c).filter(l=>(l.vencimento||l.data)<h).reduce((a,l)=>a+Number(l.valor),0)*100)/100,true]);
  return cols;
}
const COLS_PRESET={contato:['nome','doc','tel','email','cid'],cadastro:['nome','doc','rg','nasc','ec','prof','end'],processos:['nome','doc','nativ','nums'],financeiro:['nome','doc','tel','arec','atr'],tudo:null};
function filtrosClienteTexto(){ const P0=CF0(), nomes={ativo:'Situação',tipo:'Tipo',cidade:'Cidade',uf:'UF',comProc:'Processos',aReceber:'Valores',etq:'Etiqueta',cad:'Cadastro (dias)',aniv:'Aniversário',rep:'Representação',busca:'Busca'};
  const vals={ativo:{'1':'ativos','0':'inativos','':'ativos e inativos'},comProc:{sim:'com processo ativo',qualquer:'com algum processo',nao:'sem processos'},aReceber:{sim:'com valores a receber',atraso:'com parcelas em atraso'},aniv:{mes:'aniversariantes do mês',prox:'aniversário nos próximos 15 dias'}};
  return Object.keys(nomes).filter(k=>CF[k]!==P0[k]||k==='ativo').filter(k=>CF[k]!==''||k==='ativo').map(k=>nomes[k]+': '+(vals[k]?.[CF[k]]??CF[k])).join(' · '); }
/* ===== relatório de lista (clientes, processos): escolha de colunas, Excel ou PDF com layout próprio ===== */
function relatorioLista({modo, itens, cols, presets, filtrosTxt, lsKey, padrao, titulo, arquivo, largas=[]}){
  if(!itens.length){ toast('Nenhum item na lista para exportar.'); return; }
  let sel=lsGet(lsKey,padrao).split(',').filter(k=>cols.some(c=>c[0]===k));
  abrirModal(`<h3>${modo==='pdf'?'Imprimir / PDF':'Exportar Excel'} · ${itens.length} ${esc(titulo.toLowerCase().replace('relatório de ',''))}</h3>
  <p class="muted" style="margin-top:0;font-size:12.5px">${esc(filtrosTxt)}</p>
  <div class="row" style="margin-bottom:8px;flex-wrap:wrap"><span class="muted">Modelos:</span>${presets.map(([k,t])=>`<button class="btn sm" type="button" data-cp="${k}">${t}</button>`).join('')}<button class="btn sm" type="button" data-cp="*">Todas as colunas</button></div>
  <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:2px 12px" id="cpBox">${cols.map(([k,t])=>`<label class="chk" style="margin:2px 0"><input type="checkbox" value="${k}" ${sel.includes(k)?'checked':''}> ${esc(t)}</label>`).join('')}</div>
  ${modo==='pdf'?`<div class="row" style="margin-top:12px;flex-wrap:wrap"><span class="muted">Página:</span><label class="chk" style="margin:0"><input type="radio" name="cpOri" value="auto" checked> Automática</label><label class="chk" style="margin:0"><input type="radio" name="cpOri" value="portrait"> Retrato</label><label class="chk" style="margin:0"><input type="radio" name="cpOri" value="landscape"> Paisagem</label></div>`:''}
  <div class="err" id="cpErr"></div>
  <div class="modal-actions"><button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" id="cpOk">${modo==='pdf'?'Gerar PDF / imprimir':'Baixar Excel'}</button></div>`,{medio:true});
  document.querySelectorAll('[data-cp]').forEach(b=>b.onclick=()=>{ const k=b.dataset.cp, p=k==='*'?null:(presets.find(x=>x[0]===k)||[])[2]; document.querySelectorAll('#cpBox input').forEach(i=>i.checked=!p||p.includes(i.value)); });
  $('#cpOk').onclick=()=>{
    const ks=[...document.querySelectorAll('#cpBox input:checked')].map(i=>i.value); if(!ks.length){ $('#cpErr').textContent='Escolha ao menos uma coluna.'; return; }
    lsSet(lsKey,ks.join(',')); const usa=cols.filter(c=>ks.includes(c[0]));
    if(modo==='excel'){
      const rows=itens.map(x=>Object.fromEntries(usa.map(([k,t,f])=>[t,f(x)])));
      const wb=XLSX.utils.book_new(); const ws=XLSX.utils.json_to_sheet(rows);
      ws['!cols']=usa.map(([k,t])=>({wch:Math.min(50,Math.max(t.length+2,...rows.map(r=>String(r[t]??'').length+1)))}));
      XLSX.utils.book_append_sheet(wb,ws,arquivo.slice(0,30));
      XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([[titulo+' · Barbosa e Biondi Advogados'],['Gerado em',new Date().toLocaleString('pt-BR')],['Total',itens.length],['Filtros',filtrosTxt]]),'Filtros');
      XLSX.writeFile(wb,`${arquivo} ${hoje()}.xlsx`); modalSujo=false; fecharModal(); return;
    }
    let ori=document.querySelector('input[name=cpOri]:checked').value; if(ori==='auto') ori=usa.length>5||ks.some(k=>largas.includes(k))?'landscape':'portrait';
    const td=(v,num)=>`<td class="${num?'n':''}">${num?(v===''||v==null?'':brl(v)):esc(String(v??''))}</td>`;
    const html=`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(arquivo)} ${hoje()}</title><style>
      @page{size:A4 ${ori};margin:12mm}
      body{font-family:"Segoe UI",system-ui,sans-serif;color:#1d2430;font-size:${usa.length>7?'9':'10.5'}pt;margin:0}
      header{display:flex;align-items:center;gap:14px;border-bottom:2px solid #173b7d;padding-bottom:8px;margin-bottom:10px}
      header img{height:34px} header h1{font-size:14pt;margin:0;color:#173b7d} header .sub{font-size:8.5pt;color:#5f6670}
      table{width:100%;border-collapse:collapse} thead{display:table-header-group}
      th{background:#eef2f8;color:#173b7d;text-align:left;font-size:8pt;text-transform:uppercase;letter-spacing:.03em;padding:5px 6px;border-bottom:1px solid #c9d3e3}
      td{padding:4px 6px;border-bottom:1px solid #e6e9ef;vertical-align:top} tr{page-break-inside:avoid} tbody tr:nth-child(even) td{background:#fafbfd}
      td:first-child{font-weight:600;white-space:nowrap} td.n,th.n{text-align:right;white-space:nowrap}
      footer{margin-top:8px;font-size:8pt;color:#8a919b}
    </style></head><body>
      <header><img src="${location.origin+location.pathname.replace(/[^/]*$/,'')}logo.png"><div><h1>${esc(titulo)}</h1><div class="sub">${itens.length} registro(s) · ${esc(filtrosTxt)} · gerado em ${new Date().toLocaleString('pt-BR')}</div></div></header>
      <table><thead><tr>${usa.map(([k,t,f,num])=>`<th class="${num?'n':''}">${esc(t)}</th>`).join('')}</tr></thead>
      <tbody>${itens.map(x=>`<tr>${usa.map(([k,t,f,num])=>td(f(x),num)).join('')}</tr>`).join('')}</tbody></table>
      <footer>Barbosa e Biondi Advogados · documento de uso interno, contém dados pessoais (LGPD)</footer></body></html>`;
    modalSujo=false; fecharModal();
    const fr=document.createElement('iframe'); fr.style.cssText='position:fixed;right:0;bottom:0;width:0;height:0;border:0'; document.body.appendChild(fr);
    fr.contentDocument.open(); fr.contentDocument.write(html); fr.contentDocument.close();
    const go=()=>{ fr.contentWindow.focus(); fr.contentWindow.print(); setTimeout(()=>fr.remove(),60000); };
    const img=fr.contentDocument.querySelector('img'); if(img && !img.complete){ img.onload=go; img.onerror=go; } else setTimeout(go,200);
  };
}
window.exportarClientes = (modo='pdf') => relatorioLista({modo, itens:CLI_FILTRADOS, cols:colunasCliente(),
  presets:[['contato','Contatos',COLS_PRESET.contato],['cadastro','Dados cadastrais',COLS_PRESET.cadastro],['processos','Processos',COLS_PRESET.processos],...(verFin()?[['financeiro','Financeiro',COLS_PRESET.financeiro]]:[])],
  filtrosTxt:filtrosClienteTexto(), lsKey:'fbb_cli_cols', padrao:'nome,doc,tel,cid,nativ', titulo:'Relatório de clientes', arquivo:'Clientes', largas:['end','nums','rep']});
/* processos */
let PROC_FILTRADOS=[];
function colunasProcesso(){
  const proxEv=p=>(S.eventos||[]).filter(e=>e.processo_id===p.id&&!e.concluido&&e.data>=hoje()).sort((a,b)=>a.data.localeCompare(b.data))[0];
  return [
    ['num','Número',p=>p.numero||'sem nº'],['cli','Cliente',p=>nomeCli(p.cliente_id)],['acao','Ação / classe',p=>p.acao||''],['polo','Polo do cliente',p=>p.polo||''],
    ['parte','Parte contrária',p=>p.parte_contraria||''],['sit','Situação',p=>STATUS_PROC[p.status]||p.status||''],['sis','Sistema',p=>p.sistema||''],['trib','Tribunal',p=>p.tribunal||''],
    ['com','Comarca',p=>p.comarca||''],['vara','Juízo / vara',p=>p.vara||''],['dist','Distribuição',p=>fdata(p.distribuicao)||''],['valor','Valor da causa',p=>p.valor_causa==null?'':Number(p.valor_causa),true],
    ['etq','Etiquetas',p=>(p.etiquetas||[]).join(', ')],['sig','Segredo de justiça',p=>p.segredo?'Sim':''],['vinc','Números vinculados',p=>(p.numeros_vinculados||[]).map(v=>typeof v==='string'?v:[v.numero,v.tipo].filter(Boolean).join(' ')).join('; ')],
    ['uand','Último andamento',p=>{ const a=ultimoAnd(p.id); return a?fdata(a.data)+' · '+(a.descricao||a.tipo||''):''; }],
    ['prox','Próximo prazo/compromisso',p=>{ const e=proxEv(p); return e?fdata(e.data)+' · '+(e.titulo||''):''; }],['obs','Observações',p=>p.obs||'']];
}
function filtrosProcessoTexto(){ const P0=PF0(), nomes={status:'Situação',cliente:'Cliente',comarca:'Comarca',tribunal:'Tribunal',sistema:'Sistema',polo:'Polo',etqs:'Etiquetas',sigilo:'Sigilo',distDe:'Distribuídos de',distAte:'até',semAnd:'Sem andamento (dias)',prazo:'Prazos',numero:'Número',busca:'Busca'};
  return Object.keys(nomes).filter(k=>JSON.stringify(PF[k])!==JSON.stringify(P0[k])||k==='status').map(k=>{ let v=PF[k]; if(k==='cliente') v=nomeCli(v); else if(k==='status') v=v==='ativos'?'ativos':v===''?'todas':(STATUS_PROC[v]||v); else if(Array.isArray(v)) v=v.join(', '); else if(/^\d{4}-\d\d-\d\d$/.test(v)) v=fdata(v); return v===''?null:nomes[k]+': '+v; }).filter(Boolean).join(' · '); }
window.exportarProcessos = (modo='pdf') => relatorioLista({modo, itens:PROC_FILTRADOS, cols:colunasProcesso(),
  presets:[['basico','Básico',['num','cli','acao','sit','com']],['forum','Fórum',['num','cli','trib','com','vara','sis']],['andamento','Andamento',['num','cli','sit','uand','prox']],['partes','Partes',['num','cli','polo','parte','acao']]],
  filtrosTxt:filtrosProcessoTexto(), lsKey:'fbb_proc_cols', padrao:'num,cli,acao,sit,com', titulo:'Relatório de processos', arquivo:'Processos', largas:['vara','uand','prox','vinc','obs','parte']});
window.abrirCliente = id => { S.cliAtual=id; S.view='p_cliente'; render(); window.scrollTo(0,0); };

VIEWS.p_cliente = () => {
  const c=byId(S.clientes,S.cliAtual); if(!c){ S.view='p_clientes'; return render(); }
  const P=procsDoCli(c.id), L=S.lanc.filter(l=>l.cliente_id===c.id && l.tipo!=='transferencia');
  const sum=a=>a.reduce((s,l)=>s+Number(l.valor),0);
  const E=S.eventos.filter(e=>!e.concluido && (e.cliente_id===c.id || P.some(p=>p.id===e.processo_id))).sort((a,b)=>a.data.localeCompare(b.data));
  const K=S.contratos.filter(k=>k.cliente_id===c.id);
  const campo=(r,v)=>v?`<div class="list-item"><span class="muted" style="width:150px">${r}</span><span class="grow">${esc(v)}</span></div>`:'';
  const campoH=(r,v)=>v?`<div class="list-item"><span class="muted" style="width:150px">${r}</span><span class="grow">${v}</span></div>`:''; // valor já montado em HTML
  $('#view').innerHTML = `
  <div class="filters"><button class="btn" onclick="S.view='p_clientes';render()">‹ Clientes</button><span class="grow"></span>
    ${pode('clientes','editar')?`<button class="btn" onclick="formCliente('${c.id}')">Editar cadastro</button>`:''}
    ${pode('documentos','gerar')?`<button class="btn" onclick="gerarPara('${c.id}')">Gerar documento</button>`:''}
    ${ehDono()?`<button class="btn" onclick="S.area='fin';lsSet('fbb_area','fin');S.escopo='escritorio';formLanc(null,{tipo:'receita',natureza_honorario:'contratual',cliente_id:'${c.id}'});render()">Lançar honorário</button>`:''}</div>
  <div class="grid g2">
    <div class="card"><h3>Cadastro</h3>
      ${campo('CPF / CNPJ',c.documento)}${campo('RG',c.rg?(c.rg+(c.orgao_rg?' · '+c.orgao_rg:'')):'')}${campo('Nacionalidade',c.nacionalidade)}${campo('Estado civil',c.estado_civil)}${campo('Profissão',c.profissao)}
      ${campo('Nascimento',fdata(c.nascimento))}${campo('Telefone',c.telefone)}${campo('E-mail',c.email)}${campo('Endereço',c.endereco)}${campo('Cidade',c.cidade)}${campo('Observações',c.obs)}${precisaRep(c)?campoH((c.tipo||'PF')==='PJ'?'Representante (assina)':'Representante legal', c.representante_id?`<a style="cursor:pointer;text-decoration:underline" onclick="abrirCliente('${c.representante_id}')">${esc(nomeCli(c.representante_id))}</a> · ${esc(c.representante_qualidade||'')}`:'<span class="neg">não informado</span>'):''}${S.clientes.some(x=>x.representante_id===c.id)?campoH('Representa',S.clientes.filter(x=>x.representante_id===c.id).map(x=>`<a style="cursor:pointer;text-decoration:underline" onclick="abrirCliente('${x.id}')">${esc(x.nome)}</a>`).join(', ')):''}
      ${!c.cpf && !c.documento?'<p class="muted">Cadastro incompleto: preencha CPF, RG e endereço para gerar documentos.</p>':''}</div>
    <div>
      <div class="card"><h3>Processos (${P.length})</h3>${P.map(p=>`<div class="list-item" style="cursor:pointer" onclick="abrirProcesso('${p.id}')"><span class="grow"><b>${esc(p.acao||'Processo')}</b><br><span class="muted">${esc(p.numero||'sem número')}${p.comarca?' · '+esc(p.comarca):''}</span></span>${pillStatus(p.status)}</div>`).join('')||'<div class="empty">Nenhum processo.</div>'}</div>
      ${verFin()?`<div class="card" style="margin-top:14px"><h3>Financeiro do cliente</h3>
        <div class="grid g3"><div class="kpi"><div class="lbl">Recebido</div><div class="val pos">${brl(sum(L.filter(l=>l.tipo==='receita'&&l.pago)))}</div></div>
        <div class="kpi"><div class="lbl">A receber</div><div class="val">${brl(sum(L.filter(l=>l.tipo==='receita'&&!l.pago)))}</div></div>
        <div class="kpi"><div class="lbl">Custas a reembolsar</div><div class="val">${brl(sum(L.filter(l=>l.tipo==='despesa'&&l.reembolsavel&&!l.reembolsado)))}</div></div></div></div>`:''}
      <div class="card" style="margin-top:14px"><h3>Agenda pendente</h3>${E.map(itemEvento).join('')||'<div class="empty">Nada pendente.</div>'}</div>
      ${K.length?`<div class="card" style="margin-top:14px"><h3>Contratos gerados</h3>${K.map(k=>`<div class="list-item"><span class="grow">${esc(k.modelo||'Contrato')} <span class="muted">nº ${esc(k.numero||'')} · ${fdata(k.created_at.slice(0,10))}</span></span>${k.total&&verFin()?'<b>'+brl(k.total)+'</b>':''}</div>`).join('')}</div>`:''}
    </div>
  </div>`;
};

/* ---------- representação (menor, incapaz, pessoa jurídica) ---------- */
const QUALIDADES_REP = ['sua mãe','seu pai','sua genitora','seu genitor','sua tutora','seu tutor','sua curadora','seu curador','sua guardiã','seu guardião','seu sócio-administrador','sua sócia-administradora','seu administrador','sua administradora','seu diretor','sua diretora','seu representante legal','sua representante legal'];
const idadeDe = nasc => { if(!nasc) return null; const h=new Date(), d=new Date(nasc+'T12:00'); let a=h.getFullYear()-d.getFullYear(); const m=h.getMonth()-d.getMonth(); if(m<0||(m===0&&h.getDate()<d.getDate())) a--; return a; };
const ehMenor = c => c && (c.tipo||'PF')==='PF' && (idadeDe(c.nascimento)??99) < 18;
const precisaRep = c => c && ((c.tipo||'PF')==='PJ' || ehMenor(c) || c.incapaz);
/* gênero: o do cadastro; se vazio, deduz pela nacionalidade/estado civil ("brasileira") ou pelo primeiro nome */
const NOMES_M_A = /^(luca|joshua|nicola|andrea|elias|jonas|josias|tobias|matias|isaias|messias|zacarias|ezequias|iuri|juca|bola)$/i;
function generoDe(c){
  if(!c) return '';
  if(c.genero==='F'||c.genero==='M') return c.genero;
  if((c.tipo||'PF')==='PJ') return '';
  const w=((c.nacionalidade||'')+' '+(c.estado_civil||'')).toLowerCase().replace(/\p{L}+\(a\)/gu,'').match(/\p{L}+/gu)||[];
  const fem=w.some(x=>/(eira|ada|ida|úva|ana|esa|ena)$/.test(x)), mas=w.some(x=>/(eiro|ado|ido|úvo|ano|ês|eno)$/.test(x));
  if(fem && !mas) return 'F'; if(mas && !fem) return 'M';
  const pn=(c.nome||'').trim().split(/\s+/)[0]||'';
  if(/a$/i.test(pn) && !NOMES_M_A.test(pn)) return 'F';
  if(/(o|os|el|il|ir|or|ur|son|ton|el|ael|ias|eus|us|i|im|in)$/i.test(pn)) return 'M';
  return '';
}
const flex = (c,m,f,a) => { const g=generoDe(c); return g==='F'?f:g==='M'?m:a; };
/* "casado(a)", "brasileiro(a)", "professor(a)" -> forma do gênero */
function generoTexto(c, txt){
  if(!txt) return txt; const g=generoDe(c); if(!g) return txt;
  return txt.replace(/(\p{L}+)o\(a\)/gu, (_,r)=>r+(g==='F'?'a':'o')).replace(/(\p{L}+)\(a\)/gu, (_,r)=>r+(g==='F'?'a':''));
}
function qualificacaoPF(c){
  const partes=[c.nacionalidade, c.estado_civil, c.profissao].filter(Boolean).map(x=>generoTexto(c,x));
  if(c.rg) partes.push(`${flex(c,'portador','portadora','portador(a)')} da Cédula de Identidade n.º ${c.rg}${c.orgao_rg?', expedida pela '+c.orgao_rg:''}`);
  if(c.documento) partes.push(`${flex(c,'inscrito','inscrita','inscrito(a)')} no CPF sob o n.º ${c.documento}`);
  if(c.endereco) partes.push(`${flex(c,'residente e domiciliado','residente e domiciliada','residente e domiciliado(a)')} na ${c.endereco}`);
  return partes.join(', ');
}
const FEM_REP = /^(m[ãa]e|genitora|tutora|curadora|guardi[ãa]|av[óo]\b|av[óo]$|tia|irm[ãa]|madrasta|s[óo]cia|administradora|diretora|presidente|procuradora|representante legal|respons[áa]vel)/i;
function qualidadeComArtigo(q){
  q=(q||'').trim(); if(!q) return 'seu representante legal';
  if(/^(seu|sua|o|a)\s/i.test(q)) return q.replace(/^o\s/i,'seu ').replace(/^a\s/i,'sua ');
  const fem = /^(m[ãa]e|genitora|tutora|curadora|guardi[ãa]|av[óo]|tia|irm[ãa]|madrasta|s[óo]cia|administradora|diretora|procuradora)/i.test(q);
  return (fem?'sua ':'seu ')+q;
}
const MARCA='\u0001';
function qualificacao(c){
  const rep=byId(S.clientes,c.representante_id), q=qualidadeComArtigo(c.representante_qualidade);
  const repTxt = rep ? `${q}, ${MARCA}${rep.nome}${MARCA}, ${qualificacaoPF(rep)}` : '';
  if((c.tipo||'PF')==='PJ') return [`pessoa jurídica de direito privado`, c.documento?`inscrita no CNPJ sob o n.º ${c.documento}`:'', c.endereco?`com sede na ${c.endereco}`:'', rep?`neste ato representada por ${repTxt}`:''].filter(Boolean).join(', ');
  if(ehMenor(c) || c.incapaz){
    const id=idadeDe(c.nascimento), relativo = c.incapaz ? false : id>=16;
    const estado = c.incapaz ? '' : (relativo?'menor púbere':'menor impúbere');
    const partes=[c.nacionalidade, estado, c.nascimento?`${flex(c,'nascido','nascida','nascido(a)')} em ${fdata(c.nascimento)}`:'', c.documento?`${flex(c,'inscrito','inscrita','inscrito(a)')} no CPF sob o n.º ${c.documento}`:''].filter(Boolean);
    if(rep) partes.push(`neste ato ${relativo?flex(c,'assistido','assistida','assistido(a)'):flex(c,'representado','representada','representado(a)')} por ${repTxt}`);
    else if(c.endereco) partes.push(`${flex(c,'residente e domiciliado','residente e domiciliada','residente e domiciliado(a)')} na ${c.endereco}`);
    return partes.join(', ');
  }
  return qualificacaoPF(c);
}
// divide a qualificação em três partes para o nome do representante sair em negrito no Word
function qualPartes(c){ const t=qualificacao(c).split(MARCA); return {qual_a:t[0]||'', rep_nome:t[1]||'', qual_b:t[2]||''}; }
function assinatura(c){
  const rep=byId(S.clientes,c.representante_id); if(!rep || !precisaRep(c)) return c.nome;
  if((c.tipo||'PF')==='PJ') return `${c.nome}\n${rep.nome} (${qualidadeComArtigo(c.representante_qualidade).replace(/^(seu|sua) /,'')})`;
  const relativo = !c.incapaz && (idadeDe(c.nascimento)??0)>=16;
  return `${c.nome}\n${relativo?flex(c,'assistido','assistida','assistido(a)'):flex(c,'representado','representada','representado(a)')} por ${rep.nome}`;
}
window.formCliente = (id, aoSalvar) => {
  const c = id ? byId(S.clientes,id) : {tipo:'PF',nome:'',genero:'',nacionalidade:'brasileiro(a)',estado_civil:'',profissao:'',rg:'',orgao_rg:'PCMG',documento:'',nascimento:'',telefone:'',email:'',endereco:'',cidade:'',obs:'',ativo:true};
  abrirModal(`<h3 style="display:flex;align-items:center;gap:10px">${id?'Editar':'Novo'} cliente<span style="flex:1"></span><button class="btn sm" id="kPjeBtn" type="button" title="Cole o quadro de partes do PJe ou do eproc para preencher nome e CPF/CNPJ">📋 Colar do PJe</button></h3>
  <div class="s4" id="kPjeBox" style="display:none;border:1px solid var(--line);background:var(--bg);border-radius:8px;padding:10px 12px;margin-bottom:12px">
    <div class="muted" style="font-size:12.5px;margin-bottom:6px">No PJe, abra os detalhes do processo, selecione o quadro <b>Polo ativo / Polo passivo</b>, copie (Ctrl+C) e cole aqui (Ctrl+V). Depois clique na parte que é este cliente.</div>
    <textarea id="kPjeTxt" rows="4" style="width:100%" placeholder="Cole aqui o quadro de partes"></textarea>
    <div id="kPjeLista" style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px"></div>
  </div>
  <div class="fgrid">
    <label class="f"><span>Tipo</span><select id="kTipo"><option value="PF">Pessoa física</option><option value="PJ">Pessoa jurídica</option></select></label>
    <label class="f"><span>Gênero (para os documentos)</span><select id="kGen"><option value="">—</option><option value="F">Feminino</option><option value="M">Masculino</option></select></label>
    <label class="f s2"><span>Nome completo</span><input id="kNome" value="${esc(c.nome)}"></label>
    <label class="f"><span id="kDocL">CPF</span><input id="kDoc" value="${esc(c.documento||'')}"></label>
    <label class="f"><span>Nascimento</span><input id="kNasc" type="date" value="${c.nascimento||''}"></label>
    <label class="f"><span>RG</span><input id="kRg" value="${esc(c.rg||'')}"></label>
    <label class="f"><span>Órgão expedidor</span><input id="kOrg" value="${esc(c.orgao_rg||'')}" placeholder="PCMG"></label>
    <label class="f"><span>Nacionalidade</span><input id="kNac" value="${esc(c.nacionalidade||'')}" list="dlNac"><datalist id="dlNac"><option value="brasileiro"><option value="brasileira"></datalist></label>
    <label class="f"><span>Estado civil</span><input id="kEc" value="${esc(c.estado_civil||'')}" list="dlEc"><datalist id="dlEc">${ESTADOS_CIVIS.map(e=>`<option value="${e}">`).join('')}</datalist></label>
    <label class="f s2"><span>Profissão</span><input id="kProf" value="${esc(c.profissao||'')}"></label>
    <label class="f"><span>Telefone</span><input id="kTel" value="${esc(c.telefone||'')}"></label>
    <label class="f s2"><span>E-mail</span><input id="kEmail" value="${esc(c.email||'')}"></label>
    <label class="chk" style="align-self:end;margin-bottom:14px"><input type="checkbox" id="kAtivo" ${c.ativo!==false?'checked':''}> Cliente ativo</label>
    <label class="chk" style="align-self:end;margin-bottom:14px" title="Busca diariamente no DJEN publicações em nome deste cliente, inclusive em processos em que você ainda não está habilitado"><input type="checkbox" id="kMon" ${c.monitorar_djen?'checked':''}> Monitorar publicações</label>
    <div class="s4 muted" style="font-size:12px;text-transform:uppercase;margin:6px 0 6px;border-top:1px solid var(--line);padding-top:10px">Endereço <span id="kCepSt" style="text-transform:none;margin-left:8px">Digite o CEP para preencher o endereço.</span></div>
    <label class="f"><span>CEP</span><input id="kCep" value="${esc(c.cep||'')}" placeholder="00000-000" inputmode="numeric"></label>
    <label class="f"><span>Tipo de logradouro</span><select id="kTipoLog"><option value="">—</option>${TIPOS_LOG.map(t=>`<option ${c.tipo_logradouro===t?'selected':''}>${t}</option>`).join('')}</select></label>
    <label class="f s2"><span>Logradouro</span><input id="kLog" value="${esc(c.logradouro||'')}" placeholder="Ex.: Safira"></label>
    <label class="f"><span>Número</span><input id="kNum" value="${esc(c.numero||'')}" placeholder="s/n se não houver"></label>
    <label class="f"><span>Complemento</span><input id="kComp" value="${esc(c.complemento||'')}" placeholder="Apto, casa, sala..."></label>
    <label class="f"><span>Bairro</span><input id="kBai" value="${esc(c.bairro||'')}"></label>
    <label class="f"><span>Cidade</span><input id="kCid" value="${esc(c.cidade||'')}"></label>
    <label class="f"><span>UF</span><select id="kUf"><option value="">—</option>${UFS.map(u=>`<option ${(c.uf||'')===u?'selected':''}>${u}</option>`).join('')}</select></label>
    <div class="s2 muted" id="kEndPrev" style="font-size:12.5px;align-self:end;margin-bottom:14px"></div>
    ${c.endereco && !c.logradouro ? `<div class="s4 muted" style="font-size:12.5px;margin:-4px 0 10px">Endereço cadastrado antes: ${esc(c.endereco)}</div>`:''}
    <div class="s4" id="kRepBox" style="border:1px solid #f0d48a;background:#fffaf0;border-radius:8px;padding:10px 12px;margin-bottom:12px">
      <div id="kRepAviso" style="font-size:13px;margin-bottom:8px"></div>
      <label class="chk" id="kIncW" style="margin-bottom:8px"><input type="checkbox" id="kInc" ${c.incapaz?'checked':''}> Maior incapaz (curatela ou interdição)</label>
      <div class="fgrid"><label class="f s2"><span id="kRepL">Representante legal</span><div class="row"><select id="kRep" class="grow" style="width:100%;padding:8px 10px;border:1px solid var(--line);border-radius:7px"><option value="">— escolha —</option>${S.clientes.filter(x=>x.id!==id && (x.tipo||'PF')==='PF').map(x=>`<option value="${x.id}" ${x.id===c.representante_id?'selected':''}>${esc(x.nome)}${x.documento?' · '+esc(x.documento):''}</option>`).join('')}</select><button class="btn sm" type="button" id="kRepNovo">Novo</button></div></label>
      <label class="f s2"><span>Qualidade (como aparece no documento)</span><input id="kRepQ" list="dlRepQ" value="${esc(c.representante_qualidade||'')}" placeholder="Ex.: sua mãe, seu sócio-administrador"><datalist id="dlRepQ">${QUALIDADES_REP.map(x=>`<option value="${x}">`).join('')}</datalist></label></div>
      <div class="muted" style="font-size:12px">O representante é cadastrado como cliente (pessoa física), com os próprios dados. Ele assina os documentos pelo cliente.</div></div>
    <label class="f s4"><span>Observações</span><textarea id="kObs" rows="2">${esc(c.obs||'')}</textarea></label>
  </div>
  <div class="err" id="kErr"></div>
  <div class="modal-actions">${id&&pode('clientes','excluir')?'<button class="btn danger" id="kDel" style="margin-right:auto">Excluir</button>':''}<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" id="kOk">Salvar</button></div>`, {largo:true});
  $('#kTipo').value=c.tipo||'PF'; $('#kGen').value=c.genero||'';
  const ajusta=()=>{ const pj=$('#kTipo').value==='PJ'; $('#kDocL').textContent = pj?'CNPJ':'CPF';
    const idade=idadeDe($('#kNasc').value), menor=!pj && idade!==null && idade<18, inc=!pj && $('#kInc').checked;
    $('#kIncW').classList.toggle('hidden', pj || menor);
    const mostra = pj || menor || inc || !!$('#kRep').value;
    $('#kRepBox').style.display='block';
    $('#kRepL').textContent = pj?'Sócio / representante que assina':'Representante legal';
    $('#kRepAviso').innerHTML = pj ? '<b>Pessoa jurídica:</b> informe o sócio ou administrador que representa a empresa e assina os documentos.'
      : menor ? `<b>Cliente menor de idade (${idade} anos):</b> ${idade>=16?'relativamente incapaz, será <b>assistido</b>':'absolutamente incapaz, será <b>representado</b>'} pelo responsável. Informe quem é.`
      : inc ? '<b>Maior incapaz:</b> informe o curador.' : 'Se o cliente for menor de idade, preencha a data de nascimento; o sistema pede o representante.';
    $('#kRepBox').querySelector('.fgrid').style.display = mostra?'':'none';
    $('#kRepBox').style.borderColor = mostra?'#f0d48a':'var(--line)'; $('#kRepBox').style.background = mostra?'#fffaf0':'#fafbfc';
    if(pj && !$('#kRepQ').value) $('#kRepQ').value='seu sócio-administrador'; };
  // colar quadro de partes do PJe/eproc: o sistema lê nome e CPF/CNPJ e preenche
  const semAc=t=>String(t||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
  const lerPartes=txt=>{ const out=[]; let polo='';
    String(txt||'').split(/\r?\n/).forEach(l0=>{ const l=l0.trim(); if(!l) return;
      if(/^polo\s+(ativo|passivo)/i.test(l)){ polo=/ativo/i.test(l)?'Polo ativo':'Polo passivo'; return; }
      const m=l.match(/^(.+?)\s+-\s+(CPF|CNPJ)\s*:?\s*([\d.\/\-]{11,20})\s*(?:\(([^)]+)\))?/i) || l.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
      if(!m) return;
      const comDoc=m.length>4 && /CPF|CNPJ/i.test(m[2]||''), papel=(comDoc?m[4]:m[2])||'';
      if(/ADVOGAD|PROCURADOR|DEFENSOR|OAB/i.test(papel+' '+l)) return;
      out.push({nome:m[1].trim(), tipoDoc:comDoc?m[2].toUpperCase():'', doc:comDoc?m[3]:'', papel:papel.trim(), polo});
    });
    return out; };
  const tit=n=>n.toLowerCase().replace(/(^|\s)(\S)/g,(a,b,c)=>b+c.toUpperCase()).replace(/\s(De|Da|Do|Das|Dos|E)\s/g,m=>m.toLowerCase());
  // nome parecido: mesmas palavras, aceitando 1 letra de diferença em cada uma (ex.: Brant / Brandt)
  const lev=(a,b)=>{ if(Math.abs(a.length-b.length)>1) return 2; let i=0,j=0,d=0; while(i<a.length&&j<b.length){ if(a[i]===b[j]){i++;j++;continue;} if(++d>1) return 2; if(a.length>b.length) i++; else if(b.length>a.length) j++; else {i++;j++;} } return d+(a.length-i)+(b.length-j); };
  const parecido=(x,y)=>{ const A=semAc(x).split(' ').filter(w=>w.length>2), B=semAc(y).split(' ').filter(w=>w.length>2); if(!A.length||A.length!==B.length) return semAc(x)===semAc(y); return A.every((w,i)=>lev(w,B[i])<=1); };
  const aplicar=p=>{ if(!$('#kNome').value.trim()) $('#kNome').value=tit(p.nome);
    if(p.doc){ $('#kDoc').value=p.doc; $('#kTipo').value=p.tipoDoc==='CNPJ'?'PJ':'PF'; ajusta(); }
    $('#kPjeLista').innerHTML=`<span style="color:var(--ok,#0a7d24);font-weight:600;font-size:13px">✓ ${p.doc?p.tipoDoc+' de '+esc(p.nome)+' preenchido no campo '+p.tipoDoc+'. Confira e clique em Salvar.':esc(p.nome)+' não tem documento no PJe.'}</span>`;
    toast(p.doc?p.tipoDoc+' preenchido. Confira e salve.':'Esta parte não tem documento no PJe.'); };
  const pintaPje=()=>{ const P=lerPartes($('#kPjeTxt').value), atual=semAc($('#kNome').value);
    const iguais=atual?P.filter(p=>parecido(p.nome,$('#kNome').value)):[];
    if(iguais.length===1){ aplicar(iguais[0]); return; }
    $('#kPjeLista').innerHTML = (P.length?'<div style="width:100%;font-size:12.5px;font-weight:600;margin-bottom:2px">Clique na parte que é este cliente:</div>':'') + (P.length ? P.map((p,i)=>`<button type="button" class="btn${atual&&(semAc(p.nome)===atual||semAc(p.nome).startsWith(atual)||atual.startsWith(semAc(p.nome)))?' pri':''}" data-i="${i}" title="${esc(p.polo)}">${esc(p.nome)} · ${p.doc?esc(p.tipoDoc+' '+p.doc):'sem documento'}${p.papel?' · '+esc(p.papel.toLowerCase()):''}</button>`).join('') : '') + (P.length?'':($('#kPjeTxt').value.trim()?'<span class="muted" style="font-size:12.5px">Não encontrei partes no texto colado. Copie o quadro inteiro de Polo ativo / Polo passivo.</span>':''));
    $('#kPjeLista').querySelectorAll('[data-i]').forEach(b=>b.onclick=()=>aplicar(P[+b.dataset.i])); };
  $('#kPjeBtn').onclick=()=>{ const b=$('#kPjeBox'); b.style.display=b.style.display==='none'?'':'none'; if(b.style.display==='') $('#kPjeTxt').focus(); };
  $('#kPjeTxt').addEventListener('input',pintaPje);
  $('#kTipo').onchange=ajusta; $('#kNasc').addEventListener('change',ajusta); $('#kInc').onchange=ajusta; $('#kRep').onchange=ajusta; ajusta();
  $('#kRepNovo').onclick=()=>{ const est=coletar(); formCliente(null, novo=>{ formCliente(id, aoSalvar); setTimeout(()=>{ restaurar(est); $('#kRep').innerHTML+= ''; if(![...$('#kRep').options].some(o=>o.value===novo.id)) $('#kRep').add(new Option(novo.nome, novo.id)); $('#kRep').value=novo.id; ajusta(); },50); }); };
  $('#kGen').onchange=()=>{ const g=$('#kGen').value, n=$('#kNac'); if(/^brasileir/.test(n.value)||!n.value) n.value = g==='F'?'brasileira':g==='M'?'brasileiro':'brasileiro(a)'; };
  $('#kDoc').onblur=()=>{ $('#kDoc').value=mascaraDoc($('#kDoc').value); };
  $('#kTel').onblur=()=>{ $('#kTel').value=mascaraTel($('#kTel').value); };
  const prev=()=>{ $('#kEndPrev').textContent = 'Nos documentos: ' + (montarEndereco(lerEnd()) || '—'); };
  ['kTipoLog','kLog','kNum','kComp','kBai','kCid','kUf','kCep'].forEach(i=>{ $('#'+i).addEventListener('input',prev); $('#'+i).addEventListener('change',prev); });
  const buscaCep=async()=>{ const d=$('#kCep').value.replace(/\D/g,''); if(d.length!==8) return; $('#kCep').value=d.slice(0,5)+'-'+d.slice(5); $('#kCepSt').textContent='Buscando CEP...';
    try{ const r=await fetch('https://viacep.com.br/ws/'+d+'/json/').then(x=>x.json());
      if(r.erro){ $('#kCepSt').textContent='CEP não encontrado. Preencha à mão.'; return; }
      let log=r.logradouro||'', tipo=''; const m=TIPOS_LOG.find(t=>log.toLowerCase().startsWith(t.toLowerCase()+' ')); if(m){ tipo=m; log=log.slice(m.length+1); }
      if(tipo) $('#kTipoLog').value=tipo; if(log) $('#kLog').value=log; if(r.bairro) $('#kBai').value=r.bairro; if(r.localidade) $('#kCid').value=r.localidade; if(r.uf) $('#kUf').value=r.uf;
      if(!$('#kComp').value && r.complemento) $('#kComp').value='';
      $('#kCepSt').textContent = log ? 'Endereço preenchido. Informe o número.' : 'CEP geral da cidade: informe logradouro e bairro.'; prev(); $(log?'#kNum':'#kLog').focus();
    }catch(e){ $('#kCepSt').textContent='Não foi possível consultar o CEP. Preencha à mão.'; } };
  $('#kCep').addEventListener('blur',buscaCep); $('#kCep').addEventListener('input',()=>{ if($('#kCep').value.replace(/\D/g,'').length===8) buscaCep(); });
  prev();
  function coletar(){ const o={}; document.querySelectorAll('#modalBox input, #modalBox select, #modalBox textarea').forEach(e=>{ if(e.id) o[e.id]= e.type==='checkbox'?e.checked:e.value; }); return o; }
  function restaurar(o){ Object.entries(o).forEach(([k,v])=>{ const e=document.getElementById(k); if(!e) return; if(e.type==='checkbox') e.checked=v; else e.value=v; }); }
  $('#kOk').onclick = async () => {
    const row={representante_id:$('#kRep').value||null, representante_qualidade:$('#kRepQ').value.trim()||null, incapaz:$('#kTipo').value==='PF' && $('#kInc').checked, tipo:$('#kTipo').value,genero:$('#kGen').value||null,nome:$('#kNome').value.trim(),documento:mascaraDoc($('#kDoc').value.trim())||null,nascimento:$('#kNasc').value||null,rg:$('#kRg').value.trim()||null,orgao_rg:$('#kOrg').value.trim()||null,
      nacionalidade:$('#kNac').value.trim()||null,estado_civil:$('#kEc').value.trim()||null,profissao:$('#kProf').value.trim()||null,telefone:mascaraTel($('#kTel').value.trim())||null,email:$('#kEmail').value.trim()||null,
      ...lerEnd(), ativo:$('#kAtivo').checked,monitorar_djen:$('#kMon').checked,obs:$('#kObs').value.trim()||null};
    row.endereco = montarEndereco(row) || (c.endereco && !row.logradouro ? c.endereco : null);
    if(!row.nome){ $('#kErr').textContent='Informe o nome.'; return; }
    if(precisaRep(row) && !row.representante_id && !$('#kOk').dataset.ok){ $('#kErr').innerHTML = (row.tipo==='PJ'?'Pessoa jurídica':'Cliente menor ou incapaz')+' sem representante: os documentos não poderão ser gerados até informar. Clique em Salvar de novo para salvar assim mesmo.'; $('#kOk').dataset.ok='1'; return; }
    const docDig=(row.documento||'').replace(/\D/g,'');
    if(docDig){ const dup=S.clientes.find(x=>x.id!==id && (x.documento||'').replace(/\D/g,'')===docDig); if(dup){ $('#kErr').textContent='Já existe cliente com este CPF/CNPJ: '+dup.nome; return; } }
    let novo;
    if(id){ await q(sb.from('clientes').update(row).eq('id',id)); Object.assign(c,row); novo=c; }
    else { const d=await q(sb.from('clientes').insert(row).select()); S.clientes.push(d[0]); novo=d[0]; }
    S.clientes.sort((a,b)=>a.nome.localeCompare(b.nome));
    fecharModal(); toast('Cliente salvo.');
    if(aoSalvar) aoSalvar(novo); else render();
  };
  if(id&&$('#kDel')) $('#kDel').onclick=()=>confirmar('Excluir este cliente? Os processos dele também serão excluídos. Os lançamentos financeiros continuam, sem o vínculo. Se ele apenas encerrou o atendimento, prefira desmarcar "Cliente ativo".', async()=>{
    await q(sb.from('clientes').delete().eq('id',id));
    S.clientes=S.clientes.filter(x=>x.id!==id); const pids=S.processos.filter(p=>p.cliente_id===id).map(p=>p.id);
    S.processos=S.processos.filter(p=>p.cliente_id!==id); S.andamentos=S.andamentos.filter(a=>!pids.includes(a.processo_id));
    S.lanc.forEach(l=>{ if(l.cliente_id===id){l.cliente_id=null;l.processo_id=null;} });
    S.view='p_clientes'; render(); });
};

/* =====================================================================
   PROCESSOS
   ===================================================================== */
const PF0 = () => ({busca:'', status:'', comarca:'', sistema:'', etqs:[], cliente:'', polo:'', tribunal:'', sigilo:'', distDe:'', distAte:'', semAnd:'', prazo:'', numero:'', ordem:'dist_desc'});
Object.assign(PF, PF0());
function nAtivosPF(){ const P=PF0(); return Object.keys(P).filter(k=>!['busca','ordem'].includes(k) && JSON.stringify(PF[k])!==JSON.stringify(P[k])).length; }
VIEWS.p_processos = () => {
  if(PF.etiqueta){ PF.etqs=[PF.etiqueta]; PF.etiqueta=''; }
  const uniq = f => [...new Set(S.processos.map(f).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
  const comarcas=uniq(p=>p.comarca), tribunais=uniq(p=>p.tribunal), polos=uniq(p=>p.polo);
  const sel=(id,opts,v)=>`<select id="${id}">${opts.map(([k,t])=>`<option value="${esc(k)}" ${String(v)===String(k)?'selected':''}>${esc(t)}</option>`).join('')}</select>`;
  const clis=S.clientes.filter(c=>procsDoCli(c.id).length).sort((a,b)=>a.nome.localeCompare(b.nome));
  $('#view').innerHTML = `<div class="filters">
    <input id="pfB" placeholder="Buscar nº, ação, cliente, parte contrária, vara..." value="${esc(PF.busca)}" style="min-width:300px">
    <span class="grow"></span><span class="muted" id="pfN"></span>
    <button class="btn" onclick="exportarProcessos('excel')">Exportar Excel</button><button class="btn" onclick="exportarProcessos('pdf')">PDF / imprimir</button></div>
  ${caixaFiltros('proc', `<div class="card no-print" style="margin-bottom:14px"><div class="filters" style="margin:0">
    ${sel('pfS',[['ativos','Ativos'],['','Todas as situações']].concat(Object.entries(STATUS_PROC)),PF.status)}
    ${sel('pfCl',[['','Todos os clientes']].concat(clis.map(c=>[c.id,nomeCliExib(c)])),PF.cliente)}
    ${sel('pfC',[['','Todas as comarcas']].concat(comarcas.map(c=>[c,c])),PF.comarca)}
    ${sel('pfT',[['','Todos os tribunais']].concat(tribunais.map(c=>[c,c])),PF.tribunal)}
    ${sel('pfSi',[['','Todos os sistemas']].concat(SISTEMAS.map(c=>[c,c])),PF.sistema)}
    ${sel('pfPo',[['','Qualquer polo']].concat(polos.map(c=>[c,c])),PF.polo)}
    ${(S.etiquetas||[]).length?`<span class="muted">Etiquetas</span>${msHtml('pfE',(S.etiquetas||[]).map(e=>[e.nome,e.nome]),PF.etqs)}`:''}
    ${sel('pfPz',[['','Com ou sem prazos'],['pend','Com prazo pendente'],['atras','Com prazo atrasado'],['sem','Sem nada na agenda']],PF.prazo)}
    ${sel('pfSA',[['','Qualquer andamento'],['30','Sem andamento há 30+ dias'],['60','Há 60+ dias'],['90','Há 90+ dias'],['180','Há 180+ dias'],['365','Há 1 ano ou mais']],PF.semAnd)}
    ${sel('pfSg',[['','Com e sem sigilo'],['sim','Só em segredo de justiça'],['nao','Sem segredo']],PF.sigilo)}
    ${sel('pfNu',[['','Qualquer número'],['sem','Sem número'],['inval','Número inválido']],PF.numero)}
    <span class="muted">Distribuídos de</span><input type="date" id="pfD1" value="${PF.distDe}"><span class="muted">a</span><input type="date" id="pfD2" value="${PF.distAte}">
    <span class="muted">Ordenar</span>${sel('pfO',[['dist_desc','Distribuição mais recente'],['dist','Distribuição mais antiga'],['and','Último andamento'],['cliente','Cliente (A-Z)'],['numero','Número']],PF.ordem)}
    <button class="btn" id="pfLimpa">Limpar filtros</button></div></div>`, nAtivosPF())}
  <div class="card" style="padding:0"><div class="tbl-wrap" style="max-height:72vh"><table><thead><tr><th>Processo</th><th>Cliente</th><th>Comarca / juízo</th><th>Sistema</th><th>Último andamento</th><th>Situação</th></tr></thead><tbody id="pfBody"></tbody></table></div></div>`;
  const pintar=()=>{
    const sa=t=>String(t||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,''); const b=sa(PF.busca).trim(), bd=b.replace(/\D/g,''), h=hoje();
    let P=S.processos.slice();
    if(PF.status==='ativos') P=P.filter(procAtivo); else if(PF.status) P=P.filter(p=>p.status===PF.status);
    if(PF.cliente) P=P.filter(p=>p.cliente_id===PF.cliente);
    if(PF.comarca) P=P.filter(p=>p.comarca===PF.comarca);
    if(PF.tribunal) P=P.filter(p=>p.tribunal===PF.tribunal);
    if(PF.sistema) P=P.filter(p=>p.sistema===PF.sistema);
    if(PF.polo) P=P.filter(p=>p.polo===PF.polo);
    if(PF.etqs.length) P=P.filter(p=>PF.etqs.some(e=>(p.etiquetas||[]).includes(e)));
    if(PF.sigilo) P=P.filter(p=>!!p.segredo===(PF.sigilo==='sim'));
    if(PF.numero==='sem') P=P.filter(p=>!p.numero); else if(PF.numero==='inval') P=P.filter(p=>p.numero&&!validarCNJ(p.numero));
    if(PF.distDe) P=P.filter(p=>p.distribuicao&&p.distribuicao>=PF.distDe);
    if(PF.distAte) P=P.filter(p=>p.distribuicao&&p.distribuicao<=PF.distAte);
    if(PF.semAnd) P=P.filter(p=>{ const u=ultimoAnd(p.id); const ref=u?u.data:(p.distribuicao||p.created_at.slice(0,10)); return diasEntre(ref,h)>=Number(PF.semAnd); });
    if(PF.prazo){ const ev=pid=>S.eventos.filter(e=>!e.concluido&&e.processo_id===pid);
      P=P.filter(p=> PF.prazo==='pend'?ev(p.id).length : PF.prazo==='atras'?ev(p.id).some(e=>e.data<h) : !ev(p.id).length); }
    if(b) P=P.filter(p=>buscaOk((p.acao||'')+' '+(p.descricao||'')+' '+nomeCli(p.cliente_id)+' '+(p.parte_contraria||'')+' '+(p.vara||'')+' '+(p.obs||''),b) || (bd.length>=4 && [p.numero].concat(p.numeros_vinculados||[]).some(n=>digNum(n).includes(bd))));
    const dt=p=>p.distribuicao||p.created_at.slice(0,10), ua=p=>ultimoAnd(p.id)?.data||'';
    P.sort(PF.ordem==='dist'?(a,b)=>dt(a).localeCompare(dt(b)):PF.ordem==='and'?(a,b)=>ua(b).localeCompare(ua(a)):PF.ordem==='cliente'?(a,b)=>nomeCli(a.cliente_id).localeCompare(nomeCli(b.cliente_id)):PF.ordem==='numero'?(a,b)=>(a.numero||'~').localeCompare(b.numero||'~'):(a,b)=>dt(b).localeCompare(dt(a)));
    $('#pfN').textContent=P.length+' processo(s)'; PROC_FILTRADOS=P;
    $('#pfBody').innerHTML = P.map(p=>{ const u=ultimoAnd(p.id); const inval=p.numero&&!validarCNJ(p.numero);
      return `<tr style="cursor:pointer" onclick="abrirProcesso('${p.id}')"><td>${p.numero?`<b class="num-copiar" title="Clique para copiar" onclick="event.stopPropagation();copiar('${esc(p.numero)}')">${esc(p.numero)} <span class="muted" style="font-weight:400;font-size:11px">⧉</span></b>`:'<b>sem número</b>'}${inval?' <span class="pill late" title="Dígito verificador não confere">nº inválido</span>':''}${p.segredo?' <span class="pill neu">sigilo</span>':''}<br><span class="muted">${esc(p.acao||p.descricao||'')}</span>${(p.etiquetas||[]).map(e=>' '+pillEtq(e)).join('')}</td>
      <td>${esc(nomeCli(p.cliente_id))}</td><td>${esc(p.comarca||'')}${p.vara?'<br><span class="muted">'+esc(p.vara)+'</span>':''}</td><td>${esc(p.sistema||'')}${LINK_SISTEMA[p.sistema]?`<br><a class="btn sm" style="margin-top:4px" target="_blank" rel="noopener" href="${LINK_SISTEMA[p.sistema]}" onclick="event.stopPropagation();${p.numero?`copiar('${esc(p.numero)}');toast('Número copiado. No ${esc(p.sistema)}, aperte Ctrl+Shift+F, cole (Ctrl+V) e Enter.')`:''}">Abrir ${esc(p.sistema)}</a>`:''}</td>
      <td>${u?fdata(u.data)+'<br><span class="muted">'+esc(u.descricao.slice(0,50))+'</span>':'<span class="muted">—</span>'}</td><td>${pillStatus(p.status)}</td></tr>`; }).join('') || '<tr><td colspan="6" class="empty">Nenhum processo com esses filtros.</td></tr>';
  };
  const liga={pfS:'status',pfCl:'cliente',pfC:'comarca',pfT:'tribunal',pfSi:'sistema',pfPo:'polo',pfPz:'prazo',pfSA:'semAnd',pfSg:'sigilo',pfNu:'numero',pfD1:'distDe',pfD2:'distAte',pfO:'ordem'};
  Object.entries(liga).forEach(([id,k])=>{ if($('#'+id)) $('#'+id).onchange=()=>{ PF[k]=$('#'+id).value; pintar(); }; });
  if($('#pfE')) $('#pfE').onchange=()=>{ PF.etqs=msLer('pfE'); $('#pfE').previousElementSibling.textContent=PF.etqs.length?PF.etqs.length+' selecionada(s)':'Todas'; pintar(); };
  $('#pfLimpa').onclick=()=>{ Object.assign(PF,PF0(),{busca:PF.busca}); VIEWS.p_processos(); };
  $('#pfB').oninput=()=>{ PF.busca=$('#pfB').value; pintar(); };
  pintar();
};
window.abrirProcesso = id => { S.procAtual=id; S.procAba='dados'; S.view='p_processo'; render(); window.scrollTo(0,0); };

VIEWS.p_processo = () => {
  const p=byId(S.processos,S.procAtual); if(!p){ S.view='p_processos'; return render(); }
  const c=byId(S.clientes,p.cliente_id);
  const A=S.andamentos.filter(a=>a.processo_id===p.id).sort((a,b)=>b.data.localeCompare(a.data)||b.created_at.localeCompare(a.created_at));
  const E=S.eventos.filter(e=>e.processo_id===p.id).sort((a,b)=>a.concluido-b.concluido || a.data.localeCompare(b.data));
  const L=S.lanc.filter(l=>l.processo_id===p.id);
  const sum=a=>a.reduce((s,l)=>s+Number(l.valor),0);
  const inval=p.numero&&!validarCNJ(p.numero);
  const campo=(r,v)=>v?`<div class="list-item"><span class="muted" style="width:150px">${r}</span><span class="grow">${v}</span></div>`:'';
  const abas={dados:'Dados', andamentos:`Andamentos (${A.length})`}; if(pode('agenda','ver')) abas.agenda=`Agenda (${E.filter(e=>!e.concluido).length})`; if(verFin()) abas.financeiro='Financeiro';
  if(!abas[S.procAba]) S.procAba='dados';
  let corpo='';
  if(S.procAba==='dados') corpo = `<div class="card">
      ${campo('Número', p.numero?`<b>${esc(p.numero)}</b> <button class="btn sm" onclick="copiar('${esc(p.numero)}')">Copiar</button>${inval?' <span class="pill late">dígito verificador não confere</span>':''}`:'<span class="muted">sem número (aguardando distribuição)</span>')}
      ${campo('Cliente', c?`<a style="cursor:pointer;text-decoration:underline" onclick="abrirCliente('${c.id}')">${esc(nomeCliExib(c))}</a>`:'')}
      ${campo('Polo do cliente', esc(p.polo||''))}${campo('Parte contrária', esc(p.parte_contraria||''))}
      ${campo('Ação / classe', esc(p.acao||''))}${campo('Sistema', esc(p.sistema||'') + (LINK_SISTEMA[p.sistema]?` <a class="btn sm" target="_blank" rel="noopener" href="${LINK_SISTEMA[p.sistema]}" onclick="${p.numero?`copiar('${esc(p.numero)}');toast('Número copiado. No ${esc(p.sistema)}, aperte Ctrl+Shift+F, cole (Ctrl+V) e Enter.')`:''}">Abrir no ${esc(p.sistema)}${p.numero?' (copia o número)':''}</a>`:''))}
      ${campo('Tribunal', esc(p.tribunal||''))}${campo('Comarca', esc(p.comarca||''))}${campo('Juízo / vara', esc(p.vara||''))}
      ${campo('Distribuição', fdata(p.distribuicao))}${campo('Valor da causa', p.valor_causa?brl(p.valor_causa):'')}
      ${campo('Segredo de justiça', p.segredo?'Sim':'')}${campo('Etiquetas', (p.etiquetas||[]).map(pillEtq).join(' '))}${campo('Números vinculados', (p.numeros_vinculados||[]).map(v=>{ const [n,t]=v.split('|').map(s=>s.trim()); return `<b class="num-copiar" onclick="copiar('${esc(n)}')">${esc(n)} <span class="muted" style="font-size:11px">⧉</span></b>${t?' <span class="muted">'+esc(t)+'</span>':''}`; }).join('<br>'))}
      ${campo('Observações', esc(p.obs||p.descricao||'').replace(/\n/g,'<br>'))}</div>`;
  if(S.procAba==='andamentos') corpo = `<div class="card">
      <div class="row" style="margin-bottom:8px"><span class="grow muted">Linha do tempo do processo. Registre aqui decisões, intimações, petições e anotações.</span>${pode('processos','editar')?`<button class="btn sm pri" onclick="formAndamento('${p.id}')">+ Andamento</button>`:''}</div>
      ${A.map(a=>`<div class="list-item" style="align-items:flex-start"><span style="width:90px" class="muted">${fdata(a.data)}</span><span class="grow"><span class="pill neu">${TIPOS_AND[a.tipo]||a.tipo}</span><br>${esc(a.descricao).replace(/\n/g,'<br>')}</span>${pode('processos','editar')?`<button class="btn sm" onclick="formAndamento('${p.id}','${a.id}')">Editar</button>`:''}</div>`).join('')||'<div class="empty">Nenhum andamento registrado.</div>'}</div>`;
  if(S.procAba==='agenda') corpo = `<div class="card"><div class="row" style="margin-bottom:8px"><span class="grow"></span>${pode('agenda','editar')?`<button class="btn sm pri" onclick="formEvento(null,{processo_id:'${p.id}'})">+ Prazo / compromisso</button>`:''}</div>${E.map(itemEvento).join('')||'<div class="empty">Nada na agenda deste processo.</div>'}</div>`;
  if(S.procAba==='financeiro') corpo = `<div class="card"><div class="grid g3" style="margin-bottom:12px">
      <div class="kpi"><div class="lbl">Honorários recebidos</div><div class="val pos">${brl(sum(L.filter(l=>l.tipo==='receita'&&l.pago)))}</div></div>
      <div class="kpi"><div class="lbl">A receber</div><div class="val">${brl(sum(L.filter(l=>l.tipo==='receita'&&!l.pago)))}</div></div>
      <div class="kpi"><div class="lbl">Custas e despesas</div><div class="val">${brl(sum(L.filter(l=>l.tipo==='despesa')))}</div></div></div>
      ${L.length?(ehDono()?tabelaLanc(L.sort((a,b)=>(a.vencimento||a.data).localeCompare(b.vencimento||b.data))):tabelaFinLeitura(L)):'<div class="empty">Nenhum lançamento vinculado a este processo.</div>'}
      ${ehDono()?`<div class="row" style="margin-top:10px"><span class="grow"></span><button class="btn sm" onclick="S.escopo='escritorio';formLanc(null,{tipo:'receita',natureza_honorario:'contratual',cliente_id:'${p.cliente_id||''}',processo_id:'${p.id}'})">+ Honorário</button> <button class="btn sm" title="Honorários de sucumbência: quem paga é a parte contrária" onclick="S.escopo='escritorio';formLanc(null,{tipo:'receita',natureza_honorario:'sucumbencia',cliente_id:'${p.cliente_id||''}',processo_id:'${p.id}'})">+ Sucumbência</button> <button class="btn sm" onclick="S.escopo='escritorio';formLanc(null,{tipo:'despesa',reembolsavel:true,cliente_id:'${p.cliente_id||''}',processo_id:'${p.id}'})">+ Custa</button></div>`:''}</div>`;
  $('#view').innerHTML = `
  <div class="filters"><button class="btn" onclick="S.view='p_processos';render()">‹ Processos</button><span class="grow"></span>
    ${pode('processos','editar')?`<button class="btn" onclick="formProcesso('${p.id}')">Editar</button>`:''}
    ${pode('documentos','gerar')?`<button class="btn" onclick="gerarPara('${p.cliente_id||''}','${p.id}')">Gerar documento</button>`:''}
    ${pode('agenda','editar')?`<button class="btn" onclick="formEvento(null,{processo_id:'${p.id}'})">+ Prazo</button>`:''}</div>
  <div class="card" style="margin-bottom:14px"><div class="row"><span class="grow"><span class="muted">${esc(p.numero||'sem número')}</span><br><b style="font-size:17px">${esc(p.acao||'Processo')}</b><br><span class="muted">${esc(c?.nome||'')}${p.parte_contraria?' x '+esc(p.parte_contraria):''}</span></span>${pillStatus(p.status)}</div></div>
  <div class="seg" style="margin-bottom:14px">${Object.entries(abas).map(([k,v])=>`<button class="${S.procAba===k?'on':''}" onclick="S.procAba='${k}';VIEWS.p_processo()">${v}</button>`).join('')}</div>
  ${corpo}`;
};

window.formProcesso = (id, pre={}) => {
  const p = id ? byId(S.processos,id) : Object.assign({numero:'',cliente_id:'',acao:'',sistema:'eproc',tribunal:'TJMG',comarca:'',vara:'',parte_contraria:'',polo:'',status:'andamento',distribuicao:'',valor_causa:'',etiquetas:[],segredo:false,obs:''}, pre);
  const comarcas=[...new Set(S.processos.map(x=>x.comarca).filter(Boolean).concat(['Montes Claros','Diamantina','Turmalina']))].sort();
  const varas=[...new Set(S.processos.map(x=>x.vara).filter(Boolean))].sort();
  abrirModal(`<h3>${id?'Editar':'Novo'} processo</h3>
  <div class="fgrid">
    <label class="f s2"><span>Cliente</span><div class="row"><select id="xCli" class="grow" style="width:100%;padding:8px 10px;border:1px solid var(--line);border-radius:7px"><option value="">—</option>${S.clientes.filter(c=>c.ativo!==false||c.id===p.cliente_id).map(c=>`<option value="${c.id}" ${c.id===p.cliente_id?'selected':''}>${esc(nomeCliExib(c))}</option>`).join('')}</select>${pode('clientes','editar')?'<button class="btn sm" id="xNovoCli" type="button">Novo</button>':''}</div></label>
    <label class="f"><span>Número (CNJ)</span><input id="xNum" value="${esc(p.numero||'')}" placeholder="0000000-00.0000.0.00.0000"></label>
    <label class="f"><span>Situação</span><select id="xSt">${Object.entries(STATUS_PROC).map(([k,v])=>`<option value="${k}" ${p.status===k?'selected':''}>${v}</option>`).join('')}</select></label>
    <label class="f s2"><span>Ação / classe</span><input id="xAcao" value="${esc(p.acao||p.descricao||'')}" placeholder="Ex.: Ação de alimentos"></label>
    <label class="f"><span>Polo do cliente</span><input id="xPolo" value="${esc(p.polo||'')}" list="dlPolo"><datalist id="dlPolo">${POLOS.map(x=>`<option value="${x}">`).join('')}</datalist></label>
    <label class="f"><span>Parte contrária</span><input id="xParte" value="${esc(p.parte_contraria||'')}"></label>
    <label class="f"><span>Sistema</span><select id="xSis">${SISTEMAS.map(x=>`<option ${p.sistema===x?'selected':''}>${x}</option>`).join('')}</select></label>
    <label class="f"><span>Tribunal</span><input id="xTrib" value="${esc(p.tribunal||'')}" list="dlTrib"><datalist id="dlTrib"><option value="TJMG"><option value="TRT3"><option value="TRF6"><option value="STJ"><option value="TJPA"><option value="TJSC"></datalist></label>
    <label class="f"><span>Comarca</span><input id="xCom" value="${esc(p.comarca||'')}" list="dlCom"><datalist id="dlCom">${comarcas.map(x=>`<option value="${esc(x)}">`).join('')}</datalist></label>
    <label class="f"><span>Juízo / vara</span><input id="xVara" value="${esc(p.vara||'')}" list="dlVara"><datalist id="dlVara">${varas.map(x=>`<option value="${esc(x)}">`).join('')}</datalist></label>
    <label class="f"><span>Distribuição</span><input id="xDist" type="date" value="${p.distribuicao||''}"></label>
    <label class="f"><span>Valor da causa</span><input id="xVal" type="number" step="0.01" value="${p.valor_causa??''}"></label>
    <div class="s2" style="margin-bottom:10px"><span style="display:block;font-size:12.5px;color:var(--ink2);margin-bottom:6px">Etiquetas <span class="muted">(clique para marcar)</span></span>
      <div id="xEtqBox" style="display:flex;flex-wrap:wrap;gap:6px"></div>
      <div class="row" style="margin-top:8px"><input id="xEtqNova" placeholder="Nova etiqueta" style="padding:6px 9px;border:1px solid var(--line);border-radius:6px;width:200px"><button class="btn sm" type="button" id="xEtqAdd">+ Criar</button></div></div>
    <label class="f s2"><span>Números vinculados <span class="muted">(recursos, agravos, HC, incidentes: um por linha, ex.: 5540369-46.2026.8.13.0000 | Habeas Corpus)</span></span><textarea id="xVinc" rows="2" placeholder="nº do recurso | tipo">${esc((p.numeros_vinculados||[]).join('\n'))}</textarea></label>
    <label class="f s2"><span>Observações</span><textarea id="xObs" rows="2">${esc(p.obs||'')}</textarea></label>
    <label class="chk s2"><input type="checkbox" id="xSeg" ${p.segredo?'checked':''}> Tramita em segredo de justiça</label>
    <label class="chk s2" title="Busca todo dia no DJEN publicações deste número, mesmo antes de você estar habilitado (ex.: aguardando citação)"><input type="checkbox" id="xMon" ${p.monitorar_djen?'checked':''}> Monitorar publicações deste processo</label>
  </div><div class="err" id="xErr"></div>
  <div class="modal-actions">${id&&pode('processos','excluir')?'<button class="btn danger" id="xDel" style="margin-right:auto">Excluir</button>':''}<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" id="xOk">Salvar</button></div>`,{largo:true});
  let etqSel = new Set(p.etiquetas||[]);
  const pintaEtq=()=>{ const nomes=[...new Set((S.etiquetas||[]).map(e=>e.nome).concat([...etqSel]))].sort((a,b)=>a.localeCompare(b));
    $('#xEtqBox').innerHTML = nomes.map(n=>{ const c=corEtq(n), on=etqSel.has(n); return `<button type="button" data-etq="${esc(n)}" style="cursor:pointer;border:1.5px solid ${c};background:${on?c:'#fff'};color:${on?'#fff':c};border-radius:20px;padding:3px 11px;font-size:12.5px;font-weight:600">${on?'✓ ':''}${esc(n)}</button>`; }).join('') || '<span class="muted" style="font-size:12.5px">Nenhuma etiqueta cadastrada. Crie a primeira abaixo.</span>';
    $('#xEtqBox').querySelectorAll('[data-etq]').forEach(b=>b.onclick=()=>{ const n=b.dataset.etq; etqSel.has(n)?etqSel.delete(n):etqSel.add(n); pintaEtq(); }); };
  pintaEtq();
  $('#xEtqAdd').onclick=async()=>{ const n=$('#xEtqNova').value.trim(); if(!n) return;
    let ex=(S.etiquetas||[]).find(e=>e.nome.toLowerCase()===n.toLowerCase());
    if(!ex){ const d=await q(sb.from('etiquetas').insert({nome:n,cor:CORES_ETQ[(S.etiquetas||[]).length%CORES_ETQ.length]}).select()); S.etiquetas.push(d[0]); ex=d[0]; }
    etqSel.add(ex.nome); $('#xEtqNova').value=''; pintaEtq(); };
  $('#xEtqNova').onkeydown=e=>{ if(e.key==='Enter'){ e.preventDefault(); $('#xEtqAdd').click(); } };
  const estado=()=>({numero:$('#xNum').value,cliente_id:$('#xCli').value,acao:$('#xAcao').value,polo:$('#xPolo').value,parte_contraria:$('#xParte').value,sistema:$('#xSis').value,tribunal:$('#xTrib').value,comarca:$('#xCom').value,vara:$('#xVara').value,distribuicao:$('#xDist').value,valor_causa:$('#xVal').value,etiquetas:[...etqSel],segredo:$('#xSeg').checked,monitorar_djen:$('#xMon').checked,obs:$('#xObs').value,status:$('#xSt').value,numeros_vinculados:$('#xVinc').value});
  if($('#xNovoCli')) $('#xNovoCli').onclick=()=>{ const st=estado(); formCliente(null, novo=>formProcesso(id, Object.assign(st,{cliente_id:novo.id}))); };
  $('#xNum').onblur=()=>{ const v=mascaraCNJ($('#xNum').value.trim()); $('#xNum').value=v; $('#xErr').textContent = v && !validarCNJ(v) ? 'Atenção: o dígito verificador deste número não confere. Confira antes de salvar.' : ''; };
  $('#xOk').onclick = async () => {
    const st=estado();
    const row={numero:mascaraCNJ(st.numero.trim())||null,cliente_id:st.cliente_id||null,acao:st.acao.trim()||null,descricao:st.acao.trim()||null,polo:st.polo.trim()||null,parte_contraria:st.parte_contraria.trim()||null,sistema:st.sistema,tribunal:st.tribunal.trim()||null,comarca:st.comarca.trim()||null,vara:st.vara.trim()||null,distribuicao:st.distribuicao||null,valor_causa:st.valor_causa===''?null:Number(st.valor_causa),etiquetas:st.etiquetas,segredo:st.segredo,monitorar_djen:!!st.monitorar_djen,obs:st.obs.trim()||null,status:st.status,numeros_vinculados:(st.numeros_vinculados||'').split(/\n+/).map(s=>s.trim()).filter(Boolean).map(s=>{ const [n,...t]=s.split('|'); return mascaraCNJ(n.trim())+(t.length?' | '+t.join('|').trim():''); }),updated_at:new Date().toISOString()};
    if(!row.cliente_id){ $('#xErr').textContent='Escolha o cliente.'; return; }
    if(!row.acao){ $('#xErr').textContent='Informe a ação / classe.'; return; }
    if(row.numero){ const dup=S.processos.find(x=>x.id!==id && (x.numero||'').replace(/\D/g,'')===row.numero.replace(/\D/g,'')); if(dup){ $('#xErr').textContent='Este número já está cadastrado ('+nomeCli(dup.cliente_id)+').'; return; } }
    let pid=id;
    if(id){ await q(sb.from('processos').update(row).eq('id',id)); Object.assign(p,row); }
    else { const d=await q(sb.from('processos').insert(row).select()); S.processos.push(d[0]); pid=d[0].id; }
    fecharModal(); toast('Processo salvo.'); abrirProcesso(pid);
  };
  if(id&&$('#xDel')) $('#xDel').onclick=()=>confirmar('Excluir este processo e todos os andamentos dele? A agenda e os lançamentos financeiros continuam, sem o vínculo.',async()=>{
    await q(sb.from('processos').delete().eq('id',id));
    S.processos=S.processos.filter(x=>x.id!==id); S.andamentos=S.andamentos.filter(a=>a.processo_id!==id);
    S.eventos.forEach(e=>{ if(e.processo_id===id) e.processo_id=null; }); S.lanc.forEach(l=>{ if(l.processo_id===id) l.processo_id=null; });
    S.view='p_processos'; render(); });
};

window.formAndamento = (pid, id) => {
  const a = id ? byId(S.andamentos,id) : {data:hoje(),tipo:'anotacao',descricao:''};
  abrirModal(`<h3>${id?'Editar':'Novo'} andamento</h3>
  <div class="fgrid"><label class="f"><span>Data</span><input id="aData" type="date" value="${a.data}"></label>
  <label class="f"><span>Tipo</span><select id="aTipo">${Object.entries(TIPOS_AND).map(([k,v])=>`<option value="${k}" ${a.tipo===k?'selected':''}>${v}</option>`).join('')}</select></label>
  <label class="f s2"><span>Descrição</span><textarea id="aDesc" rows="5">${esc(a.descricao)}</textarea></label></div>
  ${!id?`<label class="chk"><input type="checkbox" id="aPrazo"> Criar prazo na agenda a partir deste andamento</label>`:''}
  <div class="modal-actions">${id&&pode('processos','excluir')?'<button class="btn danger" id="aDel" style="margin-right:auto">Excluir</button>':''}<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" id="aOk">Salvar</button></div>`);
  $('#aOk').onclick = async () => {
    const row={processo_id:pid,data:$('#aData').value,tipo:$('#aTipo').value,descricao:$('#aDesc').value.trim()};
    if(!row.descricao||!dataValida(row.data)){ toast('Preencha data e descrição.'); return; }
    if(id){ await q(sb.from('andamentos').update(row).eq('id',id)); Object.assign(a,row); }
    else { const d=await q(sb.from('andamentos').insert(row).select()); S.andamentos.unshift(d[0]); }
    const p=byId(S.processos,pid); if(p){ p.updated_at=new Date().toISOString(); sb.from('processos').update({updated_at:p.updated_at}).eq('id',pid).then(()=>{}); }
    const criarPrazo = !id && $('#aPrazo')?.checked;
    fecharModal(); toast('Andamento salvo.');
    if(criarPrazo) formEvento(null,{processo_id:pid,tipo:'prazo',titulo:'',descricao:row.descricao}); else { S.procAba='andamentos'; render(); }
  };
  if(id&&$('#aDel')) $('#aDel').onclick=()=>confirmar('Excluir este andamento?',async()=>{ await q(sb.from('andamentos').delete().eq('id',id)); S.andamentos=S.andamentos.filter(x=>x.id!==id); render(); });
};

/* =====================================================================
   AGENDA (lista, dia, semana, mês)
   ===================================================================== */
const COR_EV = {prazo:'#d4a017', audiencia:'#c62828', impulso:'#b26b00', reuniao:'#1f5f8b', diligencia:'#00897b', outro:'#5f6670'};
const DIAS_SEM = ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
const MESES_N = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
const AG_KEY = matchMedia('(max-width:700px)').matches ? 'fbb_ag_modo_m' : 'fbb_ag_modo';
Object.assign(AG, {modo: lsGet(AG_KEY, AG_KEY==='fbb_ag_modo_m'?'lista':'mes'), ref: hoje(), busca:'', proc:''}, AG);
function agEventos(){
  let E=S.eventos.slice(); if(AG.tipo) E=E.filter(e=>e.tipo===AG.tipo);
  if(!AG.concluidos) E=E.filter(e=>!e.concluido);
  if(AG.proc) E=E.filter(e=>e.processo_id===AG.proc || e.cliente_id===AG.proc);
  if(AG.busca){ const b=AG.busca.toLowerCase(); E=E.filter(e=>{ const p=byId(S.processos,e.processo_id); return (e.titulo+' '+(e.descricao||'')+' '+(e.local||'')+' '+(p?.numero||'')+' '+nomeCli(e.cliente_id||p?.cliente_id)).toLowerCase().includes(b); }); }
  return E.sort((a,b)=>(a.data+(a.hora||'')).localeCompare(b.data+(b.hora||'')));
}
const chipEv = e => { const c=COR_EV[e.tipo]||'#5f6670', atras=!e.concluido&&e.data<hoje();
  return `<div onclick="event.stopPropagation();${pode('agenda','editar')?`formEvento('${e.id}')`:''}" title="${esc(e.titulo)}" style="cursor:pointer;font-size:11.5px;line-height:1.3;padding:2px 5px;margin-top:2px;border-radius:4px;background:${c}22;border-left:3px solid ${c};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;${e.concluido?'text-decoration:line-through;opacity:.6':''}">${atras?'<b style="color:#c62828">⚠</b> ':''}${e.hora?'<b>'+e.hora.slice(0,5)+'</b> ':''}${esc(e.titulo)}</div>`; };
const isoDe = d => d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const inicioSemana = iso => { const d=new Date(iso+'T12:00'); d.setDate(d.getDate()-d.getDay()); return isoDe(d); };
window.agNav = dir => { const d=new Date(AG.ref+'T12:00');
  if(dir===0) AG.ref=hoje(); else if(AG.modo==='mes'){ d.setDate(1); d.setMonth(d.getMonth()+dir); AG.ref=isoDe(d); } else { d.setDate(d.getDate()+dir*(AG.modo==='semana'?7:1)); AG.ref=isoDe(d); }
  VIEWS.p_agenda(); };
window.agModo = m => { AG.modo=m; lsSet(AG_KEY,m); VIEWS.p_agenda(); };
window.agDia = iso => { AG.ref=iso; AG.modo='dia'; VIEWS.p_agenda(); };
window.agNovo = iso => { if(pode('agenda','editar')) formEvento(null,{data:iso}); };
VIEWS.p_agenda = () => {
  const E=agEventos(), h=hoje(), ref=new Date(AG.ref+'T12:00');
  let titulo='', corpo='';
  const porDia = iso => E.filter(e=>e.data===iso);
  if(AG.modo==='mes'){
    titulo = MESES_N[ref.getMonth()]+' de '+ref.getFullYear(); titulo=titulo[0].toUpperCase()+titulo.slice(1);
    const ini=new Date(ref.getFullYear(),ref.getMonth(),1,12); ini.setDate(1-ini.getDay());
    let cel=''; for(let i=0;i<42;i++){ const d=new Date(ini); d.setDate(ini.getDate()+i); const iso=isoDe(d), fora=d.getMonth()!==ref.getMonth(), ev=porDia(iso);
      if(i===35 && fora) break;
      cel+=`<div ondblclick="agNovo('${iso}')" style="min-height:96px;padding:4px;border-right:1px solid var(--line);border-bottom:1px solid var(--line);background:${iso===h?'#fff8e1':fora?'#fafbfc':'#fff'};${iso===h?'box-shadow:inset 0 0 0 2px #f0c36d;':''}overflow:hidden">
        <div style="font-size:12px;font-weight:600;cursor:pointer;${iso===h?'background:#1f5f8b;color:#fff;border-radius:50%;width:22px;height:22px;display:flex;align-items:center;justify-content:center':fora?'color:#b0b5bc':''}" onclick="agDia('${iso}')">${d.getDate()}</div>
        ${ev.slice(0,4).map(chipEv).join('')}${ev.length>4?`<div class="muted" style="font-size:11px;cursor:pointer" onclick="agDia('${iso}')">+${ev.length-4} mais</div>`:''}</div>`; }
    corpo = `<div class="card" style="padding:0;overflow:hidden"><div style="display:grid;grid-template-columns:repeat(7,1fr);border-bottom:1px solid var(--line);background:#f6f7f9">${DIAS_SEM.map(d=>`<div style="padding:6px;font-size:12px;font-weight:600;color:var(--ink2);text-align:center">${d}</div>`).join('')}</div><div style="display:grid;grid-template-columns:repeat(7,1fr)">${cel}</div></div><p class="muted" style="font-size:12px">Clique no dia para ver o dia inteiro; clique duas vezes num dia para criar um compromisso.</p>`;
  } else if(AG.modo==='semana'){
    const ini=inicioSemana(AG.ref), dias=[...Array(7)].map((_,i)=>addDias(ini,i));
    titulo = fdata(dias[0])+' a '+fdata(dias[6]);
    corpo = `<div class="card" style="padding:0;overflow:auto"><div style="display:grid;grid-template-columns:repeat(7,minmax(130px,1fr))">${dias.map((iso,i)=>{ const ev=porDia(iso);
      return `<div style="border-right:1px solid var(--line);min-height:60vh;${iso===h?'background:#fff8e1;box-shadow:inset 0 0 0 2px #f0c36d':''}" ondblclick="agNovo('${iso}')"><div style="padding:8px;border-bottom:1px solid var(--line);text-align:center;cursor:pointer;background:${iso===h?'#fdecb5':'#f6f7f9'}" onclick="agDia('${iso}')"><div style="font-size:12px;color:var(--ink2)">${DIAS_SEM[i]}</div><div style="font-size:20px;font-weight:700;${iso===h?'color:#1f5f8b':''}">${+iso.slice(8)}</div></div><div style="padding:4px">${ev.map(chipEv).join('')||''}</div></div>`; }).join('')}</div></div>`;
  } else if(AG.modo==='dia'){
    const ev=porDia(AG.ref); titulo = DIAS_SEM[ref.getDay()]+', '+fdata(AG.ref);
    const sem=ev.filter(e=>!e.hora), com=ev.filter(e=>e.hora);
    corpo = `<div class="card">${sem.length?`<h3>Dia todo / sem horário</h3>${sem.map(itemEvento).join('')}`:''}
      ${com.length?`<h3 style="${sem.length?'margin-top:14px':''}">Com horário</h3>${com.map(itemEvento).join('')}`:''}
      ${!ev.length?'<div class="empty">Nada neste dia.</div>':''}
      ${pode('agenda','editar')?`<div style="margin-top:10px"><button class="btn sm pri" onclick="agNovo('${AG.ref}')">+ Compromisso neste dia</button></div>`:''}</div>`;
  } else {
    const pend=E.filter(e=>!e.concluido);
    const grupos=[['Atrasados',pend.filter(e=>e.data<h),'late'],['Hoje',pend.filter(e=>e.data===h),''],['Próximos 7 dias',pend.filter(e=>e.data>h&&diasEntre(h,e.data)<=7),''],['Mais adiante',pend.filter(e=>diasEntre(h,e.data)>7),'']];
    const conc=E.filter(e=>e.concluido).sort((a,b)=>b.data.localeCompare(a.data));
    titulo='Lista';
    corpo = grupos.map(([t,arr,cls])=>arr.length?`<div class="card" style="margin-bottom:14px;${cls?'border-color:#f3c1c1':''}"><h3 class="${cls?'neg':''}">${t} (${arr.length})</h3>${arr.map(itemEvento).join('')}</div>`:'').join('') || '<div class="card empty">Nenhum compromisso pendente.</div>';
    if(AG.concluidos) corpo+=`<div class="card"><h3>Concluídos (${conc.length})</h3>${conc.slice(0,200).map(itemEvento).join('')||'<div class="empty">Nenhum.</div>'}</div>`;
  }
  const procs=S.processos.filter(p=>S.eventos.some(e=>e.processo_id===p.id)).sort((a,b)=>nomeCli(a.cliente_id).localeCompare(nomeCli(b.cliente_id)));
  const nF=(AG.tipo?1:0)+(AG.proc?1:0)+(AG.concluidos?1:0);
  $('#view').innerHTML = `<div class="filters">
    <div class="seg">${[['dia','Dia'],['semana','Semana'],['mes','Mês'],['lista','Lista']].map(([k,v])=>`<button class="${AG.modo===k?'on':''}" onclick="agModo('${k}')">${v}</button>`).join('')}</div>
    ${AG.modo!=='lista'?`<button class="btn" onclick="agNav(0)">Hoje</button><button class="btn" onclick="agNav(-1)">‹</button><button class="btn" onclick="agNav(1)">›</button>`:''}
    <b style="font-size:15px">${esc(titulo)}</b><span class="grow"></span>
    <input id="agB" placeholder="Buscar na agenda..." value="${esc(AG.busca)}" style="min-width:200px">
    <button class="btn" onclick="cfgLembretes()" title="E-mail, notificação no celular/computador e WhatsApp">🔔 Lembretes</button><button class="btn" onclick="exportarIcs()" title="Arquivo para importar no Google Agenda, Outlook ou celular">Exportar para Google / Outlook</button></div>
  ${caixaFiltros('agenda', `<div class="card no-print" style="margin-bottom:14px"><div class="filters" style="margin:0">
    <div class="seg"><button class="${!AG.tipo?'on':''}" onclick="AG.tipo='';VIEWS.p_agenda()">Tudo</button>${Object.entries(TIPOS_EV).map(([k,v])=>`<button class="${AG.tipo===k?'on':''}" onclick="AG.tipo='${k}';VIEWS.p_agenda()"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${COR_EV[k]};margin-right:4px"></span>${v}</button>`).join('')}</div>
    <select id="agP"><option value="">Todos os processos</option>${procs.map(p=>`<option value="${p.id}" ${AG.proc===p.id?'selected':''}>${esc(nomeCli(p.cliente_id))} · ${esc(p.numero||p.acao||'')}</option>`).join('')}</select>
    <label class="chk" style="margin:0"><input type="checkbox" ${AG.concluidos?'checked':''} onchange="AG.concluidos=this.checked;VIEWS.p_agenda()"> Mostrar concluídos</label></div></div>`, nF)}
  ${corpo}`;
  $('#agP').onchange=()=>{ AG.proc=$('#agP').value; VIEWS.p_agenda(); };
  let t; $('#agB').oninput=()=>{ clearTimeout(t); t=setTimeout(()=>{ AG.busca=$('#agB').value; VIEWS.p_agenda(); const n=$('#agB'); n.focus(); n.setSelectionRange(n.value.length,n.value.length); },300); };
};
/* Google Agenda: link para um compromisso e arquivo .ics com todos */
function googleLink(e){
  const p=byId(S.processos,e.processo_id), d=e.data.replace(/-/g,'');
  let dates; if(e.hora){ const [hh,mm]=e.hora.slice(0,5).split(':').map(Number); const fim=new Date(2000,0,1,hh+1,mm); dates=`${d}T${e.hora.slice(0,5).replace(':','')}00/${d}T${String(fim.getHours()).padStart(2,'0')}${String(fim.getMinutes()).padStart(2,'0')}00`; }
  else { dates=`${d}/${addDias(e.data,1).replace(/-/g,'')}`; }
  const det=[TIPOS_EV[e.tipo], p?('Processo '+(p.numero||'')+' · '+nomeCli(p.cliente_id)):'', e.descricao||''].filter(Boolean).join('\n');
  return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text='+encodeURIComponent(e.titulo)+'&dates='+dates+'&ctz=America/Sao_Paulo&details='+encodeURIComponent(det)+(e.local?'&location='+encodeURIComponent(e.local):'');
}
window.exportarIcs = () => {
  const E=agEventos().filter(e=>!e.concluido); if(!E.length){ toast('Nada para exportar com esses filtros.'); return; }
  const escI=s=>String(s||'').replace(/\\/g,'\\\\').replace(/;/g,'\;').replace(/,/g,'\\,').replace(/\n/g,'\\n');
  const stamp=new Date().toISOString().replace(/[-:]/g,'').slice(0,15)+'Z';
  const linhas=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Barbosa e Biondi Advogados//Agenda//PT','CALSCALE:GREGORIAN','X-WR-TIMEZONE:America/Sao_Paulo'];
  E.forEach(e=>{ const p=byId(S.processos,e.processo_id), d=e.data.replace(/-/g,'');
    linhas.push('BEGIN:VEVENT','UID:'+e.id+'@financas-bb','DTSTAMP:'+stamp);
    if(e.hora){ const [hh,mm]=e.hora.slice(0,5).split(':').map(Number), fim=new Date(2000,0,1,hh+1,mm); linhas.push('DTSTART;TZID=America/Sao_Paulo:'+d+'T'+e.hora.slice(0,5).replace(':','')+'00','DTEND;TZID=America/Sao_Paulo:'+d+'T'+String(fim.getHours()).padStart(2,'0')+String(fim.getMinutes()).padStart(2,'0')+'00'); }
    else linhas.push('DTSTART;VALUE=DATE:'+d,'DTEND;VALUE=DATE:'+addDias(e.data,1).replace(/-/g,''));
    linhas.push('SUMMARY:'+escI((TIPOS_EV[e.tipo]?TIPOS_EV[e.tipo]+': ':'')+e.titulo), 'DESCRIPTION:'+escI([p?('Processo '+(p.numero||'')+' · '+nomeCli(p.cliente_id)):'', e.descricao].filter(Boolean).join('\n')));
    if(e.local) linhas.push('LOCATION:'+escI(e.local));
    linhas.push('END:VEVENT'); });
  linhas.push('END:VCALENDAR');
  const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([linhas.join('\r\n')],{type:'text/calendar'})); a.download='agenda-financas-bb.ics'; a.click();
  toast(E.length+' compromisso(s) exportado(s). No Google Agenda: Configurações › Importar.');
};
window.concluirComConfirma = (id, el) => {
  const ok=el.checked; el.checked=!ok; const e=byId(S.eventos,id);
  confirmar(`${ok?'Marcar como concluído':'Reabrir'}: "${e?.titulo||'compromisso'}"?`, ()=>concluirEvento(id,ok), ok?'✓ Concluir':'↺ Reabrir', 'pri');
};
window.concluirEvento = async (id, ok) => {
  const e=byId(S.eventos,id); const upd={concluido:ok, concluido_em: ok?new Date().toISOString():null};
  await q(sb.from('eventos').update(upd).eq('id',id)); Object.assign(e,upd); toast(ok?'Concluído.':'Reaberto.'); render();
};
function somarDiasUteis(iso, n){
  let d=new Date(iso+'T12:00'), c=0;
  while(c<n){ d.setDate(d.getDate()+1); const w=d.getDay(); if(w!==0&&w!==6) c++; }
  return d.toISOString().slice(0,10);
}
const LEMB_OPC=[[0,'Na hora'],[60,'1 hora antes'],[1440,'1 dia antes'],[4320,'3 dias antes'],[10080,'1 semana antes']];
const b64u=s=>{ const p='='.repeat((4-s.length%4)%4), r=atob((s+p).replace(/-/g,'+').replace(/_/g,'/')); return Uint8Array.from(r,c=>c.charCodeAt(0)); };
async function pushAtual(){ try{ if(!('serviceWorker' in navigator)||!('PushManager' in window)) return null; const r=await navigator.serviceWorker.ready; return await r.pushManager.getSubscription(); }catch(_){ return null; } }
window.cfgLembretes = async () => {
  const uid=(await sb.auth.getUser()).data.user; const {data:cfg}=await sb.from('lembrete_config').select('*').eq('user_id',uid.id).maybeSingle(); const c=cfg||{};
  const suporta=('serviceWorker' in navigator)&&('PushManager' in window)&&('Notification' in window); const sub=await pushAtual();
  const {data:aps}=await sb.from('push_assinaturas').select('id'); const nAps=(aps||[]).length;
  abrirModal(`<h3>🔔 Lembretes da agenda</h3>
  <p class="muted" style="margin-top:0;font-size:13px">O sistema verifica a agenda a cada 5 minutos e avisa conforme os lembretes de cada compromisso (padrão: 1 dia antes). Compromissos concluídos não geram aviso.</p>
  <div class="card" style="margin-bottom:10px"><label class="chk" style="margin:0 0 8px"><input type="checkbox" id="lcEmA" ${c.email_ativo!==false?'checked':''}> <b>E-mail</b></label>
    <label class="f" style="margin:0"><span>Enviar para</span><input id="lcEm" type="email" value="${esc(c.email||uid.email||'')}"></label></div>
  <div class="card" style="margin-bottom:10px"><label class="chk" style="margin:0 0 8px"><input type="checkbox" id="lcPuA" ${c.push_ativo!==false?'checked':''}> <b>Notificação no celular / computador</b></label>
    <div class="muted" style="font-size:12.5px;margin-bottom:8px">${!suporta?'Este navegador não aceita notificações. No iPhone, primeiro adicione o sistema à Tela de Início (Compartilhar › Adicionar à Tela de Início) e abra por lá.':sub?'✅ Ativada neste aparelho.':'Ainda não ativada neste aparelho.'} Aparelhos com notificação: <b>${nAps}</b>. Ative em cada aparelho (celular e computador) abrindo o sistema nele.</div>
    ${suporta?`<button class="btn sm" id="lcPuB">${sub?'Desativar neste aparelho':'Ativar neste aparelho'}</button>`:''}</div>
  <div class="card" style="margin-bottom:10px"><label class="chk" style="margin:0 0 8px"><input type="checkbox" id="lcWaA" ${c.whatsapp_ativo?'checked':''}> <b>WhatsApp</b> <span class="muted" style="font-size:12px">(CallMeBot, gratuito e não oficial; só para o seu número)</span></label>
    <div class="muted" style="font-size:12.5px;margin-bottom:8px">Para ativar: 1) abra <a href="https://www.callmebot.com/blog/free-api-whatsapp-messages/" target="_blank" rel="noopener">a página do CallMeBot</a> e salve nos contatos o número do robô que aparece lá; 2) mande pelo WhatsApp a mensagem <b>I allow callmebot to send me messages</b>; 3) cole abaixo a chave (apikey) que o robô responder.</div>
    <div class="fgrid"><label class="f"><span>Seu número no WhatsApp (com +55 e DDD)</span><input id="lcWaF" value="${esc(c.whatsapp_fone||'')}" placeholder="+55 38 9..."></label><label class="f"><span>Chave (apikey) do CallMeBot</span><input id="lcWaK" type="password" autocomplete="off" value="${esc(c.whatsapp_chave||'')}"></label></div></div>
  <div class="err" id="lcErr"></div><div id="lcRes" class="muted" style="font-size:13px"></div>
  <div class="modal-actions"><button class="btn" onclick="fecharModal()">Fechar</button><button class="btn" id="lcTeste">Salvar e enviar teste</button><button class="btn pri" id="lcOk">Salvar</button></div>`,{medio:true});
  const salvar=async()=>{ $('#lcErr').textContent=''; const row={user_id:uid.id,email:$('#lcEm').value.trim()||null,email_ativo:$('#lcEmA').checked,push_ativo:$('#lcPuA').checked,whatsapp_fone:$('#lcWaF').value.trim()||null,whatsapp_chave:$('#lcWaK').value.trim()||null,whatsapp_ativo:$('#lcWaA').checked,updated_at:new Date().toISOString()};
    if(row.whatsapp_ativo && (!row.whatsapp_fone||!row.whatsapp_chave)){ $('#lcErr').textContent='Para o WhatsApp, informe o número e a chave do CallMeBot.'; return false; }
    const {error}=await sb.from('lembrete_config').upsert(row); if(error){ $('#lcErr').textContent='Erro ao salvar: '+error.message; return false; } modalSujo=false; return true; };
  $('#lcOk').onclick=async()=>{ if(await salvar()){ fecharModal(); toast('Lembretes salvos.'); } };
  $('#lcTeste').onclick=async()=>{ if(!await salvar()) return; const b=$('#lcTeste'); b.disabled=true; b.textContent='Enviando...';
    try{ const {data,error}=await sb.functions.invoke('lembretes',{body:{acao:'teste'}}); if(error) throw error; const r=data.resultado||{}, nome={email:'E-mail',push:'Notificação',whatsapp:'WhatsApp'};
      $('#lcRes').innerHTML=Object.entries(r).map(([k,v])=>`${nome[k]||k}: ${v==='ok'?'✅ enviado':'⚠ '+esc(v)}`).join('<br>'); }
    catch(e){ $('#lcErr').textContent='Falha no teste: '+(e.message||e); } finally{ b.disabled=false; b.textContent='Salvar e enviar teste'; } };
  if($('#lcPuB')) $('#lcPuB').onclick=async()=>{ const b=$('#lcPuB'); b.disabled=true; $('#lcErr').textContent='';
    try{ const atual=await pushAtual();
      if(atual){ await sb.from('push_assinaturas').delete().eq('endpoint',atual.endpoint); await atual.unsubscribe(); toast('Notificação desativada neste aparelho.'); cfgLembretes(); return; }
      const perm=await Notification.requestPermission(); if(perm!=='granted') throw new Error('Permissão de notificação negada. Libere nas configurações do navegador.');
      const {data,error}=await sb.functions.invoke('lembretes',{body:{acao:'chave'}}); if(error||!data?.chave) throw new Error(error?.message||'chave não recebida');
      const reg=await navigator.serviceWorker.ready; const s=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64u(data.chave)}); const j=s.toJSON();
      const ap=(/iphone|ipad/i.test(navigator.userAgent)?'iPhone':/android/i.test(navigator.userAgent)?'Android':/mac/i.test(navigator.userAgent)?'Mac':/win/i.test(navigator.userAgent)?'Windows':'Outro');
      const {error:e2}=await sb.from('push_assinaturas').upsert({user_id:uid.id,endpoint:j.endpoint,p256dh:j.keys.p256dh,auth:j.keys.auth,aparelho:ap},{onConflict:'endpoint'}); if(e2) throw e2;
      toast('Notificação ativada neste aparelho.'); cfgLembretes();
    }catch(e){ $('#lcErr').textContent=e.message||String(e); b.disabled=false; } };
};
window.formEvento = (id, pre={}) => {
  const e = id ? byId(S.eventos,id) : Object.assign({tipo:'prazo',titulo:'',data:hoje(),hora:'',local:'',descricao:'',processo_id:'',cliente_id:''}, pre);
  const procs = S.processos.filter(p=>!['arquivado','encerrado'].includes(p.status)||p.id===e.processo_id).sort((a,b)=>nomeCli(a.cliente_id).localeCompare(nomeCli(b.cliente_id)));
  abrirModal(`<h3>${id?'Editar':'Novo'} compromisso${e.concluido?' <span class="pill ok" style="font-size:12px;vertical-align:middle">Concluído</span>':''}</h3>
  <div class="fgrid">
    <label class="f"><span>Tipo</span><select id="eTipo">${Object.entries(TIPOS_EV).map(([k,v])=>`<option value="${k}" ${e.tipo===k?'selected':''}>${v}</option>`).join('')}</select></label>
    <label class="f"><span>Processo</span><select id="eProc"><option value="">— nenhum —</option>${procs.map(p=>`<option value="${p.id}" ${p.id===e.processo_id?'selected':''}>${esc(nomeCli(p.cliente_id))} · ${esc(p.numero||'sem nº')}${p.acao?' · '+esc(p.acao):''}</option>`).join('')}</select></label>
    <label class="f s2 ${e.processo_id?'':'hidden'}" id="eNumW"><span>Nº do processo</span><button type="button" id="eNum" class="btn" title="Clique para copiar" style="width:100%;justify-content:space-between;display:flex;font-family:ui-monospace,Consolas,monospace;font-size:14px;background:#f4f7fc"><span id="eNumT"></span><span class="muted" id="eNumC" style="font-family:system-ui;font-size:12px">📋 copiar</span></button></label>
    <label class="f s2"><span>Título</span><input id="eTit" value="${esc(e.titulo)}" placeholder="Ex.: Apresentar contrarrazões"></label>
    <label class="f"><span>Data</span><input id="eData" type="date" value="${e.data}"></label>
    <label class="f"><span>Hora</span><input id="eHora" type="time" value="${(e.hora||'').slice(0,5)}"></label>
    ${!id?`<div class="s2 muted" style="margin:-4px 0 10px;font-size:12.5px">Calcular prazo: <input id="eDU" type="number" min="1" style="width:60px;padding:4px 6px;border:1px solid var(--line);border-radius:6px"> dias úteis a partir de <input id="eBase" type="date" value="${hoje()}" style="padding:4px 6px;border:1px solid var(--line);border-radius:6px"> <button class="btn sm" type="button" id="eCalc">Calcular</button> <span id="eCalcR"></span><br>Conta só sábados e domingos; confira feriados e suspensões do tribunal.</div>`:''}
    <label class="f s2"><span>Local / link</span><input id="eLoc" value="${esc(e.local||'')}"></label>
    <div class="f s2"><span style="display:block;font-size:12.5px;color:var(--ink2);margin-bottom:4px">🔔 Lembretes <a style="cursor:pointer;text-decoration:underline;font-size:12px" onclick="cfgLembretes()">configurar canais</a></span><div style="display:flex;gap:6px 14px;flex-wrap:wrap">${LEMB_OPC.map(([m,t])=>`<label class="chk" style="margin:0"><input type="checkbox" class="eLemb" value="${m}" ${(e.lembretes||[1440]).includes(m)?'checked':''}> ${t}</label>`).join('')}</div><small class="muted" style="font-size:12px">Sem hora marcada, o horário de referência é 7h do dia.</small></div>
    <label class="f s2"><span>Descrição</span><textarea id="eDesc" rows="3">${esc(e.descricao||'')}</textarea></label>
  </div><div class="err" id="eErr"></div>
  <div class="modal-actions">${id&&pode('agenda','excluir')?'<button class="btn danger" id="eDel" style="margin-right:auto">Excluir</button>':''}${id?`<a class="btn" target="_blank" rel="noopener" href="${googleLink(e)}" ${id&&pode('agenda','excluir')?'':'style="margin-right:auto"'}>📅 Google Agenda</a>`:''}<button class="btn" onclick="fecharModal()">Cancelar</button>${id&&pode('agenda','editar')?`<button class="btn ${e.concluido?'':'ok-btn'}" id="eConc" style="${e.concluido?'':'background:#1e7d4f;color:#fff;border-color:#1e7d4f'}">${e.concluido?'↺ Reabrir':'✓ Concluir'}</button>`:''}<button class="btn pri" id="eOk">Salvar</button></div>`,{medio:true});
  const numProc=()=>{ const p=byId(S.processos,$('#eProc').value); const n=p?.numero||''; $('#eNumW').classList.toggle('hidden',!n); $('#eNumT').textContent=n; $('#eNumC').textContent='📋 copiar'; };
  $('#eProc').addEventListener('change',numProc); numProc();
  $('#eNum').onclick=async()=>{ const n=$('#eNumT').textContent; try{ await navigator.clipboard.writeText(n); }catch(_){ const t=document.createElement('textarea'); t.value=n; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); } $('#eNumC').textContent='✓ copiado'; toast('Número copiado: '+n); };
  if(!id) $('#eCalc').onclick=()=>{ const n=Number($('#eDU').value); if(!(n>0)) return; const r=somarDiasUteis($('#eBase').value,n); $('#eData').value=r; $('#eCalcR').textContent='→ '+fdata(r); };
  if($('#eConc')) $('#eConc').onclick=async()=>{ modalSujo=false; fecharModal(); await concluirEvento(id,!e.concluido); };
  $('#eOk').onclick = async () => {
    const pid=$('#eProc').value||null, pr=byId(S.processos,pid);
    const row={lembretes:[...document.querySelectorAll('.eLemb:checked')].map(i=>Number(i.value)),tipo:$('#eTipo').value,titulo:$('#eTit').value.trim(),data:$('#eData').value,hora:$('#eHora').value||null,local:$('#eLoc').value.trim()||null,descricao:$('#eDesc').value.trim()||null,processo_id:pid,cliente_id:pr?.cliente_id||e.cliente_id||null};
    if(!row.titulo){ $('#eErr').textContent='Informe o título.'; return; }
    if(!dataValida(row.data)){ $('#eErr').textContent='Data inválida.'; return; }
    if(id){ await q(sb.from('eventos').update(row).eq('id',id)); Object.assign(e,row); }
    else { const d=await q(sb.from('eventos').insert(row).select()); S.eventos.push(d[0]); }
    fecharModal(); toast('Salvo na agenda.'); render();
  };
  if(id&&$('#eDel')) $('#eDel').onclick=()=>confirmar('Excluir este compromisso?',async()=>{ await q(sb.from('eventos').delete().eq('id',id)); S.eventos=S.eventos.filter(x=>x.id!==id); render(); });
};

/* =====================================================================
   DOCUMENTOS
   ===================================================================== */
const modeloCache = {};
async function baixarModelo(m){
  if(modeloCache[m.id]) return modeloCache[m.id];
  // URL assinada + no-store: evita receber versão antiga do modelo guardada em cache
  const { data, error } = await sb.storage.from('modelos').createSignedUrl(m.arquivo, 120);
  if(error){ toast('Erro ao baixar modelo: '+error.message); throw error; }
  const r = await fetch(data.signedUrl+'&v='+Date.now(), {cache:'no-store'});
  if(!r.ok){ toast('Erro ao baixar modelo ('+r.status+').'); throw new Error('download '+r.status); }
  const buf = await r.arrayBuffer(); modeloCache[m.id]=buf; return buf;
}
function tagsDoModelo(buf){
  const zip=new PizZip(buf); const tags=new Set();
  Object.keys(zip.files).filter(n=>/^word\/(document|header\d*|footer\d*)\.xml$/.test(n)).forEach(n=>{
    const txt=zip.file(n).asText().replace(/<[^>]+>/g,'');
    (txt.match(/\{[#\/]?[a-z_0-9]+\}/g)||[]).forEach(t=>tags.add(t.replace(/[{}#\/]/g,'')));
  });
  return tags;
}
const TAGS_CLIENTE = ['nome','nacionalidade','estado_civil','profissao','rg','orgao_rg','cpf','endereco'];
const TAG_ROTULO = {comarca:'Comarca',objeto:'Objeto (ação / serviço)',instancias:'Instâncias',percentual_exito:'Percentual de êxito',entrada:'Entrada',venc_entrada:'Vencimento da entrada',n_parcelas:'Nº de parcelas',valor_parcela:'Valor de cada parcela',venc_parcela1:'Vencimento da 1ª parcela',forma_pagamento:'Forma de pagamento',desconto:'Desconto condicional',numero_contrato:'Nº do contrato',cidade:'Cidade',numero_processo:'Nº do processo',vara:'Juízo / vara',parte_contraria:'Parte contrária'};

/* nº do contrato: ANO.697/SEQ  (ex.: 2026.697/205) · SEQ segue de 1 em 1 a partir do maior já usado (último manual: 204) */
const CTR_FIXO='697', CTR_ULTIMO_MANUAL=204;
/* "primeira" -> "primeira instância"; "primeira e segunda" -> "primeira e segunda instâncias" */
function instSufixo(v){
  v=(v||'').trim(); if(/inst[âa]ncia/i.test(v)) return '';
  if(!v) return ' instância';
  const plural=/(\se\s|,|\/|;|\bambas\b|\btodas\b|\bdemais\b)/i.test(v) || /^\s*(duas|tr[êe]s|\d{1,}\s*[ªa]?\s*e)/i.test(v);
  return plural?' instâncias':' instância';
}
function proximoNumeroContrato(){
  let max=CTR_ULTIMO_MANUAL;
  (S.contratos||[]).forEach(c=>{ const m=String(c.numero||'').match(/\.697\/(\d+)\s*$/); if(m) max=Math.max(max,Number(m[1])); });
  return `${new Date().getFullYear()}.${CTR_FIXO}/${max+1}`;
}
window.ctrReabrir = id => { const k=S.contratos.find(x=>x.id===id); if(!k) return; fecharModal(); S.docPre={cliente_id:k.cliente_id||'', processo_id:k.processo_id||'', ctrEdit:id}; S.area='proc'; S.view='p_documentos'; render(); };
window.gerarPara = (cliId, procId) => { S.docPre={cliente_id:cliId||'', processo_id:procId||''}; S.area='proc'; S.view='p_documentos'; render(); };

VIEWS.p_documentos = () => {
  const pre=S.docPre||{}; S.docPre=null;
  if(!S.modelos.length){ $('#view').innerHTML='<div class="card empty">Nenhum modelo cadastrado ainda. Envie seus modelos .docx em "Modelos".</div>'; return; }
  const cats={cliente:'Procuração e declarações', contrato:'Contratos'};
  $('#view').innerHTML = `<div class="grid g2" style="align-items:start">
  <div class="card"><h3>1. Cliente e processo</h3>
    <label class="f"><span>Cliente</span><input id="dCliB" list="dlCli" placeholder="Digite para buscar o cliente" autocomplete="off"><datalist id="dlCli">${S.clientes.filter(c=>c.ativo!==false).map(c=>`<option value="${esc(c.nome)}">${repDeCli(c)?'rep. '+esc(repDeCli(c).nome):''}</option>`).join('')}</datalist></label>
    <div id="dCliInfo" class="muted" style="font-size:12.5px;margin:-4px 0 10px"></div>
    <label class="f"><span>Processo (opcional)</span><select id="dProc"><option value="">—</option></select></label>
    <div class="fgrid"><label class="f"><span>Cidade</span><input id="dCid" value="Diamantina" list="dlCid"><datalist id="dlCid"><option value="Diamantina"><option value="Montes Claros"><option value="Turmalina"></datalist></label>
    <label class="f"><span>Data do documento</span><input id="dData" type="date" value="${hoje()}"></label></div>
    <h3 style="margin-top:8px">2. Documentos</h3>
    ${Object.entries(cats).map(([k,t])=>{ const M=S.modelos.filter(m=>m.categoria===k && (k!=='contrato'||pode('contratos','gerar'))); return M.length?`<div class="muted" style="font-size:12px;text-transform:uppercase;margin:8px 0 4px">${t}</div>`+M.map(m=>`<label class="chk"><input type="${k==='contrato'?'radio':'checkbox'}" name="${k==='contrato'?'dCtr':'dDoc'}" value="${m.id}"> ${esc(m.nome)}</label>`).join(''):''; }).join('')}
    ${S.modelos.some(m=>m.categoria==='contrato')&&pode('contratos','gerar')?`<label class="chk"><input type="radio" name="dCtr" value="" checked> Nenhum contrato</label>`:''}
  </div>
  <div><div class="card hidden" id="dProcBox" style="margin-bottom:14px"><h3>Procuração</h3>
    <div class="seg" style="margin-bottom:10px"><button type="button" data-pt="geral" class="on">Geral</button><button type="button" data-pt="especifica">Específica (poderes especiais)</button></div>
    <div id="dPEsp" class="hidden">
      <label class="chk" id="dPVincW"><input type="checkbox" id="dPVinc"> Vinculada ao processo escolhido</label>
      <label class="f"><span id="dPFinL">Finalidade</span><textarea id="dPFin" rows="2" placeholder="Ex.: ajuizar ação de divórcio em face de Fulano de Tal"></textarea></label>
    </div>
    <div class="muted" style="font-size:12.5px;background:#fafbfc;border-radius:8px;padding:8px 10px">No documento: "O <b>objeto</b> desta procuração é <span id="dPPrev"></span>"</div>
    <div class="err" id="dPErr"></div></div>
  <div class="card" id="dCtrBox"><h3>3. Dados do contrato</h3><div class="muted">Escolha um contrato à esquerda para preencher valores e condições.</div></div>
  </div></div>
  <div class="card" style="margin-top:14px"><div class="row"><span class="grow" id="dResumo" class="muted"></span>
    <label class="chk" style="margin:0 12px 0 0" id="dLancW"><input type="checkbox" id="dLanc" checked> Lançar honorários do contrato no financeiro</label>
    <button class="btn" id="dSalvar" title="Registra o contrato e os lançamentos no financeiro sem gerar o documento (ex.: contrato antigo, feito fora do sistema)">💾 Salvar sem gerar documento</button><button class="btn" id="dAss" title="Gera o PDF e cria o link para o cliente assinar eletronicamente">✍ Enviar para assinatura</button><button class="btn" id="dPdf">Baixar PDF</button><button class="btn pri" id="dWord">Baixar Word</button></div>
    <p class="muted" style="font-size:12.5px;margin:8px 0 0">Cada documento sai num arquivo Word separado, idêntico ao modelo. O PDF é convertido pelo próprio Word on-line, no seu OneDrive; na primeira vez a Microsoft pede login e autorização.</p><div class="err" id="dErr"></div></div>`;
  let cli=null;
  const setCli=c=>{ cli=c; const info=$('#dCliInfo');
    if(!c){ info.textContent=''; $('#dProc').innerHTML='<option value="">—</option>'; return; }
    const campos = (c.tipo||'PF')==='PJ' ? [['documento','CNPJ'],['endereco','endereço da sede']] : (ehMenor(c)||c.incapaz) ? [['nascimento','data de nascimento'],['nacionalidade','nacionalidade']] : [['documento','CPF'],['rg','RG'],['endereco','endereço'],['estado_civil','estado civil'],['profissao','profissão'],['nacionalidade','nacionalidade']];
    const repC=byId(S.clientes,c.representante_id);
    const falt=campos.filter(([k])=>!c[k]).map(x=>x[1]).concat(repC&&precisaRep(c)?[['documento','CPF'],['rg','RG'],['endereco','endereço'],['estado_civil','estado civil'],['profissao','profissão']].filter(([k])=>!repC[k]).map(x=>x[1]+' do representante'):[]);
    const rep=byId(S.clientes,c.representante_id);
    const repInfo = precisaRep(c) ? (rep ? `<div style="margin-top:4px;color:#8a6500"><b>${(c.tipo||'PF')==='PJ'?'Pessoa jurídica':'Cliente '+(c.incapaz?'incapaz':'menor ('+idadeDe(c.nascimento)+' anos)')}</b>: os documentos sairão em nome de ${esc(c.nome)}, ${(c.tipo||'PF')==='PJ'?'representada':'representado(a)'} por ${esc(qualidadeComArtigo(c.representante_qualidade))}, ${esc(rep.nome)}, que assina.</div>` : `<div class="neg" style="margin-top:4px"><b>${(c.tipo||'PF')==='PJ'?'Pessoa jurídica sem sócio/representante':'Cliente menor ou incapaz sem representante'}.</b> Informe no cadastro antes de gerar.</div>`) : '';
    info.innerHTML = (falt.length?`<span class="neg">Faltam no cadastro: ${falt.join(', ')}.</span> <a style="cursor:pointer;text-decoration:underline" onclick="formCliente('${c.id}',()=>{S.docPre={cliente_id:'${c.id}',processo_id:$('#dProc').value};render()})">Completar</a>`:'Cadastro completo.') + repInfo;
    const P=procsDoCli(c.id); $('#dProc').innerHTML='<option value="">—</option>'+P.map(p=>`<option value="${p.id}">${esc(p.acao||'')} ${esc(p.numero||'')}</option>`).join('');
    if(P.length===1) $('#dProc').value=P[0].id; montaCtr(); pintaProc(); };
  $('#dCliB').oninput=()=>{ const c=S.clientes.find(x=>x.nome===$('#dCliB').value); if(c||!$('#dCliB').value) setCli(c||null); };
  let editId=null;
  if(pre.cliente_id){ const c=byId(S.clientes,pre.cliente_id); if(c){ $('#dCliB').value=c.nome; setCli(c); if(pre.processo_id) $('#dProc').value=pre.processo_id; } }
  if(pre.ctrEdit){ const k=S.contratos.find(x=>x.id===pre.ctrEdit), m=k&&S.modelos.find(x=>x.nome===k.modelo&&x.categoria==='contrato');
    if(k&&m) setTimeout(async()=>{ editId=k.id; const r=document.querySelector(`input[name=dCtr][value="${m.id}"]`); if(r) r.checked=true; await montaCtr(); preencherCtr(k); },0);
    else if(k) setTimeout(()=>toast('O modelo "'+k.modelo+'" não existe mais em Modelos.'),0); }
  function preencherCtr(k){
    const d=k.dados||{}, raw=d._raw, set=(id,v)=>{ const e=$('#'+id); if(e&&v!=null){ if(e.type==='checkbox') e.checked=!!v; else e.value=v; } };
    const num=t=>{ const m=String(t||'').match(/[\d.]+,\d{2}/); return m?Number(m[0].replace(/\./g,'').replace(',','.')):0; };
    const iso=t=>{ const m=String(t||'').match(/(\d{2})\/(\d{2})\/(\d{4})/); return m?`${m[3]}-${m[2]}-${m[1]}`:''; };
    let itens;
    if(raw){ Object.entries(raw.campos||{}).forEach(([id,v])=>set(id,v)); itens=raw.itens||[]; if(raw.cidade) $('#dCid').value=raw.cidade; if(raw.data) $('#dData').value=raw.data; if(raw.antec!=null) set('dAntec',raw.antec); }
    else {
      Object.keys(d).forEach(t=>{ if(typeof d[t]==='string' && $('#c_'+t) && !['entrada','venc_entrada','n_parcelas','valor_parcela','venc_parcela1','desconto','forma_pagamento'].includes(t)) set('c_'+t,d[t]); });
      set('c_numero_contrato',d.numero_contrato||k.numero||''); if(d.cidade) $('#dCid').value=d.cidade;
      set('c_desconto',num(d.desconto)); set('c_entrada',num(d.entrada)); set('c_venc_entrada',iso(d.venc_entrada)); set('c_n_parcelas',parseInt(d.n_parcelas)||0);
      if(iso(d.venc_parcela1)) set('c_venc_parcela1',iso(d.venc_parcela1)); set('c_forma_pagamento',d.forma_pagamento||'');
      itens=(d.itens||[]).map(x=>({descricao:x.descricao||'',fundamentacao:x.fundamentacao||'',valor:num(x.valor)}));
    }
    if($('#cItens') && itens){ $('#cItens tbody').innerHTML=''; itens.forEach(it=>{ $('#cAddItem').click(); const tr=[...document.querySelectorAll('#cItens tbody tr')].pop(), i=tr.querySelectorAll('input'); i[0].value=it.descricao||''; i[1].value=it.fundamentacao||''; i[2].value=it.valor||''; }); if(!itens.length) $('#cAddItem').click(); }
    ['c_desconto','c_forma_pagamento','c_forma_entrada'].forEach(id=>{ const e=$('#'+id); if(e){ e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true})); } });
    const L=lancsDoContrato(k), fixos=L.filter(l=>l.pago || (l.efi_charge_id && !['canceled','expired'].includes(l.boleto_status)));
    const av=document.createElement('div'); av.className='card'; av.style.cssText='background:#eef4ff;border:1px solid #b7cdf5;margin:0 0 12px;padding:10px 14px;font-size:13px';
    av.innerHTML=`<b>Editando o contrato ${esc(k.numero||'')}.</b> Ao salvar, o contrato é atualizado (não cria outro)${L.length?' e as parcelas em aberto no financeiro são refeitas com os novos valores':''}.${fixos.length?` <b>${fixos.length} parcela(s) já paga(s) ou com boleto emitido</b> ficam como estão.`:''} <a style="cursor:pointer;text-decoration:underline" onclick="S.view='p_contratos';render()">Cancelar edição</a>`;
    $('#dCtrBox').prepend(av);
    $('#dSalvar').textContent='💾 Salvar alterações'; $('#dSalvar').title='Atualiza o contrato e refaz as parcelas em aberto, sem gerar documento';
    $('#dLanc').checked = L.length>0 || !k.total; modalSujo=false;
  }
  var procTipo='geral';
  function juizo(v){ return !v ? '' : /^ju[ií]zo/i.test(v) ? v : (/^(juizado|n[uú]cleo|posto|cejusc|tribunal)/i.test(v)?'Juízo do ':'Juízo da ')+v; }
  function objetoProc(validar){ procTipo=procTipo||'geral';
    if(procTipo==='geral') return 'representar a Outorgante em todos os atos processuais ou administrativos, perante qualquer juízo, tribunal ou repartição pública.';
    const p=byId(S.processos,$('#dProc').value), vinc=$('#dPVinc').checked && p, fin=$('#dPFin').value.trim().replace(/\.$/,'');
    if(vinc) return `representar a Outorgante, com poderes especiais, nos autos do processo n.º ${p.numero||'(sem número)'}${p.vara?', em trâmite perante o '+juizo(p.vara):''}${fin?', para '+fin:''}, podendo praticar todos os atos necessários ao fiel cumprimento deste mandato.`;
    if(!fin){ if(validar) throw new Error('Procuração específica: descreva a finalidade (ex.: ajuizar ação de divórcio em face de Fulano).'); return 'representar a Outorgante, com poderes especiais, para [finalidade].'; }
    return `representar a Outorgante, com poderes especiais, para ${fin}.`;
  }
  function pintaProc(){
    const temProc=[...document.querySelectorAll('input[name=dDoc]:checked')].some(i=>/procura/i.test(byId(S.modelos,i.value)?.nome||''));
    $('#dProcBox').classList.toggle('hidden',!temProc);
    document.querySelectorAll('#dProcBox [data-pt]').forEach(b=>b.classList.toggle('on',b.dataset.pt===procTipo));
    $('#dPEsp').classList.toggle('hidden',procTipo!=='especifica');
    const p=byId(S.processos,$('#dProc').value);
    $('#dPVincW').classList.toggle('hidden',!p);
    if(!p) $('#dPVinc').checked=false;
    $('#dPFinL').textContent = $('#dPVinc').checked ? 'Finalidade (opcional)' : 'Finalidade';
    $('#dPFin').placeholder = $('#dPVinc').checked ? 'Ex.: apresentar contestação, interpor recurso, firmar acordo' : (p?.acao?`Ex.: ajuizar ${p.acao.split(' · ')[0].toLowerCase()}${p.parte_contraria?' em face de '+p.parte_contraria:''}`:'Ex.: ajuizar ação de divórcio em face de Fulano de Tal');
    $('#dPPrev').textContent=objetoProc(false);
  }
  document.querySelectorAll('#dProcBox [data-pt]').forEach(b=>b.onclick=()=>{ procTipo=b.dataset.pt; if(procTipo==='especifica' && $('#dProc').value) $('#dPVinc').checked=true; pintaProc(); });
  $('#dPVinc').onchange=pintaProc; $('#dPFin').oninput=pintaProc;
  document.querySelectorAll('input[name=dDoc]').forEach(i=>i.addEventListener('change',pintaProc));
  window._objetoProc=objetoProc;
  $('#dProc').onchange=()=>{ montaCtr(); pintaProc(); };
  document.querySelectorAll('input[name=dCtr]').forEach(r=>r.onchange=()=>montaCtr());
  let ctrTags=new Set();
  async function montaCtr(){
    const mid=document.querySelector('input[name=dCtr]:checked')?.value; const box=$('#dCtrBox');
    $('#dLancW').classList.toggle('hidden',!mid || !ehDono());
    if(!mid){ box.innerHTML='<h3>3. Dados do contrato</h3><div class="muted">Escolha um contrato à esquerda para preencher valores e condições.</div>'; ctrTags=new Set(); return; }
    const m=byId(S.modelos,mid); box.innerHTML='<h3>3. Dados do contrato</h3><div class="muted">Carregando modelo...</div>';
    ctrTags=tagsDoModelo(await baixarModelo(m));
    const p=byId(S.processos,$('#dProc').value);
    const has=t=>ctrTags.has(t);
    let h='<h3>3. Dados do contrato</h3><div class="fgrid">';
    if(has('numero_contrato')) h+=`<label class="f"><span>Nº do contrato</span><input id="c_numero_contrato" value="${proximoNumeroContrato()}"></label>`;
    if(has('comarca')) h+=`<label class="f"><span>Comarca</span><input id="c_comarca" value="${esc(p?.comarca?(p.comarca+'/MG'):'')}" placeholder="Ex.: Montes Claros/MG"></label>`;
    if(has('objeto')) h+=`<label class="f s2"><span>Objeto (ação / serviço)</span><input id="c_objeto" value="${esc(p?.acao?p.acao.toLowerCase():'')}"></label>`;
    if(has('instancias')) h+=`<label class="f"><span>Instâncias</span><select id="c_instancias"><option>primeira</option><option>primeira e segunda</option><option>primeira, segunda e terceira</option><option>segunda</option><option>terceira</option></select></label>`;
    if(has('percentual_exito')) h+=`<label class="f"><span>Percentual de êxito</span><input id="c_percentual_exito" placeholder="Ex.: 20% (vinte por cento)"></label>`;
    h+='</div>';
    if(has('itens')){
      h+=`<div class="muted" style="font-size:12px;text-transform:uppercase;margin:6px 0">Honorários pró-labore</div><table id="cItens"><thead><tr><th>Descrição</th><th>Fundamentação</th><th class="num" style="width:120px">Valor</th><th></th></tr></thead><tbody></tbody></table>
      <button class="btn sm" type="button" id="cAddItem" style="margin:8px 0">+ Item</button>
      <div class="fgrid"><label class="f"><span>Desconto condicional (R$)</span><input id="c_desconto" type="number" step="0.01" value="0"></label><div class="kpi" style="align-self:end;margin-bottom:10px"><div class="lbl">Total</div><div class="val" id="cTot">R$ 0,00</div></div>
      <label class="f"><span>Entrada (R$)</span><input id="c_entrada" type="number" step="0.01" value="0"></label><label class="f"><span>Vencimento / data da entrada</span><input id="c_venc_entrada" type="date" value=""></label>
      <label class="f"><span>Forma de pagamento da entrada</span><input id="c_forma_entrada" list="dlForma" value="" placeholder="Igual às parcelas"></label><label class="f" id="cNEntW"><span>Entrada em quantas vezes</span><input id="c_n_entrada" type="number" min="1" max="24" value="1"><small id="cNEntInfo" class="muted" style="display:block;margin-top:3px;font-size:12px"></small></label>
      <label class="f"><span>Nº de parcelas</span><input id="c_n_parcelas" type="number" min="0" value="0"></label><label class="f"><span>Valor de cada parcela</span><input id="c_valor_parcela" type="number" step="0.01" readonly style="background:#f4f5f7"><small id="cUltParc" class="muted" style="display:block;margin-top:3px;font-size:12px"></small></label>
      <label class="f"><span>Vencimento da 1ª parcela</span><input id="c_venc_parcela1" type="date" value="${addMeses(hoje(),1)}"></label>
      <label class="f"><span>Forma de pagamento das parcelas</span><input id="c_forma_pagamento" list="dlForma" value="" placeholder="Escolha ou digite"><datalist id="dlForma"><option value="Pix"><option value="Boleto"><option value="Transferência bancária"><option value="Dinheiro"><option value="Cartão de crédito"></datalist></label>
      <label class="chk s2 hidden" id="dAntecW"><input type="checkbox" id="dAntec" checked> Cartão com antecipação programada (no financeiro, a baixa quita todas as parcelas pelo valor líquido)</label></div>`;
    }
    const outras=[...ctrTags].filter(t=>!TAGS_CLIENTE.includes(t) && !['inst_sufixo','qual_a','rep_nome','qual_b','qualificacao','assinatura','objeto_proc','data_extenso','cidade','itens','n','descricao','fundamentacao','valor','subtotal','total','numero_contrato','comarca','objeto','instancias','percentual_exito','desconto','entrada','venc_entrada','n_parcelas','valor_parcela','venc_parcela1','forma_pagamento','numero_processo','vara','parte_contraria'].includes(t));
    if(outras.length) h+='<div class="fgrid">'+outras.map(t=>`<label class="f"><span>${esc(TAG_ROTULO[t]||t)}</span><input id="c_${t}"></label>`).join('')+'</div>';
    box.innerHTML=h;
    if(has('itens')){
      const addItem=(d='',f='',v='')=>{ const tr=document.createElement('tr'); tr.innerHTML=`<td><input value="${esc(d)}" style="width:100%;padding:5px;border:1px solid var(--line);border-radius:5px"></td><td><input value="${esc(f)}" placeholder="Tabela OAB/MG, item" style="width:100%;padding:5px;border:1px solid var(--line);border-radius:5px"></td><td><input type="number" step="0.01" value="${v}" style="width:110px;padding:5px;border:1px solid var(--line);border-radius:5px;text-align:right"></td><td><button class="btn sm" type="button">×</button></td>`; tr.querySelector('button').onclick=()=>{ tr.remove(); calc(); }; tr.querySelectorAll('input').forEach(i=>i.oninput=calc); $('#cItens tbody').appendChild(tr); };
      $('#cAddItem').onclick=()=>addItem(); addItem(p?.acao||'', '', '');
      ['c_desconto','c_entrada','c_n_parcelas'].forEach(i=>$('#'+i).oninput=calc);
    }
    calc();
  }
  const itensDigitados=()=>[...document.querySelectorAll('#cItens tbody tr')].map(tr=>{ const i=tr.querySelectorAll('input'); return {descricao:i[0].value.trim(),fundamentacao:i[1].value.trim(),valor:Number(i[2].value)||0}; }).filter(x=>x.descricao||x.valor);
  function calc(){
    if(!$('#cItens')) return;
    const sub=itensDigitados().reduce((s,i)=>s+i.valor,0), desc=Number($('#c_desconto').value)||0, tot=Math.max(0,sub-desc), ent=Number($('#c_entrada').value)||0, n=Number($('#c_n_parcelas').value)||0;
    $('#cTot').textContent=brl(tot);
    // parcelas iguais (arredondadas para baixo no centavo); a última absorve a diferença
    const vp = n>0 ? Math.floor((tot-ent)/n*100+1e-6)/100 : 0;
    $('#c_valor_parcela').value = n>0 ? vp.toFixed(2) : '';
    const ult = n>0 ? Math.round((tot-ent-vp*(n-1))*100)/100 : 0;
    const h=$('#cUltParc'); if(h) h.textContent = n>1 && Math.abs(ult-vp)>0.004 ? 'Última parcela: '+brl(ult) : '';
  }
  function dadosDoc(){
    if(!cli) throw new Error('Escolha o cliente.');
    if(precisaRep(cli) && !byId(S.clientes,cli.representante_id)) throw new Error((cli.tipo==='PJ'?'Informe o sócio/representante da empresa':'Informe o representante legal do cliente menor ou incapaz')+' no cadastro do cliente antes de gerar.');
    const p=byId(S.processos,$('#dProc').value), dt=$('#dData').value;
    const temProc=[...document.querySelectorAll('input[name=dDoc]:checked')].some(i=>/procura/i.test(byId(S.modelos,i.value)?.nome||''));
    const d={objeto_proc:window._objetoProc(temProc), nome:cli.nome,nacionalidade:cli.nacionalidade||'',estado_civil:cli.estado_civil||'',profissao:cli.profissao||'',rg:cli.rg||'',orgao_rg:cli.orgao_rg||'',cpf:cli.documento||'',endereco:cli.endereco||'', qualificacao:qualificacao(cli).split(MARCA).join(''), ...qualPartes(cli), assinatura:assinatura(cli),
      cidade:$('#dCid').value.trim(),data_extenso:dataExtenso(dt),numero_processo:p?.numero||'',vara:p?.vara||'',parte_contraria:p?.parte_contraria||''};
    ctrTags.forEach(t=>{ const el=$('#c_'+t); if(el && el.type!=='date' && el.type!=='number') d[t]=el.value.trim(); });
    d.inst_sufixo=instSufixo(d.instancias);
    if(ctrTags.has('itens')){
      const it=itensDigitados(); const sub=it.reduce((s,i)=>s+i.valor,0), desc=Number($('#c_desconto').value)||0, tot=Math.max(0,sub-desc);
      const ent=Number($('#c_entrada').value)||0, n=Number($('#c_n_parcelas').value)||0, vp=Number($('#c_valor_parcela').value)||0;
      if(ent>0 && !$('#c_venc_entrada').value) throw new Error('Informe o vencimento da entrada.');
      const vu = n>0 ? Math.round((tot-ent-vp*(n-1))*100)/100 : 0;
      Object.assign(d,{itens:it.map((x,i)=>({n:String(i+1),descricao:x.descricao,fundamentacao:x.fundamentacao,valor:brl(x.valor)})),subtotal:brl(sub),desconto:desc?brl(desc):'R$ 0,00',total:brl(tot),
        entrada:brl(ent),venc_entrada:ent?fdata($('#c_venc_entrada').value):'—',n_parcelas:n?String(n):'—',valor_parcela:n?(n>1&&Math.abs(vu-vp)>0.004?`${brl(vp)} (a última de ${brl(vu)})`:brl(vp)):'—',venc_parcela1:n?(/cart/i.test($('#c_forma_pagamento').value)?'conforme fatura do cartão de crédito':fdata($('#c_venc_parcela1').value)):'—',forma_pagamento:'', _fe:'', _ne:1, _fp:$('#c_forma_pagamento').value.trim(),
        _tot:tot,_ent:ent,_n:n,_vp:vp,_vu:vu,_ve:$('#c_venc_entrada').value,_v1:/cart/i.test($('#c_forma_pagamento').value)?(addMeses($('#dData').value||hoje(),1)):$('#c_venc_parcela1').value});
    }
    d._raw={campos:Object.fromEntries([...document.querySelectorAll('#dCtrBox [id^=c_]')].filter(e=>'value' in e).map(e=>[e.id,e.type==='checkbox'?e.checked:e.value])), itens:$('#cItens')?itensDigitados():[], cidade:$('#dCid').value, data:$('#dData').value, antec:$('#dAntec')?$('#dAntec').checked:null};
    if(d._tot!=null){ // entrada com forma própria e/ou parcelada
      const fe=($('#c_forma_entrada')?.value||'').trim(), fp=d._fp, ne=Math.max(1,Math.min(24,Math.round(Number($('#c_n_entrada')?.value)||1)));
      d._fe=fe||fp; d._ne=d._ent>0?ne:1;
      if(d._ent>0 && d._ne>1) d.entrada=`${brl(d._ent)} (em ${d._ne}x de ${brl(Math.round(d._ent/d._ne*100)/100)}${d._fe?' no '+d._fe.toLowerCase():''})`;
      const dif=d._ent>0 && fe && fe.toLowerCase()!==fp.toLowerCase();
      d.forma_pagamento = dif ? `entrada: ${fe}${d._ne>1?' em '+d._ne+'x':''}${d._n?'; parcelas: '+(fp||'—'):''}` : (fp || (d._ent>0&&fe?fe:''));
    }
    return d;
  }
  async function gerar(modoPdf){
    $('#dErr').textContent='';
    let d; try{ d=dadosDoc(); }catch(e){ $('#dErr').textContent=e.message; return; }
    const ids=[...document.querySelectorAll('input[name=dDoc]:checked')].map(i=>i.value); const ctr=document.querySelector('input[name=dCtr]:checked')?.value; if(ctr) ids.push(ctr);
    if(!ids.length){ $('#dErr').textContent='Escolha pelo menos um documento.'; return; }
    if(ctr && d.itens && !d.itens.length && ctrTags.has('itens')){ $('#dErr').textContent='Inclua pelo menos um item de honorários.'; return; }
    let token=null;
    if(modoPdf){ try{ token=await tokenMicrosoft(); }catch(e){ $('#dErr').textContent='Login da Microsoft não concluído: '+(e.message||e); return; } }
    const arquivos=[];
    for(const id of ids){
      const m=byId(S.modelos,id);
      const doc=new window.docxtemplater(new PizZip(await baixarModelo(m)),{paragraphLoop:true,linebreaks:true,nullGetter:()=>''});
      doc.render(d);
      const blob=doc.getZip().generate({type:'blob',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
      arquivos.push({nome:`${m.nome} - ${cli.nome}`.replace(/[\\/:*?"<>|]/g,'-'), blob});
    }
    if(modoPdf==='assinar'){
      const b=$('#dAss'); b.disabled=true; b.textContent='Preparando PDF...';
      try{ const pdfs=[]; for(const a of arquivos) pdfs.push(await converterPdf(token,a.blob)); const unico=await juntarPdfs(pdfs);
        if(ctr){ await registrarContrato(byId(S.modelos,ctr), d); }
        const nomes=ids.map(i=>byId(S.modelos,i)?.nome).filter(Boolean);
        novaAssinatura({blob:unico, cliente_id:cli.id, processo_id:$('#dProc').value||null, titulo:nomes.join(' + ')});
      }catch(e){ $('#dErr').textContent='Falha ao preparar o PDF: '+(e.message||e); }
      finally{ b.disabled=false; b.textContent='✍ Enviar para assinatura'; }
      return;
    }
    if(modoPdf){
      $('#dPdf').disabled=true; $('#dPdf').textContent='Convertendo...';
      try{ for(const a of arquivos){ const pdf=await converterPdf(token,a.blob); baixarBlob(pdf,a.nome+'.pdf'); } }
      catch(e){ $('#dErr').textContent='Falha ao converter no OneDrive: '+(e.message||e); }
      finally{ $('#dPdf').disabled=false; $('#dPdf').textContent='Baixar PDF'; }
    }
    else arquivos.forEach((a,i)=>setTimeout(()=>baixarBlob(a.blob,a.nome+'.docx'),i*400));
    if(ctr){ await registrarContrato(byId(S.modelos,ctr), d); }
    toast(arquivos.length+' documento(s) gerado(s).');
  }
  async function registrarContrato(m, d){
    const kEd = editId ? S.contratos.find(x=>x.id===editId) : null;
    // evita duplicar quando o mesmo contrato é gerado de novo (Word e depois PDF)
    if(!kEd && d.numero_contrato && S.contratos.some(k=>k.numero===d.numero_contrato && k.cliente_id===cli.id && k.modelo===m.nome)) return;
    const pid=$('#dProc').value||null;
    const {_tot,_ent,_n,_vp,_vu,_ve,_v1,_fe,_ne,_fp,itens,...resto}=d;
    const reg={cliente_id:cli.id,processo_id:pid,numero:d.numero_contrato||null,modelo:m.nome,dados:Object.assign(resto,{itens}),total:_tot||null};
    let ins, manter=[];
    if(kEd){
      await q(sb.from('contratos').update(reg).eq('id',kEd.id)); Object.assign(kEd,reg); ins=[kEd];
      if(ehDono() && $('#dLanc').checked){
        const L=lancsDoContrato(kEd); manter=L.filter(l=>l.pago || (l.efi_charge_id && !['canceled','expired'].includes(l.boleto_status)));
        const apagar=L.filter(l=>!manter.includes(l)).map(l=>l.id);
        if(apagar.length){ await q(sb.from('lancamentos').delete().in('id',apagar)); S.lanc=S.lanc.filter(l=>!apagar.includes(l.id)); }
        if(manter.length){ await q(sb.from('lancamentos').update({numero_contrato:reg.numero,cliente_id:cli.id,processo_id:pid}).in('id',manter.map(l=>l.id))); manter.forEach(l=>Object.assign(l,{numero_contrato:reg.numero,cliente_id:cli.id,processo_id:pid})); }
      } else { const ls=(S.lanc||[]).filter(l=>l.contrato_id===kEd.id); if(ls.length){ await q(sb.from('lancamentos').update({numero_contrato:reg.numero}).eq('contrato_id',kEd.id)); ls.forEach(l=>l.numero_contrato=reg.numero); } }
    } else { ins=await q(sb.from('contratos').insert(reg).select()); S.contratos.unshift(ins[0]); }
    if(ehDono() && $('#dLanc').checked && _tot>0){
      const cat=S.categorias.find(c=>c.escopo==='escritorio'&&c.tipo==='receita'&&/contratu/i.test(c.nome));
      const base={escopo:'escritorio',tipo:'receita',pago:false,categoria_id:cat?.id||null,cliente_id:cli.id,processo_id:pid,natureza_honorario:'contratual',contrato_id:ins[0].id,numero_contrato:d.numero_contrato||null,forma_pagamento:window.formaPg?window.formaPg(_fp):null,antecipacao:/cart/i.test(_fp||'')&&$('#dAntec')?.checked!==false,obs:'Contrato nº '+(d.numero_contrato||'')};
      const rows=[];
      if(_ent>0){ const cartE=/cart/i.test(_fe||''), ne=_ne||1, ge=ne>1?uuid():null, ve=Math.round(_ent/ne*100)/100;
        const extraE={forma_pagamento:window.formaPg?window.formaPg(_fe):null, antecipacao:cartE&&$('#dAntec')?.checked!==false};
        const antE=cartE&&$('#dAntec')?.checked!==false;
        for(let i=0;i<ne;i++){ const v=antE?proxUtilBanco(_ve):cartE?addMeses(_ve,i+1):addMeses(_ve,i); rows.push({...base,...extraE,descricao:`Honorários ${d.objeto||''} · entrada`.replace(/\s+/g,' '),valor:i===ne-1?Math.round((_ent-ve*(ne-1))*100)/100:ve,data:v,vencimento:v,grupo_id:ge,parcela:ne>1?i+1:null,total_parcelas:ne>1?ne:null}); } }
      const g=_n>1?uuid():null;
      const antP=/cart/i.test(_fp||'')&&$('#dAntec')?.checked!==false, dCtr=$('#dData').value||hoje();
      for(let i=0;i<_n;i++){ const v=antP?proxUtilBanco(dCtr):addMeses(_v1,i); rows.push({...base,descricao:`Honorários ${d.objeto||''}`.replace(/\s+/g,' ').trim(),valor:(i===_n-1&&_vu?_vu:_vp),data:v,vencimento:v,grupo_id:g,parcela:_n>1?i+1:null,total_parcelas:_n>1?_n:null}); }
      if(!rows.length){ const v=_v1||$('#dData').value||hoje(); rows.push({...base,descricao:`Honorários ${d.objeto||''}`.replace(/\s+/g,' ').trim(),valor:_tot,data:v,vencimento:v}); }
      // na edição, parcelas já pagas ou com boleto emitido ficam como estão e não são recriadas
      const mes=x=>(x.vencimento||x.data||'').slice(0,7), ehEnt=x=>/· entrada/.test(x.descricao||'');
      manter.forEach(l=>{ const i=rows.findIndex(r=>ehEnt(r)===ehEnt(l) && mes(r)===mes(l)); if(i>=0) rows.splice(i,1); });
      if(rows.length){ const r=await q(sb.from('lancamentos').insert(rows).select()); S.lanc=r.concat(S.lanc); toast(`${rows.length} lançamento(s) de honorários ${kEd?'refeitos':'criados'} no financeiro.`+(manter.length?` ${manter.length} pago(s)/com boleto mantido(s).`:'')); }
    }
  }
  const formaCartao=()=>{ const f=$('#c_forma_pagamento'); if(!f) return; const cart=/cart/i.test(f.value), cartE=/cart/i.test($('#c_forma_entrada')?.value||''); $('#dAntecW')?.classList.toggle('hidden',!(cart||cartE)); { const ne=Number($('#c_n_entrada')?.value)||1, ent=Number($('#c_entrada')?.value)||0, i=$('#cNEntInfo'); if(i) i.textContent = ne>1&&ent>0 ? `${ne}x de ${brl(Math.round(ent/ne*100)/100)}`+(cartE?($('#dAntec')?.checked!==false?' · com antecipação, todas caem 1 dia útil após a data da entrada':' · sem antecipação, mês a mês a partir de 30 dias'):'') : ''; } const v1=$('#c_venc_parcela1'); if(v1){ v1.disabled=cart; v1.style.background=cart?'#f4f5f7':''; v1.title=cart?'No cartão, as parcelas seguem a fatura do cliente':''; } };
  document.addEventListener('input',e=>{ if(['c_forma_pagamento','c_forma_entrada','c_n_entrada','c_entrada'].includes(e.target.id)) formaCartao(); });
  document.addEventListener('change',e=>{ if(['c_forma_pagamento','c_forma_entrada','c_n_entrada','dAntec'].includes(e.target.id)) formaCartao(); });
  $('#dSalvar').onclick=async()=>{ $('#dErr').textContent='';
    const ctr=document.querySelector('input[name=dCtr]:checked')?.value; if(!ctr){ $('#dErr').textContent='Escolha o modelo de contrato para salvar as informações.'; return; }
    let d; try{ d=dadosDoc(); }catch(e){ $('#dErr').textContent=e.message; return; }
    if(d.itens && !d.itens.length && ctrTags.has('itens')){ $('#dErr').textContent='Inclua pelo menos um item de honorários.'; return; }
    const m=byId(S.modelos,ctr);
    if(!editId && d.numero_contrato && S.contratos.some(k=>k.numero===d.numero_contrato && k.cliente_id===cli.id && k.modelo===m.nome)){ $('#dErr').textContent='Este contrato (nº '+d.numero_contrato+') já está salvo.'; return; }
    const b=$('#dSalvar'); b.disabled=true;
    try{ const era=editId; await registrarContrato(m, d); modalSujo=false; if(era){ editId=null; toast('Contrato atualizado.'); S.view='p_contratos'; render(); } else toast('Contrato salvo'+(ehDono()&&$('#dLanc')?.checked&&d._tot>0?' e lançamentos criados no financeiro.':'.')); }
    catch(e){ $('#dErr').textContent='Falha ao salvar: '+(e.message||e); }
    finally{ b.disabled=false; } };
  $('#dWord').onclick=()=>gerar(false);
  $('#dPdf').onclick=()=>gerar(true);
  $('#dAss').onclick=()=>gerar('assinar');
};
function baixarBlob(blob,nome){ const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=nome; document.body.appendChild(a); a.click(); setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove();},2000); }
async function abrirPdf(janela, arquivos){
  const w=janela; const d=w.document;
  d.open(); d.write(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(arquivos.map(a=>a.nome).join(' + '))}</title>
  <style>body{margin:0;background:#e9ebee}.barra{position:sticky;top:0;background:#14213d;color:#fff;padding:10px 16px;font:14px system-ui;display:flex;gap:12px;align-items:center;z-index:9}
  .barra button{background:#fff;border:0;border-radius:6px;padding:7px 14px;font-weight:600;cursor:pointer}
  .docx-wrapper{background:#e9ebee!important;padding:20px 0!important}.docx-wrapper>section.docx{box-shadow:0 2px 10px rgba(0,0,0,.15);margin-bottom:20px!important}
  @media print{.barra{display:none}body,.docx-wrapper{background:#fff!important;padding:0!important}.docx-wrapper>section.docx{box-shadow:none;margin:0!important;break-after:page}@page{margin:0}}</style></head>
  <body><div class="barra"><span style="flex:1">Na janela de impressão, escolha <b>Salvar como PDF</b> e deixe as margens em "Nenhuma".</span><button onclick="print()">Salvar PDF</button></div><div id="c"></div></body></html>`);
  d.close();
  const cont=d.getElementById('c');
  for(const a of arquivos){ const div=d.createElement('div'); cont.appendChild(div);
    await docx.renderAsync(a.blob, div, d.head, {inWrapper:true, ignoreWidth:false, ignoreHeight:false, breakPages:true, renderHeaders:true, renderFooters:true, renderFootnotes:true, useBase64URL:true}); }
  setTimeout(()=>{ try{ w.focus(); w.print(); }catch(e){} }, 700);
}

const SIT_CTR={ativo:['Ativo','ok'],suspenso:['Suspenso','wait'],encerrado:['Encerrado','neu']};
const pillCtr = k => { const [t,c]=SIT_CTR[k.situacao||'ativo']||SIT_CTR.ativo; return `<span class="pill ${c}">${t}</span>`; };
const lancsDoContrato = k => (S.lanc||[]).filter(l=>l.contrato_id===k.id || (!l.contrato_id && k.numero && l.obs==='Contrato nº '+k.numero && l.cliente_id===k.cliente_id));
let CTRF={sit:'',busca:''};
VIEWS.p_contratos = () => {
  const ed=pode('contratos','gerar'), fin=verFin();
  let K=S.contratos.slice();
  if(CTRF.sit) K=K.filter(k=>(k.situacao||'ativo')===CTRF.sit);
  if(CTRF.busca){ const b=CTRF.busca.toLowerCase(); K=K.filter(k=>((k.numero||'')+' '+nomeCli(k.cliente_id)+' '+(k.dados?.objeto||'')+' '+(k.modelo||'')).toLowerCase().includes(b)); }
  const cont=s=>S.contratos.filter(k=>(k.situacao||'ativo')===s).length;
  let abertoTot=0;
  const linhas=K.map(k=>{
    let finCols='';
    if(fin){ const L=lancsDoContrato(k), rec=L.filter(l=>l.pago).reduce((a,l)=>a+Number(l.valor),0), ab=L.filter(l=>!l.pago).reduce((a,l)=>a+Number(l.valor),0); abertoTot+=ab;
      finCols=`<td class="num">${k.total?brl(k.total):''}</td><td class="num">${rec?brl(rec):'<span class="muted">—</span>'}</td><td class="num ${ab&&L.some(l=>!l.pago&&(l.vencimento||l.data)<hoje())?'neg':''}">${ab?brl(ab):'<span class="muted">—</span>'}</td>`; }
    return `<tr><td>${fdata(k.created_at.slice(0,10))}</td><td>${esc(k.numero||'')}</td><td>${pillCtr(k)}</td><td>${k.cliente_id?`<a href="#" onclick="event.preventDefault();abrirCliente('${k.cliente_id}')">${esc(nomeCli(k.cliente_id))}</a>`:''}<br><span class="muted" style="font-size:12px">${esc(k.modelo||'')}</span></td><td>${esc(k.dados?.objeto||'')}</td>${finCols}
    <td class="num" style="white-space:nowrap"><button class="btn sm" onclick="ctrArquivo('${k.id}',false)">Word</button> <button class="btn sm" onclick="ctrArquivo('${k.id}',true)">PDF</button> ${ed?`<button class="btn sm" onclick="ctrEditar('${k.id}')">Editar</button> <button class="btn sm" onclick="ctrReabrir('${k.id}')" title="Alterar cliente, processo, itens, valores, entrada, parcelas e forma de pagamento">Valores</button>`:''} ${ehDono()?`<button class="btn sm danger" onclick="ctrExcluir('${k.id}')">Excluir</button>`:''}</td></tr>`; }).join('');
  $('#view').innerHTML = `<div class="row" style="margin-bottom:12px;gap:8px;flex-wrap:wrap">
    <input id="ctrB" placeholder="Buscar nº, cliente, objeto..." value="${esc(CTRF.busca)}" style="min-width:260px">
    ${[['','Todos',S.contratos.length],['ativo','Ativos',cont('ativo')],['suspenso','Suspensos',cont('suspenso')],['encerrado','Encerrados',cont('encerrado')]].map(([v,t,n])=>`<button class="btn sm ${CTRF.sit===v?'pri':''}" onclick="CTRF.sit='${v}';render()">${t} (${n})</button>`).join('')}
    ${fin?`<span class="grow"></span><span class="muted">Em aberto nos contratos listados: <b>${brl(abertoTot)}</b></span>`:''}</div>
  <div class="card" style="padding:0"><div class="tbl-wrap" style="max-height:72vh"><table><thead><tr><th>Data</th><th>Nº</th><th>Situação</th><th>Cliente</th><th>Objeto</th>${fin?'<th class="num">Total</th><th class="num">Recebido</th><th class="num">Em aberto</th>':''}<th></th></tr></thead><tbody>
  ${linhas||`<tr><td colspan="9" class="empty">Nenhum contrato.</td></tr>`}
  </tbody></table></div></div>
  <p class="muted" style="font-size:12.5px">Word abre o contrato para editar livremente ou imprimir. PDF sai pronto para imprimir. A qualificação do cliente é sempre puxada do cadastro atual.</p>`;
  const b=$('#ctrB'); b.oninput=()=>{ CTRF.busca=b.value; clearTimeout(b._t); b._t=setTimeout(()=>{ render(); const n=$('#ctrB'); n.focus(); n.setSelectionRange(n.value.length,n.value.length); },300); };
};
window.ctrExcluir = id => {
  const k=S.contratos.find(x=>x.id===id); const L=lancsDoContrato(k);
  const pagos=L.filter(l=>l.pago), abertos=L.filter(l=>!l.pago), soma=a=>brl(a.reduce((s,l)=>s+Number(l.valor),0));
  abrirModal(`<h3>Excluir contrato ${esc(k.numero||'')}</h3>
  <p><b>${esc(nomeCli(k.cliente_id))}</b> · ${esc(k.modelo||'')}${k.dados?.objeto?' · '+esc(k.dados.objeto):''}</p>
  ${pagos.length?`<div class="card" style="background:#fff4e5;border:1px solid #f0c36d;margin:10px 0;padding:12px 14px"><b>⚠ Este contrato tem ${pagos.length} parcela(s) já paga(s), somando ${soma(pagos)}.</b><br>Essas parcelas serão mantidas no financeiro, porque o valor já foi recebido. Só as parcelas em aberto serão excluídas.</div>`:''}
  <p>${abertos.length?`Serão excluídas <b>${abertos.length} parcela(s) em aberto</b> no financeiro, somando <b>${soma(abertos)}</b>.`:'Não há parcelas em aberto no financeiro.'}</p>
  <p class="muted" style="font-size:12.5px">O contrato sai da lista de contratos gerados. Esta ação não pode ser desfeita. Se o contrato só deixou de valer, prefira mudar a situação para "Encerrado" ou "Suspenso" em Editar.</p>
  <div class="modal-actions"><button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn danger" id="ceDel">Excluir contrato${abertos.length?' e parcelas em aberto':''}</button></div>`);
  $('#ceDel').onclick=async()=>{
    $('#ceDel').disabled=true;
    if(abertos.length){ const ids=abertos.map(l=>l.id); await q(sb.from('lancamentos').delete().in('id',ids)); S.lanc=S.lanc.filter(l=>!ids.includes(l.id)); }
    if(pagos.length){ const ids=pagos.map(l=>l.id); const upd={obs:'Contrato nº '+(k.numero||'')+' (contrato excluído)'}; await q(sb.from('lancamentos').update(upd).in('id',ids)); pagos.forEach(l=>Object.assign(l,upd,{contrato_id:null})); }
    await q(sb.from('contratos').delete().eq('id',k.id)); S.contratos=S.contratos.filter(x=>x.id!==k.id);
    fecharModal(); toast('Contrato excluído.'+(abertos.length?` ${abertos.length} parcela(s) em aberto removida(s).`:'')+(pagos.length?` ${pagos.length} paga(s) mantida(s).`:'')); render();
  };
};
/* refaz o contrato a partir dos dados salvos, com a qualificação atual do cliente */
function dadosContrato(k){
  const d=JSON.parse(JSON.stringify(k.dados||{})); const c=byId(S.clientes,k.cliente_id);
  if(c) Object.assign(d,{nome:c.nome,nacionalidade:c.nacionalidade||'',estado_civil:c.estado_civil||'',profissao:c.profissao||'',rg:c.rg||'',orgao_rg:c.orgao_rg||'',cpf:c.documento||'',endereco:c.endereco||'',qualificacao:qualificacao(c).split(MARCA).join(''),...qualPartes(c),assinatura:assinatura(c)});
  if(!d.numero_contrato) d.numero_contrato=k.numero||'';
  d.inst_sufixo=instSufixo(d.instancias);
  return d;
}
window.ctrArquivo = async (id, pdf) => {
  const k=S.contratos.find(x=>x.id===id); const m=S.modelos.find(x=>x.nome===k.modelo);
  if(!m){ toast('O modelo "'+k.modelo+'" não existe mais em Modelos.'); return; }
  try{
    const doc=new window.docxtemplater(new PizZip(await baixarModelo(m)),{paragraphLoop:true,linebreaks:true,nullGetter:()=>''});
    doc.render(dadosContrato(k));
    const blob=doc.getZip().generate({type:'blob',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
    const nome=`${k.modelo} ${k.numero||''} - ${nomeCliPuro(k.cliente_id)}`.replace(/[\\/:*?"<>|]/g,'-');
    if(!pdf){ baixarBlob(blob,nome+'.docx'); return; }
    toast('Convertendo para PDF...');
    const token=await tokenMicrosoft(); baixarBlob(await converterPdf(token,blob), nome+'.pdf');
  }catch(e){ toast('Erro ao gerar: '+(e.message||e)); }
};
window.ctrEditar = id => {
  const k=S.contratos.find(x=>x.id===id); const d=k.dados||{};
  const fixos=[['numero_contrato','Nº do contrato'],['cidade','Cidade'],['data_extenso','Data (por extenso)']];
  const outros=Object.keys(TAG_ROTULO).filter(t=>t in d && !['numero_contrato','cidade','numero_processo','vara','parte_contraria'].includes(t)).map(t=>[t,TAG_ROTULO[t]]);
  const inp=([t,r])=>`<label class="f${/objeto|forma_pagamento/.test(t)?' s2':''}"><span>${esc(r)}</span>${t==='objeto'?`<textarea data-t="${t}" rows="2">${esc(t==='numero_contrato'?(d[t]||k.numero||''):(d[t]||''))}</textarea>`:`<input data-t="${t}" value="${esc(t==='numero_contrato'?(d[t]||k.numero||''):(d[t]||''))}">`}</label>`;
  const itens=Array.isArray(d.itens)?d.itens:[];
  abrirModal(`<h3>Editar contrato ${esc(k.numero||'')}</h3>
  <p class="muted" style="font-size:12.5px;margin-top:0">${esc(k.modelo)} · ${esc(nomeCli(k.cliente_id))}. A qualificação vem do cadastro do cliente: para corrigi-la, edite o cliente.</p>
  <div class="fgrid"><label class="f"><span>Situação</span><select id="ceSit">${Object.entries(SIT_CTR).map(([v,[t]])=>`<option value="${v}" ${(k.situacao||'ativo')===v?'selected':''}>${t}</option>`).join('')}</select></label>${fixos.concat(outros).map(inp).join('')}</div>
  ${itens.length?`<h4 style="margin:12px 0 6px">Itens de honorários</h4>${itens.map((it,i)=>`<div class="fgrid"><label class="f"><span>Item ${i+1}</span><input data-i="${i}" data-c="descricao" value="${esc(it.descricao||'')}"></label><label class="f"><span>Fundamentação · ${esc(it.valor||'')}</span><input data-i="${i}" data-c="fundamentacao" value="${esc(it.fundamentacao||'')}"></label></div>`).join('')}<p class="muted" style="font-size:12px">Valores e parcelas não mudam aqui, porque já geraram lançamentos no financeiro. Para outros ajustes, baixe em Word e edite.</p>`:''}
  <div class="err" id="ceErr"></div>
  <div class="modal-actions"><button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn" onclick="ctrReabrir('${k.id}')" title="Alterar itens, valores, entrada, parcelas e forma de pagamento">Alterar valores e parcelas</button><button class="btn" id="ceWord">Salvar e baixar Word</button><button class="btn pri" id="ceOk">Salvar</button></div>`,{largo:true});
  const salvar=async()=>{
    const nd=JSON.parse(JSON.stringify(d));
    document.querySelectorAll('#modalBox [data-t]').forEach(el=>nd[el.dataset.t]=el.value.trim());
    document.querySelectorAll('#modalBox [data-i]').forEach(el=>{ nd.itens[+el.dataset.i][el.dataset.c]=el.value.trim(); });
    const upd={dados:nd,numero:nd.numero_contrato||null,situacao:$('#ceSit').value};
    await q(sb.from('contratos').update(upd).eq('id',k.id)); Object.assign(k,upd); if(upd.numero!==undefined){ const ls=(S.lanc||[]).filter(l=>l.contrato_id===k.id); if(ls.length){ await q(sb.from('lancamentos').update({numero_contrato:upd.numero}).eq('contrato_id',k.id)); ls.forEach(l=>l.numero_contrato=upd.numero); } }
    modalSujo=false; fecharModal(); toast('Contrato atualizado.'); render();
  };
  $('#ceOk').onclick=salvar;
  $('#ceWord').onclick=async()=>{ await salvar(); ctrArquivo(k.id,false); };
};

/* ---------- MODELOS ---------- */
VIEWS.p_modelos = () => {
  const gere=pode('modelos','gerenciar');
  $('#view').innerHTML = `<div class="card ${gere?'':'hidden'}" style="margin-bottom:14px"><h3>Enviar modelos (.docx)</h3>
    <p class="muted" style="margin-top:0">Marque no Word os campos variáveis com chaves, por exemplo <code>{nome}</code>, <code>{cpf}</code>, <code>{endereco}</code>, <code>{data_extenso}</code>. Arquivos cujo nome começa com "Contrato" entram como contrato.</p>
    <input type="file" id="mFile" accept=".docx" multiple> <button class="btn pri" id="mEnviar">Enviar</button> <span id="mSt" class="muted"></span></div>
  <div class="card" style="padding:0"><table><thead><tr><th>Modelo</th><th>Tipo</th><th>Campos</th><th></th></tr></thead><tbody>
  ${S.modelos.map(m=>`<tr><td><b>${esc(m.nome)}</b></td><td>${m.categoria==='contrato'?'Contrato':'Procuração / declaração'}</td><td class="muted" id="mt_${m.id}" style="font-size:12px">…</td>
    <td class="num"><button class="btn sm" onclick="baixarModeloOriginal('${m.id}')">Baixar</button> ${gere?`<button class="btn sm" onclick="renomearModelo('${m.id}')">Editar</button> <button class="btn sm danger" onclick="excluirModelo('${m.id}')">Excluir</button>`:''}</td></tr>`).join('')||'<tr><td colspan="4" class="empty">Nenhum modelo.</td></tr>'}
  </tbody></table></div>`;
  S.modelos.forEach(async m=>{ try{ const t=[...tagsDoModelo(await baixarModelo(m))]; const el=$('#mt_'+m.id); if(el) el.textContent=t.join(', '); }catch(e){} });
  $('#mEnviar').onclick = async () => {
    const files=[...$('#mFile').files]; if(!files.length){ toast('Escolha os arquivos.'); return; }
    let n=0;
    for(const f of files){
      $('#mSt').textContent=`Enviando ${f.name}...`;
      const path=`${S.donoId}/${uuid()}.docx`;
      const {error}=await sb.storage.from('modelos').upload(path,f,{contentType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
      if(error){ toast('Erro: '+error.message); continue; }
      const nome=f.name.replace(/\.docx$/i,'');
      const d=await q(sb.from('modelos').insert({nome,categoria:/^contrato/i.test(nome)?'contrato':'cliente',arquivo:path,ordem:/^contrato/i.test(nome)?50:10}).select()); S.modelos.push(d[0]); n++;
    }
    $('#mSt').textContent=''; toast(n+' modelo(s) enviado(s).'); VIEWS.p_modelos();
  };
};
window.baixarModeloOriginal = async id => { const m=byId(S.modelos,id); baixarBlob(new Blob([await baixarModelo(m)]), m.nome+'.docx'); };
window.renomearModelo = id => {
  const m=byId(S.modelos,id);
  abrirModal(`<h3>Editar modelo</h3><label class="f"><span>Nome</span><input id="rmN" value="${esc(m.nome)}"></label>
  <label class="f"><span>Tipo</span><select id="rmC"><option value="cliente">Procuração / declaração</option><option value="contrato">Contrato</option></select></label>
  <label class="f"><span>Substituir arquivo (opcional)</span><input type="file" id="rmF" accept=".docx"></label>
  <div class="modal-actions"><button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" id="rmOk">Salvar</button></div>`);
  $('#rmC').value=m.categoria;
  $('#rmOk').onclick=async()=>{
    const f=$('#rmF').files[0];
    if(f){ const {error}=await sb.storage.from('modelos').update(m.arquivo,f,{contentType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',upsert:true}); if(error){ toast('Erro: '+error.message); return; } delete modeloCache[m.id]; }
    const row={nome:$('#rmN').value.trim()||m.nome,categoria:$('#rmC').value}; await q(sb.from('modelos').update(row).eq('id',id)); Object.assign(m,row); fecharModal(); render(); };
};
window.excluirModelo = id => confirmar('Excluir este modelo? Os documentos já gerados não são afetados.', async()=>{
  const m=byId(S.modelos,id); await sb.storage.from('modelos').remove([m.arquivo]); await q(sb.from('modelos').delete().eq('id',id)); S.modelos=S.modelos.filter(x=>x.id!==id); render(); });

/* ao trocar de área pelo menu, render() já cuida; se o app já iniciou antes deste arquivo carregar, recarrega */
if(S.user){ carregarProc().then(()=>{ if(S.area==='proc') render(); }); }

/* =====================================================================
   USUÁRIOS E PERMISSÕES (só o administrador)
   ===================================================================== */
const AREAS_PERM = [
  ['clientes','Clientes',[['ver','Ver'],['editar','Cadastrar e editar'],['excluir','Excluir']]],
  ['processos','Processos e andamentos',[['ver','Ver'],['editar','Cadastrar e editar'],['excluir','Excluir']]],
  ['agenda','Agenda',[['ver','Ver'],['editar','Criar, editar e concluir'],['excluir','Excluir']]],
  ['documentos','Documentos',[['gerar','Gerar procuração e declarações']]],
  ['contratos','Contratos',[['ver','Ver contratos gerados'],['gerar','Gerar contratos (com valores)']]],
  ['financeiro','Financeiro do escritório',[['ver','Ver honorários e valores de clientes e processos']]],
  ['modelos','Modelos',[['gerenciar','Enviar, trocar e excluir modelos']]],
];
const PRESETS = {
  leitura:{clientes:{ver:true},processos:{ver:true},agenda:{ver:true}},
  operador:{clientes:{ver:true,editar:true},processos:{ver:true,editar:true},agenda:{ver:true,editar:true},documentos:{gerar:true}},
  completo:{clientes:{ver:true,editar:true,excluir:true},processos:{ver:true,editar:true,excluir:true},agenda:{ver:true,editar:true,excluir:true},documentos:{gerar:true},contratos:{ver:true,gerar:true},modelos:{gerenciar:true}},
};
function resumoPerm(p){
  const out=[]; AREAS_PERM.forEach(([k,t,acs])=>{ const on=acs.filter(([a])=>p?.[k]?.[a]).map(x=>x[1].split(' ')[0].toLowerCase()); if(on.length) out.push(`${t}: ${on.join(', ')}`); });
  return out.join(' · ') || 'Nenhuma permissão';
}
VIEWS.p_usuarios = () => {
  if(!ehDono()){ $('#view').innerHTML='<div class="card empty">Somente o administrador acessa esta tela.</div>'; return; }
  const url=location.origin+location.pathname;
  $('#view').innerHTML = `<div class="card" style="margin-bottom:14px"><h3>Como incluir alguém</h3>
    <p style="margin:0">1. Cadastre aqui o nome, o e-mail e as permissões da pessoa. 2. Ela acessa <b>${esc(url)}</b>, clica em "Criar conta" com esse mesmo e-mail e confirma pelo link recebido. 3. O acesso é liberado automaticamente, só com o que você marcou. Usuários nunca veem o Financeiro.</p></div>
  <div class="card" style="padding:0"><table><thead><tr><th>Usuário</th><th>Situação</th><th>Permissões</th><th></th></tr></thead><tbody>
  ${(S.membros||[]).map(m=>`<tr><td><b>${esc(m.nome)}</b><br><span class="muted">${esc(m.email)}</span></td>
    <td>${!m.ativo?'<span class="pill neu">Bloqueado</span>':m.user_id?'<span class="pill ok">Ativo</span>':'<span class="pill wait">Aguardando criar a conta</span>'}</td>
    <td class="muted" style="font-size:12.5px">${esc(resumoPerm(m.permissoes))}</td><td class="num"><button class="btn sm" onclick="formMembro('${m.id}')">Editar</button></td></tr>`).join('')||'<tr><td colspan="4" class="empty">Nenhum usuário além de você.</td></tr>'}
  </tbody></table></div>`;
};
async function adminUsuarios(acao, membro_id, extra={}){
  const { data:{session} } = await sb.auth.getSession();
  try{ const r=await fetch(SUPABASE_URL+'/functions/v1/admin-usuarios',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token,apikey:SUPABASE_ANON_KEY},body:JSON.stringify({acao,membro_id,redirect:location.origin+location.pathname,...extra})}); return await r.json(); }
  catch(e){ return {erro:'Falha de conexão com o servidor.'}; }
}
window.formMembro = id => {
  const m = id ? S.membros.find(x=>x.id===id) : {nome:'',email:'',ativo:true,permissoes:JSON.parse(JSON.stringify(PRESETS.operador))};
  abrirModal(`<h3>${id?'Editar':'Novo'} usuário</h3>
  <div class="fgrid"><label class="f"><span>Nome</span><input id="uNome" value="${esc(m.nome)}"></label>
  <label class="f"><span>E-mail</span><input id="uEmail" type="email" value="${esc(m.email)}" ${m.user_id?'disabled':''}></label></div>
  <div class="row" style="margin-bottom:10px"><span class="muted">Modelos prontos:</span>${Object.entries({leitura:'Só consulta',operador:'Operador',completo:'Completo'}).map(([k,t])=>`<button class="btn sm" type="button" data-preset="${k}">${t}</button>`).join('')}</div>
  <table><tbody>${AREAS_PERM.map(([k,t,acs])=>`<tr><td><b>${t}</b></td><td>${acs.map(([a,r])=>`<label class="chk" style="margin:2px 0"><input type="checkbox" data-k="${k}" data-a="${a}" ${m.permissoes?.[k]?.[a]?'checked':''}> ${r}</label>`).join('')}</td></tr>`).join('')}</tbody></table>
  <p class="muted" style="font-size:12.5px">Para editar ou excluir, a pessoa também precisa poder ver. O Financeiro e os valores de honorários ficam sempre fora do alcance dos usuários.</p>
  <label class="chk"><input type="checkbox" id="uAtivo" ${m.ativo?'checked':''}> Acesso liberado</label>
  ${id?`<div class="card" style="margin:12px 0 0;padding:12px 14px"><b>Senha</b>
    <p class="muted" style="font-size:12.5px;margin:4px 0 8px">${m.user_id?'Envie um link para a pessoa criar a nova senha, ou defina uma senha provisória e passe a ela.':'Esta pessoa ainda não tem acesso. Envie o convite: ela recebe um e-mail para criar a própria senha.'}</p>
    <div class="row">${m.user_id?'':'<button class="btn sm pri" type="button" id="uConv">Enviar convite por e-mail</button>'}<button class="btn sm" type="button" id="uLink">Enviar link de redefinição</button>
    <input type="password" id="uSenhaProv" placeholder="Senha provisória (mín. 8)" autocomplete="new-password" style="max-width:210px">
    <button class="btn sm" type="button" id="uDefSenha">Definir senha</button></div>
    <div class="err" id="uSErr"></div></div>`:''}
  <div class="err" id="uErr"></div>
  <div class="modal-actions">${id?'<button class="btn danger" id="uDel" style="margin-right:auto">Remover</button>':''}<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" id="uOk">Salvar</button></div>`);
  document.querySelectorAll('[data-preset]').forEach(b=>b.onclick=()=>{ const p=PRESETS[b.dataset.preset]; document.querySelectorAll('input[data-k]').forEach(i=>{ i.checked=!!p[i.dataset.k]?.[i.dataset.a]; }); });
  document.querySelectorAll('input[data-k]').forEach(i=>i.onchange=()=>{ const k=i.dataset.k;
    if(i.checked && i.dataset.a!=='ver'){ const v=document.querySelector(`input[data-k="${k}"][data-a="ver"]`); if(v) v.checked=true; }
    if(!i.checked && i.dataset.a==='ver') document.querySelectorAll(`input[data-k="${k}"]`).forEach(x=>x.checked=false); });
  $('#uOk').onclick = async () => {
    const perm={}; document.querySelectorAll('input[data-k]').forEach(i=>{ if(i.checked){ (perm[i.dataset.k]=perm[i.dataset.k]||{})[i.dataset.a]=true; } });
    const row={nome:$('#uNome').value.trim(), ativo:$('#uAtivo').checked, permissoes:perm};
    if(!m.user_id) row.email=$('#uEmail').value.trim().toLowerCase();
    if(!row.nome || (!m.user_id && !/^\S+@\S+\.\S+$/.test(row.email))){ $('#uErr').textContent='Informe nome e e-mail válidos.'; return; }
    if(row.email && row.email===S.user.email.toLowerCase()){ $('#uErr').textContent='Este é o seu e-mail de administrador.'; return; }
    if(id){ await q(sb.from('membros').update(row).eq('id',id)); Object.assign(m,row); }
    else { const d=await q(sb.from('membros').insert(row).select()); S.membros.push(d[0]);
      const c=await adminUsuarios('convidar',d[0].id);
      modalSujo=false; fecharModal(); toast(c.erro?'Usuário salvo, mas o convite não foi enviado: '+c.erro:'Usuário salvo. Convite enviado para '+row.email+'.'); render(); return; }
    fecharModal(); toast('Usuário salvo.'); render();
  };
  if(id && $('#uConv')) $('#uConv').onclick=async()=>{ $('#uConv').disabled=true; const c=await adminUsuarios('convidar',id); $('#uConv').disabled=false;
      $('#uSErr').style.color=c.erro?'':'var(--ok)'; $('#uSErr').textContent=c.erro||('Convite enviado para '+m.email+'.'); };
  if(id){
    $('#uLink').onclick=async()=>{ const r=await sb.auth.resetPasswordForEmail(m.email,{redirectTo:location.origin+location.pathname});
      if(r.error){ $('#uSErr').style.color=''; $('#uSErr').textContent=r.error.message; return; }
      $('#uSErr').style.color='var(--ok)'; $('#uSErr').textContent='Link enviado para '+m.email+'.'; };
    $('#uDefSenha').onclick=async()=>{ const senha=$('#uSenhaProv').value;
      if(senha.length<8){ $('#uSErr').style.color=''; $('#uSErr').textContent='A senha precisa ter ao menos 8 caracteres.'; return; }
      $('#uDefSenha').disabled=true;
      const { data:{session} } = await sb.auth.getSession();
      let d; try{ const r=await fetch(SUPABASE_URL+'/functions/v1/admin-usuarios',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token,apikey:SUPABASE_ANON_KEY},body:JSON.stringify({acao:'definir_senha',membro_id:id,senha})}); d=await r.json(); }catch(e){ d={erro:'Falha de conexão com o servidor.'}; }
      $('#uDefSenha').disabled=false;
      if(d.erro){ $('#uSErr').style.color=''; $('#uSErr').textContent=d.erro; return; }
      $('#uSenhaProv').value=''; $('#uSErr').style.color='var(--ok)'; $('#uSErr').textContent='Senha definida. Passe a senha à pessoa e peça que ela troque em "Alterar senha".'; };
  }
  if(id) $('#uDel').onclick=()=>confirmar('Remover este usuário? Ele perde o acesso imediatamente. O que ele cadastrou continua no sistema.', async()=>{ await q(sb.from('membros').delete().eq('id',id)); S.membros=S.membros.filter(x=>x.id!==id); render(); });
};


/* =====================================================================
   PDF FIEL: conversão pelo Word on-line (Microsoft Graph / OneDrive)
   ===================================================================== */
const MS_CLIENT_ID = 'cc0c49e0-18b7-4bae-91bc-e74a3bed313a';
const MS_SCOPES = ['Files.ReadWrite.AppFolder'];
let msalApp = null;
function msalInst(){
  if(!msalApp){
    const base = location.origin + location.pathname.replace(/[^/]*$/, '');
    msalApp = new msal.PublicClientApplication({ auth:{ clientId:MS_CLIENT_ID, authority:'https://login.microsoftonline.com/common', redirectUri: base+'redirect.html' }, cache:{ cacheLocation:'localStorage' } });
  }
  return msalApp;
}
async function tokenMicrosoft(){
  const app = msalInst();
  const conta = app.getAllAccounts()[0];
  if(conta){ try{ return (await app.acquireTokenSilent({scopes:MS_SCOPES, account:conta})).accessToken; }catch(e){} }
  const r = await app.loginPopup({scopes:MS_SCOPES, prompt:'select_account'});
  return (await app.acquireTokenSilent({scopes:MS_SCOPES, account:r.account})).accessToken;
}
async function converterPdf(token, blob){
  const nome = 'conv_'+uuid()+'.docx';
  const H = {Authorization:'Bearer '+token};
  if(!window.__approot){ const ar=await fetch('https://graph.microsoft.com/v1.0/me/drive/special/approot',{headers:H}); if(!ar.ok) throw new Error('pasta '+ar.status+' '+(await ar.text()).slice(0,160)); window.__approot=(await ar.json()).id; }
  const up = await fetch(`https://graph.microsoft.com/v1.0/me/drive/items/${window.__approot}:/${nome}:/content`, {method:'PUT', headers:{...H,'Content-Type':'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}, body:blob});
  if(!up.ok) throw new Error('envio '+up.status+' '+(await up.text()).slice(0,160));
  const item = await up.json();
  try{
    const r = await fetch(`https://graph.microsoft.com/v1.0/me/drive/items/${item.id}/content?format=pdf`, {headers:H});
    if(!r.ok) throw new Error('conversão '+r.status+' '+(await r.text()).slice(0,160));
    return await r.blob();
  } finally {
    fetch(`https://graph.microsoft.com/v1.0/me/drive/items/${item.id}`, {method:'DELETE', headers:H}).catch(()=>{});
  }
}

function tabelaFinLeitura(L){
  return `<table><thead><tr><th>Vencimento</th><th>Descrição</th><th>Situação</th><th class="num">Valor</th></tr></thead><tbody>${L.sort((a,b)=>(a.vencimento||a.data).localeCompare(b.vencimento||b.data)).map(l=>{ const st=statusL(l); return `<tr><td>${fdata(l.vencimento||l.data)}</td><td>${esc(l.descricao)}${l.total_parcelas>1?` <span class="muted">(${l.parcela}/${l.total_parcelas})</span>`:''}</td><td><span class="pill ${st.cls}">${st.t}</span></td><td class="num">${l.tipo==='despesa'?'−':''}${brl(l.valor)}</td></tr>`; }).join('')}</tbody></table>`;
}

/* =====================================================================
   ETIQUETAS
   ===================================================================== */
const CORES_ETQ = ['#1f5f8b','#c62828','#b26b00','#0a7d24','#6a4ce2','#d6336c','#00897b','#5f6670'];
function corEtq(nome){ return (S.etiquetas||[]).find(e=>e.nome===nome)?.cor || '#5f6670'; }
function pillEtq(nome){ const c=corEtq(nome); return `<span class="pill" style="background:${c}1f;color:${c};border:1px solid ${c}55">${esc(nome)}</span>`; }
VIEWS.p_etiquetas = () => {
  const E=(S.etiquetas||[]).slice().sort((a,b)=>a.nome.localeCompare(b.nome));
  $('#view').innerHTML = `<div class="card" style="padding:0"><table><thead><tr><th>Etiqueta</th><th class="num">Processos</th><th></th></tr></thead><tbody>
  ${E.map(e=>{ const n=S.processos.filter(p=>(p.etiquetas||[]).includes(e.nome)).length;
    return `<tr><td>${pillEtq(e.nome)}</td><td class="num">${n?`<a style="cursor:pointer;text-decoration:underline" onclick="PF.etiqueta='${esc(e.nome)}';PF.status='';S.view='p_processos';render()">${n}</a>`:'0'}</td><td class="num"><button class="btn sm" onclick="formEtiqueta('${e.id}')">Editar</button></td></tr>`; }).join('') || '<tr><td colspan="3" class="empty">Nenhuma etiqueta. Clique em "+ Etiqueta".</td></tr>'}
  </tbody></table></div>`;
};
window.formEtiqueta = id => {
  const e = id ? S.etiquetas.find(x=>x.id===id) : {nome:'',cor:CORES_ETQ[(S.etiquetas||[]).length%CORES_ETQ.length]};
  let cor=e.cor;
  abrirModal(`<h3>${id?'Editar':'Nova'} etiqueta</h3>
  <label class="f"><span>Nome</span><input id="gNome" value="${esc(e.nome)}" placeholder="Ex.: Urgente, Família, Liminar"></label>
  <span style="display:block;font-size:12.5px;color:var(--ink2);margin-bottom:6px">Cor</span>
  <div id="gCores" style="display:flex;gap:8px;margin-bottom:12px"></div>
  <div id="gPrev" style="margin-bottom:6px"></div>
  ${id?`<p class="muted" style="font-size:12.5px">Ao renomear, todos os processos com esta etiqueta são atualizados.</p>`:''}
  <div class="err" id="gErr"></div>
  <div class="modal-actions">${id&&pode('processos','excluir')?'<button class="btn danger" id="gDel" style="margin-right:auto">Excluir</button>':''}<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" id="gOk">Salvar</button></div>`);
  const pinta=()=>{ $('#gCores').innerHTML=CORES_ETQ.map(c=>`<button type="button" data-c="${c}" style="width:28px;height:28px;border-radius:50%;background:${c};border:3px solid ${c===cor?'#191919':'#fff'};box-shadow:0 0 0 1px #ccc;cursor:pointer"></button>`).join('');
    $('#gCores').querySelectorAll('[data-c]').forEach(b=>b.onclick=()=>{ cor=b.dataset.c; pinta(); });
    const n=$('#gNome').value.trim()||'Exemplo'; $('#gPrev').innerHTML=`<span class="pill" style="background:${cor}1f;color:${cor};border:1px solid ${cor}55">${esc(n)}</span>`; };
  $('#gNome').oninput=pinta; pinta();
  $('#gOk').onclick=async()=>{
    const nome=$('#gNome').value.trim(); if(!nome){ $('#gErr').textContent='Informe o nome.'; return; }
    if(S.etiquetas.some(x=>x.id!==id && x.nome.toLowerCase()===nome.toLowerCase())){ $('#gErr').textContent='Já existe uma etiqueta com esse nome.'; return; }
    if(id){
      const antigo=e.nome;
      await q(sb.from('etiquetas').update({nome,cor}).eq('id',id));
      if(antigo!==nome){ for(const p of S.processos.filter(p=>(p.etiquetas||[]).includes(antigo))){ const novas=p.etiquetas.map(x=>x===antigo?nome:x); await q(sb.from('processos').update({etiquetas:novas}).eq('id',p.id)); p.etiquetas=novas; } }
      Object.assign(e,{nome,cor});
    } else { const d=await q(sb.from('etiquetas').insert({nome,cor}).select()); S.etiquetas.push(d[0]); }
    fecharModal(); toast('Etiqueta salva.'); render();
  };
  if(id&&$('#gDel')) $('#gDel').onclick=()=>{ const n=S.processos.filter(p=>(p.etiquetas||[]).includes(e.nome)).length;
    confirmar(`Excluir a etiqueta "${e.nome}"?${n?` Ela será retirada de ${n} processo(s).`:''}`, async()=>{
      for(const p of S.processos.filter(p=>(p.etiquetas||[]).includes(e.nome))){ const novas=p.etiquetas.filter(x=>x!==e.nome); await q(sb.from('processos').update({etiquetas:novas}).eq('id',p.id)); p.etiquetas=novas; }
      await q(sb.from('etiquetas').delete().eq('id',id)); S.etiquetas=S.etiquetas.filter(x=>x.id!==id); render(); }); };
};

/* =====================================================================
   PUBLICAÇÕES (DJEN / Comunica PJe) → prazos na agenda
   ===================================================================== */
const DJEN_API = 'https://comunicaapi.pje.jus.br/api/v1/comunicacao';
const PUBF0 = () => ({busca:'', tribunal:'', per:'', de:'', ate:'', venc:'', vde:'', vate:'', vinc:'', pres:false, cli:'', tipo:'', orgao:'', agenda:'', ord:'disp'});
const PUBF = Object.assign({status:'nova'}, PUBF0());
const oabsMonitoradas = () => lerPref('oabs_djen') || [{num:'161542', uf:'MG'}];
const nomesMonitorados = () => lerPref('nomes_djen') || ['MARCOS VINICIUS BARBOSA LIMA'];
const oabsOutros = () => lerPref('oabs_djen_outros') || [], nomesOutros = () => lerPref('nomes_djen_outros') || [];
const mkFontes = (os,ns,meu) => os.map(o=>({f:`numeroOab=${encodeURIComponent(o.num)}&ufOab=${encodeURIComponent(o.uf)}`, rot:o.num+'/'+o.uf, meu})).concat(ns.map(n=>({f:'nomeAdvogado='+encodeURIComponent(n), rot:n, meu})));
const fontesDjen = () => mkFontes(oabsMonitoradas(), nomesMonitorados(), true).concat(mkFontes(oabsOutros(), nomesOutros(), false));
// feriados nacionais (fixos + Sexta-feira Santa) e recesso forense de 20/12 a 20/01
function pascoa(y){ const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),mes=Math.floor((h+l-7*m+114)/31),dia=((h+l-7*m+114)%31)+1; return new Date(y,mes-1,dia,12); }
const _fer={};
function feriados(y){ if(_fer[y]) return _fer[y]; const s=new Set(['01-01','04-21','05-01','09-07','10-12','11-02','11-15','11-20','12-25'].map(x=>y+'-'+x)); const p=pascoa(y); p.setDate(p.getDate()-2); s.add(isoDe(p)); return _fer[y]=s; }
// dia útil bancário: sem fim de semana, feriados nacionais e carnaval (sem recesso forense)
function proxUtilBanco(iso){ const ok=v=>{ const w=new Date(v+'T12:00').getDay(); if(w===0||w===6) return false; const y=+v.slice(0,4); if(feriados(y).has(v)) return false; const p=pascoa(y), c=[48,47].map(n=>{ const d=new Date(p); d.setDate(d.getDate()-n); return isoDe(d); }); return !c.includes(v); }; let x=addDias(iso,1); while(!ok(x)) x=addDias(x,1); return x; }
window.proxUtilBanco=proxUtilBanco;
const recesso = iso => { const md=iso.slice(5); return md>='12-20' || md<='01-20'; };
const diaUtilSemRecesso = iso => { const w=new Date(iso+'T12:00').getDay(); return w!==0 && w!==6 && !feriados(+iso.slice(0,4)).has(iso); };
const diaUtil = iso => diaUtilSemRecesso(iso) && !recesso(iso);
const proxUtil = iso => { let x=addDias(iso,1); while(!diaUtil(x)) x=addDias(x,1); return x; };
const antUtil = iso => { let x=addDias(iso,-1); while(!diaUtil(x)) x=addDias(x,-1); return x; };
// Prazo de publicação. Úteis (CPC): conta só dias úteis, suspenso no recesso de 20/12 a 20/01.
// Corridos (CPP art. 798): exclui o dia do começo, começa no 1º dia útil após a publicação, conta todos os dias,
// fica suspenso no recesso (art. 798-A) salvo réu preso/urgente, e termina prorrogado ao próximo dia útil.
// Evento na agenda: 1 dia útil antes do vencimento.
function calcPrazo(dataDisp, dias, corridos=false, urgente=false){
  if(!corridos){
    const publicacao = proxUtil(dataDisp);          // 1º dia útil após a disponibilização
    let fim = publicacao; for(let i=0;i<dias;i++) fim = proxUtil(fim);
    return {publicacao, inicio: proxUtil(publicacao), fim, evento: antUtil(fim)};
  }
  const util = x => diaUtilSemRecesso(x) && (urgente || !recesso(x));
  const prox = x => { let y=addDias(x,1); while(!util(y)) y=addDias(y,1); return y; };
  const publicacao = prox(dataDisp), inicio = prox(publicacao);
  let fim = inicio, n = 1;
  while(n < dias){ fim = addDias(fim,1); if(!urgente && recesso(fim)) continue; n++; }
  if(!util(fim)) fim = prox(fim);
  let evento = addDias(fim,-1); while(!util(evento)) evento = addDias(evento,-1);
  return {publicacao, inicio, fim, evento};
}
window.calcPrazo = calcPrazo;
// processo criminal: sugere contagem em dias corridos
const ehCriminal = t => /crim|penal|j[uú]ri|habeas|inqu[eé]rito|termo circunstanciado|viol[eê]ncia dom[eé]stica|flagrante|cust[oó]dia|seeu/i.test(t||'');
const criminalPub = x => { const p=byId(S.processos,x.processo_id); return ehCriminal([p?.acao,p?.vara,x.classe,x.orgao].join(' ')); };
const prazoPub = x => x.prazo_dias ? calcPrazo(x.data_disp, x.prazo_dias, !!x.prazo_corridos, !!x.prazo_urgente) : null;
const rotContagem = x => x.prazo_corridos ? 'dias corridos' : 'dias úteis';
const NUM_EXT = {um:1,uma:1,dois:2,duas:2,tres:3,'três':3,cinco:5,dez:10,quinze:15,vinte:20,trinta:30,sessenta:60,noventa:90,quarenta:40};
function extrairPrazo(texto){
  const t=(texto||'').toLowerCase().replace(/\s+/g,' ');
  let m=t.match(/prazo (?:comum |legal |sucessivo )?de (\d{1,3}|[a-zêç]+)\s*(?:\([^)]*\))?\s*dias/); if(!m) m=t.match(/(?:no|em) (?:o )?prazo de (\d{1,3}|[a-zêç]+)/); if(!m) m=t.match(/(\d{1,3})\s*\([a-zêç ]+\)\s*dias/);
  if(!m) return null; const v=/^\d+$/.test(m[1])?+m[1]:NUM_EXT[m[1]]; return v&&v<=120?v:null;
}
const digNum = v => (v||'').split('|')[0].replace(/\D/g,'');
const procPorNumero = num => { const d=(num||'').replace(/\D/g,''); return d ? (S.processos.find(p=>digNum(p.numero)===d) || S.processos.find(p=>(p.numeros_vinculados||[]).some(v=>digNum(v)===d))) : null; };
const isoBr = iso => iso ? iso.split('-').reverse().join('/') : '';
async function criarEventoPub(pub){
  const p=byId(S.processos,pub.processo_id), cli=p?nomeCliPuro(p.cliente_id):'';
  const ini=(pub.tipo_documento||pub.tipo_comunicacao||'Intimação');
  const titulo = 'PRAZO · '+(cli||pub.numero||'')+' · '+ini;
  const {fim, evento} = prazoPub(pub);
  const desc = `Cliente: ${cli||'processo não cadastrado'}\nProcesso: ${pub.numero||''} (${pub.tribunal||''} · ${pub.orgao||''})\nDisponibilizado no DJEN em ${isoBr(pub.data_disp)}. Prazo de ${pub.prazo_dias} ${rotContagem(pub)}${pub.prazo_corridos&&pub.prazo_urgente?' (réu preso/urgente: corre no recesso)':''}, vencendo em ${isoBr(fim)}.\nEvento lançado 1 dia útil antes do vencimento.`;
  const row={tipo:'prazo',titulo:titulo.slice(0,200),data:evento,descricao:desc,processo_id:pub.processo_id||null,cliente_id:p?.cliente_id||null};
  if(pub.evento_id && byId(S.eventos,pub.evento_id)){ await q(sb.from('eventos').update(row).eq('id',pub.evento_id)); Object.assign(byId(S.eventos,pub.evento_id),row); return {id:pub.evento_id, fim}; }
  const d=await q(sb.from('eventos').insert(row).select()); S.eventos.push(d[0]); return {id:d[0].id, fim};
}
window.buscarPublicacoes = async (silencioso=false, per=null) => {
  if(!pode('agenda','editar')) return;
  const ult = lerPref('djen_ultima_busca');
  // período escolhido na tela; sem ele, continua de onde parou
  const ini = per?.de || (ult ? addDias(ult,-2) : addDias(hoje(),-10)), fim = per?.ate || hoje();
  const esc = per?.escopo || null; // busca manual: só a aba aberta (minha / outro / cliente)
  let novos=0, erros=[];
  for(const o of fontesDjen().filter(o=>!esc || (esc==='minha'&&o.meu) || (esc==='outro'&&!o.meu))){
    let pagina=1, total=Infinity;
    while((pagina-1)*100 < total && pagina<=10){
      let j; try{ const r=await fetch(`${DJEN_API}?${o.f}&dataDisponibilizacaoInicio=${ini}&dataDisponibilizacaoFim=${fim}&pagina=${pagina}&itensPorPagina=100`); j=await r.json(); if(!r.ok) throw new Error('DJEN '+r.status); }catch(e){ erros.push(o.rot+': '+e.message); break; }
      total=j.count||0; const itens=j.items||[];
      for(const it of itens){
        if(S.publicacoes.some(x=>x.djen_id===it.id)) continue;
        const proc=procPorNumero(it.numeroprocessocommascara||it.numero_processo);
        const sig = !!proc?.segredo || /segredo de justi[çc]a|sigilos/i.test(it.texto||'');
        const pz = sig ? null : extrairPrazo(it.texto);
        const pub={djen_id:it.id, data_disp:it.data_disponibilizacao, tribunal:it.siglaTribunal, orgao:it.nomeOrgao, tipo_comunicacao:it.tipoComunicacao, tipo_documento:it.tipoDocumento, classe:it.nomeClasse,
          numero:it.numeroprocessocommascara||it.numero_processo, processo_id:proc?.id||null, texto:it.texto, link:it.link, destinatarios:it.destinatarios||null, oab:o.rot,
          prazo_dias: pz, prazo_presumido: !pz, status:'nova'};
        // o prazo só vai para a agenda quando a publicação for tratada
        pub.prazo_corridos = ehCriminal([proc?.acao,proc?.vara,it.nomeClasse,it.nomeOrgao].join(' '));
        pub.data_fim = pz ? prazoPub(pub).fim : null;
        if(!o.meu) pub.origem='outro';
        const {data,error}=await sb.from('publicacoes').insert(pub).select();
        if(error){ if(!/duplicate/i.test(error.message)) erros.push(error.message); continue; }
        S.publicacoes.unshift(data[0]); novos++;
      }
      if(!itens.length) break; pagina++;
    }
  }
  // clientes monitorados: busca pelo nome da parte, sem lançar prazo
  const normN=t=>(t||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
  const monit = esc && esc!=='cliente' ? [] : S.processos.filter(p=>p.monitorar_djen && digNum(p.numero).length===20).map(p=>({id:p.cliente_id, nome:nomeCliPuro(p.cliente_id), f:'numeroProcesso='+digNum(p.numero), rot:'processo '+p.numero, proc:p}))
    .concat(S.clientes.filter(x=>x.monitorar_djen).map(c=>({id:c.id, nome:c.nome, f:'nomeParte='+encodeURIComponent(c.nome), rot:'cliente: '+c.nome, proc:null})));
  for(const c of monit){
    let pagina=1, total=Infinity;
    while((pagina-1)*100 < total && pagina<=5){
      let j; try{ const r=await fetch(`${DJEN_API}?${c.f}&dataDisponibilizacaoInicio=${ini}&dataDisponibilizacaoFim=${fim}&pagina=${pagina}&itensPorPagina=100`); j=await r.json(); if(!r.ok) throw new Error('DJEN '+r.status); }catch(e){ erros.push(c.rot+': '+e.message); break; }
      total=j.count||0; const itens=j.items||[];
      for(const it of itens){
        if(S.publicacoes.some(x=>x.djen_id===it.id)) continue;
        const proc=c.proc||procPorNumero(it.numeroprocessocommascara||it.numero_processo);
        const dest=!!c.nome && (it.destinatarios||[]).some(d=>normN(d.nome)===normN(c.nome));
        const pub={djen_id:it.id, data_disp:it.data_disponibilizacao, tribunal:it.siglaTribunal, orgao:it.nomeOrgao, tipo_comunicacao:it.tipoComunicacao, tipo_documento:it.tipoDocumento, classe:it.nomeClasse,
          numero:it.numeroprocessocommascara||it.numero_processo, processo_id:proc?.id||null, texto:it.texto, link:it.link, destinatarios:it.destinatarios||null, oab:c.rot,
          prazo_dias:null, prazo_presumido:false, status:'nova', origem:'cliente', cliente_monitorado_id:c.id||null, sem_advogado: dest && !(it.destinatarioadvogados||[]).length};
        const {data,error}=await sb.from('publicacoes').insert(pub).select();
        if(error){ if(!/duplicate/i.test(error.message)) erros.push(error.message); continue; }
        S.publicacoes.unshift(data[0]); novos++;
      }
      if(!itens.length) break; pagina++;
    }
  }
  if(!per) await salvarPref('djen_ultima_busca', fim);
  if(erros.length) toast('Publicações: '+erros[0]);
  else if(novos || !silencioso) toast(novos ? `${novos} publicação(ões) nova(s). O prazo vai para a agenda quando você tratar cada uma.` : 'Nenhuma publicação nova.');
  if(novos || !silencioso) render();
  return novos;
};
VIEWS.p_publicacoes = () => {
  const b=PUBF.busca.toLowerCase(), h=hoje(), d=x=>x.data_disp||'', f=x=>x.data_fim||'', cliDe=x=>byId(S.processos,x.processo_id)?.cliente_id||'';
  const orig=x=>x.origem||'minha'; PUBF.origem=PUBF.origem||'minha';
  let P=S.publicacoes.filter(x=>orig(x)===PUBF.origem); if(PUBF.status) P=P.filter(x=>x.status===PUBF.status);
  if(PUBF.origem==='cliente' && PUBF.alerta) P=P.filter(x=>x.sem_advogado || /edital/i.test((x.tipo_comunicacao||'')+' '+(x.tipo_documento||'')));
  if(b) P=P.filter(x=>buscaOk((x.numero||'')+' '+(x.texto||'')+' '+(x.orgao||'')+' '+nomeCli(cliDe(x)),b));
  // data de disponibilização
  if(PUBF.per==='hoje') P=P.filter(x=>d(x)===h);
  else if(PUBF.per==='ontem') P=P.filter(x=>d(x)===addDias(h,-1));
  else if(PUBF.per==='semana') P=P.filter(x=>d(x)>=inicioSemana(h) && d(x)<=h);
  else if(PUBF.per==='mes') P=P.filter(x=>d(x).slice(0,7)===h.slice(0,7));
  else if(PUBF.per==='periodo'){ if(PUBF.de) P=P.filter(x=>d(x)>=PUBF.de); if(PUBF.ate) P=P.filter(x=>d(x)<=PUBF.ate); }
  // vencimento do prazo
  if(PUBF.venc==='atras') P=P.filter(x=>f(x) && f(x)<h);
  else if(PUBF.venc==='hoje') P=P.filter(x=>f(x)===h);
  else if(PUBF.venc==='7') P=P.filter(x=>f(x)>=h && f(x)<=addDias(h,7));
  else if(PUBF.venc==='15') P=P.filter(x=>f(x)>=h && f(x)<=addDias(h,15));
  else if(PUBF.venc==='periodo'){ if(PUBF.vde) P=P.filter(x=>f(x)>=PUBF.vde); if(PUBF.vate) P=P.filter(x=>f(x) && f(x)<=PUBF.vate); }
  if(PUBF.tribunal) P=P.filter(x=>x.tribunal===PUBF.tribunal);
  if(PUBF.tipo) P=P.filter(x=>(x.tipo_documento||x.tipo_comunicacao||'')===PUBF.tipo);
  if(PUBF.orgao) P=P.filter(x=>x.orgao===PUBF.orgao);
  if(PUBF.cli) P=P.filter(x=>cliDe(x)===PUBF.cli);
  if(PUBF.vinc==='com') P=P.filter(x=>x.processo_id); else if(PUBF.vinc==='sem') P=P.filter(x=>!x.processo_id);
  if(PUBF.agenda){ const ev=x=>byId(S.eventos,x.evento_id); P=P.filter(x=> PUBF.agenda==='sem' ? !ev(x) : PUBF.agenda==='aberto' ? ev(x)&&!ev(x).concluido : ev(x)&&ev(x).concluido); }
  if(PUBF.pres) P=P.filter(x=>x.prazo_presumido);
  if(PUBF.ord==='prazo') P.sort((a,c)=>(f(a)||'9999').localeCompare(f(c)||'9999')); else if(PUBF.ord==='antigas') P.sort((a,c)=>d(a).localeCompare(d(c))); else P.sort((a,c)=>d(c).localeCompare(d(a)));
  const uniq=k=>[...new Set(S.publicacoes.map(k).filter(Boolean))].sort((a,c)=>a.localeCompare(c));
  const tribs=uniq(x=>x.tribunal), tipos=uniq(x=>x.tipo_documento||x.tipo_comunicacao), orgaos=uniq(x=>x.orgao);
  const clis=[...new Set(S.publicacoes.map(cliDe).filter(Boolean))].map(id=>[id,nomeCli(id)]).sort((a,c)=>a[1].localeCompare(c[1]));
  const n={nova:S.publicacoes.filter(x=>x.status==='nova'&&orig(x)===PUBF.origem).length, minha:S.publicacoes.filter(x=>x.status==='nova'&&orig(x)==='minha').length, cliente:S.publicacoes.filter(x=>x.status==='nova'&&orig(x)==='cliente').length, outro:S.publicacoes.filter(x=>x.status==='nova'&&orig(x)==='outro').length};
  const ativos=['busca','tribunal','per','venc','vinc','pres','cli','tipo','orgao','agenda'].filter(k=>PUBF[k]).length + (PUBF.ord!=='disp'?1:0);
  const sel=(k,opts,ph,w)=>`<select onchange="PUBF.${k}=this.value;VIEWS.p_publicacoes()" ${w?`style="max-width:${w}px"`:''}><option value="">${ph}</option>${opts.map(o=>{ const [v,t]=Array.isArray(o)?o:[o,o]; return `<option value="${esc(v)}" ${PUBF[k]===v?'selected':''}>${esc(t)}</option>`; }).join('')}</select>`;
  const lab=t=>`<span class="muted" style="font-size:12.5px;min-width:110px">${t}</span>`;
  const avancados = `<div class="card no-print" style="margin-bottom:14px;display:grid;gap:10px">
    <div class="filters" style="margin:0">${lab('Disponibilização')}${sel('per',[['hoje','Hoje'],['ontem','Ontem'],['semana','Nesta semana'],['mes','Neste mês'],['periodo','Período / dia...']],'Qualquer data')}
      ${PUBF.per==='periodo'?`<input type="date" value="${PUBF.de}" title="De" onchange="PUBF.de=this.value;VIEWS.p_publicacoes()"><span class="muted">até</span><input type="date" value="${PUBF.ate}" title="Até (para um dia só, repita a data)" onchange="PUBF.ate=this.value;VIEWS.p_publicacoes()">`:''}</div>
    <div class="filters" style="margin:0">${lab('Vencimento do prazo')}${sel('venc',[['atras','Prazo vencido'],['hoje','Vence hoje'],['7','Vence em 7 dias'],['15','Vence em 15 dias'],['periodo','Período...']],'Qualquer vencimento')}
      ${PUBF.venc==='periodo'?`<input type="date" value="${PUBF.vde}" onchange="PUBF.vde=this.value;VIEWS.p_publicacoes()"><span class="muted">até</span><input type="date" value="${PUBF.vate}" onchange="PUBF.vate=this.value;VIEWS.p_publicacoes()">`:''}</div>
    <div class="filters" style="margin:0">${lab('Origem')}${sel('tribunal',tribs,'Todos os tribunais')}${sel('orgao',orgaos,'Todos os órgãos / varas',280)}${sel('tipo',tipos,'Todos os tipos de documento',240)}</div>
    <div class="filters" style="margin:0">${lab('Cliente e processo')}${sel('cli',clis,'Todos os clientes',260)}${sel('vinc',[['com','Vinculadas a processo'],['sem','Sem processo cadastrado']],'Com e sem processo')}${sel('agenda',[['aberto','Prazo em aberto na agenda'],['concluido','Prazo concluído'],['sem','Sem evento na agenda']],'Qualquer situação na agenda')}</div>
    <div class="filters" style="margin:0">${lab('Outros')}<label class="chk" style="margin:0"><input type="checkbox" ${PUBF.pres?'checked':''} onchange="PUBF.pres=this.checked;VIEWS.p_publicacoes()"> Só prazo não identificado</label>
      <span class="muted" style="font-size:12.5px;margin-left:12px">Ordenar</span><select onchange="PUBF.ord=this.value;VIEWS.p_publicacoes()">${[['disp','Mais recentes primeiro'],['antigas','Mais antigas primeiro'],['prazo','Prazo mais próximo']].map(([v,t])=>`<option value="${v}" ${PUBF.ord===v?'selected':''}>${t}</option>`).join('')}</select>
      <span class="grow"></span>${ativos?`<button class="btn sm" onclick="Object.assign(PUBF,PUBF0());VIEWS.p_publicacoes()">Limpar filtros</button>`:''}</div>
  </div>`;
  $('#view').innerHTML = `<div class="seg" style="margin-bottom:12px">${[['minha','Minhas publicações',n.minha],['cliente','Clientes e processos monitorados',n.cliente],['outro','Outros advogados',n.outro]].map(([k,t,c])=>`<button class="${PUBF.origem===k?'on':''}" onclick="PUBF.origem='${k}';VIEWS.p_publicacoes()">${t}${c?` <span class="pill ${k==='cliente'?'neg':'neu'}" style="font-size:11px;padding:0 6px">${c}</span>`:''}</button>`).join('')}</div>
  ${PUBF.origem==='cliente'?`<div class="card" style="margin-bottom:12px;font-size:13px;background:#f4f7fc">Publicações dos clientes (${S.clientes.filter(c=>c.monitorar_djen).length}) e processos (${S.processos.filter(c=>c.monitorar_djen).length}) marcados com <b>Monitorar publicações</b> no cadastro. Não lançam prazo na agenda. <b>⚠ Sem advogado</b>: a comunicação foi dirigida ao cliente sem advogado vinculado. <label class="chk" style="display:inline-flex;margin:0 0 0 10px"><input type="checkbox" ${PUBF.alerta?'checked':''} onchange="PUBF.alerta=this.checked;VIEWS.p_publicacoes()"> Só editais e sem advogado</label></div>`:''}
  ${PUBF.origem==='outro'?`<div class="card" style="margin-bottom:12px;font-size:13px;background:#f4f7fc">Publicações das OABs e nomes de <b>outros advogados</b> cadastrados em Monitoramento. O prazo é calculado, mas <b>não</b> é lançado na agenda.</div>`:''}
  <div class="filters">
    <div class="seg">${[['nova','Novas ('+n.nova+')'],['tratada','Tratadas'],['ignorada','Ignoradas'],['','Todas']].map(([k,v])=>`<button class="${PUBF.status===k?'on':''}" onclick="PUBF.status='${k}';VIEWS.p_publicacoes()">${v}</button>`).join('')}</div>
    <input id="pbB" placeholder="Buscar nº, cliente, texto..." value="${esc(PUBF.busca)}" style="min-width:220px">
    <span class="muted" style="font-size:12.5px">${P.length} publicação(ões)</span>${ativos||PUBF.alerta?`<button class="btn sm" onclick="Object.assign(PUBF,PUBF0(),{alerta:false});VIEWS.p_publicacoes()" title="Limpa busca e filtros (mantém a aba e a situação)">✕ Limpar filtros</button>`:''}
    <span class="grow"></span><span class="muted" style="font-size:12.5px">Última busca: ${isoBr(lerPref('djen_ultima_busca'))||'nunca'} · OAB ${oabsMonitoradas().map(o=>o.num+'/'+o.uf).join(', ')} e nome ${nomesMonitorados().join(', ')}</span>
    ${ehDono()?`<button class="btn" onclick="formOabs()">Monitoramento</button>`:''}<span class="muted" style="font-size:12.5px" title="Opcional. Sem datas, busca desde a última busca até hoje. A busca vale só para a aba aberta.">Período</span><input type="date" id="pbDe" value="${PUBF.bDe||''}" title="De (opcional)" style="max-width:140px"><span class="muted">a</span><input type="date" id="pbAte" value="${PUBF.bAte||''}" title="Até (opcional)" style="max-width:140px"><button class="btn pri" id="pbBuscar" title="Busca só na aba aberta">Buscar agora${PUBF.origem==='cliente'?' (monitorados)':PUBF.origem==='outro'?' (outros advogados)':' (minhas)'}</button></div>
  ${caixaFiltros('pub', avancados, ativos)}
  ${P.length&&pode('agenda','editar')?`<div class="row" style="gap:8px;margin:0 0 10px;flex-wrap:wrap;align-items:center"><label class="chk" style="margin:0"><input type="checkbox" id="pubTodas" onchange="selPubTodas(this.checked)"> Selecionar todas (${P.length})</label>
    <span id="pubLote" class="hidden" style="display:inline-flex;gap:6px;align-items:center;flex-wrap:wrap"><b id="pubLoteN" style="font-size:13px"></b><button class="btn sm pri" onclick="statusPubLote('tratada')">Marcar tratadas</button><button class="btn sm" onclick="statusPubLote('ignorada')">Ignorar</button><button class="btn sm" onclick="statusPubLote('nova')">Voltar para novas</button><button class="btn sm" onclick="selPubTodas(false)">Limpar seleção</button></span></div>`:''}
  ${P.map(cardPub).join('') || `<div class="card empty">${PUBF.status==='nova'&&!ativos?'Nenhuma publicação nova. Clique em "Buscar agora".':'Nenhuma publicação com esses filtros.'}</div>`}`;
  [...PUBSEL].forEach(id=>{ if(!P.some(x=>x.id===id)) PUBSEL.delete(id); }); pintaSelPub();
  $('#pbDe').onchange=()=>PUBF.bDe=$('#pbDe').value; $('#pbAte').onchange=()=>PUBF.bAte=$('#pbAte').value;
  $('#pbBuscar').onclick=async()=>{ const de=$('#pbDe').value, ate=$('#pbAte').value;
    if((de&&!ate)||(!de&&ate)){ toast('Preencha as duas datas do período, ou deixe as duas em branco.'); return; }
    if(de&&ate&&de>ate){ toast('A data inicial é depois da final.'); return; }
    if(de&&ate&&(new Date(ate)-new Date(de))/86400000>92){ toast('Período máximo de 3 meses por busca.'); return; }
    $('#pbBuscar').disabled=true; $('#pbBuscar').textContent='Buscando...'; try{ await buscarPublicacoes(false, {de:de||null, ate:ate||null, escopo:PUBF.origem||'minha'}); }finally{ VIEWS.p_publicacoes(); } };
  let t; $('#pbB').oninput=()=>{ clearTimeout(t); t=setTimeout(()=>{ PUBF.busca=$('#pbB').value; VIEWS.p_publicacoes(); const x=$('#pbB'); x.focus(); x.setSelectionRange(x.value.length,x.value.length); },300); };
};
function cardPub(x){
  if((x.origem||'minha')==='cliente') return cardPubCli(x);
  const p=byId(S.processos,x.processo_id), ev=byId(S.eventos,x.evento_id), ed=pode('agenda','editar');
  const pols=(x.destinatarios||[]).map(d=>d.nome).filter(Boolean).slice(0,4).join(', ');
  return `<div class="card" style="margin-bottom:12px;${x.status==='nova'?'border-left:4px solid #d4a017':''}">
  <div class="row" style="align-items:flex-start;gap:12px">${selPubBox(x)}
    <div class="grow"><div><b>${isoBr(x.data_disp)}</b> · ${esc(x.tribunal||'')} · ${esc(x.tipo_documento||x.tipo_comunicacao||'')} ${x.status!=='nova'?`<span class="pill neu">${x.status==='tratada'?'tratada':'ignorada'}</span>`:''}</div>
      <div style="margin-top:3px"><b class="num-copiar" onclick="copiar('${esc(x.numero||'')}')" title="Copiar">${esc(x.numero||'')} <span class="muted" style="font-size:11px">⧉</span></b> ${p?`· <a style="cursor:pointer;text-decoration:underline" onclick="abrirProcesso('${p.id}')">${esc(nomeCli(p.cliente_id))}</a>`:`<span class="pill late">processo não cadastrado</span>`}</div>
      <div class="muted" style="font-size:12.5px">${esc(x.classe||'')} · ${esc(x.orgao||'')}${pols?' · '+esc(pols):''}</div></div>
    <div style="text-align:right;min-width:190px">${x.prazo_dias?`<div style="font-weight:600">${x.prazo_dias} ${rotContagem(x)}${ev?'':' <span class="muted" style="font-weight:400">(a confirmar)</span>'}</div>
      <div class="muted" style="font-size:12.5px">vence ${isoBr(prazoPub(x).fim)}${ev?` · agenda ${isoBr(ev.data)}`:' · fora da agenda'}</div>`:`<div class="neg" style="font-weight:600">Prazo não identificado</div><div class="muted" style="font-size:12.5px">${ev?'agenda '+isoBr(ev.data):'informe ao tratar'}</div>`}</div></div>
  <details style="margin-top:8px"><summary style="cursor:pointer;color:var(--accent)">Ver texto da publicação</summary><div style="white-space:pre-wrap;font-size:13px;margin-top:6px;max-height:340px;overflow:auto;background:#fafbfc;padding:10px;border-radius:8px">${esc(x.texto||'')}</div></details>
  <div class="row" style="margin-top:8px;gap:6px;flex-wrap:wrap">
    ${x.link?`<a class="btn sm" target="_blank" rel="noopener" href="${esc(x.link)}">Abrir documento</a>`:''}
    ${!p&&pode('processos','editar')?`<button class="btn sm pri" onclick="vincularPub('${x.id}')">Vincular a processo existente</button><button class="btn sm" onclick="cadastrarDaPub('${x.id}')">Cadastrar como processo novo</button>`:''}
    ${p&&pode('processos','editar')?`<button class="btn sm" onclick="andamentoDaPub('${x.id}')">Registrar como andamento</button>`:''}
    <span class="grow"></span>
    ${ed&&(x.origem||'minha')==='minha'?`<button class="btn sm ${x.status==='tratada'?'':'pri'}" onclick="tratarPub('${x.id}')">${x.status==='tratada'?'Alterar prazo':'Tratar'}</button>`:''}
    ${ed&&(x.origem||'minha')!=='minha'&&x.status!=='tratada'?`<button class="btn sm pri" onclick="statusPub('${x.id}','tratada')">Marcar tratada</button>`:''}
    ${ed&&x.status==='nova'?`<button class="btn sm" onclick="statusPub('${x.id}','ignorada')">Ignorar</button>`:''}
    ${ed&&x.status!=='nova'?`<button class="btn sm" onclick="statusPub('${x.id}','nova')">Voltar para novas</button>`:''}</div></div>`;
}
function cardPubCli(x){
  const p=byId(S.processos,x.processo_id), c=byId(S.clientes,x.cliente_monitorado_id), ed=pode('agenda','editar');
  const edital=/edital/i.test((x.tipo_comunicacao||'')+' '+(x.tipo_documento||'')), pols=(x.destinatarios||[]).map(d=>d.nome).filter(Boolean).slice(0,5).join(', ');
  return `<div class="card" style="margin-bottom:12px;${x.status==='nova'?`border-left:4px solid ${x.sem_advogado||edital?'#c0392b':'#d4a017'}`:''}">
  <div class="row" style="align-items:flex-start;gap:12px">${selPubBox(x)}<div class="grow">
    <div><b>${isoBr(x.data_disp)}</b> · ${esc(x.tribunal||'')} · ${esc(x.tipo_documento||x.tipo_comunicacao||'')} ${edital?'<span class="pill neg">EDITAL</span>':''} ${x.sem_advogado?'<span class="pill neg">⚠ sem advogado</span>':''} ${x.status!=='nova'?`<span class="pill neu">${x.status==='tratada'?'tratada':'ignorada'}</span>`:''}</div>
    <div style="margin-top:3px"><b class="num-copiar" onclick="copiar('${esc(x.numero||'')}')" title="Copiar">${esc(x.numero||'')} <span class="muted" style="font-size:11px">⧉</span></b> · ${/^processo /.test(x.oab||'')?'processo monitorado · cliente':'cliente monitorado'}: ${c?`<a style="cursor:pointer;text-decoration:underline" onclick="formCliente('${c.id}')">${esc(c.nome)}</a>`:'—'} ${p?`· <a style="cursor:pointer;text-decoration:underline" onclick="abrirProcesso('${p.id}')">processo cadastrado</a>`:'<span class="muted">· processo não cadastrado</span>'}</div>
    <div class="muted" style="font-size:12.5px">${esc(x.classe||'')} · ${esc(x.orgao||'')}${pols?' · partes: '+esc(pols):''}</div></div></div>
  <details style="margin-top:8px"><summary style="cursor:pointer;color:var(--accent)">Ver texto da publicação</summary><div style="white-space:pre-wrap;font-size:13px;margin-top:6px;max-height:340px;overflow:auto;background:#fafbfc;padding:10px;border-radius:8px">${esc(x.texto||'')}</div></details>
  <div class="row" style="margin-top:8px;gap:6px;flex-wrap:wrap">
    ${x.link?`<a class="btn sm" target="_blank" rel="noopener" href="${esc(x.link)}">Abrir documento</a>`:''}
    ${!p&&pode('processos','editar')?`<button class="btn sm pri" onclick="cadastrarDaPub('${x.id}')">Cadastrar como processo</button><button class="btn sm" onclick="vincularPub('${x.id}')">Vincular a processo existente</button>`:''}
    <span class="grow"></span>
    ${ed&&x.status!=='tratada'?`<button class="btn sm pri" onclick="statusPub('${x.id}','tratada')">Marcar tratada</button>`:''}
    ${ed&&x.status==='nova'?`<button class="btn sm" onclick="statusPub('${x.id}','ignorada')">Ignorar (não é do cliente)</button>`:''}
    ${ed&&x.status!=='nova'?`<button class="btn sm" onclick="statusPub('${x.id}','nova')">Voltar para novas</button>`:''}</div></div>`;
}
const PUBSEL = new Set();
const selPubBox = x => pode('agenda','editar') ? `<input type="checkbox" class="pubSel" data-id="${x.id}" ${PUBSEL.has(x.id)?'checked':''} onchange="selPub('${x.id}',this.checked)" title="Selecionar" style="width:18px;height:18px;margin-top:2px;cursor:pointer;flex:none">` : '';
window.selPub = (id, on) => { on ? PUBSEL.add(id) : PUBSEL.delete(id); pintaSelPub(); };
window.selPubTodas = on => { document.querySelectorAll('.pubSel').forEach(c=>{ c.checked=on; on ? PUBSEL.add(c.dataset.id) : PUBSEL.delete(c.dataset.id); }); pintaSelPub(); };
function pintaSelPub(){ const b=$('#pubLote'); if(!b) return; const vis=[...document.querySelectorAll('.pubSel')], n=vis.filter(c=>c.checked).length;
  b.classList.toggle('hidden', !n); $('#pubLoteN').textContent=n+' selecionada(s)'; const t=$('#pubTodas'); if(t){ t.checked=!!vis.length && n===vis.length; t.indeterminate=n>0 && n<vis.length; } }
window.statusPubLote = async st => {
  const ids=[...document.querySelectorAll('.pubSel:checked')].map(c=>c.dataset.id); if(!ids.length) return;
  const L=ids.map(id=>byId(S.publicacoes,id)).filter(Boolean);
  const evs = st==='ignorada' ? L.filter(x=>x.evento_id && byId(S.eventos,x.evento_id) && !byId(S.eventos,x.evento_id).concluido).map(x=>x.evento_id) : [];
  const exec = async () => {
    if(evs.length){ await q(sb.from('eventos').delete().in('id',evs)); S.eventos=S.eventos.filter(e=>!evs.includes(e.id)); }
    for(let i=0;i<ids.length;i+=100){ const parte=ids.slice(i,i+100), upd=evs.length?{status:st,evento_id:null}:{status:st};
      if(evs.length){ const a=parte.filter(id=>evs.includes(byId(S.publicacoes,id)?.evento_id)), o=parte.filter(id=>!a.includes(id)); if(a.length) await q(sb.from('publicacoes').update({status:st,evento_id:null}).in('id',a)); if(o.length) await q(sb.from('publicacoes').update({status:st}).in('id',o)); }
      else await q(sb.from('publicacoes').update(upd).in('id',parte)); }
    L.forEach(x=>{ if(evs.includes(x.evento_id)) x.evento_id=null; x.status=st; });
    ids.forEach(id=>PUBSEL.delete(id)); toast(`${ids.length} publicação(ões) ${st==='tratada'?'marcada(s) como tratada(s)':st==='ignorada'?'ignorada(s)':'de volta para novas'}.`); render();
  };
  if(evs.length) return confirmar(`Ignorar ${ids.length} publicação(ões)? ${evs.length} prazo(s) lançado(s) na agenda também será(ão) apagado(s).`, exec);
  await exec();
};
window.statusPub = async (id, st) => {
  const x=byId(S.publicacoes,id);
  if(st==='ignorada' && x.evento_id && byId(S.eventos,x.evento_id) && !byId(S.eventos,x.evento_id).concluido){
    return confirmar('Ignorar esta publicação? O prazo lançado na agenda também será apagado.', async()=>{ await q(sb.from('eventos').delete().eq('id',x.evento_id)); S.eventos=S.eventos.filter(e=>e.id!==x.evento_id); await q(sb.from('publicacoes').update({status:st,evento_id:null}).eq('id',id)); Object.assign(x,{status:st,evento_id:null}); render(); }); }
  await q(sb.from('publicacoes').update({status:st}).eq('id',id)); x.status=st; render();
};
// Tratar publicação: confirma o prazo, escolhe úteis/corridos e lança o evento na agenda
window.tratarPub = id => {
  const x=byId(S.publicacoes,id), p=byId(S.processos,x.processo_id), ev=byId(S.eventos,x.evento_id);
  const corr = x.evento_id||x.status==='tratada' ? !!x.prazo_corridos : (x.prazo_corridos || criminalPub(x));
  abrirModal(`<h3>Tratar publicação</h3>
  <p class="muted" style="margin-top:-6px;font-size:13px">${esc(x.numero||'')}${p?' · '+esc(nomeCli(p.cliente_id)):''} · ${esc(x.tipo_documento||x.tipo_comunicacao||'')} · disponibilizada em ${isoBr(x.data_disp)}</p>
  <div class="fgrid"><label class="f"><span>Prazo (dias)</span><input type="number" id="tpDias" min="1" max="365" value="${x.prazo_dias||''}" placeholder="${x.prazo_dias?'':'não identificado no texto'}"></label>
  <label class="f"><span>Contagem</span><select id="tpModo"><option value="uteis" ${corr?'':'selected'}>Dias úteis (cível, CPC)</option><option value="corridos" ${corr?'selected':''}>Dias corridos (criminal, CPP)</option></select></label></div>
  <label class="chk" id="tpUrgW"><input type="checkbox" id="tpUrg" ${x.prazo_urgente?'checked':''}> Réu preso / urgente (corre também no recesso de 20/12 a 20/01)</label>
  <label class="chk"><input type="checkbox" id="tpSem"> Sem prazo (só ciência): trata sem lançar na agenda${ev?' e apaga o evento já lançado':''}</label>
  ${p&&pode('processos','editar')?`<label class="chk"><input type="checkbox" id="tpAnd" ${x.status==='tratada'?'':'checked'}> Registrar também como andamento do processo</label>`:''}
  <div class="card" id="tpPrev" style="margin:10px 0;font-size:13.5px;background:#f4f7fc"></div>
  <div class="err" id="tpErr"></div>
  <div class="modal-actions"><button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" id="tpOk">Salvar e marcar tratada</button></div>`,{medio:true});
  const prev = () => {
    const sem=$('#tpSem').checked, n=Number($('#tpDias').value), cr=$('#tpModo').value==='corridos';
    $('#tpUrgW').style.display = cr ? '' : 'none'; ['#tpDias','#tpModo','#tpUrg'].forEach(s=>$(s).disabled=sem);
    if(sem){ $('#tpPrev').innerHTML='Nenhum evento será lançado na agenda.'; return; }
    if(!(n>0)){ $('#tpPrev').innerHTML='<span class="neg">Informe o prazo em dias.</span>'; return; }
    const c=calcPrazo(x.data_disp, n, cr, cr&&$('#tpUrg').checked);
    $('#tpPrev').innerHTML=`Publicação: <b>${isoBr(c.publicacao)}</b> · início da contagem: <b>${isoBr(c.inicio)}</b><br>Vencimento: <b>${isoBr(c.fim)}</b> · evento na agenda: <b>${isoBr(c.evento)}</b> (1 dia útil antes)`;
  };
  ['#tpDias','#tpModo','#tpUrg','#tpSem'].forEach(s=>{ $(s).oninput=prev; $(s).onchange=prev; }); prev();
  $('#tpOk').onclick = async () => {
    const sem=$('#tpSem').checked, n=Number($('#tpDias').value), cr=$('#tpModo').value==='corridos', urg=cr&&$('#tpUrg').checked;
    if(!sem && !(n>0)){ $('#tpErr').textContent='Informe o prazo em dias ou marque "Sem prazo".'; return; }
    $('#tpOk').disabled=true;
    try{
      if(sem){
        if(x.evento_id && byId(S.eventos,x.evento_id)){ await q(sb.from('eventos').delete().eq('id',x.evento_id)); S.eventos=S.eventos.filter(e=>e.id!==x.evento_id); }
        await q(sb.from('publicacoes').update({status:'tratada',evento_id:null}).eq('id',id)); Object.assign(x,{status:'tratada',evento_id:null});
        toast('Publicação tratada, sem prazo na agenda.');
      } else {
        Object.assign(x,{prazo_dias:n, prazo_presumido:false, prazo_corridos:cr, prazo_urgente:urg});
        const e=await criarEventoPub(x);
        await q(sb.from('publicacoes').update({prazo_dias:n,prazo_presumido:false,prazo_corridos:cr,prazo_urgente:urg,evento_id:e.id,data_fim:e.fim,status:'tratada'}).eq('id',id));
        Object.assign(x,{evento_id:e.id,data_fim:e.fim,status:'tratada'});
        toast(`Prazo de ${n} ${cr?'dias corridos':'dias úteis'}: vence ${isoBr(e.fim)}. Evento lançado em ${isoBr(byId(S.eventos,e.id)?.data)}.`);
      }
      if($('#tpAnd')?.checked) await andamentoDaPub(id);
      modalSujo=false; fecharModal(); render();
    } finally { const b=$('#tpOk'); if(b) b.disabled=false; }
  };
};
window.ajustarPrazoPub = window.tratarPub;
window.cadastrarDaPub = id => { const x=byId(S.publicacoes,id);
  formProcesso(null,{numero:x.numero,tribunal:x.tribunal,vara:x.orgao,sistema:x.tribunal==='TJMG'?'eproc':'PJe'});
  const obs=setInterval(async()=>{ if(!$('#modal').classList.contains('hidden')) return; clearInterval(obs); const p=procPorNumero(x.numero); if(p){ x.processo_id=p.id; await q(sb.from('publicacoes').update({processo_id:p.id}).eq('id',id)); if(x.evento_id) await criarEventoPub(x); render(); } },800); };
window.andamentoDaPub = async id => { const x=byId(S.publicacoes,id);
  const row={processo_id:x.processo_id,data:x.data_disp,tipo:'intimacao',descricao:(x.tipo_documento||'Intimação')+' publicada no DJEN em '+isoBr(x.data_disp)+'. '+(x.texto||'').replace(/\s+/g,' ').slice(0,900)};
  const d=await q(sb.from('andamentos').insert(row).select()); S.andamentos.unshift(d[0]); toast('Andamento registrado no processo.'); };
window.formOabs = () => { const L=oabsMonitoradas(), N=nomesMonitorados(), LO=oabsOutros(), NO=nomesOutros(), M=S.clientes.filter(c=>c.monitorar_djen).sort((a,b)=>a.nome.localeCompare(b.nome)), MP=S.processos.filter(p=>p.monitorar_djen);
  abrirModal(`<h3>Monitoramento de publicações (DJEN)</h3>
  <p class="muted" style="margin-top:-6px;font-size:13px">A busca roda todo dia às 7h no servidor e também ao abrir o sistema. As publicações das <b>suas</b> OABs e nomes ficam em Minhas publicações: o prazo vai para a agenda quando você trata cada uma. Outros advogados, clientes e processos monitorados só geram alerta.</p>
  <h4 style="margin:6px 0">Minhas (prazo na agenda ao tratar)</h4>
  <div class="fgrid"><label class="f"><span>OABs (uma por linha, número/UF)</span><textarea id="oabT" rows="5" placeholder="161542/MG">${L.map(o=>o.num+'/'+o.uf).join('\n')}</textarea></label>
  <label class="f"><span>Nomes de advogados (um por linha)</span><textarea id="nomT" rows="5" placeholder="MARCOS VINICIUS BARBOSA LIMA">${N.join('\n')}</textarea></label></div>
  <h4 style="margin:6px 0">Outros advogados (só acompanhar, sem prazo na agenda)</h4>
  <div class="fgrid"><label class="f"><span>OABs (número/UF)</span><textarea id="oabO" rows="3">${LO.map(o=>o.num+'/'+o.uf).join('\n')}</textarea></label>
  <label class="f"><span>Nomes</span><textarea id="nomO" rows="3">${NO.join('\n')}</textarea></label></div>
  <div class="card" style="margin:4px 0 10px;font-size:13px"><b>Clientes monitorados (${M.length})</b><br>${M.length?M.map(c=>`<a style="cursor:pointer;text-decoration:underline" onclick="formCliente('${c.id}')">${esc(c.nome)}</a>`).join(' · '):'<span class="muted">Nenhum.</span>'}<div class="muted" style="margin-top:6px"><b style="display:block;margin-top:8px">Processos monitorados (${MP.length})</b>${MP.length?MP.map(p=>`<a style="cursor:pointer;text-decoration:underline" onclick="abrirProcesso('${p.id}')">${esc(p.numero||'sem número')}</a>`).join(' · '):'<span class="muted">Nenhum.</span>'}<div class="muted" style="margin-top:6px">Para incluir ou retirar, marque ou desmarque <b>Monitorar publicações</b> no cadastro do cliente ou do processo.</div></div></div>
  <div class="err" id="oabErr"></div>
  <div class="modal-actions"><button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" id="oabOk">Salvar</button></div>`,{medio:true});
  $('#oabOk').onclick=async()=>{ const linhas=$('#oabT').value.split(/\n+/).map(s=>s.trim()).filter(Boolean); const v=linhas.map(s=>s.toUpperCase().match(/^(\d{3,7})\s*\/\s*([A-Z]{2})$/)); const ruim=linhas.filter((_,i)=>!v[i]);
    const lo=$('#oabO').value.split(/\n+/).map(s=>s.trim()).filter(Boolean), vo=lo.map(s=>s.toUpperCase().match(/^(\d{3,7})\s*\/\s*([A-Z]{2})$/)); ruim.push(...lo.filter((_,i)=>!vo[i]));
    if(ruim.length){ $('#oabErr').textContent='OAB fora do formato número/UF: '+ruim.join(', '); return; }
    await salvarPref('oabs_djen_outros',vo.map(m=>({num:m[1],uf:m[2]}))); await salvarPref('nomes_djen_outros',[...new Set($('#nomO').value.split(/\n+/).map(s=>s.trim().toUpperCase()).filter(Boolean))]);
    const nomes=[...new Set($('#nomT').value.split(/\n+/).map(s=>s.trim().toUpperCase()).filter(Boolean))];
    if(!v.length && !nomes.length){ $('#oabErr').textContent='Informe pelo menos uma OAB ou um nome.'; return; }
    await salvarPref('oabs_djen',v.map(m=>({num:m[1],uf:m[2]}))); await salvarPref('nomes_djen',nomes); modalSujo=false; fecharModal(); toast('Monitoramento salvo.'); render(); };
};
WIDGETS.proc.pub_novas = {t:'Publicações novas', tam:'kpi', ok:()=>pode('agenda','ver'), f:()=>{ const n=S.publicacoes.filter(x=>x.status==='nova').length; return kpiHtml('Publicações novas', n, 'Última busca: '+(isoBr(lerPref('djen_ultima_busca'))||'nunca'), n?'neg':''); }, ir:()=>{ PUBF.status='nova'; S.view='p_publicacoes'; render(); }};
PAINEL_PADRAO.proc.splice(2,0,{id:'pub_novas'});

/* vincular nº de recurso/HC/incidente ao processo de origem */
window.vincularPub = id => {
  const x=byId(S.publicacoes,id); const txt=((x.texto||'')+' '+(x.destinatarios||[]).map(d=>d.nome).join(' ')).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  const sugest=S.processos.filter(p=>{ const n=nomeCli(p.cliente_id).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,''); return n && txt.includes(n); });
  const outros=S.processos.filter(p=>!sugest.includes(p)).sort((a,b)=>nomeCli(a.cliente_id).localeCompare(nomeCli(b.cliente_id)));
  const opt=p=>`<option value="${p.id}">${esc(nomeCli(p.cliente_id))} · ${esc(p.numero||'sem número')} · ${esc((p.acao||'').slice(0,40))}</option>`;
  const tipoSug = /habeas/i.test(x.classe||'')?'Habeas Corpus':/agravo/i.test(x.classe||'')?'Agravo de Instrumento':/apela/i.test(x.classe||'')?'Apelação':/embargos/i.test(x.classe||'')?'Embargos':/recurso/i.test(x.classe||'')?'Recurso':(x.classe||'');
  abrirModal(`<h3>Vincular ${esc(x.numero)}</h3>
  <p class="muted" style="margin-top:-6px">O número fica guardado no processo de origem. Daqui em diante, toda publicação com esse número cai direto nele.</p>
  <label class="f"><span>Processo de origem</span><select id="vpP"><option value="">Escolha...</option>${sugest.length?`<optgroup label="Sugeridos (cliente citado na publicação)">${sugest.map(opt).join('')}</optgroup>`:''}<optgroup label="Todos">${outros.map(opt).join('')}</optgroup></select></label>
  <label class="f"><span>O que é este número</span><input id="vpT" value="${esc(tipoSug)}" placeholder="Ex.: Habeas Corpus, Agravo de Instrumento, Apelação"></label>
  <div class="err" id="vpErr"></div>
  <div class="modal-actions"><button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" id="vpOk">Vincular</button></div>`);
  if(sugest.length===1) $('#vpP').value=sugest[0].id;
  $('#vpOk').onclick=async()=>{ const pid=$('#vpP').value; if(!pid){ $('#vpErr').textContent='Escolha o processo.'; return; }
    const p=byId(S.processos,pid), t=$('#vpT').value.trim(), v=mascaraCNJ(x.numero)+(t?' | '+t:'');
    const lista=(p.numeros_vinculados||[]).filter(n=>digNum(n)!==digNum(x.numero)).concat([v]);
    await q(sb.from('processos').update({numeros_vinculados:lista}).eq('id',pid)); p.numeros_vinculados=lista;
    for(const y of S.publicacoes.filter(y=>!y.processo_id && digNum(y.numero)===digNum(x.numero))){ y.processo_id=pid; await q(sb.from('publicacoes').update({processo_id:pid}).eq('id',y.id)); if(y.evento_id) await criarEventoPub(y); }
    fecharModal(); toast('Vinculado ao processo de '+nomeCli(p.cliente_id)+'.'); render(); };
};
