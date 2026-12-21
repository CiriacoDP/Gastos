/* Testes do campo de vencimento (2.31.0).
   Rodar: node tests/vencimento.test.js
   Cobre: programações (venceDia), backend da planilha (coluna sob demanda,
   campo ausente preserva, fingerprint legado) e relatório semanal
   (vencidas / vencem em 7 dias / sem data, cópia antiga). */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const MD = require('../schedules.js');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok -', name); }
  catch (error) { console.error('FALHOU -', name); throw error; }
}

/* ---------- programações ---------- */
test('venceDia normaliza e ocorrência desenhada calcula a data', () => {
  const s = MD.normalizeSchedule({
    id: 'abc123', kind: 'repetir', descricao: 'Luz', tipo: 'Gasto', valor: 100,
    mesInicial: '2026-12', mesFinal: '2027-03', parcelas: null, mesesPulados: [],
    venceDia: 10, revision: 1
  });
  assert.strictEqual(s.venceDia, 10);
  const drawn = MD.drawnOccurrences([s], [], '2027-01');
  assert.strictEqual(drawn[0].venceEm, '2027-01-10');
  const real = MD.materializedEntry(s, '2027-01', { pago: true });
  assert.strictEqual(real.venceEm, '2027-01-10');
});

test('dia 31 em mês curto cai no último dia', () => {
  assert.strictEqual(MD.dueDateForMonth('2027-02', 31), '2027-02-28');
  assert.strictEqual(MD.dueDateForMonth('2028-02', 31), '2028-02-29');
  assert.strictEqual(MD.dueDateForMonth('2027-04', 31), '2027-04-30');
  assert.strictEqual(MD.dueDateForMonth('2027-04', null), null);
});

test('programação antiga sem venceDia continua sem data', () => {
  const s = MD.normalizeSchedule({
    id: 'abc123', kind: 'parcela', descricao: 'TV', tipo: 'Gasto', valor: 100,
    mesInicial: '2026-12', mesFinal: '2027-02', parcelas: 3, mesesPulados: [], revision: 1
  });
  assert.strictEqual(s.venceDia, null);
  assert.strictEqual(MD.drawnOccurrences([s], [], '2027-01')[0].venceEm, null);
});

test('editar esta e próximas muda o dia só daí pra frente', () => {
  const s = MD.normalizeSchedule({
    id: 'abc123', kind: 'repetir', descricao: 'Luz', tipo: 'Gasto', valor: 100,
    mesInicial: '2026-10', mesFinal: '2027-03', parcelas: null, mesesPulados: [],
    venceDia: 10, revision: 2
  });
  const plan = MD.planEditNext(s, '2027-01', { venceDia: 15, mesFinal: '2027-03' }, 'novo123');
  assert.strictEqual(plan.truncated.venceDia, 10);
  assert.strictEqual(plan.truncated.mesFinal, '2026-12');
  assert.strictEqual(plan.created.venceDia, 15);
});

