const PAYMENT_SYNC_DELAY = 1000;
let writeInFlight = false;
let pendingPaymentChanges = new Map();
let paymentSyncTimer = null;
let paymentSyncInFlight = false;
let paymentQueueWritePromise = Promise.resolve();
const locallySavedEntries = new Map();
const locallyDeletedEntries = new Set();

/* Sinal discreto de sincronização (cabeçalho celular + lateral computador) */
let syncSignalState='synced';
let lastReadFailed=false;
let lastReadError='';
function setSyncSignal(state,label){
 /* Sem internet é Offline, nunca Erro: o detalhe (pendente/conflito)
    continua no título/lateral e volta a aparecer quando conectar. */
 const isOffline=typeof navigator!=='undefined'&&navigator.onLine===false;
 if(isOffline&&state!=='offline'){
  state='offline';label=label&&label!=='Pendente'?('Offline · '+label.replace(/^Erro ao /,'').replace(/^Pendente · /,'')):'Offline';
 }
 syncSignalState=state;
 if(typeof document==='undefined')return;
 const labels={synced:'Online · Sincronizado',syncing:'Online · Sincronizando…',pending:'Online · Pendente',offline:'Offline',error:'Erro ao sincronizar'};
 let text=label||labels[state]||labels.synced;
 if((state==='synced'||state==='syncing'||state==='pending')&&!/^Online/.test(text))text='Online · '+text;
 const pill=document.getElementById('syncPill');
 if(pill){pill.className='sync-pill '+state;pill.title=text;pill.setAttribute('aria-label',text);}
 /* Na pílula do cabeçalho vai só o texto curto; o detalhe fica no title/lateral. */
 const pillText=document.getElementById('syncPillText'); if(pillText)pillText.textContent=state==='error'?'Erro':state==='synced'?'Online':state==='offline'?'Offline':state==='syncing'?'Sincronizando…':state==='pending'?'Pendente':text;
 /* Na lateral do computador vai só o texto curto (Online/Offline/…):
    "Online · Sincronizado" cortava na largura real da sidebar; o detalhe
    continua no title/aria-label. Celular não usa a lateral. */
 const side=document.getElementById('syncTextSide'); if(side)side.textContent=state==='error'?'Erro':state==='synced'?'Online':state==='offline'?'Offline':state==='syncing'?'Sincronizando…':state==='pending'?'Pendente':text;
 const sideBtn=document.getElementById('syncBtnSide'); if(sideBtn){sideBtn.className='side-sync-btn '+state;sideBtn.title=text;sideBtn.setAttribute('aria-label','Atualizar e sincronizar · '+text);}
 const btn=document.getElementById('syncBtnTop'); if(btn)btn.classList.toggle('syncing',state==='syncing');
}
async function refreshSyncSignal(){
 try{
  const ops=await getOutboxOperations();
  const conflict=ops.some(o=>o.status==='conflict');
  const failed=ops.some(o=>o.status==='failed');
  const active=ops.filter(o=>o.status!=='conflict'&&o.status!=='failed');
  if(navigator.onLine===false)setSyncSignal('offline',active.length?('Offline · '+active.length+' pendente'+(active.length>1?'s':'')):'Offline');
  else if(conflict)setSyncSignal('error','Conflito ao sincronizar');
  else if(failed)setSyncSignal('error','Erro ao sincronizar');
  else if(active.length)setSyncSignal(navigator.onLine===false?'pending':'syncing',navigator.onLine===false?('Pendente · '+active.length):'Sincronizando…');
  else if(lastReadFailed)setSyncSignal('error','Erro ao atualizar');
  else setSyncSignal('synced','Sincronizado');
  return {pending:active.length,conflict,failed};
 }catch(_){setSyncSignal('error','Erro ao ler a fila');return {pending:null,error:true};}
}

const OUTBOX_DB_NAME = 'meu-dinheiro-outbox-v1';
const OUTBOX_DB_VERSION = 4;
const OUTBOX_STORE_NAME = 'operations';
const MONTH_CACHE_STORE_NAME = 'monthly-cache';
const LOCAL_ENTRY_STORE_NAME = 'entries';
let outboxDatabasePromise = null;
let outboxSyncPromise = null;
let outboxOfflineToastPending = false;
let outboxEnqueuePromise = Promise.resolve();
const outboxInFlightIds = new Set();
let outboxReviewToastShown = false;

function createEntryUuid() {
 if (window.crypto?.randomUUID) return window.crypto.randomUUID();
 if (window.crypto?.getRandomValues) {
  const bytes = new Uint8Array(16);
  window.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map(value => value.toString(16).padStart(2, '0'));
  return hex.slice(0, 4).join('') + '-' + hex.slice(4, 6).join('') + '-' +
   hex.slice(6, 8).join('') + '-' + hex.slice(8, 10).join('') + '-' + hex.slice(10).join('');
 }
 throw new Error('Este navegador não oferece geração segura de identificadores.');
}

function openOutboxDatabase() {
 if (!('indexedDB' in window)) return Promise.reject(new Error('IndexedDB não está disponível neste navegador.'));
 if (outboxDatabasePromise) return outboxDatabasePromise;
 outboxDatabasePromise = new Promise((resolve, reject) => {
  const request = indexedDB.open(OUTBOX_DB_NAME, OUTBOX_DB_VERSION);
  request.onupgradeneeded = event => {
   const db = request.result;
   if (!db.objectStoreNames.contains(OUTBOX_STORE_NAME)) {
    const store = db.createObjectStore(OUTBOX_STORE_NAME, { keyPath: 'operationId' });
    store.createIndex('createdAt', 'createdAt', { unique: false });
   }
   if (!db.objectStoreNames.contains(MONTH_CACHE_STORE_NAME)) {
    db.createObjectStore(MONTH_CACHE_STORE_NAME, { keyPath: 'month' });
   }
   if (!db.objectStoreNames.contains(LOCAL_ENTRY_STORE_NAME)) {
    const store = db.createObjectStore(LOCAL_ENTRY_STORE_NAME, { keyPath: 'id' });
    store.createIndex('month', 'mes', { unique: false });
   }
   // Migra os caches mensais existentes sem sobrescrever registros locais mais recentes.
   if (event.oldVersion < 4 && db.objectStoreNames.contains(MONTH_CACHE_STORE_NAME)) {
    const cacheStore = request.transaction.objectStore(MONTH_CACHE_STORE_NAME);
    const localStore = request.transaction.objectStore(LOCAL_ENTRY_STORE_NAME);
    const cacheRequest = cacheStore.openCursor();
    cacheRequest.onsuccess = () => {
     const cursor = cacheRequest.result;
     if (!cursor) return;
     const rows = Array.isArray(cursor.value?.rows) ? cursor.value.rows : [];
     rows.forEach(item => {
      if (!item?.id || !item?.mes) return;
      const id = String(item.id);
      const existingRequest = localStore.get(id);
      existingRequest.onsuccess = () => {
       if (!existingRequest.result) {
        localStore.put({ ...item, id, mes: String(item.mes) });
       }
      };
     });
     cursor.continue();
    };
   }
  };
  request.onsuccess = () => {
   const db = request.result;
   /* Se outra aba pedir upgrade ou o banco fechar, solta o cache para a
      próxima leitura reabrir em vez de falhar para sempre. */
   db.onversionchange = () => { db.close(); outboxDatabasePromise = null; };
   db.onclose = () => { outboxDatabasePromise = null; };
   resolve(db);
  };
  request.onerror = () => reject(request.error || new Error('Não foi possível abrir a fila offline.'));
  request.onblocked = () => reject(new Error('A fila offline está bloqueada por outra aba do aplicativo.'));
 });
 /* Erro/bloqueio na abertura não pode envenenar a sessão: sem limpar o
    cache, toda leitura seguinte repetia "Erro ao ler a fila" até fechar
    o app, mesmo com a fila íntegra. */
 outboxDatabasePromise.catch(() => { outboxDatabasePromise = null; });
 return outboxDatabasePromise;
}

async function readMonthlyCache(targetMonth) {
 const db = await openOutboxDatabase();
 return new Promise((resolve, reject) => {
  const tx = db.transaction(MONTH_CACHE_STORE_NAME, 'readonly');
  const request = tx.objectStore(MONTH_CACHE_STORE_NAME).get(String(targetMonth));
  request.onsuccess = () => resolve(request.result || null);
  request.onerror = () => reject(request.error || new Error('Não foi possível ler o cache local.'));
 });
}

async function readLocalMonthEntries(targetMonth) {
 const db = await openOutboxDatabase();
 return new Promise((resolve, reject) => {
  const tx = db.transaction(LOCAL_ENTRY_STORE_NAME, 'readonly');
  const request = tx.objectStore(LOCAL_ENTRY_STORE_NAME).index('month').getAll(String(targetMonth));
  request.onsuccess = () => resolve(request.result || []);
  request.onerror = () => reject(request.error || new Error('Não foi possível ler os lançamentos locais.'));
 });
}

async function putLocalEntry(item) {
 if (!item || !item.id || !item.mes) return false;
 const db = await openOutboxDatabase();
 return new Promise((resolve, reject) => {
  const tx = db.transaction(LOCAL_ENTRY_STORE_NAME, 'readwrite');
  tx.objectStore(LOCAL_ENTRY_STORE_NAME).put({ ...item, id: String(item.id), mes: String(item.mes) });
  tx.oncomplete = () => resolve(true);
  tx.onerror = () => reject(tx.error || new Error('Não foi possível salvar o lançamento local.'));
  tx.onabort = () => reject(tx.error || new Error('Gravação local cancelada.'));
 });
}

async function deleteLocalEntry(id) {
 const db = await openOutboxDatabase();
 return new Promise((resolve, reject) => {
  const tx = db.transaction(LOCAL_ENTRY_STORE_NAME, 'readwrite');
  tx.objectStore(LOCAL_ENTRY_STORE_NAME).delete(String(id));
  tx.oncomplete = () => resolve(true);
  tx.onerror = () => reject(tx.error || new Error('Não foi possível excluir o lançamento local.'));
 });
}

async function writeMonthlyCache(targetMonth, payload) {
 const db = await openOutboxDatabase();
 return new Promise((resolve, reject) => {
  const tx = db.transaction([OUTBOX_STORE_NAME, MONTH_CACHE_STORE_NAME, LOCAL_ENTRY_STORE_NAME], 'readwrite');
  const rows = Array.isArray(payload.rows) ? payload.rows : [];
  const authoritativeIds = new Set(rows.filter(item => item?.id).map(item => String(item.id)));

  tx.objectStore(MONTH_CACHE_STORE_NAME).put({
   month: String(targetMonth),
   rows,
   exists: payload.exists !== false,
   hasBudget: !!payload.hasBudget,
   budget: payload.budget,
   savedAt: Date.now()
  });

  const localStore = tx.objectStore(LOCAL_ENTRY_STORE_NAME);
  rows.forEach(item => {
   if (item?.id && item?.mes) localStore.put({ ...item, id: String(item.id), mes: String(item.mes) });
  });

  // Preserva criações ainda ativas na Outbox, mesmo se forem gravadas
  // enquanto a resposta remota está sendo reconciliada.
  const pendingRequest = tx.objectStore(OUTBOX_STORE_NAME).getAll();
  pendingRequest.onsuccess = () => {
   const pendingSaveIds = new Set((pendingRequest.result || [])
    .filter(operation => operation.type === 'save' && operation.status !== 'conflict')
    .map(operation => String(operation.body?.id || operation.body?.uuid || ''))
    .filter(Boolean));

   const cursorRequest = localStore.index('month').openCursor(String(targetMonth));
   cursorRequest.onsuccess = () => {
    const cursor = cursorRequest.result;
    if (!cursor) return;
    const id = String(cursor.primaryKey);
    if (!authoritativeIds.has(id) && !pendingSaveIds.has(id)) cursor.delete();
    cursor.continue();
   };
  };

  tx.oncomplete = () => resolve(true);
  tx.onerror = () => reject(tx.error || new Error('Não foi possível reconciliar o cache local.'));
  tx.onabort = () => reject(tx.error || new Error('Reconciliação do cache local cancelada.'));
 });
}

