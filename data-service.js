const PAYMENT_SYNC_DELAY = 1000;
let writeInFlight = false;
let pendingPaymentChanges = new Map();
let paymentSyncTimer = null;
let paymentSyncInFlight = false;
const locallySavedEntries = new Map();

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

async function dataServiceLoad(targetMonth) {
 const requestedMonth = targetMonth;
 const url = api();
 if (!url) {
  return { ok: false, reason: 'missing_url', month: requestedMonth, rows: [] };
 }
 const result = await fetchMonthEntriesRaw(requestedMonth, url);
 if (!result.ok) {
  return { ok: false, reason: 'request_failed', month: requestedMonth, rows: [], error: result.error, status: result.status };
 }
 const d = result.raw;
 const hasBudget = !!(d && Object.prototype.hasOwnProperty.call(d, 'budget'));
 const budget = hasBudget ? Math.max(0, Number(d.budget) || 0) : undefined;
 const freshRows = result.rows.slice();
 applyPendingPaymentChanges(freshRows);
 clearLocallySavedEntries(requestedMonth);
 return {
  ok: true,
  month: requestedMonth,
  rows: freshRows,
  exists: d?.exists !== false,
  hasBudget,
  budget,
  syncedAt: new Date()
 };
}

function applyPendingPaymentChanges(rows) {
 if (!Array.isArray(rows)) return;
 pendingPaymentChanges.forEach((pago, id) => {
  const item = rows.find(x => String(x.id) === String(id));
  if (item) item.pago = pago;
 });
}

function mergeLocallySavedEntries(rows, targetMonth) {
 const merged = rows.slice();
 locallySavedEntries.forEach((item, key) => {
  if (item.mes !== targetMonth) return;
  const index = merged.findIndex(row => String(row.id) === String(item.id));
  if (index >= 0) merged[index] = item;
  else merged.push(item);
 });
 return merged;
}

function clearLocallySavedEntries(targetMonth) {
 locallySavedEntries.forEach((item, key) => {
  if (item.mes === targetMonth) locallySavedEntries.delete(key);
 });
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
 while (paymentSyncInFlight || writeInFlight) {
  await new Promise(resolve => setTimeout(resolve, 50));
 }
 if (!pendingPaymentChanges.size) {
  return { ok: true, reason: 'empty', sent: 0, total: 0, needsReload: false };
 }
 const url = api();
 if (!url) {
  return { ok: false, reason: 'missing_url', sent: 0, total: pendingPaymentChanges.size, needsReload: false };
 }

 const batch = [...pendingPaymentChanges.entries()];
 batch.forEach(([id]) => pendingPaymentChanges.delete(id));
 paymentSyncInFlight = true;
 writeInFlight = true;
 let sent = 0;
 let failure = null;

 try {
  for (let i = 0; i < batch.length; i++) {
   const [id, pago] = batch[i];
   try {
    const response = await fetch(url, {
     method: 'POST',
     headers: { 'Content-Type': 'text/plain;charset=utf-8' },
     body: JSON.stringify({ action: 'togglePaid', id, pago })
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const data = await response.json();
    if (data?.ok === false || data?.success === false) {
     throw new Error(data.error || data.message || 'Falha ao salvar');
    }
    sent++;
   } catch (error) {
    failure = error;
    for (let j = i; j < batch.length; j++) {
     const [pendingId, pendingValue] = batch[j];
     if (!pendingPaymentChanges.has(pendingId)) {
      pendingPaymentChanges.set(pendingId, pendingValue);
     }
    }
    break;
   }
  }

  return {
   ok: !failure,
   reason: failure ? 'partial_or_failed' : 'synced',
   sent,
   total: batch.length,
   error: failure?.message || '',
   needsReload: true
  };
 } finally {
  paymentSyncInFlight = false;
  writeInFlight = false;
  if (pendingPaymentChanges.size && !failure) schedulePaymentSync();
 }
}

async function dataServicePost(payload) {
 const url = api();
 if (!url) {
  return { ok: false, reason: 'missing_url', error: 'Configure a conexão com a planilha primeiro.', data: null };
 }
 writeInFlight = true;
 try {
  const body = payload && payload.item ? { ...payload, ...payload.item } : payload;
  const response = await fetch(url, {
   method: 'POST',
   headers: { 'Content-Type': 'text/plain;charset=utf-8' },
   body: JSON.stringify(body)
  });
  if (!response.ok) {
   return { ok: false, reason: 'request_failed', error: 'A planilha respondeu com erro HTTP ' + response.status, data: null };
  }
  const data = await response.json();
  if (data?.ok === false || data?.success === false) {
   return { ok: false, reason: 'request_failed', error: data.error || data.message || 'Falha ao salvar', data };
  }
  return { ok: true, reason: 'saved', error: '', data };
 } catch (error) {
  return { ok: false, reason: 'request_failed', error: error?.message || String(error), data: null };
 } finally {
  writeInFlight = false;
 }
}

async function sendRawSave(item) {
 const url = api();
 if (!url) {
  throw new Error('URL da planilha não configurada.');
 }
 const payload = { action: 'save', item };
 const body = { ...payload, ...item };
 const response = await fetch(url, {
  method: 'POST',
  headers: { 'Content-Type': 'text/plain;charset=utf-8' },
  body: JSON.stringify(body)
 });
 if (!response.ok) {
  const label = typeof monthLabel === 'function' ? monthLabel(item.mes) : item.mes;
  throw new Error('Erro HTTP ' + response.status + ' ao salvar ' + label + '.');
 }
 const data = await response.json();
 if (data?.ok === false || data?.success === false) {
  const label = typeof monthLabel === 'function' ? monthLabel(item.mes) : item.mes;
  throw new Error(data.error || data.message || 'A planilha recusou um lançamento de ' + label + '.');
 }
 return data;
}

async function sendRawDelete(id) {
 const url = api();
 if (!url) {
  throw new Error('URL da planilha não configurada.');
 }
 const response = await fetch(url, {
  method: 'POST',
  headers: { 'Content-Type': 'text/plain;charset=utf-8' },
  body: JSON.stringify({ action: 'delete', id })
 });
 if (!response.ok) {
  throw new Error('Erro HTTP ' + response.status + ' ao excluir uma ocorrência mensal.');
 }
 const data = await response.json();
 if (data?.ok === false || data?.success === false) {
  throw new Error(data.error || data.message || 'A planilha recusou a exclusão.');
 }
 return data;
}

async function fetchMonthRange(startMonth, endMonth) {
 if (startMonth > endMonth) return [];
 const keys = monthKeysBetween(startMonth, endMonth, 36);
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
  return { ok: false, reason: 'fetch_error', error: res.error || 'Não foi possível conferir o lançamento.', entry: null };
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
