/* Busca global, calendário de vencimentos e janela do Desfazer.
   Tudo no front-end: usa os meses já carregados/cache do aparelho e o
   vencimento salvo no lançamento. Nenhum servidor novo. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.MDGlobalTools = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const UNDO_MS = 5000;
  const pad = (n) => String(n).padStart(2, '0');

  function normalizeText(value) {
    return String(value == null ? '' : value)
      .toLocaleLowerCase('pt-BR')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function monthOffsetKey(monthKey, offset) {
    const [y, m] = String(monthKey).split('-').map(Number);
    const d = new Date(y, m - 1 + offset, 1);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1);
  }

  function monthKeysAround(monthKey, back, forward) {
    const keys = [];
    for (let i = -back; i <= forward; i++) keys.push(monthOffsetKey(monthKey, i));
    return keys;
  }

  /* row: {item, month, description, category, person, type, paid, amount} */
  function matchesSearch(row, query) {
    const q = normalizeText(query);
    if (!q) return false;
    const state = row.paid ? 'pago paga quitado recebida recebido' : 'pendente em aberto a receber';
    const typeText = row.type === 'Entrada' ? 'entrada receita' : 'despesa gasto';
    const amountText = Number(row.amount || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 });
    const text = normalizeText([row.description, row.category, row.person, typeText, state, amountText, row.month].join(' '));
    if (text.includes(q)) return true;
    const digits = q.replace(/\D/g, '');
    return digits.length >= 2 && text.replace(/\D/g, '').includes(digits);
  }

  function searchAll(rows, query) {
    const found = (rows || []).filter((row) => matchesSearch(row, query));
    const byMonth = new Map();
    found.forEach((row) => {
      if (!byMonth.has(row.month)) byMonth.set(row.month, []);
      byMonth.get(row.month).push(row);
    });
    const groups = [...byMonth.entries()]
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([month, items]) => ({
        month,
        items,
        expenseTotal: items.filter((r) => r.type !== 'Entrada').reduce((s, r) => s + Number(r.amount || 0), 0),
        incomeTotal: items.filter((r) => r.type === 'Entrada').reduce((s, r) => s + Number(r.amount || 0), 0)
      }));
    return {
      groups,
      count: found.length,
      expenseTotal: groups.reduce((s, g) => s + g.expenseTotal, 0),
      incomeTotal: groups.reduce((s, g) => s + g.incomeTotal, 0)
    };
  }

  function dateKeyOf(date) {
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }

  function parseDateKey(key) {
    const m = String(key || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  }

  /* Semana de domingo a sábado que contém a data. */
  function weekRange(dateKey) {
    const date = parseDateKey(dateKey);
    if (!date) return null;
    const start = new Date(date.getFullYear(), date.getMonth(), date.getDate() - date.getDay());
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    return { start: dateKeyOf(start), end: dateKeyOf(end) };
  }

  /* items: lançamentos com venceEm 'YYYY-MM-DD', pago, tipo, valor. */
  function dueItemsOn(items, dateKey) {
    return (items || []).filter((item) => item && item.venceEm === dateKey);
  }

  function weekDueTotal(items, dateKey) {
    const range = weekRange(dateKey);
    if (!range) return { total: 0, count: 0, start: '', end: '' };
    const due = (items || []).filter((item) =>
      item && item.tipo !== 'Entrada' && !item.pago &&
      item.venceEm && item.venceEm >= range.start && item.venceEm <= range.end);
    return {
      total: due.reduce((s, item) => s + Number(item.valor || 0), 0),
      count: due.length,
      start: range.start,
      end: range.end
    };
  }

  /* Grade do mês: células de domingo a sábado, com pontinhos por tipo
     de vencimento do dia (pendente âmbar, paga verde, entrada azul). */
  function calendarModel(monthKey, items, todayKey) {
    const [y, m] = String(monthKey).split('-').map(Number);
    const first = new Date(y, m - 1, 1);
    const lastDay = new Date(y, m, 0).getDate();
    const startOffset = first.getDay();
    const cellCount = Math.ceil((startOffset + lastDay) / 7) * 7;
    const byDate = new Map();
    (items || []).forEach((item) => {
      if (!item || !item.venceEm || item.venceEm.slice(0, 7) !== monthKey) return;
      if (!byDate.has(item.venceEm)) byDate.set(item.venceEm, []);
      byDate.get(item.venceEm).push(item);
    });
    const cells = [];
    for (let i = 0; i < cellCount; i++) {
      const day = i - startOffset + 1;
      const inMonth = day >= 1 && day <= lastDay;
      const date = inMonth ? monthKey + '-' + pad(day) : '';
      const dayItems = inMonth ? (byDate.get(date) || []) : [];
      const dots = [];
      if (dayItems.some((it) => it.tipo !== 'Entrada' && !it.pago)) dots.push('pending');
      if (dayItems.some((it) => it.tipo !== 'Entrada' && it.pago)) dots.push('paid');
      if (dayItems.some((it) => it.tipo === 'Entrada')) dots.push('income');
      cells.push({ date, day: inMonth ? day : null, inMonth, isToday: !!date && date === todayKey, dots, count: dayItems.length });
    }
    return { month: monthKey, lastDay, cells };
  }

  return {
    UNDO_MS,
    normalizeText,
    monthOffsetKey,
    monthKeysAround,
    matchesSearch,
    searchAll,
    dateKeyOf,
    weekRange,
    dueItemsOn,
    weekDueTotal,
    calendarModel
  };
});
