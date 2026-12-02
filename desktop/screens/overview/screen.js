/* overview-version: 2.16.27 */
(function(){
 'use strict';
 window.DesktopOverviewScreen=Object.freeze({
  renderExtras(monthEntries,helpers){
   const {sum,$,decodeCategory,safe,EXPENSE_CATEGORY_META,inferExpenseCategory,money}=helpers;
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
 });
})();
