(function mountProfileUI(){
 const shell=document.querySelector('.shell');
 if(shell&&!document.getElementById('banner'))shell.insertAdjacentHTML('afterbegin','<div class="banner" id="banner" hidden></div>');
 if(!document.getElementById('updateOverlay'))document.body.insertAdjacentHTML('beforeend',"<div class=\"update-overlay\" id=\"updateOverlay\" hidden>\n <section class=\"update-card\" role=\"dialog\" aria-modal=\"true\" aria-labelledby=\"updateTitle\" aria-describedby=\"updateDescription\">\n  <div class=\"update-card-top\">\n   <span class=\"update-status-pill\"><i></i> Nova versão disponível</span>\n   <span class=\"update-version-mark\" aria-hidden=\"true\">\n    <svg viewBox=\"0 0 24 24\" fill=\"none\"><path d=\"M12 3v12m0 0 4-4m-4 4-4-4M5 17v3h14v-3\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg>\n   </span>\n  </div>\n  <div class=\"update-card-copy\">\n   <h2 id=\"updateTitle\">Tem novidade no Meu dinheiro!</h2>\n   <p id=\"updateDescription\">Uma nova versão está pronta para instalação.</p>\n  </div>\n  <div class=\"update-version-comparison\">\n   <div><small>Versão atual</small><strong id=\"updateCurrentVersion\">v2.9.31</strong></div>\n   <span aria-hidden=\"true\">→</span>\n   <div><small>Nova versão</small><strong id=\"updateNewVersion\">v2.9.31</strong></div>\n  </div>\n  <div class=\"update-release-notes\" id=\"updateReleaseNotes\" aria-label=\"Novidades desta versão\"></div>\n  <button class=\"primary update-now-button\" id=\"updateNowBtn\" type=\"button\">Atualizar agora</button>\n  <button class=\"update-later-button\" id=\"updateLaterBtn\" type=\"button\">Depois</button>\n  <small class=\"update-data-note\">Seus lançamentos e configurações serão preservados.</small>\n </section>\n <small class=\"update-action-feedback\" id=\"updateActionFeedback\" aria-live=\"polite\" hidden>Preparando a atualização…</small>\n</div>\n\n<div class=\"toast\" id=\"toast\" role=\"status\"></div>\n\n<div class=\"app-dialog-overlay\" id=\"appDialogOverlay\" hidden>\n <section class=\"app-dialog\" role=\"dialog\" aria-modal=\"true\" aria-labelledby=\"appDialogTitle\" aria-describedby=\"appDialogMessage\">\n  <h2 id=\"appDialogTitle\">Aviso</h2>\n  <p id=\"appDialogMessage\"></p>\n  <div class=\"app-dialog-actions\" id=\"appDialogActions\"></div>\n </section>\n</div>\n\n");
})();

/* Interface exclusiva do perfil desktop.
   Depende dos serviços e dados globais inicializados pelo app.js. */
(function(){

/* =====================  JS DO PAINEL  =====================
   Uso:  renderResultado(document.getElementById('resultado'),
           { ano: 2026, mes: 12, lancamentos: [
               { dia: 5, descricao: 'Aluguel', categoria: 'Moradia', tipo: 'despesa', valor: 2100, pago: false },
               { dia: 5, descricao: 'Salário', categoria: 'Renda',   tipo: 'entrada', valor: 6480 }
           ] });
   Entradas = soma de tipo 'entrada' | Despesas = soma de tipo 'despesa' | A pagar = despesas com pago:false
   Pagas = Despesas − A pagar | Saldo previsto = Entradas − Despesas                                   */
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const pctFmt = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 });
const c2 = v => Math.round(v * 100) / 100;
const SVGNS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs, parent) => {
  const n = document.createElementNS(SVGNS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(n);
  return n;
};
const html = (tag, cls, txt) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (txt != null) n.textContent = txt;
  return n;
};
const nice = x => { const e = Math.pow(10, Math.floor(Math.log10(x))), f = x / e;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * e; };

function modelo({ ano, mes, lancamentos }) {
  const dias = new Date(ano, mes, 0).getDate();
  const ent = Array(dias + 1).fill(0), des = Array(dias + 1).fill(0);
  let entradas = 0, despesas = 0, aPagar = 0;
  const lista = lancamentos.map(l => ({ ...l, dia: Number.isInteger(Number(l.dia)) && Number(l.dia) >= 1 ? Math.min(Number(l.dia), dias) : null, valor: c2(l.valor) }));
  lista.forEach(l => {
    if (l.tipo === 'entrada') { entradas += l.valor; if (l.dia != null) ent[l.dia] += l.valor; }
    else { despesas += l.valor; if (l.dia != null) des[l.dia] += l.valor; if (!l.pago) aPagar += l.valor; }
  });
  const accE = [0], accD = [0];
  for (let d = 1; d <= dias; d++) { accE[d] = c2(accE[d - 1] + ent[d]); accD[d] = c2(accD[d - 1] + des[d]); }
  const h = new Date();
  return { ano, mes, dias, lancamentos: lista, accE, accD,
    entradas: c2(entradas), despesas: c2(despesas), aPagar: c2(aPagar),
    hojeDia: h.getFullYear() === ano && h.getMonth() === mes - 1 ? h.getDate() : null };
}

const dataLonga = (m, d) => new Date(m.ano, m.mes - 1, d).toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' });
const relativo = (dia, hoje) => hoje == null ? '' :
  dia < hoje ? 'venceu há ' + (hoje - dia) + (hoje - dia === 1 ? ' dia' : ' dias') :
  dia === hoje ? 'vence hoje' : dia === hoje + 1 ? 'vence amanhã' : 'em ' + (dia - hoje) + ' dias';

function preencherResumo(root, m) {
  const q = k => root.querySelector('[data-rc="' + k + '"]');
  const aPagar = Math.min(m.aPagar, m.despesas), pago = c2(m.despesas - aPagar);
  const saldo = c2(m.entradas - m.despesas), sobra = Math.abs(saldo);
  const vazio = m.lancamentos.length === 0;
  const p = v => (m.entradas > 0 ? pctFmt.format(v / m.entradas) : '—');
  root.dataset.estado = vazio ? 'vazio' : saldo < 0 ? 'negativo' : 'positivo';
  q('saldo').textContent = brl.format(saldo);
  q('frase').textContent = vazio ? 'Sem lançamentos neste mês.'
    : saldo < 0 ? 'As despesas passam das entradas em ' + brl.format(sobra) + '.'
    : saldo === 0 ? 'Entradas e despesas empatadas neste mês.'
    : 'Sobram ' + p(sobra) + ' das entradas neste mês.';
  q('entradas').textContent = brl.format(m.entradas);   q('entradasPct').textContent = m.entradas > 0 ? '100%' : '—';
  q('despesas').textContent = brl.format(m.despesas);   q('despesasPct').textContent = p(m.despesas);
  q('pago').textContent = brl.format(pago);             q('pagoPct').textContent = p(pago);
  q('aPagar').textContent = brl.format(aPagar);         q('aPagarPct').textContent = p(aPagar);
}

function preencherVencimentos(root, m) {
  const ul = root.querySelector('[data-rc="venc"]');
  const abertas = m.lancamentos.filter(l => l.tipo !== 'entrada' && !l.pago).sort((a, b) => (a.dia ?? 99) - (b.dia ?? 99));
  root.querySelector('[data-rc="vencQtd"]').textContent = abertas.length ? abertas.length + (abertas.length === 1 ? ' conta' : ' contas') : '';
  ul.replaceChildren();
  if (!abertas.length) { ul.append(html('li', 'rc-venc-vazio', 'Nenhuma conta a pagar neste mês.')); return; }
  abertas.forEach(l => {
    const li = html('li', 'rc-venc');
    const atras = m.hojeDia != null && l.dia != null && l.dia < m.hojeDia;
    if (atras) li.classList.add('rc-venc--atrasada');
    const dia = html('span', 'rc-dia');
    dia.append(html('b', '', l.dia == null ? '—' : l.dia),
      html('span', '', l.dia == null ? 'dia' : new Date(m.ano, m.mes - 1, l.dia).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')));
    const txt = html('span');
    const sub = html('span', 'rc-venc-sub', l.categoria || '');
    const rel = l.dia == null ? 'dia não informado' : relativo(l.dia, m.hojeDia);
    if (rel) { if (l.categoria) sub.append(' · '); sub.append(html('span', 'rc-venc-rel', rel)); }
    txt.append(html('span', 'rc-venc-nome', l.descricao), sub);
    li.append(dia, txt, html('span', 'rc-venc-valor', brl.format(l.valor)));
    li.addEventListener('mouseenter', () => root._mostrar && root._mostrar(l.dia));
    li.addEventListener('mouseleave', () => root._esconder && root._esconder());
    ul.append(li);
  });
}

function iniciarGrafico(root, m) {
  const host = root.querySelector('[data-rc="grafico"]');
  const tip = root.querySelector('[data-rc="dica"]');
  if (root._ro) root._ro.disconnect();
  host.querySelector('svg')?.remove();
  tip.hidden = true;
  root._mostrar = root._esconder = null;
  if (!m.lancamentos.length) return;
  if (m.lancamentos.some(l => l.dia == null)) { host.replaceChildren(tip); tip.hidden = true; host.append(html('div', 'rc-venc-vazio', 'O aplicativo não informa o dia dos lançamentos; o gráfico diário depende desse dado.')); return; }

  const H = 250, P = { t: 16, r: 16, b: 26, l: 48 };
  const topo = Math.max(m.accE[m.dias], m.accD[m.dias], 1);
  const passo = nice(topo / 4), max = Math.ceil(topo / passo) * passo;
  let svg, cruz, pE, pD, W = 0, atual = null;
  const X = d => P.l + (d - 1) / (m.dias - 1) * (W - P.l - P.r);
  const Y = v => P.t + (1 - v / max) * (H - P.t - P.b);
  const degraus = acc => { let s = 'M' + X(1) + ' ' + Y(acc[1]); for (let d = 2; d <= m.dias; d++) s += 'H' + X(d) + 'V' + Y(acc[d]); return s; };
  const rotuloY = v => v === 0 ? '0' : v >= 1000 ? (v / 1000).toLocaleString('pt-BR') + ' mil' : v.toLocaleString('pt-BR');
  host.setAttribute('aria-label', 'Acumulado no mês: entradas de ' + brl.format(m.entradas) + ' e despesas de ' + brl.format(m.despesas) + '. Use as setas para percorrer os dias.');

  const linha = (pai, rotulo, valor, cls) => {
    const d = html('div', 'rc-dica-lin rc-dica-lin--' + cls); d.append(html('span', '', rotulo), html('b', '', valor)); pai.append(d);
  };
  const esconder = () => {
    atual = null;
    tip.hidden = true;
    if (svg) { cruz.style.display = pE.style.display = pD.style.display = 'none'; }
  };
  const mostrar = d => {
    atual = d;
    if (!svg) return;
    const x = X(d);
    cruz.setAttribute('x1', x); cruz.setAttribute('x2', x);
    pE.setAttribute('cx', x); pE.setAttribute('cy', Y(m.accE[d]));
    pD.setAttribute('cx', x); pD.setAttribute('cy', Y(m.accD[d]));
    cruz.style.display = pE.style.display = pD.style.display = '';
    tip.replaceChildren(html('strong', '', dataLonga(m, d)));
    linha(tip, 'Entradas no mês', brl.format(m.accE[d]), 'in');
    linha(tip, 'Despesas no mês', brl.format(m.accD[d]), 'out');
    linha(tip, 'Diferença', brl.format(c2(m.accE[d] - m.accD[d])), 'dif');
    const doDia = m.lancamentos.filter(l => l.dia === d);
    if (doDia.length) {
      const ul = html('ul');
      doDia.forEach(l => { const li = html('li'); li.append(html('span', '', l.descricao), html('span', '', (l.tipo === 'entrada' ? '+' : '−') + brl.format(l.valor))); ul.append(li); });
      tip.append(ul);
    }
    tip.hidden = false;
    const w = tip.offsetWidth;
    tip.style.left = (x + 14 + w > W ? x - 14 - w : x + 14) + 'px';
  };
  root._mostrar = mostrar; root._esconder = esconder;

  const desenhar = () => {
    W = host.clientWidth;
    if (W < 200) return;
    svg?.remove();
    svg = svgEl('svg', { width: W, height: H, viewBox: '0 0 ' + W + ' ' + H });
    const grad = svgEl('linearGradient', { id: 'rc-area', x1: 0, y1: 0, x2: 0, y2: 1 }, svgEl('defs', {}, svg));
    svgEl('stop', { offset: '0%', 'stop-color': '#3fd7a0', 'stop-opacity': .28 }, grad);
    svgEl('stop', { offset: '100%', 'stop-color': '#3fd7a0', 'stop-opacity': 0 }, grad);

    for (let v = 0; v <= max + 1e-6; v += passo) {
      svgEl('line', { x1: P.l, x2: W - P.r, y1: Y(v), y2: Y(v), stroke: 'rgba(150,185,225,.14)', 'stroke-dasharray': v ? '2 4' : '0' }, svg);
      svgEl('text', { x: P.l - 8, y: Y(v) + 4, 'text-anchor': 'end' }, svg).textContent = rotuloY(v);
    }
    [...new Set([1, 5, 10, 15, 20, 25, m.dias])].forEach(d =>
      svgEl('text', { x: X(d), y: H - 7, 'text-anchor': 'middle' }, svg).textContent = d);

    if (m.hojeDia) {
      const x = X(m.hojeDia);
      svgEl('rect', { x, y: P.t, width: Math.max(W - P.r - x, 0), height: H - P.t - P.b, fill: 'rgba(255,255,255,.035)' }, svg);
      svgEl('line', { x1: x, x2: x, y1: P.t, y2: H - P.b, stroke: 'rgba(238,244,251,.35)', 'stroke-dasharray': '3 3' }, svg);
      svgEl('text', { x: x + 6, y: P.t + 10 }, svg).textContent = 'hoje';
    }

    const dE = degraus(m.accE), dD = degraus(m.accD);
    svgEl('path', { d: dE + 'V' + Y(0) + 'H' + X(1) + 'Z', fill: 'url(#rc-area)' }, svg);
    svgEl('path', { d: dE, fill: 'none', stroke: '#3fd7a0', 'stroke-width': 2, 'stroke-linejoin': 'round' }, svg);
    svgEl('path', { d: dD, fill: 'none', stroke: '#f2b45b', 'stroke-width': 2, 'stroke-linejoin': 'round' }, svg);
    svgEl('text', { x: X(m.dias), y: Math.min(Y(m.accE[m.dias]), Y(m.accD[m.dias])) - 8, 'text-anchor': 'end', class: 'rc-saldo-txt' }, svg)
      .textContent = 'Saldo ' + brl.format(c2(m.entradas - m.despesas));

    cruz = svgEl('line', { y1: P.t, y2: H - P.b, stroke: 'rgba(238,244,251,.55)' }, svg);
    pE = svgEl('circle', { r: 4.5, fill: '#3fd7a0', stroke: '#0c1523', 'stroke-width': 2 }, svg);
    pD = svgEl('circle', { r: 4.5, fill: '#f2b45b', stroke: '#0c1523', 'stroke-width': 2 }, svg);
    cruz.style.display = pE.style.display = pD.style.display = 'none';
    const area = svgEl('rect', { x: P.l, y: P.t, width: W - P.l - P.r, height: H - P.t - P.b, fill: 'transparent' }, svg);
    area.addEventListener('mousemove', ev => {
      const r = svg.getBoundingClientRect();
      mostrar(Math.min(m.dias, Math.max(1, Math.round((ev.clientX - r.left - P.l) / (W - P.l - P.r) * (m.dias - 1)) + 1)));
    });
    area.addEventListener('mouseleave', esconder);
    host.prepend(svg);
    if (atual) mostrar(atual);
  };

  host.onkeydown = ev => {
    const passoDia = ev.key === 'ArrowRight' ? 1 : ev.key === 'ArrowLeft' ? -1 : 0;
    if (passoDia) { ev.preventDefault(); mostrar(Math.min(m.dias, Math.max(1, (atual ?? m.hojeDia ?? 1) + passoDia))); }
    else if (ev.key === 'Escape') esconder();
  };
  host.onblur = esconder;
  root._ro = new ResizeObserver(desenhar);
  root._ro.observe(host);
  desenhar();
}

function renderResultado(root, dados) {
  const m = modelo(dados);
  preencherResumo(root, m);
  preencherVencimentos(root, m);
  iniciarGrafico(root, m);
}


function renderOriginalDesktopResult(entriesForMonth){
 if(window.__appProfile!=='desktop')return;
 const monthParts=String(entriesForMonth[0]?.mes||document.querySelector('.monthLabel')?.textContent||'').match(/^(\d{4})-(\d{2})$/);
 const selectedMonth=String(month||'');
 const key=selectedMonth.match(/^(\d{4})-(\d{2})$/)||monthParts;
 if(!key)return;
 const ano=Number(key[1]),mes=Number(key[2]);
 const lancamentos=entriesForMonth.map(item=>{
  const info=typeof decodeCategory==='function'?decodeCategory(item.categoria):{description:item.pessoa||'',category:item.categoria||''};
  const rawDate=item.vencimento??item.dataVencimento??item.data_vencimento??item.data??item.date??'';
  const dateMatch=String(rawDate).match(/^(?:\d{4})-(\d{2})-(\d{2})/);
  const dayCandidate=item.dia??item.day??item.diaVencimento??item.dia_vencimento??(dateMatch?dateMatch[2]:null);
  const day=dayCandidate==null||dayCandidate===''?null:Number(dayCandidate);
  return {dia:Number.isInteger(day)&&day>=1&&day<=31?day:null,descricao:info.description||item.pessoa||'Sem descrição',categoria:info.category||'',tipo:item.tipo==='Entrada'?'entrada':'despesa',valor:Number(item.valor)||0,pago:!!item.pago};
 });
 renderResultado(document.getElementById('resultado'),{ano,mes,lancamentos});
}
window.renderOriginalDesktopResult=renderOriginalDesktopResult;
})();

function renderDesktopDashboardExtras(monthEntries){
 if(APP_PROFILE!=='desktop')return;
 const balance=sum(monthEntries.filter(x=>x.tipo==='Entrada'))-sum(monthEntries.filter(x=>x.tipo!=='Entrada'));
 const state=$('dashboardBalanceState');
 if(state){
  state.textContent=balance>0?'Saldo positivo':(balance<0?'Atenção ao saldo':'Saldo equilibrado');
  state.classList.toggle('is-negative',balance<0);
 }
 const pending=monthEntries.filter(x=>x.tipo!=='Entrada'&&!x.pago)
  .slice().sort((a,b)=>Number(b.valor||0)-Number(a.valor||0)).slice(0,4);
 const pendingList=$('dashboardPendingList');
 const pendingCount=$('dashboardPendingCount');
 if(pendingCount)pendingCount.textContent=String(monthEntries.filter(x=>x.tipo!=='Entrada'&&!x.pago).length);
 if(pendingList){
  pendingList.innerHTML=pending.length?pending.map(item=>{
   const info=decodeCategory(item.categoria);
   return '<div class="dashboard-pending-item"><div class="dashboard-pending-copy"><i class="dashboard-pending-dot"></i><span title="'+safe(info.description||'Sem descrição')+'">'+safe(info.description||'Sem descrição')+'</span></div><strong>'+money(item.valor)+'</strong></div>';
  }).join(''):'<p class="dashboard-empty">Nenhuma conta pendente neste mês.</p>';
 }
 const recent=$('dashboardRecentTransactions');
 if(recent){
  const rows=monthEntries.slice().reverse().slice(0,5);
  recent.innerHTML=rows.length?rows.map(item=>{
   const info=decodeCategory(item.categoria);
   const isIncome=item.tipo==='Entrada';
   const category=info.category||inferExpenseCategory(info.description)||'';
   const label=isIncome?'Entrada':(EXPENSE_CATEGORY_META[category]?.label||category||'Despesa');
   const status=isIncome?(item.pago?'Recebida':'A receber'):(item.pago?'Paga':'Pendente');
   const amount=(isIncome?'+ ':'− ')+money(item.valor);
   return '<div class="dashboard-recent-item"><div class="dashboard-recent-copy"><span class="dashboard-recent-icon">'+(isIncome?'↙':'↗')+'</span><div class="dashboard-recent-text"><strong title="'+safe(info.description||'Sem descrição')+'">'+safe(info.description||'Sem descrição')+'</strong><small>'+safe(label)+' · '+status+'</small></div></div><strong class="dashboard-recent-value'+(isIncome?' income':'')+'">'+amount+'</strong></div>';
  }).join(''):'<p class="dashboard-empty">Nenhum lançamento neste mês.</p>';
 }
}

function renderGeralDesktop(monthEntries){
 if(APP_PROFILE!=='desktop')return;
 const root=$('geralDashboard');
 if(!root)return;
 const income=monthEntries.filter(x=>x.tipo==='Entrada');
 const expenses=monthEntries.filter(x=>x.tipo!=='Entrada');
 const totalIncome=sum(income),totalExpense=sum(expenses);
 const paid=expenses.filter(x=>x.pago),pending=expenses.filter(x=>!x.pago);
 const paidTotal=sum(paid),pendingTotal=sum(pending);
 const balance=totalIncome-totalExpense;
 const pct=totalExpense?Math.round(paidTotal/totalExpense*100):0;
 const put=(id,value)=>{const el=$(id);if(el)el.textContent=value;};
 put('geralMonthLabel',monthLabel(month));
 put('geralBalance',money(balance));
 put('geralIncome',money(totalIncome));
 put('geralExpense',money(totalExpense));
 put('geralPending',money(pendingTotal));
 put('geralPaid',money(paidTotal));
 put('geralPaidPct',pct+'%');
 const bar=$('geralPaidBar');if(bar)bar.style.width=pct+'%';
 put('geralPaidCaption',paid.length+' de '+expenses.length+' despesas pagas');
 const state=$('geralBalanceState');
 if(state){state.textContent=balance>0?'Saldo positivo':balance<0?'Saldo negativo':'Saldo equilibrado';state.classList.toggle('is-negative',balance<0);}
 const totals=new Map();
 expenses.forEach(item=>{const info=decodeCategory(item.categoria);const key=info.category||inferExpenseCategory(info.description)||'Sem categoria';totals.set(key,(totals.get(key)||0)+(Number(item.valor)||0));});
 const rows=[...totals.entries()].sort((a,b)=>b[1]-a[1]);
 const cat=$('geralCategories');
 if(cat)cat.innerHTML=rows.length?rows.slice(0,6).map(([key,value])=>'<div class="geral-category-row"><span>'+safe(EXPENSE_CATEGORY_META[key]?.label||key)+'</span><strong>'+money(value)+'</strong></div>').join(''):'<p class="geral-empty">Nenhuma despesa registrada neste mês.</p>';
 const pendingList=$('geralPendingList');
 if(pendingList)pendingList.innerHTML=pending.length?pending.slice().sort((a,b)=>(Number(a.dia)||99)-(Number(b.dia)||99)).slice(0,5).map(item=>{const info=decodeCategory(item.categoria);return '<div class="geral-list-row"><span>'+safe(info.description||item.pessoa||'Sem descrição')+'</span><strong>'+money(item.valor)+'</strong></div>';}).join(''):'<p class="geral-empty">Nenhuma despesa pendente.</p>';
 const recent=$('geralRecent');
 if(recent){const items=monthEntries.slice().reverse().slice(0,6);recent.innerHTML=items.length?items.map(item=>{const info=decodeCategory(item.categoria);const isIncome=item.tipo==='Entrada';return '<div class="geral-list-row"><span><b>'+safe(info.description||item.pessoa||'Sem descrição')+'</b><small>'+(isIncome?'Entrada':(EXPENSE_CATEGORY_META[info.category]?.label||info.category||'Despesa'))+' · '+(item.pago?(isIncome?'Recebida':'Paga'):(isIncome?'A receber':'Pendente'))+'</small></span><strong class="'+(isIncome?'geral-positive':'')+'">'+(isIncome?'+ ':'− ')+money(item.valor)+'</strong></div>';}).join(''):'<p class="geral-empty">Nenhum lançamento neste mês.</p>';}
}

window.renderDesktopDashboardExtras=renderDesktopDashboardExtras;
window.renderGeralDesktop=renderGeralDesktop;

