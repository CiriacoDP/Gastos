'use strict';
/* Testes do backend de anexos (docs/backend/documentos.gs) com Drive,
   planilha e propriedades simulados, mais helpers puros do front. */
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');

/* ---------- Drive simulado ---------- */
let seq = 0;
class FakeFolder {
  constructor(name, parent) {
    this.id = 'folder-' + (++seq);
    this.name = name;
    this.parent = parent || null;
    this.children = [];
    this.files = [];
    this.trashed = false;
    if (parent) parent.children.push(this);
  }
  getId() { return this.id; }
  getName() { return this.name; }
  isTrashed() { return this.trashed; }
  getParents() { return iterator(this.parent ? [this.parent] : []); }
  getFolders() { return iterator(this.children.slice()); }
  createFolder(name) { return new FakeFolder(name, this); }
  createFile(blob) {
    const file = {
      id: 'file-' + (++seq), name: blob.name, folder: this, blob,
      getId() { return this.id; },
      getBlob() { return { getBytes: () => blob.bytes || [] }; },
      getUrl() { return 'https://drive.example/' + this.id; },
      isTrashed() { return !!this.trashed; },
      setTrashed() { this.trashed = true; },
      setName(name) { this.name = name; },
      moveTo(folder) {
        this.folder.files = this.folder.files.filter(f => f !== this);
        this.folder = folder;
        folder.files.push(this);
      }
    };
    this.files.push(file);
    driveFiles.set(file.id, file);
    return file;
  }
}
function iterator(items) {
  let i = 0;
  return { hasNext: () => i < items.length, next: () => items[i++] };
}
const driveRoot = new FakeFolder('Meu Drive');
const contas = new FakeFolder('CONTAS', driveRoot);
const dez = new FakeFolder('12 DEZEMBRO', contas);
const ano2026 = new FakeFolder('2026', contas);
const nov = new FakeFolder('11 NOVEMBRO', ano2026);
const fora = new FakeFolder('Particular', driveRoot);
const driveFiles = new Map();
const allFolders = new Map();
(function register(folder) {
  allFolders.set(folder.id, folder);
  folder.children.forEach(register);
})(driveRoot);
const origCreateFolder = FakeFolder.prototype.createFolder;
FakeFolder.prototype.createFolder = function (name) {
  const folder = origCreateFolder.call(this, name);
  allFolders.set(folder.id, folder);
  return folder;
};

/* ---------- Planilha simulada ---------- */
class FakeSheet {
  constructor(name) { this.name = name; this.rows = []; }
  getName() { return this.name; }
  getLastRow() { return this.rows.length; }
  getRange(row, col, numRows, numCols) {
    const sheet = this;
    return {
      getValues() {
        const out = [];
        for (let r = 0; r < (numRows || 1); r++) {
          const line = [];
          for (let c = 0; c < (numCols || 1); c++) {
            line.push((sheet.rows[row - 1 + r] || [])[col - 1 + c] ?? '');
          }
          out.push(line);
        }
        return out;
      },
      setValues(values) {
        values.forEach((line, r) => {
          sheet.rows[row - 1 + r] = sheet.rows[row - 1 + r] || [];
          line.forEach((value, c) => { sheet.rows[row - 1 + r][col - 1 + c] = value; });
        });
        return this;
      },
      setFontWeight() { return this; }
    };
  }
  setFrozenRows() {}
  autoResizeColumns() {}
  appendRow(row) { this.rows.push(row.slice()); }
  deleteRow(row) { this.rows.splice(row - 1, 1); }
}
const monthSheet = new FakeSheet('Dezembro 2026');
monthSheet.rows = [['Tipo', 'Descrição'], ['Gasto', 'Conta de luz']];
const sheets = new Map([[monthSheet.name, monthSheet]]);
const properties = new Map();

