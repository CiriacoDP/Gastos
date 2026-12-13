/* Anexos do lançamento: comprovante salvo no Drive, com escolha de pasta.
   A escolha fica guardada neste aparelho e é restrita à subárvore da
   pasta CONTAS (validada no backend). Padrão: pasta automática do mês
   dentro da CONTAS (ex.: CONTAS › 12 DEZEMBRO).
   Lançamento novo: os arquivos ficam preparados e são enfileirados ao
   salvar, dependentes do lançamento na fila offline.
   Lançamento existente: anexa na hora pela mesma fila; listar, ver e
   excluir usam listDocuments/deleteDocument. */
const ATTACHMENT_FOLDER_KEY='md-attachment-folder-v1';
const ATTACHMENT_MAX_BYTES=8*1024*1024;
const ATTACHMENT_MONTH_NAMES=['JANEIRO','FEVEREIRO','MARÇO','ABRIL','MAIO','JUNHO','JULHO','AGOSTO','SETEMBRO','OUTUBRO','NOVEMBRO','DEZEMBRO'];
let attachmentDraftId=null;
let attachmentStaged=[];
let attachmentEntryId=null;
let attachmentVirtual=false;
let attachmentDocs=[];
let attachmentQueued=[];
let attachmentFolderSupport=null; // null=desconhecido, true/false após sondar listFolders
let attachmentFolderProbe=null;
let folderPickerState=null;

function attachmentMonthFolderName(monthKey){
 const m=String(monthKey||'').match(/^(\d{4})-(\d{2})$/);
 if(!m)return '';
 const name=ATTACHMENT_MONTH_NAMES[Number(m[2])-1];
 return name?m[2]+' '+name:'';
}
function attachmentFolderChoice(){
 try{
  const saved=JSON.parse(localStorage.getItem(ATTACHMENT_FOLDER_KEY)||'null');
  if(saved&&saved.mode==='folder'&&saved.folderId){
   return {mode:'folder',folderId:String(saved.folderId),
    path:Array.isArray(saved.path)&&saved.path.length?saved.path.map(String):['CONTAS']};
  }
 }catch(error){}
 return {mode:'month'};
}
function saveAttachmentFolderChoice(choice){
 try{localStorage.setItem(ATTACHMENT_FOLDER_KEY,JSON.stringify(choice));}catch(error){}
 renderAttachmentFolderLine();
}
function attachmentFolderLabel(monthKey){
 const choice=attachmentFolderChoice();
 if(choice.mode==='folder')return choice.path.join(' › ');
 const folder=attachmentMonthFolderName(monthKey||$('fMonth')?.value||month);
 return 'CONTAS'+(folder?' › '+folder:'')+' (pasta do mês)';
}
function attachmentMimeType(file){
 const type=String(file?.type||'').toLowerCase();
 if(type==='image/jpg')return 'image/jpeg';
 if(['application/pdf','image/jpeg','image/png','image/webp'].includes(type))return type;
 const name=String(file?.name||'').toLowerCase();
 if(name.endsWith('.pdf'))return 'application/pdf';
 if(name.endsWith('.jpg')||name.endsWith('.jpeg'))return 'image/jpeg';
 if(name.endsWith('.png'))return 'image/png';
 if(name.endsWith('.webp'))return 'image/webp';
 return '';
}

function attachmentExtension(mimeType){
 return {'application/pdf':'.pdf','image/jpeg':'.jpg','image/png':'.png','image/webp':'.webp'}[mimeType]||'';
}
function sanitizeAttachmentBaseName(value){
 return String(value||'')
  .replace(/\.(pdf|jpe?g|png|webp)$/i,'')
  .replace(/[\\/:*?"<>|]/g,' ')
  .replace(/\s+/g,' ')
  .trim()
  .slice(0,120)
  .trim();
}
function suggestedAttachmentName(description,mimeType,originalName){
 const ext=attachmentExtension(mimeType);
 const fromDescription=sanitizeAttachmentBaseName(description);
 if(fromDescription)return fromDescription+ext;
 const original=sanitizeAttachmentBaseName(originalName);
 if(original&&!/^(image|img|photo|foto|arquivo|anexo|documento|scan|download)([ _-]?\d+)?$/i.test(original))return original+ext;
 return 'Comprovante'+ext;
}
function normalizeAttachmentName(name,mimeType,description){
 const ext=attachmentExtension(mimeType);
 const base=sanitizeAttachmentBaseName(name);
 return (base||sanitizeAttachmentBaseName(description)||'Comprovante')+ext;
}
function attachmentSizeLabel(bytes){
 const size=Number(bytes)||0;
 if(size<1024)return size+' B';
 if(size<1024*1024)return (size/1024).toFixed(0)+' KB';
 return (size/(1024*1024)).toFixed(1).replace('.',',')+' MB';
}
function readAttachmentFile(file){
 return new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(String(reader.result||'').split(',').pop()||'');
  reader.onerror=()=>reject(new Error('Não consegui ler o arquivo '+file.name+'.'));
  reader.readAsDataURL(file);
 });
}
async function backendAction(payload){
 if(typeof dataServicePost==='function')return dataServicePost(payload);
 return {ok:false,error:'Conexão não configurada.',data:null};
}
/* Sonda listFolders uma vez por sessão: backend antigo responde
   "Ação inválida" e aí a escolha de pasta fica indisponível, sem
   fingir que o anexo vai para a pasta escolhida. */
