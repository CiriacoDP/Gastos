/**
 * Meu dinheiro — anexos de contas e lançamentos.
 * Armazena os arquivos no Google Drive e os vínculos na aba "Documentos".
 * Requer o pequeno roteamento de ações em doPost() no arquivo Code.gs.
 */
const DOCUMENTS_SHEET_NAME = 'Documentos';
const DOCUMENTS_FOLDER_PROPERTY = 'MEU_DINHEIRO_DOCUMENTS_FOLDER_ID';
const DOCUMENTS_MAX_BYTES = 8 * 1024 * 1024; // 8 MB por arquivo
const DOCUMENTS_HEADERS = [
  'ID do documento', 'ID do lançamento', 'Mês', 'Nome do arquivo',
  'Tipo MIME', 'Tamanho (bytes)', 'ID do Drive', 'URL', 'Tipo de anexo',
  'Código de pagamento', 'Texto extraído', 'Status OCR', 'Criado em'
];

function documentsSheet_() {
  const ss = ss_();
  let sh = ss.getSheetByName(DOCUMENTS_SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(DOCUMENTS_SHEET_NAME);
    sh.getRange(1, 1, 1, DOCUMENTS_HEADERS.length)
      .setValues([DOCUMENTS_HEADERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.autoResizeColumns(1, DOCUMENTS_HEADERS.length);
  }
  return sh;
}

function documentsFolder_() {
  const props = PropertiesService.getScriptProperties();
  const savedId = props.getProperty(DOCUMENTS_FOLDER_PROPERTY);
  if (savedId) {
    try { return DriveApp.getFolderById(savedId); }
    catch (err) { props.deleteProperty(DOCUMENTS_FOLDER_PROPERTY); }
  }
  const folder = DriveApp.createFolder('Meu dinheiro - comprovantes e contas');
  props.setProperty(DOCUMENTS_FOLDER_PROPERTY, folder.getId());
  return folder;
}

function validateDocumentEntry_(entryId) {
  const ref = parseId_(entryId);
  if (!ref) throw new Error('Lançamento não encontrado. Salve a conta antes de anexar arquivos.');
  if (ref.row < 2 || ref.row > ref.sheet.getLastRow()) {
    throw new Error('O lançamento informado não existe mais. Atualize a lista.');
  }
  return ref;
}

function listDocuments_(d) {
  const entryId = String(d.entryId || '').trim();
  validateDocumentEntry_(entryId);
  const sh = documentsSheet_();
  const last = sh.getLastRow();
  const docs = [];
  if (last >= 2) {
    const rows = sh.getRange(2, 1, last - 1, DOCUMENTS_HEADERS.length).getValues();
    rows.forEach(function (r) {
      if (String(r[1]) !== entryId) return;
      docs.push({
        id: String(r[0]), entryId: String(r[1]), month: String(r[2]),
        name: String(r[3]), mimeType: String(r[4]), size: Number(r[5]) || 0,
        url: String(r[7]), kind: String(r[8] || ''),
        paymentCode: String(r[9] || ''), ocrText: String(r[10] || ''),
        ocrStatus: String(r[11] || 'não iniciado'), createdAt: r[12] instanceof Date
          ? Utilities.formatDate(r[12], Session.getScriptTimeZone(), 'dd/MM/yyyy HH:mm')
          : String(r[12] || '')
      });
    });
  }
  return { ok: true, documents: docs };
}

function uploadDocument_(d) {
  const entryId = String(d.entryId || '').trim();
  const ref = validateDocumentEntry_(entryId);
  const file = d.file || {};
  const name = String(file.name || 'anexo').replace(/[\\\\/:*?"<>|]/g, '_').slice(0, 150);
  const mimeType = String(file.mimeType || '').toLowerCase();
  const allowed = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
  if (allowed.indexOf(mimeType) < 0) {
    throw new Error('Formato não permitido. Use PDF, JPG, PNG ou WEBP.');
  }
  const encoded = String(file.base64 || '').replace(/^data:[^,]*,/, '');
  if (!encoded) throw new Error('O arquivo está vazio ou não foi enviado.');
  // Checagem aproximada antes de decodificar para evitar payloads excessivos.
  if (encoded.length > Math.ceil(DOCUMENTS_MAX_BYTES * 4 / 3) + 16) {
    throw new Error('O arquivo ultrapassa o limite de 8 MB.');
  }
  const bytes = Utilities.base64Decode(encoded);
  if (!bytes.length || bytes.length > DOCUMENTS_MAX_BYTES) {
    throw new Error('O arquivo ultrapassa o limite de 8 MB ou está vazio.');
  }

  const documentId = String(d.documentId || d.uuid || Utilities.getUuid()).trim();
  const sh = documentsSheet_();
  const last = sh.getLastRow();
  if (last >= 2) {
    const existing = sh.getRange(2, 1, last - 1, 1).getValues();
    const index = existing.findIndex(function (row) { return String(row[0]) === documentId; });
    if (index >= 0) {
      const saved = sh.getRange(index + 2, 1, 1, DOCUMENTS_HEADERS.length).getValues()[0];
      return { ok: true, duplicate: true, document: {
        id: String(saved[0]), entryId: String(saved[1]), month: String(saved[2]),
        name: String(saved[3]), mimeType: String(saved[4]), size: Number(saved[5]) || 0,
        url: String(saved[7]), kind: String(saved[8] || ''), paymentCode: String(saved[9] || ''),
        ocrText: String(saved[10] || ''), ocrStatus: String(saved[11] || 'não iniciado')
      }};
    }
  }
  const blob = Utilities.newBlob(bytes, mimeType, name);
  const driveFile = documentsFolder_().createFile(blob);
  const month = normMonth_(ref.sheet.getName()) || '';
  const kind = String(d.kind || 'documento').slice(0, 40);
  const paymentCode = String(d.paymentCode || '').trim().slice(0, 5000);
  sh.appendRow([
    documentId, entryId, month, name, mimeType, bytes.length,
    driveFile.getId(), driveFile.getUrl(), kind, paymentCode,
    '', 'pendente de leitura', new Date()
  ]);
  return {
    ok: true,
    document: {
      id: documentId, entryId: entryId, month: month, name: name,
      mimeType: mimeType, size: bytes.length, url: driveFile.getUrl(),
      kind: kind, paymentCode: paymentCode,
      ocrText: '', ocrStatus: 'pendente de leitura'
    }
  };
}

function deleteDocument_(d) {
  const documentId = String(d.documentId || '').trim();
  if (!documentId) throw new Error('Documento não informado.');
  const sh = documentsSheet_();
  const last = sh.getLastRow();
  if (last < 2) throw new Error('Documento não encontrado.');
  const rows = sh.getRange(2, 1, last - 1, DOCUMENTS_HEADERS.length).getValues();
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i][0]) !== documentId) continue;
    const driveId = String(rows[i][6] || '');
    if (driveId) {
      try { DriveApp.getFileById(driveId).setTrashed(true); }
      catch (err) { /* O registro ainda será removido se o arquivo já não existir. */ }
    }
    sh.deleteRow(i + 2);
    return { ok: true };
  }
  throw new Error('Documento não encontrado.');
}
