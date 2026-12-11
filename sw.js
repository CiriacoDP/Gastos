'use strict';
const APP_VERSION='2.26.10';
const CACHE_PREFIX='gastos-app-shell-';
const CACHE_NAME=CACHE_PREFIX+APP_VERSION;
let activeCacheName=CACHE_NAME;
const APP_SHELL=[
'./','./index.html','./app.js','./core.js','./data-service.js','./bridge.js','./manifest.webmanifest','./assets/app-icon.png',
'./app/app.css','./app/ui.js','./app/form.js','./app/scanner.js'
];
const keyFor=request=>{const u=new URL(request.url);u.search='';u.hash='';return new Request(u.href,{method:'GET'});};
const networkOnly=(request,url)=>request.method!=='GET'||url.origin!==self.location.origin||url.pathname.endsWith('/version.json')||url.pathname.endsWith('/sw.js')||url.searchParams.has('check')||url.searchParams.has('_update_install')||url.searchParams.has('_sw_bypass');
async function fetchAndStore(request,cacheName){
 const response=await fetch(request,{cache:'no-store'});
 if(response.ok&&response.type!=='opaque'){const cache=await caches.open(cacheName);await cache.put(keyFor(request),response.clone());}
 return response;
}
async function cacheShell(cacheName){
 const cache=await caches.open(cacheName);
 // Um arquivo falhar não pode impedir a nova versão de ativar.
 await Promise.allSettled(APP_SHELL.map(async path=>{
  const request=new Request(new URL(path,self.registration.scope).href,{cache:'reload'});
  const response=await fetch(request,{cache:'no-store'});
  if(!response.ok)throw new Error('Falha ao baixar '+path+' ('+response.status+').');
  await cache.put(keyFor(request),response);
 }));
}
async function refreshShell(){
 await cacheShell(CACHE_NAME);
 activeCacheName=CACHE_NAME;
 const keys=await caches.keys();
 await Promise.all(keys.filter(key=>key.startsWith(CACHE_PREFIX)&&key!==CACHE_NAME).map(key=>caches.delete(key)));
 return true;
}
self.addEventListener('install',event=>{
 // Ativa já, sem esperar o cache: era isso que travava a atualização.
 self.skipWaiting();
 event.waitUntil(cacheShell(CACHE_NAME).catch(()=>{}));
});
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 activeCacheName=CACHE_NAME;
 const keys=await caches.keys();
 await Promise.all(keys.filter(key=>key.startsWith(CACHE_PREFIX)&&key!==CACHE_NAME).map(key=>caches.delete(key)));
 await self.clients.claim();
})()));
self.addEventListener('message',event=>{
 const message=event.data||{},port=event.ports?.[0];
 if(message==='GET_APP_VERSION'||message.type==='GET_APP_VERSION'){port?.postMessage({version:APP_VERSION});return;}
 if(message==='SKIP_WAITING'||message.type==='SKIP_WAITING'){self.skipWaiting();return;}
 if(message.type==='APPLY_APP_UPDATE')event.waitUntil(refreshShell().then(()=>port?.postMessage({ok:true,version:APP_VERSION})).catch(()=>port?.postMessage({ok:true,version:APP_VERSION})));
});
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(networkOnly(request,url))return;
 if(!['document','script','style','image','font','manifest',''].includes(request.destination))return;
 const cacheName=activeCacheName;
 const networkFirst=url.searchParams.has('_app_update')||['document','script','style','manifest'].includes(request.destination);
 if(networkFirst){
  // Documento e código vêm da rede primeiro: após atualizar, nada de versão velha do cache.
  event.respondWith((async()=>{
   try{return await fetchAndStore(request,cacheName);}
   catch(error){
    const cache=await caches.open(cacheName),cached=await cache.match(keyFor(request));
    return cached||new Response('Conteúdo indisponível offline.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}});
   }
  })());
  return;
 }
 const refresh=fetchAndStore(request,cacheName).catch(()=>null);
 event.waitUntil(refresh);
 event.respondWith((async()=>{
  const cache=await caches.open(cacheName),cached=await cache.match(keyFor(request));
  if(cached)return cached;
  const response=await refresh;
  return response||new Response('Conteúdo indisponível offline.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}});
 })());
});
