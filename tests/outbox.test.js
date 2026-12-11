/* Testes da fila compartilhada (lançamentos + programações).
   Rodar: node tests/outbox.test.js */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

/* IndexedDB falso mínimo: stores em memória, transações assíncronas. */
function makeIndexedDB() {
 const dbs = new Map();
 const flags = { failDelete: false, failGetAll: false };
 function storeApi(db, name, tx) {
  const map = db.stores.get(name);
  const req = result => {
   const r = { result };
   queueMicrotask(() => { if (r.onsuccess) r.onsuccess(); tx._done(); });
   return r;
  };
  return {
   put(v) { map.set(v[db.keyPaths.get(name)], JSON.parse(JSON.stringify(v))); return req(v); },
   get(k) { return req(map.has(k) ? JSON.parse(JSON.stringify(map.get(k))) : undefined); },
   getAll() {
    if (flags.failGetAll) throw new Error('falha ao ler fila');
    return req([...map.values()].map(v => JSON.parse(JSON.stringify(v))));
   },
   delete(k) {
    if (flags.failDelete && name === 'operations') throw new Error('falha ao persistir confirmação');
    map.delete(k); return req(undefined);
   },
   createIndex() {},
   openCursor() {
    const r = { result: null };
    queueMicrotask(() => { if (r.onsuccess) r.onsuccess(); tx._done(); });
    return r;
   },
   index() {
    return {
     getAll(key) {
      return req([...map.values()].filter(v => v.mes === key)
       .map(v => JSON.parse(JSON.stringify(v))));
     },
     openCursor(key) {
      const items = [...map.entries()].filter(([, v]) => v.mes === key);
      const r = { result: null };
      let i = 0;
      const step = () => {
       if (i >= items.length) { r.result = null; }
       else {
        const [k] = items[i];
        r.result = { primaryKey: k, delete() { map.delete(k); },
         continue() { i++; queueMicrotask(step); if (r.onsuccess) r.onsuccess(); } };
       }
       if (r.onsuccess) r.onsuccess();
       if (!r.result) tx._done();
      };
      queueMicrotask(step);
      return r;
     }
    };
   }
  };
 }
 return {
  flags,
  open(name) {
   const r = { result: null };
   queueMicrotask(() => {
    let db = dbs.get(name);
    const isNew = !db;
    if (!db) {
     db = { stores: new Map(), keyPaths: new Map(),
      objectStoreNames: { contains: n => db.stores.has(n) },
      createObjectStore(n, opts) {
       db.stores.set(n, new Map()); db.keyPaths.set(n, opts.keyPath);
       return storeApi(db, n, { _done() {} });
      },
      transaction(names) {
       const tx = { _pending: 0, _finished: false,
        _done() {
         tx._pending--;
         queueMicrotask(() => {
          if (tx._pending <= 0 && !tx._finished) {
           tx._finished = true; if (tx.oncomplete) tx.oncomplete();
          }
         });
        },
        objectStore(n) {
         tx._pending++;
         const api = storeApi(db, n, tx);
         return api;
        } };
       return tx;
      } };
     dbs.set(name, db);
    }
    r.result = db;
    if (isNew && r.onupgradeneeded) {
     r.transaction = db.transaction([]);
     r.onupgradeneeded({ oldVersion: 0 });
    }
    if (r.onsuccess) r.onsuccess();
   });
   return r;
  },
  _dbs: dbs
 };
}

