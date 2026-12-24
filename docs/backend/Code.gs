/**
 * Meu dinheiro: backend em Google Apps Script
 * - Uma aba por mês (ex.: "Novembro 2026").
 * - Lê a aba do mês pedido, interpreta as células e devolve os lançamentos.
 * - Ao salvar em um mês que ainda não existe, cria a aba e começa a gravar nela.
 * Cole este código em um script ligado à planilha (Extensões > Apps Script).
 */
const DEFAULT_YEAR = 2026; // ano assumido para abas com só o nome do mês (ex.: "Novembro")
const MESES = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
const HEADER = ['Tipo', 'Descrição', 'Valor', 'Pago', 'Natureza', 'Categoria da despesa', 'Importante', 'ID da recorrência', 'Recorrência até', 'ID', 'Versão'];
const KW = {
  cat: /^categoria(?: da despesa)?$/,
  important: /^importante$/,
  seriesId: /^(id da recorrencia|id recorrencia)$/,
  seriesEnd: /^(recorrencia ate|fim da recorrencia)$/,
  id: /^id$/,
  revision: /^versao$/,
  paidAt: /^(pago em|data de pagamento|quitado em)$/,
  due: /^(vence em|vencimento|data de vencimento)$/,
  tipo: /^(tipo|movimenta)/,
  desc: /^(descri|nome|conta|categoria$|item)/,
  valor: /^(valor|preco|r\$)/,
  pago: /^(pago|paga|quitad|status)/,
  nat: /^(natureza)/
};

function doGet(e) {
  try {
    const p = (e && e.parameter) || {};
    const month = normMonth_(p.month) || currentMonth_();
    const sh = findSheet_(month);
    return json_({ ok: true, month: month, exists: !!sh, entries: sh ? readSheet_(sh, month) : [] });
  } catch (err) {
    return json_({ ok: false, error: String(err.message || err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const d = JSON.parse(e.postData.contents);
    if (d.action === 'save') return json_(save_(d));
    else if (d.action === 'togglePaid') return json_(togglePaid_(d));
    else if (d.action === 'delete') remove_(d);
    else if (d.action === 'listDocuments') return json_(listDocuments_(d));
    else if (d.action === 'uploadDocument') return json_(uploadDocument_(d));
    else if (d.action === 'deleteDocument') return json_(deleteDocument_(d));
    else if (d.action === 'listFolders') return json_(listFolders_(d));
    else if (d.action === 'receiveInboxDocument') return json_(receiveInboxDocument_(d));
    else if (d.action === 'listMonthDocuments') return json_(listMonthDocuments_(d));
    else if (d.action === 'listInboxDocuments') return json_(listInboxDocuments_(d));
    else if (d.action === 'getInboxDocumentContent') return json_(getInboxDocumentContent_(d));
    else if (d.action === 'linkInboxDocument') return json_(linkInboxDocument_(d));
    else throw new Error('Ação inválida');
    return json_({ ok: true });
  } catch (err) {
    return json_({
      ok: false,
      conflict: err && err.code === 'CONFLICT',
      code: err && err.code ? err.code : 'ERROR',
      error: String(err.message || err)
    });
  } finally {
    lock.releaseLock();
  }
}

/* ---------- utilidades ---------- */
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function ss_() { return SpreadsheetApp.getActiveSpreadsheet(); }
function pad_(n) { return ('0' + n).slice(-2); }
function currentMonth_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM'); }
function strip_(s) { return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim(); }

function normMonth_(v) {
  const s = strip_(v);
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})/);
  if (m) return m[1] + '-' + pad_(m[2]);
  m = s.match(/^(\d{1,2})\/(\d{4})$/);
  if (m) return m[2] + '-' + pad_(m[1]);
  const i = MESES.findIndex(function (n) { const k = strip_(n); return s.indexOf(k) === 0 || s.indexOf(k.slice(0, 3)) === 0; });
  if (i >= 0) { const y = (s.match(/\d{4}/) || [DEFAULT_YEAR])[0]; return y + '-' + pad_(i + 1); }
  return null;
}

function num_(v) {
  if (typeof v === 'number') return v;
  if (v == null || v === '' || typeof v === 'boolean' || v instanceof Date) return NaN;
  let s = String(v).replace(/R\$|\s/g, '');
  if (!/^-?[\d.,]+$/.test(s)) return NaN;
  if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');
  return parseFloat(s);
}

