/* Regressão: editar vencimento da Natura (jan/2027) caía em conflito
   e, depois de descartar, conflitou de novo. Causa: a fila guardava
   como "fotografia anterior" a linha já editada na tela (a UI otimista
   aplica antes de enviar); no conflito/descarte, restaurava a versão
   editada no aparelho, com vencimento/revisão que a planilha nunca
   teve — toda nova tentativa nascia desencontrada.
   Rodar: node tests/conflito-edicao-vencimento.test.js */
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
      getSheets: () => sheets,
      getSheetByName: name => sheets.find(sh => sh.getName() === name) || null,
      insertSheet: name => { const sh = fakeSheet(name, []); sheets.push(sh); return sh; }
    }) },
    ContentService: { createTextOutput: t => ({ setMimeType: () => t }), MimeType: { JSON: 'json' } },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return sandbox;
}
function loadFrontend() {
  const core = fs.readFileSync(path.join(root, 'core.js'), 'utf8');
  const start = core.indexOf('function normalizeVenceEm');
  const end = core.indexOf('/* Consolidação financeira');
  const sandbox = { console, pad: n => String(n).padStart(2, '0') };
  vm.createContext(sandbox);
  vm.runInContext(core.slice(start, end), sandbox);
  return sandbox;
}
function fakeSheet(name, rows) {
  return {
    getName: () => name,
    getDataRange: () => ({ getValues: () => rows.map(r => r.slice()) }),
    getLastRow: () => rows.length,
    getLastColumn: () => Math.max(...rows.map(r => r.length), 0),
    getRange: (row, col, numRows, numCols) => ({
      getValue: () => (rows[row - 1] || [])[col - 1],
      setValue: v => {
        while (rows.length < row) rows.push([]);
        rows[row - 1][col - 1] = v;
      },
      setValues: values => values.forEach((vals, i) => vals.forEach((v, j) => {
        while (rows.length < row + i) rows.push([]);
        rows[row + i - 1][col + j - 1] = v;
      })),
      setFontWeight() { return this; },
      setNumberFormat() { return this; },
      insertCheckboxes() { return this; }
    }),
    setFrozenRows() {},
    deleteRow: n => { rows.splice(n - 1, 1); },
    clearContents: () => { rows.length = 0; },
    autoResizeColumns() {},
    _rows: rows
  };
}
const HEADER = ['Tipo', 'Descrição', 'Valor', 'Pago', 'Natureza',
  'Categoria da despesa', 'Importante', 'ID da recorrência', 'Recorrência até', 'ID', 'Versão',
  'Pago em', 'Vence em'];
function naturaSheet() {
  return fakeSheet('Janeiro 2027', [
    HEADER.slice(),
    ['Gasto', 'Natura cartão Madalena', 47.90, true, 'Variável', 'Compras', false,
     'serieNatura', '2027-03', 'prog-serieNatura-2027-01', 2, '', '']
  ]);
}
/* Snapshot como o formulário captura ao abrir: linha do servidor +
   marcador local de parcelas (só existe no aparelho). */
function naturaSnapshot(b, sheet) {
  const server = b.readSheet_(sheet, '2027-01')[0];
  return {
    id: String(server.id), revision: server.revision, mes: server.mes,
    pessoa: server.pessoa, tipo: server.tipo,
    categoria: server.categoria + ' [!PARCELAS:2027-01:3!]',
    categoriaDespesa: server.categoriaDespesa,
    valor: server.valor, pago: server.pago, venceEm: server.venceEm
  };
}
function dueEditBody(f, snapshot) {
  return {
    action: 'save', id: snapshot.id, uuid: snapshot.id, isCreate: false,
    mes: '2027-01', pessoa: '', tipo: 'Gasto',
    categoria: snapshot.categoria, categoriaDespesa: 'Compras',
    valor: 47.90, pago: true, venceEm: '2027-01-06',
    expectedFingerprint: f.entryFingerprint(snapshot),
    expectedRevision: snapshot.revision
  };
}

test('editar vencimento 06/01 da Natura salva sem conflito', () => {
  const sheet = naturaSheet();
  const b = loadBackend([sheet]);
  const f = loadFrontend();
  const result = b.save_(dueEditBody(f, naturaSnapshot(b, sheet)));
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.revision, 3);
  assert.strictEqual(sheet._rows[1][12], '2027-01-06');
});

test('snapshot envenenado conflita; restaurado o original, salva', () => {
  const sheet = naturaSheet();
  const b = loadBackend([sheet]);
  const f = loadFrontend();
  const original = naturaSnapshot(b, sheet);
  // Aparelho envenenado: já mostra o vencimento novo e revisão prevista.
  const poisoned = { ...original, venceEm: '2027-01-06', revision: original.revision + 1 };
  assert.throws(
    () => b.save_(dueEditBody(f, poisoned)),
    error => error.code === 'CONFLICT'
  );
  // Descartar restaura a fotografia original: a mesma edição passa.
  const result = b.save_(dueEditBody(f, original));
  assert.strictEqual(result.ok, true);
  assert.strictEqual(sheet._rows[1][12], '2027-01-06');
});

test('fila guarda a fotografia original e restaura em memória no conflito/descarte', () => {
  const ds = fs.readFileSync(path.join(root, 'data-service.js'), 'utf8');
  assert.ok(ds.includes('previousItemOverride'), 'requestWithOutbox recebe a fotografia original');
  assert.ok(ds.includes("requestWithOutbox(url, body, 'save', '', snapshot ? { ...snapshot } : null)"),
    'sendRawSave passa o snapshot de antes da edição');
  assert.ok(ds.includes('function restoreEntryInMemory'), 'restaura a linha em memória');
  assert.ok((ds.match(/restoreEntryInMemory\(/g) || []).length >= 3,
    'conflito e descarte restauram em memória');
});

test('mensagem de conflito não inventa offline nem outra pessoa', () => {
  const ds = fs.readFileSync(path.join(root, 'data-service.js'), 'utf8');
  assert.ok(!ds.includes('Sua edição offline não foi enviada'));
  assert.ok(ds.includes('a versão guardada neste aparelho não bate com a atual'));
});

console.log(passed + ' testes ok');
