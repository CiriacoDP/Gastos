/**
 * Meu dinheiro — anexos de contas e lançamentos.
 * Armazena os arquivos no Google Drive e os vínculos na aba "Documentos".
 * Requer o roteamento de ações em doPost() no arquivo Code.gs:
 * listDocuments, listMonthDocuments, uploadDocument, deleteDocument,
 * listFolders e a caixa
 * de entrada de comprovantes (receiveInboxDocument, listInboxDocuments,
 * getInboxDocumentContent, linkInboxDocument) usada pelo Atalho do iOS.
 *
 * Escolha de pasta: restrita à subárvore da pasta "CONTAS" do dono da
 * planilha. Sem folderId/folderMode, o comportamento antigo é mantido
 * (pasta fixa "Meu dinheiro - comprovantes e contas"), então versões
 * antigas do app e operações já enfileiradas continuam funcionando.
 */
const DOCUMENTS_SHEET_NAME = 'Documentos';
const DOCUMENTS_FOLDER_PROPERTY = 'MEU_DINHEIRO_DOCUMENTS_FOLDER_ID';
const DOCUMENTS_CONTAS_PROPERTY = 'MEU_DINHEIRO_CONTAS_FOLDER_ID';
const DOCUMENTS_CONTAS_NAME = 'CONTAS';
const DOCUMENTS_MAX_BYTES = 8 * 1024 * 1024; // 8 MB por arquivo
const DOCUMENTS_FOLDER_LIST_LIMIT = 200;
const DOCUMENTS_INBOX_NAME = 'Caixa de entrada';
const DOCUMENTS_INBOX_KIND = 'caixa-de-entrada';
const DOCUMENTS_HEADERS = [
  'ID do documento', 'ID do lançamento', 'Mês', 'Nome do arquivo',
  'Tipo MIME', 'Tamanho (bytes)', 'ID do Drive', 'URL', 'Tipo de anexo',
  'Código de pagamento', 'Texto extraído', 'Status OCR', 'Criado em',
  'Pasta', 'ID da pasta'
];
const DOCUMENTS_MONTH_NAMES = [
  'JANEIRO', 'FEVEREIRO', 'MARÇO', 'ABRIL', 'MAIO', 'JUNHO',
  'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO'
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
    return sh;
  }
  // Aba antiga: completa o cabeçalho com as colunas novas, sem mexer nos dados.
  const current = sh.getRange(1, 1, 1, DOCUMENTS_HEADERS.length).getValues()[0];
  let changed = false;
  DOCUMENTS_HEADERS.forEach(function (title, i) {
    if (!String(current[i] || '').trim()) { current[i] = title; changed = true; }
  });
  if (changed) {
    sh.getRange(1, 1, 1, DOCUMENTS_HEADERS.length)
      .setValues([current]).setFontWeight('bold');
  }
  return sh;
}

function documentsFolder_() {
  const props = PropertiesService.getScriptProperties();
  const savedId = props.getProperty(DOCUMENTS_FOLDER_PROPERTY);
  if (savedId) {
    try {
      const saved = DriveApp.getFolderById(savedId);
      if (!saved.isTrashed()) return saved;
    } catch (err) { /* recria abaixo */ }
    props.deleteProperty(DOCUMENTS_FOLDER_PROPERTY);
  }
  const folder = DriveApp.createFolder('Meu dinheiro - comprovantes e contas');
  props.setProperty(DOCUMENTS_FOLDER_PROPERTY, folder.getId());
  return folder;
}

/* Erro revisável: a operação fica preservada na fila do app
   (Ajustes > Dados) em vez de sumir ou cair em outra pasta em silêncio. */
function folderError_(message) {
  const error = new Error(message);
  error.code = 'FOLDER_UNAVAILABLE';
  return error;
}

/* Raiz permitida: a pasta "CONTAS" do dono da planilha.
   O ID fica guardado nas propriedades; se a pasta sumir ou for
   renomeada, procura de novo pelo nome antes de desistir. */
