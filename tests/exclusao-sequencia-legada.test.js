/* Regressão: excluir sequência legada (Habitação R$ 850) caía em
   conflito falso e restaurava. Causa: o app calculava o fingerprint
   com a categoria local crua (com [!PGTO:...!] do código Pix e sem
   [!CAT:...!] de categoria personalizada), mas o backend reconstrói
   `categoria` das colunas sem código/parcelas e com CAT de qualquer
   categoria. Os fingerprints nunca batiam.
   Rodar: node tests/exclusao-sequencia-legada.test.js */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok -', name); }
  catch (error) { console.error('FALHOU -', name); throw error; }
}

function loadBackend(sheets) {
  const code = ['docs/backend/Code.gs', 'docs/backend/categorias.gs', 'docs/backend/programacoes.gs']
    .map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
  const sandbox = {
    console,
    Utilities: { formatDate: () => '', getUuid: () => 'uuid-teste' },
    Session: { getScriptTimeZone: () => 'America/Sao_Paulo' },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({
      getSheets: () => sheets || [],
      getSheetByName: name => (sheets || []).find(sh => sh.getName() === name) || null
    }) },
    ContentService: { createTextOutput: t => ({ setMimeType: () => t }), MimeType: { JSON: 'json' } },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return sandbox;
}

function loadFrontendFingerprints() {
  const core = fs.readFileSync(path.join(root, 'core.js'), 'utf8');
  const start = core.indexOf('function normalizeVenceEm');
  const end = core.indexOf('/* Consolidação financeira');
  assert(start >= 0 && end > start, 'trecho de fingerprint não encontrado em core.js');
  const sandbox = { console };
  vm.createContext(sandbox);
  vm.runInContext(core.slice(start, end), sandbox);
  return sandbox;
}

test('fingerprint do app bate com o do backend: código Pix + categoria personalizada + série', () => {
  const b = loadBackend();
  const f = loadFrontendFingerprints();
  // Como o backend lê a linha da planilha (entry_): sem PGTO, com CAT.
  const serverItem = b.entry_('12@Janeiro 2027', '2027-01', 'Gasto', 'Fixa', 'Habitação', 850, false,
    { category: 'Moradia fixa', important: false, seriesId: 'serie123', seriesEnd: '2027-04' }, 0);
  // Como o app guarda localmente após salvar: com PGTO, sem CAT (personalizada).
  const localItem = {
    ...serverItem,
    categoria: '[Fixa] Habitação [!SERIE:serie123:2027-04!] [!PGTO:PIX:abc123_-XYZ!]',
    categoriaDespesa: 'Moradia fixa'
  };
  assert.strictEqual(f.entryDeleteFingerprint(localItem), b.entryDeleteFingerprint_(serverItem));
  assert.strictEqual(b.fingerprintMatches_(serverItem, f.entryDeleteFingerprint(localItem), false), true);
  assert.strictEqual(f.entryFingerprint(localItem), b.entryFingerprint_(serverItem));
});

test('fingerprint bate também com parcelas, importante e categoria simples', () => {
  const b = loadBackend();
  const f = loadFrontendFingerprints();
  const serverItem = b.entry_('id9', '2027-01', 'Gasto', 'Variável', 'Perfume', 150, false,
    { category: 'Beleza', important: true, seriesId: 'serie999', seriesEnd: '2027-02' }, 2);
  const localItem = {
    ...serverItem,
    categoria: '[Variável] Perfume [!CAT:Beleza!] [!IMPORTANTE!] [!SERIE:serie999:2027-02!] [!PARCELAS:2026-12:2!] [!PGTO:BOLETO:xyz!]',
    categoriaDespesa: 'Beleza'
  };
  assert.strictEqual(f.entryDeleteFingerprint(localItem), b.entryDeleteFingerprint_(serverItem));
});

