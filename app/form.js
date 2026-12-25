/* Formulário de lançamento — layout único. */
let categoryManuallySelected=false;
let categorySuggestion=null;
/* Categoria automática: certeza preenche sozinha; dúvida só sugere com
   botão Usar, sem sobrescrever escolha manual nem chutar no escuro. */
function hideCategoryHint(){
 categorySuggestion=null;
 const hint=$('inferHint'); if(hint)hint.hidden=true;
 const btn=$('inferHintBtn'); if(btn)btn.hidden=true;
}
function updateCategorySuggestion(){
 if(editingId||type==='Entrada'||categoryManuallySelected){hideCategoryHint();return;}
 const description=$('description')?.value||'';
 const amount=parseAmountField($('amount')?.value)||0;
 const result=typeof suggestExpenseCategory==='function'
  ?suggestExpenseCategory(description,amount):{category:'',level:''};
 const hint=$('inferHint'),text=$('inferHintText'),btn=$('inferHintBtn');
 if(!result.category){$('expenseCategory').value='';hideCategoryHint();updateDetailSummaries();return;}
 const label=typeof catDisplay==='function'?catDisplay(result.category):result.category;
 const select=$('expenseCategory');
 if(select&&![...select.options].some(option=>option.value===result.category)){
  const option=document.createElement('option');
  option.value=result.category;option.textContent=label;select.appendChild(option);
  if(typeof customCategories==='function'&&typeof saveCustomCategories==='function'
     &&!EXPENSE_CATEGORY_META[result.category]){
   saveCustomCategories([...new Set([...customCategories(),result.category])]);
  }
 }
 if(result.level==='certain'){
  $('expenseCategory').value=result.category;
  categorySuggestion=null;
  if(text)text.textContent='Categoria: '+label+(result.source==='historico'?' · pelo seu histórico':result.source==='aprendizado'?' · você já corrigiu assim':'');
  if(btn)btn.hidden=true;
  if(hint)hint.hidden=false;
 }else{
  $('expenseCategory').value='';
  categorySuggestion=result.category;
  if(text)text.textContent='Parece ser '+label;
  if(btn)btn.hidden=false;
  if(hint)hint.hidden=false;
 }
 updateDetailSummaries();
}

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
 if($('dueFieldWrap'))$('dueFieldWrap').hidden=t==='Entrada';
 $('paidOnCreateWrap').hidden=!!editingId;
 const income=t==='Entrada';
 if($('paidOnCreateName'))$('paidOnCreateName').textContent=income?'Já recebida':'Já paga';
 if($('paidOnCreateDesc'))$('paidOnCreateDesc').textContent=income?'Marcar como recebida agora':'Marcar como quitada agora';
 if($('categorySection'))$('categorySection').hidden=income;
 if($('natureSection'))$('natureSection').hidden=income;
 if($('dueSection'))$('dueSection').hidden=income;
 if($('paymentSection'))$('paymentSection').hidden=income;
 /* Comprovante só em despesa: entrada não mostra a seção de anexo. */
 if($('attachmentSection'))$('attachmentSection').hidden=income;
 if($('attachmentPanel'))$('attachmentPanel').hidden=income;
 if($('recurSection'))$('recurSection').hidden=income;
 if($('paymentGroupTitle'))$('paymentGroupTitle').hidden=income;
 updateDetailSummaries();
}

function setNature(n){
 nature=n;
 [...$('natureSeg').children].forEach(b=>b.classList.toggle('on',b.dataset.nature===n));
 updateDetailSummaries();
}

/* Editar em detalhes (opção A): valor herói e campos em linhas com
   resumo; tocar numa linha abre só aquele campo. Lançamento novo
   continua com o formulário aberto, como antes. */
