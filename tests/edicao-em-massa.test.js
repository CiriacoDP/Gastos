/* Edição em massa só em Despesas (2.43.0) + formulário desktop contido.
   Rodar: node tests/edicao-em-massa.test.js */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const ui = fs.readFileSync(path.join(root, 'app/ui.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'app/app.css'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

/* Só Despesas: caixinha só na lista de despesas, Entradas intacta. */
assert.ok(ui.includes("listHTML(list,'Nenhuma despesa encontrada.',true)"), 'bulk só em Despesas');
assert.ok(ui.includes("listHTML(list,'Nenhuma entrada neste mês.')"), 'Entradas sem bulk');
assert.ok(ui.includes('bulk&&!isIncome'), 'caixinha nunca em entrada');
assert.ok(ui.includes("container.id==='fullList')bindBulkRows"), 'gestos só em Despesas');

/* Celular segura o dedo; computador caixinha no hover e Ctrl+clique; X sai. */
assert.ok(ui.includes('},450);'), 'segurar o dedo entra na seleção');
assert.ok(ui.includes("toggleBulkRow(row.dataset.edit,true)"), 'entra já marcada');
assert.ok(ui.includes('e.ctrlKey||e.metaKey'), 'Ctrl+clique marca');
assert.ok(css.includes('#fullList .tx:hover .bulk-check{display:grid}'), 'caixinha no hover desktop');
assert.ok(ui.includes("$('bulkClose')?.addEventListener('click',exitBulkSelection)"), 'X sai da seleção');
assert.ok(ui.includes("if(activeView!=='lancamentos')exitBulkSelection()"), 'sair da aba limpa seleção');

/* Só categoria, vencimento e paga/reabrir — sem nome em massa. */
assert.ok(html.includes('data-bulk-open="category"') && html.includes('data-bulk-open="due"') && html.includes('data-bulk-open="paid"'), 'três ações na barra');
assert.ok(!html.includes('bulkName') && !ui.includes('bulkName'), 'sem nome em massa');
assert.ok(ui.includes("applyBulkChange({category:"), 'aplica categoria');
assert.ok(ui.includes('applyBulkChange({due})') && ui.includes('applyBulkChange({due:null})'), 'aplica/limpa vencimento');
assert.ok(ui.includes('applyBulkChange({paid:true})') && ui.includes('applyBulkChange({paid:false})'), 'paga/reabrir');

/* Mesmo caminho de salvamento de sempre: fila, snapshot, materializar. */
assert.ok(ui.includes('await sendRawSave(updated,bulkSnapshot(item))'), 'salva com snapshot/fingerprint');
assert.ok(ui.includes('await queuePaymentChange(item.id,change.paid'), 'paga pela fila de pagamento');
assert.ok(ui.includes('materializeVirtualEntry(item,{categoriaDespesa:change.category})'), 'ocorrência desenhada materializa com categoria');
assert.ok(ui.includes('materializeVirtualEntry(item,{venceEm:change.due})'), 'ocorrência desenhada materializa com vencimento');
assert.ok(ui.includes("item.tipo!=='Entrada'"), 'nunca aplica em entrada');

/* Formulário desktop contido, mobile intacto. */
assert.ok(css.includes('@media (min-width:960px){\n  #overlay{padding:3rem 1.5rem}'), 'respiro só desktop');
assert.ok(css.includes('#overlay .sheet{width:min(30rem,100%);max-width:30rem;max-height:min(44rem,calc(100dvh - 6rem))}'), 'janela contida centralizada');
console.log('edicao-em-massa: ok');