/* Ferramenta visual de inspeção: exclusiva do perfil desktop. */
window.initDesktopVisualDeveloperMode=function(){
 const styleId='developerInspectorSavedStyles';
 const inspectorProfile=APP_PROFILE;
 const desktopDefaultStyles={
  '#settingsDeveloper>section.settings-detail-intro:nth-of-type(1)':{translate:'27px 3.27084px'},
  '#settingsDeveloper>section.card.settings-card.preferences-card.developer-settings-card:nth-of-type(2)':{translate:'27.9948px 32.7031px'},
  '#settingsDeveloper>section.settings-detail-intro:nth-of-type(1)>div.settings-detail-icon':{width:'69px','max-width':'59.5px'},
  '#connection':{translate:'1px 16.9688px'},
  '#settingsConnection':{translate:'186px 12.5078px'},
  '#appSidebar>div.sidebar-footer:nth-of-type(2)>div.status-pill.status-sync-pill:nth-of-type(2)':{height:'9.5px',gap:'3.5px',translate:'-29.3047px -20.0672px'},
  '#appSidebar>div.sidebar-brand:nth-of-type(1)':{translate:'19.3802px 32.5885px'}
 };
 let saved=inspectorProfile==='desktop'?desktopDefaultStyles:{};
 const savedStyle=document.createElement('style');savedStyle.id=styleId;document.head.appendChild(savedStyle);
 function renderSaved(){savedStyle.textContent=Object.entries(saved).map(([sel,styles])=>sel+'{'+Object.entries(styles).map(([k,v])=>k+':'+v+'!important').join(';')+'}').join('\n');}
 renderSaved();
 const start=document.getElementById('developerInspectStart'),status=document.getElementById('developerInspectStatus');if(!start||!status)return;
 let floatingEnabled=false;
 let active=false,selected=null,originalStyle='',draft={},changed=new Set(),panel=null,panelToggle=null,highlight=null,isolationActive=false,isolationOverflow=null,history=[JSON.stringify(saved)],historyIndex=0;
 const floatingToggle=document.createElement('button');floatingToggle.id='developerInspectorFloatingToggle';floatingToggle.type='button';floatingToggle.setAttribute('aria-label','Ativar inspeção');floatingToggle.textContent='Inspecionar';document.body.appendChild(floatingToggle);
 const visibilityToggle=document.createElement('button');visibilityToggle.id='developerInspectorVisibilityToggle';visibilityToggle.type='button';visibilityToggle.textContent=floatingEnabled?'Ocultar botão flutuante':'Mostrar botão flutuante';start.insertAdjacentElement('afterend',visibilityToggle);
 function syncFloating(){floatingToggle.hidden=!floatingEnabled;floatingToggle.textContent=active?'Desativar inspeção':'Inspecionar';floatingToggle.setAttribute('aria-label',active?'Desativar modo de inspeção':'Ativar modo de inspeção');floatingToggle.setAttribute('aria-pressed',String(active));visibilityToggle.textContent=floatingEnabled?'Ocultar botão flutuante':'Mostrar botão flutuante';}
 const props={width:['Largura (px)','number','width'],maxWidth:['Largura máxima (px)','number','max-width'],height:['Altura (px)','number','height'],borderRadius:['Arredondamento (px)','number','border-radius'],borderWidth:['Espessura da borda (px)','number','border-width'],gap:['Espaço entre itens (px)','number','gap'],textAlign:['Alinhamento do texto','text','text-align']};
 function hex(v){const m=String(v).match(/\d+/g);return m&&m.length>=3?'#'+m.slice(0,3).map(n=>Number(n).toString(16).padStart(2,'0')).join(''):'#ffffff';}
 function selector(el){if(el.id)return '#'+CSS.escape(el.id);const a=[];let n=el;while(n&&n.nodeType===1&&n!==document.documentElement){let p=n.tagName.toLowerCase();if(n.classList.length)p+='.'+[...n.classList].filter(c=>!c.startsWith('dev-inspector')).map(CSS.escape).join('.');const par=n.parentElement;if(par){const sib=[...par.children].filter(x=>x.tagName===n.tagName);if(sib.length>1)p+=':nth-of-type('+(sib.indexOf(n)+1)+')';}a.unshift(p);if(n.parentElement?.id){a.unshift('#'+CSS.escape(n.parentElement.id));break;}n=n.parentElement;}return a.join('>');}
 function ensure(){if(panel)return;panel=document.createElement('section');panel.id='developerInspectorPanel';panel.setAttribute('aria-label','Editor visual do elemento');panel.innerHTML='<div class="dev-inspector-head"><strong>Editar elemento</strong><div class="dev-inspector-head-actions"><button type="button" data-isolate aria-label="Isolar elemento" title="Isolar elemento">◎</button><button type="button" data-collapse aria-label="Minimizar painel" title="Minimizar painel">−</button></div></div><div class="dev-inspector-target" id="devInspectorTarget"></div><div class="dev-inspector-workspace"><nav class="dev-inspector-tabs" aria-label="Categorias do editor"><button type="button" data-tab="hierarchy" class="is-active">Hierarquia</button><button type="button" data-tab="layout">Layout</button><button type="button" data-tab="container">Container</button><button type="button" data-tab="text">Texto</button><button type="button" data-tab="appearance">Aparência</button></nav><div class="dev-inspector-tab-content"><div class="dev-inspector-hierarchy" data-pane="hierarchy"><strong>Estrutura da tela</strong><p>Selecione um item da hierarquia para editá-lo.</p><div data-hierarchy-tree></div></div><div class="dev-inspector-container" data-pane="container" hidden><strong>Container pai</strong><p data-parent-name></p><button type="button" data-select-parent>Selecionar container pai</button></div><div class="dev-inspector-fields" id="devInspectorFields"></div></div></div><div class="dev-inspector-actions"><button type="button" data-discard>Descartar</button><button type="button" data-save>Salvar alterações</button></div><div class="dev-inspector-tools"><button type="button" data-undo>Desfazer</button><button type="button" data-redo>Refazer</button><button type="button" data-reset>Excluir alterações</button><button type="button" data-copy>Copiar alterações</button><button type="button" data-import>Importar alterações</button></div><button type="button" class="dev-inspector-stop" data-stop>Encerrar inspeção</button>';panel.insertAdjacentHTML('beforeend','<div class="dev-inspector-resize dev-inspector-resize-n" data-resize="n" aria-hidden="true"></div><div class="dev-inspector-resize dev-inspector-resize-e" data-resize="e" aria-hidden="true"></div><div class="dev-inspector-resize dev-inspector-resize-w" data-resize="w" aria-hidden="true"></div><div class="dev-inspector-resize dev-inspector-resize-s" data-resize="s" aria-hidden="true"></div><div class="dev-inspector-resize dev-inspector-resize-se" data-resize="se" aria-hidden="true"></div>');document.body.appendChild(panel);panelToggle=document.createElement('button');panelToggle.type='button';panelToggle.id='developerInspectorPanelRestore';panelToggle.textContent='Mostrar alterações';panelToggle.setAttribute('aria-label','Mostrar painel de alterações');panelToggle.hidden=true;document.body.appendChild(panelToggle);panelToggle.addEventListener('click',()=>{panel.hidden=false;panelToggle.hidden=true;});highlight=document.createElement('div');highlight.id='developerInspectorHighlight';highlight.hidden=true;['n','s','e','w','ne','nw','se','sw'].forEach(edge=>{const handle=document.createElement('div');handle.className='dev-inspector-element-resize dev-inspector-element-resize-'+edge;handle.dataset.elementResize=edge;handle.setAttribute('aria-hidden','true');highlight.appendChild(handle);});document.body.appendChild(highlight);let elementResize=null;highlight.querySelectorAll('[data-element-resize]').forEach(handle=>{handle.addEventListener('pointerdown',e=>{if(!active||isMobileOverview()||!selected||e.button!==0)return;const rect=selected.getBoundingClientRect();elementResize={id:e.pointerId,edge:handle.dataset.elementResize,x:e.clientX,y:e.clientY,left:rect.left,top:rect.top,width:rect.width,height:rect.height,translate:selected.style.translate||'none',boxSizing:selected.style.boxSizing||''};handle.setPointerCapture(e.pointerId);e.preventDefault();e.stopPropagation();});handle.addEventListener('pointermove',e=>{if(!elementResize||e.pointerId!==elementResize.id||!selected)return;e.preventDefault();e.stopPropagation();const dx=e.clientX-elementResize.x,dy=e.clientY-elementResize.y,edge=elementResize.edge;let width=elementResize.width,height=elementResize.height,left=elementResize.left,top=elementResize.top;if(edge.includes('e'))width+=dx;if(edge.includes('w')){width-=dx;left+=dx;}if(edge.includes('s'))height+=dy;if(edge.includes('n')){height-=dy;top+=dy;}width=Math.max(12,width);height=Math.max(12,height);selected.style.boxSizing='border-box';selected.style.width=width+'px';selected.style.height=height+'px';if(edge.includes('w')||edge.includes('n')){const prior=elementResize.translate&&elementResize.translate!=='none'?elementResize.translate.match(/-?[\\d.]+/g):null;const baseX=prior?Number(prior[0])||0:0,baseY=prior?Number(prior[1])||0:0;selected.style.translate=(baseX+(left-elementResize.left))+'px '+(baseY+(top-elementResize.top))+'px';}changed.add('width');changed.add('height');changed.add('boxSizing');if(edge.includes('w')||edge.includes('n'))changed.add('translate');draft.width=Math.round(width);draft.height=Math.round(height);const widthInput=panel?.querySelector('#devInspectorFields input');if(widthInput&&widthInput.type==='number')widthInput.value=String(draft.width);moveHighlight();});const finish=e=>{if(elementResize&&e.pointerId===elementResize.id)elementResize=null;};handle.addEventListener('pointerup',finish);handle.addEventListener('pointercancel',finish);});let panelResize=null;
panel.querySelectorAll('[data-resize]').forEach(handle=>{handle.addEventListener('pointerdown',e=>{if(isMobileOverview()||e.button!==0)return;const rect=panel.getBoundingClientRect();panelResize={id:e.pointerId,edge:handle.dataset.resize,x:e.clientX,y:e.clientY,width:rect.width,height:rect.height,right:innerWidth-rect.right};handle.setPointerCapture(e.pointerId);e.preventDefault();e.stopPropagation();});handle.addEventListener('pointermove',e=>{if(!panelResize||e.pointerId!==panelResize.id)return;const dx=e.clientX-panelResize.x,dy=e.clientY-panelResize.y,minWidth=360,minHeight=300,maxWidth=innerWidth-28,maxHeight=innerHeight-28;let width=panelResize.width,height=panelResize.height,right=panelResize.right;if(panelResize.edge==='e'||panelResize.edge==='se'){width=Math.max(minWidth,Math.min(maxWidth,panelResize.width+dx));right=Math.max(8,panelResize.right-dx);}if(panelResize.edge==='w')width=Math.max(minWidth,Math.min(maxWidth,panelResize.width-dx));if(panelResize.edge==='s'||panelResize.edge==='se')height=Math.max(minHeight,Math.min(maxHeight,panelResize.height+dy));if(panelResize.edge==='n')height=Math.max(minHeight,Math.min(maxHeight,panelResize.height-dy));panel.style.width=width+'px';panel.style.height=height+'px';panel.style.maxHeight='calc(100vh - 28px)';if(panelResize.edge==='e'||panelResize.edge==='se')panel.style.right=right+'px';});const finish= e=>{if(panelResize&&e.pointerId===panelResize.id)panelResize=null;};handle.addEventListener('pointerup',finish);handle.addEventListener('pointercancel',finish);});panel.addEventListener('click',e=>e.stopPropagation());panel.querySelectorAll('[data-tab]').forEach(button=>button.addEventListener('click',()=>activateInspectorTab(button.dataset.tab)));panel.querySelector('[data-select-parent]').onclick=()=>{const parent=selected?.parentElement;if(parent&&!panel.contains(parent))select(parent);};panel.querySelector('[data-isolate]').onclick=()=>setIsolation(!isolationActive);panel.querySelector('[data-collapse]').onclick=()=>{panel.hidden=true;panelToggle.hidden=false;};panel.querySelector('[data-discard]').onclick=discard;panel.querySelector('[data-save]').onclick=save;panel.querySelector('[data-stop]').onclick=stop;panel.querySelector('[data-undo]').onclick=undo;panel.querySelector('[data-redo]').onclick=redo;panel.querySelector('[data-reset]').onclick=resetSelected;panel.querySelector('[data-copy]').onclick=copyChanges;panel.querySelector('[data-import]').onclick=importChanges;}
 function activateInspectorTab(tab){if(!panel||isMobileOverview())return;panel.querySelectorAll('[data-tab]').forEach(button=>button.classList.toggle('is-active',button.dataset.tab===tab));panel.querySelectorAll('[data-pane]').forEach(pane=>{pane.hidden=pane.dataset.pane!==tab;});}function updateContainerInfo(){if(!panel||!selected)return;const parent=selected.parentElement;const name=parent?(parent.tagName.toLowerCase()+(parent.id?' #'+parent.id:'')+(parent.classList.length?' .'+[...parent.classList].slice(0,2).join('.'):'') ):'Sem container pai';const target=panel.querySelector('[data-parent-name]');if(target)target.textContent=name;const button=panel.querySelector('[data-select-parent]');if(button)button.disabled=!parent||parent===document.body||parent===document.documentElement;}function renderHierarchy(){if(!panel||!selected||isMobileOverview())return;const tree=panel.querySelector('[data-hierarchy-tree]');if(!tree)return;tree.replaceChildren();const chain=[];let node=selected;while(node&&node!==document.body&&node!==document.documentElement){chain.unshift(node);node=node.parentElement;}const addNode=(el,depth)=>{const button=document.createElement('button');button.type='button';button.className='dev-inspector-tree-node';button.style.setProperty('--tree-depth',String(depth));button.textContent=el.tagName.toLowerCase()+(el.id?' #'+el.id:'')+(el.classList.length?' .'+[...el.classList].slice(0,2).join('.'):'');button.classList.toggle('is-selected',el===selected);button.title=button.textContent;button.onclick=()=>select(el);tree.append(button);};chain.forEach((el,index)=>addNode(el,index));const children=[...selected.children].filter(el=>!el.matches('#developerInspectorPanel,#developerInspectorPanelRestore,#developerInspectorFloatingToggle,#developerInspectorHighlight,.dev-inspector-smart-guide'));children.slice(0,30).forEach(el=>addNode(el,chain.length));if(children.length>30){const more=document.createElement('small');more.textContent='Mais '+(children.length-30)+' elementos ocultos';tree.append(more);}}function moveHighlight(){if(!selected||!highlight)return;const r=selected.getBoundingClientRect();Object.assign(highlight.style,{top:(r.top+scrollY)+'px',left:(r.left+scrollX)+'px',width:r.width+'px',height:r.height+'px',boxShadow:isolationActive?'0 0 0 9999px rgba(0,0,0,.62)':'0 0 0 9999px rgba(37,133,255,.07)'});highlight.hidden=false;}
 function isolationGuard(e){if(!isolationActive)return;const t=e.target;if(panel?.contains(t)||panelToggle?.contains(t)||floatingToggle.contains(t)||start.contains(t)||visibilityToggle.contains(t)||selected?.contains(t))return;e.preventDefault();e.stopPropagation();e.stopImmediatePropagation();}
 function isolationScrollGuard(e){if(!isolationActive)return;if(panel?.contains(e.target))return;e.preventDefault();e.stopPropagation();}
 function setIsolation(enabled){if(!selected||!highlight)return;isolationActive=!!enabled;if(isolationActive){isolationOverflow={html:document.documentElement.style.overflow,body:document.body.style.overflow,overscroll:document.documentElement.style.overscrollBehavior};document.documentElement.style.overflow='hidden';document.body.style.overflow='hidden';document.documentElement.style.overscrollBehavior='none';['pointerdown','click','dblclick','contextmenu'].forEach(type=>document.addEventListener(type,isolationGuard,true));document.addEventListener('wheel',isolationScrollGuard,{capture:true,passive:false});document.addEventListener('touchmove',isolationScrollGuard,{capture:true,passive:false});}else{['pointerdown','click','dblclick','contextmenu'].forEach(type=>document.removeEventListener(type,isolationGuard,true));document.removeEventListener('wheel',isolationScrollGuard,true);document.removeEventListener('touchmove',isolationScrollGuard,true);if(isolationOverflow){document.documentElement.style.overflow=isolationOverflow.html;document.body.style.overflow=isolationOverflow.body;document.documentElement.style.overscrollBehavior=isolationOverflow.overscroll;isolationOverflow=null;}}const b=panel?.querySelector('[data-isolate]');if(b){b.textContent=isolationActive?'◎':'◎';b.setAttribute('aria-label',isolationActive?'Sair do isolamento':'Isolar elemento');b.title=isolationActive?'Sair do isolamento':'Isolar elemento';b.classList.toggle('is-active',isolationActive);}moveHighlight();}
 function select(el){if(!el||el===document.body||el===document.documentElement||panel?.contains(el)||el===highlight)return;if(selected)discard();selected=el;changed.clear();originalStyle=el.getAttribute('style')||'';const c=getComputedStyle(el),r=el.getBoundingClientRect();const mobileLimit=Math.max(1,document.documentElement.clientWidth);draft={width:Math.round(isMobileOverview()?Math.min(r.width,mobileLimit):r.width),maxWidth:Math.round(isMobileOverview()?Math.min(parseFloat(c.maxWidth)||r.width,mobileLimit):(parseFloat(c.maxWidth)||r.width)),height:Math.round(r.height),borderRadius:parseFloat(c.borderRadius)||0,borderWidth:parseFloat(c.borderTopWidth)||0,gap:parseFloat(c.gap)||0,textAlign:c.textAlign};ensure();panel.hidden=false;panelToggle.hidden=true;panel.querySelector('#devInspectorTarget').textContent=el.tagName.toLowerCase()+(el.id?' #'+el.id:'')+(el.classList.length?' .'+[...el.classList].slice(0,2).join('.'):'');const fields=panel.querySelector('#devInspectorFields');fields.replaceChildren();let groups={};if(!isMobileOverview()){['layout','text','appearance'].forEach(name=>{const group=document.createElement('div');group.className='dev-inspector-property-group';group.dataset.pane=name;group.hidden=name!=='layout';fields.appendChild(group);groups[name]=group;});}Object.entries(props).forEach(([key,cfg])=>{const label=document.createElement('label');label.className='dev-inspector-field';const name=document.createElement('span');name.textContent=cfg[0];const input=document.createElement('input');input.type=cfg[1]==='text'?'text':cfg[1];input.value=draft[key]??'';if(input.type==='number'){input.min=0;input.max=isMobileOverview()&&(key==='width'||key==='maxWidth')?Math.max(1,document.documentElement.clientWidth):key==='fontSize'?64:key==='height'?1600:key==='opacity'?100:key==='fontWeight'?900:1600;input.step=key==='opacity'?1:key==='fontWeight'?100:0.5;}input.placeholder=key==='boxShadow'?'ex.: 0 4px 16px rgba(0,0,0,.15)':'';input.oninput=()=>{let v=input.type==='color'||cfg[1]==='text'?input.value:Number(input.value);if(cfg[1]==='text'&&key==='textAlign'&&!['left','right','center','justify','start','end'].includes(v))return;if(cfg[1]==='text'&&key==='boxShadow'&&!/^[\w\s#(),.%+-]*$/.test(v))return;if(input.type==='number')v=Math.max(0,Math.min(Number(input.max),Number(v)||0));if(isMobileOverview()&&(key==='width'||key==='maxWidth')){v=Math.min(v,Math.max(1,document.documentElement.clientWidth));input.value=String(v);}draft[key]=v;changed.add(key);const cssValue=key==='opacity'?String(v/100):(cfg[1]==='number'&&key!=='fontWeight'?v+'px':String(v));selected.style.setProperty(cfg[2],cssValue);moveHighlight();};label.append(name,input);const category=['width','maxWidth','height','gap'].includes(key)?'layout':['textAlign'].includes(key)?'text':'appearance';if(!isMobileOverview()){groups[category].append(label);}else{fields.append(label);}});if(!isMobileOverview()){renderHierarchy();updateContainerInfo();}moveHighlight();}
 let suppressInspectorClick=false;
 function inspectClick(e){if(suppressInspectorClick){suppressInspectorClick=false;e.preventDefault();e.stopPropagation();e.stopImmediatePropagation();return;}if(!active||panel?.contains(e.target)||panelToggle?.contains(e.target)||floatingToggle.contains(e.target)||start.contains(e.target)||visibilityToggle.contains(e.target)||e.target===highlight)return;e.preventDefault();e.stopPropagation();e.stopImmediatePropagation();select(e.target.closest('*'));}
 let drag=null,dropTarget=null,dropTargetOutline='';
 const guideX=document.createElement('div'),guideY=document.createElement('div');
 [guideX,guideY].forEach((line,i)=>{line.className='dev-inspector-smart-guide '+(i?'horizontal':'vertical');line.hidden=true;line.setAttribute('aria-hidden','true');document.body.appendChild(line);});
 function hideSmartGuides(){guideX.hidden=true;guideY.hidden=true;clearDropTarget();}
 function clearDropTarget(){if(dropTarget){dropTarget.style.outline=dropTargetOutline;dropTarget.style.outlineOffset='';dropTarget=null;dropTargetOutline='';}}
 function findDropContainer(x,y){let hit=document.elementFromPoint(x,y);if(!hit)return null;if(selected?.contains(hit))hit=selected.parentElement;for(let node=hit;node&&node!==document.body&&node!==document.documentElement;node=node.parentElement){if(!node||node===selected||selected?.contains(node)||node.closest('#developerInspectorPanel,#developerInspectorPanelRestore,#developerInspectorFloatingToggle,#developerInspectorHighlight,.dev-inspector-smart-guide'))continue;const display=getComputedStyle(node).display;if(node.children.length>0&&['block','flex','grid','inline-flex','inline-grid','flow-root'].includes(display))return node;}return document.querySelector('main.shell')||document.querySelector('.view.active');}
 function findSmartAlignment(rect){const tolerance=7,targets=[...document.body.querySelectorAll('body *')].filter(el=>el!==selected&&!selected.contains(el)&&!el.contains(selected)&&!el.closest('#developerInspectorPanel,#developerInspectorPanelRestore,#developerInspectorFloatingToggle,#developerInspectorHighlight,.dev-inspector-smart-guide')&&!el.closest('[hidden]'));let bestX=null,bestY=null;for(const el of targets){const r=el.getBoundingClientRect();if(r.width<2||r.height<2||r.bottom<0||r.top>innerHeight||r.right<0||r.left>innerWidth)continue;const xs=[r.left,(r.left+r.right)/2,r.right],ys=[r.top,(r.top+r.bottom)/2,r.bottom],ownX=[rect.left,(rect.left+rect.right)/2,rect.right],ownY=[rect.top,(rect.top+rect.bottom)/2,rect.bottom];for(const x of xs)for(const ox of ownX){const delta=x-ox;if(Math.abs(delta)<=tolerance&&(!bestX||Math.abs(delta)<Math.abs(bestX.delta)))bestX={delta,position:x};}for(const y of ys)for(const oy of ownY){const delta=y-oy;if(Math.abs(delta)<=tolerance&&(!bestY||Math.abs(delta)<Math.abs(bestY.delta)))bestY={delta,position:y};}}return{x:bestX,y:bestY};}
 function showSmartGuides(alignment){guideX.hidden=!alignment.x;guideY.hidden=!alignment.y;if(alignment.x)guideX.style.left=alignment.x.position+'px';if(alignment.y)guideY.style.top=alignment.y.position+'px';}
 function showDropTarget(target){if(target===dropTarget)return;clearDropTarget();if(!target)return;dropTarget=target;dropTargetOutline=target.style.outline;target.style.outline='2px dashed #19c7ff';target.style.outlineOffset='-3px';}
 document.addEventListener('pointerdown',e=>{if(!active||!selected||panel?.contains(e.target)||floatingToggle.contains(e.target)||start.contains(e.target)||visibilityToggle.contains(e.target)||!selected.contains(e.target))return;const t=getComputedStyle(selected).translate;const nums=t&&t!=='none'?t.match(/-?[\\d.]+/g):null;drag={id:e.pointerId,x:e.clientX,y:e.clientY,baseX:nums?Number(nums[0])||0:0,baseY:nums?Number(nums[1])||0:0};e.preventDefault();e.stopPropagation();},{capture:true});
 document.addEventListener('pointermove',e=>{if(!drag||e.pointerId!==drag.id)return;e.preventDefault();const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(Math.abs(dx)>3||Math.abs(dy)>3)suppressInspectorClick=true;let nextX=drag.baseX+dx,nextY=drag.baseY+dy;let rect=selected.getBoundingClientRect();const alignment=findSmartAlignment({left:rect.left+dx,top:rect.top+dy,right:rect.right+dx,bottom:rect.bottom+dy,width:rect.width,height:rect.height});if(alignment.x)nextX+=alignment.x.delta;if(alignment.y)nextY+=alignment.y.delta;if(isMobileOverview()){const limit=document.documentElement.clientWidth,height=window.innerHeight,availableX=Math.max(0,limit-rect.width),availableY=Math.max(0,height-rect.height),left=Math.max(0,Math.min(availableX,rect.left+nextX-drag.baseX)),top=Math.max(0,Math.min(availableY,rect.top+nextY-drag.baseY));nextX=drag.baseX+(left-rect.left);nextY=drag.baseY+(top-rect.top);}selected.style.translate=nextX+'px '+nextY+'px';const actual=selected.getBoundingClientRect();const actualAlignment=findSmartAlignment(actual);showSmartGuides(actualAlignment);showDropTarget(findDropContainer(e.clientX,e.clientY));changed.add('translate');moveHighlight();},{capture:true,passive:false});
 const finishDrag=e=>{if(drag&&e.pointerId===drag.id){const target=dropTarget,wasDragged=suppressInspectorClick;drag=null;clearDropTarget();hideSmartGuides();if(wasDragged&&target&&selected&&target!==selected.parentElement){const before=selected.getBoundingClientRect();target.appendChild(selected);const after=selected.getBoundingClientRect();const current=selected.style.translate&&selected.style.translate!=='none'?selected.style.translate.match(/-?[\\d.]+/g):null;const tx=current?Number(current[0])||0:0,ty=current?Number(current[1])||0:0;selected.style.translate=(tx+before.left-after.left)+'px '+(ty+before.top-after.top)+'px';changed.add('translate');draft.translate=selected.style.translate;renderHierarchy();updateContainerInfo();moveHighlight();status.textContent='Elemento movido para '+(target.id?'#'+target.id:target.tagName.toLowerCase())+'.';}}};
 document.addEventListener('pointerup',finishDrag,true);document.addEventListener('pointercancel',finishDrag,true);
 function begin(){active=true;start.textContent='Inspeção ativa · selecione um elemento';status.textContent='Toque ou clique no elemento que deseja editar.';document.addEventListener('click',inspectClick,true);document.body.classList.add('developer-inspection-active');syncFloating();}
 function stop(){hideSmartGuides();if(isolationActive)setIsolation(false);active=false;document.removeEventListener('click',inspectClick,true);document.body.classList.remove('developer-inspection-active');if(panel)panel.hidden=true;if(panelToggle)panelToggle.hidden=true;if(highlight)highlight.hidden=true;start.textContent='Iniciar inspeção';status.textContent='A inspeção está desligada.';syncFloating();}
 function discard(){hideSmartGuides();if(isolationActive)setIsolation(false);if(selected){if(originalStyle)selected.setAttribute('style',originalStyle);else selected.removeAttribute('style');}if(panel)panel.hidden=true;if(panelToggle)panelToggle.hidden=true;if(highlight)highlight.hidden=true;selected=null;}
 function save(){if(!selected)return;if(isolationActive)setIsolation(false);if(!changed.size){status.textContent='Nenhuma propriedade foi alterada.';discard();return;}const sel=selector(selected),styles={};changed.forEach(k=>{if(k==='translate'){styles.translate=selected.style.translate;return;}if(k==='boxSizing'){styles['box-sizing']=selected.style.boxSizing;return;}const cfg=props[k];if(cfg)styles[cfg[2]]=cfg[1]==='text'?draft[k]:draft[k]+'px';});saved[sel]={...(saved[sel]||{}),...styles};history=history.slice(0,historyIndex+1);history.push(JSON.stringify(saved));historyIndex=history.length-1;renderSaved();status.textContent='Alterações aplicadas nesta sessão. Preparando cópia automática…';copyChanges();toast('Alterações salvas e JSON copiado.');if(panel)panel.hidden=true;if(panelToggle)panelToggle.hidden=true;if(highlight)highlight.hidden=true;selected=null;changed.clear();}
 function undo(){if(historyIndex<=0){toast('Não há alterações para desfazer.');return;}historyIndex--;saved=JSON.parse(history[historyIndex]);persistHistory();toast('Última alteração desfeita.');}
 function redo(){if(historyIndex>=history.length-1){toast('Não há alterações para refazer.');return;}historyIndex++;saved=JSON.parse(history[historyIndex]);persistHistory();toast('Alteração refeita.');}
 function persistHistory(){renderSaved();}
 function resetSelected(){if(!selected){toast('Selecione um elemento primeiro.');return;}const sel=selector(selected);delete saved[sel];persistHistory();discard();toast('Estilos salvos desse elemento restaurados.');}
 function copyChanges(){const exportChanges=JSON.parse(JSON.stringify(saved));if(selected&&changed.size){const sel=selector(selected),styles={...(exportChanges[sel]||{})};changed.forEach(k=>{if(k==='translate'){styles.translate=selected.style.translate;return;}const cfg=props[k];if(cfg)styles[cfg[2]]=cfg[1]==='text'?String(draft[k]):String(draft[k])+'px';});exportChanges[sel]=styles;}const payload={app:'Gastos',format:1,profile:inspectorProfile,createdAt:new Date().toISOString(),screen:document.querySelector('[id^=view][data-active],.view.active')?.id||location.pathname,changes:exportChanges};const raw=JSON.stringify(payload,null,2);if(navigator.clipboard?.writeText){navigator.clipboard.writeText(raw).then(()=>{status.textContent='Alterações copiadas. Cole aqui na conversa para eu aplicar no aplicativo.';toast('Alterações copiadas para enviar ao ChatGPT.');}).catch(()=>{window.prompt('Copie as alterações abaixo:',raw);});}else window.prompt('Copie as alterações abaixo:',raw);}
 function importChanges(){const raw=window.prompt('Cole o JSON de alterações exportado anteriormente:');if(!raw)return;try{const data=JSON.parse(raw);if(data?.profile&&data.profile!==inspectorProfile){toast('Este JSON pertence ao perfil '+(data.profile==='mobile'?'mobile':'desktop')+'. Abra o mesmo perfil para importá-lo.',true);return;}const incoming=data?.changes;if(!incoming||typeof incoming!=='object'||Array.isArray(incoming))throw new Error('Formato inválido');Object.entries(incoming).forEach(([sel,styles])=>{if(typeof sel!=='string'||!styles||typeof styles!=='object'||Array.isArray(styles))throw new Error('Dados inválidos');Object.entries(styles).forEach(([prop,value])=>{if(!/^(width|max-width|height|border-radius|border-width|gap|text-align|translate|box-sizing)$/.test(prop)||typeof value!=='string'||/[<>;]/.test(value))throw new Error('Propriedade ou valor não permitido');});});saved={...saved,...incoming};history=history.slice(0,historyIndex+1);history.push(JSON.stringify(saved));historyIndex=history.length-1;persistHistory();toast('Alterações importadas neste aparelho.');}catch(e){toast('Arquivo de alterações inválido.',true);}}
 let floatingDrag=null,floatingWasDragged=false;
 floatingToggle.addEventListener('pointerdown',e=>{if(active||e.button!==0)return;const r=floatingToggle.getBoundingClientRect();floatingDrag={id:e.pointerId,x:e.clientX,y:e.clientY,left:r.left,top:r.top};floatingWasDragged=false;floatingToggle.setPointerCapture(e.pointerId);e.preventDefault();});
 floatingToggle.addEventListener('pointermove',e=>{if(!floatingDrag||e.pointerId!==floatingDrag.id)return;const dx=e.clientX-floatingDrag.x,dy=e.clientY-floatingDrag.y;if(Math.abs(dx)>3||Math.abs(dy)>3)floatingWasDragged=true;if(floatingWasDragged){const x=Math.max(0,Math.min(window.innerWidth-floatingToggle.offsetWidth,floatingDrag.left+dx));const y=Math.max(0,Math.min(window.innerHeight-floatingToggle.offsetHeight,floatingDrag.top+dy));floatingToggle.style.left=x+'px';floatingToggle.style.top=y+'px';floatingToggle.style.right='auto';floatingToggle.style.bottom='auto';}});
 const endFloatingDrag=e=>{if(floatingDrag&&e.pointerId===floatingDrag.id)floatingDrag=null;};
 floatingToggle.addEventListener('pointerup',endFloatingDrag);floatingToggle.addEventListener('pointercancel',endFloatingDrag);
 start.onclick=()=>active?stop():begin();
 floatingToggle.addEventListener('click',e=>{if(floatingWasDragged){floatingWasDragged=false;e.preventDefault();e.stopPropagation();return;}active?stop():begin();});
 visibilityToggle.addEventListener('click',()=>{floatingEnabled=!floatingEnabled;syncFloating();status.textContent=floatingEnabled?'Botão flutuante ativado nesta sessão.':'Botão flutuante ocultado nesta sessão.';});
 syncFloating();
 window.addEventListener('scroll',moveHighlight,{passive:true});window.addEventListener('resize',moveHighlight);
 const css=['@media(max-width:979px),(hover:none) and (pointer:coarse){.dev-inspector-tabs,.dev-inspector-hierarchy,.dev-inspector-container{display:none!important}.dev-inspector-workspace{display:block}.dev-inspector-fields{display:grid}}','@media(min-width:980px) and (hover:hover){#developerInspectorPanel{width:25vw;max-height:min(88vh,820px);padding:22px}.dev-inspector-workspace{display:grid;grid-template-columns:176px minmax(0,1fr);gap:20px;min-height:320px}.dev-inspector-tabs{display:flex;flex-direction:column;gap:6px;border-right:1px solid var(--sep);padding-right:10px}.dev-inspector-tabs button{min-height:38px;padding:8px 10px;text-align:left;border:1px solid transparent;border-radius:9px;background:transparent;color:var(--mut);font:inherit;font-size:12px;font-weight:650;cursor:pointer}.dev-inspector-tabs button.is-active{background:var(--fill);border-color:var(--sep);color:var(--ink)}.dev-inspector-tab-content{min-width:0}.dev-inspector-property-group[hidden],.dev-inspector-hierarchy[hidden],.dev-inspector-container[hidden]{display:none!important}.dev-inspector-property-group{display:grid;grid-template-columns:1fr 1fr;gap:10px}.dev-inspector-hierarchy>strong,.dev-inspector-container>strong{display:block;margin-bottom:6px;font-size:13px}.dev-inspector-hierarchy>p,.dev-inspector-container>p{margin:0 0 10px;color:var(--mut);font-size:11px}.dev-inspector-tree-node{display:block;width:100%;min-height:30px;margin:2px 0;padding:6px 7px 6px calc(7px + var(--tree-depth)*12px);overflow:hidden;text-align:left;text-overflow:ellipsis;white-space:nowrap;border:1px solid transparent;border-radius:7px;background:transparent;color:var(--ink);font:inherit;font-size:11px;cursor:pointer}.dev-inspector-tree-node.is-selected{background:var(--blue);color:white}.dev-inspector-tree-node:hover{background:var(--fill)}.dev-inspector-container button{min-height:34px;padding:7px 10px;border:1px solid var(--sep);border-radius:8px;background:var(--fill);color:var(--ink);font:inherit;font-size:11px}.dev-inspector-container button:disabled{opacity:.45;cursor:not-allowed}}','.dev-inspector-smart-guide{position:fixed;z-index:2147482999;pointer-events:none;background:#19c7ff;box-shadow:0 0 0 1px rgba(25,199,255,.22)}','.dev-inspector-smart-guide.vertical{top:0;bottom:0;width:1px}','.dev-inspector-smart-guide.horizontal{left:0;right:0;height:1px}','.dev-inspector-smart-guide[hidden]{display:none!important}','#developerInspectorPanel{position:fixed;z-index:2147483001;right:14px;bottom:14px;width:25vw;max-height:min(76vh,650px);overflow:auto;padding:15px;box-sizing:border-box;border:1px solid var(--sep);border-radius:18px;background:var(--card);color:var(--ink);box-shadow:0 16px 48px rgba(0,0,0,.3);font:inherit}','#developerInspectorPanel[hidden],#developerInspectorHighlight[hidden],#developerInspectorPanelRestore[hidden]{display:none!important}','#developerInspectorPanelRestore{position:fixed;z-index:2147483002;right:14px;bottom:14px;min-height:42px;padding:0 15px;border:1px solid var(--sep);border-radius:999px;background:var(--card);color:var(--ink);box-shadow:0 8px 26px rgba(0,0,0,.28);font:inherit;font-size:12px;font-weight:700;cursor:pointer}','.dev-inspector-resize{position:absolute;z-index:5;touch-action:none;user-select:none}.dev-inspector-resize-n{top:0;left:12px;right:12px;height:10px;cursor:ns-resize}.dev-inspector-resize-e{top:12px;right:0;bottom:12px;width:10px;cursor:ew-resize}.dev-inspector-resize-w{top:12px;left:0;bottom:12px;width:10px;cursor:ew-resize}.dev-inspector-resize-s{left:12px;right:12px;bottom:0;height:10px;cursor:ns-resize}.dev-inspector-resize-se{right:2px;bottom:2px;width:18px;height:18px;cursor:nwse-resize;background:linear-gradient(135deg,transparent 45%,var(--mut) 46%,var(--mut) 52%,transparent 53%,transparent 65%,var(--mut) 66%,var(--mut) 72%,transparent 73%)}','.dev-inspector-head,.dev-inspector-actions{display:flex;align-items:center;justify-content:space-between;gap:9px}','.dev-inspector-head{margin-bottom:10px;font-size:15px}','.dev-inspector-head-actions{display:flex;align-items:center;gap:6px}','.dev-inspector-head button{width:30px;height:30px;border-radius:9px;background:var(--fill);color:var(--ink);font-size:17px}','.dev-inspector-head button.is-active{background:var(--blue);color:white}','.dev-inspector-target{padding:9px 10px;margin-bottom:12px;border-radius:9px;background:var(--fill);font-size:12px;overflow-wrap:anywhere}','.dev-inspector-fields{display:grid;grid-template-columns:1fr 1fr;gap:10px}','.dev-inspector-field{display:grid;gap:5px;color:var(--mut);font-size:11px}','.dev-inspector-field input{box-sizing:border-box;width:100%;min-width:0;height:37px;padding:5px 8px;border:1px solid var(--sep);border-radius:8px;background:var(--fill);color:var(--ink);font:inherit;font-size:13px}','.dev-inspector-field input[type=color]{padding:3px}','.dev-inspector-actions{margin-top:14px}','.dev-inspector-tools{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-top:9px}','.dev-inspector-tools button{min-height:35px;padding:7px 8px;border:1px solid var(--sep);border-radius:9px;background:var(--fill);color:var(--ink);font-size:11px;font-weight:650}','.dev-inspector-actions button,.dev-inspector-stop{min-height:38px;padding:8px 11px;border:1px solid var(--sep);border-radius:9px;background:var(--fill);color:var(--ink);font-size:12px;font-weight:650}','.dev-inspector-actions [data-save]{background:var(--blue);border-color:var(--blue);color:white}','.dev-inspector-stop{width:100%;margin-top:9px}','#developerInspectorHighlight{position:absolute;z-index:2147483000;pointer-events:none;border:2px solid #2585ff;border-radius:4px;box-shadow:0 0 0 9999px rgba(37,133,255,.07)}','.dev-inspector-element-resize{position:absolute;z-index:2;width:10px;height:10px;border:1px solid #fff;border-radius:3px;background:#2585ff;pointer-events:auto;touch-action:none;box-shadow:0 0 0 1px #1767cb}.dev-inspector-element-resize-n{left:50%;top:-5px;transform:translateX(-50%);cursor:ns-resize}.dev-inspector-element-resize-s{left:50%;bottom:-5px;transform:translateX(-50%);cursor:ns-resize}.dev-inspector-element-resize-e{right:-5px;top:50%;transform:translateY(-50%);cursor:ew-resize}.dev-inspector-element-resize-w{left:-5px;top:50%;transform:translateY(-50%);cursor:ew-resize}.dev-inspector-element-resize-ne{right:-5px;top:-5px;cursor:nesw-resize}.dev-inspector-element-resize-nw{left:-5px;top:-5px;cursor:nwse-resize}.dev-inspector-element-resize-se{right:-5px;bottom:-5px;cursor:nwse-resize}.dev-inspector-element-resize-sw{left:-5px;bottom:-5px;cursor:nesw-resize}','@media(max-width:979px),(hover:none) and (pointer:coarse){.dev-inspector-element-resize{display:none!important}}','body.developer-inspection-active{cursor:crosshair!important}','.developer-icon{background:#5265bd}','#developerInspectorFloatingToggle{position:fixed;z-index:2147483003;left:14px;bottom:18px;min-height:44px;padding:0 16px;border:1px solid rgba(255,255,255,.2);border-radius:999px;background:var(--blue);color:#fff;box-shadow:0 8px 26px rgba(0,0,0,.28);font:inherit;font-size:13px;font-weight:700;cursor:pointer}','#developerInspectorFloatingToggle[hidden]{display:none!important}','#developerInspectorVisibilityToggle{display:block;width:100%;min-height:40px;margin-top:9px;padding:9px 12px;border:1px solid var(--sep);border-radius:10px;background:var(--fill);color:var(--ink);font:inherit;font-size:13px;font-weight:650}','@media(max-width:979px),(hover:none) and (pointer:coarse){.dev-inspector-resize{display:none!important}}','@media(max-width:520px){#developerInspectorPanel{right:8px;bottom:8px;width:calc(100vw - 16px);max-height:65vh}#developerInspectorPanelRestore{right:10px;bottom:10px}.dev-inspector-fields{gap:8px}#developerInspectorFloatingToggle{left:10px;top:calc(10px + env(safe-area-inset-top));bottom:auto;min-height:42px;padding:0 14px}}'].join('\n');
 const style=document.createElement('style');style.textContent=css;document.head.appendChild(style);
};


/* Implementação própria da interface desktop: formulários, telas, eventos e apresentação. */
/* privacidade */
function syncPrivacyHistoryTitles() {
  document.querySelectorAll('#monthlyHistory .history-month, #mobile-monthlyHistory .history-month').forEach((el) => {
    if (privacyMode) {
      if (el.hasAttribute('title')) {
        el.dataset.privacyTitle = el.getAttribute('title');
        el.removeAttribute('title');
      }
    } else if (el.dataset.privacyTitle) {
      el.setAttribute('title', el.dataset.privacyTitle);
      delete el.dataset.privacyTitle;
    }
  });
}

function setPrivacyMode(hidden, persist = true) {
  privacyMode = !!hidden;
  document.body.classList.toggle('privacy-mode', privacyMode);
  const button = $('privacyToggle');
  if (button) {
    button.classList.toggle('active', privacyMode);
    button.setAttribute('aria-pressed', String(privacyMode));
    button.setAttribute('aria-label', privacyMode ? 'Mostrar saldos e gastos' : 'Ocultar saldos e gastos');
    button.title = privacyMode ? 'Mostrar saldos e gastos' : 'Ocultar saldos e gastos';
  }
  syncPrivacyHistoryTitles();
  if (persist) {
    try {
      localStorage.setItem(PRIVACY_STORAGE_KEY, privacyMode ? '1' : '0');
    } catch (_) {}
  }
}



/* relatório semanal visual */
function formatWeeklyReportDate(value, emptyLabel = 'Ainda não configurada') {
  if (!value) return emptyLabel;
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function renderWeeklyReportSettings() {
  if (!weeklyReportSettings) return;
  if ($('weeklyReportEmail')) $('weeklyReportEmail').value = weeklyReportSettings.email || '';
  if ($('weeklyReportDay')) $('weeklyReportDay').value = String(weeklyReportSettings.day ?? '0');
  if ($('weeklyReportTime')) $('weeklyReportTime').value = weeklyReportSettings.time || '20:00';
  if ($('weeklyReportPeriod')) $('weeklyReportPeriod').value = weeklyReportSettings.period || 'previous_week';
  if ($('weeklyReportEnabled')) $('weeklyReportEnabled').checked = weeklyReportSettings.enabled === true;
  if ($('weeklyReportStatus')) {
    $('weeklyReportStatus').textContent = weeklyReportSettings.enabled ? 'Preferência local salva' : 'Desativada neste aparelho';
  }
  if ($('weeklyReportConnection')) {
    $('weeklyReportConnection').textContent = 'Serviço de e-mail não conectado';
  }
  if ($('weeklyReportService')) $('weeklyReportService').textContent = 'Aguardando integração';
  if ($('weeklyReportInstallId')) {
    $('weeklyReportInstallId').textContent = weeklyReportSettings.installationId || 'Ainda não cadastrado';
  }
  if ($('weeklyReportTimezone')) $('weeklyReportTimezone').textContent = weeklyReportSettings.timezone || 'Fuso local';
  if ($('weeklyReportUpdatedAt')) {
    $('weeklyReportUpdatedAt').textContent = formatWeeklyReportDate(weeklyReportSettings.updatedAt);
  }
  if ($('weeklyReportLastSent')) {
    $('weeklyReportLastSent').textContent = formatWeeklyReportDate(weeklyReportSettings.lastSentAt, 'Ainda não enviado');
  }

  const history = $('weeklyReportHistory');
  if (!history) return;
  history.replaceChildren();
  if (!weeklyReportSettings.history.length) {
    const empty = document.createElement('p');
    empty.className = 'weekly-report-note';
    empty.textContent = 'Nenhuma atividade registrada.';
    history.appendChild(empty);
  } else {
    weeklyReportSettings.history.slice(0, 10).forEach((item) => {
      const row = document.createElement('div');
      row.className = 'weekly-report-history-item';
      const label = document.createElement('span');
      label.textContent = item.label || 'Configuração atualizada';
      const date = document.createElement('time');
      date.textContent = formatWeeklyReportDate(item.at);
      row.append(label, date);
      history.appendChild(row);
    });
  }
}


/* aparência e acessibilidade */
function applyScreenSettings() {
  const r = document.documentElement;
  r.dataset.screenFont = appSettings.screenFont || 'normal';
  r.dataset.screenDensity = appSettings.screenDensity || 'normal';
  r.classList.toggle('screen-bold', !!appSettings.screenBold);
  r.classList.toggle('screen-high-contrast', !!appSettings.screenContrast);
  r.classList.toggle('screen-reduce-motion', !!appSettings.screenReduceMotion);
}

function applyAppearance() {
  const root = document.documentElement;
  root.dataset.theme = appSettings.appearance === 'system' ? 'system' : appSettings.appearance;
  const manualLight = document.getElementById('manualLightTheme');
  if (manualLight) manualLight.disabled = appSettings.appearance !== 'light';
  root.style.colorScheme = appSettings.appearance === 'system' ? '' : appSettings.appearance;
}



/* lembrete visual */
function showPendingReminder(){
 if(!appSettings.pendingReminder)return;
 const currentEntries=entries.filter(x=>x.mes===month);
 const expenses=currentEntries.filter(x=>x.tipo!=='Entrada');
 const incomes=currentEntries.filter(x=>x.tipo==='Entrada');
 const pendingExpenses=expenses.filter(x=>!x.pago);
 const pendingIncomes=incomes.filter(x=>!x.pago);
 if(!pendingExpenses.length&&!pendingIncomes.length)return;

 const totalPending=sum(pendingExpenses);
 const totalToReceive=sum(pendingIncomes);
 const paidExpenses=sum(expenses.filter(x=>x.pago));
 const receivedIncome=sum(incomes.filter(x=>x.pago));
 const totalIncome=sum(incomes);
 const totalExpenses=sum(expenses);
 const balance=totalIncome-totalExpenses;
 const el=$('toast');
 el.replaceChildren();
 el.className='toast summary-toast show';
 el.setAttribute('aria-label','Resumo financeiro do mês');

 const heading=document.createElement('div');
 heading.className='summary-toast-heading';
 const title=document.createElement('strong');
 title.textContent='Resumo do mês';
 const period=document.createElement('span');
 period.textContent=monthLabel(month);
 heading.append(title,period);

 const main=document.createElement('div');
 main.className='summary-toast-total';
 const mainLabel=document.createElement('span');
 mainLabel.textContent='Total pendente';
 const mainValue=document.createElement('strong');
 mainValue.textContent=money(totalPending);
 main.append(mainLabel,mainValue);

 const grid=document.createElement('div');
 grid.className='summary-toast-grid';
 const addMetric=(label,value,detail,tone)=>{
  const item=document.createElement('div');
  item.className='summary-toast-metric '+tone;
  const name=document.createElement('span');name.textContent=label;
  const amount=document.createElement('strong');amount.textContent=value;
  const note=document.createElement('small');note.textContent=detail;
  item.append(name,amount,note);grid.append(item);
 };
 addMetric('A pagar',money(totalPending),pendingExpenses.length+' despesas','pending');
 addMetric('A receber',money(totalToReceive),pendingIncomes.length+' entradas','incoming');
 addMetric('Já pago',money(paidExpenses),'Despesas quitadas','paid');
 addMetric('Recebido',money(receivedIncome),'Entradas recebidas','received');

 const footer=document.createElement('div');
 footer.className='summary-toast-balance';
 const balanceLabel=document.createElement('span');balanceLabel.textContent='Saldo do mês';
 const balanceValue=document.createElement('strong');balanceValue.textContent=money(balance);
 if(balance<0)balanceValue.classList.add('negative');
 footer.append(balanceLabel,balanceValue);

 const dismiss=document.createElement('button');
 dismiss.type='button';dismiss.className='summary-toast-close';
 dismiss.setAttribute('aria-label','Dispensar resumo');dismiss.textContent='×';
 dismiss.addEventListener('click',()=>{clearTimeout(summaryToastTimer);el.classList.remove('show');setTimeout(()=>{el.className='toast';},280);});
 el.append(dismiss,heading,main,grid,footer);
 clearTimeout(summaryToastTimer);
 let summaryRemaining=8500;
 let summaryStartedAt=Date.now();
 let summaryTouchX=0,summaryTouchY=0,summaryHolding=false;
 const scheduleSummaryDismiss=()=>{
  clearTimeout(summaryToastTimer);
  summaryStartedAt=Date.now();
  summaryToastTimer=setTimeout(()=>dismissSummaryToast(),summaryRemaining);
 };
 const dismissSummaryToast=(direction='')=>{
  clearTimeout(summaryToastTimer);
  el.classList.remove('swipe-left','swipe-right');
  if(direction)el.classList.add(direction==='left'?'swipe-left':'swipe-right');
  else el.classList.remove('show');
  setTimeout(()=>{el.className='toast';},280);
 };
 scheduleSummaryDismiss();

 // Pressionar e segurar pausa o desaparecimento para permitir a leitura.
 el.ontouchstart=event=>{
  const touch=event.changedTouches[0];
  summaryTouchX=touch.clientX;summaryTouchY=touch.clientY;
  summaryHolding=true;
  summaryRemaining=Math.max(0,summaryRemaining-(Date.now()-summaryStartedAt));
  clearTimeout(summaryToastTimer);
 };
 el.ontouchend=event=>{
  const touch=event.changedTouches[0];
  const dx=touch.clientX-summaryTouchX,dy=touch.clientY-summaryTouchY;
  summaryHolding=false;
  if(Math.abs(dx)>55&&Math.abs(dx)>Math.abs(dy)*1.15){
   dismissSummaryToast(dx<0?'left':'right');
   return;
  }
  scheduleSummaryDismiss();
 };
 el.ontouchcancel=()=>{
  if(summaryHolding){summaryHolding=false;scheduleSummaryDismiss();}
 };
}



/* banner */
function showBanner(t,cfg){
 const b=$('banner');
 b.hidden=!t;
 b.innerHTML=safe(t)+(cfg?'<button type="button" id="cfgBtn">Configurar conexão</button>':'');
}

$('banner').addEventListener('click',e=>{
 if(e.target.id==='cfgBtn'){
  switchView('connection');
  $('apiUrl').focus();
 }
});



/* render entradas */
function renderIncomeView(monthEntries){
 const all=monthEntries.filter(x=>x.tipo==='Entrada');
 const visibleRows=visibleIncome(all).slice().reverse().sort((a,b)=>{
  const ai=decodeCategory(a.categoria).important?1:0;
  const bi=decodeCategory(b.categoria).important?1:0;
  return bi-ai;
 });
 $('incomeMonthTotal').textContent=money(sum(all));
 $('incomeMonthCount').textContent=all.length+' '+(all.length===1?'lançamento':'lançamentos');
 $('incomeReceivedTotal').textContent=money(sum(all.filter(x=>x.pago)));
 $('incomePendingTotal').textContent=money(sum(all.filter(x=>!x.pago)));
 const expenses=monthEntries.filter(x=>x.tipo!=='Entrada');
 const availableAfterPaid=sum(all.filter(x=>x.pago))-sum(expenses.filter(x=>x.pago));
 $('incomeForecastAvailable').textContent=money(availableAfterPaid);
 $('incomeVisibleCount').textContent=visibleRows.length;
 $('incomeVisibleLabel').textContent=$('incomeSearch').value.trim()?'resultados encontrados':'entradas exibidas';
 $('incomeVisibleTotal').textContent=money(sum(visibleRows));

 if(!visibleRows.length){
  let message;
  if(!api())message='Configure a conexão com a planilha para carregar as entradas.';
  else if(!all.length)message=monthExists?'Nenhuma entrada cadastrada neste mês.':'Este mês ainda não existe na planilha.';
  else message='Nenhuma entrada corresponde à busca ou ao filtro selecionado.';
  $('incomeList').innerHTML='<li class="empty">'+safe(message)+'<small>Use “Nova entrada” para cadastrar um recebimento.</small></li>';
  return;
 }
 $('incomeList').innerHTML=visibleRows.map(x=>{
  const c=decodeCategory(x.categoria);
  const important=c.important;
  const sub='Entrada · '+(x.pago?'recebida':'a receber');
  return `<li class="row${x.pago?' done':''}${important?' important':''}" data-id="${safe(x.id)}">
   <button type="button" class="check${x.pago?' on':''}" aria-label="${x.pago?'Marcar como pendente':'Marcar como recebida'}"></button>
   <div class="main">
    <div class="t">${safe(c.description||'Sem descrição')}${important?'<span class="important-star" title="Importante">★</span>':''}</div>
    <div class="s">${safe(sub)}</div>
   </div>
   <span class="desktop-status">${x.pago?'Recebida':'A receber'}</span>
   <div class="amt pos">+ ${money(x.valor)}</div>
  </li>`;
 }).join('');
}



/* renderização compartilhada */
function renderCategoryBreakdown(expenses){
 const totals=new Map();
 expenses.forEach(item=>{
  const info=decodeCategory(item.categoria);
  const category=info.category||inferExpenseCategory(info.description)||'Sem categoria';
  totals.set(category,(totals.get(category)||0)+Math.max(0,Number(item.valor)||0));
 });
 const rows=[...totals.entries()].filter(([,value])=>value>0).sort((a,b)=>b[1]-a[1]);
 const total=rows.reduce((sum,row)=>sum+row[1],0);
 $('categoryDonutTotal').textContent=money(total);
 $('categoryBreakdownCount').textContent=rows.length+' '+(rows.length===1?'categoria':'categorias');
 if(!rows.length||!total){
  $('categoryDonut').style.background='conic-gradient(#34465b 0deg 360deg)';
  $('categoryLegend').innerHTML='<div class="category-breakdown-empty">Nenhuma despesa neste mês.</div>';
  return;
 }
 const palette=['#55b7ff','#5ce0ad','#f6bd60','#b69cff','#ff8c9b','#55d6d0','#f08b4e','#8ca4bd','#e4d36b','#d58acb','#80c78a','#7c91f5','#d6a47a','#a7b0bd'];
 let cursor=0;
 const segments=rows.map(([category,value],index)=>{
  const start=cursor;
  cursor+=value/total*360;
  return {category,value,start,end:cursor,color:palette[index%palette.length],percent:value/total*100};
 });
 $('categoryDonut').style.background='conic-gradient('+segments.map(x=>x.color+' '+x.start.toFixed(2)+'deg '+x.end.toFixed(2)+'deg').join(',')+')';
 $('categoryDonut').setAttribute('aria-label','Despesas por categoria: '+segments.map(x=>x.category+' '+x.percent.toFixed(1).replace('.',',')+' por cento').join('; '));
 $('categoryLegend').innerHTML=segments.map(item=>'<div class="category-legend-item"><i class="category-legend-dot" style="background:'+item.color+'"></i><span class="category-legend-name" title="'+safe(item.category)+'">'+safe(EXPENSE_CATEGORY_META[item.category]?.label||item.category)+'</span><strong class="category-legend-value">'+money(item.value)+'<span class="category-legend-percent">'+item.percent.toFixed(0)+'%</span></strong></div>').join('');
}

function renderAnalytics(monthEntries){
 $('analyticsMonthLabel').textContent=monthLabel(month);
 const expenses=monthEntries.filter(x=>x.tipo!=='Entrada');
 const incomes=monthEntries.filter(x=>x.tipo==='Entrada');
 const expenseTotal=sum(expenses);
 renderCategoryBreakdown(expenses);
 const incomeTotal=sum(incomes);
 const paid=expenses.filter(x=>x.pago);
 const pending=expenses.filter(x=>!x.pago);
 const paidTotal=sum(paid);
 const pendingTotal=sum(pending);
 const pct=expenseTotal>0?Math.round(paidTotal/expenseTotal*100):0;
 const importantCount=monthEntries.filter(x=>decodeCategory(x.categoria).important).length;
 const receivedIncome=sum(incomes.filter(x=>x.pago));
 const availableAfterPaid=receivedIncome-paidTotal;
 const projectedBalance=incomeTotal-expenseTotal;
 $('forecastAvailable').textContent=money(availableAfterPaid);
 $('forecastPending').textContent=money(pendingTotal);
 $('forecastFinal').textContent=money(projectedBalance);
 $('forecastFinal').className=projectedBalance<0?'negative-value':'positive-value';

 const budget=getMonthlyBudget(month);
 if(document.activeElement!==$('budgetInput'))$('budgetInput').value=budget>0?budget:'';
 const budgetPct=budget>0?expenseTotal/budget*100:0;
 $('budgetProgress').style.width=Math.min(100,budgetPct)+'%';
 $('budgetProgress').className=budgetPct>100?'over-budget':'';
 if(budget>0){
  const remaining=budget-expenseTotal;
  $('budgetFeedback').textContent=remaining>=0
   ?'Restam '+money(remaining)+' da sua meta ('+Math.min(100,Math.round(budgetPct))+'% utilizado).'
   :'Você ultrapassou a meta em '+money(Math.abs(remaining))+'.';
  $('budgetFeedback').className='budget-feedback '+(remaining>=0?'within-budget':'over-budget-text');
 }else{
  $('budgetFeedback').textContent='Defina uma meta para acompanhar seus gastos.';
  $('budgetFeedback').className='budget-feedback';
 }

 const previousKey=monthOffset(month,-1);
 const previousRows=analyticsHistory.get(previousKey);
 $('previousMonthName').textContent=monthShort(previousKey).toUpperCase()+' '+previousKey.slice(0,4);
 $('currentMonthExpense').textContent=money(expenseTotal);
 if(Array.isArray(previousRows)){
  const previousExpense=sum(previousRows.filter(x=>x.tipo!=='Entrada'));
  $('previousMonthExpense').textContent=money(previousExpense);
  if(previousExpense>0){
   const change=(expenseTotal-previousExpense)/previousExpense*100;
   const rounded=Math.abs(change).toFixed(1).replace('.',',');
   $('expenseChange').textContent=(change>0?'+':'')+rounded+'%';
   $('expenseChange').className=change>0?'change-up':(change<0?'change-down':'change-neutral');
   $('expenseChangeLabel').textContent=change>0?'Despesas aumentaram':(change<0?'Despesas diminuíram':'Despesas sem alteração');
   $('previousMonthNote').textContent=change>0?'Você gastou mais que no mês anterior.':(change<0?'Você gastou menos que no mês anterior.':'Você gastou o mesmo que no mês anterior.');
  }else{
   $('expenseChange').textContent='—';
   $('expenseChange').className='change-neutral';
   $('expenseChangeLabel').textContent='Sem base de comparação';
   $('previousMonthNote').textContent=expenseTotal>0?'Não houve despesas no mês anterior.':'Nenhuma despesa nos dois meses.';
  }
 }else{
  $('previousMonthExpense').textContent='Indisponível';
  $('expenseChange').textContent='—';
  $('expenseChange').className='change-neutral';
  $('expenseChangeLabel').textContent='Histórico não carregado';
  $('previousMonthNote').textContent='Não foi possível consultar o mês anterior.';
 }

 const top=expenses.slice().sort((a,b)=>Number(b.valor||0)-Number(a.valor||0)).slice(0,5);
 const maxTop=top.length?Math.max(...top.map(x=>Number(x.valor||0))):0;
 $('expenseRanking').innerHTML=top.length?top.map((item,index)=>{
  const info=decodeCategory(item.categoria);
  const width=maxTop?Number(item.valor||0)/maxTop*100:0;
  return `<div class="ranking-item">
   <div class="ranking-item-top"><span class="ranking-position">${index+1}</span><span class="ranking-name" title="${safe(info.description)}">${safe(info.description||'Sem descrição')}${info.important?' <b class="ranking-star">★</b>':''}</span><strong>${money(item.valor)}</strong></div>
   <div class="ranking-track"><span style="width:${width.toFixed(1)}%"></span></div>
  </div>`;
 }).join(''):'<div class="analytics-empty">Nenhuma despesa neste mês.</div>';

 $('paidPercent').textContent=pct+'%';
 $('paidProgress').style.width=pct+'%';
 $('paidAmount').textContent=money(paidTotal);
 $('pendingAmount').textContent=money(pendingTotal);
 $('compareIncome').textContent=money(incomeTotal);
 $('compareExpense').textContent=money(expenseTotal);
 const compareMax=Math.max(incomeTotal,expenseTotal,1);
 $('compareIncomeBar').style.width=(incomeTotal/compareMax*100)+'%';
 $('compareExpenseBar').style.width=(expenseTotal/compareMax*100)+'%';
 $('indicatorExpenses').textContent=expenses.length;
 $('indicatorPending').textContent=pending.length;
 $('indicatorImportant').textContent=importantCount;
 $('indicatorIncome').textContent=incomes.length;

 const historyKeys=Array.from({length:6},(_,i)=>monthOffset(month,i-5));
 const historyRows=historyKeys.map(key=>{
  const rows=key===month?monthEntries:analyticsHistory.get(key);
  const available=Array.isArray(rows);
  return {key,available,income:available?sum(rows.filter(x=>x.tipo==='Entrada')):0,expense:available?sum(rows.filter(x=>x.tipo!=='Entrada')):0};
 });
 const maxHistory=Math.max(1,...historyRows.flatMap(x=>[x.income,x.expense]));
 $('monthlyHistory').innerHTML=historyRows.map(item=>{
  const ih=item.available?Math.max(item.income?4:0,item.income/maxHistory*100):0;
  const eh=item.available?Math.max(item.expense?4:0,item.expense/maxHistory*100):0;
  return `<div class="history-month${item.key===month?' current':''}" title="${monthLabel(item.key)} · Entradas: ${money(item.income)} · Despesas: ${money(item.expense)}">
   <div class="history-bars"><span class="history-bar income" style="height:${ih.toFixed(1)}%"></span><span class="history-bar expense" style="height:${eh.toFixed(1)}%"></span></div>
   <small>${safe(monthShort(item.key))}</small>
  </div>`;
 }).join('');
 $('monthlyHistory').setAttribute('aria-label',historyRows.some(x=>!x.available)?'Histórico parcial; meses anteriores estão sendo carregados':'Evolução de entradas e despesas dos últimos seis meses');
 syncPrivacyHistoryTitles();
}

function renderCategoryFilterOptions(expenses){
 const available=new Set();
 expenses.forEach(item=>{
  const info=decodeCategory(item.categoria);
  available.add(info.category||inferExpenseCategory(info.description)||'Sem categoria');
 });
 const order=Object.keys(EXPENSE_CATEGORY_META).filter(key=>available.has(key));
 if(available.has('Sem categoria'))order.push('Sem categoria');
 const button=(key,label)=>'<button type="button" class="advanced-filter-chip'+(selectedCategoryFilters.has(key)?' active':'')+'" data-category-filter="'+safe(key)+'" aria-pressed="'+selectedCategoryFilters.has(key)+'">'+safe(label)+'</button>';
 $('categoryFilters').innerHTML=button('all','Todas as categorias')+order.map(key=>button(key,key==='Sem categoria'?key:(EXPENSE_CATEGORY_META[key]?.label||key))).join('');
 $('categoryFilters').querySelector('[data-category-filter="all"]').classList.toggle('active',selectedCategoryFilters.size===0);
}

function render(){
 document.querySelectorAll('.monthLabel').forEach(el=>el.textContent=monthLabel(month));

 const me=entries.filter(x=>x.mes===month);
 const inc=sum(me.filter(x=>x.tipo==='Entrada'));
 const outs=me.filter(x=>x.tipo!=='Entrada');
 renderCategoryFilterOptions(outs);
 const exp=sum(outs);
 const due=sum(outs.filter(x=>!x.pago));
 const balance=inc-exp;

 $('balance').textContent=money(balance);
 $('balance').className=balance<0?'neg':'';
 $('balanceCaption').textContent=balance>0?'Você tem um saldo positivo neste mês':(balance<0?'As despesas superam as entradas neste mês':'Entradas e despesas estão equilibradas');
 $('incomeTotal').textContent=money(inc);
 $('expenseTotal').textContent=money(exp);
 $('dueTotal').textContent=money(due);
 const paidExpenses=sum(outs.filter(x=>x.pago));
 const pendingExpenses=sum(outs.filter(x=>!x.pago));
 const availableAfterPaid=sum(me.filter(x=>x.tipo==='Entrada'&&x.pago))-paidExpenses;
 if($('expenseMonthTotal')){
  $('expenseMonthTotal').textContent=money(exp);
  $('expenseMonthCount').textContent=outs.length+' '+(outs.length===1?'lançamento':'lançamentos');
  $('expensePaidTotal').textContent=money(paidExpenses);
  $('expensePendingTotal').textContent=money(pendingExpenses);
  $('expenseForecastAvailable').textContent=money(availableAfterPaid);
 }

 $('quickIncome').textContent=money(inc);
 $('quickExpense').textContent=money(exp);
 $('quickDue').textContent=money(due);
 renderAnalytics(me);
 if(APP_PROFILE==='desktop'){window.renderOriginalDesktopResult?.(me);window.renderGeralDesktop?.(me);window.renderDesktopDashboardExtras?.(me);}
 renderIncomeView(me);

 const list=visible(outs).slice().reverse().sort((a,b)=>Number(!!a.pago)-Number(!!b.pago));
 $('visibleCount').textContent=list.length;
 $('visibleCountLabel').textContent=$('listSearch').value.trim()?'resultados encontrados':'lançamentos exibidos';
 const searching=!!$('listSearch').value.trim();
 $('filters').hidden=searching;
 document.querySelector('.filter-toolbar').hidden=searching;
 if(searching){
  $('advancedFilters').hidden=true;
  $('filterToggle').setAttribute('aria-expanded','false');
  $('filterChevron').textContent='⌄';
 }
 const importantCount=outs.filter(x=>decodeCategory(x.categoria).important).length;
 const priorityBadge=$('priorityCount').parentElement;
 priorityBadge.querySelector('span').hidden=searching;
 $('priorityCount').textContent=searching?'Total: '+money(sum(list)):importantCount+' importantes';

 if(!list.length){
  const msg=!api()
   ?'Configure a conexão com a planilha para carregar os lançamentos.'
   :(monthExists?'Nenhum lançamento neste mês.':'Este mês ainda não existe na planilha.');
  $('list').innerHTML=`<li class="empty">${safe(msg)}<small>Use o botão “Adicionar” para incluir um lançamento.</small></li>`;
  return;
 }

 $('list').innerHTML=list.map(x=>{
  const c=decodeCategory(x.categoria);
  const inEntry=x.tipo==='Entrada';
  const kind=inEntry?'Entrada':(x.tipo==='Dívida'?'Dívida':c.nature||'Despesa');
  const monthly=c.seriesId?'Mensal':'';
  const effectiveCategory=c.category||inferExpenseCategory(c.description);
  const categoryLabel=effectiveCategory?(EXPENSE_CATEGORY_META[effectiveCategory]?.label||effectiveCategory):'';
  const tags=[kind,...(monthly?[monthly]:[]),...(categoryLabel?[categoryLabel]:[])];
  const sub=tags.join(' · ')+(x.pago?' · '+(inEntry?'recebida':'paga'):'');
  const important=c.important;
  return `<li class="row${x.pago?' done':''}${important?' important':''}" data-id="${safe(x.id)}">
   <button type="button" class="check${x.pago?' on':''}" aria-label="${x.pago?'Marcar como pendente':(inEntry?'Marcar como recebida':'Marcar como paga')}"></button>
   ${categoryIconMarkup(c.category||inferExpenseCategory(c.description),inEntry)}
   <div class="main">
    <div class="t">${safe(c.description||'Sem descrição')}${important?'<span class="important-star" title="Importante">★</span>':''}</div>
    <div class="s">${safe(sub)}</div>
   </div>
   <span class="desktop-category">${safe(categoryLabel||'—')}</span>
   <span class="desktop-nature">${safe(kind)}</span>
   <span class="desktop-status ${x.pago?'is-paid':'is-pending'}">${x.pago?'Paga':'Pendente'}</span>
   <div class="amt ${inEntry?'pos':''}">${inEntry?'+ ':''}${money(x.valor)}</div>
  </li>`;
 }).join('');
}

/* Navegação independente das subpáginas de Configurações */


/* navegação e telas de ajustes */
function showSettingsHome(){
 $('settingsHome').hidden=false;
 document.querySelectorAll('#connection .settings-subpage').forEach(page=>page.hidden=true);
 window.syncQuickAdd?.();
}
function openSettingsPage(name){
 const screens={connection:'settingsConnection',updates:'settingsUpdates',personalization:'settingsPersonalization',weeklyReport:'settingsWeeklyReport',googleAccount:'settingsGoogleAccount',data:'settingsData',about:'settingsAbout',developer:'settingsDeveloper',test:'settingsTest'};
 if(screens[name])switchView(screens[name]);
}



/* controles do formulário */
function setType(t){
 type=t;
 [...$('typeSeg').children].forEach(b=>b.classList.toggle('on',b.dataset.type===t));
 $('natureCell').hidden=t==='Entrada';
 $('recurrenceFields').hidden=t==='Entrada';
 $('repeatMonthly').closest('label').hidden=t==='Entrada';
 $('installmentOptionWrap').hidden=t==='Entrada';
 $('categoryCell').hidden=t==='Entrada';
 $('paymentPanel').hidden=t==='Entrada';
 $('paidOnCreateWrap').hidden=t==='Entrada'||!!editingId;
}

function setNature(n){
 nature=n;
 [...$('natureSeg').children].forEach(b=>b.classList.toggle('on',b.dataset.nature===n));
}



/* estado visual de exclusão */
function setPendingDeleteState(value){
 pendingDelete=!!value;
 const button=$('deleteBtn');
 const save=$('saveBtn');
 const note=$('deletePendingNote');
 button.textContent=pendingDelete?'Desfazer exclusão':'Excluir lançamento';
 button.classList.toggle('marked',pendingDelete);
 save.textContent=pendingDelete?'Salvar exclusão':'Salvar';
 note.hidden=!pendingDelete;

 const currentItem=entries.find(x=>String(x.id)===String(editingId));
 const currentCategory=currentItem?decodeCategory(currentItem.categoria):null;
 note.textContent=currentCategory?.seriesId
  ?'Exclusão marcada. Ao clicar em “Salvar exclusão”, toda a sequência mensal, incluindo este lançamento, será removida da planilha.'
  :'Exclusão marcada. Ao clicar em “Salvar exclusão”, este lançamento será removido da planilha.';

 ['description','amount','fMonth','importantFlag','repeatMonthly','repeatUntil','expenseCategory'].forEach(id=>{
  const field=$(id);
  if(field)field.disabled=pendingDelete;
 });
 $('natureSeg').querySelectorAll('button').forEach(button=>button.disabled=pendingDelete);
 $('expenseCategory').disabled=pendingDelete;
}




/* interação das linhas */
async function handleRowClick(e){
 const row=e.target.closest('.row');
 if(!row)return;
 if(String(row.dataset.id).startsWith('local-pending-')){
  toast('Aguardando a confirmação do identificador pela planilha.');
  return;
 }
 const item=entries.find(x=>String(x.id)===row.dataset.id);
 if(!item)return;
 if(e.target.closest('.check')){
  item.pago=!item.pago;
  pendingPaymentChanges.set(String(item.id),item.pago);
  render();
  schedulePaymentSync();
 }else{
  if(pendingPaymentChanges.size){
   const synced=await flushPaymentChanges();
   if(!synced)return;
  }
  const freshItem=entries.find(x=>String(x.id)===row.dataset.id)||item;
  openSheet(freshItem);
 }
}


/* busca de despesas */
function setTransactionSearchOpen(open){
 const wrapper=$('transactionSearch');
 const container=wrapper.closest('.transactions-month-search');
 wrapper.classList.toggle('search-collapsed',!open);
 container.classList.toggle('search-open',open);
 container.querySelector('.months').hidden=open;
 $('searchToggle').setAttribute('aria-label',open?'Focar busca':'Abrir busca');
}


/* busca de entradas */
function setIncomeSearchOpen(open){
 const wrap=$('incomeSearchWrap');
 const container=wrap.closest('.income-month-search');
 wrap.classList.toggle('search-collapsed',!open);
 container.classList.toggle('search-open',open);
 container.querySelector('.months').hidden=open;
 $('incomeSearchToggle').setAttribute('aria-label',open?'Fechar busca':'Abrir busca');
 $('incomeSearchToggle').innerHTML=open?'×':'<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.6" stroke="currentColor" stroke-width="2.2"/><path d="m16 16 4.2 4.2" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
 if(open)$('incomeSearch').focus();
}


/* estado visual dos filtros */
function updateAdvancedFilterUI(){
 const selected=[];
 if(detailFilter==='fixed')selected.push('Fixas');
 if(detailFilter==='variable')selected.push('Variáveis');
 selectedCategoryFilters.forEach(key=>selected.push(EXPENSE_CATEGORY_META[key]?.label||key));
 if(importantFilter)selected.push('Importantes');
 if(amountFilter>0)selected.push('Até '+money(amountFilter));
 const count=selected.length;
 $('filterActiveCount').textContent=count;
 $('filterActiveCount').hidden=!count;
 $('filterSummary').textContent=count?selected.join(' · '):'Nenhum filtro adicional';
 $('filterToggle').classList.toggle('has-active',count>0);
 $('importantFilterOption').classList.toggle('active',importantFilter);
 $('importantFilterOption').setAttribute('aria-pressed',String(importantFilter));
 [...$('natureFilterOptions').querySelectorAll('[data-detail-filter]')].forEach(button=>button.classList.toggle('active',button.dataset.detailFilter===detailFilter));
 [...$('amountFilterOptions').querySelectorAll('[data-amount-filter]')].forEach(button=>button.classList.toggle('active',Number(button.dataset.amountFilter)===amountFilter));
}


/* render conta Google */
function renderGoogleAccount(account){
 const current=$('googleAccountCurrent'),status=$('googleAccountStatus'),signout=$('googleAccountSignOut'),signIn=$('googleSignInButton');
 if(!current||!status||!signout||!signIn)return;
 if(account?.email){
  current.hidden=false;$('googleAccountName').textContent=account.name||'Conta Google';$('googleAccountEmail').textContent=account.email;
  const avatar=$('googleAccountAvatar');avatar.textContent=account.picture?'':'G';
  if(account.picture){avatar.innerHTML='';const img=document.createElement('img');img.src=account.picture;img.alt='';avatar.appendChild(img)}
  status.textContent='Conta identificada neste aparelho.';signout.hidden=false;signIn.hidden=true;
 }else{
  current.hidden=true;status.textContent='Nenhuma conta Google conectada neste aparelho.';signout.hidden=true;signIn.hidden=false;
 }
}


/* Navegação compartilhada e apresentação do formulário. */
function switchView(name){
 if(window.isMobileViewTransitionBusy?.())return;
 const previousScrollY=window.scrollY;
 let mobileNavigationPreselected=false;
 const applyView=()=>{
  document.body.classList.toggle('settings-detail-open',name.startsWith('settings'));
  document.body.classList.toggle('settings-updates-open',name==='settingsUpdates');
  document.body.classList.toggle('settings-test-open',name==='settingsTest');
  document.body.classList.toggle('settings-section-open',name==='connection'||name.startsWith('settings'));
  document.body.classList.toggle('expenses-screen-open',name==='transactions');
  if(name==='connection')showSettingsHome();
  if(name!=='transactions'){
   const search=$('listSearch');
   if(search){search.value='';$('clearSearch').hidden=true;if(!$('transactionSearch').classList.contains('search-collapsed'))setTransactionSearchOpen(false);}
  }
  document.querySelectorAll('.view').forEach(v=>v.classList.toggle('active',v.id===name));
  window.syncMobileHeaderHeading?.();
  const selected=name.startsWith('settings')?'connection':name;
  const selectedIndex=window.APP_NAV_TABS.findIndex(tab=>tab.view===selected);
  if(!mobileNavigationPreselected&&selectedIndex>=0)window.selectMobileNav(selectedIndex,false);
  window.syncQuickAdd?.();
  if(!name.startsWith('settings'))window.scrollTo({top:0,behavior:'smooth'});
 };
 const current=document.querySelector('.view.active')?.id;
 if(current===name){window.syncMobileHeaderHeading?.();return;}
 const isSettingsView=id=>id==='connection'||id.startsWith('settings');
 const useMobileSlide=window.__overviewProfile==='mobile'&&current&&!document.documentElement.classList.contains('screen-reduce-motion');
 if(useMobileSlide){
  const currentNavigationView=isSettingsView(current)?'connection':current;
  const nextNavigationView=isSettingsView(name)?'connection':name;
  const currentNavigationIndex=window.APP_NAV_TABS.findIndex(tab=>tab.view===currentNavigationView);
  const nextNavigationIndex=window.APP_NAV_TABS.findIndex(tab=>tab.view===nextNavigationView);
  const goingBack=(isSettingsView(current)&&isSettingsView(name))?name==='connection':currentNavigationIndex>=0&&nextNavigationIndex>=0&&nextNavigationIndex<currentNavigationIndex;
  const transitioned=window.runMobileViewTransition?.({current,name,goingBack,previousScrollY,nextNavigationIndex,onNavigationPreselected:()=>{mobileNavigationPreselected=true;},applyView});
  if(transitioned)return;
 }
 applyView();
 if(name.startsWith('settings')&&!useMobileSlide){
  requestAnimationFrame(()=>{
   const root=document.documentElement,previousBehavior=root.style.scrollBehavior;
   root.style.scrollBehavior='auto';window.scrollTo(0,previousScrollY);
   requestAnimationFrame(()=>{root.style.scrollBehavior=previousBehavior;});
  });
 }
}


function openSheet(item,defaultType='Gasto'){
 editingId=item?item.id:null;
 pendingDelete=false;
 editingSnapshot=item?{
  id:String(item.id),mes:item.mes,pessoa:item.pessoa,tipo:item.tipo,
  categoria:item.categoria,categoriaDespesa:item.categoriaDespesa||decodeCategory(item.categoria).category||'',valor:Number(item.valor),pago:!!item.pago
 }:null;
 const c=item?decodeCategory(item.categoria):null;
 categoryManuallySelected=!!(c&&c.category);

 $('sheetTitle').textContent=item
  ?(item.tipo==='Entrada'?'Editar entrada':'Editar despesa')
  :(defaultType==='Entrada'?'Nova entrada':'Nova despesa');
 $('description').value=c?c.description:'';
 $('expenseCategory').value=(item&&item.categoriaDespesa)|| (c&&c.category) || inferExpenseCategory(c?c.description:'');
 $('amount').value=item?formatAmountField(item.valor):'';
 $('fMonth').value=item?(item.mes||month):month;

 setType(item?(item.tipo||'Gasto'):defaultType);
 setNature(c&&c.nature?c.nature:'Fixa');

 $('importantFlag').checked=!!(c&&c.important);
 $('paidOnCreate').checked=!!(item&&item.pago);
 $('paidOnCreateWrap').hidden=type==='Entrada'||!!item;
 $('paymentCodeInput').value=c&&c.paymentCode?c.paymentCode:'';
 $('paymentCodeStatus').textContent=c&&c.paymentCode?'Código salvo nesta conta.':'Nenhum código salvo nesta conta.';
 $('paymentCodeKind').textContent=c&&c.paymentKind?(c.paymentKind==='BOLETO'?'Boleto':'Pix'):'';
 $('repeatMonthly').checked=!!(item&&c&&c.seriesId&&!c.installmentCount);
 $('repeatUntil').value=(c&&c.seriesEnd)||monthOffset($('fMonth').value,11);
 $('deferredInstallments').checked=!!(item&&c&&c.installmentCount);
 $('installmentCount').value=(c&&c.installmentCount)||2;
 $('recurrenceFields').hidden=type==='Entrada';
 $('recurrenceUntilWrap').hidden=!$('repeatMonthly').checked;
 $('installmentCountWrap').hidden=!$('deferredInstallments').checked;
 $('monthlyRecurrenceNote').hidden=!$('repeatMonthly').checked;
 $('installmentNote').hidden=!$('deferredInstallments').checked;
 $('fMonthLabel').textContent=$('deferredInstallments').checked?'Mês da primeira parcela':'Mês';
 $('deleteBtn').hidden=!item;
 $('deleteBtn').textContent='Excluir lançamento';
 $('deleteBtn').classList.remove('marked');
 $('deletePendingNote').hidden=true;
 $('paymentPanel').hidden=type==='Entrada';
 $('saveBtn').textContent='Salvar';
 ['description','amount','fMonth','importantFlag','repeatMonthly','repeatUntil','deferredInstallments','installmentCount'].forEach(id=>{if($(id))$(id).disabled=false;});
 $('natureSeg').querySelectorAll('button').forEach(button=>button.disabled=false);
 $('expenseCategory').disabled=false;
 document.body.classList.add('sheet-open');
 $('overlay').hidden=false;
 $('overlay').querySelector('.sheet').scrollTop=0;
 requestAnimationFrame(()=>$('overlay').classList.add('open'));

 // O formulário abre sem foco automático para manter o teclado fechado.
}

function closeSheet(){
 $('overlay').classList.remove('open');
 setTimeout(()=>{
  $('overlay').hidden=true;
  document.body.classList.remove('sheet-open');
 },280);
}



/* Preferências, acessibilidade, relatório semanal e conta Google. */
const SETTINGS_STORAGE_KEY = 'gastos2026_preferences_v1';
const DEFAULT_SETTINGS = { appearance: 'system', privacyStartup: false, pendingReminder: true };
let appSettings = { ...DEFAULT_SETTINGS };
function readAppSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) || '{}');
    appSettings = { ...DEFAULT_SETTINGS, ...saved, updateNotifications: false };
  } catch (_) {
    appSettings = { ...DEFAULT_SETTINGS };
  }
}
function saveAppSettings() {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(appSettings));
  } catch (_) {
    toast('Não foi possível salvar as preferências neste aparelho.', true);
  }
}

const WEEKLY_REPORT_STORAGE_KEY = 'gastos2026_weekly_report_v1';
let weeklyReportSettings=null;
function weeklyReportDefaults() {
  return {
    email: '',
    enabled: false,
    day: '0',
    time: '20:00',
    period: 'previous_week',
    installationId: '',
    createdAt: '',
    updatedAt: '',
    lastSentAt: '',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'local',
    history: []
  };
}
function createWeeklyReportInstallationId() {
  const token = window.crypto?.randomUUID
    ? window.crypto.randomUUID()
    : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
  return 'inst-' + token;
}
function readWeeklyReportSettings() {
  const defaults = weeklyReportDefaults();
  try {
    const saved = JSON.parse(localStorage.getItem(WEEKLY_REPORT_STORAGE_KEY) || 'null');
    weeklyReportSettings = saved && typeof saved === 'object' ? { ...defaults, ...saved } : defaults;
  } catch (_) {
    weeklyReportSettings = defaults;
  }
  if (!Array.isArray(weeklyReportSettings.history)) weeklyReportSettings.history = [];
}
function persistWeeklyReportSettings(eventLabel) {
  const email = ($('weeklyReportEmail')?.value || '').trim();
  const enabled = $('weeklyReportEnabled')?.checked === true;
  if (enabled && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    if ($('weeklyReportEnabled')) $('weeklyReportEnabled').checked = false;
    toast('Informe um e-mail válido antes de ativar o relatório.', true);
    return false;
  }

  const previousEnabled = weeklyReportSettings?.enabled === true;
  const nowIso = new Date().toISOString();
  weeklyReportSettings = {
    ...(weeklyReportSettings || weeklyReportDefaults()),
    email,
    enabled,
    day: $('weeklyReportDay')?.value ?? '0',
    time: $('weeklyReportTime')?.value || '20:00',
    period: $('weeklyReportPeriod')?.value || 'previous_week',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'local',
    installationId: weeklyReportSettings?.installationId || createWeeklyReportInstallationId(),
    createdAt: weeklyReportSettings?.createdAt || nowIso,
    updatedAt: nowIso,
    history: [...(weeklyReportSettings?.history || [])]
  };

  let activity = eventLabel || 'Configuração salva';
  if (previousEnabled !== enabled) {
    activity = enabled ? 'Ativação solicitada' : 'Relatório desativado';
  }
  weeklyReportSettings.history.unshift({ label: activity, at: nowIso });
  weeklyReportSettings.history = weeklyReportSettings.history.slice(0, 10);

  try {
    localStorage.setItem(WEEKLY_REPORT_STORAGE_KEY, JSON.stringify(weeklyReportSettings));
  } catch (_) {
    toast('Não foi possível salvar a configuração neste aparelho.', true);
    return false;
  }

  renderWeeklyReportSettings();
  toast('Preferência salva neste aparelho. O envio remoto ainda não está conectado.', !enabled);
  return true;
}
function initWeeklyReportSettings() {
  readWeeklyReportSettings();
  renderWeeklyReportSettings();
  $('weeklyReportSave')?.addEventListener('click', () => persistWeeklyReportSettings('Configuração salva'));
  $('weeklyReportEnabled')?.addEventListener('change', () => persistWeeklyReportSettings());
  ['weeklyReportEmail', 'weeklyReportDay', 'weeklyReportTime', 'weeklyReportPeriod'].forEach((id) => {
    $(id)?.addEventListener('change', () => persistWeeklyReportSettings('Preferências atualizadas'));
  });
  $('weeklyReportRemove')?.addEventListener('click', async () => {
    if (!await appConfirm('Remover a configuração do relatório deste aparelho? O e-mail, a agenda, o identificador e o histórico local serão apagados.')) return;
    try {
      localStorage.removeItem(WEEKLY_REPORT_STORAGE_KEY);
    } catch (_) {}
    weeklyReportSettings = weeklyReportDefaults();
    renderWeeklyReportSettings();
    toast('Configuração removida deste aparelho.');
  });
}
function initAppSettings() {
  readAppSettings();
  applyAppearance();
  applyScreenSettings();

  if ($('screenFontSetting')) $('screenFontSetting').value = appSettings.screenFont || 'normal';
  if ($('screenDensitySetting')) $('screenDensitySetting').value = appSettings.screenDensity || 'normal';
  if ($('screenBoldSetting')) $('screenBoldSetting').checked = !!appSettings.screenBold;
  if ($('screenContrastSetting')) $('screenContrastSetting').checked = !!appSettings.screenContrast;
  if ($('screenMotionSetting')) $('screenMotionSetting').checked = !!appSettings.screenReduceMotion;

  $('screenFontSetting')?.addEventListener('change', () => {
    appSettings.screenFont = $('screenFontSetting').value;
    applyScreenSettings();
    saveAppSettings();
  });
  $('screenDensitySetting')?.addEventListener('change', () => {
    appSettings.screenDensity = $('screenDensitySetting').value;
    applyScreenSettings();
    saveAppSettings();
  });
  $('screenBoldSetting')?.addEventListener('change', () => {
    appSettings.screenBold = $('screenBoldSetting').checked;
    applyScreenSettings();
    saveAppSettings();
  });
  $('screenContrastSetting')?.addEventListener('change', () => {
    appSettings.screenContrast = $('screenContrastSetting').checked;
    applyScreenSettings();
    saveAppSettings();
  });
  $('screenMotionSetting')?.addEventListener('change', () => {
    appSettings.screenReduceMotion = $('screenMotionSetting').checked;
    applyScreenSettings();
    saveAppSettings();
  });

  if ($('appearanceSetting')) $('appearanceSetting').value = appSettings.appearance;
  if ($('privacyStartupSetting')) $('privacyStartupSetting').checked = !!appSettings.privacyStartup;
  if ($('pendingReminderSetting')) $('pendingReminderSetting').checked = appSettings.pendingReminder !== false;
  if ($('aboutAppVersion')) $('aboutAppVersion').textContent = 'v' + APP_PROFILE_VERSION;

  $('appearanceSetting')?.addEventListener('change', () => {
    appSettings.appearance = $('appearanceSetting').value;
    applyAppearance();
    saveAppSettings();
  });
  $('privacyStartupSetting')?.addEventListener('change', () => {
    appSettings.privacyStartup = $('privacyStartupSetting').checked;
    setPrivacyMode(appSettings.privacyStartup);
    saveAppSettings();
  });
  $('pendingReminderSetting')?.addEventListener('change', () => {
    appSettings.pendingReminder = $('pendingReminderSetting').checked;
    saveAppSettings();
  });
  $('exportCsvBtn')?.addEventListener('click', exportLoadedEntriesCsv);
  $('exportMonthPdfBtn')?.addEventListener('click', exportMonthPdf);
  $('backupJsonBtn')?.addEventListener('click', exportLoadedEntriesJson);
}

function initPrivacyMode(){
 let saved=false;
 try{saved=localStorage.getItem(PRIVACY_STORAGE_KEY)==='1'}catch(error){}
 if(appSettings.privacyStartup)saved=true;
 setPrivacyMode(saved,false);
}

$('privacyToggle').addEventListener('click',()=>setPrivacyMode(!privacyMode));


const GOOGLE_OAUTH_CLIENT_ID='485834779228-hefgbjrm9ep37of97831c914rrdujj9d.apps.googleusercontent.com';
const GOOGLE_ACCOUNT_STORAGE_KEY='gastos_google_account_v1';
let googleIdentityScriptPromise=null;
function loadGoogleIdentityServices(){
 if(window.google?.accounts?.id)return Promise.resolve();
 if(googleIdentityScriptPromise)return googleIdentityScriptPromise;
 googleIdentityScriptPromise=new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.src='https://accounts.google.com/gsi/client';script.async=true;script.defer=true;
  script.onload=()=>window.google?.accounts?.id?resolve():reject(new Error('O serviço de login Google não ficou disponível.'));
  script.onerror=()=>reject(new Error('Não foi possível carregar o login Google.'));
  document.head.appendChild(script);
 });
 return googleIdentityScriptPromise;
}
function readGoogleAccount(){
 try{return JSON.parse(localStorage.getItem(GOOGLE_ACCOUNT_STORAGE_KEY)||'null')}catch(error){return null}
}
async function initGoogleAccount(){
 const signIn=$('googleSignInButton');if(!signIn)return;
 renderGoogleAccount(readGoogleAccount());
 try{
  await loadGoogleIdentityServices();
  window.google.accounts.id.initialize({client_id:GOOGLE_OAUTH_CLIENT_ID,auto_select:false,callback:(response)=>{
   try{
    const encoded=response.credential.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
    const payload=JSON.parse(decodeURIComponent(escape(atob(encoded))));
    const account={name:payload.name||'',email:payload.email||'',picture:payload.picture||''};
    if(!account.email)throw new Error('O Google não retornou o e-mail da conta.');
    localStorage.setItem(GOOGLE_ACCOUNT_STORAGE_KEY,JSON.stringify(account));renderGoogleAccount(account);
   }catch(error){$('googleAccountStatus').textContent='Não foi possível ler os dados retornados pelo Google.';console.error('Falha ao processar o retorno do login Google:',error)}
  }});
  window.google.accounts.id.renderButton(signIn,{type:'standard',theme:'outline',size:'large',text:'signin_with',shape:'rectangular',logo_alignment:'left',width:280});
 }catch(error){$('googleAccountStatus').textContent='Não foi possível carregar o login Google. Verifique sua conexão e tente novamente.';console.error(error)}
 $('googleAccountSignOut')?.addEventListener('click',()=>{
  try{localStorage.removeItem(GOOGLE_ACCOUNT_STORAGE_KEY)}catch(error){}
  window.google?.accounts?.id?.disableAutoSelect();renderGoogleAccount(null);
 });
}


