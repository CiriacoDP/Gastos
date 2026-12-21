/**
 * Meu dinheiro — Programações (parcelas e repetir mensalmente)
 * ============================================================
 * Arquivo NOVO para colar no projeto Apps Script existente.
 * NÃO substitui nenhum arquivo atual e NÃO mexe nas ações antigas
 * (save, togglePaid, delete, documentos continuam iguais).
 *
 * O que ele faz:
 * - Cria (se não existir) a aba "Programações" na mesma planilha,
 *   uma linha por programação. Nunca apaga dados existentes.
 * - Implementa 3 ações novas do doPost:
 *     {action:'listSchedules'}
 *       -> {ok:true, schedules:[schedule, ...]}
 *     {action:'saveSchedule', schedule:{...}, expectedRevision}
 *       -> {ok:true, schedule:{...}, created:true}
 *       -> {ok:true, schedule:{...}, updated:true}
 *       -> {ok:true, schedule:{...}, duplicate:true}   (reenvio igual)
 *       -> {ok:false, conflict:true, code:'CONFLICT', error:'...'}
 *     {action:'deleteSchedule', id, expectedRevision}
 *       -> {ok:true, deleted:true}
 *       -> {ok:true, deleted:false, duplicate:true}    (já excluída)
 *       -> {ok:false, conflict:true, code:'CONFLICT', error:'...'}
 *
 * schedule = {
 *   id, kind:'parcela'|'repetir', descricao, tipo, valor,
 *   categoriaDespesa, natureza, importante (true/false),
 *   mesInicial:'YYYY-MM', mesFinal:'YYYY-MM',
 *   parcelas (número ou null), mesesPulados:['YYYY-MM', ...],
 *   venceDia (1-31 ou null; ausente = não mexe, app antigo não apaga),
 *   revision, updatedAt
 * }
 *
 * Idempotência (para não duplicar parcela/repetição que já existe):
 * - saveSchedule com o mesmo id e o mesmo conteúdo NUNCA cria outra
 *   linha: responde duplicate:true com a programação já guardada.
 * - Mesmo id com conteúdo diferente só altera se expectedRevision
 *   for igual à revisão guardada; senão responde CONFLICT e não
 *   cria nem altera linha nenhuma.
 * - deleteSchedule de id que já não existe responde ok com
 *   deleted:false e duplicate:true (repetir a exclusão é seguro).
 *
 * Revisão: começa em 1 na criação e sobe +1 a cada alteração real.
 * Reenvio igual (duplicate) não sobe a revisão.
 *
 * ----------------------------------------------------------------
 * COMO LIGAR NO doPost EXISTENTE (só 3 linhas, sem reescrever nada)
 * ----------------------------------------------------------------
 * Dentro do doPost atual, DEPOIS de ler o JSON recebido e DENTRO do
 * lock que já existe (este arquivo não pega lock de novo), e ANTES
 * do switch/if que trata as actions antigas, cole exatamente:
 *
 *   var resultadoProgramacao = handleScheduleAction_(payload);
 *   if (resultadoProgramacao) return scheduleJsonOutput_(resultadoProgramacao);
 *   // se a variável do JSON não se chama "payload", troque só esse nome
 *
 * Se a variável se chama, por exemplo, "data", a 1ª linha fica:
 *   var resultadoProgramacao = handleScheduleAction_(data);
 *
 * handleScheduleAction_ devolve null para qualquer action antiga,
 * então save/togglePaid/delete/documentos seguem o caminho normal.
 */

// ------------------------------------------------------------------
// Constantes da aba
// ------------------------------------------------------------------

var SCHEDULES_SHEET_NAME_ = 'Programações';

var SCHEDULES_HEADER_ = [
  'ID',
  'Tipo de programação',
  'Descrição',
  'Tipo',
  'Valor',
  'Categoria da despesa',
  'Natureza',
  'Importante',
  'Mês inicial',
  'Mês final',
  'Parcelas',
  'Meses pulados',
  'Revisão',
  'Atualizado em',
  'Vence dia'
];

