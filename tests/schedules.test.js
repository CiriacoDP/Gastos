/* Testes simulados (Node) das programações com backend falso.
   Rodar: node tests/schedules.test.js */
'use strict';
const assert = require('assert');
const MD = require('../schedules.js');

let passed = 0;
async function test(name, fn) {
 try { await fn(); passed++; console.log('ok -', name); }
 catch (error) { console.error('FALHOU -', name); throw error; }
}

/* Backend falso: abas por mês + aba Programações, contrato novo ou antigo. */
class FakeBackend {
 constructor(supported = true) {
  this.supported = supported;
  this.tabs = new Map(); /* mes -> linhas reais */
  this.schedules = new Map();
  this.calls = { listSchedules: 0, getMonth: 0, saveEntry: 0 };
  this.offline = false;
 }
 async post(body) {
  if (this.offline) throw new TypeError('offline');
  if (body.action === 'listSchedules') {
   this.calls.listSchedules++;
   if (!this.supported) return { ok: false, error: 'Ação desconhecida: listSchedules' };
   return { ok: true, schedules: [...this.schedules.values()].map(s => ({ ...s })) };
  }
  if (!this.supported) return { ok: false, error: 'Ação desconhecida' };
  if (body.action === 'saveSchedule') {
   if (body.schedule.kind === 'repetir' && body.schedule.parcelas !== null) {
    return { ok: false, error: 'Parcelas inválido' };
   }
   const existing = this.schedules.get(body.schedule.id);
   if (existing && JSON.stringify({ ...existing, revision: 0, updatedAt: '' }) ===
       JSON.stringify({ ...body.schedule, revision: 0, updatedAt: '' })) {
    return { ok: true, schedule: { ...existing }, duplicate: true };
   }
   if (existing && Number(body.expectedRevision) !== existing.revision) {
    return { ok: false, conflict: true, code: 'CONFLICT', error: 'conflito' };
   }
   const saved = { ...body.schedule, revision: existing ? existing.revision + 1 : 1, updatedAt: '2026-12-11' };
   this.schedules.set(saved.id, saved);
   return { ok: true, schedule: { ...saved }, [existing ? 'updated' : 'created']: true };
  }
  if (body.action === 'deleteSchedule') {
   const existing = this.schedules.get(body.id);
   if (existing && Number(body.expectedRevision) !== existing.revision) {
    return { ok: false, conflict: true, code: 'CONFLICT', error: 'conflito' };
   }
   this.schedules.delete(body.id);
   return { ok: true, deleted: !!existing };
  }
  throw new Error('ação não simulada: ' + body.action);
 }
 getMonth(monthKey) { /* abrir mês NÃO cria aba */
  this.calls.getMonth++;
  return (this.tabs.get(monthKey) || []).map(r => ({ ...r }));
 }
 saveEntry(entry) { /* salvar cria a aba; mesmo ID não duplica */
  this.calls.saveEntry++;
  if (!this.tabs.has(entry.mes)) this.tabs.set(entry.mes, []);
  const rows = this.tabs.get(entry.mes);
  const index = rows.findIndex(r => String(r.id) === String(entry.id));
  if (index >= 0) return { ok: true, duplicate: true };
  rows.push({ ...entry, revision: 1 });
  return { ok: true, created: true };
 }
 deleteEntry(id) {
  for (const rows of this.tabs.values()) {
   const index = rows.findIndex(r => String(r.id) === String(id));
   if (index >= 0) { rows.splice(index, 1); return true; }
  }
  return false;
 }
 allRows() { return [...this.tabs.values()].flat(); }
}

function makeStore(backend, shared = {}) {
 const storageData = shared.storageData || (shared.storageData = { value: null });
 const queue = shared.queue || (shared.queue = []);
 const store = MD.createScheduleStore({
  post: body => backend.post(body),
  storage: {
   read: () => storageData.value,
   write: v => { storageData.value = JSON.parse(JSON.stringify(v)); }
  },
  enqueue: async (type, body) => { queue.push({ type, body }); },
  isOnline: () => !backend.offline
 });
 store.setUrlKey('fake');
 return { store, queue, storageData };
}
async function syncQueue(backend, store, queue) {
 while (queue.length) {
  const op = queue.shift();
  const data = await backend.post(op.body);
  assert.strictEqual(data.ok, true, 'sync da fila: ' + JSON.stringify(data));
  store.confirmQueued(op, data);
 }
}
/* Abrir um mês como o app: linhas reais + desenhadas (se backend novo). */
function openMonth(backend, store, monthKey) {
 return MD.withDrawn(backend.getMonth(monthKey), store.schedules, monthKey, store.supported === true);
}
const pendingTotal = rows => rows.filter(r => r.tipo !== 'Entrada' && !r.pago)
 .reduce((s, r) => s + Number(r.valor), 0);