function contasRoot_(createIfMissing) {
  const props = PropertiesService.getScriptProperties();
  const savedId = props.getProperty(DOCUMENTS_CONTAS_PROPERTY);
  if (savedId) {
    try {
      const saved = DriveApp.getFolderById(savedId);
      if (!saved.isTrashed() && strip_(saved.getName()) === 'contas') return saved;
    } catch (err) { /* procura pelo nome abaixo */ }
    props.deleteProperty(DOCUMENTS_CONTAS_PROPERTY);
  }
  const found = DriveApp.getFoldersByName(DOCUMENTS_CONTAS_NAME);
  while (found.hasNext()) {
    const folder = found.next();
    if (folder.isTrashed()) continue;
    props.setProperty(DOCUMENTS_CONTAS_PROPERTY, folder.getId());
    return folder;
  }
  if (!createIfMissing) return null;
  const created = DriveApp.createFolder(DOCUMENTS_CONTAS_NAME);
  props.setProperty(DOCUMENTS_CONTAS_PROPERTY, created.getId());
  return created;
}

/* Caminho da pasta até a raiz CONTAS (inclusive), ou null se a pasta
   estiver fora da subárvore permitida. Sobe pelos pais com teto de
   profundidade e proteção contra ciclo. */
function folderPathToContas_(folder, root) {
  const rootId = root.getId();
  const queue = [{ folder: folder, path: [folder] }];
  const seen = {};
  seen[folder.getId()] = true;
  while (queue.length) {
    const current = queue.shift();
    if (current.folder.getId() === rootId) {
      return current.path.slice().reverse().map(function (f) {
        return { id: f.getId(), name: f.getName() };
      });
    }
    if (current.path.length > 20) continue;
    const parents = current.folder.getParents();
    while (parents.hasNext()) {
      const parent = parents.next();
      if (seen[parent.getId()]) continue;
      seen[parent.getId()] = true;
      queue.push({ folder: parent, path: current.path.concat([parent]) });
    }
  }
  return null;
}

/* Valida uma pasta escolhida: existe, não está na lixeira e está
   dentro da CONTAS. Devolve { folder, path }. */
function validateContasFolder_(folderId) {
  const id = String(folderId || '').trim();
  if (!id) throw folderError_('Pasta de destino não informada.');
  const root = contasRoot_(false);
  if (!root) {
    throw folderError_('A pasta CONTAS não foi encontrada no Drive. ' +
      'O anexo ficou preservado para revisão.');
  }
  let folder;
  try { folder = DriveApp.getFolderById(id); }
  catch (err) {
    throw folderError_('A pasta escolhida não existe mais no Drive. ' +
      'O anexo ficou preservado para revisão: escolha outra pasta e tente de novo.');
  }
  if (folder.isTrashed()) {
    throw folderError_('A pasta escolhida está na lixeira do Drive. ' +
      'O anexo ficou preservado para revisão: escolha outra pasta e tente de novo.');
  }
  const path = folderPathToContas_(folder, root);
  if (!path) {
    throw folderError_('A pasta escolhida fica fora da CONTAS e não pode ' +
      'receber anexos. O anexo ficou preservado para revisão.');
  }
  return { folder: folder, path: path };
}

function childFolders_(folder) {
  const out = [];
  const it = folder.getFolders();
  while (it.hasNext() && out.length < DOCUMENTS_FOLDER_LIST_LIMIT) {
    const child = it.next();
    if (child.isTrashed()) continue;
    out.push({ id: child.getId(), name: child.getName() });
  }
  out.sort(function (a, b) { return a.name.localeCompare(b.name, 'pt-BR'); });
  return { folders: out, truncated: it.hasNext() };
}

/* Lista só as subpastas diretas da pasta pedida (ou da CONTAS, sem
   parentId). Nunca lista o Drive inteiro. */
function listFolders_(d) {
  const root = contasRoot_(false);
  if (!root) {
    return { ok: true, root: null, folder: null, path: [], folders: [],
      message: 'A pasta CONTAS não foi encontrada no Drive.' };
  }
  const parentId = String((d && d.parentId) || '').trim();
  const target = parentId
    ? validateContasFolder_(parentId)
    : { folder: root, path: [{ id: root.getId(), name: root.getName() }] };
  const children = childFolders_(target.folder);
  return {
    ok: true,
    root: { id: root.getId(), name: root.getName() },
    folder: { id: target.folder.getId(), name: target.folder.getName() },
    path: target.path,
    folders: children.folders,
    truncated: children.truncated
  };
}