let detailMode=false;
function detailSummary(key,value){
 const el=document.querySelector('[data-detail-summary="'+key+'"]');
 if(el)el.textContent=value;
}
function detailStatusLabel(){
 const paid=!!$('fPaidEdit')?.checked;
 return type==='Entrada'?(paid?'Recebida':'A receber'):(paid?'Paga':'Pendente');
}
function updateDetailSummaries(){
 if(!$('entryForm'))return;
 const amountValue=parseAmountField($('amount')?.value);
 detailSummary('type',type==='Entrada'?'Entrada':'Despesa');
 detailSummary('description',$('description')?.value.trim()||'Sem descrição');
 detailSummary('amount',Number.isFinite(amountValue)?(typeof privacyMode!=='undefined'&&privacyMode?maskedMoney(amountValue):money(amountValue)):'—');
 const category=$('expenseCategory');
 detailSummary('category',category?(typeof catDisplay==='function'?catDisplay(category.value):category.value):'—');
 const due=normalizeVenceEm($('dueDate')?.value);
 detailSummary('due',due?new Date(due+'T12:00:00').toLocaleDateString('pt-BR',{day:'numeric',month:'short'}).replace('.',''):'Sem data');
 detailSummary('month',$('fMonth')?.value?monthLabel($('fMonth').value).split(' de ')[0]:'—');
 detailSummary('nature',nature||'—');
 detailSummary('important',$('importantFlag')?.checked?'Sim':'Não');
 detailSummary('status',detailStatusLabel());
 const code=$('paymentCodeInput')?.value.trim()||'';
 const kind=String($('paymentCodeKind')?.textContent||'').trim();
 detailSummary('payment',code?('Salvo'+(kind?' · '+kind:'')):'Sem código');
 const attachments=document.querySelectorAll('#attachmentList .attachment-row').length;
 detailSummary('attachment',attachments?(attachments+(attachments===1?' anexo':' anexos')):'Nenhum');
 detailSummary('recur',$('deferredInstallments')?.checked
  ?($('installmentCount')?.value||2)+' parcelas'
  :$('repeatMonthly')?.checked?'Mensal':'Não repete');
 if($('entryHeroDesc'))$('entryHeroDesc').textContent=$('description')?.value.trim()||'Sem descrição';
 if($('entryHeroAmount'))$('entryHeroAmount').textContent=Number.isFinite(amountValue)
  ?(typeof privacyMode!=='undefined'&&privacyMode?maskedMoney(amountValue):money(amountValue)):'—';
 const pill=$('entryStatusPill');
 if(pill){pill.textContent='● '+detailStatusLabel();pill.classList.toggle('paid',!!$('fPaidEdit')?.checked);}
 const paidBtn=$('detailPaidBtn');
 if(paidBtn)paidBtn.textContent=$('fPaidEdit')?.checked
  ?(type==='Entrada'?'Reabrir entrada':'Reabrir conta')
  :(type==='Entrada'?'Marcar recebida':'Marcar paga');
 const showBillActions=detailMode&&type!=='Entrada'&&!!code;
 if($('detailCopyBtn'))$('detailCopyBtn').hidden=!showBillActions;
 if($('detailWhatsBtn'))$('detailWhatsBtn').hidden=!showBillActions;
}
function openDetailSection(key,focus=true){
 document.querySelectorAll('[data-detail-section]').forEach(section=>{
  const open=section.dataset.detailSection===key;
  const body=section.querySelector('[data-detail-body]');
  const toggle=section.querySelector('[data-detail-toggle]');
  if(body)body.hidden=detailMode&&!open;
  if(toggle)toggle.setAttribute('aria-expanded',String(open));
  section.classList.toggle('open',open);
 });
 if(focus&&key){
  const body=document.querySelector('[data-detail-body="'+key+'"]');
  const field=body?.querySelector('input:not([type="checkbox"]):not([hidden]),select,textarea,button:not([hidden])');
  if(field&&field.id!=='voiceBtn')setTimeout(()=>field.focus({preventScroll:true}),30);
 }
}
function setDetailMode(on){
 detailMode=!!on;
 $('entrySheet')?.classList.toggle('detail-mode',detailMode);
 if($('entryHero'))$('entryHero').hidden=!detailMode;
 if($('entryMenuBtn'))$('entryMenuBtn').hidden=!detailMode;
 if($('closeSheet'))$('closeSheet').hidden=detailMode;
 if($('sheetSub'))$('sheetSub').hidden=detailMode;
 if($('detailActions'))$('detailActions').hidden=!detailMode;
 if($('cancelBtn'))$('cancelBtn').hidden=detailMode;
 if($('entryMenu'))$('entryMenu').hidden=true;
 if($('entryMenuBtn'))$('entryMenuBtn').setAttribute('aria-expanded','false');
 openDetailSection(null,false);
 updateDetailSummaries();
}
function currentFormBillItem(){
 const old=editingId?entries.find(x=>String(x.id)===String(editingId)):null;
 const code=$('paymentCodeInput')?.value.trim()||'';
 const kind=String($('paymentCodeKind')?.textContent||'').toLowerCase().includes('boleto')?'BOLETO':'PIX';
 return {
  ...(old||{}),
  id:editingId||'',
  mes:$('fMonth')?.value||month,
  pessoa:old?.pessoa||'',
  tipo:type,
  categoria:encodeCategory($('description')?.value.trim()||'',nature,type,!!$('importantFlag')?.checked,'','',$('expenseCategory')?.value||'',code,code?kind:'','',0),
  categoriaDespesa:$('expenseCategory')?.value||'',
  valor:parseAmountField($('amount')?.value)||0,
  venceEm:normalizeVenceEm($('dueDate')?.value),
  pago:!!$('fPaidEdit')?.checked
 };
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
 note.textContent=(typeof scheduleForEntry==='function'&&scheduleForEntry(currentItem))
  ?'Exclusão marcada. Ao clicar em “Salvar exclusão”, o app pergunta: só esta ocorrência ou a série toda (mantendo o histórico pago).'
  :currentCategory?.seriesId
  ?'Exclusão marcada. Ao clicar em “Salvar exclusão”, toda a sequência mensal, incluindo este lançamento, será removida da planilha.'
  :'Exclusão marcada. Ao clicar em “Salvar exclusão”, este lançamento será removido da planilha.';

 ['description','amount','fMonth','importantFlag','repeatMonthly','repeatUntil','expenseCategory','dueDate','dueDay'].forEach(id=>{
  const field=$(id);
  if(field)field.disabled=pendingDelete;
 });
 $('natureSeg').querySelectorAll('button').forEach(button=>button.disabled=pendingDelete);
 $('expenseCategory').disabled=pendingDelete;
 if($('entryMenu'))$('entryMenu').hidden=true;
 if($('entryMenuBtn'))$('entryMenuBtn').setAttribute('aria-expanded','false');
 ['detailPaidBtn','detailCopyBtn','detailWhatsBtn','entryStatusPill'].forEach(id=>{if($(id))$(id).disabled=pendingDelete;});
}




