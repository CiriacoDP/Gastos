const APP_VERSION=document.querySelector('meta[name="app-version"]')?.content||'0.0.0';
const APP_PROFILE=window.__overviewProfile==='mobile'?'mobile':'desktop';
const APP_PROFILE_VERSION=window.__overviewVersion||APP_VERSION;
const APP_UPDATE_INTERVAL=APP_PROFILE==='desktop'?5*60*1000:20000;
let appUpdateCheckRunning=false;
let appUpdateDismissedVersion='';
let appUpdatePending=null;

function compareAppVersions(a,b){
 const left=String(a||'').split('.').map(x=>Number.parseInt(x,10));
 const right=String(b||'').split('.').map(x=>Number.parseInt(x,10));
 if(left.length!==3||right.length!==3||[...left,...right].some(x=>!Number.isInteger(x)||x<0))return 0;
 for(let i=0;i<3;i++){
  if(left[i]>right[i])return 1;
  if(left[i]<right[i])return -1;
 }
 return 0;
}

function validAppVersion(value){
 const parts=String(value||'').split('.');
 return parts.length===3&&parts.every(part=>
  part.length>0&&[...part].every(character=>character>='0'&&character<='9')
 );
}

function showAppUpdate(release){
 if(!release||!$('overlay').hidden)return;
 if(APP_PROFILE==='mobile'&&!isMobileUpdatesViewActive())return;
 if(APP_PROFILE==='mobile'&&isMobileUpdatesViewActive()&&!mobileUpdatesManualFlow)return;
 if(appUpdatePending&&appUpdatePending.key===release.key)return;
 appUpdatePending=release;
 const updateCard=$('updateOverlay').querySelector('.update-card');
 updateCard?.classList.remove('is-updating');
 const updateFeedback=$('updateActionFeedback');
 if(updateFeedback)updateFeedback.hidden=true;
 $('updateCurrentVersion').textContent='v'+(release.type==='profile'?APP_PROFILE_VERSION:APP_VERSION);
 $('updateNewVersion').textContent='v'+release.version;
 const notes=$('updateReleaseNotes');
 notes.replaceChildren();
 const rawNotes=Array.isArray(release.notes)?release.notes:String(release.notes||'Melhorias e ajustes no aplicativo.');
 const noteItems=(Array.isArray(rawNotes)?rawNotes:rawNotes.split(/\\r?\\n|;/)).map(item=>String(item).trim()).filter(Boolean).slice(0,1);
 if(noteItems.length>1){
  const list=document.createElement('ul');
  list.className='update-release-list';
  noteItems.forEach(item=>{const li=document.createElement('li');li.textContent=item;list.appendChild(li)});
  notes.appendChild(list);
 }else{
  notes.textContent=noteItems[0]||'Melhorias e ajustes no aplicativo.';
 }
 if(APP_PROFILE==='mobile'){
  if(isMobileUpdatesViewActive())showMobileInlineUpdate(release);
  return;
 }
 showDesktopUpdateNotice();
}
function closeAppUpdate(){
 $('updateOverlay').hidden=true;
 $('updateOverlay').querySelector('.update-card')?.classList.remove('is-updating');
 const feedback=$('updateActionFeedback');
 if(feedback)feedback.hidden=true;
}