const sandbox = {
  console,
  DriveApp: {
    getFolderById(id) {
      const folder = allFolders.get(id);
      if (!folder) throw new Error('not found');
      return folder;
    },
    getFoldersByName(name) {
      return iterator([...allFolders.values()].filter(f => f.name === name));
    },
    createFolder(name) {
      const folder = new FakeFolder(name, driveRoot);
      allFolders.set(folder.id, folder);
      return folder;
    },
    getFileById(id) {
      const file = driveFiles.get(id);
      if (!file) throw new Error('not found');
      return file;
    }
  },
  PropertiesService: {
    getScriptProperties: () => ({
      getProperty: key => properties.get(key) || null,
      setProperty: (key, value) => properties.set(key, value),
      deleteProperty: key => properties.delete(key)
    })
  },
  Utilities: {
    base64Decode: encoded => [...Buffer.from(encoded, 'base64')],
    base64Encode: bytes => Buffer.from(bytes.map(b => b & 0xff)).toString('base64'),
    newBlob: (bytes, mimeType, name) => ({ bytes, mimeType, name }),
    getUuid: () => 'uuid-' + (++seq),
    DigestAlgorithm: { SHA_256: 'SHA_256' },
    computeDigest: (algorithm, bytes) => [
      ...require('node:crypto').createHash('sha256').update(Buffer.from(bytes)).digest()
    ].map(b => (b > 127 ? b - 256 : b)),
    formatDate: () => '13/12/2026 06:40'
  },
  Session: { getScriptTimeZone: () => 'America/Cuiaba' },
  ss_: () => ({
    getSheetByName: name => sheets.get(name) || null,
    insertSheet(name) {
      const sheet = new FakeSheet(name);
      sheets.set(name, sheet);
      return sheet;
    }
  }),
  parseId_: id => (id === 'entry-1' ? { sheet: monthSheet, row: 2, id } : null),
  normMonth_: value => {
    const s = String(value || '').toLowerCase();
    if (s.startsWith('dezembro')) return '2026-12';
    return /^\d{4}-\d{2}$/.test(s) ? s : null;
  },
  strip_: value => String(value ?? '').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()
};
vm.createContext(sandbox);
vm.runInContext(
  fs.readFileSync(path.join(root, 'docs/backend/documentos.gs'), 'utf8'),
  sandbox
);

const pdf = Buffer.from('%PDF-teste').toString('base64');
function upload(extra) {
  return sandbox.uploadDocument_({
    entryId: 'entry-1',
    file: { name: 'comprovante.pdf', mimeType: 'application/pdf', base64: pdf },
    ...extra
  });
}

/* listFolders: raiz CONTAS e filhos diretos, sem sair da subárvore */
let listed = sandbox.listFolders_({});
assert.strictEqual(listed.folder.name, 'CONTAS');
assert.strictEqual(JSON.stringify(listed.folders.map(f => f.name).sort()),
  JSON.stringify(['12 DEZEMBRO', '2026']));
listed = sandbox.listFolders_({ parentId: ano2026.id });
assert.strictEqual(JSON.stringify(listed.folders.map(f => f.name)), JSON.stringify(['11 NOVEMBRO']));
assert.strictEqual(JSON.stringify(listed.path.map(p => p.name)), JSON.stringify(['CONTAS', '2026']));
assert.throws(
  () => sandbox.listFolders_({ parentId: fora.id }),
  error => error.code === 'FOLDER_UNAVAILABLE'
);

/* upload sem pasta: comportamento antigo, pasta fixa */
let result = upload({ documentId: 'doc-fixa' });
assert.strictEqual(result.document.folderPath, 'Meu dinheiro - comprovantes e contas');

/* upload com folderId dentro da CONTAS */
result = upload({ documentId: 'doc-escolhida', folderId: dez.id });
assert.strictEqual(result.document.folderPath, 'CONTAS › 12 DEZEMBRO');
assert.strictEqual(dez.files.length, 1);

/* upload com folderId fora da CONTAS: recusa revisável, nada gravado */
assert.throws(
  () => upload({ documentId: 'doc-fora', folderId: fora.id }),
  error => error.code === 'FOLDER_UNAVAILABLE'
);
assert.strictEqual(fora.files.length, 0);

/* pasta apagada entre anexo offline e sincronização: revisão, sem fallback */
const sumiu = new FakeFolder('Sumiu', contas);
allFolders.set(sumiu.id, sumiu);
sumiu.trashed = true;
assert.throws(
  () => upload({ documentId: 'doc-sumiu', folderId: sumiu.id }),
  error => error.code === 'FOLDER_UNAVAILABLE'
);
assert.throws(
  () => upload({ documentId: 'doc-inexistente', folderId: 'folder-9999' }),
  error => error.code === 'FOLDER_UNAVAILABLE'
);