function monthFolderName_(month) {
  const m = String(month || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return '';
  const name = DOCUMENTS_MONTH_NAMES[Number(m[2]) - 1];
  return name ? m[2] + ' ' + name : '';
}

/* Pasta automática do mês dentro da CONTAS. Procura a pasta do mês já
   existente (direto na CONTAS, dentro da pasta do ano ou de
   "Anos anteriores") antes de criar uma nova direto na CONTAS,
   que é onde o mês corrente fica. */
function monthFolder_(month) {
  const root = contasRoot_(true);
  const wanted = monthFolderName_(month);
  if (!wanted) throw folderError_('Mês do lançamento inválido para a pasta automática.');
  const wantedKey = strip_(wanted);
  const year = String(month).slice(0, 4);

  const direct = childFolders_(root).folders;
  for (const f of direct) {
    if (strip_(f.name) === wantedKey) return validateContasFolder_(f.id);
  }
  // Meses anteriores podem estar arquivados: CONTAS > 2026 > 11 NOVEMBRO
  // ou CONTAS > Anos anteriores > 2025 > 11 NOVEMBRO.
  const containers = direct.filter(function (f) {
    const key = strip_(f.name);
    return key === year || key === 'anos anteriores';
  });
  for (const container of containers) {
    const containerFolder = DriveApp.getFolderById(container.id);
    const level1 = childFolders_(containerFolder).folders;
    for (const f of level1) {
      if (strip_(f.name) === wantedKey) return validateContasFolder_(f.id);
    }
    if (strip_(container.name) === 'anos anteriores') {
      const yearFolder = level1.filter(function (f) { return strip_(f.name) === year; })[0];
      if (yearFolder) {
        const level2 = childFolders_(DriveApp.getFolderById(yearFolder.id)).folders;
        for (const f of level2) {
          if (strip_(f.name) === wantedKey) return validateContasFolder_(f.id);
        }
      }
    }
  }
  const created = root.createFolder(wanted);
  return {
    folder: created,
    path: [
      { id: root.getId(), name: root.getName() },
      { id: created.getId(), name: created.getName() }
    ]
  };
}

/* Resolve a pasta de destino do upload:
   - folderMode 'month': pasta do mês do lançamento dentro da CONTAS;
   - folderId: pasta escolhida, validada dentro da CONTAS;
   - nenhum dos dois: pasta fixa antiga (compatibilidade). */
function resolveUploadFolder_(d, entryMonth) {
  if (String(d.folderMode || '') === 'month') {
    return monthFolder_(String(d.folderMonth || entryMonth || ''));
  }
  if (String(d.folderId || '').trim()) {
    return validateContasFolder_(d.folderId);
  }
  const folder = documentsFolder_();
  return { folder: folder, path: [{ id: folder.getId(), name: folder.getName() }] };
}

function validateDocumentEntry_(entryId) {
  const ref = parseId_(entryId);
  if (!ref) throw new Error('Lançamento não encontrado. Salve a conta antes de anexar arquivos.');
  if (ref.row < 2 || ref.row > ref.sheet.getLastRow()) {
    throw new Error('O lançamento informado não existe mais. Atualize a lista.');
  }
  return ref;
}

function documentFromRow_(r) {
  return {
    id: String(r[0]), entryId: String(r[1]), month: String(r[2]),
    name: String(r[3]), mimeType: String(r[4]), size: Number(r[5]) || 0,
    url: String(r[7]), kind: String(r[8] || ''),
    paymentCode: String(r[9] || ''), ocrText: String(r[10] || ''),
    ocrStatus: String(r[11] || 'não iniciado'),
    createdAt: r[12] instanceof Date
      ? Utilities.formatDate(r[12], Session.getScriptTimeZone(), 'dd/MM/yyyy HH:mm')
      : String(r[12] || ''),
    folderPath: String(r[13] || ''), folderId: String(r[14] || '')
  };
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
      docs.push(documentFromRow_(r));
    });
  }
  return { ok: true, documents: docs };
}

