function setStatus(t,ok){
 const syncing=/atualizando|sincronizando/i.test(t);
 $('statusText').textContent=ok?'Conectada':t;
 $('headerDateText').textContent=new Date().toLocaleDateString('pt-BR');
 $('status').className='status'+(ok?'':' off')+(syncing?' syncing':'');
 if(syncing)$('headerLastSyncText').textContent='Sincronizando...';
 if($('sidebarStatusText'))$('sidebarStatusText').textContent=t;
 if($('sidebarStatusDot'))$('sidebarStatusDot').className='sidebar-status-dot'+(ok?'':' off');
}

function setLastSyncLabel(text,headerText=text){
 if($('lastSyncText'))$('lastSyncText').textContent=text;
 if($('headerLastSyncText'))$('headerLastSyncText').textContent=headerText;
}

function message(id,t,err=false){
 if(!$(id))return;
 $(id).textContent=t;
 $(id).className='msg'+(err?' error':'');
}

let tt;
let summaryToastTimer;
function toast(t,err=false){
 const el=$('toast');
 el.replaceChildren();
 const icon=document.createElement('span');
 icon.className='toast-icon';
 icon.setAttribute('aria-hidden','true');
 const text=document.createElement('span');
 text.className='toast-message';
 text.textContent=t;
 el.append(icon,text);
 el.className='toast show'+(err?' err':'');
 clearTimeout(tt);
 tt=setTimeout(()=>{el.className='toast'},err?7000:3600);
}


let appDialogResolver=null;
function showAppDialog(message,confirmMode=false){
 const overlay=$('appDialogOverlay');
 const title=$('appDialogTitle');
 const content=$('appDialogMessage');
 const actions=$('appDialogActions');
 if(appDialogResolver)appDialogResolver(false);
 title.textContent=confirmMode?'Confirmação':'Aviso';
 content.textContent=String(message??'').replace(/\\n/g,'\n');
 actions.replaceChildren();
 return new Promise(resolve=>{
  appDialogResolver=resolve;
  const finish=value=>{
   if(!appDialogResolver)return;
   const done=appDialogResolver;
   appDialogResolver=null;
   overlay.classList.remove('open','pix-confirmation');
   setTimeout(()=>{overlay.hidden=true},180);
   done(value);
  };
  if(confirmMode){
   const cancel=document.createElement('button');
   cancel.type='button';cancel.className='app-dialog-cancel';cancel.textContent='Cancelar';
   cancel.addEventListener('click',()=>finish(false));
   actions.appendChild(cancel);
  }
  const accept=document.createElement('button');
  accept.type='button';accept.className='app-dialog-accept';
  accept.textContent=confirmMode?'OK':'Entendi';
  accept.addEventListener('click',()=>finish(true));
  actions.appendChild(accept);
  overlay.hidden=false;
  requestAnimationFrame(()=>overlay.classList.add('open'));
  accept.focus();
 });
}
function appAlert(message){return showAppDialog(message,false)}
function appConfirm(message){return showAppDialog(message,true)}
$('appDialogOverlay').addEventListener('click',event=>{
 if(event.target===$('appDialogOverlay')){
  const confirmMode=$('appDialogActions').children.length>1;
  if(appDialogResolver){const done=appDialogResolver;appDialogResolver=null;$('appDialogOverlay').classList.remove('open');setTimeout(()=>$('appDialogOverlay').hidden=true,180);done(!confirmMode);}
 }
});
document.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&!$('appDialogOverlay').hidden&&appDialogResolver){
  const confirmMode=$('appDialogActions').children.length>1;
  const done=appDialogResolver;appDialogResolver=null;$('appDialogOverlay').classList.remove('open');setTimeout(()=>$('appDialogOverlay').hidden=true,180);done(!confirmMode);
 }
});