/* Grava só o registro do cache mensal, sem reconciliar os lançamentos
   locais: usado pelo histórico de analytics, que lê meses passados e não
   pode apagar edição local pendente daquele mês. */
async function writeMonthlyCacheOnly(targetMonth, rows, previous) {
 const db = await openOutboxDatabase();
 return new Promise((resolve, reject) => {
  const tx = db.transaction(MONTH_CACHE_STORE_NAME, 'readwrite');
  tx.objectStore(MONTH_CACHE_STORE_NAME).put({
   month: String(targetMonth),
   rows: Array.isArray(rows) ? rows : [],
   exists: previous ? previous.exists !== false : true,
   hasBudget: !!previous?.hasBudget,
   budget: previous?.budget,
   savedAt: Date.now()
  });
  tx.oncomplete = () => resolve(true);
  tx.onerror = () => reject(tx.error || new Error('Não foi possível gravar o cache local.'));
  tx.onabort = () => reject(tx.error || new Error('Gravação do cache local cancelada.'));
 });
}

async function outboxTransaction(mode, action) {
 const db = await openOutboxDatabase();
 return new Promise((resolve, reject) => {
  const tx = db.transaction(OUTBOX_STORE_NAME, mode);
  const store = tx.objectStore(OUTBOX_STORE_NAME);
  let result;
  try { result = action(store); } catch (error) { reject(error); return; }
  tx.oncomplete = () => resolve(result?.result);
  tx.onerror = () => reject(tx.error || new Error('Falha ao atualizar a fila offline.'));
  tx.onabort = () => reject(tx.error || new Error('Operação da fila offline cancelada.'));
 });
}

async function putOutboxOperation(operation) {
 await outboxTransaction('readwrite', store => store.put(operation));
 return operation;
}

async function commitLocalOperation(operation, localEntry, deleteEntryId) {
 const db = await openOutboxDatabase();
 return new Promise((resolve, reject) => {
  const tx = db.transaction([OUTBOX_STORE_NAME, LOCAL_ENTRY_STORE_NAME], 'readwrite');
  tx.objectStore(OUTBOX_STORE_NAME).put(operation);
  const entriesStore = tx.objectStore(LOCAL_ENTRY_STORE_NAME);
  if (localEntry?.id && localEntry?.mes) {
   entriesStore.put({ ...localEntry, id: String(localEntry.id), mes: String(localEntry.mes) });
  }
  if (deleteEntryId !== undefined && deleteEntryId !== null) {
   entriesStore.delete(String(deleteEntryId));
  }
  tx.oncomplete = () => resolve(true);
  tx.onerror = () => reject(tx.error || new Error('Não foi possível confirmar a operação local.'));
  tx.onabort = () => reject(tx.error || new Error('Operação local cancelada.'));
 });
}

async function deleteOutboxOperation(operationId) {
 await outboxTransaction('readwrite', store => store.delete(operationId));
}

async function getOutboxOperations() {
 const db = await openOutboxDatabase();
 return new Promise((resolve, reject) => {
  const tx = db.transaction(OUTBOX_STORE_NAME, 'readonly');
  const request = tx.objectStore(OUTBOX_STORE_NAME).getAll();
  request.onsuccess = () => resolve((request.result || []).sort((a, b) =>
   (Number(a.seq || a.createdAt || 0) - Number(b.seq || b.createdAt || 0)) ||
   (Number(a.createdAt || 0) - Number(b.createdAt || 0))));
  request.onerror = () => reject(request.error || new Error('Não foi possível ler a fila offline.'));
 });
}

async function getOutboxOperation(operationId) {
 const db = await openOutboxDatabase();
 return new Promise((resolve, reject) => {
  const tx = db.transaction(OUTBOX_STORE_NAME, 'readonly');
  const request = tx.objectStore(OUTBOX_STORE_NAME).get(String(operationId));
  request.onsuccess = () => resolve(request.result || null);
  request.onerror = () => reject(request.error || new Error('Não foi possível ler a fila offline.'));
 });
}

function updateOfflineIndicator() {
 document.body?.classList.toggle('is-offline', navigator.onLine === false);
}

function notifyOutboxToast(message, isError = false) {
 if (typeof toast === 'function') toast(message, isError);
}

function notifyOutboxQueued(type) {
 if (outboxOfflineToastPending) return;
 outboxOfflineToastPending = true;
 const message = type === 'payment'
  ? 'Sem internet. Alteração de pagamento salva no aparelho e será sincronizada.'
  : type === 'uploadDocument'
   ? 'Sem internet. Anexo salvo no aparelho e será enviado após a sincronização do lançamento.'
   : type === 'delete'
   ? 'Exclusão salva neste aparelho. Será sincronizada quando a conexão voltar.'
   : type === 'saveSchedule' || type === 'deleteSchedule'
   ? 'Sem internet. Programação salva no aparelho e será sincronizada quando a conexão voltar.'
   : 'Sem internet. Lançamento salvo no aparelho. Sincronizaremos quando a conexão voltar.';
 setTimeout(() => notifyOutboxToast(message), 180);
}

function isRetryableNetworkError(error) {
 const status = Number(error?.status || 0);
 return navigator.onLine === false || error?.name === 'TypeError' ||
  error?.retryable === true || status === 408 || status === 425 ||
  status === 429 || status >= 500;
}

function operationIdFor(type, body) {
 if (type === 'save') return 'save:' + String(body.id || body.uuid);
 if (type === 'payment') return 'payment:' + String(body.id);
 if (type === 'uploadDocument') return 'document:' + String(body.documentId);
 if (type === 'delete') return 'delete:' + String(body.id);
 if (type === 'saveSchedule') return 'saveSchedule:' + String(body.schedule?.id || '');
 if (type === 'deleteSchedule') return 'deleteSchedule:' + String(body.id || '');
 return type + ':' + createEntryUuid();
}

/* Contrato de Programações: repetir vai com parcelas:null (nunca 0).
   Operação antiga presa na fila é normalizada aqui e ao hidratar/tentar
   de novo, então o retry não repete a recusa nem duplica. */
function normalizeOutboxBody(type, body) {
 const clean = body && typeof body === 'object' ? { ...body } : body;
 if (type === 'saveSchedule' && clean?.schedule && typeof clean.schedule === 'object') {
  clean.schedule = { ...clean.schedule };
  if (clean.schedule.kind === 'repetir') clean.schedule.parcelas = null;
  else if (clean.schedule.kind === 'parcela') {
   clean.schedule.parcelas = Math.trunc(Number(clean.schedule.parcelas) || 0) || null;
  }
  delete clean.schedule._pending;
  delete clean.schedule._pendingDelete;
 }
 if ((type === 'saveSchedule' || type === 'deleteSchedule') &&
     clean && clean.expectedRevision !== undefined) {
  clean.expectedRevision = Math.max(0, Number(clean.expectedRevision) || 0);
 }
 return clean;
}
function scheduleIdOfOperation(operation) {
 if (!operation) return '';
 if (operation.type === 'saveSchedule') return String(operation.body?.schedule?.id || '');
 if (operation.type === 'deleteSchedule') return String(operation.body?.id || '');
 return '';
}
function isScheduleOperation(operation) {
 return operation?.type === 'saveSchedule' || operation?.type === 'deleteSchedule';
}
function relatedScheduleIdForEntry(body, snapshot) {
 const category = String(body?.categoria || snapshot?.categoria || '');
 const marker = category.match(/\[!SERIE:([A-Za-z0-9_-]{6,80})(?::[^!\]]*)?!\]/);
 if (marker) return marker[1];
 const id = String(body?.id || body?.uuid || snapshot?.id || '');
 const occurrence = id.match(/^prog-(.+)-\d{4}-(?:0[1-9]|1[0-2])$/);
 return occurrence ? occurrence[1] : '';
}
function nextOutboxSeq(operations) {
 return (operations || []).reduce((max, operation) =>
  Math.max(max, Number(operation.seq || operation.createdAt || 0)), 0) + 1;
}
function activeScheduleOperations(operations, scheduleId) {
 return (operations || []).filter(operation =>
  isScheduleOperation(operation) && scheduleIdOfOperation(operation) === scheduleId &&
  operation.status !== 'failed' && operation.status !== 'conflict');
}
async function enqueueOutbox(type, url, body, dependencyId) {
 const run = () => enqueueOutboxUnlocked(type, url, body, dependencyId);
 const result = outboxEnqueuePromise.then(run, run);
 outboxEnqueuePromise = result.catch(() => {});
 return result;
}
async function enqueueOutboxUnlocked(type, url, body, dependencyId) {
 const cleanBody = normalizeOutboxBody(type, body);
 let operations = await getOutboxOperations();
 const now = Date.now();

 if (isScheduleOperation({ type })) {
  const scheduleId = scheduleIdOfOperation({ type, body: cleanBody });
  const active = activeScheduleOperations(operations, scheduleId);
  const activeSave = active.filter(o => o.type === 'saveSchedule').pop();
  const activeDelete = active.filter(o => o.type === 'deleteSchedule').pop();
  const stuck = operations.filter(o =>
   isScheduleOperation(o) && scheduleIdOfOperation(o) === scheduleId &&
   (o.status === 'failed' || o.status === 'conflict'));

  if (type === 'deleteSchedule') {
   /* Criar -> excluir antes de sincronizar cancela os dois. Vale também
      para a criação recusada antiga (parcelas:0): ela sai da revisão e
      nenhuma exclusão desnecessária vai ao backend. */
   const failedCreate = stuck.find(o => o.type === 'saveSchedule' &&
    Number(o.body?.expectedRevision || 0) === 0);
   if (failedCreate && !activeSave) {
    for (const op of stuck) await deleteOutboxOperation(op.operationId);
    void renderOutboxReview();
    void refreshSyncSignal();
    return { operationId: '', cancelled: true, queued: true };
   }
   if (activeSave && Number(activeSave.body?.expectedRevision || 0) === 0 &&
       activeSave.status !== 'sending' &&
       !outboxInFlightIds.has(activeSave.operationId)) {
    await deleteOutboxOperation(activeSave.operationId);
    for (const op of stuck) await deleteOutboxOperation(op.operationId);
    void renderOutboxReview();
    void refreshSyncSignal();
    return { operationId: '', cancelled: true, queued: true };
   }
   if (activeDelete) {
    return { operationId: activeDelete.operationId, queued: true, coalesced: true };
   }
   /* Excluir depois de criar/editar espera a confirmação e usa a
      revisão real que aquela operação vai gerar. */
   if (activeSave) {
    cleanBody.expectedRevision = Number(activeSave.body?.expectedRevision || 0) + 1;
    dependencyId = activeSave.operationId;
   } else if (stuck.length) {
    const stuckSave = stuck.filter(o => o.type === 'saveSchedule').pop();
    if (stuckSave) cleanBody.expectedRevision = Number(stuckSave.body?.expectedRevision || 0);
    for (const op of stuck) await deleteOutboxOperation(op.operationId);
    operations = await getOutboxOperations();
   }
  }

  if (type === 'saveSchedule') {
   /* Edição nova substitui recusa/conflito antigo da mesma programação:
      o estado final é um só, sem duplicar nem deixar revisão presa. */
   if (stuck.length) {
    for (const op of stuck) await deleteOutboxOperation(op.operationId);
    operations = await getOutboxOperations();
   }
   if (activeSave && activeSave.status !== 'sending' && !outboxInFlightIds.has(activeSave.operationId)) {
    const expectedRevision = Math.min(
     Number(activeSave.body?.expectedRevision || 0),
     Number(cleanBody.expectedRevision || 0)
    );
    const merged = {
     ...activeSave,
     url,
     body: { ...cleanBody, expectedRevision },
     attempts: 0,
     nextAttemptAt: 0,
     lastError: '',
     updatedAt: now,
     version: Number(activeSave.version || 0) + 1
    };
    delete merged.status;
    await putOutboxOperation(merged);
    notifyOutboxQueued(type);
    void refreshSyncSignal();
    if (navigator.onLine !== false) void syncOutbox();
    return {
     operationId: merged.operationId, queued: true, coalesced: true,
     predictedRevision: expectedRevision + 1
    };
   }
   if (activeSave) {
    /* Criação/edição em voo: a próxima espera e já nasce com a revisão
       que a anterior vai confirmar. */
    dependencyId = activeSave.operationId;
    cleanBody.expectedRevision = Number(activeSave.body?.expectedRevision || 0) + 1;
   } else if (activeDelete) {
    dependencyId = activeDelete.operationId;
    cleanBody.expectedRevision = 0;
   }
  }
 }

 if (!dependencyId && (type === 'save' || type === 'delete' || type === 'payment')) {
  const scheduleId = relatedScheduleIdForEntry(cleanBody);
  if (scheduleId) {
   const related = activeScheduleOperations(operations, scheduleId).pop();
   if (related) dependencyId = related.operationId;
  }
 }

 const baseId = operationIdFor(type, cleanBody);
 const id = isScheduleOperation({ type })
  ? baseId + ':' + now.toString(36) + Math.random().toString(36).slice(2, 8)
  : baseId;
 const operation = {
  operationId: id,
  type,
  url,
  body: cleanBody,
  dependencyId: dependencyId || '',
  createdAt: now,
  seq: nextOutboxSeq(operations),
  updatedAt: now,
  version: 1,
  attempts: 0,
  nextAttemptAt: 0,
  lastError: ''
 };
 await putOutboxOperation(operation);
 notifyOutboxQueued(type);
 void refreshSyncSignal();
 if (navigator.onLine !== false) void syncOutbox();
 return {
  operationId: id,
  queued: true,
  predictedRevision: isScheduleOperation({ type })
   ? Number(cleanBody.expectedRevision || 0) + 1 : undefined
 };
}