/* Controles de voz, ícones e formatação da interface. */
let activeVoiceRecognition=null;
function startVoiceEntry(){
 const SpeechRecognition=window.SpeechRecognition||window.webkitSpeechRecognition;
 if(!SpeechRecognition){toast('O reconhecimento de voz não está disponível neste navegador. Use a digitação normalmente.',true);return;}
 if(activeVoiceRecognition){try{activeVoiceRecognition.abort();}catch(error){}activeVoiceRecognition=null;}
 const recognition=new SpeechRecognition();
 activeVoiceRecognition=recognition;
 recognition.lang='pt-BR';recognition.continuous=false;recognition.interimResults=true;
 let finalTranscript='',receivedResult=false,recognitionCompleted=false;
 toast('Ouvindo… diga o lançamento em uma frase. Não é necessário abrir o teclado.');
 recognition.onresult=event=>{
  if(recognitionCompleted)return;
  let interim='';
  for(let i=event.resultIndex;i<event.results.length;i++){
   const part=String(event.results[i][0]?.transcript||'').trim();
   if(event.results[i].isFinal)finalTranscript+=' '+part;else interim+=' '+part;
  }
  const transcript=(finalTranscript||interim).trim();
  if(transcript)toast('Entendi: '+transcript.slice(0,90)+(transcript.length>90?'…':''));
  if(finalTranscript.trim()){
   recognitionCompleted=true;receivedResult=true;activeVoiceRecognition=null;
   try{recognition.stop();}catch(error){}
   fillEntryFromSpeech(finalTranscript.trim());
  }
 };
 recognition.onerror=event=>{
  activeVoiceRecognition=null;
  const messages={'not-allowed':'Permita o acesso ao microfone nas configurações do navegador.','service-not-allowed':'O serviço de reconhecimento de voz não está disponível.','no-speech':'Não detectei fala. Tente novamente.','network':'Falha de conexão no serviço de reconhecimento de voz.'};
  toast(messages[event.error]||'Não foi possível reconhecer a fala. Tente novamente.',true);
 };
 recognition.onend=()=>{if(activeVoiceRecognition===recognition)activeVoiceRecognition=null;if(!receivedResult&&!finalTranscript.trim())toast('Não consegui reconhecer a fala. Tente novamente.',true);};
 try{recognition.start();}catch(error){activeVoiceRecognition=null;toast('Não foi possível iniciar o reconhecimento. Verifique a permissão do microfone.',true);}
}
function fillEntryFromSpeech(transcript){
 const original=transcript.trim();
 const normalized=original.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const income=/\b(recebi|recebimento|entrada|salario|ganhei|caiu na conta|me pagaram)\b/.test(normalized);
 const paid=/\b(paguei|pago|paga|pagas|quitado|quitada|ja paguei)\b/.test(normalized);
 const fixed=/\b(fixa|fixo|mensal|todo mes)\b/.test(normalized);
 const variable=/\b(variavel|eventual|avulsa|avulso)\b/.test(normalized);
 const amountMatch=normalized.match(/(?:r\$\s*)?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:,\d{1,2})?)\s*(?:reais?)?/);
 const categoryMap=[['supermercado','Mercado'],['mercado','Mercado'],['alimentacao','Alimentacao'],['comida','Alimentacao'],['combustivel','Combustivel'],['gasolina','Combustivel'],['moradia','Moradia'],['aluguel','Moradia'],['saude','Saude'],['medico','Saude'],['transporte','Transporte'],['uber','Transporte'],['educacao','Educacao'],['escola','Educacao'],['lazer','Lazer'],['compras','Compras'],['streaming','Streaming'],['assinatura','Assinaturas'],['imposto','Impostos'],['servico','Servicos']];
 const categoryMatch=income?null:categoryMap.find(([word])=>new RegExp('\\b'+word+'\\b').test(normalized));
 const category=categoryMatch?categoryMatch[1]:'';
 openSheet(null,income?'Entrada':'Gasto');
 if(amountMatch)$('amount').value=formatAmountField(amountMatch[1]);
 if(category){$('expenseCategory').value=category;categoryManuallySelected=true;}
 if(!income){
  $('paidOnCreate').checked=paid;
  if(fixed)setNature('Fixa');else if(variable)setNature('Variável');
  else if(['Mercado','Alimentacao','Combustivel','Compras','Lazer','Transporte'].includes(category))setNature('Variável');
 }
 let description=original
  .replace(/^\s*(?:despesa|gasto|conta|entrada|recebi|recebimento|ganhei|paguei|pagamento)\s*(?:de|do|da)?\s*/i,'')
  .replace(/(?:r\$\s*)?\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?\s*(?:reais?)?/i,'')
  .replace(/\b(?:categoria|na categoria)\s+[\wÀ-ÿ ]+/i,'')
  .replace(/\b(?:pago|paga|pagas|paguei|pagar|recebido|recebida|no pix|via pix|no credito|no debito|em dinheiro|no cartao|no cartão|cartao|cartão|ontem|hoje|fixa|fixo|variavel|variável|mensal)\b/ig,'')
  .replace(/[,.]+/g,' ').replace(/\s+/g,' ').trim();
 if(category){categoryMap.filter(([,value])=>value===category).forEach(([word])=>{description=description.replace(new RegExp('\\b'+word+'\\b','ig'),'').trim();});}
 if(!description&&category)description=category;
 if(description)$('description').value=description.slice(0,90);
 if(!amountMatch)toast('Reconheci a descrição, mas não identifiquei o valor. Confira os campos.',true);
 else toast('Lançamento interpretado. Confira os campos antes de salvar.');
}