// Colunas de texto (1-based): formato "@" para a planilha não
// transformar "2026-12" ou o ID em data/número.
var SCHEDULES_TEXT_COLUMNS_ = [1, 2, 3, 4, 6, 7, 8, 9, 10, 12, 14];

// ------------------------------------------------------------------
// Entrada: chamada pelo trecho de 3 linhas colado no doPost
// ------------------------------------------------------------------

/**
 * Trata as 3 actions novas. Devolve:
 * - um objeto de resposta (para virar JSON), ou
 * - null, se a action não for de programação (segue o fluxo antigo).
 * Pressupõe que o doPost já está dentro do lock existente.
 */
function handleScheduleAction_(payload) {
  if (!payload || typeof payload !== 'object') return null;

  var action = payload.action;
  if (action !== 'listSchedules' &&
      action !== 'saveSchedule' &&
      action !== 'deleteSchedule') {
    return null;
  }

  try {
    if (action === 'listSchedules') return listSchedules_();
    if (action === 'saveSchedule') return saveSchedule_(payload);
    return deleteSchedule_(payload);
  } catch (err) {
    return {
      ok: false,
      conflict: false,
      code: (err && err.scheduleCode) || 'SCHEDULE_ERROR',
      error: String((err && err.message) || err)
    };
  }
}

/** Transforma o objeto de resposta no retorno padrão do doPost. */
function scheduleJsonOutput_(result) {
  return ContentService
    .createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
}

// ------------------------------------------------------------------
// Ações
// ------------------------------------------------------------------

function listSchedules_() {
  var sheet = ensureSchedulesSheet_();
  var rows = readScheduleRows_(sheet);
  var schedules = [];
  for (var i = 0; i < rows.length; i++) {
    schedules.push(rows[i].schedule);
  }
  return { ok: true, schedules: schedules };
}

function saveSchedule_(payload) {
  var incoming = validateSchedule_(payload.schedule);
  var expectedRevision = normalizeExpectedRevision_(payload.expectedRevision);

  var sheet = ensureSchedulesSheet_();
  var rows = readScheduleRows_(sheet);
  var existing = findScheduleRow_(rows, incoming.id);
  /* App antigo não manda venceDia: mantém o dia que já está guardado. */
  if (incoming.venceDia === undefined) {
    incoming.venceDia = existing ? existing.schedule.venceDia : null;
  }

  if (!existing) {
    // Editar algo que não existe mais (ex.: excluído em outro aparelho)
    // é conflito, não criação silenciosa. Criação de verdade vem com
    // expectedRevision 0, null ou ausente.
    if (expectedRevision !== null && expectedRevision > 0) {
      return scheduleConflict_(
        'Esta programação não existe mais na planilha. Atualize o app e tente de novo.'
      );
    }
    var created = cloneSchedule_(incoming);
    created.revision = 1;
    created.updatedAt = new Date().toISOString();
    writeScheduleRow_(sheet, sheet.getLastRow() + 1, created);
    return { ok: true, schedule: created, created: true };
  }

  // Mesmo id e mesmo conteúdo: reenvio idempotente. Nunca duplica a
  // linha e nunca sobe a revisão — mesmo se o expectedRevision vier
  // antigo (é o caso de reenviar depois de uma resposta perdida).
  if (scheduleContentKey_(existing.schedule) === scheduleContentKey_(incoming)) {
    return { ok: true, schedule: existing.schedule, duplicate: true };
  }

  // Mesmo id, conteúdo diferente: só altera com a revisão certa.
  if (expectedRevision === null || expectedRevision !== existing.schedule.revision) {
    return scheduleConflict_(
      'Esta programação foi alterada em outro aparelho. Atualize o app e tente de novo.'
    );
  }

  var updated = cloneSchedule_(incoming);
  updated.revision = existing.schedule.revision + 1;
  updated.updatedAt = new Date().toISOString();
  writeScheduleRow_(sheet, existing.rowNumber, updated);
  return { ok: true, schedule: updated, updated: true };
}

