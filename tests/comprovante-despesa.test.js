/* Comprovante só em despesa (2.37.1): entrada não mostra a seção
   de anexo ao criar nem ao editar; despesa mantém tudo.
   Rodar: node tests/comprovante-despesa.test.js */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const form = fs.readFileSync(path.join(root, 'app/form.js'), 'utf8');
const attachments = fs.readFileSync(path.join(root, 'app/attachments.js'), 'utf8');

/* A seção continua existindo (despesa usa), agora com id para esconder. */
assert.ok(html.includes('data-detail-section="attachment" id="attachmentSection"'),
  'seção de comprovante com id');
assert.ok(html.includes('id="attachmentPanel"'), 'painel de anexo continua');
assert.ok(html.includes('id="attachmentPasteBtn"'), 'colar comprovante continua');
assert.ok(html.includes('id="attachmentAddBtn"'), 'anexar arquivo continua');

/* setType esconde comprovante e o título do grupo na entrada.
   Vale para criar e editar, pois openSheet chama setType nos dois. */
assert.ok(form.includes("if($('attachmentSection'))$('attachmentSection').hidden=income;"),
  'seção escondida na entrada');
assert.ok(form.includes("if($('attachmentPanel'))$('attachmentPanel').hidden=income;"),
  'painel escondido na entrada');
assert.ok(form.includes("if($('paymentGroupTitle'))$('paymentGroupTitle').hidden=income;"),
  'título Pagamento e anexos some na entrada');
assert.ok(form.includes('setType(item?(item.tipo||\'Gasto\'):defaultType);'),
  'openSheet aplica setType ao criar e ao editar');

/* Nada de anexo escondido: colar/anexar e o envio ao salvar
   também param na entrada (ex.: trocou o tipo depois de preparar). */
assert.ok(attachments.includes("if(typeof type!=='undefined'&&type==='Entrada')return 0;"),
  'handleAttachmentFiles para na entrada');
assert.ok(attachments.includes("if(typeof type!=='undefined'&&type==='Entrada')return false;"),
  'colar comprovante para na entrada');
assert.ok(form.includes("type!=='Entrada'&&typeof attachmentStaged!=='undefined'"),
  'anexo preparado não é enviado ao salvar entrada');

console.log('comprovante-despesa.test.js: OK');