document.querySelectorAll('#goTransactions, #mobile-goTransactions').forEach(button=>button.addEventListener('click',()=>switchView('transactions')));

document.querySelectorAll('.new-entry').forEach(btn=>{
 btn.addEventListener('click',()=>openSheet(null));
});
document.querySelectorAll('.new-income').forEach(btn=>{
 btn.addEventListener('click',()=>openSheet(null,'Entrada'));
});

document.querySelectorAll('.prev').forEach(btn=>{
 btn.addEventListener('click',()=>shiftMonth(-1));
});
document.querySelectorAll('.next').forEach(btn=>{
 btn.addEventListener('click',()=>shiftMonth(1));
});

/* FORMULÁRIO */
/* Classificação automática: prioriza descrições já cadastradas e depois palavras-chave. */

const CATEGORY_ICON_SVG={
 'play-circle':'<circle cx="12" cy="12" r="10"/><path d="m10 8 6 4-6 4V8Z"/>',
 fuel:'<path d="M3 22V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v17"/><path d="M3 10h12M7 7h4M15 8h2l3 3v7a2 2 0 0 0 4 0v-6l-2-2"/><path d="M7 22v-5h4v5"/>',
 'shopping-cart':'<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6"/>',
 utensils:'<path d="M3 2v7a4 4 0 0 0 4 4h1V2M6 2v20M18 2v20M18 2a4 4 0 0 0-4 4v4h8V6a4 4 0 0 0-4-4Z"/>',
 house:'<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-6v-7h-4v7H4a1 1 0 0 1-1-1V10Z"/>',
 'heart-pulse':'<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"/><path d="M3 12h4l2-3 3 6 2-3h7"/>',
 'car-front':'<path d="m5 17-1 3v2h16v-2l-1-3M5 17l2-8h10l2 8M5 17h14M7 13h.01M17 13h.01M8 21v1M16 21v1"/>',
 'graduation-cap':'<path d="m2 10 10-5 10 5-10 5-10-5Z"/><path d="M6 12v5c4 3 8 3 12 0v-5M22 10v6"/>',
 ticket:'<path d="M2 9a3 3 0 0 0 0 6v4h20v-4a3 3 0 0 1 0-6V5H2v4Z"/><path d="M13 5v2m0 4v2m0 4v2"/>',
 'shopping-bag':'<path d="M5 8h14l1 13H4L5 8Z"/><path d="M9 8a3 3 0 0 1 6 0"/>',
 'receipt-text':'<path d="M4 2v20l4-2 4 2 4-2 4 2V2l-4 2-4-2-4 2-4-2Z"/><path d="M8 9h8M8 13h8M8 17h4"/>',
 smartphone:'<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M11 18h2"/>',
 landmark:'<path d="m3 10 9-7 9 7M4 10h16M5 10v9m5-9v9m4-9v9m5-9v9M3 21h18"/>',
 package:'<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="M3 8v9l9 5 9-5V8M12 13v9"/>',
 'arrow-up-circle':'<circle cx="12" cy="12" r="10"/><path d="M12 16V8m-4 4 4-4 4 4"/>'
};
function categoryIconMarkup(category,isIncome=false){
 const meta=isIncome?{icon:'arrow-up-circle',color:'income'}:(EXPENSE_CATEGORY_META[category]||EXPENSE_CATEGORY_META.Outros);
 const path=CATEGORY_ICON_SVG[meta.icon]||CATEGORY_ICON_SVG.package;
 return '<span class="category-icon cat-'+meta.color+'" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+path+'</svg></span>';
}