async function requestWithOutbox(url, body, type, dependencyId, previousItemOverride) {
 // Criações e edições são registradas localmente antes de qualquer envio remoto.
 if (type === 'save') {
  try {
   const operationId = operationIdFor(type, body);
   /* A fotografia de restauração é a ORIGINAL (snapshot de antes da
      edição), nunca a linha já editada na tela: restaurar a editada
      envenenava o aparelho e toda nova tentativa caía em conflito. */
   const currentItem = Array.isArray(entries)
    ? entries.find(item => String(item.id) === String(body.id || body.uuid))
    : null;
   /* Criação (inclusive ocorrência desenhada que vira linha real) não
      tem fotografia original: a linha atual na tela já é a versão
      otimista editada. Guardá-la como "anterior" envenenava o aparelho
      quando a operação era recusada/bloqueada — a próxima edição
      nascia com vencimento/revisão que a planilha nunca teve. */
   const previousItem = previousItemOverride
    ? { ...(currentItem || {}), ...previousItemOverride }
    : body.isCreate === true ? null : currentItem;
   const existingOps = await getOutboxOperations().catch(() => []);
   let resolvedDependency = dependencyId || '';
   if (!resolvedDependency) {
    const scheduleId = relatedScheduleIdForEntry(body, previousItem);
    const related = scheduleId
     ? activeScheduleOperations(existingOps, scheduleId).pop() : null;
    if (related) resolvedDependency = related.operationId;
   }
   const operation = {
    operationId, type, url, body, dependencyId: resolvedDependency,
    previousItem: previousItem ? { ...previousItem } : null,
    createdAt: Date.now(), seq: nextOutboxSeq(existingOps),
    updatedAt: Date.now(), version: 1,
    attempts: 0, nextAttemptAt: 0, lastError: ''
   };
   let localItem = null;
   if (body.id && body.mes) {
    localItem = { ...body };
    ['action', 'uuid', 'expectedFingerprint', 'expectedRevision', 'isCreate'].forEach(key => delete localItem[key]);
    localItem.revision = Number(body.expectedRevision ?? body.revision ?? 0) + (body.isCreate ? 0 : 1);
   }
   await commitLocalOperation(operation, localItem); 
   if (localItem) locallySavedEntries.set(String(localItem.id), localItem);
   if (navigator.onLine === false){notifyOutboxQueued(type);void refreshSyncSignal();}
   else {setSyncSignal('syncing','Sincronizando…');void syncOutbox();}
   return { ok: true, queued: true, data: { ok: true, queued: true, id: body.id || body.uuid || '' } };
  } catch (storageError) {
   return { ok: false, queued: false, error: new Error('Não foi possível registrar o lançamento neste aparelho: ' + storageError.message) };
  }
 }
 try {
  const queued = await enqueueOutbox(type, url, body, dependencyId);
  return {
   ok: true,
   queued: true,
   cancelled: !!queued?.cancelled,
   data: { ok: true, queued: true, cancelled: !!queued?.cancelled,
    id: body.id || body.uuid || body.documentId || body.schedule?.id || '' }
  };
 } catch (storageError) {
  return {
   ok: false,
   queued: false,
   error: new Error('Não foi possível salvar a operação offline neste aparelho: ' + storageError.message)
  };
 }
}

async function hydrateOutboxState() {
 const operations = await getOutboxOperations();
 for (const operation of operations) {
  const normalizedBody = normalizeOutboxBody(operation.type, operation.body);
  if (JSON.stringify(normalizedBody) !== JSON.stringify(operation.body)) {
   operation.body = normalizedBody;
   operation.updatedAt = Date.now();
   operation.version = Number(operation.version || 0) + 1;
   await putOutboxOperation(operation);
  }
  if (operation.status === 'conflict' || operation.status === 'failed') continue;
  const unsafeLegacyPayment = operation.type === 'payment' &&
   (operation.body.expectedPaid === undefined || operation.body.expectedRevision === undefined);
  const unsafeLegacyEdit = operation.type === 'save' && operation.body.isCreate !== true &&
   (!operation.body.expectedFingerprint || operation.body.expectedRevision === undefined);
  const unsafeLegacyDelete = operation.type === 'delete' &&
   (!operation.body.expectedDeleteFingerprint || operation.body.expectedRevision === undefined ||
    operation.body.expectedRevision === null || operation.body.expectedRevision === '');
  if (unsafeLegacyPayment || unsafeLegacyEdit || unsafeLegacyDelete) {
   operation.status = 'conflict';
   operation.conflictAt = Date.now();
   operation.conflictNotified = true;
   operation.lastError = unsafeLegacyDelete
    ? 'Exclusão antiga sem fotografia do lançamento; isolada para evitar apagar um registro incorreto.'
    : 'Operação antiga sem revisão de origem; isolada para evitar sobrescrita.';
   if (unsafeLegacyDelete) {
    locallyDeletedEntries.delete(String(operation.body.id));
    if (operation.previousItem) {
     try { await putLocalEntry(operation.previousItem); }
     catch (restoreError) { console.error('[IndexedDB] Falha ao restaurar exclusão antiga:', restoreError); }
    }
   }
   await putOutboxOperation(operation);
   continue;
  }
  if (operation.type === 'payment') {
   pendingPaymentChanges.set(String(operation.body.id), {
    pago: !!operation.body.pago,
    expectedPaid: operation.body.expectedPaid,
    expectedRevision: operation.body.expectedRevision,
    pagoEm: String(operation.body.pagoEm || '')
   });
  } else if (operation.type === 'delete') {
   locallyDeletedEntries.add(String(operation.body.id));
  } else if (operation.type === 'saveSchedule' || operation.type === 'deleteSchedule') {
   if (typeof window.applyQueuedScheduleOperation === 'function') window.applyQueuedScheduleOperation(operation);
  } else if (operation.type === 'save') {
   const item = { ...operation.body };
   delete item.action;
   delete item.uuid;
   delete item.expectedFingerprint;
   delete item.expectedRevision;
   delete item.isCreate;
   if (item.id && item.mes) locallySavedEntries.set(String(item.id), item);
  }
 }
 return operations;
}

/* Conflito/descarte: volta a linha em memória para a fotografia
   original na hora, sem esperar recarregar o mês da planilha. */
function restoreEntryInMemory(previousItem, fallbackId) {
 const id = String(previousItem?.id || fallbackId || '');
 if (!id) return;
 locallySavedEntries.delete(id);
 if (Array.isArray(entries)) {
  if (previousItem) {
   const restored = { ...previousItem };
   ['action', 'uuid', 'expectedFingerprint', 'expectedDeleteFingerprint', 'expectedRevision', 'isCreate']
    .forEach(field => delete restored[field]);
   const index = entries.findIndex(item => String(item.id) === id);
   if (index >= 0) entries[index] = restored;
   else if (typeof month === 'undefined' || restored.mes === month) entries.push(restored);
  } else {
   entries = entries.filter(item => String(item.id) !== id);
  }
 }
 if (typeof window !== 'undefined' && typeof window.__uiBridge?.notify === 'function') {
  window.__uiBridge.notify('load');
 }
}

/* Operação recusada/bloqueada não pode continuar sobreposta ao estado
   da planilha: sem restaurar, a linha editada (vencimento/revisão
   previstos) virava a fotografia da próxima tentativa e ela caía em
   conflito de novo — era o caso da ocorrência parcelada cuja
   programação recusava e a edição dependente ficava bloqueada. */