function openSheet(item,defaultType='Gasto'){
 editingId=item?item.id:null;
 pendingDelete=false;
 editingSnapshot=item?{
  id:String(item.id),revision:Number(item.revision)||0,mes:item.mes,pessoa:item.pessoa,tipo:item.tipo,
  categoria:item.categoria,categoriaDespesa:item.categoriaDespesa||decodeCategory(item.categoria).category||'',valor:Number(item.valor),pago:!!item.pago,
  venceEm:normalizeVenceEm(item.venceEm)
 }:null;
 const c=item?decodeCategory(item.categoria):null;
 categoryManuallySelected=!!(c&&c.category);

 $('sheetTitle').textContent=item
  ?(item.tipo==='Entrada'?'Editar entrada':'Editar despesa')
  :(defaultType==='Entrada'?'Nova entrada':'Nova despesa');
 $('description').value=c?c.description:'';
 $('expenseCategory').value=(item&&item.categoriaDespesa)|| (c&&c.category) || inferExpenseCategory(c?c.description:'');
 hideCategoryHint();
 $('amount').value=item?formatAmountField(item.valor):'';
 $('fMonth').value=item?(item.mes||month):month;
 const linkedDueSchedule=(item&&typeof scheduleForEntry==='function')?scheduleForEntry(item):null;
 if($('dueDate'))$('dueDate').value=normalizeVenceEm(item&&item.venceEm)||'';
 if($('dueDay'))$('dueDay').value=linkedDueSchedule&&linkedDueSchedule.venceDia?linkedDueSchedule.venceDia:'';

 setType(item?(item.tipo||'Gasto'):defaultType);
 setNature(c&&c.nature?c.nature:'Fixa');

 $('importantFlag').checked=!!(c&&c.important);
 $('paidOnCreate').checked=!!(item&&item.pago);
 $('paidOnCreateWrap').hidden=!!item;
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
 ['description','amount','fMonth','importantFlag','repeatMonthly','repeatUntil','deferredInstallments','installmentCount','dueDate','dueDay'].forEach(id=>{if($(id))$(id).disabled=false;});
 $('natureSeg').querySelectorAll('button').forEach(button=>button.disabled=false);
 $('expenseCategory').disabled=false;
 if(typeof updateScheduleUiHints==='function')updateScheduleUiHints();
 if(typeof initAttachments==='function')initAttachments(item);
 setDetailMode(!!item);
 document.body.classList.add('sheet-open');
 $('overlay').hidden=false;
 $('overlay').querySelector('.sheet').scrollTop=0;const ef=$('entryForm');if(ef)ef.scrollTop=0;
 requestAnimationFrame(()=>$('overlay').classList.add('open'));

 // O formulário abre sem foco automático para manter o teclado fechado.
}

