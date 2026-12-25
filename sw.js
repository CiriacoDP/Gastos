'use strict';
const APP_VERSION='2.44.3';
const CACHE_PREFIX='gastos-app-shell-';
const CACHE_NAME=CACHE_PREFIX+APP_VERSION;
const CANDIDATE_NAME=CACHE_NAME+'-candidate';
let activeCacheName=null;
let activeCachePromise=null;
let updateFlight=null;
let updateGeneration=0;
let cancelledGeneration=0;
/* Ícones 512 ficam fora do shell: são só para instalação (o manifesto
   aponta para eles) e somam ~218 KB baixados a cada atualização. */
const APP_SHELL=[
'./','./index.html','./app.js','./core.js','./data-service.js','./schedules.js','./bridge.js','./manifest.webmanifest','./assets/app-icon.png','./assets/icon-192.png','./assets/favicon-32.png',
'./app/app.css','./app/report-pdf.js','./app/category-suggest.js','./app/global-tools.js','./app/preferences-sync.js','./app/ui.js','./app/attachments.js','./app/form.js','./app/scanner.js'
];
const keyFor=request=>{const u=new URL(request.url);u.search='';u.hash='';return new Request(u.href,{method:'GET'});};
const networkOnly=(request,url)=>request.method!=='GET'||url.origin!==self.location.origin||url.pathname.endsWith('/version.json')||url.pathname.endsWith('/sw.js')||url.searchParams.has('check')||url.searchParams.has('_update_install')||url.searchParams.has('_sw_bypass');
const shellRequest=path=>new Request(new URL(path,self.registration.scope).href,{cache:'reload'});
async function cacheIsComplete(name){
 if(!(await caches.has(name)))return false;
 const cache=await caches.open(name);
 for(const path of APP_SHELL){if(!(await cache.match(keyFor(shellRequest(path)))))return false;}
 return true;
}
async function resolveActiveCache(){
 if(activeCacheName)return activeCacheName;
 if(!activeCachePromise)activeCachePromise=(async()=>{
  if(await cacheIsComplete(CACHE_NAME))return activeCacheName=CACHE_NAME;
  const keys=await caches.keys();
  for(const key of keys){
   if(key.startsWith(CACHE_PREFIX)&&!key.endsWith('-candidate')&&await cacheIsComplete(key))return activeCacheName=key;
  }
  return activeCacheName=CACHE_NAME;
 })();
 return activeCachePromise;
}
function expectedTypes(path){
 if(path.endsWith('.js'))return ['javascript','ecmascript'];
 if(path.endsWith('.css'))return ['text/css'];
 if(path.endsWith('.png'))return ['image/png'];
 if(path.endsWith('.webmanifest')||path.endsWith('.json'))return ['json'];
 return ['text/html'];
}
async function validateShellResponse(path,response){
 if(!response||!response.ok||response.type==='opaque')throw new Error('Falha ao baixar '+path+' ('+(response?response.status:'sem resposta')+').');
 const type=(response.headers.get('content-type')||'').toLowerCase();
 const generic=!type||type.includes('application/octet-stream')||type.includes('binary/octet-stream')||type.includes('text/plain');
 if(!generic&&!expectedTypes(path).some(expected=>type.includes(expected)))throw new Error('Tipo inesperado em '+path+': '+type);
 const blob=await response.clone().blob();
 if(!blob.size)throw new Error('Arquivo vazio: '+path);
 if(!path.endsWith('.png')){
  const text=await blob.text();
  const start=text.trimStart().slice(0,64).toLowerCase();
  const isHtml=start.startsWith('<!doctype html')||start.startsWith('<html');
  const wantsHtml=expectedTypes(path).includes('text/html');
  if(isHtml&&!wantsHtml)throw new Error('HTML de erro disfarçado em '+path);
  if(path.endsWith('.webmanifest')||path.endsWith('.json'))JSON.parse(text);
 }
}
async function prepareCandidate(generation){
 const active=await resolveActiveCache();
 const keys=await caches.keys();
 // No máximo 2 caches de shell: o antigo válido e o candidato.
 await Promise.all(keys.filter(key=>key.startsWith(CACHE_PREFIX)&&key!==active).map(key=>caches.delete(key)));
 try{
  const cache=await caches.open(CANDIDATE_NAME);
  await Promise.all(APP_SHELL.map(async path=>{
   const request=shellRequest(path);
   const response=await fetch(request,{cache:'no-store'});
   await validateShellResponse(path,response);
   await cache.put(keyFor(request),response.clone());
   const stored=await cache.match(keyFor(request));
   if(!stored)throw new Error('Não foi possível reler '+path+' do cache candidato.');
   await validateShellResponse(path,stored);
  }));
  if(generation===cancelledGeneration)throw new Error('Atualização cancelada por tempo esgotado.');
 }catch(error){
  if(generation!==updateGeneration||generation===cancelledGeneration)await caches.delete(CANDIDATE_NAME).catch(()=>{});
  else await caches.delete(CANDIDATE_NAME).catch(()=>{});
  throw error;
 }
}
async function promoteCandidate(generation){
 if(generation===cancelledGeneration)throw new Error('Atualização cancelada por tempo esgotado.');
 const candidate=await caches.open(CANDIDATE_NAME);
 const promoted=await caches.open(CACHE_NAME);
 for(const path of APP_SHELL){
  const request=shellRequest(path);
  const stored=await candidate.match(keyFor(request));
  if(!stored)throw new Error('Candidato incompleto: '+path);
  await validateShellResponse(path,stored);
  await promoted.put(keyFor(request),stored.clone());
  const reread=await promoted.match(keyFor(request));
  if(!reread)throw new Error('Não foi possível reler '+path+' após promover.');
  await validateShellResponse(path,reread);
 }
 if(generation===cancelledGeneration)throw new Error('Atualização cancelada por tempo esgotado.');
 activeCacheName=CACHE_NAME;
 activeCachePromise=Promise.resolve(CACHE_NAME);
 await caches.delete(CANDIDATE_NAME);
 // O cache antigo só sai no CONFIRM_APP_UPDATE, depois que o app
 // confirmar que esta versão está ativa respondendo.
}
function refreshShell(){
 if(updateFlight)return updateFlight;
 const generation=++updateGeneration;
 updateFlight=(async()=>{
  await prepareCandidate(generation);
  await promoteCandidate(generation);
  return true;
 })();
 const flight=updateFlight;
 flight.catch(()=>{}).finally(()=>{if(updateFlight===flight)updateFlight=null;});
 return flight;
}
async function confirmUpdate(){
 activeCacheName=CACHE_NAME;
 activeCachePromise=Promise.resolve(CACHE_NAME);
 const keys=await caches.keys();
 await Promise.all(keys.filter(key=>key.startsWith(CACHE_PREFIX)&&key!==CACHE_NAME).map(key=>caches.delete(key)));
 return true;
}
async function fetchAndStore(request,cacheName){
 const response=await fetch(request,{cache:'no-store'});
 // Não mistura arquivo novo no cache antigo válido.
 if(cacheName===CACHE_NAME&&response.ok&&response.type!=='opaque'){const cache=await caches.open(cacheName);await cache.put(keyFor(request),response.clone());}
 return response;
}
self.addEventListener('install',event=>{
 self.skipWaiting();
 // Só prepara o candidato. Nunca promove sozinho: candidato
 // incompleto/abandonado é descartado e o antigo segue offline.
 const generation=++updateGeneration;
 event.waitUntil(prepareCandidate(generation).catch(()=>{}));
});
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 await resolveActiveCache();
 await self.clients.claim();
})()));
self.addEventListener('message',event=>{
 const message=event.data||{},port=event.ports?.[0];
 if(message==='GET_APP_VERSION'||message.type==='GET_APP_VERSION'){port?.postMessage({version:APP_VERSION});return;}
 if(message==='SKIP_WAITING'||message.type==='SKIP_WAITING'){self.skipWaiting();return;}
 if(message.type==='CANCEL_APP_UPDATE'){
  cancelledGeneration=updateGeneration;
  port?.postMessage({ok:true,version:APP_VERSION,cancelled:true});
  return;
 }
 if(message.type==='CONFIRM_APP_UPDATE'){
  if(message.version&&message.version!==APP_VERSION){port?.postMessage({ok:false,version:APP_VERSION,error:'Versão diferente da ativa.'});return;}
  event.waitUntil(confirmUpdate().then(()=>port?.postMessage({ok:true,version:APP_VERSION})).catch(error=>port?.postMessage({ok:false,version:APP_VERSION,error:String(error?.message||error)})));
  return;
 }
 if(message.type==='APPLY_APP_UPDATE'){
  if(message.version&&message.version!==APP_VERSION){port?.postMessage({ok:false,version:APP_VERSION,error:'Versão pedida não é a deste Service Worker.'});return;}
  event.waitUntil(refreshShell().then(()=>port?.postMessage({ok:true,version:APP_VERSION})).catch(error=>port?.postMessage({ok:false,version:APP_VERSION,error:String(error?.message||error)})));
 }
});
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(networkOnly(request,url))return;
 if(!['document','script','style','image','font','manifest',''].includes(request.destination))return;
 const networkFirst=url.searchParams.has('_app_update')||['document','script','style','manifest'].includes(request.destination);
 if(networkFirst){
  event.respondWith((async()=>{
   const cacheName=await resolveActiveCache();
   try{return await fetchAndStore(request,cacheName);}
   catch(error){
    const cache=await caches.open(cacheName),cached=await cache.match(keyFor(request));
    return cached||new Response('Conteúdo indisponível offline.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}});
   }
  })());
  return;
 }
 event.respondWith((async()=>{
  const cacheName=await resolveActiveCache();
  const cache=await caches.open(cacheName),cached=await cache.match(keyFor(request));
  if(cached){
   event.waitUntil(fetchAndStore(request,cacheName).catch(()=>null));
   return cached;
  }
  try{return await fetchAndStore(request,cacheName);}
  catch(error){return new Response('Conteúdo indisponível offline.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}});}
 })());
});