function deleteSchedule_(payload) {
  var id = validateScheduleId_(payload.id);
  var expectedRevision = normalizeExpectedRevision_(payload.expectedRevision);

  var sheet = ensureSchedulesSheet_();
  var rows = readScheduleRows_(sheet);
  var existing = findScheduleRow_(rows, id);

  // Já excluída (ou nunca existiu): repetir a exclusão é seguro.
  if (!existing) {
    return { ok: true, deleted: false, duplicate: true };
  }

  if (expectedRevision === null || expectedRevision !== existing.schedule.revision) {
    return scheduleConflict_(
      'Esta programação foi alterada em outro aparelho. Atualize o app e tente de novo.'
    );
  }

  sheet.deleteRow(existing.rowNumber);
  return { ok: true, deleted: true };
}

function scheduleConflict_(message) {
  return { ok: false, conflict: true, code: 'CONFLICT', error: message };
}

// ------------------------------------------------------------------
// Aba "Programações"
// ------------------------------------------------------------------

/**
 * Devolve a aba, criando-a (com cabeçalho) se não existir.
 * Se a aba já existe vazia, só escreve o cabeçalho.
 * Se já existe com outro cabeçalho, NÃO mexe em nada e dá erro:
 * pode ser uma aba sua com outro uso, e dado existente nunca é apagado.
 */
function ensureSchedulesSheet_() {
  var spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = spreadsheet.getSheetByName(SCHEDULES_SHEET_NAME_);

  if (!sheet) {
    sheet = spreadsheet.insertSheet(SCHEDULES_SHEET_NAME_);
    writeSchedulesHeader_(sheet);
    return sheet;
  }

  var lastRow = sheet.getLastRow();
  if (lastRow === 0) {
    writeSchedulesHeader_(sheet);
    return sheet;
  }

  var header = sheet
    .getRange(1, 1, 1, SCHEDULES_HEADER_.length)
    .getValues()[0];
  var headerIsEmpty = true;
  for (var i = 0; i < header.length; i++) {
    if (String(header[i] || '').trim() !== '') headerIsEmpty = false;
  }
  if (headerIsEmpty && lastRow === 1) {
    writeSchedulesHeader_(sheet);
    return sheet;
  }

  for (var j = 0; j < SCHEDULES_HEADER_.length; j++) {
    var cell = String(header[j] || '').trim();
    /* Aba antiga tem 14 colunas: a 15ª ("Vence dia") só nasce quando uma
       programação é gravada com dia — aba existente não é reescrita. */
    if (j === SCHEDULES_HEADER_.length - 1 && cell === '') continue;
    if (cell !== SCHEDULES_HEADER_[j]) {
      var err = new Error(
        'Já existe uma aba "' + SCHEDULES_SHEET_NAME_ + '" com outro ' +
        'cabeçalho. Nada foi alterado nela. Renomeie essa aba ou ' +
        'confira o cabeçalho antes de usar as programações.'
      );
      err.scheduleCode = 'SCHEDULE_SHEET_HEADER';
      throw err;
    }
  }
  return sheet;
}

function writeSchedulesHeader_(sheet) {
  var range = sheet.getRange(1, 1, 1, SCHEDULES_HEADER_.length);
  range.setValues([SCHEDULES_HEADER_.slice()]);
  range.setFontWeight('bold');
  sheet.setFrozenRows(1);
  for (var i = 0; i < SCHEDULES_TEXT_COLUMNS_.length; i++) {
    sheet
      .getRange(1, SCHEDULES_TEXT_COLUMNS_[i], sheet.getMaxRows(), 1)
      .setNumberFormat('@');
  }
}