function probeAttachmentFolderSupport(){
 if(attachmentFolderSupport!==null)return Promise.resolve(attachmentFolderSupport);
 if(attachmentFolderProbe)return attachmentFolderProbe;
 if(!api()||navigator.onLine===false)return Promise.resolve(null);
 attachmentFolderProbe=(async()=>{
  try{
   const result=await backendAction({action:'listFolders'});
   attachmentFolderSupport=!!(result.ok&&result.data&&Array.isArray(result.data.folders));
  }catch(error){attachmentFolderSupport=null;}
  attachmentFolderProbe=null;
  renderAttachmentFolderLine();
  return attachmentFolderSupport;
 })();
 return attachmentFolderProbe;
}
function renderAttachmentFolderLine(){
 const label=$('attachmentFolderLabel');
 if(!label)return;
 const button=$('attachmentFolderBtn');
 if(attachmentFolderSupport===false){
  label.textContent='Salvar em: pasta padrão do Drive (atualize o backend para escolher a pasta)';
  if(button)button.disabled=true;
  return;
 }
 label.textContent='Salvar em: '+attachmentFolderLabel();
 if(button)button.disabled=attachmentVirtual;
}
function attachmentUploadPayload(entryId,entryMonth,staged){
 const choice=attachmentFolderChoice();
 return {
  entryId:String(entryId),
  documentId:staged.documentId,
  kind:'comprovante',
  paymentCode:$('paymentCodeInput')?.value?.trim()||'',
  ...(choice.mode==='folder'
   ?{folderId:choice.folderId}
   :{folderMode:'month',folderMonth:entryMonth}),
  file:{name:staged.name,mimeType:staged.mimeType,base64:staged.base64}
 };
}
async function queueAttachmentUpload(entryId,entryMonth,staged){
 const result=await sendRawDocumentUpload(attachmentUploadPayload(entryId,entryMonth,staged));
 return result;
}
/* Chamado pelo submit do formulário: enfileira os anexos preparados de
   um lançamento novo, dependentes do salvamento na fila offline. */
