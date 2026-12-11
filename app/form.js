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
  categoria:encodeCategory($('description').value.trim(),nature,type,$('importantFlag').checked,seriesId,seriesEnd,type==='Entrada'?'':$('expenseCategory').value,type==='Entrada'?'':$('paymentCodeInput').value,$('paymentCodeInput').value.trim()?(String($('paymentCodeKind').textContent).toLowerCase().includes('boleto')?'BOLETO':'PIX'):'',installmentStart,installmentCount),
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
     await sendRawDelete(linkedItem);
     deleted++;
    }
   }

   await sendRawDelete(target);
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
    await sendRawDelete(futureItem);
    deleted++;
   }
   await sendRawSave(item, editingSnapshot);
   removeLocalSeriesEntries(wasSeriesId,item.mes);
   applySavedEntryLocally(item);
   toast(deleted
    ?'Repetição desativada. '+deleted+' ocorrência(s) futura(s) excluída(s).'
    :'Repetição desativada. Não havia ocorrências futuras.');
   return;
  }

  if(wantsDeferred){
   setStatus('Salvando programação de parcelas…',true);
   await sendRawSave(item, editingSnapshot);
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

   if(editingId)await sendRawSave(item, editingSnapshot);
   for(const existingItem of linkedFuture){
    const c=decodeCategory(existingItem.categoria);
    const category=encodeCategory(c.description,c.nature||'Fixa',existingItem.tipo,c.important,seriesId,seriesEnd,$('expenseCategory').value,c.paymentCode,c.paymentKind);
    if(category!==existingItem.categoria||existingItem.categoriaDespesa!==$('expenseCategory').value)await sendRawSave({...existingItem,categoria:category,categoriaDespesa:$('expenseCategory').value}, existingItem);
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
   await sendRawSave(item, editingSnapshot);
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

};
