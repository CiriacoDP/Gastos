/**
 * Meu dinheiro — metadados estruturados e organização das abas mensais.
 * Complementa Code.gs. Não contém doGet/doPost.
 */

const MONTHLY_HEADERS = [
  'Tipo', 'Descrição', 'Valor', 'Pago', 'Natureza',
  'Categoria da despesa', 'Importante', 'ID da recorrência', 'Recorrência até', 'ID', 'Versão',
  'Pago em', 'Vence em'
];

function parseExpenseMetadata_(raw, categoryValue, importantValue, seriesIdValue, seriesEndValue) {
  let text = String(raw == null ? '' : raw).trim();
  const importantMarker = /\[!IMPORTANTE!\]/.test(text);
  const series = text.match(/\[!SERIE:([A-Za-z0-9_-]{6,80})(?::(\d{4}-(?:0[1-9]|1[0-2])))?!\]/);
  const categoryMarker = text.match(/\[!CAT:([A-Za-z]+)!\]/);
  const natureMatch = text.match(/^\[(Fixa|Variável)\]\s*/);

  text = text
    .replace(/\[!IMPORTANTE!\]/g, '')
    .replace(/\[!SERIE:[A-Za-z0-9_-]{6,80}(?::\d{4}-(?:0[1-9]|1[0-2]))?!\]/g, '')
    .replace(/\[!CAT:[A-Za-z]+!\]/g, '')
    .trim();
  if (natureMatch) text = text.replace(/^\[(Fixa|Variável)\]\s*/, '').trim();

  const explicitImportant = importantValue === true || /^(sim|true|1|yes)$/i.test(String(importantValue == null ? '' : importantValue).trim());
  const hasExplicitImportant = importantValue !== undefined && importantValue !== null && importantValue !== '';

  return {
    description: text,
    nature: natureMatch ? natureMatch[1] : '',
    category: String(categoryValue || (categoryMarker ? categoryMarker[1] : '')).trim(),
    important: hasExplicitImportant ? explicitImportant : importantMarker,
    seriesId: String(seriesIdValue || (series ? series[1] : '')).trim(),
    seriesEnd: String(seriesEndValue || (series && series[2] ? series[2] : '')).trim()
  };
}

function ensureExpenseMetadataColumns_(sh, h) {
  ensureCol_(sh, h, 'cat', 'Categoria da despesa');
  ensureCol_(sh, h, 'important', 'Importante');
  ensureCol_(sh, h, 'seriesId', 'ID da recorrência');
  ensureCol_(sh, h, 'seriesEnd', 'Recorrência até');
}

function readExpenseMetadata_(row, headerMap, description) {
  if (!headerMap) return parseExpenseMetadata_(description, '');
  return parseExpenseMetadata_(
    description,
    headerMap.cat !== undefined ? row[headerMap.cat] : '',
    headerMap.important !== undefined ? row[headerMap.important] : undefined,
    headerMap.seriesId !== undefined ? row[headerMap.seriesId] : '',
    headerMap.seriesEnd !== undefined ? row[headerMap.seriesEnd] : ''
  );
}

function writeExpenseMetadata_(sh, rowNumber, h, meta) {
  const values = {
    cat: meta.category || '',
    important: !!meta.important,
    seriesId: meta.seriesId || '',
    seriesEnd: meta.seriesEnd || ''
  };
  Object.keys(values).forEach(function (key) {
    if (h.map[key] !== undefined) sh.getRange(rowNumber, h.map[key] + 1).setValue(values[key]);
  });
}

function backupMonthlySheet_(sh) {
  const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd-HHmmss');
  let name = ('Backup ' + sh.getName() + ' ' + stamp).slice(0, 99);
  let suffix = 1;
  while (ss_().getSheetByName(name)) {
    name = ('Backup ' + sh.getName() + ' ' + stamp + '-' + suffix++).slice(0, 99);
  }
  sh.copyTo(ss_()).setName(name);
  return name;
}

/**
 * Reconstrói uma aba mensal com cabeçalho na linha 1 e lançamentos a partir da linha 2.
 * A cópia de segurança é feita pela migração manual, antes de chamar esta função.
 */