/** Lê as linhas de dados (a partir da linha 2), ignorando linhas vazias. */
function readScheduleRows_(sheet) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  var values = sheet
    .getRange(2, 1, lastRow - 1, schedulesWidth_(sheet))
    .getValues();

  var rows = [];
  for (var i = 0; i < values.length; i++) {
    var schedule = scheduleFromRow_(values[i]);
    if (schedule) rows.push({ rowNumber: i + 2, schedule: schedule });
  }
  return rows;
}

/* 15 se a coluna "Vence dia" já existe na aba; 14 na aba antiga. */
function schedulesWidth_(sheet) {
  var cell = String(sheet.getRange(1, SCHEDULES_HEADER_.length).getValue() || '').trim();
  return cell === SCHEDULES_HEADER_[SCHEDULES_HEADER_.length - 1]
    ? SCHEDULES_HEADER_.length : SCHEDULES_HEADER_.length - 1;
}

function ensureSchedulesDueColumn_(sheet) {
  if (schedulesWidth_(sheet) < SCHEDULES_HEADER_.length) {
    sheet.getRange(1, SCHEDULES_HEADER_.length)
      .setValue(SCHEDULES_HEADER_[SCHEDULES_HEADER_.length - 1])
      .setFontWeight('bold');
  }
}

function findScheduleRow_(rows, id) {
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].schedule.id === id) return rows[i];
  }
  return null;
}

function writeScheduleRow_(sheet, rowNumber, schedule) {
  // Formato texto antes de gravar, para "2026-12" continuar texto.
  for (var i = 0; i < SCHEDULES_TEXT_COLUMNS_.length; i++) {
    sheet.getRange(rowNumber, SCHEDULES_TEXT_COLUMNS_[i], 1, 1)
      .setNumberFormat('@');
  }
  if (schedule.venceDia !== null && schedule.venceDia !== undefined) {
    ensureSchedulesDueColumn_(sheet);
  }
  var width = schedulesWidth_(sheet);
  sheet
    .getRange(rowNumber, 1, 1, width)
    .setValues([scheduleToRow_(schedule).slice(0, width)]);
}

function scheduleToRow_(schedule) {
  return [
    schedule.id,
    schedule.kind,
    schedule.descricao,
    schedule.tipo,
    schedule.valor,
    schedule.categoriaDespesa,
    schedule.natureza,
    schedule.importante ? 'Sim' : 'Não',
    schedule.mesInicial,
    schedule.mesFinal,
    schedule.parcelas === null ? '' : schedule.parcelas,
    JSON.stringify(schedule.mesesPulados),
    schedule.revision,
    schedule.updatedAt,
    schedule.venceDia === null || schedule.venceDia === undefined ? '' : schedule.venceDia
  ];
}

function scheduleFromRow_(row) {
  var id = String(row[0] || '').trim();
  if (!id) return null;

  return {
    id: id,
    kind: String(row[1] || '').trim(),
    descricao: String(row[2] || ''),
    tipo: String(row[3] || ''),
    valor: roundMoney_(Number(row[4]) || 0),
    categoriaDespesa: String(row[5] || ''),
    natureza: String(row[6] || ''),
    importante: parseImportante_(row[7]),
    mesInicial: monthFromCell_(row[8]),
    mesFinal: monthFromCell_(row[9]),
    parcelas: row[10] === '' || row[10] === null || row[10] === undefined
      ? null
      : Number(row[10]),
    mesesPulados: parseMesesPulados_(row[11]),
    revision: parseInt(row[12], 10) || 0,
    updatedAt: updatedAtFromCell_(row[13]),
    venceDia: parseVenceDia_(row[14])
  };
}

/** Aceita "YYYY-MM" em texto; se a planilha converteu para data, desfaz. */
function monthFromCell_(value) {
  if (value instanceof Date) {
    var month = value.getMonth() + 1;
    return value.getFullYear() + '-' + (month < 10 ? '0' : '') + month;
  }
  return String(value || '').trim();
}

function updatedAtFromCell_(value) {
  if (value instanceof Date) return value.toISOString();
  return String(value || '').trim();
}

