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
const MD = require('../schedules.js');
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
  const parse = vm.runInContext('s => JSON.parse(s)', sandbox);
  const json = x => parse(JSON.stringify(x));
  return {
    readSheet_: (sh, m) => sandbox.readSheet_(sh, m),
    save_: d => sandbox.save_(json(d)),
    handleScheduleAction_: d => sandbox.handleScheduleAction_(json(d))
  };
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
    getMaxRows: () => Math.max(rows.length, 100),
    getMaxColumns: () => 26,
    getLastColumn: () => Math.max(...rows.map(r => r.length), 0),
    getRange: (row, col, numRows, numCols) => ({
      getValue: () => (rows[row - 1] || [])[col - 1],
      getValues: () => Array.from({ length: numRows || 1 }, (_, i) =>
        Array.from({ length: numCols || 1 }, (_, j) => (rows[row + i - 1] || [])[col + j - 1] ?? '')),
      setValue(v) {
        while (rows.length < row) rows.push([]);
        rows[row - 1][col - 1] = v;
        return this;
      },
      setValues(values) {
        values.forEach((vals, i) => vals.forEach((v, j) => {
          while (rows.length < row + i) rows.push([]);
          rows[row + i - 1][col + j - 1] = v;
        }));
        return this;
      },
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
  assert.ok((ds.match(/restoreRefusedOperation\(/g) || []).length >= 5,
    'conflito e descarte restauram em memória');
});

test('mensagem de conflito não inventa offline nem outra pessoa', () => {
  const ds = fs.readFileSync(path.join(root, 'data-service.js'), 'utf8');
  assert.ok(!ds.includes('Sua edição offline não foi enviada'));
  assert.ok(ds.includes('a versão guardada neste aparelho não bate com a atual'));
});


/* Ocorrência parcelada: desenhada (fev) e linha real (jan) contra o
   backend fiel, incluindo o saveSchedule do mês pulado antes da
   edição — o caminho exato do formulário "só esta". */
function naturaSchedule() {
  return MD.normalizeSchedule({
    id: 'serieNatura', kind: 'parcela', descricao: 'Natura cartão Madalena',
    tipo: 'Gasto', valor: 47.90, categoriaDespesa: 'Compras',
    natureza: 'Variável', importante: false, mesInicial: '2027-01',
    mesFinal: '2027-03', parcelas: 3, mesesPulados: [], venceDia: null,
    revision: 1
  });
}
function seedSchedule(b) {
  const r = b.handleScheduleAction_({
    action: 'saveSchedule',
    schedule: MD.scheduleForBackend({ ...naturaSchedule(), revision: 0 }),
    expectedRevision: 0
  });
  assert.strictEqual(r.ok, true, JSON.stringify(r));
}
function skipMonth(b, monthKey) {
  const r = b.handleScheduleAction_({
    action: 'saveSchedule',
    schedule: MD.scheduleForBackend(MD.planSkipMonth(naturaSchedule(), monthKey)),
    expectedRevision: 1
  });
  assert.strictEqual(r.ok, true, JSON.stringify(r));
}

test('ocorrência desenhada: editar vencimento só esta cria a linha real', () => {
  const sheet = naturaSheet();
  const b = loadBackend([sheet]);
  seedSchedule(b);
  const drawn = MD.drawnOccurrences([naturaSchedule()], [], '2027-02')[0];
  assert.strictEqual(drawn._virtual, true);
  skipMonth(b, '2027-02');
  const result = b.save_({
    action: 'save', id: drawn.id, uuid: drawn.id, isCreate: true,
    mes: '2027-02', pessoa: '', tipo: 'Gasto',
    categoria: MD.encodeOccurrenceCategory(naturaSchedule()),
    categoriaDespesa: 'Compras', valor: 47.90, pago: false,
    venceEm: '2027-02-06', revision: 0
  });
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.created, true);
});

test('linha real da parcela: editar vencimento só esta salva sem conflito', () => {
  const sheet = naturaSheet();
  const b = loadBackend([sheet]);
  const f = loadFrontend();
  seedSchedule(b);
  skipMonth(b, '2027-01');
  const result = b.save_(dueEditBody(f, naturaSnapshot(b, sheet)));
  assert.strictEqual(result.ok, true);
  assert.strictEqual(sheet._rows[1][12], '2027-01-06');
});

test('operação recusada/bloqueada não envenena a próxima edição', () => {
  const ds = fs.readFileSync(path.join(root, 'data-service.js'), 'utf8');
  assert.ok(ds.includes('async function restoreRefusedOperation'),
    'restaura a linha quando a operação é recusada');
  assert.ok((ds.match(/restoreRefusedOperation\(/g) || []).length >= 5,
    'conflito, dependência bloqueada, recusa permanente e descarte restauram');
  assert.ok(ds.includes("operation.status === 'conflict' || operation.status === 'failed') continue"),
    'hidratar a fila não sobrepõe operação recusada ao estado da planilha');
  assert.ok(ds.includes('body.isCreate === true ? null : currentItem'),
    'criação/ocorrência desenhada não guarda a linha otimista como fotografia anterior');
});

console.log(passed + ' testes ok');