/* ---------- backend da planilha (Code.gs + categorias.gs + programacoes.gs) ---------- */
function loadBackend() {
  const root = path.join(__dirname, '..');
  const code = ['docs/backend/Code.gs', 'docs/backend/categorias.gs', 'docs/backend/programacoes.gs']
    .map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
  const sandbox = {
    console,
    Utilities: {
      formatDate: (d, tz, fmt) => {
        const pad = n => String(n).padStart(2, '0');
        if (fmt === 'yyyy-MM-dd') return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
        if (fmt === 'yyyy-MM') return d.getFullYear() + '-' + pad(d.getMonth() + 1);
        return '';
      },
      getUuid: () => 'uuid-teste'
    },
    Session: { getScriptTimeZone: () => 'America/Sao_Paulo' },
    SpreadsheetApp: { getActiveSpreadsheet: () => { throw new Error('sem planilha no teste'); } },
    ContentService: { createTextOutput: t => ({ setMimeType: () => t }), MimeType: { JSON: 'json' } },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return sandbox;
}

test('backend: normDue_ aceita ISO, DD/MM/YYYY e célula de data; recusa inexistente', () => {
  const b = loadBackend();
  assert.strictEqual(b.normDue_('2027-01-06'), '2027-01-06');
  assert.strictEqual(b.normDue_('06/01/2027'), '2027-01-06');
  assert.strictEqual(b.normDue_(vm.runInContext('new Date(2027, 0, 6)', b)), '2027-01-06');
  assert.strictEqual(b.normDue_('2027-02-31'), null);
  assert.strictEqual(b.normDue_(''), null);
  assert.strictEqual(b.normDue_(null), null);
});

test('backend: conta antiga sem coluna lê venceEm null; com coluna lê a data', () => {
  const b = loadBackend();
  const header = ['Tipo', 'Descrição', 'Valor', 'Pago', 'Natureza', 'Categoria da despesa',
    'Importante', 'ID da recorrência', 'Recorrência até', 'ID', 'Versão'];
  const row = ['Gasto', 'Luz', 100, false, 'Fixa', '', false, '', '', 'id1', 1];
  const sheet = { getName: () => 'Dezembro 2026', getDataRange: () => ({ getValues: () => [header, row] }) };
  assert.strictEqual(b.readSheet_(sheet, '2026-12')[0].venceEm, null);
  const sheet2 = {
    getName: () => 'Dezembro 2026',
    getDataRange: () => ({ getValues: () => [[...header, 'Vence em'], [...row, '2026-12-10']] })
  };
  assert.strictEqual(b.readSheet_(sheet2, '2026-12')[0].venceEm, '2026-12-10');
});

test('backend: fingerprint novo inclui vencimento e legado continua aceito', () => {
  const b = loadBackend();
  const item = {
    id: 'id1', mes: '2026-12', pessoa: '', tipo: 'Gasto', categoria: '[Fixa] Luz',
    categoriaDespesa: '', valor: 100, pago: false, venceEm: '2026-12-10'
  };
  const novo = b.entryFingerprint_(item);
  const legado = b.entryFingerprintLegacy_(item);
  assert.notStrictEqual(novo, legado);
  assert.strictEqual(b.fingerprintMatches_(item, novo, true), true);
  assert.strictEqual(b.fingerprintMatches_(item, legado, true), true);
  assert.strictEqual(b.fingerprintMatches_({ ...item, valor: 101 }, legado, true), false);
  const delNovo = b.entryDeleteFingerprint_(item);
  const delLegado = b.entryDeleteFingerprintLegacy_(item);
  assert.strictEqual(b.fingerprintMatches_(item, delNovo, false), true);
  assert.strictEqual(b.fingerprintMatches_(item, delLegado, false), true);
});

test('backend programações: venceDia valida, ausente preserva, inválido recusa', () => {
  const b = loadBackend();
  const base = vm.runInContext(`({
    id: 'abc123', kind: 'repetir', descricao: 'Luz', tipo: 'Gasto', valor: 100,
    categoriaDespesa: '', natureza: 'Fixa', importante: false,
    mesInicial: '2026-12', mesFinal: '2027-03', parcelas: null, mesesPulados: []
  })`, b);
  assert.strictEqual(b.validateSchedule_({ ...base, venceDia: 10 }).venceDia, 10);
  assert.strictEqual(b.validateSchedule_({ ...base, venceDia: null }).venceDia, null);
  assert.strictEqual(b.validateSchedule_(base).venceDia, undefined);
  assert.throws(() => b.validateSchedule_({ ...base, venceDia: 32 }));
  const row = b.scheduleToRow_({ ...base, venceDia: 10, revision: 1, updatedAt: '' });
  assert.strictEqual(row.length, 15);
  assert.strictEqual(row[14], 10);
  assert.strictEqual(b.scheduleFromRow_(row).venceDia, 10);
  assert.strictEqual(b.scheduleFromRow_(row.slice(0, 14)).venceDia, null);
});

/* ---------- relatório semanal ---------- */
function loadWeekly() {
  const root = path.join(__dirname, '..');
  const code = fs.readFileSync(path.join(root, 'services/weekly-report/Code.gs'), 'utf8');
  const sandbox = {
    console,
    Utilities: {
      formatDate: (d, tz, fmt) => {
        const pad = n => String(n).padStart(2, '0');
        if (fmt === 'yyyy-MM-dd' && tz === 'UTC') {
          return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
        }
        if (fmt === 'yyyy-MM-dd') return '2026-12-21';
        if (fmt === 'u') return '1';
        if (fmt === 'yyyy-MM-dd|u|HH:mm') return '2026-12-21|1|20:00';
        if (fmt === 'dd/MM/yyyy HH:mm') return '21/12/2026 20:00';
        return '2026-12-21';
      },
      getUuid: () => 'uuid-teste',
      computeDigest: () => [],
      base64EncodeWebSafe: () => 'hash',
      DigestAlgorithm: { SHA_256: 'sha' },
      Charset: { UTF_8: 'utf8' }
    },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'dono@exemplo.com' }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => '', setProperty() {} }) },
    SpreadsheetApp: {},
    ScriptApp: { getService: () => ({ getUrl: () => 'https://exemplo.invalid/' }), getProjectTriggers: () => [] },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    CacheService: { getScriptCache: () => ({ get: () => null, put() {} }) },
    MailApp: { getRemainingDailyQuota: () => 10, sendEmail() {} },
    HtmlService: { createHtmlOutput: () => ({ getAs: () => ({ setName() {} }) }) },
    ContentService: { createTextOutput: t => ({ setMimeType: () => t }), MimeType: { JSON: 'json' } }
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return sandbox;
}