function listMonthDocuments_(d) {
  var month = String(d.month || '').trim();
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('Mês inválido para listar comprovantes.');
  var sh = documentsSheet_();
  var last = sh.getLastRow();
  var docs = [];
  if (last >= 2) {
    var rows = sh.getRange(2, 1, last - 1, DOCUMENTS_HEADERS.length).getValues();
    rows.forEach(function (r) {
      if (String(r[2]) !== month) return;
      if (!String(r[1] || '').trim()) return; // caixa de entrada sem vínculo fica fora
      docs.push(documentFromRow_(r));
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
      return { ok: true, duplicate: true, document: documentFromRow_(saved) };
    }
  }

  const month = normMonth_(ref.sheet.getName()) || '';
  // Pasta validada antes de criar o arquivo: se ela sumiu entre o anexo
  // offline e a sincronização, o erro é revisável e nada é gravado.
  const destination = resolveUploadFolder_(d, month);
  const folderPath = destination.path.map(function (p) { return p.name; }).join(' › ');
  const blob = Utilities.newBlob(bytes, mimeType, name);
  const driveFile = destination.folder.createFile(blob);
  const kind = String(d.kind || 'documento').slice(0, 40);
  const paymentCode = String(d.paymentCode || '').trim().slice(0, 5000);
  sh.appendRow([
    documentId, entryId, month, name, mimeType, bytes.length,
    driveFile.getId(), driveFile.getUrl(), kind, paymentCode,
    '', 'pendente de leitura', new Date(),
    folderPath, destination.folder.getId()
  ]);
  return {
    ok: true,
    document: {
      id: documentId, entryId: entryId, month: month, name: name,
      mimeType: mimeType, size: bytes.length, url: driveFile.getUrl(),
      kind: kind, paymentCode: paymentCode,
      ocrText: '', ocrStatus: 'pendente de leitura',
      folderPath: folderPath, folderId: destination.folder.getId()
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

/* ---------- caixa de entrada de comprovantes ----------
   O Atalho do iOS ("Enviar pro Meu dinheiro") manda o comprovante sem
   vínculo: o arquivo cai em CONTAS › Caixa de entrada e ganha uma linha
   na aba Documentos sem lançamento. Depois, no app, Diego escolhe a
   conta e linkInboxDocument move/renomeia o arquivo para a pasta
   escolhida da CONTAS e grava o vínculo, sem duplicar. */
function inboxFolder_() {
  const root = contasRoot_(true);
  const wanted = strip_(DOCUMENTS_INBOX_NAME);
  const children = childFolders_(root).folders;
  for (const f of children) {
    if (strip_(f.name) === wanted) return validateContasFolder_(f.id);
  }
  const created = root.createFolder(DOCUMENTS_INBOX_NAME);
  return {
    folder: created,
    path: [
      { id: root.getId(), name: root.getName() },
      { id: created.getId(), name: created.getName() }
    ]
  };
}

function documentMimeType_(file) {
  // Tira parâmetros ("application/pdf; charset=...") e aceita apelidos.
  let mimeType = String((file && file.mimeType) || '')
    .toLowerCase().split(';')[0].trim();
  if (mimeType === 'image/jpg' || mimeType === 'image/pjpeg') mimeType = 'image/jpeg';
  if (mimeType === 'application/x-pdf') mimeType = 'application/pdf';
  const allowed = ['application/pdf', 'image/jpeg', 'image/png',
    'image/webp', 'image/heic', 'image/heif'];
  if (allowed.indexOf(mimeType) >= 0) return mimeType;
  // O Atalho nem sempre sabe o tipo: infere pela extensão do nome.
  const name = String((file && file.name) || '').toLowerCase().trim();
  if (/\.pdf$/.test(name)) return 'application/pdf';
  if (/\.jpe?g$/.test(name)) return 'image/jpeg';
  if (/\.png$/.test(name)) return 'image/png';
  if (/\.webp$/.test(name)) return 'image/webp';
  if (/\.heic$/.test(name)) return 'image/heic';
  if (/\.heif$/.test(name)) return 'image/heif';
  return '';
}

/* Reconhece o formato pelos primeiros bytes do arquivo. É o caminho
   principal do Atalho: o PicPay compartilha o comprovante sem tipo e
   com nome sem extensão ("Comprovante"), então nome/MIME não bastam.
   Bytes do Apps Script são assinados (-128..127): normaliza com & 0xff. */
function sniffDocumentMimeType_(bytes) {
  const b = [];
  for (let i = 0; i < Math.min(bytes.length, 16); i++) b.push(bytes[i] & 0xff);
  const text = function (from, to) {
    return String.fromCharCode.apply(null, b.slice(from, to));
  };
  if (text(0, 5) === '%PDF-') return 'application/pdf';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && text(1, 4) === 'PNG') return 'image/png';
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'image/webp';
  if (text(4, 8) === 'ftyp') {
    const brand = text(8, 12);
    if (['heic', 'heix', 'hevc', 'heim', 'heis', 'hevm', 'hevs']
      .indexOf(brand) >= 0) return 'image/heic';
    if (['mif1', 'mif2', 'msf1', 'heif'].indexOf(brand) >= 0) return 'image/heif';
  }
  return '';
}

function decodeDocumentFile_(file) {
  const encoded = String((file && file.base64) || '').replace(/^data:[^,]*,/, '');
  if (!encoded) throw new Error('O arquivo está vazio ou não foi enviado.');
  if (encoded.length > Math.ceil(DOCUMENTS_MAX_BYTES * 4 / 3) + 16) {
    throw new Error('O arquivo ultrapassa o limite de 8 MB.');
  }
  const bytes = Utilities.base64Decode(encoded);
  if (!bytes.length || bytes.length > DOCUMENTS_MAX_BYTES) {
    throw new Error('O arquivo ultrapassa o limite de 8 MB ou está vazio.');
  }
  // Conteúdo manda: se os bytes dizem o formato, ele vale mesmo com
  // nome sem extensão ou tipo errado; senão, cai para tipo/extensão.
  const mimeType = sniffDocumentMimeType_(bytes) || documentMimeType_(file);
  if (!mimeType) {
    throw new Error('Formato não permitido. Use PDF, JPG, PNG, WEBP ou HEIC.');
  }
  return { mimeType: mimeType, bytes: bytes };
}

function findDocumentRow_(documentId) {
  const sh = documentsSheet_();
  const last = sh.getLastRow();
  if (last < 2) return null;
  const rows = sh.getRange(2, 1, last - 1, DOCUMENTS_HEADERS.length).getValues();
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i][0]) === String(documentId)) {
      return { sheet: sh, row: i + 2, values: rows[i] };
    }
  }
  return null;
}

