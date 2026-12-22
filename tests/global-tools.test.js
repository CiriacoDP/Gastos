/* Busca global, calendário de vencimentos e janela do Desfazer.
   Rodar: node tests/global-tools.test.js */
'use strict';
const assert = require('assert');
const G = require('../app/global-tools.js');
let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok -', name); }

test('desfazer dura 5 segundos', () => assert.strictEqual(G.UNDO_MS, 5000));

const rows = [
  { item: { id: '1' }, month: '2027-01', description: 'Nubank', category: 'Compras', person: '', type: 'Gasto', paid: false, amount: 850.96 },
  { item: { id: '2' }, month: '2026-12', description: 'Nubank', category: 'Compras', person: '', type: 'Gasto', paid: true, amount: 912.44 },
  { item: { id: '3' }, month: '2026-11', description: 'Nubank', category: 'Compras', person: '', type: 'Gasto', paid: true, amount: 719.70 },
  { item: { id: '4' }, month: '2026-12', description: 'Farmácia Pague Menos', category: 'Saúde', person: '', type: 'Gasto', paid: true, amount: 86.4 },
  { item: { id: '5' }, month: '2026-12', description: 'Salário', category: 'Entrada', person: '', type: 'Entrada', paid: true, amount: 5000 }
];

test('busca global agrupa por mês, mais recente primeiro, com total', () => {
  const r = G.searchAll(rows, 'nubank');
  assert.strictEqual(r.count, 3);
  assert.deepStrictEqual(r.groups.map(g => g.month), ['2027-01', '2026-12', '2026-11']);
  assert.ok(Math.abs(r.expenseTotal - 2483.10) < 0.001);
  assert.strictEqual(r.incomeTotal, 0);
});

test('busca ignora acento e acha por categoria e valor', () => {
  assert.strictEqual(G.searchAll(rows, 'farmacia').count, 1);
  assert.strictEqual(G.searchAll(rows, 'saude').count, 1);
  assert.strictEqual(G.searchAll(rows, '850').count, 1);
  assert.strictEqual(G.searchAll(rows, 'pendente').count, 1);
  assert.strictEqual(G.searchAll(rows, 'xyz').count, 0);
});

test('janela de meses da busca', () => {
  const keys = G.monthKeysAround('2026-12', 23, 12);
  assert.strictEqual(keys.length, 36);
  assert.strictEqual(keys[0], '2025-01');
  assert.strictEqual(keys[keys.length - 1], '2027-12');
});

const items = [
  { venceEm: '2027-01-05', pago: false, tipo: 'Gasto', valor: 119.90 },
  { venceEm: '2027-01-08', pago: false, tipo: 'Gasto', valor: 850.96 },
  { venceEm: '2027-01-08', pago: true, tipo: 'Gasto', valor: 200 },
  { venceEm: '2027-01-10', pago: true, tipo: 'Entrada', valor: 5000 },
  { venceEm: '2027-01-15', pago: false, tipo: 'Gasto', valor: 306.22 },
  { venceEm: null, pago: false, tipo: 'Gasto', valor: 999 }
];

test('calendário marca pontinhos por tipo no dia certo', () => {
  const model = G.calendarModel('2027-01', items, '2027-01-08');
  assert.strictEqual(model.lastDay, 31);
  const day8 = model.cells.find(c => c.date === '2027-01-08');
  assert.deepStrictEqual(day8.dots, ['pending', 'paid']);
  assert.strictEqual(day8.isToday, true);
  assert.strictEqual(day8.count, 2);
  const day10 = model.cells.find(c => c.date === '2027-01-10');
  assert.deepStrictEqual(day10.dots, ['income']);
  assert.strictEqual(model.cells.length % 7, 0);
});

test('total da semana só conta despesa pendente que vence nela', () => {
  // 2027-01-08 é sexta; semana dom 03 a sáb 09: 119,90 + 850,96.
  const week = G.weekDueTotal(items, '2027-01-08');
  assert.strictEqual(week.start, '2027-01-03');
  assert.strictEqual(week.end, '2027-01-09');
  assert.strictEqual(week.count, 2);
  assert.ok(Math.abs(week.total - 970.86) < 0.001);
});

test('contas do dia selecionado', () => {
  assert.strictEqual(G.dueItemsOn(items, '2027-01-08').length, 2);
  assert.strictEqual(G.dueItemsOn(items, '2027-01-09').length, 0);
});

console.log(passed + ' testes passaram');