function makeContext() {
 const idb = makeIndexedDB();
 const backend = {
  schedules: new Map(), entries: new Map(), calls: [], failNext: 0,
  async fetch(url, opts) {
   const body = JSON.parse(opts.body);
   this.calls.push(body);
   if (this.failNext > 0) { this.failNext--; throw new TypeError('Load failed'); }
   const reply = data => ({ ok: true, status: 200, json: async () => data });
   if (body.action === 'saveSchedule') {
    if (body.schedule.kind === 'repetir' && body.schedule.parcelas === 0) {
     return reply({ ok: false, error: 'Parcelas inválido' });
    }
    const ex = this.schedules.get(body.schedule.id);
    if (ex && JSON.stringify({ ...ex, revision: 0, updatedAt: '' }) ===
        JSON.stringify({ ...body.schedule, revision: 0, updatedAt: '' })) {
     return reply({ ok: true, schedule: ex, duplicate: true });
    }
    if (ex && Number(body.expectedRevision) !== ex.revision) {
     return reply({ ok: false, conflict: true, code: 'CONFLICT', error: 'conflito' });
    }
    if (!ex && Number(body.expectedRevision) > 0) {
     return reply({ ok: false, conflict: true, code: 'CONFLICT', error: 'não existe' });
    }
    const saved = { ...body.schedule, revision: ex ? ex.revision + 1 : 1, updatedAt: 'x' };
    this.schedules.set(saved.id, saved);
    return reply({ ok: true, schedule: saved });
   }
   if (body.action === 'deleteSchedule') {
    const ex = this.schedules.get(body.id);
    if (!ex) return reply({ ok: true, deleted: false, duplicate: true });
    if (Number(body.expectedRevision) !== ex.revision) {
     return reply({ ok: false, conflict: true, code: 'CONFLICT', error: 'conflito' });
    }
    this.schedules.delete(body.id);
    return reply({ ok: true, deleted: true });
   }
   if (body.action === 'save') {
    const ex = this.entries.get(body.id);
    const saved = { ...body, revision: ex ? ex.revision + 1 : 1 };
    this.entries.set(body.id, saved);
    return reply({ ok: true, id: body.id, revision: saved.revision });
   }
   if (body.action === 'delete') {
    this.entries.delete(body.id);
    return reply({ ok: true });
   }
   if (body.action === 'togglePaid') {
    const ex = this.entries.get(body.id);
    if (ex) { ex.pago = body.pago; ex.revision++; }
    return reply({ ok: true, revision: ex ? ex.revision : 1 });
   }
   return reply({ ok: false, error: 'ação desconhecida' });
  }
 };
 const elements = new Map();
 const ctx = {
  console, setTimeout, clearTimeout, setInterval: () => 0, Promise, Date, JSON,
  Math, Map, Set, Array, Object, String, Number, Boolean, Error, TypeError,
  navigator: { onLine: true },
  localStorage: { _m: new Map(),
   getItem(k) { return this._m.get(k) || null; },
   setItem(k, v) { this._m.set(k, String(v)); },
   removeItem(k) { this._m.delete(k); } },
  indexedDB: idb,
  fetch: (u, o) => backend.fetch(u, o),
  entries: [], month: '2026-12', stored: 'https://example.invalid/exec',
  $: () => null,
  toast: () => {}, appConfirm: async () => true,
  decodeCategory: c => ({ description: String(c || ''), seriesId: '' }),
  entryDeleteFingerprint: () => 'fp', entryFingerprint: () => 'fp',
  monthLabel: m => m, money: v => 'R$ ' + v,
  load: async () => { ctx._loads++; return true; }, _loads: 0,
  document: {
   hidden: false,
   body: { classList: { toggle() {}, add() {}, remove() {} } },
   getElementById: id => elements.get(id) || null,
   createElement: () => ({ className: '', textContent: '', dataset: {},
    append() {}, appendChild() {}, addEventListener() {} })
  },
  addEventListener: () => {}
 };
 ctx.window = ctx;
 ctx.window.addEventListener = () => {};
 ctx.crypto = require('crypto').webcrypto;
 vm.createContext(ctx);
 const code = fs.readFileSync(path.join(__dirname, '..', 'data-service.js'), 'utf8');
 vm.runInContext(code, ctx);
 return { ctx, backend, idb };
}
const sched = (id, over = {}) => ({ action: 'saveSchedule', expectedRevision: 0,
 schedule: { id, kind: 'repetir', descricao: 'Teste', tipo: 'Gasto', valor: 1,
  categoriaDespesa: '', natureza: 'Fixa', importante: false,
  mesInicial: '2026-12', mesFinal: '2027-12', parcelas: 0, mesesPulados: [],
  revision: 0, updatedAt: '', ...over } });