function parseAmountField(value){
 const raw=String(value??'').trim().replace(/\s/g,'');
 if(!raw)return NaN;
 const normalized=raw.includes(',')?raw.replace(/\./g,'').replace(',','.'):raw;
 const number=Number(normalized);
 return Number.isFinite(number)?number:NaN;
}
function formatAmountField(value){
 const number=typeof value==='number'?value:parseAmountField(value);
 return Number.isFinite(number)&&number>=0
  ?new Intl.NumberFormat('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}).format(number)
  :'';
}


/* Inicialização dos eventos de tela, formulário, filtros e conexão. */
let categoryManuallySelected=false;
window.initProfileUIBindings=function(){
document.querySelectorAll('[data-settings-open]').forEach(button=>button.addEventListener('click',()=>openSettingsPage(button.dataset.settingsOpen)));
document.querySelectorAll('[data-settings-back]').forEach(button=>button.addEventListener('click',()=>switchView('connection')));
document.getElementById('settingsConnectionBack').addEventListener('click',()=>switchView('connection'));


$('copyPaymentBtn').addEventListener('click',async()=>{
 const value=$('paymentCodeInput').value.trim();if(!value){toast('Esta conta ainda não tem código de pagamento.',true);return;}
 try{
  if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(value);
  else{const field=$('paymentCodeInput');field.focus();field.select();if(!document.execCommand('copy'))throw new Error('Selecione e copie o código manualmente.');}
  toast('Código copiado. Cole no aplicativo do banco.');
 }catch(error){toast(error.message||'Não consegui copiar o código.',true);}
});
$('clearPaymentBtn').addEventListener('click',()=>{$('paymentCodeInput').value='';$('paymentCodeKind').textContent='';$('paymentCodeStatus').textContent='Código removido. Salve a conta para confirmar.';});
$('paymentCodeInput').addEventListener('input',()=>{$('paymentCodeStatus').textContent=$('paymentCodeInput').value.trim()?'Código alterado. Salve a conta para guardar.':'Nenhum código salvo nesta conta.';});


$('amount').addEventListener('blur',()=>{
 const value=parseAmountField($('amount').value);
 if(Number.isFinite(value))$('amount').value=formatAmountField(value);
});

$('typeSeg').addEventListener('click',e=>{
 const b=e.target.closest('button');
 if(b)setType(b.dataset.type);
});

$('natureSeg').addEventListener('click',e=>{
 const b=e.target.closest('button');
 if(b)setNature(b.dataset.nature);
});

$('expenseCategory').addEventListener('change',()=>{categoryManuallySelected=true;});
$('description').addEventListener('input',()=>{
 if(editingId||type==='Entrada')return;
 const description=$('description').value;
 const detected=inferNatureFromDescription(description);
 if(detected)setNature(detected);
 if(!categoryManuallySelected)$('expenseCategory').value=inferExpenseCategory(description);
});

$('cancelBtn').addEventListener('click',closeSheet);

$('overlay').addEventListener('click',e=>{
 if(e.target===$('overlay'))closeSheet();
});

document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&!$('overlay').hidden)closeSheet();
});

