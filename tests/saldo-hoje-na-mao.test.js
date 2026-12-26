/* Card Saldo (2.45.0): número grande é Hoje na mão; embaixo a conta
   explicada — a receber, falta pagar e fecha o mês se receber tudo.
   Rodar: node tests/saldo-hoje-na-mao.test.js */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'app/ui.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'app/app.css'), 'utf8');
const core = fs.readFileSync(path.join(root, 'core.js'), 'utf8');

const hero = html.slice(html.indexOf('class="card hero"'), html.indexOf('id="kpiIncome"'));
assert.ok(hero.includes('<div class="label">Hoje na mão</div>'), 'rótulo do número grande');
assert.ok(hero.includes('class="value num money" id="kpiAvailableToday"'),
  'número grande é o Hoje na mão (e entra no ocultar valores)');
assert.ok(hero.includes('É isso que tem agora, sem depender de ninguém.'), 'frase da prévia');
assert.ok(hero.indexOf('id="kpiAvailableToday"') < hero.indexOf('id="heroTrend"'),
  'tendência continua abaixo do número grande');
assert.ok(hero.includes('A receber') && hero.includes('id="heroReceivable"'), 'linha A receber');
assert.ok(hero.includes('Falta pagar') && hero.includes('id="heroPending"'), 'linha Falta pagar');
assert.ok(hero.includes('Fecha o mês') && hero.includes('id="heroFinalBalance"'), 'rodapé Fecha o mês');
assert.ok(hero.includes('se receber tudo e não gastar mais nada'), 'condição do fechamento');
assert.ok(!hero.includes('Fecha o mês com'), 'fechamento não é mais o número grande');
assert.ok(!html.includes('id="kpiBalance"') && !ui.includes("$('kpiBalance')"),
  'sem resíduo do card antigo');

assert.ok(ui.includes("setMoney($('kpiAvailableToday'),totals.availableAfterPaid)"),
  'Hoje na mão = recebido − pago');
assert.ok(ui.includes("setMoney($('heroReceivable'),totals.pendingIncomeTotal"),
  'A receber = entradas pendentes');
assert.ok(ui.includes("setMoney($('heroPending'),totals.pendingExpenseTotal"),
  'Falta pagar = despesas pendentes');
assert.ok(ui.includes("setMoney($('heroFinalBalance'),totals.balance)"),
  'Fecha o mês = saldo total do mês');
assert.ok(core.includes('availableAfterPaid:receivedIncomeTotal-paidExpenseTotal'),
  'base do Hoje na mão no core');
assert.ok(core.includes('balance:incomeTotal-expenseTotal'), 'base do fechamento no core');

/* A conta da prévia: 476,37 + 57,47 − 0,00 = 533,84. */
const hoje = 476.37, receber = 57.47, falta = 0;
assert.ok(Math.abs((hoje + receber - falta) - 533.84) < 0.001, 'conta fecha');

/* Ocultar valores: todos os números do card são .money com data-v via
   setMoney, e a tendência some no modo privacidade. */
for (const id of ['kpiAvailableToday', 'heroReceivable', 'heroPending', 'heroFinalBalance']) {
  assert.ok(new RegExp('class="[^"]*\\bmoney\\b[^"]*" id="' + id + '"').test(hero),
    id + ' ocultável pelo olhinho');
}
assert.ok(ui.includes("svg.style.visibility=privacyMode?'hidden':'visible'"),
  'tendência escondida ao ocultar valores');
assert.ok(css.includes('.hero-line') && css.includes('.hero-final'),
  'linhas da conta estilizadas (celular e desktop)');

console.log('saldo-hoje-na-mao.test.js: OK');
