'use strict';
const APP_VERSION='2.24.52';
const CACHE_PREFIX='gastos-app-shell-';
const CACHE_NAME=CACHE_PREFIX+APP_VERSION;
let activeCacheName=CACHE_NAME;
const APP_SHELL=[
'./','./index.html','./app.js','./core.js','./data-service.js','./bridge.js','./manifest.webmanifest','./assets/app-icon.png',
'./styles/app.css','./styles/responsive.css','./styles/components/header.css','./styles/components/navigation.css','./styles/components/cards.css','./styles/components/forms.css','./styles/components/lists.css','./styles/components/dialogs.css','./styles/components/charts.css','./styles/screens/overview.css','./styles/screens/income.css','./styles/screens/expenses.css','./styles/screens/settings.css',
'./mobile/appearance-mobile.css','./mobile/mobile-navigation.css','./mobile/manual-light-theme.css','./mobile/overview-mobile.html','./mobile/overview-mobile.css','./mobile/mobile-ui.js','./mobile/payment-scanner.js',
'./mobile/screens/overview/inicio-mobile.html','./mobile/screens/overview/inicio-mobile.css','./mobile/screens/income/entradas-mobile.html','./mobile/screens/income/entradas-mobile.css','./mobile/screens/expenses/despesas-mobile.html','./mobile/screens/expenses/despesas-mobile.css',
'./mobile/screens/settings/configuracoes-mobile.html','./mobile/screens/settings/personalizacao-mobile.html','./mobile/screens/settings/personalizacao-mobile.css','./mobile/screens/settings/relatorio-semanal-mobile.html','./mobile/screens/settings/relatorio-semanal-mobile.css',
'./mobile/screens/updates/atualizacoes-mobile.html','./mobile/screens/updates/atualizacoes-mobile.css','./mobile/screens/updates/atualizacoes-mobile.js','./mobile/screens/test/teste-mobile.html','./mobile/screens/test/teste-mobile.css','./mobile/screens/test/teste-mobile.js','./mobile/forms/lancamento-mobile.js',
'./desktop/appearance-desktop.css','./desktop/manual-light-theme.css','./desktop/desktop-ui.js','./desktop/navigation/navegacao-desktop.css','./desktop/navigation/navegacao-desktop.html','./desktop/navigation/navegacao-desktop.js','./desktop/overview-desktop.css',
'./desktop/header/cabecalho-desktop.html','./desktop/header/cabecalho-desktop.css','./desktop/header/tailwind.config.js','./desktop/screens/overview/inicio-desktop.html','./desktop/screens/overview/inicio-desktop.css','./desktop/screens/overview/inicio-desktop.js',
'./desktop/screens/settings/configuracoes-desktop.html','./desktop/screens/settings/inicio-configuracoes-desktop.html',
'./desktop/screens/settings/atualizacoes/atualizacoes-desktop.html','./desktop/screens/settings/atualizacoes/atualizacoes-desktop.css',
'./desktop/screens/settings/conexao-planilha/conexao-planilha-desktop.html','./desktop/screens/settings/conexao-planilha/conexao-planilha-desktop.css',
'./desktop/screens/settings/personalizacao/personalizacao-desktop.html','./desktop/screens/settings/personalizacao/personalizacao-desktop.css',
'./desktop/screens/settings/relatorio-semanal/relatorio-semanal-desktop.html','./desktop/screens/settings/relatorio-semanal/relatorio-semanal-desktop.css',
'./desktop/screens/settings/conta-google/conta-google-desktop.html','./desktop/screens/settings/conta-google/conta-google-desktop.css',
'./desktop/screens/settings/dados-seguranca/dados-seguranca-desktop.html','./desktop/screens/settings/dados-seguranca/dados-seguranca-desktop.css',
'./desktop/screens/settings/sobre/sobre-desktop.html','./desktop/screens/settings/sobre/sobre-desktop.css',
'./desktop/screens/settings/modo-desenvolvedor/modo-desenvolvedor-desktop.html','./desktop/screens/settings/modo-desenvolvedor/modo-desenvolvedor-desktop.css',
'./desktop/screens/income/entradas-desktop.html','./desktop/screens/expenses/despesas-desktop.html','./desktop/forms/lancamento-desktop.html','./desktop/forms/lancamento-desktop.js'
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