function entryFingerprint(item){
 return JSON.stringify([String(item.id),item.mes,item.pessoa,item.tipo,item.categoria,item.categoriaDespesa||'',Number(item.valor),!!item.pago]);
}
async function validateEditingSnapshot() {
 if (!editingId || !editingSnapshot) return true;
 if (!api()) return false;
 const snap = await fetchEntrySnapshot(editingSnapshot.mes, editingId);
 if (!snap.ok) {
  await appAlert('Não consegui verificar se este lançamento foi alterado por outra pessoa. Por segurança, nada foi gravado. Tente novamente.');
  return false;
 }
 if (snap.reason === 'not_found') {
  await appAlert('Este lançamento não está mais na planilha. Vou atualizar a lista; suas alterações não foram gravadas.');
  if (editingSnapshot.mes === month) await load();
  return false;
 }
 if (entryFingerprint(snap.entry) !== entryFingerprint(editingSnapshot)) {
  await appAlert('Outra pessoa alterou este lançamento enquanto você o editava. Suas alterações não foram gravadas para evitar sobrescrever os dados. A lista será atualizada.');
  if (editingSnapshot.mes === month) await load();
  return false;
 }
 return true;
}


$('entryForm').addEventListener('submit',async e=>{
 e.preventDefault();
 const amountValue=parseAmountField($('amount').value);
 if(!Number.isFinite(amountValue)||amountValue<=0){
  toast('Informe um valor válido maior que zero.',true);
  $('amount').focus();
  return;
 }

 if(pendingPaymentChanges.size&&!await flushPaymentChanges()){
  toast('Finalize a sincronização dos pagamentos antes de salvar.',true);
  return;
 }

 const old=editingId?entries.find(x=>String(x.id)===String(editingId)):null;
 const oldCategory=old?decodeCategory(old.categoria):null;
 const wasSeriesId=oldCategory?.seriesId||'';
 const wantsMonthly=type!=='Entrada'&&$('repeatMonthly').checked;
 const wantsDeferred=type!=='Entrada'&&$('deferredInstallments').checked;
 if(wantsMonthly&&wantsDeferred){toast('Escolha repetição mensal ou parcelas progressivas, não as duas opções.');$('saveBtn').disabled=false;return;}
 const installmentCount=wantsDeferred?Number($('installmentCount').value):0;
 if(wantsDeferred&&(!Number.isInteger(installmentCount)||installmentCount<2||installmentCount>36)){toast('Informe entre 2 e 36 parcelas.',true);$('installmentCount').focus();return;}
 const installmentStart=wantsDeferred?(oldCategory?.installmentStart||$('fMonth').value):'';
 const seriesId=(wantsMonthly||wantsDeferred)?(wasSeriesId||createSeriesId()):'';
 const seriesEnd=wantsDeferred?monthOffset(installmentStart,installmentCount-1):(wantsMonthly?$('repeatUntil').value:'');
 const item={
  id:editingId||undefined,
  mes:$('fMonth').value,
  pessoa:old?old.pessoa:'',
  tipo:type,
  categoria:encodeCategory($('description').value.trim(),nature,type,$('importantFlag').checked,seriesId,seriesEnd,$('expenseCategory').value,$('paymentCodeInput').value,$('paymentCodeInput').value.trim()?(String($('paymentCodeKind').textContent).toLowerCase().includes('boleto')?'BOLETO':'PIX'):'',installmentStart,installmentCount),
  categoriaDespesa:type==='Entrada'?'':$('expenseCategory').value,
  valor:amountValue,
  pago:old?!!old.pago:(type!=='Entrada'&&$('paidOnCreate').checked)
 };

 let repeatMonths=[];
 if(wantsMonthly){
  try{repeatMonths=monthKeysBetween(item.mes,$('repeatUntil').value,36);}
  catch(error){toast(error.message,true);$('repeatUntil').focus();return;}
 }

 $('saveBtn').disabled=true;
 const unchanged=await validateEditingSnapshot();
 if(!unchanged){
  $('saveBtn').disabled=false;
  return;
 }

 // Só uma escolha manual ensina o classificador. Mudanças corrigem a regra anterior.
 if(!pendingDelete&&type!=='Entrada'&&categoryManuallySelected&&
    $('expenseCategory').value&&
    (!oldCategory||oldCategory.category!==$('expenseCategory').value)){
  learnExpenseCategory($('description').value.trim(),$('expenseCategory').value);
 }

 if(pendingDelete){
  const target=old;
  if(!target){
   toast('Não encontrei o lançamento para excluir. Atualize a lista e tente novamente.',true);
   $('saveBtn').disabled=false;
   return;
  }

  const category=decodeCategory(target.categoria);
  const seriesId=category.seriesId;
  const description=category.description||'despesa';
  month=target.mes;
  saveCurrentMonth();
  closeSheet();
  toast(seriesId?'Excluindo sequência mensal…':'Excluindo lançamento…');
  writeInFlight=true;
  let deleted=0;
  let total=1;
  try{
   if(seriesId){
    const seriesEnd=category.seriesEnd||monthOffset(target.mes,35);
    const past=await fetchSeriesRange(monthOffset(target.mes,-35),monthOffset(target.mes,-1),seriesId);
    const future=await fetchSeriesRange(monthOffset(target.mes,1),seriesEnd,seriesId);
    const linked=[...new Map([...past,...future]
     .filter(row=>String(row.id)!==String(target.id))
     .map(row=>[String(row.id),row])).values()];
    total=linked.length+1;

    // Remove as outras ocorrências primeiro e a atual por último.
    for(const linkedItem of linked){
     await sendRawDelete(linkedItem.id);
     deleted++;
    }
   }

   await sendRawDelete(target.id);
   deleted++;
   toast(seriesId
    ?'Sequência excluída: '+deleted+' de '+total+' lançamento(s) removido(s).'
    :'Lançamento excluído.');
  }catch(error){
   toast('A exclusão parou após '+deleted+' de '+total+' lançamento(s). '+error.message,true);
  }finally{
   writeInFlight=false;
   $('saveBtn').disabled=false;
   void load();
  }
  return;
 }

 month=item.mes;
 saveCurrentMonth();

 // A retirada da recorrência exige uma confirmação antes de fechar e excluir os próximos meses.
 const removingMonthlySeries=!!(wasSeriesId&&!wantsMonthly&&!wantsDeferred);
 let cancelledSeriesRemoval=false;
 if(!removingMonthlySeries){
  closeSheet();
  toast(wantsMonthly?'Salvando despesas mensais…':'Salvando…');
 }

 try{
  writeInFlight=true;

  if(removingMonthlySeries){
   setStatus('Verificando despesas futuras…',true);
   const futureEnd=oldCategory.seriesEnd||monthOffset(item.mes,36);
   const future=await fetchSeriesRange(monthOffset(item.mes,1),futureEnd,wasSeriesId);

   if(future.length){
    const confirmed=await appConfirm(
     'Desativar a repetição e EXCLUIR '+future.length+' ocorrência(s) futura(s) desta despesa?\\n\\n'+
     'A despesa de '+monthLabel(item.mes)+' será mantida. Todas as ocorrências dos meses seguintes serão removidas da planilha.\\n\\n'+
     'Esta ação não pode ser desfeita.'
    );
    if(!confirmed){
     cancelledSeriesRemoval=true;
     $('repeatMonthly').checked=true;
     $('recurrenceUntilWrap').hidden=false;
     toast('Alteração cancelada. A despesa continua mensal.');
     return;
    }
   }

   closeSheet();
   toast(future.length?'Excluindo despesas futuras…':'Desativando repetição…');
   let deleted=0;
   for(const futureItem of future){
    await sendRawDelete(futureItem.id);
    deleted++;
   }
   await sendRawSave(item);
   removeLocalSeriesEntries(wasSeriesId,item.mes);
   applySavedEntryLocally(item);
   toast(deleted
    ?'Repetição desativada. '+deleted+' ocorrência(s) futura(s) excluída(s).'
    :'Repetição desativada. Não havia ocorrências futuras.');
   return;
  }

  if(wantsDeferred){
   setStatus('Salvando programação de parcelas…',true);
   await sendRawSave(item);
   applySavedEntryLocally(item);
   toast(editingId?'Programação de parcelas atualizada.':'Primeira parcela salva. O aplicativo perguntará antes de cadastrar cada mês seguinte.');
   return;
  }

  if(wantsMonthly){
   setStatus('Conferindo ocorrências mensais…',true);
   const futureStart=monthOffset(item.mes,1);
   const futureEnd=repeatMonths.length>1?repeatMonths[repeatMonths.length-1]:futureStart;
   const futureRows=repeatMonths.length>1
    ?await fetchMonthRange(futureStart,futureEnd)
    :[];
   const existingFuture=futureRows.filter(x=>decodeCategory(x.categoria).seriesId===seriesId);
   const coveredMonths=new Set(existingFuture.map(x=>x.mes));
   const legacyMatches=[];
   const ambiguousMonths=[];

   // Reaproveita ocorrências antigas ainda sem identificador de série, mas só quando há uma candidata única por mês.
   if(editingId){
    const reference=old||item;
    const monthsToCheck=repeatMonths.filter(key=>key!==item.mes&&!coveredMonths.has(key));
    for(const monthKey of monthsToCheck){
     const candidates=futureRows.filter(x=>
      x.mes===monthKey &&
      !decodeCategory(x.categoria).seriesId &&
      sameExpenseIdentity(x,reference)
     );
     if(candidates.length===1){
      legacyMatches.push(candidates[0]);
      coveredMonths.add(monthKey);
     }else if(candidates.length>1){
      ambiguousMonths.push(monthKey);
     }
    }
   }

   if(ambiguousMonths.length){
    await appAlert('Encontrei mais de uma despesa com a mesma descrição nos meses '+ambiguousMonths.map(monthLabel).join(', ')+'. Não vou vincular nem criar nada nesses meses para evitar alterar o lançamento errado. Diferencie as despesas e tente novamente.');
    $('saveBtn').disabled=false;
    return;
   }

   const linkedFuture=[...existingFuture,...legacyMatches];
   const missingMonths=repeatMonths.filter(key=>key!==item.mes&&!coveredMonths.has(key));

   // A opção mensal e o mês final já foram escolhidos no formulário; criar apenas as ocorrências ausentes sem popup.

   if(editingId)await sendRawSave(item);
   for(const existingItem of linkedFuture){
    const c=decodeCategory(existingItem.categoria);
    const category=encodeCategory(c.description,c.nature||'Fixa',existingItem.tipo,c.important,seriesId,seriesEnd,$('expenseCategory').value,c.paymentCode,c.paymentKind);
    if(category!==existingItem.categoria||existingItem.categoriaDespesa!==$('expenseCategory').value)await sendRawSave({...existingItem,categoria:category,categoriaDespesa:$('expenseCategory').value});
   }

   const localSeriesEntries=[];
   if(editingId){
    localSeriesEntries.push(item);
    for(const existingItem of linkedFuture){
     const c=decodeCategory(existingItem.categoria);
     const category=encodeCategory(c.description,c.nature||'Fixa',existingItem.tipo,c.important,seriesId,seriesEnd,$('expenseCategory').value,c.paymentCode,c.paymentKind);
     localSeriesEntries.push({...existingItem,categoria:category,categoriaDespesa:$('expenseCategory').value});
    }
   }
   let saved=0;
   try{
    const monthsToCreate=editingId?missingMonths:repeatMonths;
    for(const monthKey of monthsToCreate){
     const occurrence={...item,id:undefined,mes:monthKey,pago:monthKey===item.mes?item.pago:false};
     await sendRawSave(occurrence);
     localSeriesEntries.push(occurrence);
     saved++;
    }
   }catch(error){
    if(localSeriesEntries.length)applySavedEntriesLocally(localSeriesEntries);
    toast('Foram criadas '+saved+' ocorrência(s). '+error.message,true);
    throw error;
   }
   if(localSeriesEntries.length)applySavedEntriesLocally(localSeriesEntries);

   toast(editingId?'Despesa mensal atualizada.':'Despesa mensal criada.');
   return;
  }

  if(editingId){
   await sendRawSave(item);
   applySavedEntryLocally(item);
   toast('Despesa salva');
  }else{
   const result=await post({action:'save',item},false);
   if(result){
    applySavedEntryLocally(item);
    toast('Salvo');
   }else{
    render();
    return;
   }
  }
  }catch(error){
  toast('Não foi possível concluir a alteração: '+error.message,true);
 }finally{
  writeInFlight=false;
  $('saveBtn').disabled=false;
  // Cancelar a confirmação não alterou a planilha; nos demais casos, atualizar em segundo plano.
  if(!cancelledSeriesRemoval)void load();
 }
});


$('deleteBtn').addEventListener('click',()=>{
 if(!editingId)return;
 setPendingDeleteState(!pendingDelete);
 toast(pendingDelete?'Exclusão marcada. Clique em Salvar exclusão para continuar.':'Exclusão desmarcada.');
});

$('list').addEventListener('click',handleRowClick);
$('incomeList').addEventListener('click',handleRowClick);

$('searchToggle').addEventListener('click',()=>{
 if($('transactionSearch').classList.contains('search-collapsed'))setTransactionSearchOpen(true);
 $('listSearch').focus();
});
document.addEventListener('click',e=>{
 const wrapper=$('transactionSearch');
 if(!wrapper||wrapper.classList.contains('search-collapsed'))return;
 if(wrapper.contains(e.target))return;
 if(!$('listSearch').value.trim())setTransactionSearchOpen(false);
});
$('listSearch').addEventListener('input',()=>{
 $('clearSearch').hidden=!$('listSearch').value;
 render();
});
$('clearSearch').addEventListener('click',()=>{
 $('listSearch').value='';
 $('clearSearch').hidden=true;
 render();
 $('listSearch').focus();
});
$('incomeSearchToggle').addEventListener('click',()=>{
 setIncomeSearchOpen($('incomeSearchWrap').classList.contains('search-collapsed'));
});
$('incomeSearch').addEventListener('keydown',e=>{if(e.key==='Escape')setIncomeSearchOpen(false)});
$('incomeSearch').addEventListener('input',()=>{
 $('clearIncomeSearch').hidden=!$('incomeSearch').value;
 render();
});
$('clearIncomeSearch').addEventListener('click',()=>{
 $('incomeSearch').value='';
 $('clearIncomeSearch').hidden=true;
 render();
 $('incomeSearch').focus();
});
$('incomeFilters').addEventListener('click',e=>{
 const button=e.target.closest('[data-income-filter]');
 if(!button)return;
 incomeFilter=button.dataset.incomeFilter;
 [...$('incomeFilters').children].forEach(item=>item.classList.toggle('on',item===button));
 render();
});
$('filterToggle').addEventListener('click',()=>{
 const panel=$('advancedFilters');
 const opening=panel.hidden;
 panel.hidden=!opening;
 $('filterToggle').setAttribute('aria-expanded',String(opening));
 $('filterChevron').textContent=opening?'⌃':'⌄';
});
$('natureFilterOptions').addEventListener('click',e=>{
 const button=e.target.closest('[data-detail-filter]');
 if(!button)return;
 detailFilter=button.dataset.detailFilter;
 updateAdvancedFilterUI();
 render();
});
$('amountFilterOptions').addEventListener('click',e=>{
 const button=e.target.closest('[data-amount-filter]');
 if(!button)return;
 amountFilter=Number(button.dataset.amountFilter)||0;
 updateAdvancedFilterUI();
 render();
});
$('categoryFilters').addEventListener('click',e=>{
 const button=e.target.closest('[data-category-filter]');
 if(!button)return;
 const key=button.dataset.categoryFilter;
 if(key==='all')selectedCategoryFilters.clear();
 else if(selectedCategoryFilters.has(key))selectedCategoryFilters.delete(key);
 else selectedCategoryFilters.add(key);
 render();
 updateAdvancedFilterUI();
});
$('importantFilterOption').addEventListener('click',()=>{
 importantFilter=!importantFilter;
 updateAdvancedFilterUI();
 render();
});
$('clearAdvancedFilters').addEventListener('click',()=>{
 detailFilter='all';
 amountFilter=0;
 importantFilter=false;
 selectedCategoryFilters.clear();
 updateAdvancedFilterUI();
 render();
});
updateAdvancedFilterUI();

$('filters').addEventListener('click',e=>{
 const b=e.target.closest('[data-filter]');
 if(!b)return;

 filter=b.dataset.filter;
 [...$('filters').children].forEach(x=>x.classList.toggle('on',x===b));
 render();
});

$('refreshBtn').addEventListener('click',async()=>{
 if(pendingPaymentChanges.size&&!await flushPaymentChanges())return;
 const button=$('refreshBtn');
 button.classList.add('refreshing');
 try{
  await load();
 }finally{
  button.classList.remove('refreshing');
 }
});


$('fMonth').addEventListener('change',()=>{
 if(!$('repeatUntil').value||$('repeatUntil').value<$('fMonth').value){
  $('repeatUntil').value=monthOffset($('fMonth').value,11);
 }
});
$('repeatMonthly').addEventListener('change',()=>{
 if($('repeatMonthly').checked){$('deferredInstallments').checked=false;$('installmentCountWrap').hidden=true;}
 $('recurrenceUntilWrap').hidden=!$('repeatMonthly').checked;
 $('monthlyRecurrenceNote').hidden=!$('repeatMonthly').checked;
 $('installmentNote').hidden=true;
 $('fMonthLabel').textContent='Mês';
});
$('deferredInstallments').addEventListener('change',()=>{
 if($('deferredInstallments').checked){$('repeatMonthly').checked=false;$('recurrenceUntilWrap').hidden=true;}
 $('installmentCountWrap').hidden=!$('deferredInstallments').checked;
 $('installmentNote').hidden=!$('deferredInstallments').checked;
 $('monthlyRecurrenceNote').hidden=true;
 $('fMonthLabel').textContent=$('deferredInstallments').checked?'Mês da primeira parcela':'Mês';
});


