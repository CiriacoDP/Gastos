let mobileUpdateSpinAnimation=null;
let mobileUpdateFlowTestRunning=false;
function startMobileUpdateSpin(){
 if(APP_PROFILE!=='mobile')return;
 const icon=document.getElementById('manualUpdateSyncIcon');
 const button=document.getElementById('manualUpdateCheck');
 if(!icon||!button||typeof icon.animate!=='function')return;
 if(mobileUpdateSpinAnimation)mobileUpdateSpinAnimation.cancel();
 mobileUpdateSpinAnimation=icon.animate(
  [{transform:'rotate(0deg)'},{transform:'rotate(360deg)'}],
  {duration:1100,easing:'cubic-bezier(0.45,0,0.55,1)'}
 );
 mobileUpdateSpinAnimation.onfinish=()=>{
  if(!button.classList.contains('is-loading'))return;
  mobileUpdateSpinAnimation=icon.animate(
   [{transform:'rotate(0deg)'},{transform:'rotate(360deg)'}],
   {duration:850,iterations:Infinity,easing:'linear'}
  );
 };
}
function stopMobileUpdateSpin(){
 if(!mobileUpdateSpinAnimation)return;
 const icon=document.getElementById('manualUpdateSyncIcon');
 if(!icon)return;
 const computed=getComputedStyle(icon).transform;
 mobileUpdateSpinAnimation.cancel();
 mobileUpdateSpinAnimation=icon.animate(
  [{transform:computed==='none'?'rotate(0deg)':computed},{transform:'rotate(360deg)'}],
  {duration:650,easing:'cubic-bezier(0.22,1,0.36,1)'}
 );
 mobileUpdateSpinAnimation.onfinish=()=>{icon.style.transform='';};
 mobileUpdateSpinAnimation=null;
}
function setMobileUpdateButtonState(state){
 if(APP_PROFILE!=='mobile')return;
 const button=document.getElementById('manualUpdateCheck');
 if(!button)return;
 const labelStack=button.querySelector('.mobile-update-label-stack');
 const currentWidth=labelStack?labelStack.getBoundingClientRect().width:0;
 if(labelStack&&currentWidth)labelStack.style.width=currentWidth+'px';
 const phases=['found','downloading','ready','installing'];
 button.classList.toggle('is-loading',state==='loading');
 button.classList.toggle('is-done',state==='done');
 button.classList.toggle('is-outdated',state==='outdated');
 button.classList.toggle('is-update-phase',phases.includes(state));
 button.classList.toggle('is-update-found',state==='found');
 button.classList.toggle('is-update-downloading',state==='downloading');
 button.classList.toggle('is-update-ready',state==='ready');
 button.classList.toggle('is-update-installing',state==='installing');
 button.disabled=state==='loading'||state==='downloading'||state==='installing';
 const labels={loading:'Verificando atualizações',done:'Atualizado',outdated:'Não atualizado',found:'Validar arquivos',downloading:'Validando arquivos',ready:'Recarregar para aplicar',installing:'Recarregando…',idle:'Verificar atualizações'};
 button.setAttribute('aria-label',labels[state]||labels.idle);
 if(labelStack){
  const ids={loading:'Loading',done:'Done',outdated:'Outdated',found:'Found',downloading:'Downloading',ready:'Ready',installing:'Installing',idle:'Idle'};
  const activeLabel=document.getElementById('manualUpdateLabel'+(ids[state]||'Idle'));
  if(activeLabel)labelStack.style.width=activeLabel.getBoundingClientRect().width+'px';
 }
 if(state==='loading')startMobileUpdateSpin();
 if(state!=='loading')stopMobileUpdateSpin();
}
function setMobileUpdateFeedback(visible){
 if(APP_PROFILE!=='mobile')return;
 const feedback=document.getElementById('manualUpdateMessage');
 if(feedback)feedback.classList.toggle('mobile-update-message-visible',!!visible);
}

