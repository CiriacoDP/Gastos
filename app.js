
let googleIdentityScriptPromise=null;
let appServiceWorkerPromise=null;
let appServiceWorkerRegistration=null;
let appServiceWorkerLastCheck=0;
let appServiceWorkerRefreshTimer=null;
let appUpdateFlight=null;
let appUpdateGeneration=0;

function initAppServiceWorker(){
 if(appServiceWorkerPromise)return appServiceWorkerPromise;
 appServiceWorkerPromise=(async()=>{
  if(!('serviceWorker' in navigator))return null;
  try{
   appServiceWorkerRegistration=await navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'});
   return appServiceWorkerRegistration;
  }catch(error){console.error('[App Shell] Falha ao registrar Service Worker:',error);return null;}
 })();
 return appServiceWorkerPromise;
}
function readAppUpdateFailures(version){
 try{
  const saved=JSON.parse(localStorage.getItem('md-update-failures')||'null');
  if(saved&&saved.version===version)return Math.max(0,Number(saved.count)||0);
 }catch(error){}
 return 0;
}
function writeAppUpdateFailures(version,count){
 // Auxiliar não bloqueante: se persistir falhar, retry continua livre.
 try{
  if(count>0)localStorage.setItem('md-update-failures',JSON.stringify({version,count}));
  else localStorage.removeItem('md-update-failures');
 }catch(error){}
}
function sendServiceWorkerMessage(worker,message,timeoutMs){
 return new Promise((resolve,reject)=>{
  if(!worker||typeof MessageChannel==='undefined'){reject(new Error('Service Worker indisponível.'));return;}
  let finished=false;
  const channel=new MessageChannel();
  const finish=(fn,value)=>{
   if(finished)return;
   finished=true;
   clearTimeout(timer);
   try{channel.port1.close();channel.port2.close()}catch(error){}
   fn(value);
  };
  const timer=setTimeout(()=>finish(reject,new Error('Service Worker não respondeu a tempo.')),timeoutMs);
  channel.port1.onmessage=event=>finish(resolve,event.data||{});
  try{worker.postMessage(message,[channel.port2]);}
  catch(error){finish(reject,error);}
 });
}
async function runAppUpdateAttempt(version,generation,deadline){
 let registration=appServiceWorkerRegistration||await initAppServiceWorker();
 if(!registration)throw new Error('Service Worker indisponível.');
 try{
  registration=await navigator.serviceWorker.register('./sw.js?v='+encodeURIComponent(version),{scope:'./',updateViaCache:'none'});
  appServiceWorkerRegistration=registration;
 }catch(error){try{await registration.update()}catch(_){}}
 let worker=null;
 while(Date.now()<deadline){
  if(generation!==appUpdateGeneration)throw new Error('Tentativa de atualização expirada.');
  if(registration.waiting)registration.waiting.postMessage({type:'SKIP_WAITING'});
  worker=navigator.serviceWorker.controller||registration.active;
  if(worker&&await askServiceWorkerVersion(worker)===version)break;
  worker=null;
  await new Promise(resolve=>setTimeout(resolve,250));
 }
 if(!worker)throw new Error('A nova versão não confirmou que está ativa.');
 const remaining=Math.max(1,deadline-Date.now());
 const applied=await sendServiceWorkerMessage(worker,{type:'APPLY_APP_UPDATE',version,generation},remaining+5000);
 if(generation!==appUpdateGeneration)throw new Error('Tentativa de atualização expirada.');
 if(!applied||applied.ok!==true||applied.version!==version){
  throw new Error(applied?.error||'A atualização não foi concluída.');
 }
 // Só anuncia sucesso com a versão esperada respondendo de novo.
 if(await askServiceWorkerVersion(worker)!==version){
  throw new Error('A nova versão não confirmou que está ativa.');
 }
 if(generation!==appUpdateGeneration)throw new Error('Tentativa de atualização expirada.');
 // Confirmado: agora o SW pode apagar o cache antigo.
 const confirmed=await sendServiceWorkerMessage(worker,{type:'CONFIRM_APP_UPDATE',version},Math.max(1,deadline-Date.now())+5000);
 if(!confirmed||confirmed.ok!==true)throw new Error(confirmed?.error||'Não foi possível concluir a atualização.');
 return true;
}
async function applyAppUpdateOnce(version,advanced){
 const generation=++appUpdateGeneration;
 const deadline=Date.now()+15000;
 let timer=null;
 try{
  const timeout=new Promise((_,reject)=>{
   timer=setTimeout(()=>{
    // Invalida a tentativa: conclusão tardia não anuncia sucesso.
    if(generation===appUpdateGeneration)appUpdateGeneration++;
    const worker=navigator.serviceWorker?.controller||appServiceWorkerRegistration?.active;
    try{worker?.postMessage({type:'CANCEL_APP_UPDATE',generation});}catch(error){}
    reject(new Error('A atualização demorou demais e foi cancelada. Nada foi apagado.'));
   },15000);
  });
  await Promise.race([runAppUpdateAttempt(version,generation,deadline),timeout]);
  writeAppUpdateFailures(version,0);
  return true;
 }catch(error){
  const failures=readAppUpdateFailures(version)+1;
  writeAppUpdateFailures(version,failures);
  // Recuperação nível 2: recarregar sem apagar nada.
  if(!advanced&&failures===2&&typeof window.confirm==='function'&&
     window.confirm('A atualização não concluiu. Quer recarregar o app sem apagar nada e tentar de novo?')){
   try{sessionStorage.setItem('md-update-tried',version);}catch(_){}
   window.location.reload();
   throw new Error('Recarregando sem apagar nada…');
  }
  // Recuperação avançada: só após 3 falhas, com internet e confirmação.
  // Mesmo nela, o shell novo inteiro valida antes de substituir o antigo.
  if(!advanced&&failures>=3&&navigator.onLine!==false&&typeof window.confirm==='function'&&
     window.confirm('A atualização falhou '+failures+' vezes. Quer tentar a recuperação avançada? Ela baixa e valida a nova versão inteira antes de substituir a atual, sem tocar nos seus dados.')){
   return applyAppUpdateOnce(version,true);
  }
  // Marca como tentada para a tela não apagar caches nem recarregar
  // por conta própria: erro recuperável, botão liberado, retry livre.
  try{sessionStorage.setItem('md-update-tried',version);}catch(_){}
  throw error instanceof Error?error:new Error('Não foi possível atualizar.');
 }finally{
  if(timer)clearTimeout(timer);
 }
}
function applyAppUpdateThroughServiceWorker(release){
 const version=String(release?.version||document.querySelector('meta[name="app-version"]')?.content||'');
 if(appUpdateFlight)return appUpdateFlight;
 appUpdateFlight=applyAppUpdateOnce(version,false).finally(()=>{appUpdateFlight=null;});
 return appUpdateFlight;
}
window.applyAppUpdateThroughServiceWorker=applyAppUpdateThroughServiceWorker;


