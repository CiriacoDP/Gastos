async function showBackgroundUpdateNotification(release){
 if(APP_PROFILE!=='desktop'||!appSettings.updateNotifications||!document.hidden||!('Notification' in window)||Notification.permission!=='granted')return false;
 const storageKey='gastos_update_notification_'+release.key;
 try{if(localStorage.getItem(storageKey)===release.version)return false}catch(error){}
 try{
  const registration=appServiceWorkerRegistration||await initAppServiceWorker();
  if(!registration||typeof registration.showNotification!=='function')return false;
  await registration.showNotification('Meu Dinheiro foi atualizado',{
   body:(release.type==='profile'?'Nova versão da Visão geral '+(APP_PROFILE==='mobile'?'mobile':'desktop')+': ':'A versão ')+release.version+' está disponível. Toque para abrir o aplicativo.',
   tag:'meu-dinheiro-update-'+release.key,
   renotify:false,
   icon:'./assets/app-icon.png',
   badge:'./assets/app-icon.png',
   data:{url:new URL('./',document.baseURI).href}
  });
  try{localStorage.setItem(storageKey,release.version)}catch(error){}
  return true;
 }catch(error){return false}
}

function showDesktopUpdateNotice(){
 let notice=document.getElementById('desktopUpdateNotice');
 if(!notice){
  notice=document.createElement('aside');
  notice.id='desktopUpdateNotice';
  notice.className='desktop-update-notice';
  notice.setAttribute('role','status');
  notice.innerHTML='<div class="desktop-update-notice-copy"><strong>Atualização disponível</strong><span>Uma nova versão do Meu dinheiro está pronta.</span></div><button type="button" class="desktop-update-install">Instalar</button>';
  document.body.appendChild(notice);
  notice.querySelector('.desktop-update-install').addEventListener('click',()=>$('updateNowBtn').click());
 }
 notice.querySelector('.desktop-update-install').disabled=false;
 notice.hidden=false;
}


window.initDesktopAppUpdateBindings=function(){
 $('manualUpdateCheck')?.addEventListener('click',()=>{appUpdateDismissedVersion='';checkForAppUpdate(true);});
 setTimeout(()=>checkForAppUpdate(),1200);
 setInterval(()=>{if(!document.hidden)checkForAppUpdate();},APP_UPDATE_INTERVAL);
 document.addEventListener('visibilitychange',()=>{
  if(!document.hidden){appUpdateDismissedVersion='';checkForAppUpdate();}
 });
 window.addEventListener('focus',()=>{appUpdateDismissedVersion='';checkForAppUpdate();});
};