function isMobileUpdatesViewActive(){
 return APP_PROFILE==='mobile'&&document.querySelector('.view.active')?.id==='settingsUpdates';
}
const MOBILE_UPDATE_SHARED_FILES=[
 'index.html','app.js','core.js','sw.js','updates-core.js','updates-mobile.js','updates-desktop.js','version.json','manifest.webmanifest',
 'appearance.css','appearance-mobile.css','desktop/manual-light-theme.css','mobile/manual-light-theme.css','navigation.css','mobile-navigation.css',
 'mobile-navigation.js','navigation.js','overview-mobile.html','overview-mobile.css',
 'desktop/desktop-ui.js','mobile/mobile-ui.js','mobile/payment-scanner.js',
 'mobile/screens/overview/index.html','mobile/screens/income/index.html','mobile/screens/expenses/index.html',
 'mobile/screens/settings/index.html','mobile/screens/settings/personalization/index.html','mobile/screens/settings/personalization/styles.css',
 'mobile/screens/settings/weekly-report/index.html','mobile/screens/settings/weekly-report/styles.css',
 'mobile/screens/updates/index.html','mobile/screens/updates/styles.css','mobile/screens/updates/screen.js',
 'mobile/screens/test/index.html','mobile/screens/test/styles.css','mobile/screens/test/screen.js',
 'overview-desktop.html','overview-desktop.css','assets/app-icon.png'
];
let mobileInlineProgressTimer=null;
let mobileUpdatesManualFlow=false;
let mobileUpdateStageReady=false;
let mobileUpdateValidatedKey='';
function formatMobileUpdateBytes(bytes){
 if(bytes<1024)return Math.round(bytes)+' B';
 if(bytes<1048576)return (bytes/1024).toLocaleString('pt-BR',{maximumFractionDigits:1})+' KB';
 return (bytes/1048576).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})+' MB';
}
function paintMobileUpdateProgress(percent,downloaded,total){
 const pct=Math.max(0,Math.min(100,Math.round(percent)));
 $('mobileUpdateInlineFill').style.width=pct+'%';
 $('mobileUpdateInlinePercent').textContent=pct+'%';
 const track=document.querySelector('#mobileUpdateInlineProgress .mobile-update-inline-track');
 if(track)track.setAttribute('aria-valuenow',String(pct));
 $('mobileUpdateInlineDownloaded').textContent=total>0
  ?formatMobileUpdateBytes(downloaded)+' / '+formatMobileUpdateBytes(total)
  :formatMobileUpdateBytes(downloaded)+' recebidos · total sendo calculado';
}
function validateMobileUpdateFiles(release,texts){
 if(release.type==='profile'){
  const html=texts.get('overview-'+APP_PROFILE+'.html')||'';
  const css=texts.get('overview-'+APP_PROFILE+'.css')||'';
  const htmlVersion=html.match(/<!--\s*overview-version:\s*([0-9.]+)\s*-->/i)?.[1]||'';
  const cssVersion=css.match(/\/\*\s*overview-version:\s*([0-9.]+)\s*\*\//i)?.[1]||'';
  if(htmlVersion!==release.version||cssVersion!==release.version)throw new Error('Os arquivos do perfil não correspondem à versão anunciada.');
  return;
 }
 const indexHtml=texts.get('index.html')||'';
 const worker=texts.get('sw.js')||'';
 const versionText=texts.get('version.json')||'';
 const indexVersion=indexHtml.match(/<meta[^>]*name=["']app-version["'][^>]*>/i)?.[0]?.match(/content=["']([^"']+)["']/i)?.[1]||'';
 const workerVersion=worker.match(/const APP_VERSION\s*=\s*["']([^"']+)["']/)?.[1]||'';
 const releaseData=JSON.parse(versionText);
 if(indexVersion!==release.version||workerVersion!==release.version||releaseData.version!==release.version||releaseData.ready!==true)throw new Error('Os arquivos compartilhados não correspondem à versão anunciada.');
 for(const profile of ['mobile','desktop']){
  const html=texts.get('overview-'+profile+'.html')||'';
  const css=texts.get('overview-'+profile+'.css')||'';
  const htmlVersion=html.match(/<!--\s*overview-version:\s*([0-9.]+)\s*-->/i)?.[1]||'';
  const cssVersion=css.match(/\/\*\s*overview-version:\s*([0-9.]+)\s*\*\//i)?.[1]||'';
  if(releaseData[profile]&&(htmlVersion!==releaseData[profile]||cssVersion!==releaseData[profile]))throw new Error('Os arquivos do perfil '+profile+' não correspondem à versão anunciada.');
 }
}
async function downloadMobileUpdate(){
 if(APP_PROFILE!=='mobile'||!appUpdatePending||!isMobileUpdatesViewActive())return;
 const release=appUpdatePending;
 const progress=$('mobileUpdateInlineProgress');
 progress.hidden=false;
 $('mobileUpdateInlineActions').hidden=true;
 const progressTitle=document.querySelector('#mobileUpdateInlineProgress .mobile-update-inline-progress-title');
 if(progressTitle)progressTitle.textContent='Verificando arquivos publicados';
 $('mobileUpdateInlineStatus').textContent='Validando atualização · v'+release.version;
 $('mobileUpdateInlineDescription').textContent='Conferindo os arquivos publicados no servidor. O aplicativo é atualizado online; nenhum pacote é instalado neste aparelho.';
 $('mobileUpdateInlineDownloaded').textContent='Aguardando validação';
 paintMobileUpdateProgress(0,0,0);
 setMobileUpdateButtonState('downloading');
 mobileUpdateStageReady=false;
 mobileUpdateValidatedKey='';
 try{
  await installMobileUpdateNow(release);
  if(!appUpdatePending||appUpdatePending.key!==release.key)return;
  mobileUpdateValidatedKey=release.key;
  mobileUpdateStageReady=true;
  paintMobileUpdateProgress(100,0,0);
  $('mobileUpdateInlineDownloaded').textContent='Arquivos publicados confirmados';
  $('mobileUpdateInlineStatus').textContent='Atualização validada · v'+release.version;
  $('mobileUpdateInlineDescription').textContent='Os arquivos correspondem à versão anunciada. Toque em Recarregar para aplicar a atualização online.';
  setMobileUpdateButtonState('ready');
 }catch(error){
  mobileUpdateStageReady=false;
  $('mobileUpdateInlineStatus').textContent='Não foi possível validar a atualização';
  $('mobileUpdateInlineDescription').textContent=String(error?.message||error||'Falha ao consultar os arquivos.').slice(0,220);
  $('mobileUpdateInlineDownloaded').textContent='Validação não concluída';
  setMobileUpdateButtonState('found');
 }
}


async function installMobileUpdateNow(release){
 const files=release.type==='profile'
  ? (APP_PROFILE==='mobile'
    ? ['overview-mobile.html','overview-mobile.css','mobile/mobile-ui.js','mobile/payment-scanner.js',...MOBILE_UPDATE_SHARED_FILES.filter(path=>path.startsWith('mobile/screens/'))]
    : ['overview-desktop.html','overview-desktop.css','desktop/desktop-ui.js'])
  : MOBILE_UPDATE_SHARED_FILES.slice();
 const base=new URL('./',document.baseURI),texts=new Map();
 let completed=0;
 for(let index=0;index<files.length;index+=4){
  const batch=files.slice(index,index+4);
  await Promise.all(batch.map(async path=>{
   const url=new URL(path,base);url.searchParams.set('_update_install',release.version);
   const response=await fetch(url.href,{cache:'no-store'});
   if(!response.ok)throw new Error('Não foi possível consultar '+path+' no servidor.');
   if(/\.(html|css|js|json|webmanifest)$/i.test(path))texts.set(path,await response.text());
   completed++;
  }));
  if(typeof paintMobileUpdateProgress==='function'&&document.getElementById('mobileUpdateInlineProgress')){
   paintMobileUpdateProgress(completed/files.length*100,0,0);
   const label=document.getElementById('mobileUpdateInlineDownloaded');
   if(label)label.textContent=completed+' de '+files.length+' arquivos verificados';
  }
 }
 validateMobileUpdateFiles(release,texts);
}

function showMobileInlineUpdate(release){
 const panel=$('mobileUpdateInline');
 if(!panel)return;
 appUpdatePending=release;
 mobileUpdateStageReady=false;
 mobileUpdateValidatedKey='';
 $('updateCurrentVersion').textContent='v'+(release.type==='profile'?APP_PROFILE_VERSION:APP_VERSION);
 $('updateNewVersion').textContent='v'+release.version;
 const rawNotes=Array.isArray(release.notes)?release.notes:String(release.notes||'Melhorias e ajustes no aplicativo.');
 const notes=(Array.isArray(rawNotes)?rawNotes:rawNotes.split(/\r?\n|;/)).map(item=>String(item).trim()).filter(Boolean).slice(0,1);
 const description=notes.length?notes.join(' · '):'Uma nova versão está disponível.';
 $('mobileUpdateInlineDescription').textContent=description+' O download só começa após tocar em Iniciar download; a instalação depende de uma confirmação em Instalar agora.';
 $('mobileUpdateInlineStatus').textContent=(release.type==='shared'?'Núcleo compartilhado':'Perfil mobile')+' · atualização encontrada · v'+release.version;
 $('mobileUpdateInlineProgress').hidden=true;
 $('mobileUpdateInlineActions').hidden=true;
 $('mobileUpdateInlineFill').style.width='0%';
 $('mobileUpdateInlinePercent').textContent='0%';
 $('mobileUpdateInlineDownloaded').textContent='Aguardando início do download';
 panel.hidden=false;
 setMobileUpdateButtonState('found');
}

function waitMobileUpdateTest(ms){return new Promise(resolve=>setTimeout(resolve,ms));}
async function runMobileUpdateFlowTest(){
 if(APP_PROFILE!=='mobile'||!isMobileUpdatesViewActive()||mobileUpdateFlowTestRunning)return;
 const button=$('manualUpdateCheck'),panel=$('mobileUpdateInline'),progress=$('mobileUpdateInlineProgress');
 let overlay=document.getElementById('mobileUpdateInstallOverlay');
 if(!overlay){
  overlay=document.createElement('div');
  overlay.id='mobileUpdateInstallOverlay';
  overlay.className='mobile-update-install-overlay';
  overlay.hidden=true;
  overlay.setAttribute('aria-hidden','true');
  document.body.appendChild(overlay);
 }
 let track=overlay.querySelector('.mobile-update-install-track');
 if(!track){track=document.createElement('div');track.className='mobile-update-install-track';overlay.appendChild(track);}
 let fill=track.querySelector('span');
 if(!fill){fill=document.createElement('span');track.appendChild(fill);}
 if(!button||!panel||!progress){toast('Não foi possível iniciar o teste: elementos do card não encontrados.',true);return;}
 mobileUpdateFlowTestRunning=true;
 const originalPending=appUpdatePending,originalStage=mobileUpdateStageReady;
 const originalPanelHidden=panel.hidden,originalPanelHtml=panel.innerHTML;
 const originalButtonClass=button.className,originalButtonDisabled=button.disabled,originalButtonLabel=button.getAttribute('aria-label');
 const originalOverlayHidden=overlay.hidden,originalOverlayVisible=overlay.classList.contains('is-visible');
 const originalFillWidth=fill.style.width,originalTrackHidden=track.hidden,originalTrackComplete=track.classList.contains('is-complete');
 const progressTitle=progress.querySelector('.mobile-update-inline-progress-title');
 const originalProgressTitle=progressTitle?.textContent||'';
 const checks=[];let completed=false;
 const mark=(name,ok)=>checks.push((ok?'✓ ':'✕ ')+name);
 const showStep=async(name,description,delay=1100)=>{
  $('mobileUpdateInlineStatus').textContent=name;
  $('mobileUpdateInlineDescription').textContent=description;
  await waitMobileUpdateTest(delay);
  mark(name,!!panel&&!panel.hidden);
 };
 try{
  panel.hidden=false;
  $('mobileUpdateInlineActions').hidden=true;
  progress.hidden=true;
  setMobileUpdateButtonState('loading');
  await showStep('Verificando atualizações','Simulação de consulta. Nenhuma versão foi consultada ou instalada.');
  $('mobileUpdateInlineStatus').textContent='Atualização encontrada · TESTE';
  $('mobileUpdateInlineDescription').textContent='Etapa simulada: atualização fictícia detectada.';
  setMobileUpdateButtonState('found');
  await waitMobileUpdateTest(1100);mark('Atualização encontrada',button.classList.contains('is-update-found'));
  progress.hidden=false;
  $('mobileUpdateInlineProgress').querySelector('.mobile-update-inline-progress-title').textContent='Baixando atualização · TESTE';
  setMobileUpdateButtonState('downloading');
  for(let step=1;step<=6;step++){
   paintMobileUpdateProgress(step/6*100,0,0);
   $('mobileUpdateInlineDownloaded').textContent='Simulação de download · etapa '+step+' de 6';
   await waitMobileUpdateTest(450);
  }
  mark('Baixando atualização',button.classList.contains('is-update-downloading'));
  setMobileUpdateButtonState('ready');
  $('mobileUpdateInlineStatus').textContent='Pronto para instalar · TESTE';
  $('mobileUpdateInlineDescription').textContent='A etapa Instalar agora foi exibida, mas não será acionada.';
  $('mobileUpdateInlineDownloaded').textContent='Download fictício concluído';
  await waitMobileUpdateTest(1300);mark('Instalar agora',button.classList.contains('is-update-ready'));
  setMobileUpdateButtonState('installing');
  $('mobileUpdateInlineStatus').textContent='Instalando… · TESTE';
  $('mobileUpdateInlineDescription').textContent='Tela de instalação em demonstração. Nenhum arquivo será baixado ou alterado.';
  overlay.hidden=false;track.hidden=false;track.classList.remove('is-complete');fill.style.width='0%';
  requestAnimationFrame(()=>overlay.classList.add('is-visible'));
  await waitMobileUpdateTest(150);
  fill.style.width='100%';
  await waitMobileUpdateTest(2400);
  mark('Tela de instalação',!overlay.hidden&&overlay.classList.contains('is-visible'));
  overlay.classList.remove('is-visible');overlay.hidden=true;
  setMobileUpdateButtonState('done');
  $('mobileUpdateInlineStatus').textContent='Teste concluído · '+(checks.filter(x=>x.startsWith('✓')).length+1)+'/'+(checks.length+1)+' etapas aprovadas';
  $('mobileUpdateInlineDescription').textContent=checks.join('  ·  ')+'  ·  ✓ Instalação real não executada.';
  $('mobileUpdateInlineDownloaded').textContent='Teste visual concluído';
  progress.hidden=true;
  mark('Conclusão do teste',true);
  completed=true;
 }catch(error){
  console.error('[App Update] Falha no teste visual:',error);
  toast('Falha no teste visual: '+String(error?.message||error),true);
 }finally{
  overlay.classList.remove('is-visible');overlay.hidden=originalOverlayHidden;
  if(originalOverlayVisible)overlay.classList.add('is-visible');
  track.hidden=originalTrackHidden;track.classList.toggle('is-complete',originalTrackComplete);fill.style.width=originalFillWidth;
  if(progressTitle)progressTitle.textContent=originalProgressTitle;
  if(!completed){panel.innerHTML=originalPanelHtml;panel.hidden=originalPanelHidden;button.className=originalButtonClass;button.disabled=originalButtonDisabled;if(originalButtonLabel===null)button.removeAttribute('aria-label');else button.setAttribute('aria-label',originalButtonLabel);}
  appUpdatePending=originalPending;mobileUpdateStageReady=originalStage;
  mobileUpdateFlowTestRunning=false;
 }
}

function clearMobileInlineUpdate(){
 if(mobileInlineProgressTimer){clearInterval(mobileInlineProgressTimer);mobileInlineProgressTimer=null;}
 $('mobileUpdateInline').hidden=true;
 appUpdatePending=null;
 mobileUpdateStageReady=false;
 $('mobileUpdateInlineProgress').hidden=true;
 $('mobileUpdateInlineActions').hidden=true;
 setMobileUpdateButtonState('idle');
}
async function checkMobileUpdatesTab(){
 if(appUpdateCheckRunning||!$('overlay').hidden)return;
 mobileUpdatesManualFlow=true;
 setMobileUpdateFeedback(false);
 setMobileUpdateButtonState('loading');
 const started=Date.now(),deadline=started+6000;
 let found=false;
 while(Date.now()<deadline){
  try{
   const response=await fetch('./version.json?check='+Date.now(),{cache:'no-store'});
   if(response.ok){
    const release=await response.json(),profileVersion=release?.[APP_PROFILE]||release?.version;
    if(release?.ready===true&&validAppVersion(release.version)&&validAppVersion(profileVersion)){
     const sharedOrder=compareAppVersions(release.version,APP_VERSION),profileOrder=compareAppVersions(profileVersion,APP_PROFILE_VERSION);
     if(sharedOrder>0||profileOrder>0){found=true;break;}
    }
   }
  }catch(error){}
  const remaining=deadline-Date.now();
  if(remaining>0)await new Promise(resolve=>setTimeout(resolve,Math.min(450,remaining)));
 }
 if(found){
  while(Date.now()<deadline){
   setMobileUpdateButtonState('loading');
   await checkForAppUpdate(true,true);
   if(!$('mobileUpdateInline').hidden){mobileUpdatesManualFlow=false;return;}
   const remaining=deadline-Date.now();
   if(remaining>0)await new Promise(resolve=>setTimeout(resolve,Math.min(350,remaining)));
  }
 }
 const remaining=Math.max(0,6000-(Date.now()-started));
 if(remaining)await new Promise(resolve=>setTimeout(resolve,remaining));
 mobileUpdatesManualFlow=false;
 setMobileUpdateButtonState('done');
 await new Promise(resolve=>setTimeout(resolve,2400));
 setMobileUpdateButtonState('idle');
 setMobileUpdateFeedback(false);
 await new Promise(resolve=>setTimeout(resolve,450));
}


window.initMobileAppUpdateBindings=function(){
 $('manualUpdateCheck')?.addEventListener('click',()=>{
  appUpdateDismissedVersion='';
  if(isMobileUpdatesViewActive()){
   const button=$('manualUpdateCheck');
   if(button?.classList.contains('is-update-ready')){$('updateNowBtn')?.click();return;}
   if(button?.classList.contains('is-update-found')&&typeof downloadMobileUpdate==='function'){downloadMobileUpdate();return;}
   if(button?.classList.contains('is-update-downloading')||button?.classList.contains('is-loading'))return;
   if(typeof clearMobileInlineUpdate==='function')clearMobileInlineUpdate();
  }
  checkForAppUpdate(true);
 });
 const flowTestButton=document.getElementById('mobileUpdateFlowTest');
 if(flowTestButton&&typeof runMobileUpdateFlowTest==='function')flowTestButton.addEventListener('click',runMobileUpdateFlowTest);
 $('mobileUpdateInlineLater')?.addEventListener('click',()=>{
  if(appUpdatePending)appUpdateDismissedVersion=appUpdatePending.key;
  if(typeof clearMobileInlineUpdate==='function')clearMobileInlineUpdate();
 });
 const updateUrl=new URL(window.location.href);
 const updateHandoff=updateUrl.searchParams.has('_app_update');
 const finishMobileUpdateOverlay=()=>{
  const overlay=document.getElementById('mobileUpdateInstallOverlay');
  if(overlay){
   overlay.classList.remove('is-visible');
   setTimeout(()=>{
    overlay.hidden=true;
    overlay.querySelector('.mobile-update-install-track')?.classList.remove('is-complete');
   },1250);
  }
  delete document.documentElement.dataset.appUpdateHandoff;
 };
 window.addEventListener('app-update-installed',finishMobileUpdateOverlay);
 if(updateHandoff){
  Promise.resolve(window.__appInitialLoadReady).then(()=>{
   window.dispatchEvent(new Event('app-update-installed'));
   clearAppUpdateHandoff();
   toast('Atualização instalada e pronta.');
  }).catch(()=>{
   finishMobileUpdateOverlay();
   clearAppUpdateHandoff();
   toast('A versão abriu, mas não foi possível concluir o carregamento online.',true);
  });
 }else clearAppUpdateHandoff();
};
window.prepareMobileAppUpdateInstall=async function(pending,nowBtn,laterBtn){
 setMobileUpdateButtonState('installing');
 const overlay=document.getElementById('mobileUpdateInstallOverlay');
 const track=overlay?.querySelector('.mobile-update-install-track');
 const fill=track?.querySelector('span');
 try{
  if(!overlay||!track||!fill)throw new Error('Tela de instalação indisponível.');
  if(overlay.parentElement!==document.body)document.body.appendChild(overlay);
  track.hidden=false;track.classList.remove('is-complete');fill.style.width='0%';overlay.hidden=false;
  requestAnimationFrame(()=>overlay.classList.add('is-visible'));
  await new Promise(resolve=>requestAnimationFrame(resolve));
  fill.style.width='40%';
  if(mobileUpdateValidatedKey!==pending.key)await installMobileUpdateNow(pending);
  fill.style.width='100%';track.classList.add('is-complete');track.hidden=true;
  return true;
 }catch(error){
  if(overlay){overlay.classList.remove('is-visible');overlay.hidden=true;}
  if(track)track.hidden=false;
  if(nowBtn){nowBtn.disabled=false;nowBtn.textContent='Atualizar agora';}
  if(laterBtn)laterBtn.disabled=false;
  setMobileUpdateButtonState('ready');
  console.error('[App Update] Falha ao preparar instalação:',error);
  toast('Falha na instalação: '+String(error?.message||error||'Erro desconhecido').slice(0,220),true);
  return false;
 }
};