function parseVenceDia_(value) {
  var dia = Number(value);
  return Number.isInteger(dia) && dia >= 1 && dia <= 31 ? dia : null;
}

function parseImportante_(value) {
  if (value === true) return true;
  var text = String(value || '').trim().toLowerCase();
  return text === 'sim' || text === 'true' || text === '1';
}

function parseMesesPulados_(value) {
  var text = String(value || '').trim();
  if (!text) return [];
  try {
    var parsed = JSON.parse(text);
    if (parsed instanceof Array) return normalizeMesesPulados_(parsed, true);
  } catch (e) {
    // Cai para a leitura separada por vírgula, abaixo.
  }
  return normalizeMesesPulados_(text.split(','), true);
}

// ------------------------------------------------------------------
// Validação e normalização
// ------------------------------------------------------------------

function validateSchedule_(schedule) {
  if (!schedule || typeof schedule !== 'object') {
    throw validationError_('Programação não enviada.');
  }

  var kind = String(schedule.kind || '').trim();
  if (kind !== 'parcela' && kind !== 'repetir') {
    throw validationError_('Tipo de programação inválido: use "parcela" ou "repetir".');
  }

  var descricao = validateText_(schedule.descricao, 'Descrição', true);
  var tipo = validateText_(schedule.tipo, 'Tipo', true);
  var categoriaDespesa = validateText_(
    schedule.categoriaDespesa, 'Categoria da despesa', false);
  var natureza = validateText_(schedule.natureza, 'Natureza', false);

  var valor = Number(schedule.valor);
  if (!isFinite(valor) || valor <= 0) {
    throw validationError_('Valor inválido: precisa ser maior que zero.');
  }
  valor = roundMoney_(valor);
  if (valor <= 0) {
    throw validationError_('Valor inválido: precisa ser maior que zero.');
  }

  var mesInicial = validateMonth_(schedule.mesInicial, 'Mês inicial');
  var mesFinal = validateMonth_(schedule.mesFinal, 'Mês final');
  if (mesFinal < mesInicial) {
    throw validationError_('Mês final não pode ser antes do mês inicial.');
  }

  var parcelas = null;
  if (schedule.parcelas !== null && schedule.parcelas !== undefined &&
      schedule.parcelas !== '') {
    parcelas = Number(schedule.parcelas);
    if (!isFinite(parcelas) || Math.floor(parcelas) !== parcelas ||
        parcelas < 1 || parcelas > 600) {
      throw validationError_('Parcelas inválido: use um número inteiro ou null.');
    }
  }

  var mesesPulados = schedule.mesesPulados === undefined ||
      schedule.mesesPulados === null
    ? []
    : schedule.mesesPulados;
  if (!(mesesPulados instanceof Array)) {
    throw validationError_('Meses pulados inválido: use uma lista de meses.');
  }

  var venceDia;
  if (Object.prototype.hasOwnProperty.call(schedule, 'venceDia')) {
    if (schedule.venceDia === null || schedule.venceDia === '') venceDia = null;
    else {
      venceDia = parseVenceDia_(schedule.venceDia);
      if (venceDia === null) {
        throw validationError_('Vence dia inválido: use um dia de 1 a 31 ou null.');
      }
    }
  }

  return {
    id: validateScheduleId_(schedule.id),
    kind: kind,
    descricao: descricao,
    tipo: tipo,
    valor: valor,
    categoriaDespesa: categoriaDespesa,
    natureza: natureza,
    importante: normalizeImportante_(schedule.importante),
    mesInicial: mesInicial,
    mesFinal: mesFinal,
    parcelas: parcelas,
    mesesPulados: normalizeMesesPulados_(mesesPulados, false),
    venceDia: venceDia,
    revision: 0,
    updatedAt: ''
  };
}

function validateScheduleId_(id) {
  var text = String(id === null || id === undefined ? '' : id).trim();
  if (!text || text.length > 200 || text.charAt(0) === '=') {
    throw validationError_('ID da programação inválido.');
  }
  return text;
}

