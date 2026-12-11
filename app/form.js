/* Formulário de lançamento — layout único. */
let categoryManuallySelected=false;

/* controles do formulário */
function setType(t){
 type=t;
 [...$('typeSeg').children].forEach(b=>{const on=b.dataset.type===t;b.classList.toggle('on',on);b.classList.toggle('on-out',on&&t==='Gasto');b.classList.toggle('on-in',on&&t==='Entrada');});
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




function openSheet(item,defaultType='Gasto'){
 editingId=item?item.id:null;
 pendingDelete=false;
 editingSnapshot=item?{
  id:String(item.id),revision:Number(item.revision)||0,mes:item.mes,pessoa:item.pessoa,tipo:item.tipo,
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
 $('deleteBtn').hidden=!item;const ee=$('editExtra');if(ee)ee.hidden=!item;const fp=$('fPaidEdit');if(fp)fp.checked=!!(item&&item.pago);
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



window.initEntryFormBindings=function(){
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
async function validateEditingSnapshot() {
 if (!editingId || !editingSnapshot) return true;
 if (!api()) return false;
 const snap = await fetchEntrySnapshot(editingSnapshot.mes, editingId);
 if (!snap.ok) {
  if (snap.reason === 'network_error') return true;
  await appAlert('Não consegui verificar se este lançamento foi alterado por outra pessoa. Por segurança, nada foi gravado. Tente novamente.');
  return false;
 }
 if (snap.reason === 'not_found') {
  await appAlert('Este lançamento não está mais na planilha. Vou atualizar a lista; suas alterações não foram gravadas.');
  if (editingSnapshot.mes === month) await load();
  return false;
 }
 if (entryFingerprint(snap.entry) !== entryFingerprint(editingSnapshot) ||
     Number(snap.entry.revision || 0) !== Number(editingSnapshot.revision || 0)) {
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
 if(typeof api==='function'&&!api()){toast('Configure a conexão com a planilha primeiro.',true);return;}
 const old=editingId?entries.find(x=>String(x.id)===String(editingId)):null;
 const oldCategory=old?decodeCategory(old.categoria):null;
 const wasSeriesId=oldCategory?.seriesId||'';
 const wantsMonthly=type!=='Entrada'&&$('repeatMonthly').checked;
 const wantsDeferred=type!=='Entrada'&&$('deferredInstallments').checked;
 if(wantsMonthly&&wantsDeferred){toast('Escolha repetição mensal ou parcelas progressivas, não as duas opções.');return;}
 const installmentCount=wantsDeferred?Number($('installmentCount').value):0;
 if(wantsDeferred&&(!Number.isInteger(installmentCount)||installmentCount<2||installmentCount>36)){toast('Informe entre 2 e 36 parcelas.',true);$('installmentCount').focus();return;}
 const installmentStart=wantsDeferred?(oldCategory?.installmentStart||$('fMonth').value):'';
 const seriesId=(wantsMonthly||wantsDeferred)?(wasSeriesId||createSeriesId()):'';
 const seriesEnd=wantsDeferred?monthOffset(installmentStart,installmentCount-1):(wantsMonthly?$('repeatUntil').value:'');
 const expenseCategoryValue=type==='Entrada'?'':$('expenseCategory').value;
 const item={
  id:editingId||createEntryUuid(),
  mes:$('fMonth').value,
  pessoa:old?old.pessoa:'',
  tipo:type,
  categoria:encodeCategory($('description').value.trim(),nature,type,$('importantFlag').checked,seriesId,seriesEnd,expenseCategoryValue,type==='Entrada'?'':$('paymentCodeInput').value,$('paymentCodeInput').value.trim()?(String($('paymentCodeKind').textContent).toLowerCase().includes('boleto')?'BOLETO':'PIX'):'',installmentStart,installmentCount),
  categoriaDespesa:expenseCategoryValue,
  valor:amountValue,
  pago:old?!!old.pago:(type!=='Entrada'&&$('paidOnCreate').checked),
  revision:old?Number(old.revision)||0:0
 };
 let repeatMonths=[];
 if(wantsMonthly){
  try{repeatMonths=monthKeysBetween(item.mes,$('repeatUntil').value,36);}
  catch(error){toast(error.message,true);$('repeatUntil').focus();return;}
 }
 if(!pendingDelete&&type!=='Entrada'&&categoryManuallySelected&&
    expenseCategoryValue&&
    (!oldCategory||oldCategory.category!==expenseCategoryValue)){
  learnExpenseCategory($('description').value.trim(),expenseCategoryValue);
 }
 const snapshotAtSubmit=editingSnapshot?{...editingSnapshot}:null;
 const editingAtSubmit=editingId;
 const signalSyncing=()=>{if(typeof setSyncSignal==='function')setSyncSignal(navigator.onLine===false?'pending':'syncing',navigator.onLine===false?'Pendente':'Sincronizando…');};

 /* Excluir: some da tela na hora, com Desfazer; sincroniza atrás. */
 if(pendingDelete){
  const target=old;
  if(!target){toast('Não encontrei o lançamento para excluir. Atualize a lista e tente novamente.',true);return;}
  const category=decodeCategory(target.categoria);
  const delSeriesId=category.seriesId;
  month=target.mes; saveCurrentMonth();
  const knownLocal=delSeriesId
   ?entries.filter(x=>decodeCategory(x.categoria).seriesId===delSeriesId)
   :[target];
  const removedIds=new Set(knownLocal.map(x=>String(x.id)));
  entries=entries.filter(x=>!removedIds.has(String(x.id)));
  knownLocal.forEach(x=>locallySavedEntries.delete(String(x.id)));
  closeSheet(); render(); signalSyncing();
  let undone=false;
  const collected=new Map(knownLocal.map(x=>[String(x.id),{...x}]));
  toastUndo(delSeriesId?'Sequência excluída.':'Lançamento excluído.',async()=>{
   undone=true;
   try{
    await restoreDeletedEntries([...collected.values()]);
    toast('Exclusão desfeita.');
   }catch(error){toast('Não foi possível desfazer: '+error.message,true);}
  });
  void (async()=>{
   try{
    let linked=[];
    if(delSeriesId){
     const end=category.seriesEnd||monthOffset(target.mes,35);
     const past=await fetchSeriesRange(monthOffset(target.mes,-35),monthOffset(target.mes,-1),delSeriesId).catch(()=>[]);
     const future=await fetchSeriesRange(monthOffset(target.mes,1),end,delSeriesId).catch(()=>[]);
     linked=[...new Map([...past,...future].filter(r=>String(r.id)!==String(target.id)).map(r=>[String(r.id),r])).values()];
     linked.forEach(r=>collected.set(String(r.id),{...r}));
    }
    if(undone)return;
    for(const linkedItem of linked){if(undone)return;await sendRawDelete(linkedItem,{undoWindowMs:6500});}
    if(undone)return;
    await sendRawDelete(target,{undoWindowMs:6500});
   }catch(error){
    if(!undone)toast('A exclusão ficou pendente: '+error.message,true);
    if(typeof refreshSyncSignal==='function')void refreshSyncSignal();
   }
  })();
  return;
 }

 month=item.mes; saveCurrentMonth();
 const removingMonthlySeries=!!(wasSeriesId&&!wantsMonthly&&!wantsDeferred);

 /* Retirar repetição: confirmação continua antes, o resto é otimista. */
 if(removingMonthlySeries){
  let future=[];
  try{
   const futureEnd=oldCategory.seriesEnd||monthOffset(item.mes,36);
   future=await fetchSeriesRange(monthOffset(item.mes,1),futureEnd,wasSeriesId);
  }catch(error){toast('Não consegui conferir as despesas futuras: '+error.message,true);return;}
  if(future.length){
   const confirmed=await appConfirm(
    'Desativar a repetição e EXCLUIR '+future.length+' ocorrência(s) futura(s) desta despesa?\n\n'+
    'A despesa de '+monthLabel(item.mes)+' será mantida. Todas as ocorrências dos meses seguintes serão removidas da planilha.\n\n'+
    'Esta ação não pode ser desfeita.'
   );
   if(!confirmed){
    $('repeatMonthly').checked=true;
    $('recurrenceUntilWrap').hidden=false;
    toast('Alteração cancelada. A despesa continua mensal.');
    return;
   }
  }
  removeLocalSeriesEntries(wasSeriesId,item.mes);
  applySavedEntryLocally(item);
  closeSheet(); render(); signalSyncing();
  toast(future.length?'Repetição desativada.':'Repetição desativada. Não havia ocorrências futuras.');
  void (async()=>{
   try{
    for(const futureItem of future)await sendRawDelete(futureItem);
    await sendRawSave(item,snapshotAtSubmit);
   }catch(error){toast('Alteração ficou pendente: '+error.message,true);if(typeof refreshSyncSignal==='function')void refreshSyncSignal();}
  })();
  return;
 }

 /* Salvar/editar/parcelas/mensal: mostra na hora, sincroniza atrás.
    Conflito é detectado pelo backend (fingerprint/revisão) na fila. */
 if(wantsMonthly&&!editingAtSubmit){
  const occurrences=repeatMonths.map(monthKey=>monthKey===item.mes?item:{...item,id:createEntryUuid(),mes:monthKey,pago:false,revision:0});
  applySavedEntriesLocally(occurrences);
  closeSheet(); render(); signalSyncing();
  toast('Despesa mensal criada.');
  void (async()=>{
   try{for(const occurrence of occurrences)await sendRawSave(occurrence);}
   catch(error){toast('Despesa mensal ficou pendente: '+error.message,true);if(typeof refreshSyncSignal==='function')void refreshSyncSignal();}
  })();
  return;
 }

 applySavedEntryLocally(item);
 closeSheet(); render(); signalSyncing();
 toast(wantsDeferred
  ?(editingAtSubmit?'Programação de parcelas atualizada.':'Primeira parcela salva. O aplicativo perguntará antes de cadastrar cada mês seguinte.')
  :wantsMonthly?'Despesa mensal atualizada.'
  :editingAtSubmit?'Despesa salva':'Salvo');

 void (async()=>{
  try{
   if(wantsMonthly&&editingAtSubmit){
    const futureStart=monthOffset(item.mes,1);
    const futureEnd=repeatMonths.length>1?repeatMonths[repeatMonths.length-1]:futureStart;
    const futureRows=repeatMonths.length>1?await fetchMonthRange(futureStart,futureEnd):[];
    const existingFuture=futureRows.filter(x=>decodeCategory(x.categoria).seriesId===seriesId);
    const coveredMonths=new Set(existingFuture.map(x=>x.mes));
    const legacyMatches=[]; const ambiguousMonths=[];
    const reference=old||item;
    for(const monthKey of repeatMonths.filter(k=>k!==item.mes&&!coveredMonths.has(k))){
     const candidates=futureRows.filter(x=>x.mes===monthKey&&!decodeCategory(x.categoria).seriesId&&sameExpenseIdentity(x,reference));
     if(candidates.length===1){legacyMatches.push(candidates[0]);coveredMonths.add(monthKey);}
     else if(candidates.length>1)ambiguousMonths.push(monthKey);
    }
    await sendRawSave(item,snapshotAtSubmit);
    if(ambiguousMonths.length){
     toast('Não vinculei os meses '+ambiguousMonths.map(monthLabel).join(', ')+' por haver despesas iguais. Diferencie e tente de novo.',true);
    }
    for(const existingItem of [...existingFuture,...legacyMatches]){
     const c=decodeCategory(existingItem.categoria);
     const category=encodeCategory(c.description,c.nature||'Fixa',existingItem.tipo,c.important,seriesId,seriesEnd,expenseCategoryValue,c.paymentCode,c.paymentKind);
     if(category!==existingItem.categoria||existingItem.categoriaDespesa!==expenseCategoryValue){
      await sendRawSave({...existingItem,categoria:category,categoriaDespesa:expenseCategoryValue},existingItem);
     }
    }
    for(const monthKey of repeatMonths.filter(k=>k!==item.mes&&!coveredMonths.has(k)&&!ambiguousMonths.includes(k))){
     await sendRawSave({...item,id:createEntryUuid(),mes:monthKey,pago:false,revision:0});
    }
    return;
   }
   await sendRawSave(item,editingAtSubmit?snapshotAtSubmit:null);
  }catch(error){
   toast('Lançamento salvo neste aparelho, sincronização pendente: '+error.message,true);
   if(typeof refreshSyncSignal==='function')void refreshSyncSignal();
  }
 })();
});


$('deleteBtn').addEventListener('click',()=>{
 if(!editingId)return;
 setPendingDeleteState(!pendingDelete);
 toast(pendingDelete?'Exclusão marcada. Clique em Salvar exclusão para continuar.':'Exclusão desmarcada.');
});

};