/* pasta automática do mês: reaproveita a existente, inclusive arquivada */
result = upload({ documentId: 'doc-mes-atual', folderMode: 'month', folderMonth: '2026-12' });
assert.strictEqual(result.document.folderPath, 'CONTAS › 12 DEZEMBRO');
result = upload({ documentId: 'doc-mes-arquivado', folderMode: 'month', folderMonth: '2026-11' });
assert.strictEqual(result.document.folderPath, 'CONTAS › 2026 › 11 NOVEMBRO');
result = upload({ documentId: 'doc-mes-novo', folderMode: 'month', folderMonth: '2027-01' });
assert.strictEqual(result.document.folderPath, 'CONTAS › 01 JANEIRO');

/* idempotência e listagem com pasta */
const duplicate = upload({ documentId: 'doc-escolhida', folderId: dez.id });
assert.strictEqual(duplicate.duplicate, true);
assert.strictEqual(dez.files.length, 2); // doc-escolhida + doc-mes-atual
const docs = sandbox.listDocuments_({ entryId: 'entry-1' }).documents;
assert.ok(docs.length >= 5);
assert.ok(docs.every(d => 'folderPath' in d && 'folderId' in d));

/* exclusão continua funcionando */
sandbox.deleteDocument_({ documentId: 'doc-fixa' });
assert.ok(!sandbox.listDocuments_({ entryId: 'entry-1' }).documents
  .some(d => d.id === 'doc-fixa'));


/* ---------- caixa de entrada de comprovantes (Atalho do iOS) ---------- */
const inboxPdf = Buffer.from('%PDF-comprovante-picpay').toString('base64');
let inboxResult = sandbox.receiveInboxDocument_({
  file: { name: 'comprovante.pdf', mimeType: 'application/pdf', base64: inboxPdf }
});
assert.strictEqual(inboxResult.document.folderPath, 'CONTAS › Caixa de entrada');
assert.strictEqual(inboxResult.document.entryId, '');
const inboxId = inboxResult.document.id;
assert.ok(inboxId.startsWith('inbox-'));

/* reenvio do mesmo comprovante: idempotente pelo hash, sem duplicar */
const inboxAgain = sandbox.receiveInboxDocument_({
  file: { name: 'comprovante.pdf', mimeType: 'application/pdf', base64: inboxPdf }
});
assert.strictEqual(inboxAgain.duplicate, true);
assert.strictEqual(inboxAgain.document.id, inboxId);
assert.strictEqual(sandbox.listInboxDocuments_().documents.length, 1);

/* tipo inferido pela extensão quando o Atalho não manda mimeType */
const inboxImg = sandbox.receiveInboxDocument_({
  file: { name: 'foto.jpg', base64: Buffer.from('jpeg-bytes').toString('base64') }
});
assert.strictEqual(inboxImg.document.mimeType, 'image/jpeg');
assert.strictEqual(sandbox.listInboxDocuments_().documents.length, 2);

/* formato recusado e arquivo grande demais */
assert.throws(
  () => sandbox.receiveInboxDocument_({
    file: { name: 'x.txt', mimeType: 'text/plain', base64: Buffer.from('oi').toString('base64') }
  }),
  /Formato não permitido/
);

/* vincular: move e renomeia para a pasta do mês, grava o vínculo */
const linked = sandbox.linkInboxDocument_({
  documentId: inboxId, entryId: 'entry-1',
  name: 'Conta de luz.pdf', folderMode: 'month', folderMonth: '2026-12'
});
assert.strictEqual(linked.document.entryId, 'entry-1');
assert.strictEqual(linked.document.name, 'Conta de luz.pdf');
assert.strictEqual(linked.document.folderPath, 'CONTAS › 12 DEZEMBRO');
assert.ok(dez.files.some(f => f.name === 'Conta de luz.pdf'));
assert.strictEqual(sandbox.listInboxDocuments_().documents.length, 1);
assert.ok(sandbox.listDocuments_({ entryId: 'entry-1' }).documents
  .some(d => d.id === inboxId && d.name === 'Conta de luz.pdf'));

/* vincular de novo na mesma conta: idempotente; em outra, recusa */
const linkedAgain = sandbox.linkInboxDocument_({
  documentId: inboxId, entryId: 'entry-1', folderMode: 'month', folderMonth: '2026-12'
});
assert.strictEqual(linkedAgain.duplicate, true);
assert.strictEqual(dez.files.filter(f => f.name === 'Conta de luz.pdf').length, 1);