function validateText_(value, label, required) {
  var text = String(value === null || value === undefined ? '' : value).trim();
  if (required && !text) {
    throw validationError_(label + ' é obrigatório.');
  }
  if (text.length > 500) {
    throw validationError_(label + ' é longo demais.');
  }
  if (text.charAt(0) === '=') {
    // Evita a planilha interpretar o texto como fórmula.
    throw validationError_(label + ' não pode começar com "=".');
  }
  return text;
}

function validateMonth_(value, label) {
  var text = String(value === null || value === undefined ? '' : value).trim();
  if (!isValidMonth_(text)) {
    throw validationError_(label + ' inválido: use o formato YYYY-MM.');
  }
  return text;
}

function isValidMonth_(text) {
  var match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(text);
  if (!match) return false;
  var year = parseInt(match[1], 10);
  return year >= 2000 && year <= 2100;
}

/**
 * Ordena e tira repetidos. Com lenient=true (leitura da planilha),
 * meses inválidos são ignorados; na entrada do app, dão erro.
 */
function normalizeMesesPulados_(list, lenient) {
  var seen = {};
  var result = [];
  for (var i = 0; i < list.length; i++) {
    var month = String(list[i] === null || list[i] === undefined
      ? '' : list[i]).trim();
    if (!month) continue;
    if (!isValidMonth_(month)) {
      if (lenient) continue;
      throw validationError_('Mês pulado inválido: "' + month + '". Use YYYY-MM.');
    }
    if (!seen[month]) {
      seen[month] = true;
      result.push(month);
    }
  }
  result.sort();
  return result;
}

function normalizeImportante_(value) {
  if (value === true || value === false) return value;
  if (value === undefined || value === null || value === '') return false;
  return parseImportante_(value);
}

/** Devolve número inteiro >= 0, ou null se não veio revisão válida. */
function normalizeExpectedRevision_(value) {
  if (value === null || value === undefined || value === '') return null;
  var revision = Number(value);
  if (!isFinite(revision) || Math.floor(revision) !== revision ||
      revision < 0) {
    return null;
  }
  return revision;
}

function validationError_(message) {
  var err = new Error(message);
  err.scheduleCode = 'VALIDATION';
  return err;
}

// ------------------------------------------------------------------
// Utilidades
// ------------------------------------------------------------------

function roundMoney_(value) {
  return Math.round(value * 100) / 100;
}

function cloneSchedule_(schedule) {
  return {
    id: schedule.id,
    kind: schedule.kind,
    descricao: schedule.descricao,
    tipo: schedule.tipo,
    valor: schedule.valor,
    categoriaDespesa: schedule.categoriaDespesa,
    natureza: schedule.natureza,
    importante: schedule.importante,
    mesInicial: schedule.mesInicial,
    mesFinal: schedule.mesFinal,
    parcelas: schedule.parcelas,
    mesesPulados: schedule.mesesPulados.slice(),
    venceDia: schedule.venceDia === undefined ? null : schedule.venceDia,
    revision: schedule.revision,
    updatedAt: schedule.updatedAt
  };
}

/**
 * Chave do conteúdo (sem revisão/updatedAt) para comparar se um
 * reenvio é igual ao que já está guardado.
 */
function scheduleContentKey_(schedule) {
  return JSON.stringify([
    schedule.id,
    schedule.kind,
    schedule.descricao,
    schedule.tipo,
    roundMoney_(Number(schedule.valor) || 0),
    schedule.categoriaDespesa,
    schedule.natureza,
    schedule.importante === true,
    schedule.mesInicial,
    schedule.mesFinal,
    schedule.parcelas === undefined ? null : schedule.parcelas,
    normalizeMesesPulados_(schedule.mesesPulados || [], true),
    schedule.venceDia === undefined ? null : schedule.venceDia
  ]);
}
