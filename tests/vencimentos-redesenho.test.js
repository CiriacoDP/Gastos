/* Vencimentos redesenhado (2.42.0), desktop e mobile.
   Rodar: node tests/vencimentos-redesenho.test.js */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'app/ui.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'app/app.css'), 'utf8');
let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok -', name); }

test('estrutura da prévia: layout, card da semana e faixa sem data', () => {
  for (const id of ['calGrid','calDayTitle','calDayHint','calDayList','calWeekCard','calWeekTotal','calWeekHint','calWeekNext','calNoDate','calNoDateText']) {
    assert.ok(html.includes(`id="${id}"`), `id ${id}`);
  }
  assert.ok(html.includes('class="cal-layout"'), 'layout em duas colunas');
  assert.ok(html.includes('Na semana'), 'card Na semana');
});

test('sem degradê: calendário no azul petróleo do app', () => {
  const calCss = css.slice(css.indexOf('.cal-layout{'), css.indexOf('/* Arrastar tipo WhatsApp'));
  assert.ok(!calCss.includes('gradient'), 'nada de degradê no calendário');
  assert.ok(calCss.includes('.cal-card{padding:1.125rem;background:var(--surface)}'), 'card na superfície do app');
  assert.ok(calCss.includes('.cal-day.selected .cal-day-num{background:var(--petrol)'), 'dia selecionado discreto');
  assert.ok(css.includes('.cal-layout{grid-template-columns:minmax(0,34rem) minmax(16rem,1fr)}'), 'desktop lado a lado');
});

test('pontinhos, lista do dia e próxima da semana', () => {
  assert.ok(ui.includes('cal-day-num'), 'número em círculo próprio');
  assert.ok(ui.includes('function calTxHTML'), 'linha limpa do dia');
  assert.ok(ui.includes("'Vence hoje'"), 'aviso vence hoje');
  assert.ok(ui.includes('Resto da semana livre.'), 'resto da semana');
  assert.ok(ui.includes('weekPending.find'), 'próxima conta da semana');
});

test('faixa de pendentes sem data leva às pendentes', () => {
  assert.ok(ui.includes('contas pendentes sem data de vencimento'), 'texto da faixa');
  assert.ok(ui.includes("$('calNoDate')?.addEventListener('click'"), 'clique da faixa');
  assert.ok(ui.includes(`document.querySelector('[data-filter="pend"]')?.click()`), 'cai no filtro Pendentes');
});

console.log(passed + ' testes passaram');