function askServiceWorkerVersion(worker){
 return new Promise(resolve=>{
  if(!worker||typeof MessageChannel==='undefined'){resolve('');return;}
  let finished=false;
  const channel=new MessageChannel();
  const finish=value=>{
   if(finished)return;
   finished=true;
   clearTimeout(timer);
   try{channel.port1.close();channel.port2.close()}catch(error){}
   resolve(value||'');
  };
  const timer=setTimeout(()=>finish(''),700);
  channel.port1.onmessage=event=>finish(event.data?.version||'');
  try{worker.postMessage('GET_APP_VERSION',[channel.port2])}
  catch(error){finish('')}
 });
}

async function waitForAppServiceWorker(registration,maxWait=20000){
 if(!registration||!navigator.serviceWorker)return false;
 try{await registration.update()}catch(error){}
 const deadline=Date.now()+maxWait;
 while(Date.now()<deadline){
  const active=registration.active||navigator.serviceWorker.controller;
  const activeVersion=await askServiceWorkerVersion(active);
  if(activeVersion===APP_VERSION)return true;
  await new Promise(resolve=>setTimeout(resolve,300));
 }
 return false;
}

function clearAppUpdateHandoff(){
 try{
  const currentUrl=new URL(window.location.href);
  if(currentUrl.searchParams.has('_app_update')){
   currentUrl.searchParams.delete('_app_update');
   currentUrl.searchParams.delete('target');
   window.history.replaceState(null,'',currentUrl.toString());
  }
 }catch(error){}
}


function extractEntries(data){
 if(Array.isArray(data))return data;
 const candidates=[
  data?.entries,data?.data,data?.lancamentos,data?.movimentacoes,
  data?.state?.entries,data?.result?.entries
 ];
 return candidates.find(Array.isArray)||null;
}