async function restoreRefusedOperation(operation) {
 if (!operation) return;
 const id = String(operation.body?.id || operation.body?.uuid || '');
 if (operation.type === 'saveSchedule' || operation.type === 'deleteSchedule') {
  if (typeof window !== 'undefined' &&
      typeof window.onScheduleOperationConflict === 'function') {
   window.onScheduleOperationConflict(operation);
  }
  return;
 }
 if (!id) return;
 const previous = operation.type === 'save' && operation.body?.isCreate === true
  ? null : operation.previousItem;
 if (operation.type === 'save') locallySavedEntries.delete(id);
 else if (operation.type === 'payment') pendingPaymentChanges.delete(id);
 else if (operation.type === 'delete') locallyDeletedEntries.delete(id);
 else return;
 restoreEntryInMemory(previous, id);
 try {
  if (previous) await putLocalEntry(previous);
  else await deleteLocalEntry(id);
 } catch (restoreError) {
  console.error('[IndexedDB] Falha ao restaurar estado anterior:', restoreError);
 }
}

async function syncOutboxUnlocked(options = {}) {
 if (navigator.onLine === false){void refreshSyncSignal();return { ok: false, sent: 0, reason: 'offline' };}
 setSyncSignal('syncing','Sincronizando…');
 return (async () => {
  let sent = 0;
  let failure = null;
  let conflicts = 0;
  let hadConflict = false;
  const operations = await getOutboxOperations();
  const pendingIds = new Set(operations.map(operation => operation.operationId));
  const pendingById = new Map(operations.map(operation => [operation.operationId, operation]));
  for (const snapshotOperation of operations) {
   /* Relê antes de enviar: edição feita durante a sincronização entra
      com o corpo final, e operação cancelada não é enviada. */
   const operation = await getOutboxOperation(snapshotOperation.operationId).catch(() => null);
   if (!operation) { pendingIds.delete(snapshotOperation.operationId); continue; }
   operation.body = normalizeOutboxBody(operation.type, operation.body);
   delete operation._serverConfirmed;
   pendingById.set(operation.operationId, operation);
   if (operation.status === 'conflict' || operation.status === 'failed') continue;
   /* Ordem da fila é dura: quem está em espera segura as seguintes. */
   if (operation.nextAttemptAt && operation.nextAttemptAt > Date.now()) break;

   const dependency = operation.dependencyId
    ? (await getOutboxOperation(operation.dependencyId).catch(() => null)) ||
      pendingById.get(operation.dependencyId)
    : null;
   if (dependency && (dependency.status === 'failed' || dependency.status === 'conflict')) {
    const dependencyBlocked = {
     ...operation,
     status: 'failed',
     failedAt: Date.now(),
     dependencyBlockedAt: Date.now(),
     failureCode: dependency.status === 'conflict' ? 'DEPENDENCY_CONFLICT' : 'DEPENDENCY_FAILED',
     failureNotified: true,
     lastError: dependency.status === 'conflict'
      ? 'Operação não enviada porque sua operação de origem está isolada por conflito.'
      : 'Operação não enviada porque sua operação de origem foi recusada pela planilha.',
     nextAttemptAt: 0
    };
    await putOutboxOperation(dependencyBlocked);
    pendingById.set(operation.operationId, dependencyBlocked);
    await restoreRefusedOperation(dependencyBlocked);
    notifyOutboxToast(
     'Uma operação ficou aguardando revisão em Ajustes > Dados, porque a operação da qual dependia não sincronizou.',
     true
    );
    continue;
   }
   if (operation.dependencyId && dependency) continue;
   outboxInFlightIds.add(operation.operationId);
   try {
    /* 'sending' persistido distingue pendente de enviada aguardando
       confirmação: se o app fechar no meio, ninguém cancela localmente;
       a fila reconcilia reenviando (idempotente) antes de excluir. */
    await putOutboxOperation({ ...operation, status: 'sending', sentAt: Date.now() });
    const response = await fetch(operation.url, {
     method: 'POST',
     headers: { 'Content-Type': 'text/plain;charset=utf-8' },
     body: JSON.stringify(operation.body)
    });
    if (!response.ok) {
     const error = new Error('HTTP ' + response.status);
     error.status = response.status;
     error.retryable = response.status >= 500;
     throw error;
    }
    const data = await response.json();
    if (data?.conflict === true || data?.code === 'CONFLICT') {
     const wasNotified = !!operation.conflictNotified;
     hadConflict = true;
     await putOutboxOperation({
      ...operation,
      status: 'conflict',
      conflictAt: Date.now(),
      conflictNotified: true,
      lastError: data.error || 'Registro alterado por outra pessoa.'
     });
     await restoreRefusedOperation(operation);
     pendingIds.add(operation.operationId);
     pendingById.set(operation.operationId, { ...operation, status: 'conflict' });
     conflicts++;
     if (!wasNotified) {
      notifyOutboxToast(
       operation.type === 'payment'
        ? 'A planilha recusou a alteração de pagamento: a versão guardada neste aparelho não bate com a atual. Confira em Ajustes > Dados.'
        : operation.type === 'delete'
         ? 'O lançamento mudou desde a solicitação de exclusão. Nada foi apagado; o registro foi restaurado para conferência.'
         : operation.type === 'saveSchedule' || operation.type === 'deleteSchedule'
         ? 'A programação mudou em outro aparelho. Sua alteração ficou para revisão em Ajustes > Dados.'
         : 'A planilha recusou a edição: a versão guardada neste aparelho não bate com a atual. Nada foi enviado; confira em Ajustes > Dados.',
       true
      );
     }
     continue;
    }
    const alreadyDeleted = operation.type === 'delete' && /não encontrado|not found/i.test(String(data?.error || data?.message || ''));
    if ((data?.ok === false || data?.success === false) && !alreadyDeleted) {
     const refusal = new Error(data.error || data.message || 'A planilha recusou a operação.');
     refusal.code = data.code || 'PERMANENT_REJECTION';
     throw refusal;
    }
    operation._serverConfirmed = true;
    const currentAfterSend = await getOutboxOperation(operation.operationId).catch(() => null);
    const changedDuringSend = currentAfterSend &&
     Number(currentAfterSend.version || 0) !== Number(operation.version || 0);
    if (changedDuringSend) {
     const newer = { ...currentAfterSend, attempts: 0, nextAttemptAt: 0, lastError: '' };
     delete newer.status;
     if (newer.type === 'saveSchedule') {
      newer.body = normalizeOutboxBody(newer.type, {
       ...newer.body,
       expectedRevision: Number(data?.schedule?.revision ??
        (Number(operation.body?.expectedRevision || 0) + 1))
      });
     }
     await putOutboxOperation(newer);
     pendingById.set(operation.operationId, newer);
    } else {
     await deleteOutboxOperation(operation.operationId);
     pendingIds.delete(operation.operationId);
     pendingById.delete(operation.operationId);
    }
    if (operation.type === 'payment') pendingPaymentChanges.delete(String(operation.body.id));
    if (operation.type === 'save') {
     locallySavedEntries.delete(String(operation.body.id || operation.body.uuid));
     try { await putLocalEntry({ ...operation.body, revision: Number(data?.revision ?? operation.body.expectedRevision ?? operation.body.revision ?? 0) }); } catch (error) { console.error('[IndexedDB] Falha ao confirmar lançamento local:', error); }
    }
    if (operation.type === 'delete') {
     locallyDeletedEntries.delete(String(operation.body.id));
     try { await deleteLocalEntry(operation.body.id); } catch (error) { console.error('[IndexedDB] Falha ao confirmar exclusão local:', error); }
    }
    if ((operation.type === 'saveSchedule' || operation.type === 'deleteSchedule') &&
        typeof window.onScheduleOperationSynced === 'function') {
     window.onScheduleOperationSynced(operation, data);
    }
    sent++;
   } catch (error) {
    const currentAfterError = await getOutboxOperation(operation.operationId).catch(() => null);
    const changedDuringSend = currentAfterError &&
     Number(currentAfterError.version || 0) !== Number(operation.version || 0);
    if (changedDuringSend && !isRetryableNetworkError(error)) {
     /* O corpo final já é outro (ex.: parcelas corrigido): não marca a
        versão nova como recusada por causa da antiga. */
     const newer = {
      ...currentAfterError,
      body: normalizeOutboxBody(currentAfterError.type, currentAfterError.body),
      attempts: 0, nextAttemptAt: 0, lastError: ''
     };
     delete newer.status;
     await putOutboxOperation(newer);
     pendingById.set(operation.operationId, newer);
     continue;
    }
    if (operation._serverConfirmed) {
     /* Servidor confirmou, falhou persistir aqui: continua pendente e
        reconcilia no retry idempotente, nunca vira recusa permanente. */
     failure = error;
     const attempts = Number(operation.attempts || 0) + 1;
     try {
      await putOutboxOperation({
       ...operation, status: 'sending', attempts,
       lastError: 'Confirmado na planilha, aguardando reconciliar neste aparelho.',
       nextAttemptAt: Date.now() + 1000
      });
     } catch (_) {}
     break;
    }
    if (isRetryableNetworkError(error)) {
     failure = error;
     const attempts = Number(operation.attempts || 0) + 1;
     await putOutboxOperation({
      ...(changedDuringSend ? currentAfterError : operation),
      attempts,
      lastError: error?.message || String(error),
      nextAttemptAt: Date.now() + Math.min(15 * 60 * 1000, 1000 * Math.pow(2, Math.min(attempts, 9)))
     });
     break;
    }

    // Recusas permanentes ficam preservadas para revisão, mas não entram
    // novamente no ciclo automático de sincronização.
    const failedOperation = {
     ...operation,
     status: 'failed',
     failedAt: Date.now(),
     failureCode: error?.status || error?.code || 'PERMANENT_REJECTION',
     failureNotified: true,
     lastError: error?.message || String(error),
     nextAttemptAt: 0
    };
    await putOutboxOperation(failedOperation);
    pendingById.set(operation.operationId, failedOperation);
    await restoreRefusedOperation(failedOperation);
    notifyOutboxToast(
     'Uma operação foi recusada e ficou para revisão em Ajustes > Dados: ' +
      (error?.message || 'erro permanente.'),
     true
    );
   } finally {
    outboxInFlightIds.delete(operation.operationId);
   }
  }
  if (options.reload !== false && (sent || hadConflict) &&
      typeof load === 'function' && api()) {
   await load();
  }
  void renderOutboxReview();
  const remaining = await getOutboxOperations();
  const activeRemaining = remaining.filter(operation =>
   operation.status !== 'conflict' && operation.status !== 'failed'
  );
  const isolatedConflicts = remaining.filter(operation => operation.status === 'conflict');
  const failedOperations = remaining.filter(operation => operation.status === 'failed');
  if (failure) {
   notifyOutboxToast('Não foi possível sincronizar alguns dados. Tentaremos novamente.', true);
  } else if (sent > 0 && activeRemaining.length === 0 && isolatedConflicts.length === 0 && failedOperations.length === 0) {
   outboxOfflineToastPending = false;
   notifyOutboxToast('Dados sincronizados com sucesso!');
  }
  if(isolatedConflicts.length)setSyncSignal('error','Conflito ao sincronizar');
  else if(failedOperations.length||failure)setSyncSignal(failure?'pending':'error',failure?'Pendente':'Erro ao sincronizar');
  else if(activeRemaining.length)setSyncSignal('pending','Pendente · '+activeRemaining.length);
  else if(lastReadFailed)setSyncSignal('error','Erro ao atualizar');
  else setSyncSignal('synced','Sincronizado');
  return {
   ok: !failure && activeRemaining.length === 0 && isolatedConflicts.length === 0 && failedOperations.length === 0,
   sent,
   hadConflict,
   pending: activeRemaining.length,
   conflicts: isolatedConflicts.length,
   failed: failedOperations.length,
   reason: failure ? 'retry_pending' : failedOperations.length ? 'failed' : isolatedConflicts.length ? 'conflict' : activeRemaining.length ? 'pending' : 'synced',
   error: failure?.message || ''
  };
 })();
}


