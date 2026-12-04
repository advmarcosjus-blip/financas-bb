/* =====================================================================
   IMPORTAR VALORES DE PARCELAS (PDF ou Excel do banco)
   Ex.: demonstrativo de evolução do financiamento: cada parcela em aberto do
   parcelamento recebe o valor da linha da planilha com o mesmo mês de vencimento.
   ===================================================================== */
const IMP_MESES = s => (s||'').slice(0,7); // 'AAAA-MM'
const impValor = v => { if(typeof v==='number') return Math.round(v*100)/100; const s=String(v??'').replace(/[R$\s]/g,''); if(!/^-?[\d.]*,\d{1,2}$|^-?\d+(\.\d{1,2})?$/.test(s)) return null; return Math.round(Number(s.includes(',')?s.replace(/\./g,'').replace(',','.'):s)*100)/100; };
const impData = v => { if(v instanceof Date && !isNaN(v)) return isoDe(new Date(v.getFullYear(),v.getMonth(),v.getDate(),12)); const m=String(v??'').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); if(m) return `${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`; const m2=String(v??'').trim().match(/^(\d{4})-(\d{2})-(\d{2})/); return m2?m2[0]:null; };
let pdfJsPronto = null;
function carregarPdfJs(){
  if(window.pdfjsLib) return Promise.resolve();
  return pdfJsPronto ||= new Promise((ok,erro)=>{ const s=document.createElement('script'); s.src='https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js';
    s.onload=()=>{ pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js'; ok(); }; s.onerror=()=>{ pdfJsPronto=null; erro(new Error('não foi possível carregar o leitor de PDF')); }; document.head.appendChild(s); });
}
// PDF com texto: remonta as linhas pela posição na página e pega as que começam por "nº  dd/mm/aaaa"
async function linhasPdf(buf){
  await carregarPdfJs();
  const pdf=await pdfjsLib.getDocument({data:buf}).promise, linhas=[];
  for(let i=1;i<=pdf.numPages;i++){
    const tc=await (await pdf.getPage(i)).getTextContent(), porY={};
    tc.items.forEach(it=>{ if(!it.str.trim()) return; const y=Math.round(it.transform[5]/2.5); (porY[y]=porY[y]||[]).push(it); });
    Object.keys(porY).sort((a,b)=>b-a).forEach(y=>linhas.push(porY[y].sort((a,b)=>a.transform[4]-b.transform[4]).map(it=>it.str.trim()).join(' ')));
  }
  return linhas;
}
// cada linha útil vira {n, venc, valores[]} (valores em dinheiro da esquerda para a direita, sem a data)
function linhasParaRegistros(linhas){
  const R=[];
  for(const t of linhas){
    const m=t.match(/^\s*(\d{1,3})\s+(\d{2}\/\d{2}\/\d{4})\s+(.*)$/); if(!m) continue;
    const vals=(m[3].match(/-?\d{1,3}(?:\.\d{3})*,\d{2}(?!\d)/g)||[]).map(impValor);
    if(vals.length) R.push({n:Number(m[1]), venc:impData(m[2]), valores:vals});
  }
  return R;
}
// Excel/CSV: acha a linha de títulos (com "venc" ou "data") e devolve as colunas
function planilhaParaTabela(buf){
  const wb=XLSX.read(buf,{type:'array',cellDates:true}), ws=wb.Sheets[wb.SheetNames[0]];
  const rows=XLSX.utils.sheet_to_json(ws,{header:1,raw:true,defval:''});
  const h=rows.findIndex(r=>r.some(c=>/venc|data/i.test(String(c))));
  if(h<0) return null;
  const cab=rows[h].map(c=>String(c).replace(/\s+/g,' ').trim());
  return {cab, linhas:rows.slice(h+1).filter(r=>r.some(c=>c!==''))};
}
window.importarValoresGrupo = grupoId => {
  const G=S.lanc.filter(x=>x.grupo_id===grupoId).sort((a,b)=>(a.parcela||0)-(b.parcela||0));
  if(!G.length) return;
  abrirModal(`<h3>Atualizar valores das parcelas por planilha</h3>
  <p class="muted" style="margin-top:-6px;font-size:13px"><b>${esc(G[0].descricao)}</b> · ${G.length} parcela(s), ${G.filter(x=>!x.pago).length} em aberto</p>
  <p style="font-size:13.5px">Envie o demonstrativo do banco (PDF com texto, Excel ou CSV). Cada parcela <b>em aberto</b> recebe o valor da linha da planilha com o <b>mesmo mês de vencimento</b>. As parcelas já pagas não mudam.</p>
  <label class="f"><span>Arquivo</span><input type="file" id="impArq" accept=".pdf,.xlsx,.xls,.csv"></label>
  <div id="impCfg"></div><div id="impPrev"></div><div class="err" id="impErr"></div>
  <div class="modal-actions"><button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" id="impOk" disabled>Atualizar valores</button></div>`,{medio:true});
  let regs=[], tab=null, mudar=[];
  const prever = () => {
    $('#impErr').textContent=''; mudar=[];
    let fonte=[];
    if(tab){ const cd=Number($('#impColD').value), cv=Number($('#impColV').value);
      fonte=tab.linhas.map(r=>({venc:impData(r[cd]), valor:impValor(r[cv])})).filter(x=>x.venc&&x.valor!=null); }
    else { const k=Number($('#impColV').value); fonte=regs.map(r=>({venc:r.venc, n:r.n, valor:r.valores[r.valores.length-1-k]})).filter(x=>x.valor!=null); }
    const porMes={}; fonte.forEach(x=>{ porMes[IMP_MESES(x.venc)]=x; });
    const abertas=G.filter(x=>!x.pago), sem=[];
    abertas.forEach(x=>{ const f=porMes[IMP_MESES(x.vencimento||x.data)]; if(!f){ sem.push(x); return; } if(Math.abs(f.valor-Number(x.valor))>=0.005) mudar.push({l:x, novo:f.valor, n:f.n}); });
    const tot=a=>a.reduce((s,v)=>s+v,0);
    $('#impPrev').innerHTML = !fonte.length ? '<div class="card" style="background:#fff4f3">Nenhuma linha com vencimento e valor foi encontrada. Confira a coluna escolhida ou se o PDF tem texto selecionável.</div>' :
      `<div class="card" style="margin:8px 0;font-size:13.5px;background:#f4f7fc">${fonte.length} linha(s) lida(s) na planilha · <b>${mudar.length}</b> parcela(s) em aberto mudam de valor${sem.length?` · <span class="neg">${sem.length} sem linha correspondente (ficam como estão)</span>`:''}${mudar.length?`<br>Total dessas parcelas: ${brl(tot(mudar.map(x=>Number(x.l.valor))))} → <b>${brl(tot(mudar.map(x=>x.novo)))}</b>`:''}</div>
      ${mudar.length?`<div class="tbl-wrap" style="max-height:260px;overflow:auto"><table><thead><tr><th>Parcela</th><th>Vencimento</th><th class="num">Valor atual</th><th class="num">Novo valor</th></tr></thead><tbody>${mudar.map(x=>`<tr><td>${x.l.parcela}/${x.l.total_parcelas}${x.n?` <span class="muted">(banco ${x.n})</span>`:''}</td><td>${fdata(x.l.vencimento||x.l.data)}</td><td class="num">${brl(x.l.valor)}</td><td class="num"><b>${brl(x.novo)}</b></td></tr>`).join('')}</tbody></table></div>`:'<p class="muted">Nenhum valor diferente para atualizar.</p>'}`;
    $('#impOk').disabled=!mudar.length;
  };
  $('#impArq').onchange = async e => {
    const f=e.target.files[0]; if(!f) return; regs=[]; tab=null; $('#impCfg').innerHTML=''; $('#impPrev').innerHTML='<p class="muted">Lendo o arquivo...</p>'; $('#impOk').disabled=true;
    try{
      const buf=await f.arrayBuffer();
      if(/\.pdf$/i.test(f.name)){
        const linhas=await linhasPdf(buf); regs=linhasParaRegistros(linhas);
        if(!regs.length){ $('#impPrev').innerHTML=''; $('#impErr').textContent='Não achei linhas de parcelas neste PDF (nº, vencimento e valores). Se for um PDF escaneado (imagem), peça ao banco o arquivo em Excel ou em PDF com texto.'; return; }
        const max=Math.max(...regs.map(r=>r.valores.length)), txt=linhas.join(' ');
        const pad = /valor total/i.test(txt) && /saldo/i.test(txt) ? 1 : 0; // demonstrativo com "Valor Total da Parcela" e "Saldo Devedor" no fim
        const ex=regs.find(r=>r.valores.length===max)||regs[0];
        $('#impCfg').innerHTML=`<label class="f"><span>Qual valor da linha é a parcela</span><select id="impColV">${[...Array(max)].map((_,k)=>`<option value="${k}" ${k===pad?'selected':''}>${k===0?'Último valor da linha':k===1?'Penúltimo valor da linha':(k+1)+'º valor da direita'} (ex.: ${brl(ex.valores[ex.valores.length-1-k]??0)})</option>`).join('')}</select></label>`;
      } else {
        tab=planilhaParaTabela(buf);
        if(!tab){ $('#impPrev').innerHTML=''; $('#impErr').textContent='Não achei na planilha uma coluna de vencimento ou data.'; return; }
        const opt=(re)=>{ const i=tab.cab.findIndex(c=>re.test(c)); return i; };
        const iD=Math.max(0,opt(/venc/i)>=0?opt(/venc/i):opt(/data/i)), iV=[/valor total|total da parcela/i,/presta/i,/total/i,/valor/i].map(opt).find(i=>i>=0) ?? -1;
        const sel=(id,rot,ini)=>`<label class="f"><span>${rot}</span><select id="${id}">${tab.cab.map((c,i)=>`<option value="${i}" ${i===ini?'selected':''}>${esc(c||'Coluna '+(i+1))}</option>`).join('')}</select></label>`;
        $('#impCfg').innerHTML=`<div class="fgrid">${sel('impColD','Coluna do vencimento',iD)}${sel('impColV','Coluna do valor da parcela',iV<0?tab.cab.length-1:iV)}</div>`;
        $('#impColD').onchange=prever;
      }
      $('#impColV').onchange=prever; prever();
    }catch(err){ $('#impPrev').innerHTML=''; $('#impErr').textContent='Não consegui ler o arquivo: '+(err.message||err); }
  };
  $('#impOk').onclick = async () => {
    const b=$('#impOk'); b.disabled=true; let feitos=0;
    try{
      for(let i=0;i<mudar.length;i+=10){
        await Promise.all(mudar.slice(i,i+10).map(async x=>{ await q(sb.from('lancamentos').update({valor:x.novo}).eq('id',x.l.id)); x.l.valor=x.novo; feitos++; }));
        b.textContent=`Atualizando... ${feitos}/${mudar.length}`;
      }
      modalSujo=false; fecharModal(); toast(`${feitos} parcela(s) com valor atualizado.`); render();
    }catch(e){ b.disabled=false; b.textContent='Atualizar valores'; $('#impErr').textContent=`Parou depois de ${feitos} parcela(s): ${e.message||e}. Pode enviar de novo: as já atualizadas não mudam mais.`; render(); }
  };
};
