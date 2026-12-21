/* Programações (parcelas / repetir mensalmente) — desenho aprovado.
   Guardamos só a programação; a ocorrência de cada mês é DESENHADA pelo app
   e só vira linha real na planilha quando a pessoa paga/edita aquela ocorrência.
   Compatível com backend antigo: se listSchedules não responder como o contrato
   novo, supported=false e o app segue exatamente como antes (conferência de
   parcelas antigas + repetir criando ocorrências), sem desenhar nada.
   Este arquivo tem uma parte pura (testável em Node) e a integração com a tela. */
'use strict';

const MD_SCHEDULES = (() => {
 const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
 const isMonth = v => typeof v === 'string' && MONTH_RE.test(v);
 const pad2 = n => String(n).padStart(2, '0');
 function addMonths(monthKey, offset) {
  const [y, m] = String(monthKey).split('-').map(Number);
  const d = new Date(y, m - 1 + offset, 1);
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1);
 }
 function monthDiff(from, to) {
  const [y1, m1] = String(from).split('-').map(Number);
  const [y2, m2] = String(to).split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
 }
 function monthsBetween(start, end) {
  if (!isMonth(start) || !isMonth(end) || start > end) return [];
  const out = [];
  let cursor = start;
  while (cursor <= end && out.length <= 240) { out.push(cursor); cursor = addMonths(cursor, 1); }
  return out;
 }
 const normText = v => String(v == null ? '' : v)
  .toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/\s+/g, ' ').trim();
 /* Descrição base: tira o sufixo "(Parcela 2/12)" das parcelas antigas. */
 const baseDescription = v => String(v == null ? '' : v)
  .replace(/\s*\(\s*parcela\s+\d+\s*\/\s*\d+\s*\)\s*$/i, '').trim();

 function decodeRowCategory(raw) {
  const text = String(raw || '');
  const series = text.match(/\[!SERIE:([A-Za-z0-9_-]{6,80})(?::([^!\]]*))?!\]/);
  const inst = text.match(/\[!PARCELAS:(\d{4}-(?:0[1-9]|1[0-2])):(\d{1,2})!\]/);
  const cat = text.match(/\[!CAT:([^!\]]+)!\]/);
  const clean = text.replace(/\[!IMPORTANTE!\]/g, '')
   .replace(/\[!SERIE:[^!\]]+!\]/g, '').replace(/\[!PARCELAS:[^!\]]+!\]/g, '')
   .replace(/\[!CAT:[^!\]]+!\]/g, '').replace(/\[!PGTO:(?:PIX|BOLETO):[A-Za-z0-9_-]+!\]/g, '').trim();
  const natureMatch = clean.match(/^\[(Fixa|Variável)\]\s*/);
  return {
   description: natureMatch ? clean.replace(natureMatch[0], '') : clean,
   nature: natureMatch ? natureMatch[1] : '',
   category: cat ? cat[1] : '',
   important: text.includes('[!IMPORTANTE!]'),
   seriesId: series ? series[1] : '',
   seriesEnd: series && isMonth(String(series[2] || '').trim()) ? String(series[2]).trim() : '',
   installmentStart: inst ? inst[1] : '',
   installmentCount: inst ? Number(inst[2]) : 0
  };
 }

 function normalizeSchedule(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim();
  const kind = raw.kind === 'parcela' ? 'parcela' : raw.kind === 'repetir' ? 'repetir' : '';
  if (!id || !kind || !isMonth(raw.mesInicial) || !isMonth(raw.mesFinal)) return null;
  if (raw.mesFinal < raw.mesInicial) return null;
  const skipped = Array.isArray(raw.mesesPulados)
   ? [...new Set(raw.mesesPulados.filter(isMonth))].sort() : [];
  return {
   id, kind,
   descricao: String(raw.descricao || '').trim(),
   tipo: String(raw.tipo || 'Gasto'),
   valor: Math.abs(Number(raw.valor) || 0),
   categoriaDespesa: String(raw.categoriaDespesa || ''),
   natureza: String(raw.natureza || 'Fixa'),
   importante: raw.importante === true || raw.importante === 1 || String(raw.importante).toLowerCase() === 'true',
   mesInicial: raw.mesInicial,
   mesFinal: raw.mesFinal,
   parcelas: kind === 'parcela' ? Math.max(0, Math.trunc(Number(raw.parcelas) || 0)) : null,
   mesesPulados: skipped,
   venceDia: (() => { const dia = Math.trunc(Number(raw.venceDia) || 0); return dia >= 1 && dia <= 31 ? dia : null; })(),
   revision: Math.max(0, Math.trunc(Number(raw.revision) || 0)),
   updatedAt: String(raw.updatedAt || ''),
   ...(raw._pending ? { _pending: true } : {}),
   ...(raw._pendingDelete ? { _pendingDelete: true } : {})
  };
 }
 /* O que vai para o backend: só os campos do contrato, sem marcas locais. */
 function scheduleForBackend(schedule) {
  const s = normalizeSchedule(schedule);
  if (!s) return null;
  const { _pending, _pendingDelete, ...clean } = s;
  return clean;
 }
 const occurrenceId = (scheduleId, monthKey) => 'prog-' + scheduleId + '-' + monthKey;
 /* "Vence todo dia X": dia 31 em mês curto cai no último dia. */
 function dueDateForMonth(monthKey, day) {
  const dia = Math.trunc(Number(day) || 0);
  if (!isMonth(monthKey) || dia < 1 || dia > 31) return null;
  const [y, m] = monthKey.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return monthKey + '-' + pad2(Math.min(dia, last));
 }
 const scheduleCovers = (s, monthKey) =>
  !!s && !s._pendingDelete && isMonth(monthKey) &&
  monthKey >= s.mesInicial && monthKey <= s.mesFinal &&
  !(s.mesesPulados || []).includes(monthKey);

 function encodeOccurrenceCategory(schedule, overrides = {}) {
  const desc = String(overrides.descricao != null ? overrides.descricao : schedule.descricao).trim();
  const nature = overrides.natureza || schedule.natureza || 'Fixa';
  const tipo = overrides.tipo || schedule.tipo;
  const category = overrides.categoriaDespesa != null ? overrides.categoriaDespesa : schedule.categoriaDespesa;
  const important = overrides.importante != null ? !!overrides.importante : !!schedule.importante;
  const base = tipo === 'Entrada' ? desc : '[' + nature + '] ' + desc;
  return base
   + (/^[A-Za-z]+$/.test(category || '') ? ' [!CAT:' + category + '!]' : '')
   + (important ? ' [!IMPORTANTE!]' : '')
   + ' [!SERIE:' + schedule.id + ':' + schedule.mesFinal + '!]'
   + (schedule.kind === 'parcela' && schedule.parcelas
     ? ' [!PARCELAS:' + schedule.mesInicial + ':' + schedule.parcelas + '!]' : '');
 }

 /* Já existe linha real equivalente a esta ocorrência? Se sim, a desenhada
    NÃO aparece (nunca duplicar, nunca contar 2x). Cobre: linha materializada
    desta programação, parcela antiga programada, mensal antiga já criada nas
    abas futuras e linha já paga/editada da mesma série antiga. */
 function equivalentRealRow(schedule, row, allSchedules) {
  if (!schedule || !row || row._virtual) return false;
  if (String(row.id) === occurrenceId(schedule.id, row.mes)) return true;
  const info = decodeRowCategory(row.categoria);
  if (info.seriesId && info.seriesId === schedule.id) return true;
  if (!info.seriesId) return false; /* lançamento avulso igual não suprime */
  if (String(row.tipo || 'Gasto') !== String(schedule.tipo || 'Gasto')) return false;
  const other = (allSchedules || []).find(s => s.id === info.seriesId);
  /* Linha de outra programação vigente neste mês é um lançamento legítimo
     separado; linha de série antiga (ou de programação já encerrada/dividida)
     com a mesma descrição é a ocorrência que já existe hoje. */
  if (other && scheduleCovers(other, row.mes)) return false;
  const rowDesc = normText(baseDescription(info.description));
  if (rowDesc && rowDesc === normText(baseDescription(schedule.descricao))) return true;
  if (other && rowDesc && rowDesc === normText(baseDescription(other.descricao))) return true;
  return false;
 }

 function drawnOccurrences(schedules, realRows, monthKey) {
  if (!isMonth(monthKey)) return [];
  const rows = (realRows || []).filter(r => r && !r._virtual && r.mes === monthKey);
  const out = [];
  for (const schedule of schedules || []) {
   if (!scheduleCovers(schedule, monthKey)) continue;
   if (rows.some(row => equivalentRealRow(schedule, row, schedules))) continue;
   out.push({
    id: occurrenceId(schedule.id, monthKey),
    mes: monthKey,
    pessoa: '',
    tipo: schedule.tipo || 'Gasto',
    categoria: encodeOccurrenceCategory(schedule),
    categoriaDespesa: schedule.categoriaDespesa || '',
    valor: Number(schedule.valor) || 0,
    pago: false,
    pagoEm: '',
    venceEm: dueDateForMonth(monthKey, schedule.venceDia),
    revision: 0,
    _virtual: true,
    _scheduleId: schedule.id,
    _scheduleKind: schedule.kind,
    _occurrenceMonth: monthKey
   });
  }
  return out;
 }
 function withDrawn(realRows, schedules, monthKey, supported) {
  const real = (realRows || []).filter(r => r && !r._virtual);
  if (!supported) return realRows || [];
  return [...real, ...drawnOccurrences(schedules, real, monthKey)];
 }
 /* Linha real que nasce ao pagar/editar a ocorrência: identidade fixa
    programação+mês, então pagar em dois aparelhos vira uma linha só. */
 function materializedEntry(schedule, monthKey, overrides = {}) {
  return {
   id: occurrenceId(schedule.id, monthKey),
   mes: monthKey,
   pessoa: String(overrides.pessoa || ''),
   tipo: overrides.tipo || schedule.tipo || 'Gasto',
   categoria: encodeOccurrenceCategory(schedule, overrides),
   categoriaDespesa: overrides.categoriaDespesa != null ? overrides.categoriaDespesa : (schedule.categoriaDespesa || ''),
   valor: overrides.valor != null ? Number(overrides.valor) : Number(schedule.valor) || 0,
   pago: !!overrides.pago,
   pagoEm: overrides.pago ? String(overrides.pagoEm || new Date().toISOString()) : '',
   venceEm: overrides.venceEm !== undefined ? overrides.venceEm
    : dueDateForMonth(monthKey, schedule.venceDia),
   revision: 0
  };
 }

 function validateScheduleInput(input) {
  const { kind, mesInicial, mesFinal, parcelas } = input || {};
  if (!isMonth(mesInicial)) return 'Informe o mês inicial.';
  if (kind === 'parcela') {
   if (!Number.isInteger(parcelas) || parcelas < 2 || parcelas > 36) return 'Informe entre 2 e 36 parcelas.';
   return '';
  }
  if (kind === 'repetir') {
   if (!isMonth(mesFinal)) return 'Informe até que mês repetir.';
   if (mesFinal < mesInicial) return 'O mês final não pode ser anterior ao mês inicial.';
   if (monthDiff(mesInicial, mesFinal) > 119) return 'A repetição pode ir até 10 anos (120 meses).';
   return '';
  }
  return 'Tipo de programação inválido.';
 }

 /* Editar "esta e as próximas": o passado fica. Se a ocorrência não é a
    primeira, a programação antiga é encerrada no mês anterior e nasce uma
    nova dali pra frente (meses pulados futuros são herdados). */
 function planEditNext(schedule, fromMonth, changes, newId) {
  const merged = { ...schedule, ...changes };
  if (fromMonth <= schedule.mesInicial) {
   return { truncated: null, created: normalizeSchedule({ ...merged, id: schedule.id, mesInicial: schedule.mesInicial }) };
  }
  const truncatedFinal = addMonths(fromMonth, -1);
  const truncated = normalizeSchedule({
   ...schedule,
   mesFinal: truncatedFinal,
   mesesPulados: (schedule.mesesPulados || []).filter(m => m < fromMonth),
   parcelas: schedule.kind === 'parcela' ? monthDiff(schedule.mesInicial, truncatedFinal) + 1 : null
  });
  const created = normalizeSchedule({
   ...merged,
   id: newId,
   mesInicial: fromMonth,
   mesesPulados: (schedule.mesesPulados || []).filter(m => m >= fromMonth),
   parcelas: schedule.kind === 'parcela' ? monthDiff(fromMonth, merged.mesFinal) + 1 : null,
   revision: 0
  });
  return { truncated, created };
 }
 function planSkipMonth(schedule, monthKey) {
  return normalizeSchedule({
   ...schedule,
   mesesPulados: [...new Set([...(schedule.mesesPulados || []), monthKey])].sort()
  });
 }
 /* Excluir a série: apaga a programação e as linhas reais futuras ainda não
    pagas (da ocorrência em diante); o histórico pago fica. */
 function planDeleteSeries(schedule, realRows, fromMonth) {
  const mine = (realRows || []).filter(r => r && !r._virtual &&
   decodeRowCategory(r.categoria).seriesId === schedule.id);
  return {
   deleteScheduleId: schedule.id,
   deleteRowIds: mine.filter(r => r.mes >= fromMonth && !r.pago).map(r => String(r.id)),
   keepPaidIds: mine.filter(r => r.pago).map(r => String(r.id))
  };
 }

 /* Migração assistida de parcelados antigos: confere item a item contra o
    que já foi lançado/pago. Na dúvida, NÃO cria programação (ambiguous).
    A programação migrada reaproveita o ID da série antiga, então as linhas
    já lançadas suprimem a desenhada exatamente — zero duplicação. */
 function analyzeLegacyInstallments(rows, schedules, currentMonth) {
  const all = (rows || []).filter(r => r && !r._virtual);
  const knownIds = new Set((schedules || []).map(s => s.id));
  const groups = new Map();
  for (const row of all) {
   const info = decodeRowCategory(row.categoria);
   if (!info.seriesId || !info.installmentCount || !info.installmentStart) continue;
   if (!groups.has(info.seriesId)) groups.set(info.seriesId, []);
   groups.get(info.seriesId).push({ row, info });
  }
  const results = [];
  for (const [seriesId, items] of groups) {
   const first = items[0];
   const start = first.info.installmentStart;
   const count = first.info.installmentCount;
   const end = first.info.seriesEnd || addMonths(start, count - 1);
   const desc = baseDescription(first.info.description);
   const reasons = [];
   if (knownIds.has(seriesId)) { results.push({ seriesId, status: 'already', descricao: desc, reasons: [] }); continue; }
   if (end < currentMonth) { results.push({ seriesId, status: 'ended', descricao: desc, reasons: [] }); continue; }
   const seenMonths = new Set();
   for (const { row, info } of items) {
    if (info.installmentStart !== start || info.installmentCount !== count) reasons.push('parcelas inconsistentes');
    if (normText(baseDescription(info.description)) !== normText(desc)) reasons.push('descrições diferentes na mesma série');
    if (Math.round(Number(row.valor) * 100) !== Math.round(Number(first.row.valor) * 100)) reasons.push('valores diferentes na mesma série');
    if (String(row.tipo) !== String(first.row.tipo)) reasons.push('tipos diferentes na mesma série');
    if (seenMonths.has(row.mes)) reasons.push('duas linhas da série em ' + row.mes);
    seenMonths.add(row.mes);
    if (row.mes < start || row.mes > end) reasons.push('linha fora do período em ' + row.mes);
   }
   if (end !== addMonths(start, count - 1)) reasons.push('mês final não bate com o número de parcelas');
   /* Parecido mas não igual em mês sem linha da série: dúvida, não migra. */
   for (const monthKey of monthsBetween(start, end)) {
    if (seenMonths.has(monthKey)) continue;
    const similar = all.filter(r => r.mes === monthKey &&
     decodeRowCategory(r.categoria).seriesId !== seriesId &&
     (normText(baseDescription(decodeRowCategory(r.categoria).description)) === normText(desc) ||
      (Math.round(Number(r.valor) * 100) === Math.round(Number(first.row.valor) * 100) &&
       normText(baseDescription(decodeRowCategory(r.categoria).description)).includes(normText(desc)))));
    if (similar.length) reasons.push('lançamento parecido em ' + monthKey + ' que não dá para confirmar');
   }
   const uniqueReasons = [...new Set(reasons)];
   if (uniqueReasons.length) {
    results.push({ seriesId, status: 'ambiguous', descricao: desc, reasons: uniqueReasons });
    continue;
   }
   const latest = items.slice().sort((a, b) => a.row.mes < b.row.mes ? -1 : 1).pop();
   const schedule = normalizeSchedule({
    id: seriesId, kind: 'parcela', descricao: desc,
    tipo: first.row.tipo, valor: Number(first.row.valor),
    categoriaDespesa: latest.row.categoriaDespesa || latest.info.category || '',
    natureza: latest.info.nature || 'Fixa', importante: latest.info.important,
    mesInicial: start, mesFinal: end, parcelas: count,
    /* Meses passados sem linha não renascem como pendentes retroativos. */
    mesesPulados: monthsBetween(start, addMonths(currentMonth, -1)).filter(m => !seenMonths.has(m)),
    revision: 0
   });
   results.push({
    seriesId, status: 'candidate', descricao: desc, reasons: [], schedule,
    existingMonths: [...seenMonths].sort(),
    drawnMonths: monthsBetween(currentMonth, end).filter(m => !seenMonths.has(m))
   });
  }
  return results;
 }

 /* Store: detecção do backend novo, cópia local (offline) e fila existente. */
 function createScheduleStore(deps) {
  const post = deps.post;
  const storage = deps.storage;
  const enqueue = deps.enqueue || (async () => { throw new Error('Fila offline indisponível.'); });
  let supported = null; /* null = ainda não sabe; true = backend novo; false = antigo */
  let schedules = [];
  let urlKey = '';
  let persisted = null;
  try { persisted = storage.read(); } catch (_) { persisted = null; }
  function persist() {
   try { storage.write({ urlKey, supported, schedules: schedules.map(scheduleForBackend).filter(Boolean) }); } catch (_) {}
  }
  function setUrlKey(key) {
   const next = String(key || '');
   if (next === urlKey) return;
   urlKey = next;
   if (persisted && persisted.urlKey === next) {
    supported = persisted.supported === true ? true : null;
    schedules = (Array.isArray(persisted.schedules) ? persisted.schedules : [])
     .map(normalizeSchedule).filter(Boolean);
   } else {
    supported = null;
    schedules = [];
   }
  }
  const upsertLocal = schedule => {
   const index = schedules.findIndex(s => s.id === schedule.id);
   if (index >= 0) schedules[index] = schedule; else schedules.push(schedule);
  };
  async function list() {
   let data;
   try {
    data = await post({ action: 'listSchedules' });
   } catch (error) {
    if (supported !== true) supported = false;
    return { ok: false, supported, error };
   }
   if (!data || data.ok !== true || !Array.isArray(data.schedules)) {
    /* Backend antigo não conhece a ação: comportamento atual, sem desenhar. */
    if (supported !== true) supported = false;
    persist();
    return { ok: false, supported };
   }
   supported = true;
   const server = data.schedules.map(normalizeSchedule).filter(Boolean);
   const merged = server.slice();
   for (const local of schedules) {
    const index = merged.findIndex(s => s.id === local.id);
    if (local._pendingDelete) {
     if (index >= 0) merged[index] = local; /* exclusão ainda na fila */
    } else if (local._pending) {
     if (index >= 0) merged[index] = local; else merged.push(local);
    }
   }
   schedules = merged;
   persist();
   return { ok: true, supported: true, schedules: schedules.slice() };
  }
  async function save(schedule, expectedRevision) {
   const clean = scheduleForBackend(schedule);
   if (!clean) throw new Error('Programação inválida.');
   const expected = Math.max(0, Number(expectedRevision) || 0);
   const predictedRevision = expected + 1;
   const previous = schedules.find(s => s.id === clean.id) || null;
   /* Sempre pela fila offline: ordem/dependência com a 1ª parcela e com
      uma exclusão em seguida ficam garantidas, online ou offline. */
   upsertLocal({ ...clean, revision: predictedRevision, _pending: true });
   persist();
   const body = { action: 'saveSchedule', schedule: clean, expectedRevision: expected };
   try {
    const queued = await enqueue('saveSchedule', body);
    const revision = Number(queued?.predictedRevision) || predictedRevision;
    const current = schedules.find(s => s.id === clean.id);
    if (current && current._pending && !current._pendingDelete) {
     upsertLocal({ ...current, revision });
     persist();
    }
    return { ok: true, queued: true, schedule: { ...clean, revision }, operationId: queued?.operationId || queued };
   } catch (error) {
    schedules = schedules.filter(s => s.id !== clean.id);
    if (previous) schedules.push(previous);
    persist();
    throw error;
   }
  }
  async function remove(id, expectedRevision) {
   const previous = schedules.find(s => s.id === id) || null;
   if (previous) upsertLocal({ ...previous, _pendingDelete: true });
   persist();
   const body = { action: 'deleteSchedule', id, expectedRevision: Math.max(0, Number(expectedRevision) || 0) };
   try {
    const queued = await enqueue('deleteSchedule', body);
    if (queued?.cancelled) {
     /* Criar -> excluir antes de sincronizar: cancela os dois, nada
        chega ao backend e nada ressuscita depois. */
     schedules = schedules.filter(s => s.id !== id);
     persist();
     return { ok: true, queued: true, cancelled: true };
    }
    return { ok: true, queued: true, operationId: queued?.operationId || queued };
   } catch (error) {
    schedules = schedules.filter(s => s.id !== id);
    if (previous) schedules.push(previous);
    persist();
    throw error;
   }
  }
  return {
   setUrlKey, list, save, remove,
   get supported() { return supported; },
   get schedules() { return schedules.slice(); },
   getSchedule(id) { return schedules.find(s => s.id === id) || null; },
   applyQueuedOperation(operation) {
    if (!operation || !operation.body) return;
    if (operation.type === 'saveSchedule' && operation.body.schedule) {
     const s = normalizeSchedule(operation.body.schedule);
     if (s) { upsertLocal({ ...s, _pending: true }); if (supported !== true) supported = true; persist(); }
    } else if (operation.type === 'deleteSchedule' && operation.body.id) {
     const existing = schedules.find(s => s.id === operation.body.id);
     if (existing) { upsertLocal({ ...existing, _pendingDelete: true }); persist(); }
    }
   },
   confirmQueued(operation, data) {
    if (!operation || !operation.body) return;
    const id = operation.body.schedule?.id || operation.body.id;
    const local = schedules.find(s => s.id === id);
    if (operation.type === 'saveSchedule') {
     /* Se já existe edição/exclusão mais nova pendente, ela manda:
        confirmar a antiga não pode apagar a intenção atual. */
     if (local && local._pendingDelete) { persist(); return; }
     if (local && local._pending) {
      const localClean = scheduleForBackend(local);
      const opClean = scheduleForBackend(operation.body.schedule);
      const sameContent = JSON.stringify({ ...localClean, revision: 0, updatedAt: '' }) ===
       JSON.stringify({ ...opClean, revision: 0, updatedAt: '' });
      if (!sameContent) { persist(); return; }
     }
     const confirmed = normalizeSchedule(data && data.schedule) ||
      normalizeSchedule(operation.body.schedule);
     if (confirmed) upsertLocal(confirmed);
    } else if (operation.type === 'deleteSchedule') {
     if (local && local._pending && !local._pendingDelete) { persist(); return; }
     schedules = schedules.filter(s => s.id !== operation.body.id);
    }
    persist();
   },
   clearPending(id) {
    schedules = schedules.map(s => s.id === id
     ? normalizeSchedule(scheduleForBackend(s)) : s).filter(Boolean);
    persist();
   }
  };
 }

 return {
  isMonth, addMonths, monthDiff, monthsBetween, normText, baseDescription,
  decodeRowCategory, normalizeSchedule, scheduleForBackend, occurrenceId,
  scheduleCovers, encodeOccurrenceCategory, equivalentRealRow,
  drawnOccurrences, withDrawn, materializedEntry, validateScheduleInput,
  planEditNext, planSkipMonth, planDeleteSeries, analyzeLegacyInstallments,
  createScheduleStore, dueDateForMonth
 };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = MD_SCHEDULES;

