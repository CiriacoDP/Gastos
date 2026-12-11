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
function setSyncSignal(state,label){
 syncSignalState=state;
 if(typeof document==='undefined')return;
 const labels={synced:'Sincronizado',syncing:'Sincronizando…',pending:'Pendente',error:'Erro ao sincronizar'};
 const text=label||labels[state]||labels.synced;
 const pill=document.getElementById('syncPill');
 if(pill){pill.className='sync-pill '+state;pill.title=text;pill.setAttribute('aria-label',text);}
 /* Na pílula do cabeçalho vai só o texto curto; o detalhe fica no title/lateral. */
 const pillText=document.getElementById('syncPillText'); if(pillText)pillText.textContent=state==='error'?'Erro':text;
 const side=document.getElementById('syncTextSide'); if(side)side.textContent=text;
 const dot=document.getElementById('syncDotSide'); if(dot)dot.className='dot '+(state==='synced'?'':state);
 const btn=document.getElementById('syncBtnTop'); if(btn)btn.classList.toggle('syncing',state==='syncing');
}
async function refreshSyncSignal(){
 try{
  const ops=await getOutboxOperations();
  const conflict=ops.some(o=>o.status==='conflict');
  const failed=ops.some(o=>o.status==='failed');
  const active=ops.filter(o=>o.status!=='conflict'&&o.status!=='failed');
  if(conflict)setSyncSignal('error','Conflito ao sincronizar');
  else if(failed)setSyncSignal('error','Erro ao sincronizar');
  else if(active.length)setSyncSignal(navigator.onLine===false?'pending':'syncing',navigator.onLine===false?('Pendente · '+active.length):'Sincronizando…');
  else setSyncSignal('synced','Sincronizado');
  return {pending:active.length,conflict,failed};
 }catch(_){return {pending:0};}
}

const OUTBOX_DB_NAME = 'meu-dinheiro-outbox-v1';
const OUTBOX_DB_VERSION = 4;
const OUTBOX_STORE_NAME = 'operations';
const MONTH_CACHE_STORE_NAME = 'monthly-cache';
const LOCAL_ENTRY_STORE_NAME = 'entries';
let outboxDatabasePromise = null;
let outboxSyncPromise = null;
let outboxOfflineToastPending = false;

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
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error || new Error('Não foi possível abrir a fila offline.'));
  request.onblocked = () => reject(new Error('A fila offline está bloqueada por outra aba do aplicativo.'));
 });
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
  request.onsuccess = () => resolve((request.result || []).sort((a, b) => a.createdAt - b.createdAt));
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

async function enqueueOutbox(type, url, body, dependencyId) {
 const id = operationIdFor(type, body);
 // O IndexedDB preserva o payload por structured clone, inclusive strings Base64 de anexos futuros.
 await putOutboxOperation({
  operationId: id,
  type,
  url,
  body,
  dependencyId: dependencyId || '',
  createdAt: Date.now(),
  attempts: 0,
  nextAttemptAt: 0,
  lastError: ''
 });
 notifyOutboxQueued(type);
 void refreshSyncSignal();
 return id;
}

