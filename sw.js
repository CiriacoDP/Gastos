'use strict';
const APP_VERSION='2.26.8';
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
async function refreshShell(){
 const stageName=CACHE_NAME+'-staging';
 await caches.delete(stageName);
 const staging=await caches.open(stageName);
 try{
  for(let i=0;i<APP_SHELL.length;i+=6){
   await Promise.all(APP_SHELL.slice(i,i+6).map(async path=>{
    const request=new Request(new URL(path,self.registration.scope).href,{cache:'reload'});
    const response=await fetch(request,{cache:'no-store'});
    if(!response.ok)throw new Error('Falha ao atualizar '+path+' ('+response.status+').');
    await staging.put(keyFor(request),response);
   }));
  }
  const finalCache=await caches.open(CACHE_NAME);
  for(const request of await staging.keys()){const response=await staging.match(request);if(response)await finalCache.put(request,response);}
  await caches.delete(stageName);
  activeCacheName=CACHE_NAME;
  return true;
 }catch(error){await caches.delete(stageName);throw error;}
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(CACHE_NAME);
 for(let i=0;i<APP_SHELL.length;i+=6){
  await Promise.all(APP_SHELL.slice(i,i+6).map(async path=>{
   const request=new Request(new URL(path,self.registration.scope).href);
   const response=await fetch(request,{cache:'no-store'});
   if(!response.ok)throw new Error('Não foi possível armazenar '+path+' ('+response.status+').');
   await cache.put(keyFor(request),response);
  }));
 }
 await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 activeCacheName=CACHE_NAME;
 const keys=await caches.keys();
 await Promise.all(keys.filter(key=>key.startsWith(CACHE_PREFIX)&&key!==CACHE_NAME).map(key=>caches.delete(key)));
 await self.clients.claim();
})()));
self.addEventListener('message',event=>{
 const message=event.data||{},port=event.ports?.[0];
 if(message==='GET_APP_VERSION'||message.type==='GET_APP_VERSION'){port?.postMessage({version:APP_VERSION});return;}
 if(message.type==='APPLY_APP_UPDATE')event.waitUntil(refreshShell().then(()=>port?.postMessage({ok:true,version:message.version||APP_VERSION})).catch(error=>port?.postMessage({ok:false,error:String(error?.message||error)})));
});
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(networkOnly(request,url))return;
 if(!['document','script','style','image','font','manifest',''].includes(request.destination))return;
 const cacheName=activeCacheName;
 const refresh=fetchAndStore(request,cacheName).catch(()=>null);
 event.waitUntil(refresh);
 event.respondWith((async()=>{
  const cache=await caches.open(cacheName),cached=await cache.match(keyFor(request));
  if(cached)return cached;
  const response=await refresh;
  return response||new Response('Conteúdo indisponível offline.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}});
 })());
});
