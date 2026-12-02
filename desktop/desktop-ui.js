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