/* Recebe comprovante avulso (Atalho do iOS). Idempotente: sem
   documentId, o ID é o hash do conteúdo, então reenviar o mesmo
   comprovante devolve o já registrado em vez de duplicar. */
function receiveInboxDocument_(d) {
  const file = d.file || {};
  const decoded = decodeDocumentFile_(file);
  let name = String(file.name || 'comprovante').replace(/[\\\\/:*?"<>|]/g, '_').trim().slice(0, 150);
  // Extensão sempre a do formato real: completa a que falta ("Comprovante"
  // vira "Comprovante.pdf") e troca a errada.
  const ext = { 'application/pdf': '.pdf', 'image/jpeg': '.jpg',
    'image/png': '.png', 'image/webp': '.webp',
    'image/heic': '.heic', 'image/heif': '.heif' }[decoded.mimeType] || '';
  if (ext && name.toLowerCase().slice(-ext.length) !== ext &&
      !(ext === '.jpg' && /\.jpeg$/i.test(name))) {
    name = name.replace(/\.(pdf|jpe?g|png|webp|heic|heif)$/i, '') + ext;
  }
  let documentId = String(d.documentId || d.uuid || '').trim();
  if (!documentId) {
    const digest = Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256, decoded.bytes);
    documentId = 'inbox-' + digest.map(function (b) {
      return ('0' + (b & 0xff).toString(16)).slice(-2);
    }).join('');
  }
  const existing = findDocumentRow_(documentId);
  if (existing) {
    return { ok: true, duplicate: true, document: documentFromRow_(existing.values) };
  }
  const destination = inboxFolder_();
  const folderPath = destination.path.map(function (p) { return p.name; }).join(' › ');
  const blob = Utilities.newBlob(decoded.bytes, decoded.mimeType, name);
  const driveFile = destination.folder.createFile(blob);
  documentsSheet_().appendRow([
    documentId, '', '', name, decoded.mimeType, decoded.bytes.length,
    driveFile.getId(), driveFile.getUrl(), DOCUMENTS_INBOX_KIND, '',
    '', 'aguardando vínculo', new Date(),
    folderPath, destination.folder.getId()
  ]);
  return {
    ok: true,
    document: {
      id: documentId, entryId: '', month: '', name: name,
      mimeType: decoded.mimeType, size: decoded.bytes.length,
      url: driveFile.getUrl(), kind: DOCUMENTS_INBOX_KIND,
      folderPath: folderPath, folderId: destination.folder.getId()
    }
  };
}

function listInboxDocuments_() {
  const sh = documentsSheet_();
  const last = sh.getLastRow();
  const docs = [];
  if (last >= 2) {
    const rows = sh.getRange(2, 1, last - 1, DOCUMENTS_HEADERS.length).getValues();
    rows.forEach(function (r) {
      if (String(r[1] || '').trim()) return;
      if (String(r[8] || '') !== DOCUMENTS_INBOX_KIND) return;
      docs.push(documentFromRow_(r));
    });
  }
  return { ok: true, documents: docs };
}

/* Devolve o conteúdo de um comprovante ainda sem vínculo para o app
   ler o texto do PDF no aparelho e supor a conta (valor + recebedor).
   Só comprovante da caixa de entrada, ainda sem lançamento, e só até
   3 MB — comprovante de banco tem dezenas de KB; arquivo maior segue
   no vínculo manual, sem baixar nada. */
const DOCUMENTS_INBOX_READ_MAX_BYTES = 3 * 1024 * 1024;
function getInboxDocumentContent_(d) {
  const documentId = String(d.documentId || '').trim();
  if (!documentId) throw new Error('Comprovante não informado.');
  const found = findDocumentRow_(documentId);
  if (!found) throw new Error('Comprovante não encontrado na caixa de entrada.');
  const row = found.values;
  if (String(row[1] || '').trim() ||
      String(row[8] || '') !== DOCUMENTS_INBOX_KIND) {
    throw new Error('Este comprovante já foi vinculado.');
  }
  const driveId = String(row[6] || '');
  if (!driveId) throw new Error('Arquivo do comprovante não encontrado no Drive.');
  const driveFile = DriveApp.getFileById(driveId);
  if (driveFile.isTrashed()) {
    throw new Error('O arquivo do comprovante está na lixeira do Drive.');
  }
  const blob = driveFile.getBlob();
  const bytes = blob.getBytes();
  if (bytes.length > DOCUMENTS_INBOX_READ_MAX_BYTES) {
    return { ok: true, tooLarge: true, document: documentFromRow_(row) };
  }
  return {
    ok: true,
    document: documentFromRow_(row),
    base64: Utilities.base64Encode(bytes)
  };
}

/* Vincula um comprovante da caixa de entrada a um lançamento: move e
   renomeia o arquivo para a pasta escolhida da CONTAS (ou a pasta do
   mês do lançamento) e grava o vínculo na mesma linha da aba
   Documentos. Repetir o vínculo com a mesma conta é idempotente. */
function linkInboxDocument_(d) {
  const documentId = String(d.documentId || '').trim();
  const entryId = String(d.entryId || '').trim();
  if (!documentId) throw new Error('Comprovante não informado.');
  const ref = validateDocumentEntry_(entryId);
  const found = findDocumentRow_(documentId);
  if (!found) throw new Error('Comprovante não encontrado na caixa de entrada.');
  const row = found.values;
  const linkedEntry = String(row[1] || '').trim();
  if (linkedEntry) {
    if (linkedEntry === entryId) {
      return { ok: true, duplicate: true, document: documentFromRow_(row) };
    }
    throw new Error('Este comprovante já está vinculado a outra conta.');
  }
  const month = normMonth_(ref.sheet.getName()) || '';
  // Pasta validada antes de mover: se ela sumiu, nada muda de lugar.
  const destination = resolveUploadFolder_(d, month);
  const folderPath = destination.path.map(function (p) { return p.name; }).join(' › ');
  let name = String(d.name || row[3] || 'comprovante')
    .replace(/[\\\\/:*?"<>|]/g, '_').slice(0, 150);
  const driveId = String(row[6] || '');
  let url = String(row[7] || '');
  if (driveId) {
    const driveFile = DriveApp.getFileById(driveId);
    if (driveFile.isTrashed()) {
      throw new Error('O arquivo do comprovante está na lixeira do Drive.');
    }
    driveFile.setName(name);
    driveFile.moveTo(destination.folder);
    url = driveFile.getUrl();
  }
  const updated = row.slice();
  updated[1] = entryId;
  updated[2] = month;
  updated[3] = name;
  updated[7] = url;
  updated[8] = 'comprovante';
  updated[11] = 'pendente de leitura';
  updated[13] = folderPath;
  updated[14] = destination.folder.getId();
  found.sheet.getRange(found.row, 1, 1, DOCUMENTS_HEADERS.length)
    .setValues([updated]);
  return { ok: true, document: documentFromRow_(updated) };
}
