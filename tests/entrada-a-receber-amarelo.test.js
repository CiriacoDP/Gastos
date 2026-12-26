/* Entrada a receber: só valor e seta amarelos, resto igual.
   Rodar: node tests/entrada-a-receber-amarelo.test.js */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const ui = fs.readFileSync(path.join(root, 'app/ui.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'app/app.css'), 'utf8');

assert.ok(ui.includes("const pendIn=isIncome&&!item.pago?' pend-in':'';"),
  'pend-in só em entrada não recebida');
assert.ok(ui.includes("'<span class=\"tx-ic '+(isIncome?'in':'out')+pendIn+'\">'"),
  'seta ganha pend-in');
assert.ok(ui.includes('class="tx-value num money\'+pendIn+\'"'),
  'valor ganha pend-in');
assert.ok(css.includes('#incomeList .tx-ic.in.pend-in{background:var(--amber-bg);color:var(--amber)}'),
  'seta amarela na lista de Entradas');
assert.ok(css.includes('#incomeList .tx-value.pend-in{color:var(--amber)}'),
  'valor amarelo na lista de Entradas');

console.log('entrada-a-receber-amarelo.test.js: OK');