const expenseTotal = rows => rows.filter(r => r.tipo !== 'Entrada')
 .reduce((s, r) => s + Number(r.valor), 0);

const parcelaSchedule = (over = {}) => MD.normalizeSchedule({
 id: 'aaaa1111bbbb2222cccc3333dddd4444', kind: 'parcela', descricao: 'Geladeira',
 tipo: 'Gasto', valor: 300, categoriaDespesa: 'Compras', natureza: 'Fixa',
 importante: false, mesInicial: '2026-12', mesFinal: '2027-05', parcelas: 6,
 mesesPulados: [], revision: 0, ...over
});

(async () => {
 await test('criar parcelado: programação + 1ª real, sem criar abas futuras', async () => {
  const backend = new FakeBackend();
  const { store } = makeStore(backend);
  await store.list();
  assert.strictEqual(store.supported, true);
  const schedule = parcelaSchedule();
  await store.save(schedule, 0);
  backend.saveEntry(MD.materializedEntry(schedule, '2026-12', { pago: false }));
  assert.deepStrictEqual([...backend.tabs.keys()], ['2026-12']);
  const future = openMonth(backend, store, '2027-03');
  assert.strictEqual(future.length, 1);
  assert.strictEqual(future[0]._virtual, true);
  assert.strictEqual(pendingTotal(future), 300, 'desenhada conta no saldo/pendentes');
  assert.strictEqual(backend.tabs.has('2027-03'), false, 'abrir mês futuro não cria aba');
  assert.strictEqual(backend.calls.listSchedules, 1, 'uma chamada só, sem conferir 35 meses');
 });

 await test('pagar materializa uma vez só (identidade fixa, sem duplicar)', async () => {
  const backend = new FakeBackend();
  const { store } = makeStore(backend);
  await store.list();
  const schedule = parcelaSchedule();
  await store.save(schedule, 0);
  const drawn = openMonth(backend, store, '2027-01')[0];
  const real = MD.materializedEntry(schedule, '2027-01', { pago: true });
  assert.strictEqual(real.id, drawn.id);
  assert.strictEqual(backend.saveEntry(real).created, true);
  assert.strictEqual(backend.saveEntry(real).duplicate, true, 'segundo aparelho não duplica');
  const rows = openMonth(backend, store, '2027-01');
  assert.strictEqual(rows.length, 1, 'desenhada some quando existe linha real');
  assert.strictEqual(rows[0].pago, true);
  assert.strictEqual(expenseTotal(rows), 300, 'conta uma vez só');
 });

 await test('repetir longo até 10 anos: só programação, mês distante desenhado', async () => {
  const backend = new FakeBackend();
  const { store } = makeStore(backend);
  await store.list();
  const schedule = MD.normalizeSchedule({
   id: 'repetirlongo123456', kind: 'repetir', descricao: 'Internet', tipo: 'Gasto',
   valor: 119.9, categoriaDespesa: 'Assinaturas', natureza: 'Fixa', importante: true,
   mesInicial: '2026-12', mesFinal: MD.addMonths('2026-12', 119), parcelas: null,
   mesesPulados: [], revision: 0
  });
  assert.strictEqual(MD.validateScheduleInput(schedule), '');
  assert.ok(MD.validateScheduleInput({ ...schedule, mesFinal: MD.addMonths('2026-12', 120) }),
   'mais de 10 anos é recusado');
  assert.ok(MD.validateScheduleInput({ ...schedule, mesFinal: '' }), 'mês final é obrigatório');
  await store.save(schedule, 0);
  assert.strictEqual(backend.tabs.size, 0, 'nenhuma aba criada');
  const far = openMonth(backend, store, MD.addMonths('2026-12', 100));
  assert.strictEqual(far.length, 1);
  assert.strictEqual(pendingTotal(far), 119.9);
  assert.strictEqual(backend.tabs.size, 0);
 });

 await test('editar só esta: vira linha real, outras não mudam, não renasce', async () => {
  const backend = new FakeBackend();
  const { store } = makeStore(backend);
  await store.list();
  const schedule = parcelaSchedule();
  await store.save(schedule, 0);
  const current = store.getSchedule(schedule.id);
  await store.save(MD.planSkipMonth(current, '2027-02'), current.revision);
  backend.saveEntry(MD.materializedEntry(schedule, '2027-02', { valor: 250, pago: false }));
  let rows = openMonth(backend, store, '2027-02');
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].valor, 250);
  assert.strictEqual(openMonth(backend, store, '2027-03')[0].valor, 300, 'próxima intacta');
  backend.deleteEntry(rows[0].id);
  rows = openMonth(backend, store, '2027-02');
  assert.strictEqual(rows.length, 0, 'excluída/editada não renasce (mês pulado)');
 });

 await test('editar esta e próximas: passado fica, futuro muda, pago não duplica', async () => {
  const backend = new FakeBackend();
  const { store } = makeStore(backend);
  await store.list();
  const schedule = MD.normalizeSchedule({
   id: 'mensal1234567890', kind: 'repetir', descricao: 'Academia', tipo: 'Gasto',
   valor: 100, categoriaDespesa: 'Saude', natureza: 'Fixa', importante: false,
   mesInicial: '2026-12', mesFinal: '2027-06', parcelas: null, mesesPulados: [], revision: 0
  });
  await store.save(schedule, 0);
  /* ocorrência futura já paga (materializada) antes da edição */
  backend.saveEntry(MD.materializedEntry(schedule, '2027-04', { pago: true }));
  const current = store.getSchedule(schedule.id);
  const plan = MD.planEditNext(current, '2027-02', { valor: 120 }, 'mensalNovo123456');
  await store.save(plan.truncated, current.revision);
  await store.save(plan.created, 0);
  assert.strictEqual(openMonth(backend, store, '2027-01')[0].valor, 100, 'passado fica');
  assert.strictEqual(openMonth(backend, store, '2027-03')[0].valor, 120, 'futuro muda');
  const paidMonth = openMonth(backend, store, '2027-04');
  assert.strictEqual(paidMonth.length, 1, 'pago antigo suprime a desenhada nova');
  assert.strictEqual(expenseTotal(paidMonth), 100, 'conta uma vez só');
 });

 await test('excluir uma não renasce; excluir série mantém histórico pago', async () => {
  const backend = new FakeBackend();
  const { store } = makeStore(backend);
  await store.list();
  const schedule = parcelaSchedule();
  await store.save(schedule, 0);
  backend.saveEntry(MD.materializedEntry(schedule, '2026-12', { pago: true }));
  backend.saveEntry(MD.materializedEntry(schedule, '2027-01', { pago: false }));
  let current = store.getSchedule(schedule.id);
  await store.save(MD.planSkipMonth(current, '2027-02'), current.revision);
  assert.strictEqual(openMonth(backend, store, '2027-02').length, 0);
  assert.strictEqual(openMonth(backend, store, '2027-02').length, 0, 'reabrir não renasce');
  current = store.getSchedule(schedule.id);
  const plan = MD.planDeleteSeries(current, backend.allRows(), '2027-01');
  await store.remove(schedule.id, current.revision);
  plan.deleteRowIds.forEach(id => backend.deleteEntry(id));
  assert.strictEqual(openMonth(backend, store, '2027-03').length, 0, 'desenhadas somem');
  assert.strictEqual(openMonth(backend, store, '2027-01').length, 0, 'futura não paga apagada');
  const history = openMonth(backend, store, '2026-12');
  assert.strictEqual(history.length, 1, 'histórico pago mantido');
  assert.strictEqual(history[0].pago, true);
 });

 await test('offline: cópia local desenha, fila sincroniza quando volta', async () => {
  const backend = new FakeBackend();
  const shared = {};
  const first = makeStore(backend, shared);
  await first.store.list();
  backend.offline = true;
  const schedule = parcelaSchedule({ id: 'offline123456789' });
  const result = await first.store.save(schedule, 0);
  assert.strictEqual(result.queued, true);
  assert.strictEqual(openMonth(backend, first.store, '2027-02').length, 1, 'desenha offline');
  /* reabrir o app offline: cópia local sustenta o comportamento novo */
  const reopened = makeStore(backend, shared);
  assert.strictEqual(reopened.store.supported, true);
  assert.strictEqual(openMonth(backend, reopened.store, '2027-02').length, 1);
  backend.offline = false;
  await syncQueue(backend, reopened.store, shared.queue);
  assert.ok(backend.schedules.has(schedule.id), 'programação chegou ao backend');
  assert.strictEqual(openMonth(backend, reopened.store, '2027-02').length, 1);
 });

 await test('backend antigo: sem desenhar nada, comportamento atual', async () => {
  const backend = new FakeBackend(false);
  const { store } = makeStore(backend);
  const result = await store.list();
  assert.strictEqual(result.ok, false);
  assert.strictEqual(store.supported, false);
  const real = [{ id: 'x1', mes: '2027-01', tipo: 'Gasto', categoria: '[Fixa] Luz', valor: 200, pago: false }];
  assert.deepStrictEqual(
   MD.withDrawn(real, [parcelaSchedule()], '2027-01', store.supported === true), real,
   'nenhuma ocorrência desenhada com backend antigo');
 });

 await test('conflito de revisão: fila recusa, revisão em Ajustes resolve', async () => {
  const backend = new FakeBackend();
  const { store, queue } = makeStore(backend);
  await store.list();
  const schedule = parcelaSchedule();
  await store.save(schedule, 0);
  await syncQueue(backend, store, queue);
  await store.save({ ...store.getSchedule(schedule.id), valor: 999 }, 0);
  const op = queue.shift();
  const data = await backend.post(op.body);
  assert.strictEqual(data.conflict, true, 'backend recusa revisão velha');
  store.clearPending(schedule.id);
  await store.list();
  assert.strictEqual(store.getSchedule(schedule.id).valor, 300, 'volta ao estado do servidor');
 });

 await test('ANTI-DUPLICAÇÃO: parcela antiga + mensal antiga já existentes', async () => {
  const backend = new FakeBackend();
  const { store } = makeStore(backend);
  await store.list();
  /* Hoje na planilha: parcelado antigo (1ª + parcela já adicionada em jan,
     com sufixo) e mensal antigo com ocorrências criadas até fev. */
  const legacyParcela = 'legadoparcela12345';
  const legacyMensal = 'legadomensal123456';
  backend.saveEntry({ id: 'p1', mes: '2026-12', tipo: 'Gasto', valor: 300, pago: true,
   categoria: '[Fixa] Geladeira [!CAT:Compras!] [!SERIE:' + legacyParcela + ':2027-05!] [!PARCELAS:2026-12:6!]' });
  backend.saveEntry({ id: 'p2', mes: '2027-01', tipo: 'Gasto', valor: 300, pago: false,
   categoria: '[Fixa] Geladeira (Parcela 2/6) [!CAT:Compras!] [!SERIE:' + legacyParcela + ':2027-05!] [!PARCELAS:2026-12:6!]' });
  for (const mes of ['2026-12', '2027-01', '2027-02']) {
   backend.saveEntry({ id: 'm-' + mes, mes, tipo: 'Gasto', valor: 119.9, pago: mes === '2026-12',
    categoria: '[Fixa] Internet [!CAT:Assinaturas!] [!SERIE:' + legacyMensal + ':2027-02!]' });
  }
  /* Programações novas equivalentes (ex.: criadas/migradas) não podem
     desenhar por cima do que já existe. */
  await store.save(parcelaSchedule({ id: 'novaparcela1234567' }), 0);
  await store.save(MD.normalizeSchedule({
   id: 'novamensal12345678', kind: 'repetir', descricao: 'Internet', tipo: 'Gasto',
   valor: 119.9, categoriaDespesa: 'Assinaturas', natureza: 'Fixa', importante: false,
   mesInicial: '2026-12', mesFinal: '2027-12', parcelas: null, mesesPulados: [], revision: 0
  }), 0);
  for (const mes of ['2026-12', '2027-01']) {
   const rows = openMonth(backend, store, mes);
   assert.strictEqual(rows.filter(r => r._virtual).length, 0, mes + ': nada desenhado por cima');
   assert.strictEqual(expenseTotal(rows), 419.9, mes + ': saldo conta uma vez só');
  }
  /* fev: mensal antiga existe (suprime), parcela nova desenha (não existe) */
  let rows = openMonth(backend, store, '2027-02');
  assert.strictEqual(rows.length, 2);
  assert.strictEqual(expenseTotal(rows), 419.9);
  /* mar: mensal antiga acabou, a nova desenha; parcela desenha */
  rows = openMonth(backend, store, '2027-03');
  assert.strictEqual(rows.filter(r => r._virtual).length, 2);
  assert.strictEqual(expenseTotal(rows), 419.9);
  /* pagar a parcela antiga de jan: nenhuma linha nova nasce */
  const before = backend.allRows().length;
  const jan = openMonth(backend, store, '2027-01');
  const legacyRow = jan.find(r => r.id === 'p2');
  legacyRow.pago = true; /* togglePaid na linha existente */
  backend.tabs.get('2027-01').find(r => r.id === 'p2').pago = true;
  assert.strictEqual(backend.allRows().length, before, 'pagar antiga não cria linha');
  assert.strictEqual(expenseTotal(openMonth(backend, store, '2027-01')), 419.9);
 });

 await test('migração assistida: candidata reaproveita ID, dúvida não migra', async () => {
  const backend = new FakeBackend();
  const { store } = makeStore(backend);
  await store.list();
  const legacy = 'migraparcela123456';
  backend.saveEntry({ id: 'g1', mes: '2026-11', tipo: 'Gasto', valor: 500, pago: true,
   categoria: '[Fixa] Sofá [!CAT:Compras!] [!SERIE:' + legacy + ':2027-02!] [!PARCELAS:2026-11:4!]' });
  backend.saveEntry({ id: 'g2', mes: '2026-12', tipo: 'Gasto', valor: 500, pago: false,
   categoria: '[Fixa] Sofá (Parcela 2/4) [!CAT:Compras!] [!SERIE:' + legacy + ':2027-02!] [!PARCELAS:2026-11:4!]' });
  /* parcelado duvidoso: lançamento parecido sem série num mês do período */
  const dubious = 'duvidoso1234567890';
  backend.saveEntry({ id: 'd1', mes: '2026-12', tipo: 'Gasto', valor: 200, pago: false,
   categoria: '[Fixa] Bicicleta [!SERIE:' + dubious + ':2027-03!] [!PARCELAS:2026-12:4!]' });
  backend.saveEntry({ id: 'd2', mes: '2027-01', tipo: 'Gasto', valor: 200, pago: false,
   categoria: '[Fixa] Bicicleta' });
  const results = MD.analyzeLegacyInstallments(backend.allRows(), store.schedules, '2026-12');
  const candidate = results.find(r => r.seriesId === legacy);
  assert.strictEqual(candidate.status, 'candidate');
  assert.strictEqual(candidate.schedule.id, legacy, 'reaproveita o ID da série antiga');
  assert.deepStrictEqual(candidate.drawnMonths, ['2027-01', '2027-02']);
  const ambiguous = results.find(r => r.seriesId === dubious);
  assert.strictEqual(ambiguous.status, 'ambiguous', 'na dúvida, não cria programação');
  assert.strictEqual(ambiguous.schedule, undefined);
  /* confirmada pelo usuário: meses já lançados não duplicam */
  await store.save(candidate.schedule, 0);
  assert.strictEqual(openMonth(backend, store, '2026-12').length, 2, 'dez: só linhas reais');
  const jan = openMonth(backend, store, '2027-01');
  assert.strictEqual(jan.filter(r => r._virtual).length, 1, 'jan: desenhada uma vez');
  assert.strictEqual(expenseTotal(jan.filter(r => MD.normText(r.categoria).includes('sofa'))), 500);
 });

 console.log('\nPASS', passed, 'testes');
})().catch(error => { console.error(error); process.exit(1); });