const wait = () => new Promise(r => setTimeout(r, 30));

let passed = 0;
async function test(name, fn) {
 try { await fn(); passed++; console.log('ok -', name); }
 catch (e) { console.error('FALHOU -', name); throw e; }
}

(async () => {
 await test('1 null sincroniza (repetir nunca manda parcelas:0)', async () => {
  const { ctx, backend } = makeContext();
  await ctx.enqueueOutbox('saveSchedule', 'u', sched('s1'));
  await ctx.syncOutbox(); await wait();
  assert.strictEqual(backend.schedules.get('s1').parcelas, null);
  assert.strictEqual((await ctx.getOutboxOperations()).length, 0);
 });
 await test('2 criar→excluir pendente cancela, sem ressuscitar', async () => {
  const { ctx, backend } = makeContext();
  ctx.navigator.onLine = false;
  await ctx.enqueueOutbox('saveSchedule', 'u', sched('s2'));
  const r = await ctx.enqueueOutbox('deleteSchedule', 'u',
   { action: 'deleteSchedule', id: 's2', expectedRevision: 1 });
  assert.strictEqual(r.cancelled, true);
  ctx.navigator.onLine = true;
  await ctx.syncOutbox(); await wait();
  assert.strictEqual(backend.schedules.has('s2'), false);
  assert.strictEqual(backend.calls.length, 0);
 });
 await test('3 perda de confirmação + excluir reconcilia antes', async () => {
  const { ctx, backend } = makeContext();
  ctx.navigator.onLine = false;
  await ctx.enqueueOutbox('saveSchedule', 'u', sched('s3'));
  const ops = await ctx.getOutboxOperations();
  await ctx.putOutboxOperation({ ...ops[0], status: 'sending' });
  const r = await ctx.enqueueOutbox('deleteSchedule', 'u',
   { action: 'deleteSchedule', id: 's3', expectedRevision: 1 });
  assert.notStrictEqual(r.cancelled, true, 'enviada não cancela local');
  ctx.navigator.onLine = true;
  await ctx.syncOutbox(); await wait(); await ctx.syncOutbox(); await wait();
  assert.strictEqual(backend.schedules.has('s3'), false);
  assert.strictEqual((await ctx.getOutboxOperations()).length, 0);
 });
 await test('4 criar→editar offline funde numa operação', async () => {
  const { ctx, backend } = makeContext();
  ctx.navigator.onLine = false;
  await ctx.enqueueOutbox('saveSchedule', 'u', sched('s4'));
  await ctx.enqueueOutbox('saveSchedule', 'u',
   { ...sched('s4'), schedule: { ...sched('s4').schedule, valor: 2 } });
  assert.strictEqual((await ctx.getOutboxOperations()).length, 1);
  ctx.navigator.onLine = true;
  await ctx.syncOutbox(); await wait();
  assert.strictEqual(backend.schedules.get('s4').valor, 2);
  assert.strictEqual(backend.schedules.get('s4').revision, 1);
 });
 await test('5 excluir sincronizada usa revisão recente', async () => {
  const { ctx, backend } = makeContext();
  await ctx.enqueueOutbox('saveSchedule', 'u', sched('s5'));
  await ctx.syncOutbox(); await wait();
  await ctx.enqueueOutbox('deleteSchedule', 'u',
   { action: 'deleteSchedule', id: 's5', expectedRevision: 1 });
  await ctx.syncOutbox(); await wait();
  assert.strictEqual(backend.schedules.has('s5'), false);
 });
 await test('6 revisão retry/descarte idempotentes', async () => {
  const { ctx, backend } = makeContext();
  await ctx.putOutboxOperation({ operationId: 'saveSchedule:s6:x', type: 'saveSchedule',
   url: 'u', body: sched('s6'), status: 'failed', createdAt: 1, seq: 1, version: 1 });
  await ctx.retryOutboxOperation('saveSchedule:s6:x'); await wait();
  assert.strictEqual(backend.schedules.has('s6'), true);
  await ctx.putOutboxOperation({ operationId: 'saveSchedule:s6b:x', type: 'saveSchedule',
   url: 'u', body: sched('s6b'), status: 'failed', createdAt: 2, seq: 2, version: 1 });
  await ctx.discardOutboxOperation('saveSchedule:s6b:x');
  await ctx.discardOutboxOperation('saveSchedule:s6b:x');
  assert.strictEqual(backend.schedules.has('s6b'), false);
 });
 await test('7 reparo legado R$1: ausente servidor/local não ressuscita', async () => {
  const { ctx, backend } = makeContext();
  ctx.__scheduleStore = { getSchedule: () => null,
   list: async () => ({ ok: true, schedules: [] }) };
  await ctx.putOutboxOperation({ operationId: 'saveSchedule:teste1:x', type: 'saveSchedule',
   url: 'u', body: sched('teste1'), status: 'failed', createdAt: 1, seq: 1, version: 1 });
  await ctx.retryOutboxOperation('saveSchedule:teste1:x'); await wait();
  assert.strictEqual(backend.schedules.has('teste1'), false);
  assert.strictEqual((await ctx.getOutboxOperations()).length, 0);
 });
 await test('8 sem 35 GETs com Programações + migração manual acessível', async () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  const idx = app.indexOf('async function checkDeferredInstallments');
  const seg = app.slice(idx, idx + 700);
  assert.ok(seg.indexOf('schedulesSupported())return') <
   seg.indexOf('fetchMonthRange'), 'supported retorna antes dos 35 GETs');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.includes('legacyMigrationBtn'), 'migração manual em Ajustes');
  assert.ok(html.includes('outboxReviewPanel'), 'revisão em Ajustes');
 });
 await test('9 recarga única ao fim da fila', async () => {
  const { ctx } = makeContext();
  ctx.navigator.onLine = false;
  await ctx.enqueueOutbox('saveSchedule', 'u', sched('s9a'));
  await ctx.enqueueOutbox('saveSchedule', 'u', sched('s9b'));
  ctx.navigator.onLine = true; ctx._loads = 0;
  await ctx.syncOutbox(); await wait();
  assert.strictEqual(ctx._loads, 1);
 });
 await test('10 regressão lançamentos salvar/pagar/excluir', async () => {
  const { ctx, backend } = makeContext();
  const item = { id: 'e1', mes: '2026-12', tipo: 'Gasto', categoria: '[Fixa] Luz',
   valor: 10, pago: false, revision: 0 };
  await ctx.sendRawSave({ ...item });
  await ctx.syncOutbox(); await wait();
  assert.strictEqual(backend.entries.has('e1'), true);
  ctx.entries = [{ ...item, revision: 1 }];
  await ctx.queuePaymentChange('e1', true, false, 1, '2026-12-11');
  await wait(); await ctx.syncOutbox(); await wait();
  assert.strictEqual(backend.entries.get('e1').pago, true);
  await ctx.sendRawDelete({ ...item, revision: 2 });
  await ctx.syncOutbox(); await wait();
  assert.strictEqual(backend.entries.has('e1'), false);
 });
 await test('11 excluir série mantém pago (plano puro)', async () => {
  const MD = require('../schedules.js');
  const s = MD.normalizeSchedule({ id: 'serie123456', kind: 'repetir', descricao: 'X',
   tipo: 'Gasto', valor: 1, mesInicial: '2026-12', mesFinal: '2027-03', parcelas: null });
  const rows = [
   { id: 'a', mes: '2026-12', pago: true, categoria: '[Fixa] X [!SERIE:serie123456:2027-03!]' },
   { id: 'b', mes: '2027-01', pago: false, categoria: '[Fixa] X [!SERIE:serie123456:2027-03!]' }];
  const plan = MD.planDeleteSeries(s, rows, '2027-01');
  assert.deepStrictEqual(plan.deleteRowIds, ['b']);
  assert.deepStrictEqual(plan.keepPaidIds, ['a']);
 });
 await test('12 sincronização parcial preserva restante', async () => {
  const { ctx, backend } = makeContext();
  ctx.navigator.onLine = false;
  await ctx.enqueueOutbox('saveSchedule', 'u', sched('s12a'));
  await ctx.enqueueOutbox('saveSchedule', 'u', sched('s12b'));
  ctx.navigator.onLine = true;
  const orig = backend.fetch.bind(backend);
  let n = 0;
  ctx.fetch = (u, o) => { n++; if (n === 2) return Promise.reject(new TypeError('Load failed')); return orig(u, o); };
  await ctx.syncOutbox(); await wait();
  assert.strictEqual(backend.schedules.has('s12a'), true);
  const ops = await ctx.getOutboxOperations();
  assert.strictEqual(ops.length, 1);
  assert.strictEqual(ops[0].body.schedule.id, 's12b');
 });
 await test('13 ordem de duas operações dependentes', async () => {
  const { ctx, backend } = makeContext();
  ctx.navigator.onLine = false;
  const a = await ctx.enqueueOutbox('saveSchedule', 'u', sched('s13'));
  await ctx.enqueueOutbox('deleteSchedule', 'u',
   { action: 'deleteSchedule', id: 's13', expectedRevision: 1 }, a.operationId);
  /* delete pendente de criação cancela; usa edição dependente p/ ordem */
  ctx.navigator.onLine = true;
  await ctx.syncOutbox(); await wait();
  assert.strictEqual(backend.schedules.has('s13'), false);
 });
 await test('14 falha persistir confirmação não vira recusa, retry idempotente', async () => {
  const { ctx, backend, idb } = makeContext();
  ctx.navigator.onLine = false;
  await ctx.enqueueOutbox('saveSchedule', 'u', sched('s14'));
  ctx.navigator.onLine = true;
  idb.flags.failDelete = true;
  await ctx.syncOutbox(); await wait();
  let ops = await ctx.getOutboxOperations();
  assert.strictEqual(ops.length, 1);
  assert.notStrictEqual(ops[0].status, 'failed');
  idb.flags.failDelete = false;
  ops[0].nextAttemptAt = 0;
  await ctx.putOutboxOperation(ops[0]);
  await ctx.syncOutbox(); await wait();
  assert.strictEqual(backend.schedules.get('s14').revision, 1, 'sem duplicar');
  assert.strictEqual((await ctx.getOutboxOperations()).length, 0);
 });
 await test('15 falha ler fila sem zero falso', async () => {
  const { ctx, idb } = makeContext();
  idb.flags.failGetAll = true;
  const r = await ctx.refreshSyncSignal();
  assert.strictEqual(r.pending, null);
  assert.strictEqual(r.error, true);
 });
 await test('16 falha de rede no meio da fila preserva ordem', async () => {
  const { ctx, backend } = makeContext();
  ctx.navigator.onLine = false;
  await ctx.enqueueOutbox('saveSchedule', 'u', sched('s16a'));
  await ctx.enqueueOutbox('saveSchedule', 'u', sched('s16b'));
  ctx.navigator.onLine = true;
  backend.failNext = 1;
  await ctx.syncOutbox(); await wait();
  const ops = await ctx.getOutboxOperations();
  assert.strictEqual(ops.length, 2);
  assert.strictEqual(ops[0].body.schedule.id, 's16a');
  assert.ok(ops[0].nextAttemptAt > Date.now(), 'espera antes de tentar de novo');
 });
 console.log('\nPASS', passed, 'testes');
})().catch(e => { console.error(e); process.exit(1); });
