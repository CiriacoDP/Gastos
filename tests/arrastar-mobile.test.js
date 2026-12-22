/* Arrastar tipo WhatsApp na lista mobile (2.40.0).
   Rodar: node tests/arrastar-mobile.test.js */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const ui = fs.readFileSync(path.join(root, 'app/ui.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'app/app.css'), 'utf8');

/* Opções reveladas atrás da linha, clicáveis. */
assert.ok(ui.includes('class="tx-swipe"') && ui.includes('class="tx-actions"'), 'invólucro e ações');
assert.ok(ui.includes('data-swipe-edit') && ui.includes('data-swipe-delete'), 'editar e excluir');
assert.ok(ui.includes("payLabel=item.pago?'Reabrir'"), 'paga/reabrir conforme estado');
/* Nada pelo arrasto: soltar só abre/fecha, ação é no clique. */
assert.ok(ui.includes("row.classList.add('swipe-open')"), 'soltar só revela');
assert.ok(ui.includes('setPendingDeleteState(true)'), 'excluir usa fluxo com Desfazer');
/* Dica uma vez só, respeitando reduzir movimento. */
assert.ok(ui.includes('md-swipe-hint-done'), 'dica uma vez');
assert.ok(ui.includes('prefers-reduced-motion: reduce'), 'respeita reduzir movimento');
assert.ok(ui.includes("activeView==='lancamentos')maybeSwipeHint()"), 'dica ao entrar em Despesas');
/* Só celular: marcador some e ações aparecem abaixo de 960px. */
assert.ok(css.includes('#fullList .pay-toggle,#incomeList .pay-toggle{display:none}'), 'marcador sai no celular');
assert.ok(css.includes('.tx-swipe{display:contents}'), 'desktop intacto');
assert.ok(css.includes('@keyframes swipeHint'), 'animação da dica');
console.log('arrastar-mobile: ok');