test('mudança real continua detectada (valor diferente não casa)', () => {
  const b = loadBackend();
  const f = loadFrontendFingerprints();
  const serverItem = b.entry_('12@Janeiro 2027', '2027-01', 'Gasto', 'Fixa', 'Habitação', 850, false,
    { category: '', important: false, seriesId: 'serie123', seriesEnd: '2027-04' }, 0);
  const localItem = { ...serverItem, valor: 774.95, categoria: '[Fixa] Habitação [!SERIE:serie123:2027-04!] [!PGTO:PIX:abc!]' };
  assert.strictEqual(b.fingerprintMatches_(serverItem, f.entryDeleteFingerprint(localItem), false), false);
});

test('fila: erro ao abrir não envenena a sessão (cache da promessa é limpo)', () => {
  const ds = fs.readFileSync(path.join(root, 'data-service.js'), 'utf8');
  assert(ds.includes('outboxDatabasePromise.catch(() => { outboxDatabasePromise = null; })'));
  assert(ds.includes('db.onversionchange'));
});


function fakeSheet(name, rows) {
  return {
    getName: () => name,
    getDataRange: () => ({ getValues: () => rows.map(r => r.slice()) }),
    getLastRow: () => rows.length,
    deleteRow: n => { rows.splice(n - 1, 1); },
    _rows: rows
  };
}

const MONTHLY_HEADER = ['Tipo', 'Descrição', 'Valor', 'Pago', 'Natureza',
  'Categoria da despesa', 'Importante', 'ID da recorrência', 'Recorrência até', 'ID', 'Versão',
  'Pago em', 'Vence em'];

/* Linha legada (ID "linha@aba") que já foi editada/marcada alguma vez:
   save_/togglePaid_ mantêm o ID legado e sobem a Versão para >= 1.
   O app lê revision=3 e manda expectedRevision=3 ao excluir. */
function legacySheet(revision) {
  return fakeSheet('Janeiro 2027', [
    MONTHLY_HEADER.slice(),
    ['Gasto', 'Habitação', 774.95, false, 'Fixa', 'Moradia', false, '', '', '2@Janeiro 2027', 1, '', '2027-01-15'],
    ['Gasto', 'Habitação', 850, false, 'Fixa', 'Moradia', false, 'serie123', '2027-04', '3@Janeiro 2027', revision, '', '']
  ]);
}

test('backend exclui legado já editado (revisão >= 1) com a revisão lida pelo app', () => {
  const sheet = legacySheet(3);
  const b = loadBackend([sheet]);
  const f = loadFrontendFingerprints();
  const item = b.readSheet_(sheet, '2027-01').find(x => x.valor === 850);
  assert.strictEqual(item.id, '3@Janeiro 2027');
  assert.strictEqual(item.revision, 3);
  const result = b.remove_({
    id: item.id,
    expectedDeleteFingerprint: f.entryDeleteFingerprint(item),
    expectedRevision: item.revision
  });
  assert.strictEqual(result.deleted, true);
  assert.strictEqual(sheet._rows.length, 2, 'só a Habitação de 850 sai; a de 774,95 fica');
  assert.strictEqual(sheet._rows[1][2], 774.95);
});

test('backend continua recusando legado com revisão velha (conflito real)', () => {
  const sheet = legacySheet(3);
  const b = loadBackend([sheet]);
  const f = loadFrontendFingerprints();
  const item = b.readSheet_(sheet, '2027-01').find(x => x.valor === 850);
  assert.throws(() => b.remove_({
    id: item.id,
    expectedDeleteFingerprint: f.entryDeleteFingerprint(item),
    expectedRevision: 2
  }), /revisão do lançamento legado mudou/);
  assert.strictEqual(sheet._rows.length, 3, 'nada é apagado em conflito real');
});

test('backend exclui legado nunca editado (revisão 0) como antes', () => {
  const sheet = legacySheet(0);
  const b = loadBackend([sheet]);
  const f = loadFrontendFingerprints();
  const item = b.readSheet_(sheet, '2027-01').find(x => x.valor === 850);
  const result = b.remove_({
    id: item.id,
    expectedDeleteFingerprint: f.entryDeleteFingerprint(item),
    expectedRevision: 0
  });
  assert.strictEqual(result.deleted, true);
  assert.strictEqual(sheet._rows.length, 2);
});

console.log(passed + ' testes passaram');