const OUTBOX_LOCK_DB_NAME = 'gastos-outbox-sync-lock-v1';
const OUTBOX_LOCK_STORE_NAME = 'locks';
const OUTBOX_LOCK_KEY = 'sync';
const OUTBOX_LOCK_TTL = 120000;
let outboxLockDatabasePromise = null;

function openOutboxLockDatabase() {
 if (!('indexedDB' in window)) return Promise.resolve(null);
 if (outboxLockDatabasePromise) return outboxLockDatabasePromise;
 outboxLockDatabasePromise = new Promise((resolve, reject) => {
  const request = indexedDB.open(OUTBOX_LOCK_DB_NAME, 1);
  request.onupgradeneeded = () => {
   const db = request.result;
   if (!db.objectStoreNames.contains(OUTBOX_LOCK_STORE_NAME)) {
    db.createObjectStore(OUTBOX_LOCK_STORE_NAME, { keyPath: 'name' });
   }
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error || new Error('Não foi possível abrir o bloqueio de sincronização.'));
  request.onblocked = () => reject(new Error('O bloqueio de sincronização está aguardando outra aba.'));
 });
 return outboxLockDatabasePromise;
}

async function updateOutboxSyncLock(owner, acquire = false) {
 const db = await openOutboxLockDatabase();
 if (!db) return false;
 return new Promise((resolve, reject) => {
  const tx = db.transaction(OUTBOX_LOCK_STORE_NAME, 'readwrite');
  const store = tx.objectStore(OUTBOX_LOCK_STORE_NAME);
  const request = store.get(OUTBOX_LOCK_KEY);
  let acquired = false;
  request.onsuccess = () => {
   const current = request.result;
   const now = Date.now();
   if (acquire) {
    if (!current || current.expiresAt <= now || current.owner === owner) {
     store.put({ name: OUTBOX_LOCK_KEY, owner, expiresAt: now + OUTBOX_LOCK_TTL });
     acquired = true;
    }
   } else if (current?.owner === owner) {
    store.put({ name: OUTBOX_LOCK_KEY, owner, expiresAt: now + OUTBOX_LOCK_TTL });
    acquired = true;
   }
  };
  tx.oncomplete = () => resolve(acquired);
  tx.onerror = () => reject(tx.error || new Error('Falha ao atualizar o bloqueio de sincronização.'));
  tx.onabort = () => reject(tx.error || new Error('Atualização do bloqueio de sincronização cancelada.'));
 });
}

async function releaseOutboxSyncLock(owner) {
 const db = await openOutboxLockDatabase();
 if (!db) return;
 await new Promise((resolve, reject) => {
  const tx = db.transaction(OUTBOX_LOCK_STORE_NAME, 'readwrite');
  const store = tx.objectStore(OUTBOX_LOCK_STORE_NAME);
  const request = store.get(OUTBOX_LOCK_KEY);
  request.onsuccess = () => {
   if (request.result?.owner === owner) store.delete(OUTBOX_LOCK_KEY);
  };
  tx.oncomplete = resolve;
  tx.onerror = () => reject(tx.error || new Error('Falha ao liberar o bloqueio de sincronização.'));
  tx.onabort = () => reject(tx.error || new Error('Liberação do bloqueio de sincronização cancelada.'));
 });
}

/* Operação criada durante uma sincronização não espera o próximo ciclo de 30s. */
async function syncOutboxLoop(){
 let result;
 let totalSent = 0;
 let hadConflict = false;
 for(let i=0;i<5;i++){
  result=await syncOutboxUnlocked({ reload: false });
  totalSent += Number(result?.sent || 0);
  hadConflict = hadConflict || !!result?.hadConflict;
  if(navigator.onLine===false)break;
  const ops=await getOutboxOperations().catch(()=>[]);
  const firstActive=ops.find(o=>o.status!=='conflict'&&o.status!=='failed');
  const due=!!firstActive&&(!firstActive.nextAttemptAt||firstActive.nextAttemptAt<=Date.now());
  if(!due)break;
 }
 /* Um recarregamento só no fim da fila inteira, não a cada item/ciclo. */
 if ((totalSent || hadConflict) && typeof load === 'function' && api()) {
  await load();
 }
 if (result) result.sent = totalSent;
 void renderOutboxReview();
 return result;
}

async function syncOutbox() {
 if (outboxSyncPromise) return outboxSyncPromise;
 if (navigator.onLine === false) return { ok: false, sent: 0, reason: 'offline' };
 if (!navigator.locks?.request) {
  outboxSyncPromise = (async () => {
   const owner = createEntryUuid();
   let acquired = false;
   let heartbeat = null;
   try {
    acquired = await updateOutboxSyncLock(owner, true);
    if (!acquired) return { ok: true, sent: 0, reason: 'already_running' };
    heartbeat = setInterval(() => {
     void updateOutboxSyncLock(owner).catch(error =>
      console.error('[Outbox] Falha ao renovar o bloqueio entre abas:', error)
     );
    }, 15000);
    return await syncOutboxLoop();
   } finally {
    if (heartbeat) clearInterval(heartbeat);
    if (acquired) {
     try { await releaseOutboxSyncLock(owner); }
     catch (error) { console.error('[Outbox] Falha ao liberar o bloqueio entre abas:', error); }
    }
    outboxSyncPromise = null;
   }
  })();
  return outboxSyncPromise;
 }
 outboxSyncPromise = navigator.locks.request(
  'gastos-offline-outbox-sync',
  { mode: 'exclusive', ifAvailable: true },
  lock => lock ? syncOutboxLoop() : ({
   ok: true, sent: 0, reason: 'already_running'
  })
 ).finally(() => { outboxSyncPromise = null; });
 return outboxSyncPromise;
}