test('relatório: vencidas, vencem em 7 dias e sem data pelas datas reais', () => {
  const w = loadWeekly();
  const entries = w.validateEntries_([
    { date: '2026-12-01', month: '2026-12', paid: false, type: 'Gasto', description: 'Luz vencida', category: 'Casa', dueDate: '2026-12-10', value: 100 },
    { date: '2026-12-01', month: '2026-12', paid: false, type: 'Gasto', description: 'Internet logo', category: 'Casa', dueDate: '2026-12-25', value: 80 },
    { date: '2026-12-01', month: '2026-12', paid: false, type: 'Gasto', description: 'Mercado sem data', category: 'Casa', value: 50 },
    { date: '2026-11-01', month: '2026-11', paid: false, type: 'Gasto', description: 'Antiga sem data', category: 'Casa', value: 40 },
    { date: '2026-12-01', month: '2026-12', paid: false, type: 'Gasto', description: 'Longe', category: 'Casa', dueDate: '2027-01-20', value: 60 }
  ]);
  const report = w.buildReport_(entries, 'previous_week', 'America/Sao_Paulo', new Date(), '', false, false);
  assert.ok(report.html.includes('Vencidas — resolver primeiro'));
  assert.ok(report.html.includes('Luz vencida'));
  assert.ok(report.html.includes('Vencem em 7 dias'));
  assert.ok(report.html.includes('Internet logo'));
  assert.ok(report.html.includes('Pendentes sem data'));
  assert.ok(report.html.includes('Mercado sem data'));
  assert.ok(report.html.includes('Antiga sem data'));
  assert.ok(!report.html.includes('Atrasadas'));
  assert.ok(report.text.includes('Vencidas:'));
});

test('relatório: cópia antiga sem dueDate cai em pendentes sem data', () => {
  const w = loadWeekly();
  const entries = w.validateEntries_([
    { date: '2026-12-01', month: '2026-12', paid: false, type: 'Gasto', description: 'Conta antiga', category: 'Casa', value: 70 }
  ]);
  assert.strictEqual(entries[0].dueDate, '');
  const report = w.buildReport_(entries, 'previous_week', 'America/Sao_Paulo', new Date(), '', false, false);
  assert.ok(report.html.includes('Pendentes sem data'));
  assert.ok(report.html.includes('Conta antiga'));
});

console.log('\nPASS ' + passed + ' testes');