function closeSheet(){
 if($('entryMenu'))$('entryMenu').hidden=true;
 $('overlay').classList.remove('open');
 setTimeout(()=>{
  $('overlay').hidden=true;
  document.body.classList.remove('sheet-open');
 },280);
}



window.initEntryFormBindings=function(){
if(typeof initAttachmentBindings==='function')initAttachmentBindings();
document.querySelectorAll('[data-detail-toggle]').forEach(toggle=>{
 toggle.addEventListener('click',()=>{
  if(!detailMode)return;
  const key=toggle.dataset.detailToggle;
  const section=toggle.closest('[data-detail-section]');
  openDetailSection(section?.classList.contains('open')?null:key);
 });
});
$('entryHeroDesc')?.addEventListener('click',()=>openDetailSection('description'));
$('entryHeroAmount')?.addEventListener('click',()=>openDetailSection('amount'));
const togglePaidFromDetail=()=>{
 const field=$('fPaidEdit'); if(!field||pendingDelete)return;
 field.checked=!field.checked;
 field.dispatchEvent(new Event('change',{bubbles:true}));
 setTimeout(updateDetailSummaries,0);
};
$('entryStatusPill')?.addEventListener('click',togglePaidFromDetail);
$('detailPaidBtn')?.addEventListener('click',togglePaidFromDetail);
$('detailCopyBtn')?.addEventListener('click',async()=>{
 const code=$('paymentCodeInput')?.value.trim()||'';
 if(!code){toast('Não há código para copiar.',true);return;}
 try{await navigator.clipboard.writeText(code);toast('Código copiado.');}
 catch(_){openDetailSection('payment');$('paymentCodeInput')?.select();toast('Selecione e copie o código.',true);}
});
$('detailWhatsBtn')?.addEventListener('click',()=>{
 if(typeof billInfoText!=='function')return;
 window.open('https://wa.me/5511991700674?text='+encodeURIComponent(billInfoText(currentFormBillItem())),'_blank');
});
$('entryMenuBtn')?.addEventListener('click',e=>{
 e.stopPropagation();
 const menu=$('entryMenu'); if(!menu)return;
 menu.hidden=!menu.hidden;
 $('entryMenuBtn').setAttribute('aria-expanded',String(!menu.hidden));
});
$('entryMenuClose')?.addEventListener('click',closeSheet);
document.addEventListener('click',e=>{
 const menu=$('entryMenu');
 if(menu&&!menu.hidden&&!e.target.closest('#entryMenu')&&!e.target.closest('#entryMenuBtn')){
  menu.hidden=true;$('entryMenuBtn')?.setAttribute('aria-expanded','false');
 }
});
$('entryForm')?.addEventListener('input',updateDetailSummaries);
$('entryForm')?.addEventListener('change',()=>setTimeout(updateDetailSummaries,0));
if($('attachmentList')&&typeof MutationObserver!=='undefined'){
 new MutationObserver(updateDetailSummaries).observe($('attachmentList'),{childList:true,subtree:true});
}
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

$('expenseCategory').addEventListener('change',()=>{categoryManuallySelected=true;hideCategoryHint();updateDetailSummaries();});
$('inferHintBtn')?.addEventListener('click',()=>{
 if(!categorySuggestion)return;
 $('expenseCategory').value=categorySuggestion;
 categoryManuallySelected=true;
 hideCategoryHint();
 updateDetailSummaries();
});
$('description').addEventListener('input',()=>{
 if(editingId||type==='Entrada')return;
 const description=$('description').value;
 const detected=inferNatureFromDescription(description);
 if(detected)setNature(detected);
 updateCategorySuggestion();
});
$('amount').addEventListener('input',()=>{if(!editingId&&type!=='Entrada')updateCategorySuggestion();});

$('cancelBtn').addEventListener('click',closeSheet);
$('dueDateClear')?.addEventListener('click',()=>{if($('dueDate'))$('dueDate').value='';updateDetailSummaries();});

$('overlay').addEventListener('click',e=>{
 if(e.target===$('overlay'))closeSheet();
});

document.addEventListener('keydown',e=>{
 if(e.key!=='Escape'||$('overlay').hidden)return;
 const menu=$('entryMenu');
 if(menu&&!menu.hidden){menu.hidden=true;$('entryMenuBtn')?.setAttribute('aria-expanded','false');return;}
 closeSheet();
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
 /* Backend novo? Sem resposta, comportamento antigo exatamente como hoje. */
 const scheduleSupportedNow=(typeof ensureSchedulesSupport==='function'&&
   (wantsMonthly||wantsDeferred||(old&&typeof scheduleForEntry==='function'&&scheduleForEntry(old))))
  ?await ensureSchedulesSupport()
  :(typeof schedulesSupported==='function'&&schedulesSupported());
 const linkedSchedule=(scheduleSupportedNow&&old&&typeof scheduleForEntry==='function')
  ?scheduleForEntry(old):null;
 const installmentCount=wantsDeferred?Number($('installmentCount').value):0;
 if(wantsDeferred&&(!Number.isInteger(installmentCount)||installmentCount<2||installmentCount>36)){toast('Informe entre 2 e 36 parcelas.',true);$('installmentCount').focus();return;}
 const installmentStart=wantsDeferred?(oldCategory?.installmentStart||$('fMonth').value):'';
 const seriesId=(wantsMonthly||wantsDeferred)?(wasSeriesId||createSeriesId()):'';
 const seriesEnd=wantsDeferred?monthOffset(installmentStart,installmentCount-1):(wantsMonthly?$('repeatUntil').value:'');
 const expenseCategoryValue=type==='Entrada'?'':$('expenseCategory').value;
 const dueRaw=$('dueDate')?$('dueDate').value.trim():'';
 const dueDateValue=type==='Entrada'?(old?normalizeVenceEm(old.venceEm):null):normalizeVenceEm(dueRaw);
 if(type!=='Entrada'&&dueRaw&&!dueDateValue){toast('Data de vencimento inválida.',true);$('dueDate').focus();return;}
 const dueDayRaw=$('dueDay')?$('dueDay').value.trim():'';
 const dueDayValue=(wantsMonthly||wantsDeferred)&&dueDayRaw?Math.trunc(Number(dueDayRaw)):null;
 if((wantsMonthly||wantsDeferred)&&dueDayRaw&&(!Number.isInteger(dueDayValue)||dueDayValue<1||dueDayValue>31)){
  toast('Vence todo dia: informe um dia de 1 a 31.',true);$('dueDay').focus();return;
 }
 /* Dia da programação: o campo manda; sem ele, o dia da data escolhida. */
 const scheduleDueDay=(wantsMonthly||wantsDeferred)
  ?(dueDayValue||(dueDateValue?Number(dueDateValue.slice(8,10)):null)):null;
 const item={
  id:editingId||(typeof attachmentDraftId!=='undefined'&&attachmentDraftId)||createEntryUuid(),
  mes:$('fMonth').value,
  pessoa:old?old.pessoa:'',
  tipo:type,
  categoria:encodeCategory($('description').value.trim(),nature,type,$('importantFlag').checked,seriesId,seriesEnd,expenseCategoryValue,type==='Entrada'?'':$('paymentCodeInput').value,$('paymentCodeInput').value.trim()?(String($('paymentCodeKind').textContent).toLowerCase().includes('boleto')?'BOLETO':'PIX'):'',installmentStart,installmentCount),
  categoriaDespesa:expenseCategoryValue,
  valor:amountValue,
  venceEm:dueDateValue,
  pago:old?!!old.pago:$('paidOnCreate').checked,
  revision:old?Number(old.revision)||0:0
 };
 let repeatMonths=[];
 if(wantsMonthly){
  try{repeatMonths=monthKeysBetween(item.mes,$('repeatUntil').value,scheduleSupportedNow?120:36);}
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
 /* Anexo preparado em lançamento novo vai junto ao salvar, dependente
    do lançamento na fila. Em parcelado/repetição a ocorrência ainda não
    é uma linha real, então o anexo entra depois, editando a ocorrência. */
 if(!pendingDelete&&type!=='Entrada'&&typeof attachmentStaged!=='undefined'&&attachmentStaged.length){
  if(wantsMonthly||wantsDeferred){
   toast('Com repetição ou parcelas, salve primeiro e anexe o comprovante editando a ocorrência.',true);
   return;
  }
  if(typeof queueStagedAttachments==='function')queueStagedAttachments(item);
 }

 /* Excluir: some da tela na hora, com Desfazer; sincroniza atrás. */
 if(pendingDelete){
  /* Excluir ocorrência de programação: só esta (anota mês pulado, não
     renasce) ou série toda (apaga programação e futuras não pagas). */
  if(linkedSchedule){
   const target=old;
   const scope=await appChoiceDialog('Excluir ocorrência',
    'Excluir só a ocorrência de '+monthLabel(target.mes)+' ou a série toda?\n\n'+
    'Série toda apaga a programação e as ocorrências futuras ainda não pagas. O que já foi pago fica no histórico.',
    [{value:'only',label:'Só esta'},{value:'series',label:'Série toda',danger:true}]);
   if(!scope)return;
   month=target.mes; saveCurrentMonth();
   if(scope==='only'){
    const wasVirtual=!!target._virtual;
    entries=entries.filter(x=>String(x.id)!==String(target.id));
    if(!wasVirtual)locallySavedEntries.delete(String(target.id));
    closeSheet(); render(); signalSyncing();
    let skippedSchedule=null;
    toastUndo('Ocorrência excluída.',async()=>{
     try{
      const current=skippedSchedule||linkedSchedule;
      await saveScheduleFlow({...linkedSchedule,mesesPulados:(linkedSchedule.mesesPulados||[]).filter(m=>m!==target.mes)},current.revision);
      if(!wasVirtual)await restoreDeletedEntries([{...target}]);
      refreshEntriesWithDrawn(); toast('Exclusão desfeita.');
     }catch(error){toast('Não foi possível desfazer: '+error.message,true);}
    });
    void (async()=>{
     try{
      const result=await saveScheduleFlow(MD_SCHEDULES.planSkipMonth(linkedSchedule,target.mes),linkedSchedule.revision);
      skippedSchedule=result.schedule;
      if(!wasVirtual)await sendRawDelete(target,{undoWindowMs:5000});
      refreshEntriesWithDrawn();
     }catch(error){
      toast('A exclusão ficou pendente: '+error.message,true);
      refreshEntriesWithDrawn();
     }
    })();
    return;
   }
   /* Série toda: confere as linhas reais futuras antes de apagar qualquer
      coisa; se não der para conferir, nada é apagado. */
   let scanned=[];
   if(navigator.onLine!==false){
    toast('Conferindo ocorrências futuras…');
    try{
     const info=typeof scheduleMaterializedInfo==='function'
      ?scheduleMaterializedInfo(linkedSchedule.id):{known:false,months:[]};
     if(info.known){
      /* Só meses que já viraram linha real: sem varrer a série inteira. */
      const months=info.months.filter(m=>m>=target.mes&&m<=linkedSchedule.mesFinal);
      const groups=await Promise.all(months.map(async m=>{
       const res=await fetchMonthEntriesRaw(m);
       if(!res.ok)throw new Error(res.error||('Não consegui consultar '+monthLabel(m)+'.'));
       return res.rows;
      }));
      scanned.push(...groups.flat());
     }else{
      /* LEGADO isolado: programação sem registro local de materialização
         (antiga/migrada em outro aparelho) varre uma vez, nomeado aqui.
         Remover quando toda programação tiver registro conhecido. */
      let cursor=target.mes;
      while(cursor<=linkedSchedule.mesFinal){
       const chunkEnd=MD_SCHEDULES.addMonths(cursor,59)<linkedSchedule.mesFinal
        ?MD_SCHEDULES.addMonths(cursor,59):linkedSchedule.mesFinal;
       scanned.push(...await fetchMonthRange(cursor,chunkEnd));
       cursor=MD_SCHEDULES.addMonths(chunkEnd,1);
      }
     }
    }catch(error){
     toast('Não consegui conferir as ocorrências futuras ('+error.message+'). Nada foi apagado.',true);
     return;
    }
   }
   const knownRows=[...new Map([...scanned,...stripVirtualEntries(entries)]
    .map(r=>[String(r.id),r])).values()];
   const plan=MD_SCHEDULES.planDeleteSeries(linkedSchedule,knownRows,target.mes);
   const rowsToDelete=knownRows.filter(r=>plan.deleteRowIds.includes(String(r.id)));
   entries=entries.filter(x=>x._scheduleId!==linkedSchedule.id&&!plan.deleteRowIds.includes(String(x.id)));
   rowsToDelete.forEach(r=>locallySavedEntries.delete(String(r.id)));
   closeSheet(); render(); signalSyncing();
   toast('Série excluída. Histórico pago mantido.');
   void (async()=>{
    try{
     await deleteScheduleFlow(linkedSchedule);
     for(const row of rowsToDelete)await sendRawDelete(row);
     refreshEntriesWithDrawn();
    }catch(error){
     toast('A exclusão da série ficou pendente: '+error.message,true);
     refreshEntriesWithDrawn();
    }
   })();
   return;
  }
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
    for(const linkedItem of linked){if(undone)return;await sendRawDelete(linkedItem,{undoWindowMs:5000});}
    if(undone)return;
    await sendRawDelete(target,{undoWindowMs:5000});
   }catch(error){
    if(!undone)toast('A exclusão ficou pendente: '+error.message,true);
    if(typeof refreshSyncSignal==='function')void refreshSyncSignal();
   }
  })();
  return;
 }

 /* Programação nova (backend novo): salva só a programação (+ 1ª parcela
    real, ou ocorrência inicial se já paga/editando linha existente).
    Editar ocorrência de programação pergunta só esta / esta e próximas.
    Série antiga (legada) não entra aqui: segue o fluxo de hoje. */
 if(linkedSchedule||(scheduleSupportedNow&&(wantsMonthly||wantsDeferred)&&!wasSeriesId)){
  const scheduleChanges={
   descricao:$('description').value.trim(),
   tipo:type,
   valor:amountValue,
   categoriaDespesa:expenseCategoryValue,
   natureza:nature,
   importante:$('importantFlag').checked,
   venceDia:scheduleDueDay
  };
  const withPaymentCode=(categoria,source)=>{
   const marker=String(source||'').match(/\[!PGTO:(?:PIX|BOLETO):[A-Za-z0-9_-]+!\]/);
   return marker&&!categoria.includes('[!PGTO:')?categoria+' '+marker[0]:categoria;
  };
  const scheduleError=error=>{
   toast(error&&error.conflict
    ?'A programação mudou em outro aparelho. Confira a lista atual e tente de novo.'
    :'Programação salva neste aparelho, sincronização pendente: '+(error?.message||error),true);
   refreshEntriesWithDrawn();
   if(typeof refreshSyncSignal==='function')void refreshSyncSignal();
  };
  if(!linkedSchedule){
   const kind=wantsDeferred?'parcela':'repetir';
   const validation=MD_SCHEDULES.validateScheduleInput({
    kind,mesInicial:item.mes,mesFinal:seriesEnd,parcelas:installmentCount
   });
   if(validation){toast(validation,true);return;}
   const schedule=MD_SCHEDULES.normalizeSchedule({
    id:seriesId,kind,...scheduleChanges,
    mesInicial:item.mes,mesFinal:seriesEnd,
    parcelas:wantsDeferred?installmentCount:null,mesesPulados:[],revision:0
   });
   /* 1ª parcela é linha real; repetir só vira linha se já paga ou se está
      transformando um lançamento existente. O resto é desenhado. */
   let initialReal=null;
   if(wantsDeferred||item.pago||editingAtSubmit){
    initialReal={
     ...item,
     venceEm:dueDateValue||dueDateForMonthDay(item.mes,scheduleDueDay),
     id:editingAtSubmit?item.id:MD_SCHEDULES.occurrenceId(seriesId,item.mes),
     categoria:withPaymentCode(MD_SCHEDULES.encodeOccurrenceCategory(schedule),item.categoria)
    };
   }
   month=item.mes; saveCurrentMonth();
   if(initialReal)applySavedEntryLocally(initialReal);
   closeSheet(); render(); signalSyncing();
   toast(wantsDeferred
    ?'Parcelado criado. As próximas parcelas já aparecem desenhadas nos meses seguintes.'
    :'Repetição criada até '+monthLabel(seriesEnd)+'. As ocorrências aparecem desenhadas em cada mês.');
   void (async()=>{
    try{
     await saveScheduleFlow(schedule,0,initialReal?{materializedMonths:[initialReal.mes]}:{});
     if(initialReal)await sendRawSave(cleanEntryForSave(initialReal),editingAtSubmit?snapshotAtSubmit:null);
     refreshEntriesWithDrawn();
    }catch(error){scheduleError(error);}
   })();
   return;
  }
  /* Editando ocorrência (desenhada ou materializada) de uma programação. */
  const kindSwitched=(wantsDeferred&&linkedSchedule.kind!=='parcela')||
   (wantsMonthly&&linkedSchedule.kind!=='repetir');
  const wantsSeries=wantsMonthly||wantsDeferred;
  let scope='only';
  if(wantsSeries&&!kindSwitched&&item.mes===old.mes){
   scope=await appChoiceDialog('Editar ocorrência',
    'Aplicar a alteração só na ocorrência de '+monthLabel(old.mes)+' ou nesta e nas próximas?\n\n'+
    'O passado e o que já foi pago não mudam.',
    [{value:'only',label:'Só esta'},{value:'next',label:'Esta e as próximas'}]);
   if(!scope)return;
  }
  month=item.mes; saveCurrentMonth();
  if(scope==='only'){
   const realItem={
    ...item,
    venceEm:dueDateValue,
    id:old._virtual?MD_SCHEDULES.occurrenceId(linkedSchedule.id,old.mes):old.id,
    pago:!!old.pago,
    categoria:wantsSeries&&!kindSwitched
     ?withPaymentCode(MD_SCHEDULES.encodeOccurrenceCategory(linkedSchedule,scheduleChanges),item.categoria)
     :item.categoria
   };
   entries=entries.filter(x=>String(x.id)!==String(old.id));
   applySavedEntryLocally(realItem);
   closeSheet(); render(); signalSyncing();
   toast(kindSwitched
    ?'Só esta ocorrência atualizada (a série continua como estava).'
    :'Só esta ocorrência atualizada.');
   void (async()=>{
    try{
     /* Mês pulado: a desenhada não renasce se a linha real sair depois. */
     await saveScheduleFlow(MD_SCHEDULES.planSkipMonth(linkedSchedule,old.mes),linkedSchedule.revision);
     if(typeof registerMaterializedMonth==='function')registerMaterializedMonth(linkedSchedule.id,realItem.mes);
     await sendRawSave(cleanEntryForSave(realItem),old._virtual?null:snapshotAtSubmit);
     refreshEntriesWithDrawn();
    }catch(error){scheduleError(error);}
   })();
   return;
  }
  const nextFinal=wantsDeferred
   ?monthOffset(linkedSchedule.mesInicial,installmentCount-1)
   :$('repeatUntil').value;
  const validation=MD_SCHEDULES.validateScheduleInput({
   kind:linkedSchedule.kind,mesInicial:old.mes,mesFinal:nextFinal,
   parcelas:linkedSchedule.kind==='parcela'
    ?MD_SCHEDULES.monthDiff(old.mes,nextFinal)+1:null
  });
  if(validation||nextFinal<old.mes){
   toast(validation||'O mês final não pode ser anterior a esta ocorrência.',true);
   return;
  }
  const plan=MD_SCHEDULES.planEditNext(
   linkedSchedule,old.mes,{...scheduleChanges,mesFinal:nextFinal},createSeriesId()
  );
  const currentReal={
   ...item,
   venceEm:dueDateValue||dueDateForMonthDay(old.mes,scheduleDueDay),
   id:old._virtual?MD_SCHEDULES.occurrenceId(plan.created.id,old.mes):old.id,
   mes:old.mes,
   pago:!!old.pago,
   categoria:withPaymentCode(MD_SCHEDULES.encodeOccurrenceCategory(plan.created),item.categoria)
  };
  entries=entries.filter(x=>String(x.id)!==String(old.id));
  applySavedEntryLocally(currentReal);
  closeSheet(); render(); signalSyncing();
  toast('Programação atualizada desta ocorrência em diante.');
  void (async()=>{
   try{
    if(plan.truncated)await saveScheduleFlow(plan.truncated,linkedSchedule.revision);
    await saveScheduleFlow(plan.created,plan.truncated?0:linkedSchedule.revision,{materializedMonths:[currentReal.mes]});
    await sendRawSave(cleanEntryForSave(currentReal),old._virtual?null:snapshotAtSubmit);
    refreshEntriesWithDrawn();
   }catch(error){scheduleError(error);}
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
  const occurrences=repeatMonths.map(monthKey=>monthKey===item.mes?item:{...item,id:createEntryUuid(),mes:monthKey,pago:false,revision:0,venceEm:dueDateForMonthDay(monthKey,scheduleDueDay)});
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
     const futureDue=scheduleDueDay?dueDateForMonthDay(existingItem.mes,scheduleDueDay):normalizeVenceEm(existingItem.venceEm);
     if(category!==existingItem.categoria||existingItem.categoriaDespesa!==expenseCategoryValue||futureDue!==normalizeVenceEm(existingItem.venceEm)){
      await sendRawSave({...existingItem,categoria:category,categoriaDespesa:expenseCategoryValue,venceEm:futureDue},existingItem);
     }
    }
    for(const monthKey of repeatMonths.filter(k=>k!==item.mes&&!coveredMonths.has(k)&&!ambiguousMonths.includes(k))){
     await sendRawSave({...item,id:createEntryUuid(),mes:monthKey,pago:false,revision:0,venceEm:dueDateForMonthDay(monthKey,scheduleDueDay)});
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