/* ================= Integração com o app (só no navegador) ================= */
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
 const SCHEDULES_STORAGE_KEY = 'meuDinheiro.schedules.v1';
 const MIGRATION_CHECKED_KEY = 'meuDinheiro.schedules.migrationChecked.v1';
 const MATERIALIZED_KEY = 'meuDinheiro.schedules.materialized.v1';
 const hashUrl = url => {
  let h = 5381;
  const text = String(url || '');
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
  return 'u' + h.toString(36);
 };
 const scheduleStore = MD_SCHEDULES.createScheduleStore({
  post: async body => {
   const url = typeof api === 'function' ? api() : '';
   if (!url) throw new Error('URL da planilha não configurada.');
   const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(body)
   });
   if (!response.ok) {
    const error = new Error('A planilha respondeu com erro HTTP ' + response.status + '.');
    error.status = response.status;
    error.retryable = response.status >= 500;
    throw error;
   }
   return response.json();
  },
  storage: {
   read: () => { try { return JSON.parse(localStorage.getItem(SCHEDULES_STORAGE_KEY) || 'null'); } catch (_) { return null; } },
   write: value => { try { localStorage.setItem(SCHEDULES_STORAGE_KEY, JSON.stringify(value)); } catch (_) {} }
  },
  enqueue: (type, body) => enqueueOutbox(type, api(), body)
 });
 window.__scheduleStore = scheduleStore;

 let schedulesLastProbeAt = 0;
 let schedulesProbePromise = null;

 function schedulesSupported() {
  if (typeof api === 'function' && api()) scheduleStore.setUrlKey(hashUrl(api()));
  return scheduleStore.supported === true;
 }
 function stripVirtualEntries(rows) {
  return (rows || []).filter(r => r && !r._virtual);
 }
 function withDrawnOccurrences(rows, monthKey) {
  return MD_SCHEDULES.withDrawn(rows, scheduleStore.schedules, monthKey, schedulesSupported());
 }
 function refreshEntriesWithDrawn() {
  if (!window.__mdEntriesLoaded || typeof entries === 'undefined' || typeof month === 'undefined') return;
  entries = withDrawnOccurrences(stripVirtualEntries(entries), month);
  if (window.__uiBridge) window.__uiBridge.notify('load');
 }
 function updateScheduleUiHints() {
  const supported = schedulesSupported();
  const migrationBtn = document.getElementById('legacyMigrationBtn');
  if (migrationBtn) migrationBtn.hidden = !supported;
  const repeatNote = document.getElementById('monthlyRecurrenceNote');
  if (repeatNote) repeatNote.textContent = supported
   ? 'Desenha a ocorrência nos próximos meses (até 10 anos), sem criar lançamentos nem abas. Só vira lançamento quando você pagar.'
   : 'Cria as ocorrências futuras até o mês escolhido.';
  const installmentNote = document.getElementById('installmentNote');
  if (installmentNote) installmentNote.textContent = supported
   ? 'O mês selecionado será a primeira parcela. As seguintes aparecem desenhadas, sem pergunta e sem criar abas.'
   : 'O mês selecionado será a primeira parcela.';
 }
 /* Registro local dos meses que já viraram linha real nesta programação.
    Serve para excluir a série sem varrer mês a mês: só conferimos os
    meses que podem ter linha. known=false = nunca conferido neste
    aparelho (ex.: programação antiga/migrada), aí varre uma vez. */
 function readMaterializedRegistry() {
  try { return JSON.parse(localStorage.getItem(MATERIALIZED_KEY) || '{}') || {}; }
  catch (_) { return {}; }
 }
 function writeMaterializedRegistry(registry) {
  try { localStorage.setItem(MATERIALIZED_KEY, JSON.stringify(registry)); } catch (_) {}
 }
 function scheduleMaterializedInfo(id) {
  const entry = readMaterializedRegistry()[id];
  if (!entry || entry.known !== true) return { known: false, months: [] };
  return { known: true, months: Array.isArray(entry.months) ? entry.months.filter(MD_SCHEDULES.isMonth) : [] };
 }
 function markScheduleMaterializedKnown(id, months = []) {
  if (!id) return;
  const registry = readMaterializedRegistry();
  const current = new Set(scheduleMaterializedInfo(id).months);
  (months || []).forEach(m => { if (MD_SCHEDULES.isMonth(m)) current.add(m); });
  registry[id] = { known: true, months: [...current].sort() };
  writeMaterializedRegistry(registry);
 }
 function registerMaterializedMonth(id, monthKey) {
  if (!id || !MD_SCHEDULES.isMonth(monthKey)) return;
  const info = scheduleMaterializedInfo(id);
  markScheduleMaterializedKnown(id, [...info.months, monthKey]);
 }
 function forgetScheduleMaterialized(id) {
  const registry = readMaterializedRegistry();
  if (registry[id]) { delete registry[id]; writeMaterializedRegistry(registry); }
 }
 async function refreshSchedules(force = false) {
  if (typeof api !== 'function' || !api()) return false;
  scheduleStore.setUrlKey(hashUrl(api()));
  /* listSchedules só ao abrir o app (primeira sonda da sessão) ou quando
     forçado (sincronizar manual / mudar programação / erro). Carregar ou
     trocar de mês não chama o backend de novo. */
  if (!force && schedulesLastProbeAt) return scheduleStore.supported === true;
  if (schedulesProbePromise) return schedulesProbePromise;
  schedulesLastProbeAt = Date.now();
  schedulesProbePromise = (async () => {
   const result = await scheduleStore.list();
   updateScheduleUiHints();
   refreshEntriesWithDrawn();
   return result.supported === true;
  })().finally(() => { schedulesProbePromise = null; });
  return schedulesProbePromise;
 }
 async function ensureSchedulesSupport() {
  if (schedulesSupported()) return true;
  if (navigator.onLine === false) return false;
  /* Não trava o salvar se o backend demorar: a sonda continua atrás. */
  const timeout = new Promise(resolve => setTimeout(() => resolve(false), 6000));
  return Promise.race([refreshSchedules(true), timeout]);
 }
 function scheduleForEntry(item) {
  if (!item) return null;
  const id = item._scheduleId || MD_SCHEDULES.decodeRowCategory(item.categoria).seriesId;
  return id ? scheduleStore.getSchedule(id) : null;
 }
 const cleanEntryForSave = item => {
  const clean = { ...item };
  Object.keys(clean).forEach(key => { if (key.startsWith('_')) delete clean[key]; });
  return clean;
 };
 /* Pagar/editar ocorrência desenhada: materializa a linha real uma vez só.
    Se já existe linha real equivalente no mês, nada é criado de novo. */
 async function materializeVirtualEntry(item, overrides = {}) {
  const schedule = scheduleForEntry(item);
  if (!schedule) throw new Error('Programação não encontrada neste aparelho. Atualize a lista.');
  const monthKey = item._occurrenceMonth || item.mes;
  const existing = stripVirtualEntries(entries).find(row => row.mes === monthKey &&
   MD_SCHEDULES.equivalentRealRow(schedule, row, scheduleStore.schedules));
  if (existing) {
   entries = withDrawnOccurrences(stripVirtualEntries(entries), month);
   if (window.__uiBridge) window.__uiBridge.notify('load');
   return existing;
  }
  const real = MD_SCHEDULES.materializedEntry(schedule, monthKey, overrides);
  entries = entries.map(row => String(row.id) === String(item.id) ? real : row);
  if (!entries.some(row => String(row.id) === String(real.id))) entries.push(real);
  if (typeof locallySavedEntries !== 'undefined') locallySavedEntries.set(String(real.id), real);
  if (window.__uiBridge) window.__uiBridge.notify('load');
  registerMaterializedMonth(schedule.id, monthKey);
  await sendRawSave(cleanEntryForSave(real));
  return real;
 }
 async function saveScheduleFlow(schedule, expectedRevision, options = {}) {
  const result = await scheduleStore.save(schedule, expectedRevision);
  if (options.materializedMonths) {
   markScheduleMaterializedKnown(schedule.id, options.materializedMonths);
  } else if (!expectedRevision && !options.legacyExisting) {
   /* Programação nova: nenhuma linha real além da que o fluxo criar e
      registrar. Excluir a série depois não precisa varrer meses. */
   if (!scheduleMaterializedInfo(schedule.id).known) {
    markScheduleMaterializedKnown(schedule.id, []);
   }
  }
  refreshEntriesWithDrawn();
  if (typeof refreshSyncSignal === 'function') void refreshSyncSignal();
  return result;
 }
 async function deleteScheduleFlow(schedule) {
  const result = await scheduleStore.remove(schedule.id, schedule.revision);
  if (result.cancelled) forgetScheduleMaterialized(schedule.id);
  refreshEntriesWithDrawn();
  if (typeof refreshSyncSignal === 'function') void refreshSyncSignal();
  return result;
 }
 /* Diálogo de escolha (só esta / esta e próximas / série toda). */
 let appChoiceResolver = null;
 function appChoiceDialog(title, message, options) {
  const overlay = document.getElementById('appDialogOverlay');
  const titleEl = document.getElementById('appDialogTitle');
  const content = document.getElementById('appDialogMessage');
  const actions = document.getElementById('appDialogActions');
  if (!overlay || !actions) return Promise.resolve(null);
  if (appChoiceResolver) appChoiceResolver(null);
  titleEl.textContent = title;
  content.textContent = String(message || '');
  actions.replaceChildren();
  actions.style.flexWrap = 'wrap';
  return new Promise(resolve => {
   appChoiceResolver = resolve;
   const finish = value => {
    if (!appChoiceResolver) return;
    const done = appChoiceResolver;
    appChoiceResolver = null;
    overlay.classList.remove('open');
    setTimeout(() => { overlay.hidden = true; }, 180);
    done(value);
   };
   options.forEach(option => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = option.danger ? 'app-dialog-cancel' : 'app-dialog-accept';
    btn.textContent = option.label;
    btn.style.flex = '1 1 auto';
    btn.addEventListener('click', () => finish(option.value));
    actions.appendChild(btn);
   });
   const cancel = document.createElement('button');
   cancel.type = 'button';
   cancel.className = 'app-dialog-cancel';
   cancel.textContent = 'Cancelar';
   cancel.style.flex = '1 1 auto';
   cancel.addEventListener('click', () => finish(null));
   actions.appendChild(cancel);
   overlay.hidden = false;
   requestAnimationFrame(() => overlay.classList.add('open'));
  });
 }
 document.getElementById('appDialogOverlay')?.addEventListener('click', event => {
  if (event.target === event.currentTarget && appChoiceResolver) {
   const done = appChoiceResolver;
   appChoiceResolver = null;
   event.currentTarget.classList.remove('open');
   setTimeout(() => { event.currentTarget.hidden = true; }, 180);
   done(null);
  }
 });

 function isLegacyMigrationChecked() {
  try {
   return localStorage.getItem(MIGRATION_CHECKED_KEY) === hashUrl(api());
  } catch (_) { return false; }
 }
 /* Migração assistida: só com confirmação, item a item; na dúvida não cria. */
 async function offerLegacyMigration() {
  if (!(await ensureSchedulesSupport())) {
   toast('A planilha ainda não tem programações. Atualize o Apps Script primeiro.', true);
   return;
  }
  const confirmed = await appConfirm(
   'Vou conferir os parcelados antigos na planilha (uma varredura única, pode demorar um pouco). ' +
   'Nada é apagado nem alterado: para cada parcelado eu pergunto antes de transformar em programação. ' +
   'Se algo estiver duvidoso, deixo como está para você decidir.'
  );
  if (!confirmed) return;
  toast('Conferindo parcelados antigos…');
  let rows;
  try {
   rows = await fetchMonthRange(
    MD_SCHEDULES.addMonths(monthNow, -35),
    MD_SCHEDULES.addMonths(monthNow, 35)
   );
  } catch (error) {
   toast('Não consegui conferir todos os meses (' + error.message + '). Nada foi migrado.', true);
   return;
  }
  const results = MD_SCHEDULES.analyzeLegacyInstallments(rows, scheduleStore.schedules, monthNow);
  const candidates = results.filter(r => r.status === 'candidate');
  const ambiguous = results.filter(r => r.status === 'ambiguous');
  let created = 0;
  let declined = 0;
  for (const candidate of candidates) {
   const s = candidate.schedule;
   const ok = await appConfirm(
    'Transformar em programação?\n\n• ' + s.descricao + ' — ' + money(s.valor) +
    ' · parcela ' + Math.min(s.parcelas, MD_SCHEDULES.monthDiff(s.mesInicial, monthNow) + 1) + '/' + s.parcelas +
    '\n• Período: ' + monthLabel(s.mesInicial) + ' a ' + monthLabel(s.mesFinal) +
    '\n• Já lançado em ' + candidate.existingMonths.length + ' mês(es) (fica como está, sem duplicar)' +
    '\n• Próximos meses passam a aparecer desenhados: ' +
    (candidate.drawnMonths.length ? candidate.drawnMonths.map(monthLabel).join(', ') : 'nenhum')
   );
   if (!ok) { declined++; continue; }
   try {
    await saveScheduleFlow(s, 0, { legacyExisting: true, materializedMonths: candidate.existingMonths || [] });
    created++;
   } catch (error) {
    toast('Não consegui migrar "' + s.descricao + '": ' + error.message, true);
   }
  }
  if (ambiguous.length) {
   await appAlert(
    'Estes parcelados ficaram como estão, para você decidir (não criei programação nem ocorrência):\n\n' +
    ambiguous.map(r => '• ' + r.descricao + ': ' + r.reasons.join('; ')).join('\n')
   );
  }
  if (!candidates.length && !ambiguous.length) {
   try { localStorage.setItem(MIGRATION_CHECKED_KEY, hashUrl(api())); } catch (_) {}
   toast('Nenhum parcelado antigo para migrar.');
  } else if (!ambiguous.length && !declined && created === candidates.length) {
   try { localStorage.setItem(MIGRATION_CHECKED_KEY, hashUrl(api())); } catch (_) {}
   toast(created + ' parcelado(s) migrado(s). As próximas parcelas já aparecem desenhadas.');
  } else if (created) {
   toast(created + ' parcelado(s) migrado(s).');
  }
  refreshEntriesWithDrawn();
 }
 document.getElementById('legacyMigrationBtn')?.addEventListener('click', () => void offerLegacyMigration());
 updateScheduleUiHints();

 /* Hooks da fila offline (data-service.js). */
 window.applyQueuedScheduleOperation = operation => scheduleStore.applyQueuedOperation(operation);
 window.onScheduleOperationSynced = (operation, data) => {
  scheduleStore.confirmQueued(operation, data);
  refreshEntriesWithDrawn();
 };
 window.onScheduleOperationConflict = operation => {
  const id = operation?.body?.schedule?.id || operation?.body?.id;
  if (id) scheduleStore.clearPending(id);
  void refreshSchedules(true);
 };
 window.onScheduleOperationDiscarded = operation => {
  const id = operation?.body?.schedule?.id || operation?.body?.id;
  if (id) scheduleStore.clearPending(id);
  void refreshSchedules(true);
 };

 window.schedulesSupported = schedulesSupported;
 window.refreshSchedules = refreshSchedules;
 window.ensureSchedulesSupport = ensureSchedulesSupport;
 window.withDrawnOccurrences = withDrawnOccurrences;
 window.stripVirtualEntries = stripVirtualEntries;
 window.scheduleForEntry = scheduleForEntry;
 window.materializeVirtualEntry = materializeVirtualEntry;
 window.saveScheduleFlow = saveScheduleFlow;
 window.deleteScheduleFlow = deleteScheduleFlow;
 window.appChoiceDialog = appChoiceDialog;
 window.isLegacyMigrationChecked = isLegacyMigrationChecked;
 window.offerLegacyMigration = offerLegacyMigration;
 window.updateScheduleUiHints = updateScheduleUiHints;
 window.refreshEntriesWithDrawn = refreshEntriesWithDrawn;
 window.scheduleMaterializedInfo = scheduleMaterializedInfo;
 window.registerMaterializedMonth = registerMaterializedMonth;
 window.markScheduleMaterializedKnown = markScheduleMaterializedKnown;
 window.cleanEntryForSave = cleanEntryForSave;
}
