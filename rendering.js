(function(){
function renderIncomeView(monthEntries,context){
 const {$,visibleIncome,decodeCategory,sum,money,api,monthExists,safe}=context;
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


function renderCategoryBreakdown(expenses,context){
 const {$,decodeCategory,inferExpenseCategory,money,safe,EXPENSE_CATEGORY_META}=context;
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


function renderAnalytics(monthEntries,context){
 const {$,monthLabel,month,sum,decodeCategory,money,getMonthlyBudget,analyticsHistory,monthOffset,monthShort,safe,EXPENSE_CATEGORY_META,syncPrivacyHistoryTitles}=context;
 $('analyticsMonthLabel').textContent=monthLabel(month);
 const expenses=monthEntries.filter(x=>x.tipo!=='Entrada');
 const incomes=monthEntries.filter(x=>x.tipo==='Entrada');
 const expenseTotal=sum(expenses);
 renderCategoryBreakdown(expenses,context);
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






function renderCategoryFilterOptions(expenses,context){
 const {$,decodeCategory,inferExpenseCategory,EXPENSE_CATEGORY_META,selectedCategoryFilters,safe}=context;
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


window.AppRendering={renderIncomeView,renderCategoryBreakdown,renderAnalytics,renderCategoryFilterOptions};
})();
