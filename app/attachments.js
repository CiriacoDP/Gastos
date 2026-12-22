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
  if(typeof localStorage==='undefined')return {mode:'month'};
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
 /* Comprovante só em despesa: nada de anexo escondido em entrada. */
 if(typeof type!=='undefined'&&type==='Entrada')return 0;
 const files=[...(fileList||[])];
 if(!files.length)return 0;
 if(!api()){toast('Configure a conexão com a planilha primeiro.',true);return 0;}
 let added=0;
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
  added++;
 }
 await refreshAttachmentQueued();
 renderAttachmentList();
 if(typeof refreshSyncSignal==='function')void refreshSyncSignal();
 return added;
}
/* ---------- colar comprovante da área de transferência ----------
   No iPhone, navigator.clipboard.read() existe desde o Safari 13.4 e
   mostra a confirmação "Colar" do sistema; imagem copiada vem como
   image/png. PDF copiado quase nunca é exposto ao navegador. Se a
   leitura direta falhar ou não houver imagem, cai para a área manual:
   tocar e segurar e escolher "Colar" entrega o arquivo pelo evento
   paste. Texto copiado (comprovante em texto) vira imagem PNG. */
const ATTACHMENT_CLIPBOARD_TYPES=['application/pdf','image/png','image/jpeg','image/webp'];
function attachmentClipboardType(types){
 const available=(types||[]).map(t=>String(t).toLowerCase());
 return ATTACHMENT_CLIPBOARD_TYPES.find(t=>available.includes(t))||'';
}
function wrapReceiptText(text,maxChars){
 const lines=[];
 String(text||'').replace(/\r\n?/g,'\n').split('\n').forEach(raw=>{
  let line=raw.trimEnd();
  if(!line){lines.push('');return;}
  while(line.length>maxChars){
   let cut=line.lastIndexOf(' ',maxChars);
   if(cut<maxChars*0.5)cut=maxChars;
   lines.push(line.slice(0,cut).trimEnd());
   line=line.slice(cut).trimStart();
  }
  lines.push(line);
 });
 return lines.slice(0,160);
}
function receiptTextToPngFile(text){
 return new Promise((resolve,reject)=>{
  const lines=wrapReceiptText(text,64);
  const canvas=document.createElement('canvas');
  canvas.width=1080;
  canvas.height=Math.min(6000,220+lines.length*44);
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='#0f3d4c';ctx.font='700 44px -apple-system,Helvetica,Arial,sans-serif';
  ctx.fillText('Comprovante',64,92);
  ctx.fillStyle='#1c2b31';ctx.font='32px ui-monospace,Menlo,monospace';
  lines.forEach((line,index)=>ctx.fillText(line,64,176+index*44));
  canvas.toBlob(blob=>{
   if(!blob){reject(new Error('Não consegui montar a imagem do comprovante.'));return;}
   resolve(new File([blob],'comprovante-colado.png',{type:'image/png'}));
  },'image/png');
 });
}
function showAttachmentPasteZone(message){
 const zone=$('attachmentPasteZone');
 if(!zone)return;
 zone.hidden=false;
 zone.textContent=message||'Toque e segure aqui e escolha “Colar”.';
 zone.focus();
}
function hideAttachmentPasteZone(){
 const zone=$('attachmentPasteZone');
 if(zone){zone.hidden=true;zone.textContent='';}
}
async function pasteAttachmentFromClipboard(){
 if(typeof type!=='undefined'&&type==='Entrada')return;
 if(attachmentVirtual){toast('Salve esta ocorrência para poder anexar o comprovante.',true);return;}
 if(!api()){toast('Configure a conexão com a planilha primeiro.',true);return;}
 const read=navigator.clipboard&&navigator.clipboard.read;
 if(typeof read==='function'){
  try{
   const items=await read.call(navigator.clipboard);
   for(const item of items||[]){
    /* Imagem ou PDF: tenta cada tipo aceito; se um falhar (ex.: PDF
       que o navegador anuncia mas não entrega), tenta o próximo. */
    const available=(item.types||[]).map(t=>String(t).toLowerCase());
    for(const mimeType of ATTACHMENT_CLIPBOARD_TYPES.filter(t=>available.includes(t))){
     try{
      const blob=await item.getType(mimeType);
      const file=new File([blob],'comprovante-colado'+attachmentExtension(mimeType),{type:mimeType});
      if(await handleAttachmentFiles([file])){hideAttachmentPasteZone();toast('Comprovante colado. Confira o nome e envie.');return;}
     }catch(error){/* tenta o próximo tipo */}
    }
   }
   for(const item of items||[]){
    if((item.types||[]).includes('text/plain')){
     const text=await (await item.getType('text/plain')).text();
     if(text&&text.trim().length>=20){
      const file=await receiptTextToPngFile(text.trim());
      if(await handleAttachmentFiles([file])){hideAttachmentPasteZone();toast('Comprovante em texto colado como imagem. Confira o nome e envie.');return;}
     }
    }
   }
   showAttachmentPasteZone('Não achei imagem ou PDF na área de transferência. Copie o comprovante no banco e toque e segure aqui para colar, ou use Anexar arquivo.');
   return;
  }catch(error){
   /* Safari pode bloquear a leitura direta: área manual resolve. */
  }
 }
 showAttachmentPasteZone('Toque e segure aqui e escolha “Colar” para colar o comprovante copiado (imagem ou PDF).');
}
async function handleAttachmentPasteEvent(event){
 if(typeof type!=='undefined'&&type==='Entrada')return false;
 const data=event.clipboardData;
 if(!data)return false;
 let files=[...(data.files||[])].filter(file=>attachmentMimeType(file));
 if(!files.length){
  /* Alguns navegadores entregam o arquivo só pelos items (PDF
     colado, por exemplo), sem aparecer em files. */
  files=[...(data.items||[])]
   .filter(item=>item.kind==='file'&&attachmentMimeType({type:item.type,name:''}))
   .map(item=>item.getAsFile())
   .filter(Boolean);
 }
 if(files.length){
  event.preventDefault();
  if(await handleAttachmentFiles(files)){hideAttachmentPasteZone();toast('Comprovante colado. Confira o nome e envie.');}
  return true;
 }
 const text=data.getData?data.getData('text/plain'):'';
 if(text&&text.trim().length>=20&&event.target===$('attachmentPasteZone')){
  event.preventDefault();
  const file=await receiptTextToPngFile(text.trim());
  if(await handleAttachmentFiles([file])){hideAttachmentPasteZone();toast('Comprovante em texto colado como imagem. Confira o nome e envie.');}
  return true;
 }
 return false;
}
/* Colar fora do lançamento: escolher a conta pendente do mês e cair
   direto na seção de anexo dela, já tentando colar. */