function queueStagedAttachments(item){
 if(!attachmentStaged.length)return;
 const staged=attachmentStaged;
 attachmentStaged=[];
 staged.forEach(file=>{
  file.name=normalizeAttachmentName(file.name,file.mimeType,item?.descricao||item?.description);
 });
 void (async()=>{
  for(const file of staged){
   try{await queueAttachmentUpload(item.id,item.mes,file);}
   catch(error){toast('Anexo "'+file.name+'" ficou pendente: '+error.message,true);}
  }
  if(typeof refreshSyncSignal==='function')void refreshSyncSignal();
 })();
}
function renderAttachmentList(){
 const list=$('attachmentList');
 if(!list)return;
 list.replaceChildren();
 const status=$('attachmentStatus');
 const rows=[];
 attachmentDocs.forEach(doc=>rows.push({doc,queued:false}));
 attachmentQueued
  .filter(op=>!attachmentDocs.some(doc=>String(doc.id)===String(op.body.documentId)))
  .forEach(op=>rows.push({op,queued:true}));
 attachmentStaged.forEach(file=>rows.push({file,staged:true}));
 if(!rows.length){
  const empty=document.createElement('p');
  empty.className='attachment-empty';
  empty.textContent=attachmentVirtual
   ?'Salve esta ocorrência para poder anexar o comprovante.'
   :'Nenhum anexo neste lançamento.';
  list.appendChild(empty);
 }
 rows.forEach(row=>{
  const item=document.createElement('div');
  item.className='attachment-row';
  const main=document.createElement('div');
  main.className='set-main';
  const name=document.createElement('div');
  name.className='set-name attachment-name';
  const desc=document.createElement('div');
  desc.className='set-desc';
  if(row.doc){
   name.textContent=row.doc.name||'Anexo';
   desc.textContent=[attachmentSizeLabel(row.doc.size),row.doc.folderPath||'',row.doc.createdAt||'']
    .filter(Boolean).join(' · ');
  }else if(row.queued){
   const failed=row.op.status==='failed'||row.op.status==='conflict';
   name.textContent=row.op.body.file?.name||'Anexo';
   desc.textContent=failed
    ?'Recusado — revisar em Ajustes > Dados'
    :'Aguardando sincronização';
  }else{
   const nameInput=document.createElement('input');
   nameInput.type='text';
   nameInput.className='attachment-name-input';
   nameInput.value=row.file.name;
   nameInput.maxLength=130;
   nameInput.setAttribute('aria-label','Nome do anexo no Drive');
   nameInput.addEventListener('input',()=>{
    row.file.nameEdited=true;
    row.file.name=nameInput.value;
   });
   nameInput.addEventListener('blur',()=>{
    row.file.name=normalizeAttachmentName(nameInput.value,row.file.mimeType,$('description')?.value);
    nameInput.value=row.file.name;
   });
   name.replaceChildren(nameInput);
   desc.textContent=attachmentSizeLabel(row.file.size)+(attachmentEntryId
    ?' · confira o nome e toque em Enviar'
    :' · vai junto ao salvar');
  }
  main.append(name,desc);
  item.appendChild(main);
  if(row.doc&&row.doc.url){
   const view=document.createElement('a');
   view.className='btn btn-ghost attachment-action';
   view.textContent='Ver';
   view.href=row.doc.url;
   view.target='_blank';
   view.rel='noopener';
   item.appendChild(view);
   const del=document.createElement('button');
   del.type='button';
   del.className='btn btn-ghost attachment-action attachment-delete';
   del.textContent='Excluir';
   del.addEventListener('click',()=>void deleteAttachment(row.doc));
   item.appendChild(del);
  }else if(row.staged){
   if(attachmentEntryId){
    const send=document.createElement('button');
    send.type='button';
    send.className='btn btn-ghost attachment-action';
    send.textContent='Enviar';
    send.addEventListener('click',async()=>{
     row.file.name=normalizeAttachmentName(row.file.name,row.file.mimeType,$('description')?.value);
     send.disabled=true;
     try{
      await queueAttachmentUpload(attachmentEntryId,$('fMonth').value,row.file);
      attachmentStaged=attachmentStaged.filter(f=>f!==row.file);
      toast(navigator.onLine===false
       ?'Anexo salvo no aparelho. Será enviado quando a conexão voltar.'
       :'Anexo "'+row.file.name+'" enviado para '+attachmentFolderLabel($('fMonth').value)+'.');
     }catch(error){
      send.disabled=false;
      toast('Não consegui anexar "'+row.file.name+'": '+error.message,true);
     }
     await refreshAttachmentQueued();
     renderAttachmentList();
     if(typeof refreshSyncSignal==='function')void refreshSyncSignal();
    });
    item.appendChild(send);
   }
   const remove=document.createElement('button');
   remove.type='button';
   remove.className='btn btn-ghost attachment-action attachment-delete';
   remove.textContent='Remover';
   remove.addEventListener('click',()=>{
    attachmentStaged=attachmentStaged.filter(f=>f!==row.file);
    renderAttachmentList();
   });
   item.appendChild(remove);
  }else if(row.queued&&row.op.status!=='failed'&&row.op.status!=='conflict'){
   const cancel=document.createElement('button');
   cancel.type='button';
   cancel.className='btn btn-ghost attachment-action attachment-delete';
   cancel.textContent='Cancelar';
   cancel.addEventListener('click',async()=>{
    await deleteOutboxOperation(row.op.operationId);
    attachmentQueued=attachmentQueued.filter(op=>op!==row.op);
    renderAttachmentList();
    if(typeof refreshSyncSignal==='function')void refreshSyncSignal();
   });
   item.appendChild(cancel);
  }
  list.appendChild(item);
 });
 if(status&&!status.dataset.keep)status.textContent='';
}
async function refreshAttachmentQueued(){
 if(!attachmentEntryId||typeof getOutboxOperations!=='function'){attachmentQueued=[];return;}
 try{
  const operations=await getOutboxOperations();
  attachmentQueued=operations.filter(op=>
   op.type==='uploadDocument'&&String(op.body.entryId)===String(attachmentEntryId));
 }catch(error){attachmentQueued=[];}
}
async function loadAttachments(){
 renderAttachmentFolderLine();
 await refreshAttachmentQueued();
 renderAttachmentList();
 if(!attachmentEntryId||attachmentVirtual||!api()||navigator.onLine===false)return;
 const status=$('attachmentStatus');
 if(status){status.dataset.keep='1';status.textContent='Carregando anexos…';}
 try{
  const result=await backendAction({action:'listDocuments',entryId:String(attachmentEntryId)});
  if(result.ok&&Array.isArray(result.data?.documents)){
   attachmentDocs=result.data.documents;
   if(status){delete status.dataset.keep;status.textContent='';}
  }else if(status){
   status.textContent='Não consegui listar os anexos agora.';
  }
 }catch(error){
  if(status)status.textContent='Não consegui listar os anexos agora.';
 }
 await refreshAttachmentQueued();
 renderAttachmentList();
}
async function deleteAttachment(doc){
 if(!await appConfirm('Excluir o anexo "'+(doc.name||'Anexo')+'" do Drive?'))return;
 try{
  const result=await backendAction({action:'deleteDocument',documentId:String(doc.id)});
  if(!result.ok)throw new Error(result.error||'Não foi possível excluir o anexo.');
  attachmentDocs=attachmentDocs.filter(d=>String(d.id)!==String(doc.id));
  renderAttachmentList();
  toast('Anexo excluído.');
 }catch(error){toast(error.message,true);}
}
async function handleAttachmentFiles(fileList){
 const files=[...(fileList||[])];
 if(!files.length)return;
 if(!api()){toast('Configure a conexão com a planilha primeiro.',true);return;}
 for(const file of files){
  const mimeType=attachmentMimeType(file);
  if(!mimeType){toast('"'+file.name+'": formato não permitido. Use PDF, JPG, PNG ou WEBP.',true);continue;}
  if(!file.size||file.size>ATTACHMENT_MAX_BYTES){
   toast('"'+file.name+'" ultrapassa o limite de 8 MB.',true);continue;
  }
  let base64;
  try{base64=await readAttachmentFile(file);}
  catch(error){toast(error.message,true);continue;}
  const staged={
   documentId:createEntryUuid(),
   name:suggestedAttachmentName($('description')?.value,mimeType,file.name),
   nameEdited:false,mimeType,size:file.size,base64
  };
  attachmentStaged.push(staged);
 }
 await refreshAttachmentQueued();
 renderAttachmentList();
 if(typeof refreshSyncSignal==='function')void refreshSyncSignal();
}
/* ---------- seletor de pasta ---------- */
function closeFolderPicker(){
 const overlay=$('folderPicker');
 if(!overlay)return;
 overlay.classList.remove('open');
 setTimeout(()=>{overlay.hidden=true;},180);
 folderPickerState=null;
}
function renderFolderPicker(){
 const state=folderPickerState;
 if(!state)return;
 const crumbs=$('folderPickerCrumbs');
 crumbs.replaceChildren();
 state.path.forEach((part,index)=>{
  if(index){
   const sep=document.createElement('span');
   sep.textContent='›';sep.className='folder-crumb-sep';
   crumbs.appendChild(sep);
  }
  const btn=document.createElement('button');
  btn.type='button';btn.className='folder-crumb';btn.textContent=part.name;
  btn.disabled=index===state.path.length-1;
  btn.addEventListener('click',()=>void loadFolderPicker(part.id));
  crumbs.appendChild(btn);
 });
 const list=$('folderPickerList');
 list.replaceChildren();
 const filter=String($('folderPickerSearch').value||'').trim().toLowerCase();
 const visible=state.folders.filter(f=>!filter||f.name.toLowerCase().includes(filter));
 if(!visible.length){
  const empty=document.createElement('p');
  empty.className='attachment-empty';
  empty.textContent=filter?'Nenhuma pasta com esse nome aqui.':'Nenhuma subpasta aqui.';
  list.appendChild(empty);
 }
 visible.forEach(folder=>{
  const row=document.createElement('button');
  row.type='button';row.className='set-row folder-row';
  const main=document.createElement('span');main.className='set-main';
  const name=document.createElement('span');name.className='set-name';name.textContent='📁 '+folder.name;
  main.appendChild(name);
  const chevron=document.createElement('span');chevron.textContent='›';chevron.className='folder-chevron';
  row.append(main,chevron);
  row.addEventListener('click',()=>void loadFolderPicker(folder.id));
  list.appendChild(row);
 });
 $('folderPickerStatus').textContent=state.truncated
  ?'Mostrando as primeiras '+state.folders.length+' pastas. Use a busca para filtrar.'
  :'';
 $('folderPickerUse').textContent='Usar esta pasta: '+state.path.map(p=>p.name).join(' › ');
}
async function loadFolderPicker(parentId){
 const status=$('folderPickerStatus');
 status.textContent='Carregando pastas…';
 try{
  const result=await backendAction({action:'listFolders',...(parentId?{parentId}:{})});
  if(!result.ok||!result.data||!Array.isArray(result.data.folders)){
   throw new Error(result.error||result.data?.message||'Não consegui listar as pastas.');
  }
  if(!result.data.folder){
   status.textContent=result.data.message||'A pasta CONTAS não foi encontrada no Drive.';
   folderPickerState={path:[],folders:[],truncated:false};
   $('folderPickerList').replaceChildren();
   $('folderPickerCrumbs').replaceChildren();
   return;
  }
  folderPickerState={
   path:result.data.path||[result.data.folder],
   folders:result.data.folders,
   truncated:!!result.data.truncated
  };
  renderFolderPicker();
 }catch(error){
  status.textContent=error.message;
 }
}
function openFolderPicker(){
 const overlay=$('folderPicker');
 overlay.hidden=false;
 requestAnimationFrame(()=>overlay.classList.add('open'));
 $('folderPickerSearch').value='';
 void loadFolderPicker('');
}
function initAttachments(item){
 attachmentEntryId=item?String(item.id):null;
 attachmentVirtual=!!(item&&item._virtual);
 attachmentDraftId=item?null:createEntryUuid();
 attachmentStaged=[];
 attachmentDocs=[];
 attachmentQueued=[];
 const addBtn=$('attachmentAddBtn');
 if(addBtn)addBtn.disabled=attachmentVirtual;
 renderAttachmentFolderLine();
 void probeAttachmentFolderSupport();
 void loadAttachments();
}
if(typeof window!=='undefined')window.initAttachmentBindings=function(){
 const input=$('attachmentInput');
 $('attachmentAddBtn').addEventListener('click',()=>input.click());
 input.addEventListener('change',()=>{
  void handleAttachmentFiles(input.files);
  input.value='';
 });
 $('attachmentFolderBtn').addEventListener('click',openFolderPicker);
 $('fMonth').addEventListener('change',renderAttachmentFolderLine);
 $('description').addEventListener('input',()=>{
  let changed=false;
  attachmentStaged.forEach(file=>{
   if(file.nameEdited)return;
   file.name=suggestedAttachmentName($('description').value,file.mimeType,file.name);
   changed=true;
  });
  if(changed)renderAttachmentList();
 });
 $('folderPickerClose').addEventListener('click',closeFolderPicker);
 $('folderPickerCancel').addEventListener('click',closeFolderPicker);
 $('folderPicker').addEventListener('click',event=>{
  if(event.target===$('folderPicker'))closeFolderPicker();
 });
 $('folderPickerSearch').addEventListener('input',renderFolderPicker);
 $('folderPickerMonth').addEventListener('click',()=>{
  saveAttachmentFolderChoice({mode:'month'});
  closeFolderPicker();
  toast('Anexos vão para a pasta do mês dentro da CONTAS.');
 });
 $('folderPickerUse').addEventListener('click',()=>{
  if(!folderPickerState||!folderPickerState.path.length)return;
  const path=folderPickerState.path;
  saveAttachmentFolderChoice({
   mode:'folder',
   folderId:path[path.length-1].id,
   path:path.map(p=>p.name)
  });
  closeFolderPicker();
  toast('Pasta dos anexos: '+path.map(p=>p.name).join(' › '));
 });
};
if(typeof module!=='undefined'&&module.exports){
 module.exports={attachmentMonthFolderName,attachmentMimeType,attachmentSizeLabel,suggestedAttachmentName,normalizeAttachmentName,ATTACHMENT_MAX_BYTES};
}
