/* Editar lançamento em detalhes (opção A, 2.36.0).
   Rodar: node tests/edit-details.test.js */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const form = fs.readFileSync(path.join(root, 'app/form.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'app/app.css'), 'utf8');

const sections = ['type', 'description', 'amount', 'category', 'due', 'month',
  'nature', 'important', 'status', 'payment', 'attachment', 'recur'];
for (const key of sections) {
  assert.ok(html.includes(`data-detail-section="${key}"`), `seção ${key}`);
  assert.ok(html.includes(`data-detail-toggle="${key}"`), `linha ${key}`);
  assert.ok(html.includes(`data-detail-summary="${key}"`), `resumo ${key}`);
  assert.ok(html.includes(`data-detail-body="${key}"`), `corpo ${key}`);
}

/* Nenhuma função do formulário antigo some na reorganização. */
const controls = ['typeSeg', 'amount', 'fMonth', 'description', 'voiceBtn',
  'natureSeg', 'expenseCategory', 'dueDate', 'dueDateClear', 'paymentPanel',
  'paymentCodeInput', 'scanPaymentBtn', 'copyPaymentBtn', 'clearPaymentBtn',
  'attachmentPanel', 'attachmentFolderBtn', 'attachmentPasteBtn',
  'attachmentAddBtn', 'importantFlag', 'paidOnCreate', 'repeatMonthly',
  'repeatUntil', 'deferredInstallments', 'installmentCount', 'dueDay',
  'fPaidEdit', 'deleteBtn', 'deletePendingNote', 'cancelBtn', 'saveBtn'];
for (const id of controls) {
  const occurrences = html.split(`id="${id}"`).length - 1;
  assert.strictEqual(occurrences, 1, `${id} existe uma vez`);
}

assert.ok(html.includes('id="entryHeroAmount"'), 'valor herói');
assert.ok(html.includes('id="entryStatusPill"'), 'selo de status');
assert.ok(html.includes('id="detailPaidBtn"'), 'pílula marcar paga');
assert.ok(html.includes('id="detailCopyBtn"'), 'pílula copiar Pix');
assert.ok(html.includes('id="detailWhatsBtn"'), 'pílula WhatsApp');
assert.ok(html.indexOf('id="entryMenu"') < html.indexOf('id="deleteBtn"'),
  'excluir fica dentro do menu');
assert.ok(form.includes('setDetailMode(!!item)'),
  'detalhes só ao editar; lançamento novo segue aberto');
assert.ok(form.includes("openDetailSection(section?.classList.contains('open')?null:key)"),
  'tocar na linha abre só aquele campo');
assert.ok(css.includes('#entrySheet.detail-mode .detail-row'), 'linhas limpas no CSS');
assert.ok(css.includes('#entrySheet:not(.detail-mode) [data-detail-section="amount"]'),
  'lançamento novo mantém ordem anterior');

console.log('edit-details.test.js: OK');
