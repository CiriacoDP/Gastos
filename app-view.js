/* Camada de apresentação compartilhada. Regras de negócio e estado permanecem em app.js. */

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