document.querySelectorAll('#saveBudget, #mobile-saveBudget').forEach(button=>button.addEventListener('click',saveOverviewBudget));
$('connectBtn').addEventListener('click',async()=>{
 const url=$('apiUrl').value.trim();

 if(!url){
  message('connectionMessage','Cole a URL do Web App.',true);
  return;
 }
 if(!/^https:\/\/script\.google\.com\/macros\/s\/[^\s]+\/exec(?:[?#].*)?$/i.test(url)){
  message('connectionMessage','A URL não parece ser um endereço válido do Google Apps Script publicado como Web App (/exec).',true);
  return;
 }

 stored=url;
 try{localStorage.setItem(STORAGE_KEY,url)}catch(e){}
 message('connectionMessage','URL salva. Testando a conexão com a planilha…');
 const connected=await load();
 if(connected)message('connectionMessage','Conexão confirmada. Planilha sincronizada neste navegador.');
 });


};

// Mantém a área segura e a barra do navegador alinhadas ao tema ativo.
(function syncSystemThemeColor(){
 const root=document.documentElement;
 const meta=document.querySelector('meta[name="theme-color"]');
 const mobile=window.__appProfile==='mobile';
 const media=window.matchMedia('(prefers-color-scheme: dark)');
 const update=()=>{
  if(!meta)return;
  const color=mobile
   ?getComputedStyle(root).getPropertyValue('--bg').trim()||'#f2f2f7'
   :(media.matches?'#090e14':'#f3f6fa');
  meta.setAttribute('content',color);
 };
 update();
 if(media.addEventListener)media.addEventListener('change',update);
 else if(media.addListener)media.addListener(update);
 if(mobile&&window.MutationObserver){
  new MutationObserver(update).observe(root,{attributes:true,attributeFilter:['data-theme']});
 }
})();



/* Mede a área real da janela e atualiza o perfil ao redimensionar/orientar. */
(function syncViewportProfile(){
 const root=document.documentElement;
 const update=()=>{
  const width=Math.round(window.innerWidth||root.clientWidth||0);
  const height=Math.round(window.innerHeight||root.clientHeight||0);
  const visualHeight=Math.round(window.visualViewport?.height||height);
  const visualTop=Math.round(window.visualViewport?.offsetTop||0);
  const ratio=height?width/height:1;
  root.style.setProperty('--app-viewport-width',width+'px');
  root.style.setProperty('--app-viewport-height',height+'px');
  root.style.setProperty('--visual-viewport-height',visualHeight+'px');
  root.style.setProperty('--visual-viewport-offset-top',visualTop+'px');
  root.style.setProperty('--app-viewport-ratio',ratio.toFixed(3));
  root.dataset.screenShape=ratio>=1.6?'wide':ratio>=1.25?'balanced':'tall';
  root.dataset.screenClass=width>=1650?'large':width>=1100?'desktop':width>=700?'tablet':'mobile';
 };
 update();
 window.addEventListener('resize',update,{passive:true});
 window.addEventListener('orientationchange',update,{passive:true});
 if(window.visualViewport)window.visualViewport.addEventListener('resize',update,{passive:true});
})();



/* Apresentação e ações da atualização compartilhada. */
function setDisplayedVersionRows() {
  const updateVersion = $('manualUpdateCurrentVersion');
  if (updateVersion) {
    updateVersion.textContent =
      'Versões instaladas · Shared v' +
      APP_VERSION +
      (APP_PROFILE === 'mobile' ? ' · Mobile v' + APP_PROFILE_VERSION : '');
  }
  const profileLabel = APP_PROFILE === 'mobile' ? 'Mobile' : 'Desktop';
  const rows = [
    { appId: 'settingsAppVersion', serviceId: 'settingsServiceVersion', appLabel: 'Versão do app (' + profileLabel + ')' },
    { appId: 'aboutAppVersion', serviceId: 'aboutServiceVersion', appLabel: 'Versão do app (' + profileLabel + ')' }
  ];
  rows.forEach((item) => {
    const appValue = $(item.appId);
    if (!appValue) return;
    const appRow = appValue.closest('.app-update-current-line');
    if (!appRow) return;
    const appLabel = appRow.querySelector('span');
    if (appLabel) appLabel.textContent = item.appLabel;
    appValue.textContent = 'v' + APP_PROFILE_VERSION;
    let serviceValue = $(item.serviceId);
    if (!serviceValue) {
      const serviceRow = document.createElement('div');
      serviceRow.className = 'app-update-current-line';
      const label = document.createElement('span');
      label.textContent = 'Versão do serviço (Shared)';
      serviceValue = document.createElement('strong');
      serviceValue.id = item.serviceId;
      serviceRow.append(label, serviceValue);
      appRow.insertAdjacentElement('afterend', serviceRow);
    }
    serviceValue.textContent = 'v' + APP_VERSION;
  });
}

function initAppUpdateChecker() {
  appUpdateDismissedVersion = '';
  setDisplayedVersionRows();
  const updatedAt = document.querySelector('[data-header-profile]')?.dataset.appUpdatedAt;
  const updatedTime = updatedAt ? new Date(updatedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
  const updateDate = updatedAt ? new Date(updatedAt) : null;
  const updateDateLabel =
    updateDate && !Number.isNaN(updateDate.getTime())
      ? updateDate.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
      : 'Não disponível';

  if ($('settingsAppUpdatedAt')) $('settingsAppUpdatedAt').textContent = updateDateLabel;
  if ($('headerAppVersion')) $('headerAppVersion').textContent = updatedTime ? 'Atualizado às ' + updatedTime : '';
  if ($('sidebarAppVersion')) $('sidebarAppVersion').textContent = updatedTime ? 'Atualizado às ' + updatedTime : '';

  if (APP_PROFILE === 'mobile') window.initMobileAppUpdateBindings?.();
  else window.initDesktopAppUpdateBindings?.();

  $('updateNowBtn')?.addEventListener('click', async () => {
    if (!appUpdatePending) return;
    if (APP_PROFILE === 'mobile' && isMobileUpdatesViewActive() && !mobileUpdateStageReady) return;
    const mobileInstall = APP_PROFILE === 'mobile' && isMobileUpdatesViewActive();
    const nowBtn = $('updateNowBtn');
    const laterBtn = $('updateLaterBtn');
    if (nowBtn) {
      nowBtn.disabled = true;
      nowBtn.textContent = 'Atualizando…';
    }
    if (laterBtn) laterBtn.disabled = true;

    if (mobileInstall && !(await window.prepareMobileAppUpdateInstall?.(appUpdatePending, nowBtn, laterBtn))) return;

    $('updateOverlay')?.querySelector('.update-card')?.classList.add('is-updating');
    const feedback = $('updateActionFeedback');
    if (APP_PROFILE === 'mobile' && feedback) {
      feedback.textContent = 'Preparando a atualização…';
      feedback.hidden = false;
    }

    try {
      const target = new URL(window.location.href);
      target.searchParams.set('_app_update', Date.now().toString());
      target.searchParams.set('target', appUpdatePending.version);
      target.searchParams.set('updateType', appUpdatePending.type);
      window.location.replace(target.toString());
    } catch (_) {
      window.location.reload();
    }
  });

  $('updateLaterBtn')?.addEventListener('click', () => {
    if (appUpdatePending) appUpdateDismissedVersion = appUpdatePending.key;
    closeAppUpdate();
  });

}



/* Exportação e composição dos relatórios para o usuário. */
function downloadSettingsFile(content, type, filename) {
  const blob = new Blob(['\ufeff' + content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function exportMonthPdf() {
  const monthEntries = entries.filter((item) => item.mes === month);
  const reportMonth = monthLabel(month);
  const totalIncome = sum(monthEntries.filter((item) => item.tipo === 'Entrada'));
  const totalExpenses = sum(monthEntries.filter((item) => item.tipo !== 'Entrada'));
  const balance = totalIncome - totalExpenses;
  const paidIncome = sum(monthEntries.filter((item) => item.tipo === 'Entrada' && item.pago));
  const pendingIncome = sum(monthEntries.filter((item) => item.tipo === 'Entrada' && !item.pago));
  const paidExpenses = sum(monthEntries.filter((item) => item.tipo !== 'Entrada' && item.pago));
  const pendingExpenses = sum(monthEntries.filter((item) => item.tipo !== 'Entrada' && !item.pago));

  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    toast('O navegador bloqueou o relatório. Permita pop-ups para este aplicativo e tente novamente.', true);
    return;
  }

  const rows = monthEntries.slice().sort((a, b) => {
    if (a.tipo !== b.tipo) return a.tipo === 'Entrada' ? 1 : -1;
    return decodeCategory(a.categoria).description.localeCompare(decodeCategory(b.categoria).description, 'pt-BR');
  });

  const tableRows = rows
    .map((item) => {
      const info = decodeCategory(item.categoria);
      const isIncome = item.tipo === 'Entrada';
      const category = isIncome ? 'Entrada' : info.category || inferExpenseCategory(info.description) || 'Sem categoria';
      const nature = isIncome ? '—' : info.nature || '—';
      return (
        '<tr><td><span class="type ' +
        (isIncome ? 'income' : 'expense') +
        '">' +
        (isIncome ? 'Entrada' : 'Despesa') +
        '</span></td>' +
        '<td><strong>' +
        safe(info.description || 'Sem descrição') +
        (info.important ? ' ★' : '') +
        '</strong></td>' +
        '<td>' +
        safe(category) +
        (nature !== '—' ? '<small>' + safe(nature) + '</small>' : '') +
        '<small>' +
        safe(item.pessoa || '—') +
        '</small></td>' +
        '<td><span class="status ' +
        (item.pago ? 'paid' : 'pending') +
        '">' +
        (item.pago ? (isIncome ? 'Recebida' : 'Paga') : isIncome ? 'A receber' : 'Pendente') +
        '</span></td>' +
        '<td class="amount ' +
        (isIncome ? 'positive' : '') +
        '">' +
        (isIncome ? '+ ' : '− ') +
        safe(money(item.valor)) +
        '</td></tr>'
      );
    })
    .join('');

  const generatedAt = new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  const html =
    '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Meu Dinheiro · ' +
    safe(reportMonth) +
    '</title><style>' +
    '*{box-sizing:border-box}html{background:#edf2f7}body{margin:0;background:#edf2f7;color:#172334;font:13px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif}.page{width:min(820px,calc(100% - 36px));margin:24px auto;padding:24px;background:#fff;border:1px solid #e1e8ef;border-radius:18px;box-shadow:0 12px 36px rgba(25,45,70,.08)}' +
    '.top{display:flex;justify-content:space-between;align-items:flex-start;gap:20px;padding-bottom:14px;border-bottom:3px solid #2478bd}.brand{font-size:11px;font-weight:850;letter-spacing:2px;color:#2478bd;text-transform:uppercase}.title{margin:7px 0 4px;font-size:28px;line-height:1.15;letter-spacing:-.8px}.subtitle{margin:0;color:#6c7b8b;font-size:12px}.period{padding:10px 14px;border:1px solid #dce5ed;border-radius:11px;background:#f5f8fb;color:#526579;font-size:11px;font-weight:750;white-space:nowrap}' +
    '.summary{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px;margin:14px 0 10px}.metric{min-width:0;padding:11px 13px;border:1px solid #e2e9f0;border-radius:13px;background:#f8fafc}.metric span{display:block;color:#6b7a8a;font-size:10px;font-weight:800;letter-spacing:.7px;text-transform:uppercase}.metric strong{display:block;margin-top:4px;font-size:18px;line-height:1.2;overflow-wrap:anywhere}.metric.income strong{color:#16865f}.metric.expense strong{color:#c34c55}.metric.balance strong{color:' +
    (balance >= 0 ? '#16865f' : '#c34c55') +
    '}' +
    '.details{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin:0 0 16px}.detail{min-width:0;padding:8px 11px;border-radius:10px;background:#f1f5f8}.detail span{display:block;color:#758497;font-size:10px}.detail strong{display:block;margin-top:2px;font-size:12px;color:#263548}.section-title{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 7px}.section-title h2{margin:0;font-size:16px;letter-spacing:-.2px}.section-title span{color:#758497;font-size:11px}' +
    'table{width:100%;table-layout:fixed;border-collapse:collapse;font-size:9px}th{padding:6px 6px;background:#eef3f7;color:#53677d;text-align:left;font-size:9px;letter-spacing:.45px;text-transform:uppercase;border-bottom:1px solid #dce5ed}td{padding:5px 6px;border-bottom:1px solid #e8edf2;vertical-align:middle;overflow-wrap:anywhere}td strong{font-size:10px;font-weight:750}td small{display:block;margin-top:2px;color:#8290a0;font-size:8px}th:nth-child(1){width:12%}th:nth-child(2){width:31%}th:nth-child(3){width:25%}th:nth-child(4){width:15%}th:nth-child(5){width:17%}.type,.status{display:inline-block;padding:4px 7px;border-radius:6px;font-size:9px;font-weight:750;white-space:normal}.type.income{background:#e6f5ee;color:#16865f}.type.expense{background:#fff0ed;color:#b94c46}.status.paid{background:#eaf5ef;color:#16865f}.status.pending{background:#fff5df;color:#986b16}.amount{text-align:right;white-space:nowrap;font-weight:800;font-variant-numeric:tabular-nums;overflow-wrap:normal}.amount.positive{color:#16865f}.empty{padding:28px;text-align:center;color:#758497;background:#f8fafc;border:1px dashed #d5dee8;border-radius:10px}.footer{display:flex;justify-content:space-between;gap:12px;margin-top:14px;padding-top:8px;border-top:1px solid #e3e9ef;color:#8793a1;font-size:9px}' +
    '.actions{position:sticky;top:0;z-index:2;display:flex;justify-content:flex-end;gap:9px;padding:14px max(18px,calc((100% - 1120px)/2));background:rgba(237,242,247,.94);backdrop-filter:blur(12px)}.actions button{min-height:42px;padding:10px 17px;border:0;border-radius:10px;background:#176fc1;color:#fff;font-weight:750;font-size:12px;cursor:pointer}.actions .secondary{background:#e4ebf2;color:#34485d}' +
    '@page{size:A4 portrait;margin:10mm}@media print{html,body{background:#fff}.page{width:100%;max-width:none;margin:0;padding:0;border:0;border-radius:0;box-shadow:none}.actions{display:none}.metric,.detail,th,.period{-webkit-print-color-adjust:exact;print-color-adjust:exact}tr{break-inside:avoid;page-break-inside:avoid}.section-title{break-after:avoid}thead{display:table-header-group}}' +
    '@media(max-width:650px){.page{width:100%;margin:0;padding:20px 14px;border:0;border-radius:0;box-shadow:none}.title{font-size:23px}.summary{gap:7px}.metric{padding:11px 9px}.metric span{font-size:9px}.metric strong{font-size:14px}.details{grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin-bottom:20px}.detail{padding:9px}.top{gap:9px}.period{padding:8px;font-size:9px}.section-title h2{font-size:14px}table{font-size:9px}th,td{padding:7px 4px}th{font-size:8px;letter-spacing:0}td strong{font-size:9px}.type,.status{padding:3px 4px;font-size:8px}.amount{font-size:9px}.actions{padding:10px 14px}.actions button{flex:1;padding:9px 8px;font-size:11px}}' +
    '</style></head><body><div class="actions"><button class="secondary" id="closeReport" type="button">Fechar</button><button class="secondary" id="downloadReport" type="button">Baixar PDF</button><button id="printReport" type="button">Imprimir</button></div><main class="page">' +
    '<header class="top"><div><div class="brand">Meu Dinheiro</div><h1 class="title">Relatório financeiro</h1><p class="subtitle">Resumo de movimentações e situação financeira do período</p></div><div class="period">' +
    safe(reportMonth) +
    '</div></header>' +
    '<section class="summary"><div class="metric income"><span>Total de entradas</span><strong>' +
    safe(money(totalIncome)) +
    '</strong></div><div class="metric expense"><span>Total de despesas</span><strong>' +
    safe(money(totalExpenses)) +
    '</strong></div><div class="metric balance"><span>Saldo do mês</span><strong>' +
    safe(money(balance)) +
    '</strong></div></section>' +
    '<section class="details"><div class="detail"><span>Entradas recebidas</span><strong>' +
    safe(money(paidIncome)) +
    '</strong></div><div class="detail"><span>Entradas a receber</span><strong>' +
    safe(money(pendingIncome)) +
    '</strong></div><div class="detail"><span>Despesas pagas</span><strong>' +
    safe(money(paidExpenses)) +
    '</strong></div><div class="detail"><span>Despesas pendentes</span><strong>' +
    safe(money(pendingExpenses)) +
    '</strong></div></section>' +
    '<section><div class="section-title"><h2>Lançamentos do mês</h2><span>' +
    rows.length +
    ' ' +
    (rows.length === 1 ? 'registro' : 'registros') +
    '</span></div>' +
    (rows.length
      ? '<table><thead><tr><th>Tipo</th><th>Descrição</th><th>Categoria / pessoa</th><th>Status</th><th style="text-align:right">Valor</th></tr></thead><tbody>' +
        tableRows +
        '</tbody></table>'
      : '<div class="empty">Nenhum lançamento cadastrado neste mês.</div>') +
    '</section><footer class="footer"><span>Documento gerado pelo Meu Dinheiro</span><span>Gerado em ' +
    safe(generatedAt) +
    '</span></footer></main><script>' +
    'document.getElementById("printReport").addEventListener("click",function(){if(typeof window.print==="function"){window.focus();window.print()}else{alert("A impressão não está disponível neste navegador. Abra o relatório no Safari e tente novamente.")}});' +
    'document.getElementById("downloadReport").addEventListener("click",async function(){var button=this;button.disabled=true;button.textContent="Preparando PDF…";try{if(typeof html2pdf!=="function")throw new Error("A ferramenta de PDF não foi carregada. Verifique a conexão e tente novamente.");await html2pdf().set({margin:[8,8,8,8],filename:"meu-dinheiro-relatorio-' +
    safe(reportMonth).replace(/[^a-zA-Z0-9]+/g, '-') +
    '.pdf",image:{type:"jpeg",quality:0.96},html2canvas:{scale:2,useCORS:true,backgroundColor:"#ffffff",scrollY:0},jsPDF:{unit:"mm",format:"a4",orientation:"portrait"},pagebreak:{mode:["css","legacy"]}}).from(document.querySelector(".page")).save();}catch(error){alert(error.message||"Não foi possível baixar o PDF. Use a opção Imprimir.");}finally{button.disabled=false;button.textContent="Baixar PDF";}});' +
    'document.getElementById("closeReport").addEventListener("click",function(){window.close()});' +
    '<\/script><script src="https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js"><\/script></body></html>';

  try {
    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
    try {
      printWindow.focus();
    } catch (_) {}
    toast('Relatório preparado. Você pode baixar o PDF ou imprimir.');
  } catch (_) {
    printWindow.close();
    toast('Não foi possível preparar o relatório em PDF.', true);
  }
}
function exportLoadedEntriesCsv() {
  if (!entries.length) {
    toast('Não há lançamentos carregados para exportar.', true);
    return;
  }
  const fields = ['id', 'mes', 'pessoa', 'tipo', 'categoria', 'categoriaDespesa', 'valor', 'pago'];
  const quote = (value) => '"' + String(value ?? '').replace(/"/g, '""') + '"';
  const csv = [
    fields.join(';'),
    ...entries.map((row) =>
      fields
        .map((key) =>
          quote(
            key === 'valor'
              ? Number(row[key] || 0).toFixed(2).replace('.', ',')
              : key === 'pago'
                ? row[key]
                  ? 'Sim'
                  : 'Não'
                : row[key]
          )
        )
        .join(';')
    )
  ].join('\r\n');
  downloadSettingsFile(csv, 'text/csv;charset=utf-8', 'meu-dinheiro-lancamentos.csv');
  toast('Arquivo CSV preparado');
}
function exportLoadedEntriesJson() {
  if (!entries.length) {
    toast('Não há lançamentos carregados para salvar.', true);
    return;
  }
  const data = {
    app: 'Meu Dinheiro',
    version: APP_VERSION,
    exportedAt: new Date().toISOString(),
    month,
    entries
  };
  downloadSettingsFile(JSON.stringify(data, null, 2), 'application/json;charset=utf-8', 'meu-dinheiro-backup.json');
  toast('Backup JSON preparado');
}


/* Estado de filtros e meta do painel, associados à interface. */
let amountFilter = 0;

function visible(list){
 const rawQuery=($('listSearch')?.value||'').trim();
 const query=searchText(rawQuery);
 return list.filter(x=>{
  if(filter==='pending'&&x.pago)return false;
  if(filter==='paid'&&!x.pago)return false;
  if(filter==='income'&&x.tipo!=='Entrada')return false;

  const category=decodeCategory(x.categoria);
  if(detailFilter==='fixed'&&(x.tipo==='Entrada'||category.nature!=='Fixa'))return false;
  if(detailFilter==='variable'&&(x.tipo==='Entrada'||category.nature!=='Variável'))return false;
  if(importantFilter&&!category.important)return false;
  if(amountFilter>0&&Number(x.valor)>amountFilter)return false;
  if(selectedCategoryFilters.size){
   const effectiveCategory=category.category||inferExpenseCategory(category.description)||'Sem categoria';
   if(!selectedCategoryFilters.has(effectiveCategory))return false;
  }

  if(query){
   const state=x.pago?'pago paga quitado quitada recebido recebida':'pendente em aberto nao pago nao paga';
   const typeText=x.tipo==='Entrada'?'entrada receita renda':(category.nature==='Fixa'?'despesa fixa gasto fixo':category.nature==='Variável'?'despesa variavel gasto variavel':'despesa gasto');
   const amountText=money(x.valor);
   const text=[category.description,x.pessoa,x.tipo,category.nature,typeText,state,amountText].map(searchText).join(' ');
   const digitsQuery=query.replace(/\D/g,'');
   const digitsText=text.replace(/\\D/g,'')+' '+String(Number(x.valor)||0).replace(/\\D/g,'');
   if(!text.includes(query)&&!(digitsQuery.length>0&&digitsText.includes(digitsQuery)))return false;
  }
  return true;
 });
}

let incomeFilter='all';

function visibleIncome(list){
 const query=searchText($('incomeSearch')?.value||'');
 return list.filter(x=>{
  if(x.tipo!=='Entrada')return false;
  if(incomeFilter==='pending'&&x.pago)return false;
  if(incomeFilter==='received'&&!x.pago)return false;
  if(query){
   const category=decodeCategory(x.categoria);
   const state=x.pago?'recebida recebidas recebido recebidos pago paga':'a receber pendente pendentes em aberto';
   const searchable=[category.description,x.pessoa,'entrada receita renda',state,money(x.valor)].map(searchText).join(' ');
   const digitsQuery=query.replace(/\\D/g,'');
   const digitsText=searchable.replace(/\\D/g,'');
   if(!searchable.includes(query)&&!(digitsQuery&&digitsText.includes(digitsQuery)))return false;
  }
  return true;
 });
}


async function saveOverviewBudget(){
 const target=Number($('budgetInput').value);
 if(!(target>0)){
  toast('Informe uma meta maior que zero.',true);
  $('budgetInput').focus();
  return;
 }
 if(!api()){
  toast('Conecte o aplicativo à planilha para sincronizar a meta.',true);
  return;
 }
 const saved=await post({action:'saveBudget',month,value:target},true);
 if(!saved)return;
 monthlyBudgets[month]=target;
 renderAnalytics(entries.filter(x=>x.mes===month));
 toast('Meta sincronizada com todos os dispositivos');
}




window.isEntrySheetOpen=()=>!$('overlay').hidden;


/* Feedback e ponte de eventos exclusivos do desktop. */
function setStatus(t,ok){
 const syncing=/atualizando|sincronizando/i.test(t);
 $('statusText').textContent=ok?'Conectada':t;
 $('headerDateText').textContent=new Date().toLocaleDateString('pt-BR');
 $('status').className='status'+(ok?'':' off')+(syncing?' syncing':'');
 if(syncing)$('headerLastSyncText').textContent='Sincronizando...';
 if($('sidebarStatusText'))$('sidebarStatusText').textContent=t;
 if($('sidebarStatusDot'))$('sidebarStatusDot').className='sidebar-status-dot'+(ok?'':' off');
}

function setLastSyncLabel(text,headerText=text){
 if($('lastSyncText'))$('lastSyncText').textContent=text;
 if($('headerLastSyncText'))$('headerLastSyncText').textContent=headerText;
}

function message(id,t,err=false){
 if(!$(id))return;
 $(id).textContent=t;
 $(id).className='msg'+(err?' error':'');
}

let tt;
let summaryToastTimer;
function toast(t,err=false){
 const el=$('toast');
 el.replaceChildren();
 const icon=document.createElement('span');
 icon.className='toast-icon';
 icon.setAttribute('aria-hidden','true');
 const text=document.createElement('span');
 text.className='toast-message';
 text.textContent=t;
 el.append(icon,text);
 el.className='toast show'+(err?' err':'');
 clearTimeout(tt);
 tt=setTimeout(()=>{el.className='toast'},err?7000:3600);
}


let appDialogResolver=null;
function showAppDialog(message,confirmMode=false){
 const overlay=$('appDialogOverlay');
 const title=$('appDialogTitle');
 const content=$('appDialogMessage');
 const actions=$('appDialogActions');
 if(appDialogResolver)appDialogResolver(false);
 title.textContent=confirmMode?'Confirmação':'Aviso';
 content.textContent=String(message??'').replace(/\\n/g,'\n');
 actions.replaceChildren();
 return new Promise(resolve=>{
  appDialogResolver=resolve;
  const finish=value=>{
   if(!appDialogResolver)return;
   const done=appDialogResolver;
   appDialogResolver=null;
   overlay.classList.remove('open','pix-confirmation');
   setTimeout(()=>{overlay.hidden=true},180);
   done(value);
  };
  if(confirmMode){
   const cancel=document.createElement('button');
   cancel.type='button';cancel.className='app-dialog-cancel';cancel.textContent='Cancelar';
   cancel.addEventListener('click',()=>finish(false));
   actions.appendChild(cancel);
  }
  const accept=document.createElement('button');
  accept.type='button';accept.className='app-dialog-accept';
  accept.textContent=confirmMode?'OK':'Entendi';
  accept.addEventListener('click',()=>finish(true));
  actions.appendChild(accept);
  overlay.hidden=false;
  requestAnimationFrame(()=>overlay.classList.add('open'));
  accept.focus();
 });
}
function appAlert(message){return showAppDialog(message,false)}
function appConfirm(message){return showAppDialog(message,true)}
$('appDialogOverlay').addEventListener('click',event=>{
 if(event.target===$('appDialogOverlay')){
  const confirmMode=$('appDialogActions').children.length>1;
  if(appDialogResolver){const done=appDialogResolver;appDialogResolver=null;$('appDialogOverlay').classList.remove('open');setTimeout(()=>$('appDialogOverlay').hidden=true,180);done(!confirmMode);}
 }
});
document.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&!$('appDialogOverlay').hidden&&appDialogResolver){
  const confirmMode=$('appDialogActions').children.length>1;
  const done=appDialogResolver;appDialogResolver=null;$('appDialogOverlay').classList.remove('open');setTimeout(()=>$('appDialogOverlay').hidden=true,180);done(!confirmMode);
 }
});


(function installUIBridge(){
 const bridge={
  profile:window.__appProfile||'desktop',
  handlers:Object.create(null),
  registered:false,
  initializing:false,
  pending:{render:false,view:null,feedback:[]},

  _call(name,...args){
   const handler=this.handlers[name];
   if(typeof handler!=='function')return undefined;
   try{return handler(...args);}
   catch(error){
    console.error('[uiBridge:'+name+']',error);
    return undefined;
   }
  },

  register(profile,handlers){
   this.profile=profile==='mobile'||profile==='desktop'?profile:(window.__appProfile||'desktop');
   this.handlers=Object.assign(Object.create(null),handlers||{});
   this.registered=true;
   this.initializing=true;
   try{
    this._call('applyPrivacy');
    if(this.pending.view!==null){
     const pendingView=this.pending.view;
     this.pending.view=null;
     this._call('switchView',pendingView,{silent:true});
    }
   }finally{
    this.initializing=false;
   }

   if(this.pending.render){
    this.pending.render=false;
    this.render();
   }

   const queuedFeedback=this.pending.feedback.splice(0);
   queuedFeedback.forEach(([kind,data])=>this.feedback(kind,data));
   return this;
  },

  notify(eventName,payload){
   if(!this.registered||this.initializing){
    this.pending.render=true;
    return;
   }
   if(typeof this.handlers.onStateChange==='function'){
    this._call('onStateChange',eventName,payload);
   }else{
    this.render(payload);
   }
  },

  render(payload){
   if(!this.registered||this.initializing||typeof this.handlers.render!=='function'){
    this.pending.render=true;
    return;
   }
   this._call('render',payload);
  },

  switchView(viewName,payload){
   if(!this.registered||this.initializing||typeof this.handlers.switchView!=='function'){
    this.pending.view=viewName;
    return;
   }
   this._call('switchView',viewName,payload);
  },

  feedback(kind,data){
   if(!this.registered||typeof this.handlers.feedback!=='function'){
    this.pending.feedback.push([kind,data]);
    if(this.pending.feedback.length>20)this.pending.feedback.shift();
    return;
   }
   this._call('feedback',kind,data||{});
  },

  confirm(options){
   const message=typeof options==='string'?options:String(options&&options.message||'');
   if(!this.registered||typeof this.handlers.confirm!=='function'){
    try{return Promise.resolve(window.confirm(message));}
    catch(error){console.error('[uiBridge:confirm]',error);return Promise.resolve(false);}
   }
   try{
    return Promise.resolve(this.handlers.confirm(message)).then(Boolean, error=>{
     console.error('[uiBridge:confirm]',error);
     return false;
    });
   }catch(error){
    console.error('[uiBridge:confirm]',error);
    return Promise.resolve(false);
   }
  }
 };

 window.__uiBridge=bridge;
})();


/* Navegação exclusiva do perfil desktop. */
/* Navegação Prism — estrutura e animações do código de referência, integrada às telas do Gastos. */
const TABS = [
  { key: 'home', label: 'Início', view: 'overview' },
  { key: 'general', label: 'Geral', view: 'geral' },
  { key: 'income', label: 'Entradas', view: 'income' },
  { key: 'expense', label: 'Despesas', view: 'transactions' },
  { key: 'settings', label: 'Ajustes', view: 'connection' }
];
const ICONS = {
  general: '<path d="M3 3h8v8H3zM13 3h8v5h-8zM13 10h8v11h-8zM3 13h8v8H3z"/>',
  home: '<path d="M3 10.5 12 3l9 7.5V20a1.5 1.5 0 0 1-1.5 1.5H15v-6a1.5 1.5 0 0 0-1.5-1.5h-3A1.5 1.5 0 0 0 9 15.5v6H4.5A1.5 1.5 0 0 1 3 20z"/>',
  income: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8m-3.5-3.5L12 16l3.5-3.5"/>',
  expense: '<circle cx="12" cy="12" r="9"/><path d="M12 16V8m-3.5 3.5L12 8l3.5 3.5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>'
};
const prismBar = document.getElementById('prismBar');
const prismTabs = [];
const sidebar = document.getElementById('appSidebar');
const desktopSvgNS = 'http://www.w3.org/2000/svg';
const desktopShape = document.createElementNS(desktopSvgNS, 'svg');
const desktopPath = document.createElementNS(desktopSvgNS, 'path');
desktopShape.setAttribute('class', 'desktop-nav-shape');
desktopShape.setAttribute('aria-hidden', 'true');
desktopShape.appendChild(desktopPath);
const desktopPill = document.createElement('div');
desktopPill.className = 'desktop-nav-pill';
desktopPill.setAttribute('aria-hidden', 'true');
sidebar.insertBefore(desktopShape, sidebar.firstChild);
sidebar.appendChild(desktopPill);
const DESKTOP_WIDTH = 232, DESKTOP_DEPTH = 34, DESKTOP_HALF = 48, DESKTOP_RADIUS = 26;
let desktopY = 0, desktopFrame = 0;
function renderIcon(key) {
  return '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">' + ICONS[key] + '</svg>';
}
function drawDesktopNav(y) {
  const height = sidebar.clientHeight;
  const a = y - DESKTOP_HALF, b = y + DESKTOP_HALF;
  desktopPath.setAttribute('d', 'M' + DESKTOP_RADIUS + ' 0H' + a + 'C' + (y - 27) + ' 0 ' + (y - 27) + ' ' + DESKTOP_DEPTH + ' ' + y + ' ' + DESKTOP_DEPTH +
    'C' + (y + 27) + ' ' + DESKTOP_DEPTH + ' ' + (y + 27) + ' 0 ' + b + ' 0H' + (height - DESKTOP_RADIUS) + 'Q' + height + ' 0 ' + height + ' ' + DESKTOP_RADIUS +
    'V' + (DESKTOP_WIDTH - DESKTOP_RADIUS) + 'Q' + height + ' ' + DESKTOP_WIDTH + ' ' + (height - DESKTOP_RADIUS) + ' ' + DESKTOP_WIDTH +
    'H' + DESKTOP_RADIUS + 'Q0 ' + DESKTOP_WIDTH + ' 0 ' + (DESKTOP_WIDTH - DESKTOP_RADIUS) + 'V' + DESKTOP_RADIUS + 'Q0 0 ' + DESKTOP_RADIUS + ' 0Z');
  desktopPath.setAttribute('transform', 'matrix(0 1 -1 0 ' + DESKTOP_WIDTH + ' 0)');
  desktopShape.setAttribute('viewBox', '0 0 ' + DESKTOP_WIDTH + ' ' + height);
  desktopPill.style.transform = 'translate(' + (DESKTOP_WIDTH - 29) + 'px,' + (y - 27) + 'px)';
}
function moveDesktopPill(index, instant) {
  if (!prismTabs[index]) return;
  desktopPill.innerHTML = renderIcon(TABS[index].key);
  const target = prismTabs[index].getBoundingClientRect().top - sidebar.getBoundingClientRect().top + prismTabs[index].offsetHeight / 2;
  cancelAnimationFrame(desktopFrame);
  const from = desktopY, start = performance.now(), duration = (instant || window.__overviewProfile === 'desktop') ? 0 : 420;
  if (!duration) { desktopY = target; drawDesktopNav(desktopY); return; }
  const step = now => {
    const progress = Math.min(1, (now - start) / duration), eased = 1 - Math.pow(1 - progress, 3);
    desktopY = from + (target - from) * eased;
    drawDesktopNav(desktopY);
    if (progress < 1) desktopFrame = requestAnimationFrame(step);
  };
  desktopFrame = requestAnimationFrame(step);
}
function setActiveTab(idx) {
  prismTabs.forEach((btn, i) => {
    const active = i === idx;
    btn.setAttribute('aria-current', active ? 'true' : 'false');
    btn.classList.toggle('active', active);
  });
  moveDesktopPill(idx, false);
}
window.selectMobileNav = function(index) {
  const idx = Number(index);
  if (Number.isInteger(idx) && idx >= 0 && idx < prismTabs.length) setActiveTab(idx);
};
window.APP_NAV_TABS = TABS.map(tab => ({ key: tab.key, view: tab.view }));
TABS.forEach((tab, idx) => {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'prism-tab';
  btn.dataset.view = tab.view;
  btn.setAttribute('aria-label', tab.label);
  btn.setAttribute('title', tab.label);
  btn.setAttribute('aria-current', 'false');
  btn.innerHTML = renderIcon(tab.key) + '<span class="prism-label">' + tab.label + '</span>';
  btn.addEventListener('click', () => {
    setActiveTab(idx);
    if (typeof window.switchView === 'function') window.switchView(tab.view);
  });
  prismBar.insertBefore(btn, prismBar.querySelector('.quick-add-button'));
  prismTabs.push(btn);
});
setActiveTab(0);
const desktopResizeObserver = new ResizeObserver(() => {
  if (!prismTabs.length) return;
  const active = Math.max(0, prismTabs.findIndex(btn => btn.getAttribute('aria-current') === 'true'));
  moveDesktopPill(active, true);
});
desktopResizeObserver.observe(sidebar);

/* Atualizações e notificações exclusivas do desktop. */
async function showBackgroundUpdateNotification(release){
 if(APP_PROFILE!=='desktop'||!appSettings.updateNotifications||!document.hidden||!('Notification' in window)||Notification.permission!=='granted')return false;
 const storageKey='gastos_update_notification_'+release.key;
 try{if(localStorage.getItem(storageKey)===release.version)return false}catch(error){}
 try{
  const registration=appServiceWorkerRegistration||await initAppServiceWorker();
  if(!registration||typeof registration.showNotification!=='function')return false;
  await registration.showNotification('Meu Dinheiro foi atualizado',{
   body:(release.type==='profile'?'Nova versão da Visão geral '+(APP_PROFILE==='mobile'?'mobile':'desktop')+': ':'A versão ')+release.version+' está disponível. Toque para abrir o aplicativo.',
   tag:'meu-dinheiro-update-'+release.key,
   renotify:false,
   icon:'./assets/app-icon.png',
   badge:'./assets/app-icon.png',
   data:{url:new URL('./',document.baseURI).href}
  });
  try{localStorage.setItem(storageKey,release.version)}catch(error){}
  return true;
 }catch(error){return false}
}

function showDesktopUpdateNotice(){
 let notice=document.getElementById('desktopUpdateNotice');
 if(!notice){
  notice=document.createElement('aside');
  notice.id='desktopUpdateNotice';
  notice.className='desktop-update-notice';
  notice.setAttribute('role','status');
  notice.innerHTML='<div class="desktop-update-notice-copy"><strong>Atualização disponível</strong><span>Uma nova versão do Meu dinheiro está pronta.</span></div><button type="button" class="desktop-update-install">Instalar</button>';
  document.body.appendChild(notice);
  notice.querySelector('.desktop-update-install').addEventListener('click',()=>$('updateNowBtn').click());
 }
 notice.querySelector('.desktop-update-install').disabled=false;
 notice.hidden=false;
}


window.initDesktopAppUpdateBindings=function(){
 $('manualUpdateCheck')?.addEventListener('click',()=>{appUpdateDismissedVersion='';checkForAppUpdate(true);});
 setTimeout(()=>checkForAppUpdate(),1200);
 setInterval(()=>{if(!document.hidden)checkForAppUpdate();},APP_UPDATE_INTERVAL);
 document.addEventListener('visibilitychange',()=>{
  if(!document.hidden){appUpdateDismissedVersion='';checkForAppUpdate();}
 });
 window.addEventListener('focus',()=>{appUpdateDismissedVersion='';checkForAppUpdate();});
};


/* Gestão de versões e atualização da interface desktop. */
const APP_VERSION=document.querySelector('meta[name="app-version"]')?.content||'0.0.0';
const APP_PROFILE=window.__overviewProfile==='mobile'?'mobile':'desktop';
const APP_PROFILE_VERSION=window.__overviewVersion||APP_VERSION;
const APP_UPDATE_INTERVAL=APP_PROFILE==='desktop'?5*60*1000:20000;
let appUpdateCheckRunning=false;
let appUpdateDismissedVersion='';
let appUpdatePending=null;

function compareAppVersions(a,b){
 const left=String(a||'').split('.').map(x=>Number.parseInt(x,10));
 const right=String(b||'').split('.').map(x=>Number.parseInt(x,10));
 if(left.length!==3||right.length!==3||[...left,...right].some(x=>!Number.isInteger(x)||x<0))return 0;
 for(let i=0;i<3;i++){
  if(left[i]>right[i])return 1;
  if(left[i]<right[i])return -1;
 }
 return 0;
}

function validAppVersion(value){
 const parts=String(value||'').split('.');
 return parts.length===3&&parts.every(part=>
  part.length>0&&[...part].every(character=>character>='0'&&character<='9')
 );
}

function showAppUpdate(release){
 if(!release||!$('overlay').hidden)return;
 if(APP_PROFILE==='mobile'&&!isMobileUpdatesViewActive())return;
 if(APP_PROFILE==='mobile'&&isMobileUpdatesViewActive()&&!mobileUpdatesManualFlow)return;
 if(appUpdatePending&&appUpdatePending.key===release.key)return;
 appUpdatePending=release;
 const updateCard=$('updateOverlay').querySelector('.update-card');
 updateCard?.classList.remove('is-updating');
 const updateFeedback=$('updateActionFeedback');
 if(updateFeedback)updateFeedback.hidden=true;
 $('updateCurrentVersion').textContent='v'+(release.type==='profile'?APP_PROFILE_VERSION:APP_VERSION);
 $('updateNewVersion').textContent='v'+release.version;
 const notes=$('updateReleaseNotes');
 notes.replaceChildren();
 const rawNotes=Array.isArray(release.notes)?release.notes:String(release.notes||'Melhorias e ajustes no aplicativo.');
 const noteItems=(Array.isArray(rawNotes)?rawNotes:rawNotes.split(/\\r?\\n|;/)).map(item=>String(item).trim()).filter(Boolean).slice(0,1);
 if(noteItems.length>1){
  const list=document.createElement('ul');
  list.className='update-release-list';
  noteItems.forEach(item=>{const li=document.createElement('li');li.textContent=item;list.appendChild(li)});
  notes.appendChild(list);
 }else{
  notes.textContent=noteItems[0]||'Melhorias e ajustes no aplicativo.';
 }
 if(APP_PROFILE==='mobile'){
  if(isMobileUpdatesViewActive())showMobileInlineUpdate(release);
  return;
 }
 showDesktopUpdateNotice();
}
function closeAppUpdate(){
 $('updateOverlay').hidden=true;
 $('updateOverlay').querySelector('.update-card')?.classList.remove('is-updating');
 const feedback=$('updateActionFeedback');
 if(feedback)feedback.hidden=true;
}


async function checkForAppUpdate(manual=false,fromUpdatesTab=false){
 if(manual&&APP_PROFILE==='mobile'&&isMobileUpdatesViewActive()&&!fromUpdatesTab)return checkMobileUpdatesTab();
 if(appUpdateCheckRunning||!$('overlay').hidden){
  if(manual)message('manualUpdateMessage','Já existe uma verificação em andamento.',true);
  return;
 }
 appUpdateCheckRunning=true;
 let alreadyLatest=false,updateAvailable=false;
 const manualStartedAt=manual&&APP_PROFILE==='mobile'?Date.now():0;
 const manualButton=manual?$('manualUpdateCheck'):null;
 if(manualButton){
  if(APP_PROFILE==='mobile'){
   setMobileUpdateFeedback(false);
   setMobileUpdateButtonState('loading');
  }else{
   manualButton.disabled=true;
   manualButton.innerHTML='<span class="update-check-spinner" aria-hidden="true"></span> Verificando…';
  }
  message('manualUpdateMessage','Consultando as versões mais recentes…');
 }
 try{
  const cacheKey=Date.now().toString();
  const versionResponse=await fetch('./version.json?check='+cacheKey,{cache:'no-store'});
  if(!versionResponse.ok){
   if(manual)message('manualUpdateMessage','Não consegui consultar a versão. Verifique sua conexão e tente novamente.',true);
   return;
  }
  const release=await versionResponse.json();
  const profileVersion=release?.[APP_PROFILE]||release?.version;
  if(!release||release.ready!==true||!validAppVersion(release.version)||!validAppVersion(profileVersion)){
   if(manual)message('manualUpdateMessage','O arquivo de versões ainda não está pronto. Tente novamente em instantes.',true);
   return;
  }

  const sharedOrder=compareAppVersions(release.version,APP_VERSION);
  const profileOrder=compareAppVersions(profileVersion,APP_PROFILE_VERSION);
  let update=null;
  if(sharedOrder>0){
   const htmlResponse=await fetch('./index.html?check='+cacheKey,{cache:'no-store'});
   if(!htmlResponse.ok){
    if(manual)message('manualUpdateMessage','A nova versão foi anunciada, mas a publicação ainda está terminando. Tente novamente em instantes.',true);
    return;
   }
   const publishedHtml=await htmlResponse.text();
   const versionMetaTag=publishedHtml.match(/<meta[^>]*name=["']app-version["'][^>]*>/i)?.[0]||'';
   const publishedMeta=versionMetaTag.match(/content=["']([^"']+)["']/i);
   if((publishedMeta?.[1]||'')!==release.version){
    if(manual)message('manualUpdateMessage','A atualização ainda está sendo publicada. Aguarde um pouco e verifique novamente.',true);
    return;
   }

   const workerResponse=await fetch('./sw.js?check='+cacheKey,{cache:'no-store'});
   if(!workerResponse.ok){
    if(manual)message('manualUpdateMessage','O arquivo de atualização ainda não está disponível. Tente novamente em instantes.',true);
    return;
   }
   const workerSource=await workerResponse.text();
   const workerVersionLine=workerSource.match(/const APP_VERSION[^;]*;/)?.[0]||'';
   const workerVersionMatch=workerVersionLine.match(/["']([^"']+)["']/);
   if(workerVersionMatch?.[1]!==release.version){
    if(manual)message('manualUpdateMessage','A instalação da nova versão ainda está sendo preparada. Tente novamente em instantes.',true);
    return;
   }
   update={type:'shared',version:release.version,notes:release.profileNotes?.shared||release.notes,key:'shared:'+release.version};
  }else if(profileOrder>0){
   const [htmlResponse,cssResponse]=await Promise.all([
    fetch('./overview-'+APP_PROFILE+'.html?check='+cacheKey,{cache:'no-store'}),
    fetch('./overview-'+APP_PROFILE+'.css?check='+cacheKey,{cache:'no-store'})
   ]);
   if(!htmlResponse.ok||!cssResponse.ok){
    if(manual)message('manualUpdateMessage','A atualização do perfil ainda está sendo publicada. Tente novamente em instantes.',true);
    return;
   }
   const [htmlText,cssText]=await Promise.all([htmlResponse.text(),cssResponse.text()]);
   const htmlVersion=htmlText.match(/<!--\s*overview-version:\s*([0-9.]+)\s*-->/i)?.[1]||'';
   const cssVersion=cssText.match(/\/\*\s*overview-version:\s*([0-9.]+)\s*\*\//i)?.[1]||'';
   if(htmlVersion!==profileVersion||cssVersion!==profileVersion){
    if(manual)message('manualUpdateMessage','Os arquivos do perfil ainda estão sendo publicados. Tente novamente em instantes.',true);
    return;
   }
   update={type:'profile',version:profileVersion,notes:release.profileNotes?.[APP_PROFILE]||[],key:APP_PROFILE+':'+profileVersion};
  }

  if(!update){
   if(manual){
    if(sharedOrder<0||profileOrder<0)message('manualUpdateMessage','A publicação das versões ainda está sendo sincronizada. Tente novamente em instantes.',true);
    else alreadyLatest=true;
   }
   return;
  }
  if(appUpdateDismissedVersion===update.key&&!manual)return;

  if(!$('overlay').hidden||!$('updateOverlay').hidden)return;
  appUpdateDismissedVersion='';
  if(document.hidden){
   await showBackgroundUpdateNotification(update);
   return;
  }
  showAppUpdate(update);
  if(manual&&APP_PROFILE==='mobile')updateAvailable=true;
  if(manual)message('manualUpdateMessage','Nova versão v'+update.version+' pronta para instalar.');
 }catch(error){
  if(manual)message('manualUpdateMessage','Não foi possível verificar agora. Confira a conexão e tente novamente.',true);
 }finally{
  if(manualButton&&APP_PROFILE==='mobile'){
   if(fromUpdatesTab){
    if(!updateAvailable)setMobileUpdateButtonState('idle');
   }else{
    // Mantém o estado de carregamento por pelo menos 6 segundos.
    const loadingRemaining=Math.max(0,6000-(Date.now()-manualStartedAt));
    if(loadingRemaining)await new Promise(resolve=>setTimeout(resolve,loadingRemaining));
    if(alreadyLatest){
     setMobileUpdateButtonState('done');
     await new Promise(resolve=>setTimeout(resolve,2400));
     setMobileUpdateButtonState('idle');
    }else if(updateAvailable){
     setMobileUpdateButtonState('outdated');
    }else{
     setMobileUpdateButtonState('idle');
    }
    setMobileUpdateFeedback(false);
    // Pequena pausa após a transição de retorno antes de aceitar outro toque.
    await new Promise(resolve=>setTimeout(resolve,450));
   }
  }else if(manualButton){
   manualButton.disabled=false;
   manualButton.innerHTML='<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.6 9a7 7 0 0 1 11.7-2L20 12M4 12l2.7 5a7 7 0 0 0 11.7-2"/></svg> Verificar atualizações';
  }
  appUpdateCheckRunning=false;
 }
}