/* pasta fora da CONTAS no vínculo: recusa e nada se move */
assert.throws(
  () => sandbox.linkInboxDocument_({
    documentId: inboxImg.document.id, entryId: 'entry-1', folderId: fora.id
  }),
  error => error.code === 'FOLDER_UNAVAILABLE'
);
assert.strictEqual(sandbox.listInboxDocuments_().documents.length, 1);

/* PicPay compartilha sem tipo e com nome sem extensão: o formato é
   reconhecido pelo conteúdo e a extensão é completada no nome */
const sniffCases = [
  ['Comprovante', Buffer.from('%PDF-1.7 comprovante'), 'application/pdf', 'Comprovante.pdf'],
  ['Comprovante', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]), 'image/jpeg', 'Comprovante.jpg'],
  ['imagem', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 3]), 'image/png', 'imagem.png'],
  ['foto', Buffer.concat([Buffer.from('RIFF'), Buffer.from([4, 0, 0, 0]), Buffer.from('WEBP')]), 'image/webp', 'foto.webp'],
  ['IMG_0001', Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic')]), 'image/heic', 'IMG_0001.heic'],
  /* extensão errada é trocada pela do formato real */
  ['comprovante.png', Buffer.from('%PDF-1.4 outro'), 'application/pdf', 'comprovante.pdf']
];
sniffCases.forEach(([name, bytes, mimeType, expectedName]) => {
  const result = sandbox.receiveInboxDocument_({
    file: { name, base64: bytes.toString('base64') }
  });
  assert.strictEqual(result.document.mimeType, mimeType, name);
  assert.strictEqual(result.document.name, expectedName, name);
});

/* ---------- helpers puros do front ---------- */
const front = require(path.join(root, 'app/attachments.js'));
assert.strictEqual(front.attachmentMonthFolderName('2026-12'), '12 DEZEMBRO');
assert.strictEqual(front.attachmentMonthFolderName('2027-03'), '03 MARÇO');
assert.strictEqual(front.attachmentMonthFolderName('lixo'), '');
assert.strictEqual(front.attachmentMimeType({ name: 'a.JPG', type: '' }), 'image/jpeg');
assert.strictEqual(front.attachmentMimeType({ name: 'a.heic', type: 'image/heic' }), '');
assert.strictEqual(front.attachmentMimeType({ name: 'a.pdf', type: 'application/pdf' }), 'application/pdf');

/* nome do anexo: descrição do lançamento, editável, extensão correta */
assert.strictEqual(front.suggestedAttachmentName('Teste', 'application/pdf', 'image.jpg'), 'Teste.pdf');
assert.strictEqual(front.suggestedAttachmentName('Cartão Madalena', 'image/jpeg', 'image.jpg'), 'Cartão Madalena.jpg');
assert.strictEqual(front.suggestedAttachmentName('', 'image/jpeg', 'image.jpg'), 'Comprovante.jpg');
assert.strictEqual(front.suggestedAttachmentName('', 'application/pdf', 'boleto-luz.pdf'), 'boleto-luz.pdf');
assert.strictEqual(front.suggestedAttachmentName('Conta / luz', 'image/png', 'x.png'), 'Conta luz.png');
assert.strictEqual(front.normalizeAttachmentName('Meu nome', 'image/jpeg', 'Teste'), 'Meu nome.jpg');
assert.strictEqual(front.normalizeAttachmentName('Meu nome.png', 'image/jpeg', 'Teste'), 'Meu nome.jpg');
assert.strictEqual(front.normalizeAttachmentName('', 'application/pdf', 'Teste'), 'Teste.pdf');
assert.strictEqual(front.normalizeAttachmentName('  ', 'image/webp', ''), 'Comprovante.webp');

/* colar comprovante: tipo preferido da área de transferência e texto */
assert.strictEqual(front.attachmentClipboardType(['text/plain', 'image/png']), 'image/png');
assert.strictEqual(front.attachmentClipboardType(['image/jpeg', 'application/pdf']), 'application/pdf');
assert.strictEqual(front.attachmentClipboardType(['text/plain', 'text/html']), '');
assert.strictEqual(front.attachmentClipboardType([]), '');
assert.deepStrictEqual(front.wrapReceiptText('linha um\nlinha dois', 64), ['linha um', 'linha dois']);
assert.ok(front.wrapReceiptText('palavra '.repeat(30).trim(), 20).every(l => l.length <= 20));