async function checkForAppUpdate(manual=false,fromUpdatesTab=false){
 if(manual&&APP_PROFILE==='mobile'&&isMobileUpdatesViewActive()&&!fromUpdatesTab)return checkMobileUpdatesTab();
 if(appUpdateCheckRunning||!$('overlay').hidden){
  if(manual)message('manualUpdateMessage','Já existe uma verificação em andamento.',true);
  return;
 }
 appUpdateCheckRunning=true;
 let alreadyLatest=false,updateAvailable=false;
 const manualStartedAt=manual&&APP_PROFILE==='mobile'?Date.now():0;
 const manualButton=manual?$('manualUpdateCheck'):null;
 if(manualButton){
  if(APP_PROFILE==='mobile'){
   setMobileUpdateFeedback(false);
   setMobileUpdateButtonState('loading');
  }else{
   manualButton.disabled=true;
   manualButton.innerHTML='<span class="update-check-spinner" aria-hidden="true"></span> Verificando…';
  }
  message('manualUpdateMessage','Consultando as versões mais recentes…');
 }
 try{
  const cacheKey=Date.now().toString();
  const versionResponse=await fetch('./version.json?check='+cacheKey,{cache:'no-store'});
  if(!versionResponse.ok){
   if(manual)message('manualUpdateMessage','Não consegui consultar a versão. Verifique sua conexão e tente novamente.',true);
   return;
  }
  const release=await versionResponse.json();
  const profileVersion=release?.[APP_PROFILE]||release?.version;
  if(!release||release.ready!==true||!validAppVersion(release.version)||!validAppVersion(profileVersion)){
   if(manual)message('manualUpdateMessage','O arquivo de versões ainda não está pronto. Tente novamente em instantes.',true);
   return;
  }

  const sharedOrder=compareAppVersions(release.version,APP_VERSION);
  const profileOrder=compareAppVersions(profileVersion,APP_PROFILE_VERSION);
  let update=null;
  if(sharedOrder>0){
   const htmlResponse=await fetch('./index.html?check='+cacheKey,{cache:'no-store'});
   if(!htmlResponse.ok){
    if(manual)message('manualUpdateMessage','A nova versão foi anunciada, mas a publicação ainda está terminando. Tente novamente em instantes.',true);
    return;
   }
   const publishedHtml=await htmlResponse.text();
   const versionMetaTag=publishedHtml.match(/<meta[^>]*name=["']app-version["'][^>]*>/i)?.[0]||'';
   const publishedMeta=versionMetaTag.match(/content=["']([^"']+)["']/i);
   if((publishedMeta?.[1]||'')!==release.version){
    if(manual)message('manualUpdateMessage','A atualização ainda está sendo publicada. Aguarde um pouco e verifique novamente.',true);
    return;
   }

   const workerResponse=await fetch('./sw.js?check='+cacheKey,{cache:'no-store'});
   if(!workerResponse.ok){
    if(manual)message('manualUpdateMessage','O arquivo de atualização ainda não está disponível. Tente novamente em instantes.',true);
    return;
   }
   const workerSource=await workerResponse.text();
   const workerVersionLine=workerSource.match(/const APP_VERSION[^;]*;/)?.[0]||'';
   const workerVersionMatch=workerVersionLine.match(/["']([^"']+)["']/);
   if(workerVersionMatch?.[1]!==release.version){
    if(manual)message('manualUpdateMessage','A instalação da nova versão ainda está sendo preparada. Tente novamente em instantes.',true);
    return;
   }
   update={type:'shared',version:release.version,notes:release.profileNotes?.shared||release.notes,key:'shared:'+release.version};
  }else if(profileOrder>0){
   const [htmlResponse,cssResponse]=await Promise.all([
    fetch('./overview-'+APP_PROFILE+'.html?check='+cacheKey,{cache:'no-store'}),
    fetch('./overview-'+APP_PROFILE+'.css?check='+cacheKey,{cache:'no-store'})
   ]);
   if(!htmlResponse.ok||!cssResponse.ok){
    if(manual)message('manualUpdateMessage','A atualização do perfil ainda está sendo publicada. Tente novamente em instantes.',true);
    return;
   }
   const [htmlText,cssText]=await Promise.all([htmlResponse.text(),cssResponse.text()]);
   const htmlVersion=htmlText.match(/<!--\s*overview-version:\s*([0-9.]+)\s*-->/i)?.[1]||'';
   const cssVersion=cssText.match(/\/\*\s*overview-version:\s*([0-9.]+)\s*\*\//i)?.[1]||'';
   if(htmlVersion!==profileVersion||cssVersion!==profileVersion){
    if(manual)message('manualUpdateMessage','Os arquivos do perfil ainda estão sendo publicados. Tente novamente em instantes.',true);
    return;
   }
   update={type:'profile',version:profileVersion,notes:release.profileNotes?.[APP_PROFILE]||[],key:APP_PROFILE+':'+profileVersion};
  }

  if(!update){
   if(manual){
    if(sharedOrder<0||profileOrder<0)message('manualUpdateMessage','A publicação das versões ainda está sendo sincronizada. Tente novamente em instantes.',true);
    else alreadyLatest=true;
   }
   return;
  }
  if(appUpdateDismissedVersion===update.key&&!manual)return;

  if(!$('overlay').hidden||!$('updateOverlay').hidden)return;
  appUpdateDismissedVersion='';
  if(document.hidden){
   await showBackgroundUpdateNotification(update);
   return;
  }
  showAppUpdate(update);
  if(manual&&APP_PROFILE==='mobile')updateAvailable=true;
  if(manual)message('manualUpdateMessage','Nova versão v'+update.version+' pronta para instalar.');
 }catch(error){
  if(manual)message('manualUpdateMessage','Não foi possível verificar agora. Confira a conexão e tente novamente.',true);
 }finally{
  if(manualButton&&APP_PROFILE==='mobile'){
   if(fromUpdatesTab){
    if(!updateAvailable)setMobileUpdateButtonState('idle');
   }else{
    // Mantém o estado de carregamento por pelo menos 6 segundos.
    const loadingRemaining=Math.max(0,6000-(Date.now()-manualStartedAt));
    if(loadingRemaining)await new Promise(resolve=>setTimeout(resolve,loadingRemaining));
    if(alreadyLatest){
     setMobileUpdateButtonState('done');
     await new Promise(resolve=>setTimeout(resolve,2400));
     setMobileUpdateButtonState('idle');
    }else if(updateAvailable){
     setMobileUpdateButtonState('outdated');
    }else{
     setMobileUpdateButtonState('idle');
    }
    setMobileUpdateFeedback(false);
    // Pequena pausa após a transição de retorno antes de aceitar outro toque.
    await new Promise(resolve=>setTimeout(resolve,450));
   }
  }else if(manualButton){
   manualButton.disabled=false;
   manualButton.innerHTML='<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.6 9a7 7 0 0 1 11.7-2L20 12M4 12l2.7 5a7 7 0 0 0 11.7-2"/></svg> Verificar atualizações';
  }
  appUpdateCheckRunning=false;
 }
}