function pendingAccountsForPaste(){
 return (typeof entries!=='undefined'?entries:[])
  .filter(item=>item&&item.tipo!=='Entrada'&&!item.pago&&!item._virtual&&item.mes===month)
  .sort((a,b)=>Math.abs(Number(b.valor)||0)-Math.abs(Number(a.valor)||0));
}
function closePasteReceiptPicker(){
 const overlay=$('pasteReceiptPicker');
 if(!overlay)return;
 overlay.classList.remove('open');
 setTimeout(()=>{overlay.hidden=true;},180);
}
function openPasteReceiptPicker(){
 const overlay=$('pasteReceiptPicker');
 if(!overlay)return;
 const list=$('pasteReceiptList');
 list.replaceChildren();
 const pending=pendingAccountsForPaste();
 if(!pending.length){
  const empty=document.createElement('p');
  empty.className='attachment-empty';
  empty.textContent='Nenhuma conta pendente neste mês. Abra um lançamento e use “Colar comprovante” no anexo.';
  list.appendChild(empty);
 }
 pending.forEach(item=>{
  const row=document.createElement('button');
  row.type='button';row.className='set-row folder-row';
  const main=document.createElement('span');main.className='set-main';
  const name=document.createElement('span');name.className='set-name';
  name.textContent=(typeof decodeCategory==='function'?decodeCategory(item.categoria).description:'')||'Conta';
  const desc=document.createElement('span');desc.className='set-desc';
  desc.textContent=typeof money==='function'?money(Math.abs(Number(item.valor)||0)):'';
  main.append(name,desc);
  const chevron=document.createElement('span');chevron.textContent='›';chevron.className='folder-chevron';
  row.append(main,chevron);
  row.addEventListener('click',()=>{
   closePasteReceiptPicker();
   if(typeof openSheet==='function')openSheet(item);
   setTimeout(()=>$('attachmentPanel')?.scrollIntoView({block:'center',behavior:'smooth'}),120);
   void pasteAttachmentFromClipboard();
  });
  list.appendChild(row);
 });
 overlay.hidden=false;
 requestAnimationFrame(()=>overlay.classList.add('open'));
}