/* ===== Revisão de operações recusadas (Ajustes > Dados) ===== */
function outboxOperationTitle(operation) {
 const body = operation.body || {};
 const schedule = body.schedule || {};
 const previous = operation.previousItem || {};
 const rawDescription = schedule.descricao ||
  (typeof decodeCategory === 'function' && (body.categoria || previous.categoria)
   ? decodeCategory(body.categoria || previous.categoria).description : '') ||
  body.descricao || previous.descricao || body.file?.name || '';
 const description = String(rawDescription || '').trim();
 const monthKey = body.mes || previous.mes || schedule.mesInicial || '';
 const monthText = monthKey && typeof monthLabel === 'function'
  ? ' · ' + monthLabel(monthKey) : '';
 const value = Number(body.valor ?? previous.valor ?? schedule.valor);
 const valueText = Number.isFinite(value) && value > 0 && typeof money === 'function'
  ? ' · ' + money(value) : '';
 const labels = {
  save: 'Salvar lançamento',
  delete: 'Excluir lançamento',
  payment: 'Alterar pagamento',
  saveSchedule: schedule.kind === 'parcela' ? 'Salvar parcelado' : 'Salvar repetição mensal',
  deleteSchedule: 'Excluir programação',
  uploadDocument: 'Enviar anexo'
 };
 return (labels[operation.type] || 'Operação offline') +
  (description ? ': ' + description : '') + monthText + valueText;
}
function outboxOperationReason(operation) {
 const reason = String(operation.lastError || '').trim();
 if (operation.failureCode === 'FOLDER_UNAVAILABLE') {
  return (reason || 'A pasta escolhida para o anexo não está mais disponível.') +
   ' Escolha outra pasta no lançamento e tente de novo; o arquivo continua preservado aqui.';
 }
 if (/parcelas inv/i.test(reason)) {
  return 'A planilha recusou por um desencontro já corrigido no app ' +
   '(parcelas da repetição mensal). Tentar de novo é seguro e não duplica.';
 }
 if (operation.failureCode === 'DEPENDENCY_FAILED' ||
     operation.failureCode === 'DEPENDENCY_CONFLICT') {
  return 'Não foi enviada porque a operação da qual ela depende foi recusada. ' +
   'Tentar de novo reenvia as duas na ordem certa.';
 }
 if (operation.status === 'conflict') {
  const honest = /alterado por outra pessoa|edição offline|alteração offline/i.test(reason)
   ? 'A versão guardada neste aparelho não bate com a que está na planilha, então a edição não foi enviada. Descartar volta o lançamento ao que está na planilha; aí é só editar de novo.'
   : (reason || 'O registro mudou em outro aparelho.');
  return honest + ' Tentar de novo só envia se a planilha aceitar a revisão atual.';
 }
 return reason || 'A planilha recusou esta operação.';
}
async function renderOutboxReview() {
 const panel = typeof document !== 'undefined'
  ? document.getElementById('outboxReviewPanel') : null;
 if (!panel) return;
 let operations = [];
 try { operations = await getOutboxOperations(); } catch (_) {
  panel.hidden = false;
  const listEl = document.getElementById('outboxReviewList');
  if (listEl) listEl.textContent = 'Não consegui ler a fila offline neste aparelho. Nada foi descartado.';
  return;
 }
 const review = operations.filter(o => o.status === 'failed' || o.status === 'conflict');
 const list = document.getElementById('outboxReviewList');
 const count = document.getElementById('outboxReviewCount');
 panel.hidden = review.length === 0;
 if (count) count.textContent = review.length ? String(review.length) : '';
 if (!list) return;
 list.replaceChildren();
 for (const operation of review) {
  const row = document.createElement('div');
  row.className = 'outbox-review-row';
  const main = document.createElement('div');
  main.className = 'set-main';
  const title = document.createElement('div');
  title.className = 'set-name';
  title.textContent = outboxOperationTitle(operation);
  const reason = document.createElement('div');
  reason.className = 'set-desc';
  reason.textContent = outboxOperationReason(operation);
  main.append(title, reason);
  const actions = document.createElement('div');
  actions.className = 'outbox-review-actions';
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'mini-btn solid';
  retry.textContent = 'Tentar de novo';
  retry.dataset.outboxRetry = operation.operationId;
  const discard = document.createElement('button');
  discard.type = 'button';
  discard.className = 'mini-btn danger';
  discard.textContent = 'Descartar';
  discard.dataset.outboxDiscard = operation.operationId;
  actions.append(retry, discard);
  row.append(main, actions);
  list.appendChild(row);
 }
 if (!panel.dataset.bound) {
  panel.dataset.bound = '1';
  panel.addEventListener('click', event => {
   const retryBtn = event.target.closest('[data-outbox-retry]');
   const discardBtn = event.target.closest('[data-outbox-discard]');
   if (retryBtn) void retryOutboxOperation(retryBtn.dataset.outboxRetry);
   if (discardBtn) void discardOutboxOperation(discardBtn.dataset.outboxDiscard);
  });
 }
}
function outboxDependents(operations, operationId) {
 const result = [];
 const queue = [operationId];
 const seen = new Set(queue);
 while (queue.length) {
  const current = queue.shift();
  for (const operation of operations) {
   if (operation.dependencyId === current && !seen.has(operation.operationId)) {
    seen.add(operation.operationId);
    result.push(operation);
    queue.push(operation.operationId);
   }
  }
 }
 return result;
}
async function retryOutboxOperation(operationId) {
 const operations = await getOutboxOperations();
 const operation = operations.find(o => o.operationId === operationId);
 if (!operation) { void renderOutboxReview(); return; }
 /* REPARADOR LEGADO (remover quando não houver operação antiga presa):
    criação de programação recusada pelo desencontro parcelas:0, já
    excluída localmente. Não reenvia (ressuscitaria o teste): confirma no
    servidor e localmente; ausente nos dois, descarta a operação presa.
    Presente no servidor, enfileira a exclusão com a revisão real. */
 if (operation.type === 'saveSchedule' && operation.status === 'failed' &&
     Number(operation.body?.expectedRevision || 0) === 0 &&
     window.__scheduleStore && navigator.onLine !== false) {
  const scheduleId = scheduleIdOfOperation(operation);
  const local = window.__scheduleStore.getSchedule(scheduleId);
  if (!local || local._pendingDelete) {
   const listed = await window.__scheduleStore.list().catch(() => null);
   if (listed?.ok) {
    const server = (listed.schedules || []).find(s => s.id === scheduleId);
    await deleteOutboxOperation(operation.operationId);
    if (server) {
     await enqueueOutbox('deleteSchedule', operation.url,
      { action: 'deleteSchedule', id: scheduleId, expectedRevision: server.revision });
    }
    notifyOutboxToast('Operação antiga resolvida, sem duplicar nem ressuscitar.');
    void renderOutboxReview();
    void refreshSyncSignal();
    return;
   }
  }
 }
 /* Dependentes recusados por dependência voltam junto, na ordem. */
 const toRetry = [operation, ...outboxDependents(operations, operationId)
  .filter(o => o.status === 'failed' || o.status === 'conflict')];
 for (const op of toRetry) {
  let retryBody = normalizeOutboxBody(op.type, op.body);
  /* Anexo recusado por pasta: o retry usa a pasta escolhida agora no
     aparelho (Trocar no lançamento), não a que sumiu. */
  if (op.type === 'uploadDocument' && op.failureCode === 'FOLDER_UNAVAILABLE' &&
      typeof attachmentFolderChoice === 'function') {
   const choice = attachmentFolderChoice();
   retryBody = { ...retryBody };
   delete retryBody.folderId;
   delete retryBody.folderMode;
   if (choice.mode === 'folder') retryBody.folderId = choice.folderId;
   else {
    retryBody.folderMode = 'month';
    retryBody.folderMonth = retryBody.folderMonth ||
     (typeof month !== 'undefined' ? month : '');
   }
  }
  const reset = {
   ...op,
   body: retryBody,
   attempts: 0,
   nextAttemptAt: 0,
   lastError: '',
   updatedAt: Date.now(),
   version: Number(op.version || 0) + 1
  };
  delete reset.status;
  delete reset.failedAt;
  delete reset.conflictAt;
  delete reset.failureCode;
  delete reset.failureNotified;
  delete reset.conflictNotified;
  delete reset.dependencyBlockedAt;
  await putOutboxOperation(reset);
  if (isScheduleOperation(reset) &&
      typeof window.applyQueuedScheduleOperation === 'function') {
   window.applyQueuedScheduleOperation(reset);
  } else if (reset.type === 'delete') {
   locallyDeletedEntries.add(String(reset.body.id));
  } else if (reset.type === 'save' && reset.body.id && reset.body.mes) {
   const item = { ...reset.body };
   ['action', 'uuid', 'expectedFingerprint', 'expectedRevision', 'isCreate']
    .forEach(key => delete item[key]);
   locallySavedEntries.set(String(item.id), item);
  }
 }
 notifyOutboxToast('Tentando de novo, na ordem certa…');
 void renderOutboxReview();
 void refreshSyncSignal();
 const result = await syncOutbox();
 void renderOutboxReview();
 if (result?.ok) notifyOutboxToast('Operação sincronizada. Nada foi duplicado.');
 else if (navigator.onLine === false) {
  notifyOutboxToast('Sem internet. A operação continua guardada para sincronizar depois.', true);
 }
}
async function discardOutboxOperation(operationId) {
 const operations = await getOutboxOperations();
 const operation = operations.find(o => o.operationId === operationId);
 if (!operation) { void renderOutboxReview(); return; }
 const dependents = outboxDependents(operations, operationId);
 const message = 'Descartar "' + outboxOperationTitle(operation) + '"?\n\n' +
  'Ela não será enviada à planilha.' +
  (dependents.length
   ? ' As ' + dependents.length + ' operação(ões) que dependem dela também serão descartadas.'
   : '') +
  '\n\nO que já está na planilha não é apagado por este descarte.';
 const confirmed = typeof appConfirm === 'function'
  ? await appConfirm(message)
  : window.confirm(message);
 if (!confirmed) return;
 for (const op of [operation, ...dependents]) {
  await deleteOutboxOperation(op.operationId);
  if (isScheduleOperation(op) &&
      typeof window.onScheduleOperationDiscarded === 'function') {
   window.onScheduleOperationDiscarded(op);
  } else if (op.type === 'save') {
   await restoreRefusedOperation(op);
  } else if (op.type === 'delete') {
   locallyDeletedEntries.delete(String(op.body.id));
   if (op.previousItem) {
    try { await putLocalEntry(op.previousItem); } catch (_) {}
    locallySavedEntries.set(String(op.previousItem.id), op.previousItem);
   }
  } else if (op.type === 'payment') {
   pendingPaymentChanges.delete(String(op.body.id));
   if (op.previousItem) {
    try { await putLocalEntry(op.previousItem); } catch (_) {}
   }
  }
 }
 notifyOutboxToast('Operação descartada. Nada foi enviado à planilha.');
 void renderOutboxReview();
 void refreshSyncSignal();
 if (typeof load === 'function' && api()) void load();
}

async function initDataServiceOutbox() {
 try {
  const operations = await hydrateOutboxState();
  const conflicts = operations.filter(operation => operation.status === 'conflict').length;
  const failed = operations.filter(operation => operation.status === 'failed').length;
  void renderOutboxReview();
  if ((conflicts || failed) && !outboxReviewToastShown) {
   outboxReviewToastShown = true;
   notifyOutboxToast(
    (conflicts + failed) + ' operação(ões) aguardando revisão em Ajustes > Dados. ' +
    'Lá dá para tentar de novo ou descartar, sem duplicar.'
   );
  }
  if (navigator.onLine !== false) await syncOutbox();
  await refreshSyncSignal();
 } catch (error) {
  console.error('[Outbox] Não foi possível inicializar a fila:', error);
 }
}

updateOfflineIndicator();
window.addEventListener('online', async () => {
 updateOfflineIndicator();
 try {
  const pending = await getOutboxOperations();
  if(!pending.length){await refreshSyncSignal();return;}
  notifyOutboxToast('Conexão restabelecida. Sincronizando dados...');
  await syncOutbox();
 } catch (error) {
  console.error('[Outbox] Falha ao iniciar a sincronização:', error);
  notifyOutboxToast('Não foi possível sincronizar alguns dados. Tentaremos novamente.', true);
 }
});
window.addEventListener('offline',()=>{updateOfflineIndicator();void refreshSyncSignal();});
window.addEventListener('pageshow', () => {
 updateOfflineIndicator();
 if (navigator.onLine !== false) void syncOutbox();
});
window.addEventListener('visibilitychange', () => {
 updateOfflineIndicator();
 if (!document.hidden && navigator.onLine !== false) void syncOutbox();
});
setInterval(() => {
 if (navigator.onLine !== false) void syncOutbox();
}, 30000);


function api() {
 const inputVal = typeof $ === 'function' && $('apiUrl') ? $('apiUrl').value : '';
 const baseUrl = typeof stored === 'string' ? stored : '';
 return String(inputVal || baseUrl || '').trim();
}

function getRequestUrl(urlOverride) {
 return String(urlOverride ?? api() ?? '').trim();
}

function buildStateEndpoint(baseUrl, targetMonth) {
 const sep = baseUrl.includes('?') ? '&' : '?';
 return baseUrl + sep + 'action=state&month=' + encodeURIComponent(targetMonth) + '&_=' + Date.now();
}

const MONTH_READ_TIMEOUT_MS = 15000;
const MONTH_READ_ATTEMPTS = 3;
const MONTH_READ_RETRY_WAITS_MS = [1500, 4000];

function shortReadError(result) {
 if (!result || result.ok) return '';
 if (result.code === 'TIMEOUT') return 'tempo esgotado esperando a planilha';
 if (result.code === 'HTTP_ERROR') return 'a planilha respondeu com erro HTTP ' + (result.status || '');
 if (result.code === 'NETWORK_ERROR') {
  const detail = String(result.error || '').trim();
  return detail ? 'a planilha não respondeu (' + detail.slice(0, 60) + ')' : 'a planilha não respondeu';
 }
 const detail = String(result.error || '').trim();
 return detail ? detail.slice(0, 80) : 'resposta inesperada da planilha';
}

function isTransientReadFailure(result) {
 if (!result || result.ok) return false;
 if (result.code === 'NETWORK_ERROR' || result.code === 'TIMEOUT') return true;
 return result.code === 'HTTP_ERROR' && (result.status === 429 || result.status >= 500);
}

/* Leitura do mês com retry: só falha temporária tenta de novo, com espera
   crescente. Erro definitivo (URL, resposta inválida, erro do script) não
   repete, para não martelar o Apps Script à toa. */
async function fetchMonthEntriesWithRetry(targetMonth, urlOverride) {
 let result = null;
 for (let attempt = 1; attempt <= MONTH_READ_ATTEMPTS; attempt++) {
  result = await fetchMonthEntriesRaw(targetMonth, urlOverride);
  if (result.ok || !isTransientReadFailure(result)) return result;
  if (navigator.onLine === false) return result;
  const wait = MONTH_READ_RETRY_WAITS_MS[attempt - 1];
  if (wait) await new Promise(resolve => setTimeout(resolve, wait));
 }
 return result;
}

async function fetchMonthEntriesRaw(targetMonth, urlOverride) {
 const url = getRequestUrl(urlOverride);
 if (!url) {
  return { ok: false, code: 'NO_URL', error: 'URL da planilha não configurada.' };
 }
 const controller = typeof AbortController === 'function' ? new AbortController() : null;
 const timer = controller ? setTimeout(() => controller.abort(), MONTH_READ_TIMEOUT_MS) : null;
 try {
  const response = await fetch(buildStateEndpoint(url, targetMonth), { cache: 'no-store', signal: controller ? controller.signal : undefined });
  if (!response.ok) {
   return { ok: false, code: 'HTTP_ERROR', status: response.status, error: 'A planilha respondeu com erro HTTP ' + response.status };
  }
  const data = await response.json();
  if (data?.ok === false || data?.success === false) {
   return { ok: false, code: 'API_ERROR', error: data.error || data.message || 'Não foi possível carregar os lançamentos', data };
  }
  const rows = typeof extractEntries === 'function' ? extractEntries(data) : null;
  if (!Array.isArray(rows)) {
   return { ok: false, code: 'INVALID_PAYLOAD', error: 'A resposta do Apps Script não trouxe a lista de lançamentos.', data };
  }
  const normalizedRows = typeof normalizeEntry === 'function' ? rows.map(normalizeEntry) : rows.slice();
  return { ok: true, month: targetMonth, rows: normalizedRows, raw: data };
 } catch (error) {
  if (error?.name === 'AbortError') {
   return { ok: false, code: 'TIMEOUT', error: 'Tempo esgotado esperando a planilha responder.', cause: error };
  }
  return { ok: false, code: 'NETWORK_ERROR', error: error?.message || String(error), cause: error };
 } finally {
  if (timer) clearTimeout(timer);
 }
}

