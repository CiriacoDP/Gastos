/* Entrada já recebida na criação: o interruptor precisa aparecer
   também para Entrada e o valor marcado precisa ir para o lançamento.
   Rodar: node tests/entrada-recebida-criacao.test.js */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const form = fs.readFileSync(path.join(root, 'app/form.js'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'app/ui.js'), 'utf8');

assert.ok(html.includes('id="paidOnCreateName"'), 'nome do interruptor ajustável por tipo');
assert.ok(html.includes('id="paidOnCreateDesc"'), 'descrição do interruptor ajustável por tipo');
assert.ok(!form.includes("$('paidOnCreateWrap').hidden=t==='Entrada'"),
  'setType não esconde o interruptor na entrada nova');
assert.ok(!form.includes("$('paidOnCreateWrap').hidden=type==='Entrada'"),
  'openSheet não esconde o interruptor na entrada nova');
assert.ok(form.includes("pago:old?!!old.pago:$('paidOnCreate').checked"),
  'criação usa o interruptor para despesa e entrada');
assert.ok(form.includes("income?'Já recebida':'Já paga'"),
  'rótulo vira Já recebida na entrada');
assert.ok(ui.includes("$('paidOnCreate').checked=paid||received;"),
  'voz “recebi” já marca a entrada como recebida');

console.log('entrada-recebida-criacao.test.js: OK');
