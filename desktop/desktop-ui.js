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