async function requestWithOutbox(url, body, type, dependencyId) {
 // Criações e edições são registradas localmente antes de qualquer envio remoto.
 if (type === 'save') {
  try {
   const operationId = operationIdFor(type, body);
   const previousItem = Array.isArray(entries)
    ? entries.find(item => String(item.id) === String(body.id || body.uuid))
    : null;
   const operation = {
    operationId, type, url, body, dependencyId: dependencyId || '',
    previousItem: previousItem ? { ...previousItem } : null,
    createdAt: Date.now(), attempts: 0, nextAttemptAt: 0, lastError: ''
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
  if (navigator.onLine === false) throw new TypeError('offline');
  const response = await fetch(url, {
   method: 'POST',
   headers: { 'Content-Type': 'text/plain;charset=utf-8' },
   body: JSON.stringify(body)
  });
  if (!response.ok) {
   const error = new Error('A planilha respondeu com erro HTTP ' + response.status + '.');
   error.status = response.status;
   error.retryable = response.status >= 500;
   throw error;
  }
  const data = await response.json();
  if (data?.ok === false || data?.success === false) {
   throw new Error(data.error || data.message || 'A planilha recusou a operação.');
  }
  await deleteOutboxOperation(operationIdFor(type, body));
  return { ok: true, queued: false, data };
 } catch (error) {
  if (!isRetryableNetworkError(error)) return { ok: false, queued: false, error };
  try {
   await enqueueOutbox(type, url, body, dependencyId);
   return {
    ok: true,
    queued: true,
    data: { ok: true, queued: true, id: body.id || body.uuid || body.documentId || '' }
   };
  } catch (storageError) {
   return {
    ok: false,
    queued: false,
    error: new Error('Não foi possível salvar a operação offline neste aparelho: ' + storageError.message)
   };
  }
 }
}

async function hydrateOutboxState() {
 const operations = await getOutboxOperations();
 for (const operation of operations) {
  if (operation.status === 'conflict') continue;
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

async function syncOutboxUnlocked() {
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
  for (const operation of operations) {
   if (operation.status === 'conflict' || operation.status === 'failed') continue;
   if (operation.nextAttemptAt && operation.nextAttemptAt > Date.now()) continue;

   const dependency = operation.dependencyId
    ? pendingById.get(operation.dependencyId)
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
    notifyOutboxToast(
     'Uma operação offline foi isolada porque o lançamento do qual dependia não foi sincronizado.',
     true
    );
    continue;
   }
   if (operation.dependencyId && pendingIds.has(operation.dependencyId)) continue;
   try {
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
     if (operation.type === 'save') {
      locallySavedEntries.delete(String(operation.body.id || operation.body.uuid));
     } else if (operation.type === 'payment') {
      pendingPaymentChanges.delete(String(operation.body.id));
     } else if (operation.type === 'delete') {
      locallyDeletedEntries.delete(String(operation.body.id));
     }
     try {
      if (operation.previousItem) await putLocalEntry(operation.previousItem);
      else if (operation.type === 'save' && operation.body.isCreate) await deleteLocalEntry(operation.body.id || operation.body.uuid);
     } catch (restoreError) {
      console.error('[IndexedDB] Falha ao restaurar estado anterior após conflito:', restoreError);
     }
     await putOutboxOperation({
      ...operation,
      status: 'conflict',
      conflictAt: Date.now(),
      conflictNotified: true,
      lastError: data.error || 'Registro alterado por outra pessoa.'
     });
     if ((operation.type === 'saveSchedule' || operation.type === 'deleteSchedule') &&
         typeof window.onScheduleOperationConflict === 'function') {
      window.onScheduleOperationConflict(operation);
     }
     pendingIds.add(operation.operationId);
     pendingById.set(operation.operationId, { ...operation, status: 'conflict' });
     conflicts++;
     if (!wasNotified) {
      notifyOutboxToast(
       operation.type === 'payment'
        ? 'Pagamento alterado por outra pessoa. Sua alteração offline não foi aplicada.'
        : operation.type === 'delete'
         ? 'O lançamento mudou desde a solicitação de exclusão. Nada foi apagado; o registro foi restaurado para conferência.'
         : operation.type === 'saveSchedule' || operation.type === 'deleteSchedule'
         ? 'A programação mudou em outro aparelho. Sua alteração offline não foi aplicada; confira a lista atual.'
         : 'Lançamento alterado por outra pessoa. Sua edição offline não foi enviada.',
       true
      );
     }
     continue;
    }
    const alreadyDeleted = operation.type === 'delete' && /não encontrado|not found/i.test(String(data?.error || data?.message || ''));
    if ((data?.ok === false || data?.success === false) && !alreadyDeleted) {
     throw new Error(data.error || data.message || 'A planilha recusou a operação.');
    }
    await deleteOutboxOperation(operation.operationId);
    pendingIds.delete(operation.operationId);
    pendingById.delete(operation.operationId);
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
    if (isRetryableNetworkError(error)) {
     failure = error;
     const attempts = Number(operation.attempts || 0) + 1;
     await putOutboxOperation({
      ...operation,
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
    notifyOutboxToast(
     'Uma operação offline foi recusada pela planilha e ficou preservada para revisão: ' +
      (error?.message || 'erro permanente.'),
     true
    );
   }
  }
  if ((sent || hadConflict) && typeof load === 'function' && api()) {
   await load();
  }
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
  else setSyncSignal('synced','Sincronizado');
  return {
   ok: !failure && activeRemaining.length === 0 && isolatedConflicts.length === 0 && failedOperations.length === 0,
   sent,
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
 for(let i=0;i<5;i++){
  result=await syncOutboxUnlocked();
  if(navigator.onLine===false)break;
  const ops=await getOutboxOperations().catch(()=>[]);
  const due=ops.some(o=>o.status!=='conflict'&&o.status!=='failed'&&(!o.nextAttemptAt||o.nextAttemptAt<=Date.now()));
  if(!due)break;
 }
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

async function initDataServiceOutbox() {
 try {
  const operations = await hydrateOutboxState();
  const conflicts = operations.filter(operation => operation.status === 'conflict').length;
  const failed = operations.filter(operation => operation.status === 'failed').length;
  if (conflicts) {
   notifyOutboxToast(
    conflicts + ' alteração(ões) offline não foram aplicadas por conflito. Confira os dados atuais na planilha antes de refazê-las.',
    true
   );
  }
  if (failed) {
   notifyOutboxToast(
    failed + ' operação(ões) offline foram recusadas e permanecem preservadas para revisão.',
    true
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
  if (!pending.length) return;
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

async function fetchMonthEntriesRaw(targetMonth, urlOverride) {
 const url = getRequestUrl(urlOverride);
 if (!url) {
  return { ok: false, code: 'NO_URL', error: 'URL da planilha não configurada.' };
 }
 try {
  const response = await fetch(buildStateEndpoint(url, targetMonth), { cache: 'no-store' });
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
  return { ok: false, code: 'NETWORK_ERROR', error: error?.message || String(error), cause: error };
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
  if (cached) return {
   ok: true, offline: true, cached: true, month: requestedMonth,
   rows: mergeLocallySavedEntries(Array.isArray(cached.rows) ? cached.rows.slice() : [], requestedMonth),
   exists: cached.exists !== false, hasBudget: !!cached.hasBudget, budget: cached.budget,
   syncedAt: cached.savedAt ? new Date(cached.savedAt) : null
  };
  return { ok: false, reason: 'missing_url', month: requestedMonth, rows: [], error: 'URL da planilha não configurada.' };
 }
 const result = await fetchMonthEntriesRaw(requestedMonth, url);
 if (!result.ok) {
  if (result.code === 'NETWORK_ERROR') {
   const memoryRows = cached?.rows?.slice() ||
    (Array.isArray(entries) ? entries.filter(row => row.mes === requestedMonth) : []);
   const offlineRows = mergeLocallySavedEntries(memoryRows, requestedMonth);
   applyPendingPaymentChanges(offlineRows);
   return {
    ok: true, offline: true, cached: !!cached, month: requestedMonth, rows: offlineRows,
    exists: cached ? cached.exists !== false : offlineRows.length > 0,
    hasBudget: !!cached?.hasBudget, budget: cached?.budget,
    syncedAt: cached?.savedAt ? new Date(cached.savedAt) : null,
    error: result.error
   };
  }
  if (cached) return {
   ok: true, offline: true, cached: true, month: requestedMonth,
   rows: mergeLocallySavedEntries(Array.isArray(cached.rows) ? cached.rows.slice() : [], requestedMonth),
   exists: cached.exists !== false, hasBudget: !!cached.hasBudget, budget: cached.budget,
   syncedAt: cached.savedAt ? new Date(cached.savedAt) : null, error: result.error
  };
  return { ok: false, reason: 'request_failed', month: requestedMonth, rows: [], error: result.error, status: result.status };
 }
 const d = result.raw;
 const hasBudget = !!(d && Object.prototype.hasOwnProperty.call(d, 'budget'));
 const budget = hasBudget ? Math.max(0, Number(d.budget) || 0) : undefined;
 const freshRows = mergeLocallySavedEntries(result.rows.slice(), requestedMonth);
 applyPendingPaymentChanges(freshRows);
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
 const result = await requestWithOutbox(url, body, 'save');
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
  if(delOp){
   await deleteOutboxOperation(delOp.operationId);
   try{await putLocalEntry(item);}catch(_){}
  }else{
   const url=api();
   if(url){
    const body={action:'save',...item,uuid:key,isCreate:true};
    const result=await requestWithOutbox(url,body,'save');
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

async function fetchMonthsMap(monthKeys) {
 const url = api();
 if (!url) return new Map();
 const pairs = await Promise.all(monthKeys.map(async monthKey => {
  const res = await fetchMonthEntriesRaw(monthKey, url);
  return [monthKey, res.ok ? res.rows : null];
 }));
 const loaded = new Map();
 pairs.forEach(([key, rows]) => {
  if (rows) loaded.set(key, rows);
 });
 return loaded;
}