function organizarAbaMensal_(sh) {
  const values = sh.getDataRange().getValues();
  const header = findHeader_(values);
  const rows = [];
  let section = 'Gasto';

  for (let r = 0; r < values.length; r++) {
    if (header && r === header.row) continue;
    const source = values[r];
    let desc = '';
    let amount = NaN;
    let type = section;
    let nature = '';
    let paid = false;
    let meta;
    let revision = 0;
    let paidAt = '';
    let due = '';

    if (header && r > header.row) {
      const map = header.map;
      desc = String(source[map.desc] == null ? '' : source[map.desc]).trim();
      amount = num_(source[map.valor]);
      if (map.tipo !== undefined) type = sectionType_(source[map.tipo]) || 'Gasto';
      if (map.nat !== undefined) {
        const n = strip_(source[map.nat]);
        nature = /^fixa/.test(n) ? 'Fixa' : (/^variav/.test(n) ? 'Variável' : '');
      }
      paid = map.pago !== undefined && isPaid_(source[map.pago]);
      revision = map.revision !== undefined ? Math.max(0, Number(source[map.revision]) || 0) : 0;
      paidAt = map.paidAt !== undefined ? source[map.paidAt] : '';
      due = map.due !== undefined ? (normDue_(source[map.due]) || '') : '';
      meta = readExpenseMetadata_(source, map, desc);
    } else {
      const legacy = legacyCols_(source);
      if (legacy.di < 0) continue;
      desc = String(source[legacy.di] == null ? '' : source[legacy.di]).trim();
      amount = legacy.vi >= 0 ? num_(source[legacy.vi]) : NaN;
      if (!isNaN(amount)) paid = source.some(function (cell) { return isPaid_(cell); });
      else {
        const detected = sectionType_(desc);
        if (detected) section = detected;
        continue;
      }
      type = section;
      meta = parseExpenseMetadata_(desc, '');
    }

    if (!desc || isNaN(amount) || /^(total|saldo|sobra|resumo)/.test(strip_(desc))) continue;
    if (meta.nature) nature = meta.nature;
    rows.push([
      type || 'Gasto', meta.description || desc, amount, !!paid, nature,
      meta.category || '', !!meta.important, meta.seriesId || '', meta.seriesEnd || '',
      header && header.map.id !== undefined && String(source[header.map.id] || '').trim()
        ? String(source[header.map.id]).trim()
        : (r + 1) + '@' + sh.getName(),
      revision,
      paidAt instanceof Date ? paidAt.toISOString() : String(paidAt || ''),
      due
    ]);
  }

  // Mantém a planilha e sua identidade; substitui apenas o conteúdo da aba mensal.
  sh.clearContents();
  sh.getRange(1, 1, 1, MONTHLY_HEADERS.length).setValues([MONTHLY_HEADERS]).setFontWeight('bold');
  if (rows.length) sh.getRange(2, 1, rows.length, MONTHLY_HEADERS.length).setValues(rows);
  sh.setFrozenRows(1);
  sh.getRange(2, 3, Math.max(rows.length, 1), 1).setNumberFormat('R$ #,##0.00');
  sh.getRange(2, 4, Math.max(rows.length, 1), 1).insertCheckboxes();
  sh.autoResizeColumns(1, MONTHLY_HEADERS.length);

  return { migrated: rows.length, oldRows: values.length, headerWasAt: header ? header.row + 1 : null };
}

/** Migração única: faz backup e organiza todas as abas mensais. */
function migrarMetadadosDespesas() {
  const report = [];
  ss_().getSheets().forEach(function (sh) {
    if (!normMonth_(sh.getName())) return;
    const backupName = backupMonthlySheet_(sh);
    const result = organizarAbaMensal_(sh);
    report.push(sh.getName() + ': ' + result.migrated + ' lançamento(s) organizados; backup: ' + backupName);
  });
  Logger.log(report.join('\n') || 'Nenhuma aba mensal encontrada.');
  return report;
}