/* ---------- caixa de entrada de comprovantes ----------
   Comprovante enviado pelo Atalho do iOS chega sem vínculo. Aqui ele
   escolhe a conta e o backend move/renomeia o arquivo para a pasta
   escolhida da CONTAS e grava o vínculo, sem duplicar. */
let inboxDocs=[];
let inboxSelected=null;
const inboxGuesses=new Map(); // docId -> {state, match, parsed}
const inboxAutoTried=new Set();

/* ---------- supor a conta pelo comprovante ----------
   PDF de banco (PicPay) tem texto: o app lê valor, data e recebedor
   no aparelho e compara com as contas do mês. Vínculo automático só
   com correspondência única e forte (valor exato em uma única conta
   pendente + nome parecido); em dúvida, só sugere e ele confirma num
   toque; sem correspondência, fica como hoje, manual. Imagem não tem
   OCR aqui, então também fica manual. */
function normalizeReceiptText(value){
 return String(value||'').toLocaleLowerCase('pt-BR')
  .normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  .replace(/[^a-z0-9]+/g,' ').trim();
}
const RECEIPT_STOPWORDS=new Set(['conta','pagamento','boleto','pix','cartao',
 'de','da','do','das','dos','para','com','sem','mes','mensal']);
function receiptNameTokens(description){
 return normalizeReceiptText(description).split(' ')
  .filter(token=>token.length>=3&&!RECEIPT_STOPWORDS.has(token));
}
function receiptAmountToCents(raw){
 const clean=String(raw||'').replace(/\./g,'').replace(',','.');
 const value=Number(clean);
 return Number.isFinite(value)?Math.round(value*100):null;
}
function parseReceiptText(text){
 const source=String(text||'');
 const amounts=[];
 const amountRe=/R\$\s*([\d.]+,\d{2})/g;
 let m;
 while((m=amountRe.exec(source))){
  const cents=receiptAmountToCents(m[1]);
  if(cents!==null&&cents>0)amounts.push(cents);
 }
 let mainAmountCents=null;
 const labeled=source.match(/(?:valor(?:\s+do\s+pagamento|\s+total)?|total\s+pago|pagamento)\D{0,24}?R\$\s*([\d.]+,\d{2})/i);
 if(labeled)mainAmountCents=receiptAmountToCents(labeled[1]);
 if(mainAmountCents===null){
  const distinct=[...new Set(amounts)];
  if(distinct.length===1)mainAmountCents=distinct[0];
 }
 const dates=[];
 const dateRe=/\b(\d{2})\/(\d{2})\/(\d{4})\b/g;
 while((m=dateRe.exec(source)))dates.push(m[3]+'-'+m[2]+'-'+m[1]);
 return {amounts,mainAmountCents,dates,text:source};
}
function receiptNameScore(description,normalizedText){
 const tokens=receiptNameTokens(description);
 if(!tokens.length)return {score:0,matched:0};
 const padded=' '+normalizedText+' ';
 const matched=tokens.filter(token=>padded.includes(' '+token+' ')
  ||padded.includes(' '+token)).length;
 return {score:matched/tokens.length,matched};
}
/* candidates: [{id,description,valorCents,pago,mes}] */
function matchReceiptToEntries(parsed,candidates){
 const none={level:'none',entry:null,exactIds:[]};
 if(!parsed||parsed.mainAmountCents===null)return none;
 const exact=(candidates||[])
  .filter(item=>Math.abs(Number(item.valorCents)||0)===parsed.mainAmountCents)
  .map(item=>({...item,...receiptNameScore(item.description,
   normalizeReceiptText(parsed.text))}))
  .sort((a,b)=>(a.pago?1:0)-(b.pago?1:0)||b.score-a.score);
 if(!exact.length)return none;
 const exactIds=exact.map(item=>String(item.id));
 const pending=exact.filter(item=>!item.pago);
 const dateOk=!parsed.dates.length
  ||parsed.dates.some(date=>exact.some(item=>item.mes===date.slice(0,7)));
 if(pending.length===1&&pending[0].score>=0.5&&pending[0].matched>=1&&dateOk){
  return {level:'strong',entry:pending[0],exactIds};
 }
 const top=exact[0];
 const second=exact[1];
 if(exact.length===1||(top.score>=0.5&&(!second||top.score>second.score))){
  return {level:'suggest',entry:top,exactIds};
 }
 return {level:'none',entry:null,exactIds};
}
function pdfStringUnescape(raw){
 return String(raw||'').replace(/\\([0-7]{1,3}|.)/g,(whole,code)=>{
  if(/^[0-7]+$/.test(code))return String.fromCharCode(parseInt(code,8));
  return {n:'\n',r:'\r',t:'\t',b:'\b',f:'\f'}[code]||code;
 });
}
function pdfHexToText(hex){
 const clean=String(hex||'').replace(/\s+/g,'');
 const bytes=[];
 for(let i=0;i+1<clean.length;i+=2)bytes.push(parseInt(clean.slice(i,i+2),16));
 if(bytes[0]===0xfe&&bytes[1]===0xff){
  let out='';
  for(let i=2;i+1<bytes.length;i+=2)out+=String.fromCharCode(bytes[i]*256+bytes[i+1]);
  return out;
 }
 return bytes.map(byte=>String.fromCharCode(byte)).join('');
}
function pdfContentText(content){
 const parts=[];
 const tokenRe=/\((?:\\.|[^\\()])*\)\s*(?:Tj|'|")|\[(?:[^\]]|\](?!\s*TJ))*\]\s*TJ|<([0-9A-Fa-f\s]+)>\s*Tj/g;
 let m;
 while((m=tokenRe.exec(content))){
  const token=m[0];
  if(m[1]!==undefined){parts.push(pdfHexToText(m[1]));continue;}
  const strings=token.match(/\((?:\\.|[^\\()])*\)/g)||[];
  parts.push(strings.map(s=>pdfStringUnescape(s.slice(1,-1))).join(''));
 }
 return parts.join(' ');
}
async function inflatePdfStream(bytes){
 for(const format of ['deflate','deflate-raw']){
  try{
   const stream=new Blob([bytes]).stream()
    .pipeThrough(new DecompressionStream(format));
   return new Uint8Array(await new Response(stream).arrayBuffer());
  }catch(error){/* tenta o próximo formato */}
 }
 return null;
}
function bytesToLatin1(bytes){
 let out='';
 for(let i=0;i<bytes.length;i+=8192){
  out+=String.fromCharCode.apply(null,bytes.subarray(i,i+8192));
 }
 return out;
}
async function extractPdfText(bytes){
 const raw=bytesToLatin1(bytes);
 const texts=[pdfContentText(raw)];
 const streamRe=/stream\r?\n/g;
 let m;
 while((m=streamRe.exec(raw))){
  const start=m.index+m[0].length;
  const end=raw.indexOf('endstream',start);
  if(end<0)break;
  let chunk=bytes.subarray(start,end);
  while(chunk.length&&(chunk[chunk.length-1]===10||chunk[chunk.length-1]===13)){
   chunk=chunk.subarray(0,chunk.length-1);
  }
  const inflated=await inflatePdfStream(chunk);
  texts.push(pdfContentText(bytesToLatin1(inflated||chunk)));
  streamRe.lastIndex=end+9;
 }
 return texts.join('\n').replace(/[ \t]+/g,' ').trim();
}
function inboxGuessCandidates(){
 return inboxEntryCandidates().map(item=>({
  id:String(item.id),
  description:typeof decodeCategory==='function'
   ?decodeCategory(item.categoria).description:'',
  valorCents:Math.round(Math.abs(Number(item.valor)||0)*100),
  pago:!!item.pago,
  mes:item.mes,
  entry:item
 }));
}
async function guessInboxDoc(doc){
 const id=String(doc.id);
 if(inboxGuesses.has(id))return;
 if(doc.mimeType!=='application/pdf'){
  inboxGuesses.set(id,{state:'done',match:{level:'none',entry:null,exactIds:[]}});
  return;
 }
 inboxGuesses.set(id,{state:'loading',match:null});
 try{
  const result=await backendAction({action:'getInboxDocumentContent',documentId:id});
  if(!result.ok||!result.data?.base64)throw new Error('sem conteúdo');
  const binary=atob(result.data.base64);
  const bytes=new Uint8Array(binary.length);
  for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
  const parsed=parseReceiptText(await extractPdfText(bytes));
  const match=matchReceiptToEntries(parsed,inboxGuessCandidates());
  inboxGuesses.set(id,{state:'done',match,parsed});
  if(match.level==='strong'&&match.entry&&!inboxAutoTried.has(id)){
   inboxAutoTried.add(id);
   await linkInboxDoc(doc,match.entry.entry,null,{auto:true});
   return;
  }
 }catch(error){
  /* backend antigo ou PDF ilegível: fica manual, sem barulho */
  inboxGuesses.set(id,{state:'done',match:{level:'none',entry:null,exactIds:[]}});
 }
 if(!inboxSelected&&$('inboxPicker')&&!$('inboxPicker').hidden)renderInboxDocs();
}
function inboxEntryCandidates(){
 return (typeof entries!=='undefined'?entries:[])
  .filter(item=>item&&item.tipo!=='Entrada'&&!item._virtual&&item.mes===month)
  .sort((a,b)=>(a.pago?1:0)-(b.pago?1:0)
   ||Math.abs(Number(b.valor)||0)-Math.abs(Number(a.valor)||0));
}
function inboxLinkPayload(doc,item){
 const choice=attachmentFolderChoice();
 const description=typeof decodeCategory==='function'
  ?decodeCategory(item.categoria).description:'';
 return {
  action:'linkInboxDocument',
  documentId:String(doc.id),
  entryId:String(item.id),
  name:suggestedAttachmentName(description,doc.mimeType,doc.name),
  ...(choice.mode==='folder'
   ?{folderId:choice.folderId}
   :{folderMode:'month',folderMonth:item.mes})
 };
}
function closeInboxPicker(){
 const overlay=$('inboxPicker');
 if(!overlay)return;
 overlay.classList.remove('open');
 setTimeout(()=>{overlay.hidden=true;},180);
 inboxSelected=null;
}
function renderInboxDocs(){
 const list=$('inboxList');
 if(!list)return;
 $('inboxSub').textContent='Comprovantes enviados pelo Atalho do iPhone. Toque em um e escolha a conta.';
 $('inboxBack').hidden=true;
 list.replaceChildren();
 if(!inboxDocs.length){
  const empty=document.createElement('p');
  empty.className='attachment-empty';
  empty.textContent='Nenhum comprovante aguardando vínculo. Compartilhe o comprovante no banco para “Enviar pro Meu dinheiro”.';
  list.appendChild(empty);
  return;
 }
 inboxDocs.forEach(doc=>{
  const row=document.createElement('div');
  row.className='attachment-row';
  const main=document.createElement('div');main.className='set-main';
  const name=document.createElement('div');name.className='set-name attachment-name';
  name.textContent=doc.name||'Comprovante';
  const desc=document.createElement('div');desc.className='set-desc';
  desc.textContent=[attachmentSizeLabel(doc.size),doc.createdAt||''].filter(Boolean).join(' · ');
  main.append(name,desc);
  const guess=inboxGuesses.get(String(doc.id));
  if(guess?.state==='loading'){
   const reading=document.createElement('div');reading.className='set-desc inbox-guess';
   reading.textContent='Lendo o comprovante para supor a conta…';
   main.appendChild(reading);
  }else if(guess?.match?.level==='suggest'&&guess.match.entry){
   const suggestion=document.createElement('div');suggestion.className='set-desc inbox-guess';
   suggestion.textContent='Parece ser: '+guess.match.entry.description
    +(typeof money==='function'
     ?' · '+money(guess.match.entry.valorCents/100):'')
    +(guess.match.entry.pago?' · já paga':'');
   main.appendChild(suggestion);
   const confirm=document.createElement('button');
   confirm.type='button';confirm.className='btn btn-ghost attachment-action inbox-guess-btn';
   confirm.textContent='Vincular a esta';
   confirm.addEventListener('click',()=>void linkInboxDoc(doc,guess.match.entry.entry,confirm));
   row.appendChild(main);
   row.appendChild(confirm);
  }
  if(!row.contains(main))row.appendChild(main);
  if(doc.url){
   const view=document.createElement('a');
   view.className='btn btn-ghost attachment-action';view.textContent='Ver';
   view.href=doc.url;view.target='_blank';view.rel='noopener';
   row.appendChild(view);
  }
  const link=document.createElement('button');
  link.type='button';link.className='btn btn-ghost attachment-action';
  link.textContent='Vincular';
  link.addEventListener('click',()=>{inboxSelected=doc;renderInboxAccounts();});
  row.appendChild(link);
  const discard=document.createElement('button');
  discard.type='button';discard.className='btn btn-ghost attachment-action attachment-delete';
  discard.textContent='Descartar';
  discard.addEventListener('click',()=>void discardInboxDoc(doc));
  row.appendChild(discard);
  list.appendChild(row);
 });
}
function renderInboxAccounts(){
 const list=$('inboxList');
 if(!list||!inboxSelected)return;
 $('inboxSub').textContent='Vincular “'+(inboxSelected.name||'Comprovante')+'” a qual conta deste mês? Vai para '+attachmentFolderLabel(month)+', com o nome da conta.';
 $('inboxBack').hidden=false;
 list.replaceChildren();
 const guess=inboxGuesses.get(String(inboxSelected.id))?.match;
 const suggestedId=guess?.entry?String(guess.entry.id):'';
 const exactIds=new Set(guess?.exactIds||[]);
 const candidates=inboxEntryCandidates().slice().sort((a,b)=>{
  const rank=item=>String(item.id)===suggestedId?0:exactIds.has(String(item.id))?1:2;
  return rank(a)-rank(b);
 });
 if(!candidates.length){
  const empty=document.createElement('p');
  empty.className='attachment-empty';
  empty.textContent='Nenhuma conta neste mês. Crie a conta primeiro e volte aqui.';
  list.appendChild(empty);
  return;
 }
 candidates.forEach(item=>{
  const row=document.createElement('button');
  row.type='button';
  row.className='set-row folder-row'
   +(String(item.id)===suggestedId?' inbox-suggested':'');
  const main=document.createElement('span');main.className='set-main';
  const name=document.createElement('span');name.className='set-name';
  name.textContent=(typeof decodeCategory==='function'?decodeCategory(item.categoria).description:'')||'Conta';
  const desc=document.createElement('span');desc.className='set-desc';
  desc.textContent=[typeof money==='function'?money(Math.abs(Number(item.valor)||0)):'',
   item.pago?'paga':'pendente',
   String(item.id)===suggestedId?'parece ser esta'
    :exactIds.has(String(item.id))?'mesmo valor do comprovante':'']
   .filter(Boolean).join(' · ');
  main.append(name,desc);
  const chevron=document.createElement('span');chevron.textContent='›';chevron.className='folder-chevron';
  row.append(main,chevron);
  row.addEventListener('click',()=>void linkInboxDoc(inboxSelected,item,row));
  list.appendChild(row);
 });
}
async function refreshInboxHint(){
 const hint=$('inboxReceiptsHint');
 if(!hint||!api()||navigator.onLine===false)return;
 try{
  const result=await backendAction({action:'listInboxDocuments'});
  if(result.ok&&Array.isArray(result.data?.documents)){
   inboxDocs=result.data.documents;
   hint.textContent=inboxDocs.length
    ?inboxDocs.length+(inboxDocs.length===1?' comprovante esperando':' comprovantes esperando')
    :'Enviados pelo Atalho do iPhone';
  }
 }catch(error){/* backend antigo: sem caixa de entrada, sem barulho */}
}
async function openInboxPicker(){
 const overlay=$('inboxPicker');
 if(!overlay)return;
 if(!api()){toast('Configure a conexão com a planilha primeiro.',true);return;}
 overlay.hidden=false;
 requestAnimationFrame(()=>overlay.classList.add('open'));
 inboxSelected=null;
 const status=$('inboxStatus');
 status.textContent='Carregando comprovantes…';
 try{
  const result=await backendAction({action:'listInboxDocuments'});
  if(!result.ok||!Array.isArray(result.data?.documents)){
   throw new Error('A caixa de entrada ainda não está ativa no backend. Atualize o Apps Script e tente de novo.');
  }
  inboxDocs=result.data.documents;
  status.textContent='';
  renderInboxDocs();
  void refreshInboxHint();
  inboxDocs.forEach(doc=>void guessInboxDoc(doc));
 }catch(error){
  status.textContent=error.message;
  $('inboxList').replaceChildren();
 }
}
async function linkInboxDoc(doc,item,row,options){
 if(row)row.disabled=true;
 const status=$('inboxStatus');
 status.textContent='Vinculando…';
 try{
  const result=await backendAction(inboxLinkPayload(doc,item));
  if(!result.ok)throw new Error(result.error||'Não consegui vincular o comprovante.');
  inboxDocs=inboxDocs.filter(d=>String(d.id)!==String(doc.id));
  inboxGuesses.delete(String(doc.id));
  inboxSelected=null;
  status.textContent='';
  renderInboxDocs();
  void refreshInboxHint();
  toast((options?.auto?'Reconheci o comprovante e vinculei a “':'Comprovante vinculado a “')
   +(typeof decodeCategory==='function'?decodeCategory(item.categoria).description:'conta')+'”.');
 }catch(error){
  if(row)row.disabled=false;
  status.textContent=error.message;
 }
}
async function discardInboxDoc(doc){
 if(!await appConfirm('Descartar o comprovante "'+(doc.name||'Comprovante')+'" da caixa de entrada? Ele vai para a lixeira do Drive.'))return;
 try{
  const result=await backendAction({action:'deleteDocument',documentId:String(doc.id)});
  if(!result.ok)throw new Error(result.error||'Não consegui descartar o comprovante.');
  inboxDocs=inboxDocs.filter(d=>String(d.id)!==String(doc.id));
  renderInboxDocs();
  void refreshInboxHint();
  toast('Comprovante descartado.');
 }catch(error){toast(error.message,true);}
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
 const pasteBtn=$('attachmentPasteBtn');
 if(pasteBtn)pasteBtn.disabled=attachmentVirtual;
 hideAttachmentPasteZone();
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
 $('attachmentPasteBtn')?.addEventListener('click',()=>void pasteAttachmentFromClipboard());
 $('attachmentPasteZone')?.addEventListener('paste',event=>void handleAttachmentPasteEvent(event));
 document.addEventListener('paste',event=>{
  if($('overlay')?.hidden)return;
  if(event.target===$('attachmentPasteZone'))return;
  const files=[...(event.clipboardData?.files||[])];
  const items=[...(event.clipboardData?.items||[])];
  if(files.some(file=>attachmentMimeType(file))
   ||items.some(item=>item.kind==='file'&&attachmentMimeType({type:item.type,name:''})))
   void handleAttachmentPasteEvent(event);
 });
 $('pasteReceiptClose')?.addEventListener('click',closePasteReceiptPicker);
 $('pasteReceiptCancel')?.addEventListener('click',closePasteReceiptPicker);
 $('pasteReceiptPicker')?.addEventListener('click',event=>{
  if(event.target===$('pasteReceiptPicker'))closePasteReceiptPicker();
 });
 window.openPasteReceiptPicker=openPasteReceiptPicker;
 window.openInboxPicker=openInboxPicker;
 $('inboxClose')?.addEventListener('click',closeInboxPicker);
 $('inboxCancel')?.addEventListener('click',closeInboxPicker);
 $('inboxBack')?.addEventListener('click',()=>{inboxSelected=null;renderInboxDocs();});
 $('inboxPicker')?.addEventListener('click',event=>{
  if(event.target===$('inboxPicker'))closeInboxPicker();
 });
 void refreshInboxHint();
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
 module.exports={attachmentMonthFolderName,attachmentMimeType,attachmentSizeLabel,suggestedAttachmentName,normalizeAttachmentName,attachmentClipboardType,wrapReceiptText,inboxLinkPayload,parseReceiptText,matchReceiptToEntries,extractPdfText,ATTACHMENT_MAX_BYTES};
}
