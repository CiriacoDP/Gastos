/* overview-version: 2.16.28 */
(function(){
 'use strict';
 const NS='http://www.w3.org/2000/svg';
 const $=id=>document.getElementById(id);
 const node=(tag,attrs,parent)=>{
  const el=document.createElementNS(NS,tag);
  Object.entries(attrs||{}).forEach(([key,value])=>el.setAttribute(key,String(value)));
  if(parent)parent.appendChild(el);
  return el;
 };
 function render({monthEntries,historyRows,helpers}){
  if(!document.querySelector('[data-overview="desktop"]'))return;
  const {sum,money,decodeCategory,safe,inferExpenseCategory,EXPENSE_CATEGORY_META,monthShort}=helpers;
  const incomes=monthEntries.filter(item=>item.tipo==='Entrada');
  const expenses=monthEntries.filter(item=>item.tipo!=='Entrada');
  const incomeTotal=sum(incomes),expenseTotal=sum(expenses);
  const paidIncome=sum(incomes.filter(item=>item.pago));
  const paidExpenses=expenses.filter(item=>item.pago);
  const paidTotal=sum(paidExpenses);
  const available=paidIncome-paidTotal;
  const projected=incomeTotal-expenseTotal;
  const paidPercent=expenseTotal>0?Math.round(paidTotal/expenseTotal*100):0;
  $('kpiSaldoPrevisto').textContent=money(projected);
  $('kpiEntradasTotal').textContent=money(incomeTotal);
  $('kpiEntradasDetalhe').textContent='Recebido: '+money(paidIncome);
  $('kpiDespesasTotal').textContent=money(expenseTotal);
  $('kpiDespesasPagasPct').textContent=paidPercent+'% pago';
  $('kpiDisponivelHoje').textContent=money(available);
  renderCategories(expenses,{sum,money,decodeCategory,safe,inferExpenseCategory,EXPENSE_CATEGORY_META});
  renderEvolution(historyRows,{money,monthShort});
  renderRecent(monthEntries,{money,decodeCategory,safe,EXPENSE_CATEGORY_META,inferExpenseCategory});
 }
 function renderCategories(expenses,helpers){
  const {sum,money,decodeCategory,safe,inferExpenseCategory,EXPENSE_CATEGORY_META}=helpers;
  const totals=new Map();
  expenses.forEach(item=>{
   const info=decodeCategory(item.categoria);
   const key=info.category||inferExpenseCategory(info.description)||'Sem categoria';
   totals.set(key,(totals.get(key)||0)+Math.max(0,Number(item.valor)||0));
  });
  const rows=[...totals.entries()].filter(([,value])=>value>0).sort((a,b)=>b[1]-a[1]);
  const total=sum(rows.map(([,value])=>({valor:value})));
  $('categoryTotalLabel').textContent='Total: '+money(total);
  $('donutCenterCount').textContent=String(rows.length);
  const palette=['#55b7ff','#5ce0ad','#f6bd60','#b69cff','#ff8c9b','#55d6d0','#f08b4e','#8ca4bd','#e4d36b','#d58acb','#80c78a','#7c91f5'];
  const ring=$('donutRing');
  ring.querySelectorAll('.donut-segment').forEach(el=>el.remove());
  let offset=0;
  const circumference=2*Math.PI*46;
  rows.forEach(([key,value],index)=>{
   const length=total?value/total*circumference:0;
   const circle=node('circle',{cx:60,cy:60,r:46,fill:'none',stroke:palette[index%palette.length],'stroke-width':14,'stroke-dasharray':length+' '+(circumference-length),'stroke-dashoffset':-offset,class:'donut-segment'},ring);
   const title=node('title',{},circle);title.textContent=(EXPENSE_CATEGORY_META[key]?.label||key)+': '+money(value);
   offset+=length;
  });
  $('categoriesList').innerHTML=rows.length?rows.map(([key,value],index)=>{
   const label=key==='Sem categoria'?key:(EXPENSE_CATEGORY_META[key]?.label||key);
   const pct=total?value/total*100:0;
   return '<div class="overview-category-item"><div class="overview-category-top"><span class="overview-category-name" title="'+safe(label)+'">'+safe(label)+'</span><strong class="overview-category-value money-val">'+money(value)+'</strong></div><div class="overview-category-track"><span style="width:'+pct.toFixed(1)+'%;background:'+palette[index%palette.length]+'"></span></div></div>';
  }).join(''):'<p class="overview-empty">Nenhuma despesa neste mês.</p>';
 }
 function renderEvolution(rows,helpers){
  const {money,monthShort}=helpers;
  const svg=$('evolutionChart');svg.replaceChildren();
  const width=540,height=220,left=22,right=12,top=15,bottom=36,plotHeight=height-top-bottom;
  const max=Math.max(1,...rows.filter(row=>row.available).flatMap(row=>[row.income,row.expense]));
  [0,.5,1].forEach(level=>{
   const y=top+plotHeight*level;
   node('line',{x1:left,y1:y,x2:width-right,y2:y,class:'chart-grid'},svg);
  });
  const groupWidth=(width-left-right)/Math.max(rows.length,1);
  rows.forEach((row,index)=>{
   const center=left+groupWidth*(index+.5);
   const barWidth=Math.min(20,groupWidth*.24);
   const incomeHeight=row.available?row.income/max*plotHeight:0;
   const expenseHeight=row.available?row.expense/max*plotHeight:0;
   node('rect',{x:center-barWidth-2,y:top+plotHeight-incomeHeight,width:barWidth,height:incomeHeight,rx:3,class:'chart-income'},svg);
   node('rect',{x:center+2,y:top+plotHeight-expenseHeight,width:barWidth,height:expenseHeight,rx:3,class:'chart-expense'},svg);
   const label=node('text',{x:center,y:height-12,'text-anchor':'middle',class:'chart-label'},svg);
   label.textContent=monthShort(row.key);
  });
  svg.setAttribute('aria-label','Evolução dos últimos seis meses. Maior valor do gráfico: '+money(max));
 }
 function renderRecent(monthEntries,helpers){
  const {money,decodeCategory,safe,EXPENSE_CATEGORY_META,inferExpenseCategory}=helpers;
  const rows=monthEntries.slice().reverse().slice(0,5);
  $('recentTransactionsList').innerHTML=rows.length?rows.map(item=>{
   const info=decodeCategory(item.categoria);
   const income=item.tipo==='Entrada';
   const category=info.category||inferExpenseCategory(info.description)||'';
   const label=income?'Entrada':(EXPENSE_CATEGORY_META[category]?.label||category||'Despesa');
   const status=income?(item.pago?'Recebida':'A receber'):(item.pago?'Paga':'Pendente');
   const amount=(income?'+ ':'− ')+money(item.valor);
   const rawDate=String(item.data||item.date||item.vencimento||'');
   const iso=rawDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
   const br=rawDate.match(/^(\d{2})\/(\d{2})/);
   const date=iso?iso[3]+'/'+iso[2]:(br?br[1]+'/'+br[2]:'');
   return '<div class="overview-recent-row"><span class="overview-recent-icon'+(income?' income':'')+'">'+(income?'↙':'↗')+'</span><div class="overview-recent-copy"><strong title="'+safe(info.description||'Sem descrição')+'">'+safe(info.description||'Sem descrição')+'</strong><small>'+safe(label)+' · '+status+(date?' · '+date:'')+'</small></div><strong class="overview-recent-value money-val'+(income?' income':'')+'">'+amount+'</strong></div>';
  }).join(''):'<p class="overview-empty">Nenhum lançamento neste mês.</p>';
 }
 window.DesktopOverviewScreen=Object.freeze({render});
})();