async function dataServiceLoad(targetMonth, onCached) {
 const requestedMonth = targetMonth;
 try { await hydrateOutboxState(); } catch (error) {
  console.error('[Outbox] Falha ao restaurar operações pendentes:', error);
 }
 let cached = null;
 try {
  cached = await readMonthlyCache(requestedMonth);
  if (!cached) {
   const localRows = await readLocalMonthEntries(requestedMonth);
   if (localRows.length) cached = { month: requestedMonth, rows: localRows, exists: true, hasBudget: false, savedAt: 0, localDatabase: true };
  }
 } catch (error) {
  console.error('[Cache] Não foi possível ler os dados locais:', error);
 }

 if (cached) {
  const cachedRows = mergeLocallySavedEntries(
   Array.isArray(cached.rows) ? cached.rows.slice() : [],
   requestedMonth
  );
  try {
   const localRows = await readLocalMonthEntries(requestedMonth);
   localRows.forEach(localItem => {
    const index = cachedRows.findIndex(row => String(row.id) === String(localItem.id));
    if (index >= 0) cachedRows[index] = localItem;
    else cachedRows.push(localItem);
   });
  } catch (error) {
   console.error('[IndexedDB] Não foi possível priorizar a base local:', error);
  }
  applyPendingPaymentChanges(cachedRows);
  const cachedResult = {
   ok: true, offline: navigator.onLine === false, cached: true,
   month: requestedMonth, rows: cachedRows, exists: cached.exists !== false,
   hasBudget: !!cached.hasBudget, budget: cached.budget, syncedAt: cached.savedAt ? new Date(cached.savedAt) : null
  };
  if (typeof onCached === 'function') onCached(cachedResult);
  if (navigator.onLine === false) return cachedResult;
 }

 const url = api();
 if (!url) {
  lastReadFailed = true;
  if (cached) return {
   ok: true, offline: navigator.onLine === false, cached: true, reason: 'missing_url', month: requestedMonth,
   rows: mergeLocallySavedEntries(Array.isArray(cached.rows) ? cached.rows.slice() : [], requestedMonth),
   exists: cached.exists !== false, hasBudget: !!cached.hasBudget, budget: cached.budget,
   syncedAt: cached.savedAt ? new Date(cached.savedAt) : null
  };
  return { ok: false, reason: 'missing_url', offline: navigator.onLine === false, month: requestedMonth, rows: [], error: 'URL da planilha não configurada.' };
 }
 const result = await fetchMonthEntriesWithRetry(requestedMonth, url);
 if (!result.ok) {
  lastReadFailed = true;
  lastReadError = shortReadError(result);
  const reallyOffline = navigator.onLine === false;
  if (result.code === 'NETWORK_ERROR') {
   const memoryRows = cached?.rows?.slice() ||
    (Array.isArray(entries) ? entries.filter(row => row.mes === requestedMonth) : []);
   const offlineRows = mergeLocallySavedEntries(memoryRows, requestedMonth);
   applyPendingPaymentChanges(offlineRows);
   return {
    ok: true, offline: reallyOffline, updateFailed: !reallyOffline, cached: !!cached, month: requestedMonth, rows: offlineRows,
    exists: cached ? cached.exists !== false : offlineRows.length > 0,
    hasBudget: !!cached?.hasBudget, budget: cached?.budget,
    syncedAt: cached?.savedAt ? new Date(cached.savedAt) : null,
    error: result.error, errorReason: lastReadError
   };
  }
  if (cached) return {
   ok: true, offline: reallyOffline, updateFailed: !reallyOffline, cached: true, month: requestedMonth,
   rows: mergeLocallySavedEntries(Array.isArray(cached.rows) ? cached.rows.slice() : [], requestedMonth),
   exists: cached.exists !== false, hasBudget: !!cached.hasBudget, budget: cached.budget,
   syncedAt: cached.savedAt ? new Date(cached.savedAt) : null, error: result.error, errorReason: lastReadError
  };
  return { ok: false, reason: 'request_failed', offline: reallyOffline, updateFailed: !reallyOffline, month: requestedMonth, rows: [], error: result.error, errorReason: lastReadError, status: result.status };
 }
 const d = result.raw;
 const hasBudget = !!(d && Object.prototype.hasOwnProperty.call(d, 'budget'));
 const budget = hasBudget ? Math.max(0, Number(d.budget) || 0) : undefined;
 const freshRows = mergeLocallySavedEntries(result.rows.slice(), requestedMonth);
 applyPendingPaymentChanges(freshRows);
 lastReadFailed = false;
 lastReadError = '';
 const loaded = {
  ok: true, month: requestedMonth, rows: freshRows,
  exists: d?.exists !== false, hasBudget, budget, syncedAt: new Date()
 };
 try {
  await writeMonthlyCache(requestedMonth, loaded);
 } catch (error) {
  console.error('[Cache] Não foi possível persistir os dados da planilha:', error);
 }
 return loaded;
}

function applyPendingPaymentChanges(rows) {
 if (!Array.isArray(rows)) return;
 pendingPaymentChanges.forEach((state, id) => {
  const item = rows.find(x => String(x.id) === String(id));
  if (!item) return;
  item.pago = !!(state && typeof state === 'object' ? state.pago : state);
  if (state && typeof state === 'object') item.pagoEm = item.pago ? String(state.pagoEm || item.pagoEm || '') : '';
  if (state && typeof state === 'object' && state.expectedRevision !== undefined) {
   item.revision = Number(state.expectedRevision) + 1;
  }
 });
}

function mergeLocallySavedEntries(rows, targetMonth) {
 const merged = rows.filter(row => !locallyDeletedEntries.has(String(row.id)));
 locallySavedEntries.forEach((item, key) => {
  if (locallyDeletedEntries.has(String(key)) || item.mes !== targetMonth) return;
  const index = merged.findIndex(row => String(row.id) === String(item.id));
  if (index >= 0) {
   merged[index] = item;
  } else {
   merged.push(item);
  }
 });
 return merged;
}

function clearLocallySavedEntries(targetMonth) {
 locallySavedEntries.forEach((item, key) => {
  if (item.mes === targetMonth) locallySavedEntries.delete(key);
 });
}

async function queuePaymentChange(id, pago, expectedPaid, expectedRevision, pagoEm) {
 const key = String(id);
 const previous = pendingPaymentChanges.get(key);
 const expected = previous && typeof previous === 'object' ? previous.expectedPaid : expectedPaid;
 const revision = previous && typeof previous === 'object'
  ? previous.expectedRevision
  : Math.max(0, Number(expectedRevision) || 0);
 const state = {
  pago: !!pago, expectedPaid: expected, expectedRevision: revision,
  pagoEm: pago ? String(pagoEm || new Date().toISOString()) : ''
 };
 const currentEntry = Array.isArray(entries) ? entries.find(item => String(item.id) === key) : null;
 const previousItem = currentEntry ? { ...currentEntry } : null;
 const localPaymentEntry = currentEntry
  ? { ...currentEntry, pago: !!pago, pagoEm: state.pagoEm, revision: revision + 1 }
  : null;
 const url = api();
 if (!url) {
  if (localPaymentEntry) await putLocalEntry(localPaymentEntry);
  pendingPaymentChanges.set(key, state);
  if (currentEntry) Object.assign(currentEntry, localPaymentEntry);
  schedulePaymentSync();
  return;
 }
 try {
  const dependency = locallySavedEntries.has(key) ? 'save:' + key : '';
  const paymentBody = {
   action: 'togglePaid', id: key, pago: !!pago, pagoEm: state.pagoEm,
   ...(expected !== undefined ? { expectedPaid: !!expected } : {}),
   expectedRevision: revision
  };
  const paymentOperation = {
   operationId: operationIdFor('payment', paymentBody), type: 'payment', url,
   body: paymentBody, dependencyId: dependency, previousItem,
   createdAt: Date.now(), attempts: 0, nextAttemptAt: 0, lastError: ''
  };
  paymentQueueWritePromise = paymentQueueWritePromise.then(() =>
   commitLocalOperation(paymentOperation, localPaymentEntry)
  );
  await paymentQueueWritePromise;
  pendingPaymentChanges.set(key, state);
  if (currentEntry && localPaymentEntry) Object.assign(currentEntry, localPaymentEntry);
 } catch (error) {
  paymentQueueWritePromise = Promise.resolve();
  pendingPaymentChanges.delete(key);
  if (typeof window.__uiBridge?.notify === 'function') window.__uiBridge.notify('load');
  if (typeof toast === 'function') toast('Não foi possível guardar a alteração de pagamento neste aparelho.', true);
  throw new Error('Não foi possível guardar o pagamento neste aparelho: ' + error.message);
 }
 setSyncSignal(navigator.onLine===false?'pending':'syncing',navigator.onLine===false?'Pendente':'Sincronizando…');
 schedulePaymentSync();
}
function schedulePaymentSync() {
 if (paymentSyncTimer) clearTimeout(paymentSyncTimer);
 paymentSyncTimer = setTimeout(() => {
  paymentSyncTimer = null;
  if (typeof flushPaymentChanges === 'function') {
   void flushPaymentChanges();
  }
 }, PAYMENT_SYNC_DELAY);
}

async function runFlushPaymentChanges() {
 await paymentQueueWritePromise;
 while (paymentSyncInFlight || writeInFlight) await new Promise(resolve => setTimeout(resolve, 50));
 if (!pendingPaymentChanges.size) return { ok: true, reason: 'empty', sent: 0, total: 0, needsReload: false };
 const total = pendingPaymentChanges.size;
 paymentSyncInFlight = true;
 writeInFlight = true;
 try {
  // queuePaymentChange já persiste cada pagamento; a sincronização central
  // é a única responsável por enviar e classificar conflitos.
  const result = await syncOutbox();
  const conflicts = result.conflicts || 0;
  return {
   // A operação já está persistida na Outbox; falha de rede não deve bloquear
   // outras ações locais. Um conflito real, porém, precisa ser resolvido.
   ok: conflicts === 0,
   reason: result.reason,
   sent: result.sent || 0,
   queued: result.reason === 'offline' || result.pending > 0 || !!result.error,
   conflicts,
   total,
   error: result.error || '',
   needsReload: false
  };
 } finally {
  paymentSyncInFlight = false;
  writeInFlight = false;
 }
}