const MESES=['janeiro','fevereiro','marco','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];

function normMonth(v){
 const s=String(v??'').trim();
 if(/^\d{4}-\d{2}$/.test(s))return s;
 if(/^\d{4}-\d{2}-\d{2}T/.test(s)){
  const d=new Date(s);
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}`;
 }
 let m=s.match(/^(\d{4})-(\d{2})-\d{2}$/);
 if(m)return m[1]+'-'+m[2];
 m=s.match(/^(\d{1,2})\/(\d{4})$/);
 if(m)return m[2]+'-'+m[1].padStart(2,'0');
 m=s.match(/^\d{1,2}\/(\d{1,2})\/(\d{4})$/);
 if(m)return m[2]+'-'+m[1].padStart(2,'0');
 const t=s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
 const i=MESES.findIndex(n=>t.startsWith(n)||t.startsWith(n.slice(0,3)));
 if(i>=0){
  const y=(t.match(/\d{4}/)||['2026'])[0];
  return y+'-'+pad(i+1);
 }
 return s;
}

function normalizeEntry(x){
 const paid=x.pago??x.Pago??x.paid??false;
 let categoria=String(x.categoria??x.Categoria??x.category??'');
 const markerCategory=(categoria.match(/\[!CAT:([A-Za-z]+)!\]/)||[])[1]||'';
 const storedCategory=String(x.categoriaDespesa??x.CategoriaDespesa??'').trim();
 const categoriaDespesa=storedCategory||markerCategory;
 // Compatibilidade entre o formato antigo (marcador) e a coluna nova.
 if(categoriaDespesa&&/^[A-Za-z]+$/.test(categoriaDespesa)&&!/\[!CAT:[A-Za-z]+!\]/.test(categoria)){
  categoria+=' [!CAT:'+categoriaDespesa+'!]';
 }
 return {
  ...x,
  id:String(x.id??x.ID??x.Id??''),
  mes:normMonth(x.mes??x.Mes??x.month??''),
  pessoa:String(x.pessoa??x.Pessoa??x.person??''),
  tipo:String(x.tipo??x.Tipo??x.type??'Gasto'),
  categoria,
  categoriaDespesa,
  valor:Number(x.valor??x.Valor??x.value??0),
  revision:Math.max(0,Number(x.revision??x.Revisao??x['Versão']??x.Versao??0)||0),
  pagoEm:String(x.pagoEm??x.PagoEm??x['Pago em']??x.paidAt??''),
  venceEm:normalizeVenceEm(x.venceEm??x.VenceEm??x['Vence em']??x.vencimento??x.dueDate??null),
  pago:paid===true||paid===1||paid==='1'||
   String(paid).toLowerCase()==='true'||String(paid).toLowerCase()==='sim'
 };
}

const coreFeedback={
 status:(text,ok)=>window.__uiBridge.feedback('status',{text,ok}),
 banner:(text,configure)=>window.__uiBridge.feedback('banner',{text,configure}),
 toast:(text,error)=>window.__uiBridge.feedback('toast',{text,error})
};

async function load() {
 const requestedMonth = month;
 /* Programações: uma chamada só (throttle interno); backend antigo cai no
    comportamento atual. Não bloqueia a leitura do mês. */
 if (typeof refreshSchedules === 'function') void refreshSchedules(false);
 coreFeedback.status(navigator.onLine === false ? 'Offline · carregando dados salvos' : 'Carregando dados…', true);
 const res = await dataServiceLoad(requestedMonth, cached => {
  if (month !== requestedMonth || !cached) return;
  entries = typeof withDrawnOccurrences === 'function'
   ? withDrawnOccurrences(cached.rows, requestedMonth) : cached.rows;
  window.__mdEntriesLoaded = true;
  monthExists = cached.exists;
  window.__uiBridge.notify('load');
 });

 if (!res.ok) {
  document.body?.classList.toggle('is-offline', navigator.onLine === false);
  if (month !== requestedMonth) return false;
  const connectionError = res.error || 'A planilha não respondeu corretamente.';
  const reasonSuffix = res.errorReason ? ' Motivo: ' + res.errorReason + '.' : '';
  const missingUrl = res.reason === 'missing_url';
  coreFeedback.status(missingUrl ? 'Conexão não configurada' : (res.offline ? 'Offline · aguardando sincronização' : 'Não foi possível atualizar'), false);
  setLastSyncLabel('Falha ao sincronizar','Falha na conexão');
  if (!entries.length) {
   monthExists = false;
   message('connectionMessage', missingUrl
    ? 'Configure a URL da planilha em Ajustes > Conexão para carregar seus lançamentos.'
    : 'Não há dados salvos neste aparelho. ' + (res.offline ? 'Conecte-se à internet para carregar a planilha: ' : 'Não foi possível atualizar agora: ') + connectionError, true);
   coreFeedback.banner(missingUrl
    ? 'Conexão não configurada. Informe a URL da planilha para carregar seus lançamentos.'
    : (res.offline
      ? 'Sem internet e sem dados locais disponíveis. Conecte-se à internet para carregar seus lançamentos.'
      : 'Não foi possível atualizar agora e não há dados salvos neste aparelho. Vou tentar de novo.' + reasonSuffix), missingUrl);
  } else {
   coreFeedback.banner(missingUrl
    ? 'Conexão não configurada. Exibindo os dados salvos neste aparelho.'
    : (res.offline
      ? 'Sem internet. Exibindo os dados salvos neste aparelho; os pendentes serão sincronizados quando a conexão voltar.'
      : 'Não foi possível atualizar agora. Exibindo os dados salvos neste aparelho; vou tentar de novo.' + reasonSuffix), missingUrl);
  }
  window.__uiBridge.notify('load');
  return false;
 }

 if (res.hasBudget) {
  monthlyBudgets[requestedMonth] = res.budget;
 }

 if (month !== requestedMonth) return true;
 monthExists = res.exists;
 entries = typeof withDrawnOccurrences === 'function'
  ? withDrawnOccurrences(res.rows, requestedMonth) : res.rows;
 window.__mdEntriesLoaded = true;
 if (res.reason === 'missing_url') {
  document.body?.classList.toggle('is-offline', navigator.onLine === false);
  setLastSyncLabel('Salvo neste aparelho', 'Conexão não configurada');
  coreFeedback.status('Conexão não configurada', false);
  coreFeedback.banner('Conexão não configurada. Exibindo os dados salvos neste aparelho.', true);
  window.__uiBridge.notify('load');
  return true;
 }
 if (res.offline) {
  document.body?.classList.add('is-offline');
  setLastSyncLabel('Salvo neste aparelho', 'Aguardando conexão para sincronizar');
  coreFeedback.status('Offline · aguardando sincronização', false);
  coreFeedback.banner('Sem internet. Os lançamentos pendentes estão salvos neste aparelho e serão sincronizados quando a conexão voltar.');
  window.__uiBridge.notify('load');
  return true;
 }
 if (res.updateFailed) {
  document.body?.classList.remove('is-offline');
  setLastSyncLabel('Salvo neste aparelho', 'Não foi possível atualizar');
  coreFeedback.status('Não foi possível atualizar', false);
  coreFeedback.banner('Não foi possível atualizar agora. Exibindo os dados salvos neste aparelho; vou tentar de novo.' + (res.errorReason ? ' Motivo: ' + res.errorReason + '.' : ''));
  window.__uiBridge.notify('load');
  return true;
 }
 document.body?.classList.remove('is-offline');
 const syncedAt = res.syncedAt ? new Date(res.syncedAt) : null;
 if (syncedAt && !Number.isNaN(syncedAt.getTime())) {
  const dateOptions = { timeZone: 'America/Sao_Paulo' };
  const timeOptions = { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'America/Sao_Paulo' };
  const syncedDate = syncedAt.toLocaleDateString('pt-BR', dateOptions);
  const syncedTime = syncedAt.toLocaleTimeString('pt-BR', timeOptions);
  setLastSyncLabel(syncedDate + ' às ' + syncedTime, 'Atualizado às ' + syncedTime);
 } else {
  setLastSyncLabel('Horário de sincronização indisponível', 'Horário indisponível');
 }
 const shortMonth = monthShort(month);
 coreFeedback.status('Conectada · ' + entries.length + ' · ' + shortMonth.charAt(0).toUpperCase() + shortMonth.slice(1) + '/' + month.slice(0, 4), true);
 coreFeedback.banner('');
 window.__uiBridge.notify('load');
 void loadAnalyticsHistory();
 if (pendingDeferredCheckMonth === requestedMonth) {
  pendingDeferredCheckMonth = '';
  void checkDeferredInstallments(requestedMonth, res.rows);
 }
 return true;
}

async function flushPaymentChanges() {
 if (paymentSyncTimer) {
  clearTimeout(paymentSyncTimer);
  paymentSyncTimer = null;
 }
 if (!pendingPaymentChanges.size && !paymentSyncInFlight && !writeInFlight) return true;
 if (pendingPaymentChanges.size) coreFeedback.status('Salvando pagamentos…', true);
 const res = await runFlushPaymentChanges();
 if (res.reason === 'empty') return true;
 if (res.reason === 'missing_url') {
  coreFeedback.toast('Pagamentos alterados aguardando conexão com a planilha.', true);
  return false;
 }
 if (res.queued) {
  coreFeedback.toast('Sem internet. Alteração de pagamento salva no aparelho e será sincronizada.');
 }
 const refreshed = res.needsReload ? await load() : true;
 if (!res.ok && !res.queued && !res.conflicts) {
  coreFeedback.toast('Não consegui salvar todos os pagamentos (' + res.sent + ' de ' + res.total + '). Vou tentar novamente.', true);
 } else if (refreshed && res.total > 0 && !res.queued && !res.conflicts) {
  coreFeedback.toast(res.total === 1 ? 'Pagamento atualizado' : res.total + ' pagamentos atualizados');
 }
 return !!res.ok && refreshed;
}

function applySavedEntriesLocally(items){
 items.forEach(item=>{
  const saved={...item};
  if(saved.id===undefined||saved.id===null||saved.id===''){
   saved.id=createEntryUuid();
  }
  const key=String(saved.id);
  locallySavedEntries.set(key,saved);
  const index=entries.findIndex(row=>String(row.id)===key);
  if(index>=0)entries[index]=saved;
  else entries.push(saved);
 });
 window.__uiBridge.notify('entries-saved');
}

function applySavedEntryLocally(item){
 applySavedEntriesLocally([item]);
}

function removeLocalSeriesEntries(seriesId,afterMonth){
 if(!seriesId)return;
 entries=entries.filter(row=>{
  const category=decodeCategory(row.categoria);
  if(category.seriesId!==seriesId||row.mes<=afterMonth)return true;
  locallySavedEntries.delete(String(row.id));
  return false;
 });
}

async function post(payload, refreshAfterSave = true) {
 const url = api();
 if (!url) {
  coreFeedback.toast('Configure a conexão com a planilha primeiro.', true);
  coreFeedback.banner('O app ainda não está ligado à planilha. Configure a conexão.', true);
  return null;
 }
 coreFeedback.status('Salvando…', true);
 writeInFlight = true;
 try {
  const res = await dataServicePost(payload);
  writeInFlight = true;
  if (!res.ok) {
   coreFeedback.status('Erro ao sincronizar', false);
   coreFeedback.banner('Não consegui salvar: ' + res.error);
   coreFeedback.toast(res.error, true);
   return null;
  }
  if (refreshAfterSave) {
   const refreshed = await load();
   if (!refreshed) {
    const errMsg = 'A gravação foi confirmada, mas a lista não atualizou. Toque em Atualizar para recarregar os dados.';
    coreFeedback.status('Salvo · atualização pendente', false);
    coreFeedback.banner(errMsg);
    coreFeedback.toast(errMsg, true);
   }
  }
  return res.data;
 } finally {
  writeInFlight = false;
 }
}

function monthKeysBetween(start,end,maxMonths=60){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(start)||!/^\d{4}-(0[1-9]|1[0-2])$/.test(end))throw new Error('Informe os meses inicial e final.');
 if(start>end)throw new Error('O mês inicial não pode ser posterior ao mês final.');
 const keys=[];
 let cursor=start;
 while(cursor<=end){
  keys.push(cursor);
  if(keys.length>maxMonths)throw new Error('O período máximo permitido é de '+maxMonths+' meses.');
  cursor=monthOffset(cursor,1);
 }
 return keys;
}
async function checkDeferredInstallments(targetMonth,currentRows){
 try{
  if(!api())return;
  if(typeof refreshSchedules==='function')await refreshSchedules(false);
  /* LEGADO (remover quando o backend antigo sair de uso): com
     Programações ativo, trocar de mês NÃO confere 35 meses. Parcelado
     antigo só entra pela migração manual em Ajustes > Dados. */
  if(typeof schedulesSupported==='function'&&schedulesSupported())return;
  const historyStart=monthOffset(targetMonth,-35);
  const historyEnd=monthOffset(targetMonth,-1);
  const historical=await fetchMonthRange(historyStart,historyEnd);
  const schedules=new Map();

  historical.forEach(row=>{
   const category=decodeCategory(row.categoria);
   if(!category.seriesId||!category.installmentStart||!category.installmentCount)return;
   if(targetMonth<=category.installmentStart||targetMonth>category.seriesEnd)return;
   const previous=schedules.get(category.seriesId);
   if(!previous||row.mes===category.installmentStart)schedules.set(category.seriesId,{row,category});
  });

  const knownSchedules=(typeof window!=='undefined'&&window.__scheduleStore)
   ?window.__scheduleStore.schedules:[];
  const due=[...schedules.entries()].filter(([seriesId,schedule])=>
   /* Já migrada/programação nova: a ocorrência desenhada cuida, sem perguntar
      nem duplicar. Equivalente desenhada também suprime a pergunta antiga. */
   !knownSchedules.some(s=>s.id===seriesId)&&
   !knownSchedules.some(s=>MD_SCHEDULES.scheduleCovers(s,targetMonth)&&
     String(s.tipo||'Gasto')===String(schedule.row.tipo||'Gasto')&&
     MD_SCHEDULES.normText(MD_SCHEDULES.baseDescription(s.descricao))===
      MD_SCHEDULES.normText(MD_SCHEDULES.baseDescription(schedule.category.description)))&&
   !currentRows.some(row=>decodeCategory(row.categoria).seriesId===seriesId)
  );
  if(!due.length)return;

  const descriptions=due.map(([,schedule])=>{
   const installment=monthKeysBetween(schedule.category.installmentStart,targetMonth,36).length;
   return '• '+schedule.category.description+' — parcela '+installment+'/'+schedule.category.installmentCount;
  });
  const confirmed=await window.__uiBridge.confirm(
   'Você tem '+due.length+' parcela(s) programada(s) para '+monthLabel(targetMonth)+':\\n\\n'+
   descriptions.join('\\n')+'\\n\\nDeseja adicionar agora?'
  );
  if(!confirmed)return;

  writeInFlight=true;
  let created=0;
  try{
   for(const [,schedule] of due){
    const source=schedule.row;
    const category=schedule.category;
    const installment=monthKeysBetween(category.installmentStart,targetMonth,36).length;
    const installmentDescription=category.description+' (Parcela '+installment+'/'+category.installmentCount+')';
    const installmentCategory=encodeCategory(installmentDescription,category.nature||'Fixa',source.tipo,category.important,category.seriesId,category.seriesEnd,category.category,category.paymentCode,category.paymentKind,category.installmentStart,category.installmentCount);
    await sendRawSave({
     id:undefined,
     mes:targetMonth,
     pessoa:source.pessoa||'',
     tipo:source.tipo,
     categoria:installmentCategory,
     categoriaDespesa:source.categoriaDespesa||category.category||'',
     valor:Number(source.valor),
     pago:false,
     venceEm:normalizeVenceEm(source.venceEm)
      ? dueDateForMonthDay(targetMonth,Number(normalizeVenceEm(source.venceEm).slice(8,10))) : null
    });
    created++;
   }
  }finally{
   writeInFlight=false;
  }
  toast(created+' parcela(s) adicionada(s) a '+monthLabel(targetMonth)+'.');
  await load();
 }catch(error){
  writeInFlight=false;
  toast('Não consegui conferir as parcelas deste mês: '+error.message,true);
 }
}

function sameExpenseIdentity(candidate,reference){
 const a=decodeCategory(candidate.categoria);
 const b=decodeCategory(reference.categoria);
 return candidate.tipo===reference.tipo &&
  String(candidate.pessoa||'').trim()===String(reference.pessoa||'').trim() &&
  a.nature===b.nature &&
  searchText(a.description)===searchText(b.description);
}

const IMPORTANT_MARKER='[!IMPORTANTE!]';
// Aceita também o marcador antigo, criado antes de armazenar o mês final da série.
const SERIES_MARKER_REGEX=/\[!SERIE:([A-Za-z0-9_-]{6,80})(?::([^!\]]*))?!\]/;
const INSTALLMENT_MARKER_REGEX=/\[!PARCELAS:(\d{4}-(?:0[1-9]|1[0-2])):(\d{1,2})!\]/;

function normalizeSeriesEnd(value){
 const raw=String(value||'').trim();
 if(/^\d{4}-(?:0[1-9]|1[0-2])$/.test(raw))return raw;
 const parsed=new Date(raw);
 if(!Number.isNaN(parsed.getTime()))return parsed.getUTCFullYear()+'-'+pad(parsed.getUTCMonth()+1);
 const match=raw.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}\s+(\d{4})\b/i);
 if(match){
  const months={jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,oct:10,nov:11,dec:12};
  return match[2]+'-'+pad(months[match[1].toLowerCase()]);
 }
 return '';
}

function createSeriesId(){
 const generated=window.crypto?.randomUUID?.();
 return generated?generated.replace(/-/g,''):'s'+Date.now().toString(36)+Math.random().toString(36).slice(2,12);
}

function decodeCategory(raw){
 const text=String(raw||'');
 const important=text.includes(IMPORTANT_MARKER);
 const seriesMatch=text.match(SERIES_MARKER_REGEX);
 const installmentMatch=text.match(INSTALLMENT_MARKER_REGEX);
 const categoryMatch=text.match(/\[!CAT:([^!\]]+)!\]/);
 const paymentMatch=text.match(/\[!PGTO:(PIX|BOLETO):([A-Za-z0-9_-]+)!\]/);
 const clean=text.replace(IMPORTANT_MARKER,'').replace(SERIES_MARKER_REGEX,'').replace(INSTALLMENT_MARKER_REGEX,'').replace(/\[!CAT:[^!\]]+!\]/g,'').replace(/\[!PGTO:(?:PIX|BOLETO):[A-Za-z0-9_-]+!\]/,'').trim();
 const m=clean.match(/^\[(Fixa|Variável)\]\s*/);
 let paymentCode='';
 if(paymentMatch){try{paymentCode=decodeURIComponent(escape(atob(paymentMatch[2].replace(/-/g,'+').replace(/_/g,'/'))));}catch(error){}}
 return {
  important,
  seriesId:seriesMatch?seriesMatch[1]:'',
  seriesEnd:seriesMatch?normalizeSeriesEnd(seriesMatch[2]):'',
  installmentStart:installmentMatch?installmentMatch[1]:'',
  installmentCount:installmentMatch?Number(installmentMatch[2]):0,
  nature:m?m[1]:'',
  category:categoryMatch?categoryMatch[1]:'',
  paymentKind:paymentMatch?paymentMatch[1]:'',
  paymentCode,
  description:m?clean.replace(m[0],''):clean
 };
}

function encodeCategory(desc,nat,tp,important,seriesId='',seriesEnd='',category='',paymentCode='',paymentKind='',installmentStart='',installmentCount=0){
 const base=tp==='Entrada'?desc:`[${nat}] ${desc}`;
 const code=String(paymentCode||'').trim();
 const encoded=code?btoa(unescape(encodeURIComponent(code))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''):'';
 return base
  +(/^[A-Za-z]+$/.test(category||'')?' [!CAT:'+category+'!]':'')
  +(important?' '+IMPORTANT_MARKER:'')
  +(seriesId?' [!SERIE:'+seriesId+':'+seriesEnd+'!]':'')
  +(installmentStart&&installmentCount?' [!PARCELAS:'+installmentStart+':'+installmentCount+'!]':'')
  +(encoded?' [!PGTO:'+(paymentKind==='BOLETO'?'BOLETO':'PIX')+':'+encoded+'!]':'');
}

function searchText(value){
 return String(value==null?'':value)
  .toLocaleLowerCase('pt-BR')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g,'')
  .trim();
}

function monthOffset(base,offset){
 const [y,m]=base.split('-').map(Number);
 const d=new Date(y,m-1+offset,1);
 return d.getFullYear()+'-'+pad(d.getMonth()+1);
}
function monthShort(value){
 const [y,m]=value.split('-').map(Number);
 return new Date(y,m-1,1).toLocaleDateString('pt-BR',{month:'short'}).replace('.','');
}
async function loadAnalyticsHistory(force = false) {
 const isDesktop = window.matchMedia('(min-width: 980px)').matches;
 const requestedBase = month;
 if (analyticsHistoryLoading) return;
 if (!force && analyticsHistoryBase === requestedBase && Date.now() - analyticsHistoryFetchedAt < 90000) return;
 analyticsHistoryLoading = true;
 analyticsHistoryBase = requestedBase;
 analyticsHistoryFetchedAt = Date.now();
 if (!api()) {
  analyticsHistoryLoading = false;
  return;
 }
 const historyMonths = isDesktop
  ? Array.from({ length: 5 }, (_, i) => monthOffset(requestedBase, i - 5))
  : [monthOffset(requestedBase, -1)];

 try {
  const loaded = await fetchMonthsMap(historyMonths);
  loaded.forEach((rows, key) => {
   analyticsHistory.set(key, typeof withDrawnOccurrences === 'function'
    ? withDrawnOccurrences(rows, key) : rows);
  });

  // Re-renderiza os perfis após preencher o histórico.
  // Hoje onStateChange ignora o nome do evento e sempre chama render().
  // Se o bridge passar a filtrar eventos, este fluxo deverá tratar analytics-ready.
  window.__uiBridge.notify('load');
 } catch (error) {
  console.error('Falha ao carregar histórico de analytics:', error);
 } finally {
  analyticsHistoryLoading = false;
  if (month !== requestedBase) loadAnalyticsHistory(true);
 }
}

function getMonthlyBudget(monthKey){
 return Number(monthlyBudgets[monthKey]||0)||0;
}

/* O backend Apps Script não tem ação de meta/orçamento (sem saveBudget e
   doGet não devolve budget): a meta fica salva só neste aparelho. */
const MONTHLY_BUDGETS_KEY='meuDinheiro.monthlyBudgets.v1';
try{
 const savedBudgets=JSON.parse(localStorage.getItem(MONTHLY_BUDGETS_KEY)||'{}');
 if(savedBudgets&&typeof savedBudgets==='object'){
  Object.entries(savedBudgets).forEach(([key,value])=>{
   const amount=Number(value)||0;
   if(/^\d{4}-(0[1-9]|1[0-2])$/.test(key)&&amount>0)monthlyBudgets[key]=amount;
  });
 }
}catch(error){}
function saveMonthlyBudgetLocal(monthKey,value){
 monthlyBudgets[monthKey]=value;
 try{localStorage.setItem(MONTHLY_BUDGETS_KEY,JSON.stringify(monthlyBudgets));}catch(error){}
}



/* RECONHECIMENTO DE VOZ: usa SpeechRecognition, sem gravar arquivo de áudio.
   O formulário só abre depois da interpretação e nunca salva automaticamente. */
function inferNatureFromDescription(description){
 const key=searchText(description);
 if(!key)return '';

 // Reaproveita a natureza de um lançamento já cadastrado com a mesma descrição.
 const known=entries.find(item=>{
  if(item.tipo==='Entrada')return false;
  const category=decodeCategory(item.categoria);
  return category.nature && searchText(category.description)===key;
 });
 if(known)return decodeCategory(known.categoria).nature;

 const rules=[
  {nature:'Fixa',test:/\b(internet|energia|eletricidade|eletrica|conta de luz|luz|agua|saneamento|esgoto|aluguel|condominio|iptu|ipva|seguro|financiamento|prestacao|mensalidade|assinatura|streaming|telefone|celular|plano de saude|escola|faculdade)\b/},
  {nature:'Variável',test:/\b(cartao|cartao de credito|fatura|mercado|supermercado|feira|acougue|padaria|restaurante|lanchonete|delivery|ifood|combustivel|gasolina|etanol|diesel|farmacia|remedio|roupa|vestuario|lazer|cinema|viagem|presente|manutencao|estacionamento|pedagio)\b/}
 ];
 const match=rules.find(rule=>rule.test.test(key));
 return match?match.nature:'';
}

const EXPENSE_CATEGORY_META={
 Streaming:{label:'Streaming',icon:'play-circle',color:'streaming'},
 Combustivel:{label:'Combustível',icon:'fuel',color:'fuel'},
 Mercado:{label:'Mercado',icon:'shopping-cart',color:'market'},
 Alimentacao:{label:'Alimentação',icon:'utensils',color:'food'},
 Moradia:{label:'Moradia',icon:'house',color:'home'},
 Saude:{label:'Saúde',icon:'heart-pulse',color:'health'},
 Transporte:{label:'Transporte',icon:'car-front',color:'transport'},
 Educacao:{label:'Educação',icon:'graduation-cap',color:'education'},
 Lazer:{label:'Lazer',icon:'ticket',color:'leisure'},
 Compras:{label:'Compras',icon:'shopping-bag',color:'shopping'},
 Servicos:{label:'Serviços',icon:'receipt-text',color:'services'},
 Assinaturas:{label:'Assinaturas',icon:'smartphone',color:'subscriptions'},
 Impostos:{label:'Impostos',icon:'landmark',color:'taxes'},
 Outros:{label:'Outros',icon:'package',color:'other'}
};
const CATEGORY_LEARNING_KEY='meuDinheiro.categoryLearning.v1';
const CATEGORY_LEARNING_STOPWORDS=new Set(['conta','pagamento','despesa','gasto','compra','mensalidade','fatura','debito','credito','cartao','servico','servicos','de','da','do','das','dos']);
function learnedCategoryRules(){
 try{
  const saved=JSON.parse(localStorage.getItem(CATEGORY_LEARNING_KEY)||'[]');
  return Array.isArray(saved)?saved.filter(x=>x&&typeof x.term==='string'&&typeof x.category==='string'):[];
 }catch(error){return [];}
}
function categoryLearningTerm(description){
 const words=searchText(description).split(/\s+/).filter(Boolean);
 return words.find(word=>word.length>=3&&!CATEGORY_LEARNING_STOPWORDS.has(word))||'';
}
function learnExpenseCategory(description,category){
 const term=categoryLearningTerm(description);
 if(!term||!EXPENSE_CATEGORY_META[category])return false;
 const rules=learnedCategoryRules();
 const existing=rules.findIndex(rule=>rule.term===term);
 const updated={term,category,updatedAt:Date.now()};
 if(existing>=0)rules[existing]=updated;
 else rules.push(updated);
 try{localStorage.setItem(CATEGORY_LEARNING_KEY,JSON.stringify(rules));return true;}
 catch(error){return false;}
}
function inferLearnedCategory(description){
 const words=searchText(description).split(/\s+/).filter(Boolean);
 if(!words.length)return '';
 const matches=learnedCategoryRules().filter(rule=>words.includes(rule.term)).sort((a,b)=>b.term.length-a.term.length);
 return matches[0]?.category||'';
}

function inferExpenseCategory(description){
 const key=searchText(description);
 if(!key)return '';
 const learned=inferLearnedCategory(description);
 if(learned)return learned;
 const rules=[
  {category:'Streaming',test:/\b(spotify|netflix|disney\+?|prime video|amazon prime|hbo max|max|paramount\+?|globoplay|youtube premium|deezer|apple music)\b/},
  {category:'Combustivel',test:/\b(shell|ipiranga|ale combustiveis|posto|abastecimento|gasolina|etanol|diesel|combustivel)\b/},
  {category:'Mercado',test:/\b(atacadao|assai|carrefour|fort atacadista|comper|supermercado|mercado|hortifruti|feira|acougue)\b/},
  {category:'Alimentacao',test:/\b(ifood|rappi|ubereats|restaurante|lanchonete|pizzaria|hamburgueria|padaria|cafeteria|delivery|almoco|jantar)\b/},
  {category:'Saude',test:/\b(farmacia|drogasil|droga raia|pague menos|remedio|medicamento|medico|consulta|hospital|dentista|exame|laboratorio|plano de saude)\b/},
  {category:'Moradia',test:/\b(aluguel|condominio|iptu|agua|luz|energia|eletricidade|esgoto|saneamento|reforma|moveis|gas de cozinha)\b/},
  {category:'Transporte',test:/\b(uber|99 app|taxi|onibus|passagem|estacionamento|pedagio|oficina|mecanica|lavagem automotiva)\b/},
  {category:'Educacao',test:/\b(escola|faculdade|curso|livro|material escolar|mensalidade escolar)\b/},
  {category:'Lazer',test:/\b(cinema|viagem|passeio|jogo|show|parque|teatro|lazer)\b/},
  {category:'Compras',test:/\b(cartao(?: de credito)?(?: madalena)?|roupa|vestuario|calcado|tenis|shopping|loja|presente|eletronico|mercado livre|amazon|shopee|magazine luiza|magalu|shein)\b/},
  {category:'Assinaturas',test:/\b(internet|telefone|celular|plano de celular|assinatura|mensalidade)\b/},
  {category:'Impostos',test:/\b(imposto|ipva|irpf|taxa|multa|licenciamento)\b/}
 ];
 const match=rules.find(rule=>rule.test.test(key));
 return match?match.category:'';
}

// Atualização de conferência em segundo plano. Navegação e toques não disparam leitura.
const AUTO_SYNC_INTERVAL=60000;
const AUTO_SYNC_MAX_INTERVAL=300000;
let pollInFlight=false;
let pollFailures=0;
function scheduleAutoSync(){
 /* Falhando, espaça: 1min, 2min, 4min, teto de 5min. Voltou, 1min. */
 const delay=pollFailures?Math.min(AUTO_SYNC_INTERVAL*Math.pow(2,pollFailures),AUTO_SYNC_MAX_INTERVAL):AUTO_SYNC_INTERVAL;
 setTimeout(runAutoSync,delay);
}
async function runAutoSync(){
 if(document.hidden || window.isEntrySheetOpen?.() || pollInFlight || writeInFlight ||
    paymentSyncInFlight || pendingPaymentChanges.size || paymentSyncTimer || !api()){
  scheduleAutoSync();
  return;
 }
 pollInFlight=true;
 try{
  await load();
  pollFailures=(typeof lastReadFailed!=='undefined' && lastReadFailed)?pollFailures+1:0;
 }catch(_){
  pollFailures++;
 }finally{
  pollInFlight=false;
  scheduleAutoSync();
 }
}
scheduleAutoSync();

// Não há sincronização automática ao trocar de aba ou voltar ao aplicativo.

/* Login Google: identifica a conta nesta instalação, sem solicitar acesso ao Drive. */
initAppSettings();
initPrivacyMode();
initWeeklyReportSettings();
initGoogleAccount();
window.initProfileUIBindings?.();
window.initPaymentScanner?.();
window.__uiBridge.register(window.__appProfile,{
 applyPrivacy:initPrivacyMode,
 render:()=>render(),
 switchView:(name,options)=>switchView(name,options),
 onStateChange:()=>render(),
 feedback:(kind,data={})=>{
  if(kind==='status')setStatus(data.text,data.ok);
  else if(kind==='banner')showBanner(data.text,data.configure);
  else if(kind==='toast')toast(data.text,data.error);
 },
 confirm:message=>appConfirm(message)
});
void initAppServiceWorker();
initAppUpdateChecker();
window.__uiBridge.switchView('overview');
window.__appInitialLoadReady=load().then(showPendingReminder);
void initDataServiceOutbox();

/* Utilitários compartilhados de versionamento da aplicação. */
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

/* Utilitários compartilhados de configuração e apresentação de datas. */
function createWeeklyReportInstallationId() {
  const token = window.crypto?.randomUUID
    ? window.crypto.randomUUID()
    : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
  return 'inst-' + token;
}

function formatWeeklyReportDate(value, emptyLabel = 'Ainda não configurada') {
  if (!value) return emptyLabel;
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function weeklyReportDefaults() {
  return {
    email: '',
    enabled: false,
    day: '0',
    time: '20:00',
    period: 'previous_week',
    installationId: '',
    createdAt: '',
    updatedAt: '',
    lastSentAt: '',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'local',
    history: []
  };
}

/* Persistência compartilhada das preferências e contas locais. */
function readAppSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) || '{}');
    appSettings = { ...DEFAULT_SETTINGS, ...saved, updateNotifications: false };
  } catch (_) {
    appSettings = { ...DEFAULT_SETTINGS };
  }
}

function saveAppSettings() {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(appSettings));
  } catch (_) {
    toast('Não foi possível salvar as preferências neste aparelho.', true);
  }
}

function readGoogleAccount(){
 try{return JSON.parse(localStorage.getItem(GOOGLE_ACCOUNT_STORAGE_KEY)||'null')}catch(error){return null}
}

function readWeeklyReportSettings() {
  const defaults = weeklyReportDefaults();
  try {
    const saved = JSON.parse(localStorage.getItem(WEEKLY_REPORT_STORAGE_KEY) || 'null');
    weeklyReportSettings = saved && typeof saved === 'object' ? { ...defaults, ...saved } : defaults;
  } catch (_) {
    weeklyReportSettings = defaults;
  }
  if (!Array.isArray(weeklyReportSettings.history)) weeklyReportSettings.history = [];
}

/* Carregamento compartilhado do SDK de identidade Google. */
function loadGoogleIdentityServices(){
 if(window.google?.accounts?.id)return Promise.resolve();
 if(googleIdentityScriptPromise)return googleIdentityScriptPromise;
 googleIdentityScriptPromise=new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.src='https://accounts.google.com/gsi/client';script.async=true;script.defer=true;
  script.onload=()=>window.google?.accounts?.id?resolve():reject(new Error('O serviço de login Google não ficou disponível.'));
  script.onerror=()=>reject(new Error('Não foi possível carregar o login Google.'));
  document.head.appendChild(script);
 });
 return googleIdentityScriptPromise;
}