/* payload do vínculo montado pelo front */
const linkPayload = front.inboxLinkPayload(
  { id: 'inbox-abc', name: 'comprovante.pdf', mimeType: 'application/pdf' },
  { id: 'entry-9', mes: '2026-12', categoria: 'Conta de luz' }
);
assert.strictEqual(linkPayload.action, 'linkInboxDocument');
assert.strictEqual(linkPayload.documentId, 'inbox-abc');
assert.strictEqual(linkPayload.entryId, 'entry-9');
assert.strictEqual(linkPayload.folderMode, 'month');
assert.strictEqual(linkPayload.folderMonth, '2026-12');

/* ---------- supor a conta pelo comprovante ---------- */
/* backend devolve o conteúdo só de comprovante sem vínculo */
const inboxContent = sandbox.getInboxDocumentContent_({
  documentId: inboxImg.document.id
});
assert.strictEqual(Buffer.from(inboxContent.base64, 'base64').toString(), 'jpeg-bytes');
assert.throws(
  () => sandbox.getInboxDocumentContent_({ documentId: inboxId }),
  /já foi vinculado/
);

/* comprovante sintético estilo PicPay: PDF com stream comprimido */
const zlib = require('node:zlib');
function syntheticReceiptPdf(lines) {
  const content = 'BT /F1 12 Tf ' + lines
    .map(line => '(' + line.replace(/([()\\])/g, '\\$1') + ') Tj T*')
    .join(' ') + ' ET';
  const stream = zlib.deflateSync(Buffer.from(content, 'latin1'));
  return Buffer.concat([
    Buffer.from('%PDF-1.7\n1 0 obj<</Length ' + stream.length +
      '/Filter/FlateDecode>>stream\n', 'latin1'),
    stream,
    Buffer.from('\nendstream endobj\n%%EOF', 'latin1')
  ]);
}
const receiptCandidates = [
  { id: 'e-luz', description: 'Energia elétrica', valorCents: 30622, pago: false, mes: '2026-12' },
  { id: 'e-agua', description: 'Água', valorCents: 30622, pago: false, mes: '2026-12' },
  { id: 'e-net', description: 'Internet fibra', valorCents: 11990, pago: false, mes: '2026-12' }
];
(async () => {
  const pdfBytes = syntheticReceiptPdf([
    'Comprovante de pagamento', 'Valor: R$ 119,90',
    'Data: 13/12/2026', 'Recebedor: Internet Fibra Telecom'
  ]);
  const text = await front.extractPdfText(new Uint8Array(pdfBytes));
  assert.ok(text.includes('R$ 119,90'), text);
  const parsed = front.parseReceiptText(text);
  assert.strictEqual(parsed.mainAmountCents, 11990);
  assert.deepStrictEqual(parsed.dates, ['2026-12-13']);

  /* único valor exato pendente + nome parecido: forte (automático) */
  let match = front.matchReceiptToEntries(parsed, receiptCandidates);
  assert.strictEqual(match.level, 'strong');
  assert.strictEqual(match.entry.id, 'e-net');

  /* dois valores iguais, nome decide com folga: só sugere */
  const ambiguous = front.parseReceiptText(
    'Valor: R$ 306,22 Data: 13/12/2026 Recebedor: Energia Eletrica SA');
  match = front.matchReceiptToEntries(ambiguous, receiptCandidates);
  assert.strictEqual(match.level, 'suggest');
  assert.strictEqual(match.entry.id, 'e-luz');
  assert.strictEqual(match.exactIds.length, 2);

  /* valor igual sem nome parecido: sugere a única, não vincula sozinho */
  const noName = front.parseReceiptText('Valor: R$ 119,90 Recebedor: XYZ');
  match = front.matchReceiptToEntries(noName, receiptCandidates);
  assert.strictEqual(match.level, 'suggest');
  assert.strictEqual(match.entry.id, 'e-net');

  /* sem valor igual: nada, fica manual como hoje */
  const noMatch = front.parseReceiptText('Valor: R$ 55,00 Recebedor: Padaria');
  match = front.matchReceiptToEntries(noMatch, receiptCandidates);
  assert.strictEqual(match.level, 'none');

  /* conta já paga nunca é vínculo automático */
  const paidOnly = front.matchReceiptToEntries(parsed, [
    { ...receiptCandidates[2], pago: true }
  ]);
  assert.strictEqual(paidOnly.level, 'suggest');

  console.log('documents.test.js: OK');
})().catch(error => { console.error(error); process.exit(1); });