async function dataServicePost(payload) {
 const url = api();
 if (!url) return { ok: false, reason: 'missing_url', error: 'Configure a conexão com a planilha primeiro.', data: null };
 writeInFlight = true;
 try {
  const item = payload?.item;
  let isCreate = false;
  if (payload?.action === 'save' && item) {
   isCreate = !item.id;
   if (!item.id) item.id = createEntryUuid();
   item.uuid = item.id;
  }
  const body = item ? { ...payload, ...item, ...(item.uuid ? { uuid: item.uuid } : {}), ...(payload?.action === 'save' ? { isCreate } : {}) } : payload;
  const type = body?.action === 'save' ? 'save' : body?.action === 'uploadDocument' ? 'uploadDocument' : '';
  if (!type) {
   const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(body)
   });
   if (!response.ok) return { ok: false, reason: 'request_failed', error: 'A planilha respondeu com erro HTTP ' + response.status, data: null };
   const data = await response.json();
   if (data?.ok === false || data?.success === false) return { ok: false, reason: 'request_failed', error: data.error || data.message || 'Falha ao salvar', data };
   return { ok: true, reason: 'saved', error: '', data };
  }
  const dependency = type === 'uploadDocument' && body.entryId ? 'save:' + body.entryId : '';
  const result = await requestWithOutbox(url, body, type, dependency);
  if (!result.ok) return { ok: false, reason: 'request_failed', error: result.error?.message || String(result.error), data: null };
  if (type === 'save' && item) {
   item.revision = Number(result.data?.revision ?? (result.queued ? 1 : item.revision)) || 0;
  }
  return { ok: true, reason: result.queued ? 'queued' : 'saved', queued: result.queued, error: '', data: result.data };
 } finally {
  writeInFlight = false;
 }
}

async function sendRawSave(item, expectedSnapshot) {
 const url = api();
 if (!url) throw new Error('URL da planilha não configurada.');
 if (!item.id) item.id = createEntryUuid();
 item.uuid = item.id;
 const snapshot = expectedSnapshot || (
  typeof editingSnapshot !== 'undefined' &&
  String(editingSnapshot?.id) === String(item.id) ? editingSnapshot : null
 );
 // UI otimista já atribui UUID à criação; quem distingue criar/editar é o snapshot.
 const isCreate = !snapshot;
 const expectedFingerprint = snapshot && typeof entryFingerprint === 'function'
  ? entryFingerprint(snapshot)
  : undefined;
 const expectedRevision = snapshot ? Math.max(0, Number(snapshot.revision) || 0) : undefined;
 const body = {
  action: 'save', ...item, uuid: item.id, isCreate,
  ...(expectedFingerprint ? { expectedFingerprint } : {}),
  ...(expectedRevision !== undefined ? { expectedRevision } : {})
 };
 const result = await requestWithOutbox(url, body, 'save', '', snapshot ? { ...snapshot } : null);
 if (!result.ok) {
  const label = typeof monthLabel === 'function' ? monthLabel(item.mes) : item.mes;
  throw new Error(result.error?.message || ('Falha ao salvar ' + label + '.'));
 }
 if (result.data?.id && result.data.id !== item.id) item.id = result.data.id;
 try { await putLocalEntry(item); } catch (error) { throw new Error('Alteração enviada, mas não foi possível atualizar a base local: ' + error.message); }
 item.revision = Number(result.data?.revision ?? (result.queued ? (isCreate ? 1 : expectedRevision + 1) : item.revision)) || 0;
 return result.data;
}

async function sendRawDocumentUpload(payload) {
 const url = api();
 if (!url) throw new Error('URL da planilha não configurada.');
 const body = { action: 'uploadDocument', ...payload };
 body.documentId = body.documentId || createEntryUuid();
 const dependency = body.entryId ? 'save:' + body.entryId : '';
 const result = await requestWithOutbox(url, body, 'uploadDocument', dependency);
 if (!result.ok) throw new Error(result.error?.message || 'Não foi possível enviar o anexo.');
 return result.data;
}

async function sendRawDelete(itemOrId, options = {}) {
 const url = api();
 if (!url) throw new Error('URL da planilha não configurada.');
 const suppliedItem = itemOrId && typeof itemOrId === 'object' ? itemOrId : null;
 const key = String(suppliedItem?.id ?? itemOrId ?? '');
 if (!key) throw new Error('Não foi possível identificar o lançamento para excluir.');

 const existing = await getOutboxOperations();
 const pendingSave = existing.find(operation =>
  operation.type === 'save' &&
  operation.status !== 'conflict' &&
  operation.status !== 'failed' &&
  String(operation.body.id || operation.body.uuid) === key
 );
 const snapshot = pendingSave?.body ||
  suppliedItem ||
  locallySavedEntries.get(key) ||
  (Array.isArray(entries) ? entries.find(item => String(item.id) === key) : null);
 if (!snapshot || typeof entryDeleteFingerprint !== 'function') {
  throw new Error('Não foi possível confirmar os dados originais deste lançamento. Atualize a lista antes de excluir.');
 }

 const expectedRevision = pendingSave
  ? (pendingSave.body.isCreate === true ? 1 : Number(pendingSave.body.expectedRevision ?? pendingSave.body.revision ?? 0) + 1)
  : Math.max(0, Number(snapshot.revision) || 0);
 const body = {
  action: 'delete',
  id: key,
  expectedDeleteFingerprint: entryDeleteFingerprint(snapshot),
  expectedRevision
 };
 const operationId = operationIdFor('delete', { id: key });
 const hasPendingSave = !!pendingSave;
 const previousItem = { ...snapshot, revision: expectedRevision };
 ['action', 'uuid', 'expectedFingerprint', 'expectedDeleteFingerprint', 'expectedRevision', 'isCreate'].forEach(field => delete previousItem[field]);

 locallyDeletedEntries.add(key);
 if (Array.isArray(entries)) entries = entries.filter(item => String(item.id) !== key);
 try {
  await commitLocalOperation({
   operationId,
   type: 'delete',
   url,
   body,
   dependencyId: hasPendingSave ? pendingSave.operationId : '',
   previousItem,
   createdAt: Date.now(), attempts: 0,
   nextAttemptAt: options.undoWindowMs ? Date.now() + options.undoWindowMs : 0,
   lastError: ''
  }, null, key);
 } catch (error) {
  locallyDeletedEntries.delete(key);
  throw new Error('Não foi possível registrar a exclusão neste aparelho: ' + error.message);
 }
 if (typeof window.__uiBridge?.notify === 'function') window.__uiBridge.notify('load');
 if (navigator.onLine === false){notifyOutboxQueued('delete');void refreshSyncSignal();}
 else if(options.undoWindowMs){setSyncSignal('pending','Pendente');setTimeout(()=>{void syncOutbox();},options.undoWindowMs+50);}
 else {setSyncSignal('syncing','Sincronizando…');void syncOutbox();}
 return { ok: true, queued: true, id: key };
}

/* Desfazer exclusão: cancela a operação ainda na fila; se já foi enviada, recria com o mesmo ID. */
async function restoreDeletedEntries(items){
 const list=(Array.isArray(items)?items:[items]).filter(Boolean);
 let restored=0;
 for(const raw of list){
  const item={...raw}; const key=String(item.id||''); if(!key)continue;
  ['action','uuid','expectedFingerprint','expectedDeleteFingerprint','expectedRevision','isCreate'].forEach(f=>delete item[f]);
  const ops=await getOutboxOperations().catch(()=>[]);
  const delOp=ops.find(o=>o.type==='delete'&&String(o.body?.id)===key);
  locallyDeletedEntries.delete(key);
  if(delOp&&delOp.status!=='sending'&&!outboxInFlightIds.has(delOp.operationId)){
   await deleteOutboxOperation(delOp.operationId);
   try{await putLocalEntry(item);}catch(_){}
  }else{
   const url=api();
   if(url){
    const body={action:'save',...item,uuid:key,isCreate:true};
    const result=await requestWithOutbox(url,body,'save',delOp?delOp.operationId:'');
    if(!result.ok)throw new Error(result.error?.message||'Não foi possível desfazer a exclusão.');
   }else{
    try{await putLocalEntry(item);}catch(_){}
   }
  }
  locallySavedEntries.set(key,item);
  if(Array.isArray(entries)&&!entries.some(x=>String(x.id)===key))entries.push(item);
  restored++;
 }
 if(typeof window.__uiBridge?.notify==='function')window.__uiBridge.notify('load');
 void refreshSyncSignal();
 if(navigator.onLine!==false)void syncOutbox();
 return restored;
}

async function fetchMonthRange(startMonth, endMonth) {
 if (startMonth > endMonth) return [];
 const keys = monthKeysBetween(startMonth, endMonth, 72);
 const all = [];
 for (let offset = 0; offset < keys.length; offset += 6) {
  const batch = keys.slice(offset, offset + 6);
  const groups = await Promise.all(batch.map(async monthKey => {
   const res = await fetchMonthEntriesRaw(monthKey);
   if (!res.ok) {
    const label = typeof monthLabel === 'function' ? monthLabel(monthKey) : monthKey;
    throw new Error(res.error || ('Não consegui consultar ' + label + '.'));
   }
   return res.rows;
  }));
  all.push(...groups.flat());
 }
 return all;
}

async function fetchSeriesRange(startMonth, endMonth, seriesId) {
 if (!seriesId) return [];
 const rows = await fetchMonthRange(startMonth, endMonth);
 return rows.filter(row => decodeCategory(row.categoria).seriesId === seriesId);
}

async function fetchEntrySnapshot(targetMonth, entryId) {
 const res = await fetchMonthEntriesRaw(targetMonth);
 if (!res.ok) {
  return {
   ok: false,
   reason: res.code === 'NETWORK_ERROR' ? 'network_error' : 'fetch_error',
   error: res.error || 'Não foi possível conferir o lançamento.',
   entry: null
  };
 }
 const latest = res.rows.find(x => String(x.id) === String(entryId)) || null;
 if (!latest) {
  return { ok: true, reason: 'not_found', error: '', entry: null };
 }
 return { ok: true, reason: 'found', error: '', entry: latest };
}

/* Histórico de analytics: reaproveita o cache mensal do aparelho e só
   busca na planilha o mês que falta ou está velho (mais de 30 min).
   Cada chamada ao Apps Script custa segundos; abrir o app ou trocar de
   mês não precisa rebater nos meses passados toda vez. Se a busca
   falhar, o cache velho ainda serve para o gráfico não ficar vazio. */
const MONTH_CACHE_FRESH_MS = 30 * 60 * 1000;

async function fetchMonthsMap(monthKeys) {
 const url = api();
 if (!url) return new Map();
 const pairs = await Promise.all(monthKeys.map(async monthKey => {
  let cached = null;
  try { cached = await readMonthlyCache(monthKey); } catch (_) {}
  const cachedRows = cached && Array.isArray(cached.rows) ? cached.rows : null;
  if (cachedRows && cached.savedAt && Date.now() - cached.savedAt < MONTH_CACHE_FRESH_MS) {
   return [monthKey, cachedRows];
  }
  const res = await fetchMonthEntriesRaw(monthKey, url);
  if (!res.ok) return [monthKey, cachedRows];
  try { await writeMonthlyCacheOnly(monthKey, res.rows, cached); } catch (_) {}
  return [monthKey, res.rows];
 }));
 const loaded = new Map();
 pairs.forEach(([key, rows]) => {
  if (rows) loaded.set(key, rows);
 });
 return loaded;
}