function isPaid_(v) { return v === true || /^(pago|paga|sim|ok|x|✓|✔|quitado|quitada|recebido|recebida)$/.test(strip_(v)); }

/* Vencimento opcional: devolve 'YYYY-MM-DD' ou null. Aceita célula de data
   da planilha, texto ISO e DD/MM/YYYY. Data inexistente (31/02) vira null
   na leitura; na gravação, save_ recusa texto inválido em vez de apagar. */
function normDue_(v) {
  if (v instanceof Date && !isNaN(v.getTime())) {
    return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  const s = String(v == null ? '' : v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) {
    const br = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (br) m = [br[0], br[3], br[2], br[1]];
  }
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  if (y < 2000 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return y + '-' + pad_(mo) + '-' + pad_(d);
}

function sectionType_(v) {
  const s = strip_(v);
  if (/^(entrada|receita|renda|salario|ganho)/.test(s)) return 'Entrada';
  if (/^divida/.test(s)) return 'Dívida';
  if (/^(despesa|gasto|saida)/.test(s)) return 'Gasto';
  return null;
}

/* ---------- abas dos meses ---------- */
function findSheet_(month) {
  return ss_().getSheets().filter(function (s) { return normMonth_(s.getName()) === month; })[0] || null;
}

function monthName_(month) {
  const p = month.split('-');
  const n = MESES[+p[1] - 1];
  return n.charAt(0).toUpperCase() + n.slice(1) + ' ' + p[0];
}

function createSheet_(month) {
  const sh = ss_().insertSheet(monthName_(month));
  sh.getRange(1, 1, 1, HEADER.length).setValues([HEADER]).setFontWeight('bold');
  sh.setFrozenRows(1);
  sh.getRange('C2:C').setNumberFormat('R$ #,##0.00');
  sh.getRange('D2:D').insertCheckboxes();
  return sh;
}

/* ---------- interpretação das células ---------- */
function findHeader_(vals) {
  for (let r = 0; r < vals.length; r++) {
    const map = {};
    vals[r].forEach(function (c, i) {
      if (typeof c !== 'string' || !c.trim()) return;
      const s = strip_(c);
      for (const k in KW) { if (map[k] === undefined && KW[k].test(s)) { map[k] = i; break; } }
    });
    if (map.desc !== undefined && map.valor !== undefined) return { row: r, map: map };
  }
  return null;
}

// Linha sem cabeçalho: descrição = primeiro texto; valor = último número
function legacyCols_(row) {
  let di = -1, vi = -1;
  row.forEach(function (c, i) {
    if (c === '' || c == null || isPaid_(c)) return;
    if (!isNaN(num_(c))) { vi = i; return; }
    if (di < 0 && typeof c === 'string') di = i;
  });
  return { di: di, vi: vi };
}

function entry_(id, month, tipo, nat, desc, v, paid, meta, revision) {
  meta = meta || {};
  let encoded = (tipo === 'Entrada' || !nat) ? desc : '[' + nat + '] ' + desc;
  if (meta.category) encoded += ' [!CAT:' + meta.category + '!]';
  if (meta.important) encoded += ' [!IMPORTANTE!]';
  if (meta.seriesId) encoded += ' [!SERIE:' + meta.seriesId + ':' + (meta.seriesEnd || '') + '!]';
  return {
    id: id, mes: month, pessoa: '', tipo: tipo,
    categoria: encoded,
    categoriaDespesa: meta.category || '',
    importante: !!meta.important,
    recorrenciaId: meta.seriesId || '',
    recorrenciaAte: meta.seriesEnd || '',
    valor: Math.abs(v), pago: !!paid,
    pagoEm: meta.paidAt instanceof Date ? meta.paidAt.toISOString() : String(meta.paidAt || ''),
    venceEm: normDue_(meta.due),
    revision: Math.max(0, Number(revision) || 0)
  };
}

function readSheet_(sh, month, includeRowNumber) {
  const vals = sh.getDataRange().getValues();
  const h = findHeader_(vals);
  const out = [];
  let section = 'Gasto';
  vals.forEach(function (row, r) {
    if (h && r === h.row) return;
    const id = h && h.map.id !== undefined && String(row[h.map.id] || '').trim()
      ? String(row[h.map.id]).trim()
      : (r + 1) + '@' + sh.getName();
    if (h && r > h.row) {
      const m = h.map;
      const desc = String(row[m.desc] == null ? '' : row[m.desc]).trim();
      const v = num_(row[m.valor]);
      if (!desc || isNaN(v) || /^(total|saldo|sobra)/.test(strip_(desc))) return;
      const tipo = m.tipo !== undefined ? (sectionType_(row[m.tipo]) || 'Gasto') : 'Gasto';
      const nt = m.nat !== undefined ? strip_(row[m.nat]) : '';
      const nat = /^fixa/.test(nt) ? 'Fixa' : (/^variav/.test(nt) ? 'Variável' : '');
      const meta = readExpenseMetadata_(row, m, desc);
      meta.paidAt = m.paidAt !== undefined ? row[m.paidAt] : '';
      meta.due = m.due !== undefined ? row[m.due] : '';
      const item = entry_(id, month, tipo, nat, meta.description, v, m.pago !== undefined && isPaid_(row[m.pago]), meta, m.revision !== undefined ? row[m.revision] : 0);
      if (includeRowNumber) item._rowNumber = r + 1;
      out.push(item);
      return;
    }
    const c = legacyCols_(row);
    if (c.di < 0) return;
    const desc = String(row[c.di]).trim();
    if (c.vi < 0) { const t = sectionType_(desc); if (t) section = t; return; }
    if (/^(total|saldo|sobra|resumo)/.test(strip_(desc))) return;
    const item = entry_(id, month, section, '', desc, num_(row[c.vi]), row.some(function (x) { return isPaid_(x); }), {}, 0);
    if (includeRowNumber) item._rowNumber = r + 1;
    out.push(item);
  });
  return out;
}

/* ---------- gravação ---------- */
function findEntryById_(id) {
  const target = String(id || '').trim();
  if (!target) return null;
  for (const sh of ss_().getSheets()) {
    const values = sh.getDataRange().getValues();
    const header = findHeader_(values);
    if (!header || header.map.id === undefined) continue;
    for (let r = header.row + 1; r < values.length; r++) {
      if (String(values[r][header.map.id] || '').trim() === target) {
        return { sheet: sh, row: r + 1, id: target };
      }
    }
  }
  return null;
}

function parseId_(id) {
  const value = String(id || '').trim();
  if (!value) return null;
  // Primeiro procura a coluna ID, inclusive quando ela contém um identificador legado.
  const persisted = findEntryById_(value);
  if (persisted) return persisted;
  const legacy = value.match(/^(\d+)@(.+)$/);
  if (legacy) {
    const sh = ss_().getSheetByName(legacy[2]);
    return sh ? { sheet: sh, row: +legacy[1], id: value, legacy: true } : null;
  }
  return null;
}

function throwConflict_(message) {
  const error = new Error(message || 'Este lançamento foi alterado por outra pessoa.');
  error.code = 'CONFLICT';
  throw error;
}

/* Fingerprint novo inclui o vencimento. O legado (sem o campo) continua
   aceito para o app antigo não cair em conflito falso ao editar/excluir
   uma conta que já tem data — a revisão continua sendo conferida. */
function entryFingerprint_(item) {
  return JSON.stringify([
    String(item.id), item.mes, item.pessoa, item.tipo, item.categoria,
    item.categoriaDespesa || '', Number(item.valor), !!item.pago,
    normDue_(item.venceEm)
  ]);
}

function entryFingerprintLegacy_(item) {
  return JSON.stringify([
    String(item.id), item.mes, item.pessoa, item.tipo, item.categoria,
    item.categoriaDespesa || '', Number(item.valor), !!item.pago
  ]);
}

function entryDeleteFingerprint_(item) {
  return JSON.stringify([
    item.mes, item.pessoa, item.tipo, item.categoria,
    item.categoriaDespesa || '', Number(item.valor), !!item.pago,
    normDue_(item.venceEm)
  ]);
}

function entryDeleteFingerprintLegacy_(item) {
  return JSON.stringify([
    item.mes, item.pessoa, item.tipo, item.categoria,
    item.categoriaDespesa || '', Number(item.valor), !!item.pago
  ]);
}

function fingerprintMatches_(current, expected, withId) {
  const value = String(expected);
  return withId
    ? entryFingerprint_(current) === value || entryFingerprintLegacy_(current) === value
    : entryDeleteFingerprint_(current) === value || entryDeleteFingerprintLegacy_(current) === value;
}

function readEntryForRef_(ref) {
  if (!ref || !ref.sheet || !ref.row) return null;
  const month = normMonth_(ref.sheet.getName());
  if (!month) return null;
  return readSheet_(ref.sheet, month).find(function (item) {
    return String(item.id) === String(ref.id);
  }) || null;
}

function ensureCol_(sh, h, key, title) {
  if (h.map[key] === undefined) {
    const c = sh.getLastColumn() + 1;
    sh.getRange(h.row + 1, c).setValue(title).setFontWeight('bold');
    h.map[key] = c - 1;
  }
  return h.map[key];
}

/* due: undefined = não mexe (app antigo salvando não apaga a data);
   null = limpar; 'YYYY-MM-DD' = gravar. A coluna "Vence em" só é criada
   quando algo é gravado com data naquele mês — mês antigo fica intocado. */
function writeRow_(sh, row, tipo, nat, text, val, paid, meta, entryId, revision, due) {
  let vals = sh.getDataRange().getValues();
  let h = findHeader_(vals);
  let targetRow = row;
  if (row && (!h || row - 1 < h.row)) {
    organizarAbaMensal_(sh);
    vals = sh.getDataRange().getValues();
    h = findHeader_(vals);
    const relocated = entryId ? findEntryById_(entryId) : null;
    targetRow = relocated ? relocated.row : null;
  } else if (!h || h.row > 0) {
    // Padroniza abas antigas com cabeçalho no fim.
    organizarAbaMensal_(sh);
    vals = sh.getDataRange().getValues();
    h = findHeader_(vals);
    const relocated = row && entryId ? findEntryById_(entryId) : null;
    if (relocated) targetRow = relocated.row;
  }
  const m = h.map;
  ensureCol_(sh, h, 'tipo', 'Tipo');
  if (nat) ensureCol_(sh, h, 'nat', 'Natureza');
  if (paid) ensureCol_(sh, h, 'pago', 'Pago');
  ensureExpenseMetadataColumns_(sh, h);
  ensureCol_(sh, h, 'id', 'ID');
  ensureCol_(sh, h, 'revision', 'Versão');
  const r = targetRow || sh.getLastRow() + 1;
  const set = function (k, v) { if (m[k] !== undefined) sh.getRange(r, m[k] + 1).setValue(v); };
  set('tipo', tipo); set('desc', text); set('valor', val); set('pago', !!paid); set('nat', nat);
  set('id', entryId || (row ? String(sh.getRange(row, m.id + 1).getValue() || '') : Utilities.getUuid()));
  set('revision', Math.max(1, Number(revision) || 1));
  writeExpenseMetadata_(sh, r, h, meta || {});
  if (due !== undefined) {
    if (due) {
      const dueColumn = ensureCol_(sh, h, 'due', 'Vence em');
      const dueCell = sh.getRange(r, dueColumn + 1);
      dueCell.setNumberFormat('@');
      dueCell.setValue(due);
    } else if (m.due !== undefined) {
      sh.getRange(r, m.due + 1).setValue('');
    }
  }
  sh.getRange(r, m.valor + 1).setNumberFormat('R$ #,##0.00');
  if (m.pago !== undefined) sh.getRange(r, m.pago + 1).insertCheckboxes();
}

function save_(d) {
  const month = normMonth_(d.mes);
  if (!month) throw new Error('Mês inválido');
  const raw = String(d.categoria || '').trim();
  const meta = parseExpenseMetadata_(raw, d.categoriaDespesa);
  const nat = meta.nature;
  const text = meta.description;
  const val = Number(d.valor);
  if (!text || !(val > 0)) throw new Error('Preencha a descrição e um valor maior que zero');

  const requestedId = String(d.uuid || d.id || '').trim();
  const ref = parseId_(requestedId);
  const entryId = requestedId || Utilities.getUuid();
  // Criação repetida com o mesmo UUID é reconhecida como concluída, sem inserir outra linha.
  // Edições enviam isCreate=false e continuam atualizando o registro existente.
  if (d.isCreate === true && requestedId && ref) {
    return { ok: true, id: requestedId, uuid: requestedId, duplicate: true };
  }

  // A comparação ocorre dentro do mesmo ScriptLock que protege a gravação.
  // Assim, uma edição offline antiga não sobrescreve uma edição mais recente.
  if (requestedId && d.isCreate !== true) {
    if (!d.expectedFingerprint || d.expectedRevision === undefined || d.expectedRevision === null || d.expectedRevision === '') {
      throwConflict_('A edição não contém a versão original do lançamento. Atualize o aplicativo antes de tentar novamente.');
    }
    if (!ref) throwConflict_('Este lançamento foi removido ou não existe mais. Sua edição offline não foi enviada.');
    const current = readEntryForRef_(ref);
    if (!current ||
        !fingerprintMatches_(current, d.expectedFingerprint, true) ||
        Number(current.revision || 0) !== Number(d.expectedRevision)) {
      throwConflict_('Lançamento alterado por outra pessoa. Sua edição offline não foi enviada.');
    }
  }

  /* Vencimento: campo ausente = não mexe (app antigo); null/vazio = limpar;
     data = gravar. Texto inválido é recusado, nunca vira limpeza silenciosa. */
  let due;
  if (Object.prototype.hasOwnProperty.call(d, 'venceEm')) {
    if (d.venceEm === null || d.venceEm === '') due = null;
    else {
      due = normDue_(d.venceEm);
      if (!due) throw new Error('Data de vencimento inválida.');
    }
  }

  if (d.importante !== undefined) meta.important = !!d.importante;
  if (d.recorrenciaId !== undefined) meta.seriesId = String(d.recorrenciaId || '').trim();
  if (d.recorrenciaAte !== undefined) meta.seriesEnd = String(d.recorrenciaAte || '').trim();

  if (ref) {
    const current = readEntryForRef_(ref);
    const nextRevision = Math.max(0, Number(current && current.revision) || 0) + 1;
    if (normMonth_(ref.sheet.getName()) === month) {
      writeRow_(ref.sheet, ref.row, d.tipo, nat, text, val, d.pago, meta, entryId, nextRevision, due);
      return { ok: true, id: entryId, uuid: entryId, revision: nextRevision, updated: true };
    }
    const movedDue = due !== undefined ? due : (current ? normDue_(current.venceEm) : null);
    ref.sheet.deleteRow(ref.row);
    const sh = findSheet_(month) || createSheet_(month);
    writeRow_(sh, null, d.tipo, nat, text, val, !!d.pago, meta, entryId, nextRevision, movedDue);
    return { ok: true, id: entryId, uuid: entryId, revision: nextRevision, created: true };
  }
  const sh = findSheet_(month) || createSheet_(month);
  writeRow_(sh, null, d.tipo, nat, text, val, !!d.pago, meta, entryId, 1, due === undefined ? null : due);
  return { ok: true, id: entryId, uuid: entryId, revision: 1, created: true };
}

function togglePaid_(d) {
  let ref = parseId_(d.id);
  if (!ref) throwConflict_('Este lançamento foi removido. A alteração de pagamento não foi aplicada.');
  const sh = ref.sheet;
  let vals = sh.getDataRange().getValues();
  let h = findHeader_(vals);
  const current = readEntryForRef_(ref);
  if (!current) throwConflict_('Este lançamento foi removido. A alteração de pagamento não foi aplicada.');
  const desiredPaid = !!d.pago;
  if (d.expectedPaid === undefined || d.expectedRevision === undefined || d.expectedRevision === null || d.expectedRevision === '') {
    throwConflict_('A alteração de pagamento não contém a versão original. Atualize o aplicativo antes de tentar novamente.');
  }
  // Reenvio idempotente: se já está no estado desejado, não há nada a alterar.
  if (current.pago === desiredPaid) return { ok: true, unchanged: true, revision: current.revision };
  if (Number(current.revision || 0) !== Number(d.expectedRevision) || current.pago !== !!d.expectedPaid) {
    throwConflict_('O pagamento deste lançamento foi alterado por outra pessoa. Sua alteração não foi aplicada.');
  }
  if (!h || h.row > 0) {
    organizarAbaMensal_(sh);
    ref = parseId_(d.id);
    if (!ref) throwConflict_('Este lançamento não pôde ser localizado após a organização da aba.');
    vals = sh.getDataRange().getValues();
    h = findHeader_(vals);
  }
  const paidColumn = ensureCol_(sh, h, 'pago', 'Pago');
  const idColumn = ensureCol_(sh, h, 'id', 'ID');
  const revisionColumn = ensureCol_(sh, h, 'revision', 'Versão');
  const paidAtColumn = ensureCol_(sh, h, 'paidAt', 'Pago em');
  sh.getRange(ref.row, idColumn + 1).setValue(String(ref.id));
  const paidCell = sh.getRange(ref.row, paidColumn + 1);
  paidCell.setValue(desiredPaid);
  paidCell.insertCheckboxes();
  sh.getRange(ref.row, paidAtColumn + 1).setValue(desiredPaid ? (d.pagoEm || new Date().toISOString()) : '');
  const nextRevision = Number(current.revision || 0) + 1;
  sh.getRange(ref.row, revisionColumn + 1).setValue(nextRevision);
  return { ok: true, updated: true, revision: nextRevision };

}

function remove_(d) {
  const value = String(d.id || '').trim();
  if (!value || !d.expectedDeleteFingerprint ||
      d.expectedRevision === undefined || d.expectedRevision === null || d.expectedRevision === '') {
    throwConflict_('A exclusão não contém a fotografia original do lançamento. Atualize o aplicativo antes de tentar novamente.');
  }

  const legacy = value.match(/^(\d+)@(.+)$/);
  if (legacy) {
    const sheet = ss_().getSheetByName(legacy[2]);
    if (!sheet) return { ok: true, deleted: false };
    const month = normMonth_(sheet.getName());
    if (!month) throwConflict_('A aba original do lançamento não existe mais.');

    const matches = readSheet_(sheet, month, true).filter(function (item) {
      return fingerprintMatches_(item, d.expectedDeleteFingerprint, false);
    });
    if (matches.length > 1) {
      throwConflict_('Há mais de um lançamento igual na aba. A exclusão foi bloqueada para evitar apagar o registro errado.');
    }
    if (!matches.length) {
      if (+legacy[1] > sheet.getLastRow()) return { ok: true, deleted: false };
      throwConflict_('O lançamento legado mudou ou saiu da posição original. Nada foi apagado; atualize a lista e tente novamente.');
    }
    const currentId = String(matches[0].id);
    const currentRow = currentId.match(/^(\d+)@(.+)$/);
    if (!currentRow || currentRow[2] !== sheet.getName()) {
      throwConflict_('O lançamento legado recebeu uma identidade persistente. Atualize a lista antes de excluir.');
    }
    /* Legado já editado/marcado mantém o ID "linha@aba" e tem Versão >= 1
       (save_/togglePaid_ sobem a revisão sem trocar a identidade).
       Exigir expectedRevision 0 tornava essas linhas impossíveis de
       excluir: com a revisão real caía aqui, com 0 não batia com a
       planilha. A conferência certa é só igualdade com a revisão atual,
       igual ao caminho de ID persistente abaixo. */
    if (Number(matches[0].revision || 0) !== Number(d.expectedRevision)) {
      throwConflict_('A revisão do lançamento legado mudou. Atualize a lista e tente novamente.');
    }
    sheet.deleteRow(Number(matches[0]._rowNumber));
    return { ok: true, deleted: true };
  }

  const ref = parseId_(value);
  // Reenvios após uma exclusão concluída permanecem idempotentes.
  if (!ref) return { ok: true, deleted: false };
  const current = readEntryForRef_(ref);
  if (!current ||
      !fingerprintMatches_(current, d.expectedDeleteFingerprint, false) ||
      Number(current.revision || 0) !== Number(d.expectedRevision)) {
    throwConflict_('O lançamento foi alterado desde a solicitação de exclusão. Nada foi apagado.');
  }
  ref.sheet.deleteRow(ref.row);
  return { ok: true, deleted: true };
}
