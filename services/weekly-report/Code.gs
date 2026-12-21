/**
 * Meu Dinheiro — serviço de relatórios semanais
 * Implante como Web App: executar como proprietário; acesso: qualquer pessoa.
 * Execute setupWeeklyReportService() uma vez antes de implantar.
 */
const WR = {
  sheetName: 'Assinaturas',
  headers: ['installationId','secretHash','email','verified','enabled','day','time','timezone','period','entriesJson','updatedAt','lastSentAt','lastPeriodKey','confirmToken','confirmExpiresAt'],
  triggerHandler: 'processWeeklyReports',
  appUrl: 'https://ciriacodp.github.io/gastos/'
};

function setupWeeklyReportService() {
  const owner = Session.getEffectiveUser().getEmail();
  if (!owner) throw new Error('O Google não disponibilizou o e-mail da conta executora. Execute esta função conectado à conta proprietária.');
  const props = PropertiesService.getScriptProperties();
  let id = props.getProperty('WR_DATABASE_ID');
  let ss;
  if (id) {
    ss = SpreadsheetApp.openById(id);
  } else {
    ss = SpreadsheetApp.create('Meu Dinheiro — dados dos relatórios semanais');
    id = ss.getId();
    props.setProperty('WR_DATABASE_ID', id);
  }
  let sheet = ss.getSheetByName(WR.sheetName);
  if (!sheet) sheet = ss.insertSheet(WR.sheetName);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, WR.headers.length).setValues([WR.headers]);
    sheet.setFrozenRows(1);
  }
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === WR.triggerHandler).forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger(WR.triggerHandler).timeBased().everyMinutes(5).create();
  props.setProperty('WR_OWNER_EMAIL', owner);
  return { owner: owner, database: ss.getUrl(), message: 'Banco criado e verificação automática configurada.' };
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.action === 'confirm' && p.token) return confirmSubscription_(String(p.token));
  if (p.action === 'unsubscribe' && p.token) return unsubscribe_(String(p.token));
  if (p.action === 'health') {
    const owner = PropertiesService.getScriptProperties().getProperty('WR_OWNER_EMAIL') || '';
    return jsonOutput_({ ok: true, service: 'Meu Dinheiro Weekly Reports', ownerConfigured: !!owner });
  }
  return HtmlService.createHtmlOutput('<main style="font:16px Arial;padding:24px">Serviço de relatórios semanais do Meu Dinheiro.</main>');
}

function doPost(e) {
  try {
    const raw = e && e.postData && e.postData.contents || '';
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') throw new Error('Solicitação inválida.');
    if (data.action === 'register') return jsonOutput_(register_(data));
    if (data.action === 'sync') return jsonOutput_(syncData_(data));
    if (data.action === 'disable') return jsonOutput_(disable_(data));
    if (data.action === 'test') return jsonOutput_(testReport_(data));
    throw new Error('Ação não reconhecida.');
  } catch (err) {
    return jsonOutput_({ ok: false, error: String(err && err.message || err) });
  }
}

function register_(data) {
  validateIdentity_(data);
  const email = validEmail_(data.email);
  const day = Number(data.day);
  if (!Number.isInteger(day) || day < 0 || day > 6) throw new Error('Dia inválido.');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(data.time || ''))) throw new Error('Horário inválido.');
  const timezone = validTimezone_(data.timezone);
  const period = ['previous_week','last_7_days','current_week'].includes(data.period) ? data.period : 'previous_week';
  const entries = validateEntries_(data.entries);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = databaseSheet_();
    const row = findInstallation_(sheet, data.installationId);
    const secretHash = digest_(String(data.secret));
    /* Salvar de novo a mesma configuração (mesma instalação, mesma chave e
       mesmo e-mail já confirmado) preserva o "confirmado": atualiza agenda e
       cópia sem mandar outro link de confirmação. */
    const existing = row ? sheet.getRange(row,1,1,WR.headers.length).getValues()[0] : null;
    const alreadyVerified = !!(existing && existing[1] === secretHash
      && String(existing[2] || '').toLowerCase() === email && existing[3] === true);
    if (alreadyVerified) {
      const record = [data.installationId,secretHash,email,true,true,day,String(data.time),timezone,period,JSON.stringify(entries),new Date().toISOString(),existing[11] || '',existing[12] || '',existing[13] || '',existing[14] || ''];
      sheet.getRange(row,1,1,WR.headers.length).setValues([record]);
      return { ok:true, status:'verified' };
    }
    const cache = CacheService.getScriptCache();
    const rateKey = 'wr-register-' + digest_(email).slice(0,32);
    if (cache.get(rateKey)) throw new Error('Já enviamos uma confirmação recentemente para este endereço. Aguarde 15 minutos.');
    if (MailApp.getRemainingDailyQuota() < 1) throw new Error('A cota diária de e-mails foi atingida. Tente novamente amanhã.');
    const token = randomToken_();
    const expires = Date.now() + 24 * 60 * 60 * 1000;
    const record = [data.installationId,secretHash,email,false,true,day,String(data.time),timezone,period,JSON.stringify(entries),new Date().toISOString(),'','',token,expires];
    if (row) sheet.getRange(row,1,1,WR.headers.length).setValues([record]);
    else sheet.appendRow(record);
    MailApp.sendEmail({
      to: email,
      subject: 'Confirme seu relatório semanal — Meu Dinheiro',
      body: 'Para confirmar o recebimento dos relatórios semanais, abra este link: ' + confirmationUrl_(token) + '\n\nO link expira em 24 horas. Se você não solicitou, ignore esta mensagem.',
      htmlBody: '<p>Você solicitou receber o relatório semanal do Meu Dinheiro.</p><p><a href="' + confirmationUrl_(token) + '">Confirmar meu e-mail</a></p><p>O link expira em 24 horas. Se não solicitou, ignore esta mensagem.</p>'
    });
    cache.put(rateKey, '1', 900);
    return { ok:true, status:'confirmation_sent' };
  } finally {
    lock.releaseLock();
  }
}

function syncData_(data) {
  validateIdentity_(data);
  const entries = validateEntries_(data.entries);
  const sheet = databaseSheet_();
  const row = findInstallation_(sheet, data.installationId);
  if (!row) throw new Error('Instalação não cadastrada. Salve novamente a configuração do relatório.');
  const record = sheet.getRange(row,1,1,WR.headers.length).getValues()[0];
  if (record[1] !== digest_(String(data.secret))) throw new Error('Autorização da instalação inválida.');
  record[9] = JSON.stringify(entries);
  record[10] = new Date().toISOString();
  sheet.getRange(row,1,1,WR.headers.length).setValues([record]);
  return { ok:true, status:record[3] === true ? 'verified' : 'awaiting_confirmation' };
}

function disable_(data) {
  validateIdentity_(data);
  const sheet = databaseSheet_();
  const row = findInstallation_(sheet, data.installationId);
  if (!row) return { ok:true };
  const record = sheet.getRange(row,1,1,WR.headers.length).getValues()[0];
  if (record[1] !== digest_(String(data.secret))) throw new Error('Autorização da instalação inválida.');
  record[4] = false;
  record[9] = '[]';
  record[10] = new Date().toISOString();
  sheet.getRange(row,1,1,WR.headers.length).setValues([record]);
  return { ok:true };
}

function testReport_(data) {
  validateIdentity_(data);
  const sheet = databaseSheet_();
  const row = findInstallation_(sheet, data.installationId);
  if (!row) throw new Error('Instalação não cadastrada. Salve a configuração do relatório antes de testar.');
  const record = sheet.getRange(row,1,1,WR.headers.length).getValues()[0];
  if (record[1] !== digest_(String(data.secret))) throw new Error('Autorização da instalação inválida.');
  if (record[3] !== true) throw new Error('Falta confirmar o e-mail: clique no link de confirmação que chegou na sua caixa de entrada e teste de novo.');
  if (record[4] !== true) throw new Error('Relatório desativado. Ative e salve a configuração antes de testar.');
  const cache = CacheService.getScriptCache();
  const rateKey = 'wr-test-' + digest_(String(data.installationId)).slice(0,32);
  if (cache.get(rateKey)) throw new Error('Teste enviado há pouco. Aguarde 2 minutos para enviar outro.');
  if (MailApp.getRemainingDailyQuota() < 1) throw new Error('A cota diária de e-mails foi atingida. Tente novamente amanhã.');
  /* Dados atuais vindos do app; sem eles, usa a cópia já guardada. */
  const entries = Array.isArray(data.entries) ? validateEntries_(data.entries) : JSON.parse(String(record[9] || '[]'));
  const period = ['previous_week','last_7_days','current_week'].includes(data.period) ? data.period : String(record[8]);
  const timezone = validTimezone_(data.timezone || record[7]);
  const now = new Date();
  const attachment = monthPdfAttachment_(entries, timezone, now);
  const report = buildReport_(entries, period, timezone, now, String(record[13] || ''), true, !!attachment);
  const message = {to:String(record[2]),subject:report.subject,body:report.text,htmlBody:report.html};
  if (attachment) message.attachments = [attachment];
  MailApp.sendEmail(message);
  cache.put(rateKey, '1', 120);
  /* Atualiza a cópia com os dados atuais, sem mexer no envio agendado. */
  record[9] = JSON.stringify(entries);
  record[10] = new Date().toISOString();
  sheet.getRange(row,1,1,WR.headers.length).setValues([record]);
  return { ok:true, status:'test_sent', email:String(record[2]) };
}

function confirmSubscription_(token) {
  const sheet = databaseSheet_();
  const row = findToken_(sheet, token);
  if (!row) return HtmlService.createHtmlOutput('Este link é inválido ou já foi utilizado.');
  const record = sheet.getRange(row,1,1,WR.headers.length).getValues()[0];
  if (Number(record[14]) < Date.now()) return HtmlService.createHtmlOutput('Este link expirou. Volte ao aplicativo e salve a configuração para receber outro.');
  record[3] = true;
  record[13] = randomToken_();
  record[14] = '';
  record[10] = new Date().toISOString();
  sheet.getRange(row,1,1,WR.headers.length).setValues([record]);
  return HtmlService.createHtmlOutput('<main style="font:16px Arial;max-width:560px;margin:60px auto;padding:24px;text-align:center"><h2>E-mail confirmado!</h2><p>Seu relatório semanal do Meu Dinheiro está ativado.</p><a href="' + WR.appUrl + '">Abrir aplicativo</a></main>');
}

function unsubscribe_(token) {
  const sheet = databaseSheet_();
  const row = findToken_(sheet, token);
  if (!row) return HtmlService.createHtmlOutput('Este link é inválido ou já foi utilizado.');
  const record = sheet.getRange(row,1,1,WR.headers.length).getValues()[0];
  record[4] = false;
  record[9] = '[]';
  record[13] = '';
  record[14] = '';
  sheet.getRange(row,1,1,WR.headers.length).setValues([record]);
  return HtmlService.createHtmlOutput('Relatórios semanais desativados.');
}

function processWeeklyReports() {
  const sheet = databaseSheet_();
  const last = sheet.getLastRow();
  if (last < 2) return;
  const rows = sheet.getRange(2,1,last-1,WR.headers.length).getValues();
  const now = new Date();
  rows.forEach((r,i) => {
    if (r[3] !== true || r[4] !== true || !r[2]) return;
    try {
      const local = Utilities.formatDate(now, String(r[7]), 'yyyy-MM-dd|u|HH:mm');
      const parts = local.split('|');
      const day = Number(parts[1]) % 7;
      const hourMinute = parts[2].split(':').map(Number);
      const currentMinute = hourMinute[0] * 60 + hourMinute[1];
      const configuredTime = String(r[6] || '20:00').split(':').map(Number);
      const targetMinute = configuredTime[0] * 60 + configuredTime[1];
      const configuredDay = Number(r[5]);
      const windowEnd = targetMinute + 15;
      const scheduled = (day === configuredDay && currentMinute >= targetMinute && currentMinute < Math.min(windowEnd, 1440)) ||
        (windowEnd > 1440 && day === (configuredDay + 1) % 7 && currentMinute < windowEnd - 1440);
      if (!scheduled) return;
      const periodKey = Utilities.formatDate(now, String(r[7]), 'yyyy-ww');
      if (r[12] === periodKey) return;
      const entries = JSON.parse(String(r[9] || '[]'));
      const attachment = monthPdfAttachment_(entries, String(r[7]), now);
      const report = buildReport_(entries, String(r[8]), String(r[7]), now, String(r[13] || ''), false, !!attachment);
      if (MailApp.getRemainingDailyQuota() < 1) throw new Error('Cota diária de e-mails esgotada.');
      const message = {to:String(r[2]),subject:report.subject,body:report.text,htmlBody:report.html};
      if (attachment) message.attachments = [attachment];
      MailApp.sendEmail(message);
      r[11] = now.toISOString();
      r[12] = periodKey;
      r[10] = now.toISOString();
      sheet.getRange(i+2,1,1,WR.headers.length).setValues([r]);
    } catch (err) {
      console.error('Falha no relatório de ' + r[2] + ': ' + err);
    }
  });
}

function buildReport_(entries, period, timezone, now, unsubscribeToken, isTest, hasAttachment) {
  const localDate = Utilities.formatDate(now, timezone, 'yyyy-MM-dd');
  const weekday = Number(Utilities.formatDate(now, timezone, 'u'));
  let startOffset = 1 - weekday;
  let endOffset = 0;
  if (period === 'previous_week') {
    startOffset = -weekday - 6;
    endOffset = -weekday;
  } else if (period === 'last_7_days') {
    startOffset = -6;
  }
  const from = shiftReportDate_(localDate, startOffset);
  const to = shiftReportDate_(localDate, endOffset);
  const currentMonth = localDate.slice(0, 7);
  const monthNames = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
  const monthName = monthNames[Number(currentMonth.slice(5, 7)) - 1];
  const brl = n => n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
  const sum = list => list.reduce((s,x)=>s+x.value,0);
  const isIncome = x => x.type === 'Entrada';
  /* Cópia antiga sem campos novos: normaliza igual ao validateEntries_. */
  const all = (entries || []).map(x => ({
    date:String(x.date || ''),
    month:/^\d{4}-\d{2}$/.test(String(x.month || '')) ? String(x.month) : String(x.date || '').slice(0,7),
    paid:x.paid === undefined ? true : x.paid === true,
    paidDate:x.paid === false ? '' : (/^\d{4}-\d{2}-\d{2}$/.test(String(x.paidDate || '')) ? String(x.paidDate) : String(x.date || '')),
    type:String(x.type || 'Gasto'),
    description:String(x.description || ''),
    category:String(x.category || ''),
    scheduled:x.scheduled === true,
    dueDate:/^\d{4}-\d{2}-\d{2}$/.test(String(x.dueDate || '')) ? String(x.dueDate) : '',
    person:String(x.person || ''),
    nature:String(x.nature || ''),
    important:x.important === true,
    value:Math.max(0,Number(x.value)||0)
  })).filter(x => x.date && x.month);

  /* Seções pelo vencimento real: vencida é data passada (qualquer mês);
     sem data, pendente do mês atual ou de meses anteriores. Nada de
     aproximar atraso pelo mês do lançamento. */
  const in7Days = shiftReportDate_(localDate, 7);
  const byDue = (a,b)=>a.dueDate.localeCompare(b.dueDate) || b.value-a.value;
  const overdue = all.filter(x => !isIncome(x) && !x.paid && x.dueDate && x.dueDate < localDate)
    .sort(byDue);
  const dueSoon = all.filter(x => !isIncome(x) && !x.paid && x.dueDate && x.dueDate >= localDate && x.dueDate <= in7Days)
    .sort(byDue);
  const pendingNoDate = all.filter(x => !isIncome(x) && !x.paid && !x.dueDate && x.month <= currentMonth)
    .sort((a,b)=>a.month.localeCompare(b.month) || b.value-a.value);
  const pendingMonth = all.filter(x => !isIncome(x) && !x.paid && x.month === currentMonth)
    .sort((a,b)=>b.value-a.value);
  const nextMonth = shiftReportDate_(currentMonth + '-01', 32).slice(0,7);
  const pendingNext = all.filter(x => !isIncome(x) && !x.paid && x.scheduled && x.month === nextMonth &&
      !(x.dueDate && x.dueDate <= in7Days))
    .sort((a,b)=>b.value-a.value);
  let paidList = all.filter(x => !isIncome(x) && x.paid && x.paidDate >= from && x.paidDate <= to)
    .sort((a,b)=>a.paidDate.localeCompare(b.paidDate));
  /* Teste mostra bastante coisa sempre: semana sem pagamento, mostra as
     pagas do mês inteiro em vez de um relatório de zeros. */
  let paidTitle = 'Pagas nesta semana';
  let paidTotalLabel = 'Total pago na semana';
  if (isTest && !paidList.length) {
    paidList = all.filter(x => !isIncome(x) && x.paid && x.month === currentMonth)
      .sort((a,b)=>(a.paidDate||a.date).localeCompare(b.paidDate||b.date));
    if (paidList.length) {
      paidTitle = 'Pagas em ' + monthName + ' (teste mostrando o mês inteiro)';
      paidTotalLabel = 'Total pago no mês';
    }
  }
  const incomeMonth = all.filter(x => isIncome(x) && x.month === currentMonth)
    .sort((a,b)=>(b.paid-a.paid) || b.value-a.value);
  const incomeTotal = sum(incomeMonth);
  const paidMonthTotal = sum(all.filter(x => !isIncome(x) && x.paid && x.month === currentMonth));
  const pendingMonthTotal = sum(pendingMonth);
  const overdueTotal = sum(overdue);
  const dueSoonTotal = sum(dueSoon);
  const pendingNoDateTotal = sum(pendingNoDate);
  const paidListTotal = sum(paidList);
  const balance = incomeTotal - paidMonthTotal - pendingMonthTotal;

  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
  const summaryParts = [];
  if (pendingMonth.length) summaryParts.push('você tem ' + plural(pendingMonth.length,'conta pendente','contas pendentes') + ' em ' + monthName + ' (' + brl(pendingMonthTotal) + ')');
  if (overdue.length) summaryParts.push(plural(overdue.length,'vencida','vencidas') + ' (' + brl(overdueTotal) + ')');
  if (dueSoon.length) summaryParts.push(plural(dueSoon.length,'vence','vencem') + ' nos próximos 7 dias (' + brl(dueSoonTotal) + ')');
  if (paidList.length) summaryParts.push('já pagou ' + brl(paidListTotal) + (paidTitle.indexOf('mês inteiro') >= 0 ? ' neste mês' : ' nesta semana'));
  const summary = summaryParts.length
    ? summaryParts.join(', ').replace(/^./, c => c.toUpperCase()) + '.'
    : 'Nenhuma conta pendente em ' + monthName + ' e nada pago nesta semana.';

  const dayLabel = x => {
    const d = x.paid && x.paidDate ? x.paidDate : (!x.paid && x.dueDate ? x.dueDate : x.date);
    return d.slice(8,10) + '/' + d.slice(5,7);
  };
  const dueMeta = x => !x.paid && x.dueDate
    ? (x.dueDate < localDate ? 'venceu ' : 'vence ') + x.dueDate.slice(8,10) + '/' + x.dueDate.slice(5,7) : '';
  const row = (x, badge, badgeBg, valueColor) =>
    '<tr>' +
    '<td style="padding:9px 8px 9px 0;border-bottom:1px solid #e3ebef;vertical-align:top;width:52px"><span style="display:inline-block;background:#e8f1f4;color:#0f4c5c;font-weight:bold;font-size:12px;border-radius:7px;padding:4px 7px">' + dayLabel(x) + '</span></td>' +
    '<td style="padding:9px 8px;border-bottom:1px solid #e3ebef;vertical-align:top"><div style="font-weight:bold;color:#16303a">' + escapeHtml_(x.description || x.category || x.type) + (x.important ? ' ★' : '') + '</div>' +
    '<div style="color:#7a8b93;font-size:12px">' + escapeHtml_([x.category, x.nature, x.person, x.scheduled ? 'programada' : '', dueMeta(x), x.month < currentMonth ? 'de ' + monthNames[Number(x.month.slice(5,7))-1] : ''].filter(Boolean).join(' · ')) + '</div></td>' +
    (badge ? '<td style="padding:9px 4px;border-bottom:1px solid #e3ebef;vertical-align:top;text-align:right"><span style="display:inline-block;background:' + badgeBg + ';color:#ffffff;font-weight:bold;font-size:10px;border-radius:999px;padding:3px 9px">' + badge + '</span></td>' : '') +
    '<td style="padding:9px 0 9px 8px;border-bottom:1px solid #e3ebef;vertical-align:top;text-align:right;font-weight:bold;color:' + valueColor + ';white-space:nowrap">' + brl(x.value) + '</td></tr>';
  const section = (dot, title, rowsHtml, totalLabel, totalValue, totalColor) => rowsHtml
    ? '<h3 style="margin:24px 0 4px;font-size:16px;color:#0f2f3a"><span style="color:' + dot + '">●</span> ' + escapeHtml_(title) + '</h3>' +
      '<table role="presentation" style="width:100%;border-collapse:collapse">' + rowsHtml + '</table>' +
      (totalLabel ? '<p style="text-align:right;margin:8px 0 0;font-weight:bold;color:' + totalColor + '">' + escapeHtml_(totalLabel) + ': ' + brl(totalValue) + '</p>' : '')
    : '';
  const cap = (list, n) => list.slice(0, n);
  const moreNote = (list, n) => list.length > n
    ? '<tr><td colspan="4" style="padding:8px 0;color:#7a8b93;font-size:12px">e mais ' + (list.length - n) + ' no aplicativo…</td></tr>' : '';

  const card = (bg, labelColor, label, value, sub) =>
    '<td style="padding:4px;width:25%;vertical-align:top"><div style="background:' + bg + ';border-radius:12px;padding:12px">' +
    '<div style="color:' + labelColor + ';font-size:11px;font-weight:bold">' + label + '</div>' +
    '<div style="color:#16303a;font-size:16px;font-weight:bold;margin:4px 0 2px">' + brl(value) + '</div>' +
    '<div style="color:#7a8b93;font-size:11px">' + sub + '</div></div></td>';
  const cards = '<table role="presentation" style="width:100%;border-collapse:collapse;margin:14px -4px 0"><tr>' +
    card('#fdf3e0','#b97a12','Pendentes do mês',pendingMonthTotal,plural(pendingMonth.length,'conta','contas')) +
    card('#fdecea','#c0392b','Vencidas',overdueTotal,plural(overdue.length,'conta','contas')) +
    card('#e8f1f4','#0f6f8c',paidTitle.indexOf('mês inteiro') >= 0 ? 'Pagas no mês' : 'Pagas na semana',paidListTotal,plural(paidList.length,'conta','contas')) +
    card('#e6f4ec','#1e7d4f','Saldo previsto · ' + monthName.slice(0,3),balance,'entradas - despesas') +
    '</tr></table>';

  const barBase = Math.max(incomeTotal, paidMonthTotal + pendingMonthTotal, 1);
  const paidPct = Math.round(paidMonthTotal / barBase * 100);
  const pendingPct = Math.round(pendingMonthTotal / barBase * 100);
  const restPct = Math.max(0, 100 - paidPct - pendingPct);
  const bar = '<table role="presentation" style="width:100%;border-collapse:collapse;margin:10px 0 12px"><tr>' +
    (paidPct ? '<td style="background:#1b7f9e;height:14px;border-radius:7px 0 0 7px;width:' + paidPct + '%"></td>' : '') +
    (pendingPct ? '<td style="background:#f2b84b;height:14px;width:' + pendingPct + '%"></td>' : '') +
    (restPct ? '<td style="background:#e8f1f4;height:14px;border-radius:0 7px 7px 0;width:' + restPct + '%"></td>' : '') +
    '</tr></table>';
  const summaryRow = (dot, label, value) =>
    '<tr><td style="padding:3px 0;color:#16303a"><span style="color:' + dot + '">●</span> ' + label + '</td>' +
    '<td style="padding:3px 0;text-align:right;font-weight:bold;color:#16303a">' + brl(value) + '</td></tr>';
  const monthSummary = '<h3 style="margin:24px 0 4px;font-size:16px;color:#0f2f3a"><span style="color:#0f4c5c">●</span> Resumo de ' + monthName + '</h3>' + bar +
    '<table role="presentation" style="width:100%;border-collapse:collapse">' +
    summaryRow('#1e7d4f','Entradas do mês',incomeTotal) +
    summaryRow('#1b7f9e','Despesas já pagas',paidMonthTotal) +
    summaryRow('#b97a12','Despesas pendentes',pendingMonthTotal) +
    summaryRow('#16303a','Saldo previsto',balance) +
    '</table>';

  const unsubscribeUrl = unsubscribeToken ? ScriptApp.getService().getUrl() + '?action=unsubscribe&token=' + encodeURIComponent(unsubscribeToken) : '';
  const attachmentNote = hasAttachment ? '<p style="background:#e8f1f4;border-radius:10px;padding:10px 12px;color:#0f4c5c">📎 Em anexo vai o <b>relatório completo de ' + monthName + ' em PDF</b>, com todas as despesas e entradas do mês e o que ainda falta pagar.</p>' : '';
  const testNote = isTest ? '<p style="background:#fdf3e0;border:1px solid #f0d9a8;border-radius:10px;padding:10px 12px;color:#7a5510">Este é um <b>e-mail de teste</b>, enviado agora pelo botão Enviar teste do aplicativo. O relatório de verdade continua saindo no dia e horário escolhidos.</p>' : '';
  const periodLabel = 'Semana de ' + from.slice(8,10) + '/' + from.slice(5,7) + ' a ' + to.slice(8,10) + '/' + to.slice(5,7) + '/' + to.slice(0,4);

  const html =
    '<div style="font:14px Arial,Helvetica,sans-serif;color:#243447;background:#eef4f6;padding:18px 10px">' +
    '<div style="max-width:640px;margin:auto;background:#ffffff;border-radius:16px;overflow:hidden">' +
    '<div style="background:#0b3542;color:#ffffff;padding:20px 22px">' +
    '<div style="font-size:20px;font-weight:bold">Meu Dinheiro' + (isTest ? ' <span style="background:#14586b;font-size:11px;border-radius:999px;padding:3px 10px;vertical-align:middle">TESTE</span>' : '') + '</div>' +
    '<div style="color:#b9d4dc;margin-top:2px">Relatório semanal</div>' +
    '<div style="color:#dcebf0;margin-top:8px;font-size:13px">' + periodLabel + '</div></div>' +
    '<div style="padding:18px 22px 22px">' +
    testNote +
    attachmentNote +
    '<p style="font-size:16px;font-weight:bold;color:#16303a;line-height:1.45;margin:4px 0 0">' + escapeHtml_(summary) + '</p>' +
    cards +
    section('#c0392b','Vencidas — resolver primeiro', cap(overdue,10).map(x=>row(x,'VENCIDA','#c0392b','#c0392b')).join('') + moreNote(overdue,10), overdue.length ? 'Total vencido' : '', overdueTotal, '#c0392b') +
    section('#b97a12','Vencem em 7 dias', cap(dueSoon,12).map(x=>row(x,'VENCE LOGO','#b97a12','#16303a')).join('') + moreNote(dueSoon,12), dueSoon.length ? 'Total a vencer' : '', dueSoonTotal, '#b97a12') +
    section('#7a8b93','Pendentes sem data', cap(pendingNoDate,12).map(x=>row(x,'PENDENTE','#7a8b93','#16303a')).join('') + moreNote(pendingNoDate,12), pendingNoDate.length ? 'Total sem data' : '', pendingNoDateTotal, '#7a8b93') +
    section('#1b7f9e',paidTitle, cap(paidList,12).map(x=>row(x,'PAGA','#1e7d4f','#5b6b72')).join('') + moreNote(paidList,12), paidList.length ? paidTotalLabel : '', paidListTotal, '#0f6f8c') +
    section('#1e7d4f','Entradas de ' + monthName, cap(incomeMonth,10).map(x=>row(x, x.paid ? 'RECEBIDA' : 'A RECEBER', x.paid ? '#1e7d4f' : '#b97a12', x.paid ? '#1e7d4f' : '#b97a12')).join('') + moreNote(incomeMonth,10), incomeMonth.length ? 'Total de entradas' : '', incomeTotal, '#1e7d4f') +
    section('#0f4c5c','Programadas para ' + monthNames[Number(nextMonth.slice(5,7))-1], cap(pendingNext,8).map(x=>row(x,'PROGRAMADA','#0f6f8c','#16303a')).join('') + moreNote(pendingNext,8), pendingNext.length ? 'Total programado' : '', sum(pendingNext), '#0f6f8c') +
    monthSummary +
    '<p style="text-align:center;margin:24px 0 6px"><a href="' + WR.appUrl + '" style="display:inline-block;background:#0b3542;color:#ffffff;font-weight:bold;text-decoration:none;border-radius:999px;padding:12px 26px">Abrir o Meu Dinheiro</a></p>' +
    '<p style="text-align:center;color:#7a8b93;font-size:11px">Enviado automaticamente pelo Meu Dinheiro.' +
    (unsubscribeUrl ? ' · <a href="' + unsubscribeUrl + '" style="color:#0f6f8c">Cancelar recebimento</a>' : '') + '</p>' +
    '</div></div></div>';

  const textLines = [
    (isTest ? '[TESTE] ' : '') + 'Meu Dinheiro — Relatório semanal',
    periodLabel,
    summary,
    '',
    'Pendentes de ' + monthName + ': ' + brl(pendingMonthTotal) + ' (' + plural(pendingMonth.length,'conta','contas') + ')',
    'Vencidas: ' + brl(overdueTotal) + ' (' + plural(overdue.length,'conta','contas') + ')',
    'Vencem em 7 dias: ' + brl(dueSoonTotal) + ' (' + plural(dueSoon.length,'conta','contas') + ')',
    'Pendentes sem data: ' + brl(pendingNoDateTotal) + ' (' + plural(pendingNoDate.length,'conta','contas') + ')',
    paidTitle + ': ' + brl(paidListTotal) + ' (' + plural(paidList.length,'conta','contas') + ')',
    'Entradas de ' + monthName + ': ' + brl(incomeTotal),
    'Saldo previsto de ' + monthName + ': ' + brl(balance)
  ];
  const textSection = (title, list) => {
    if (!list.length) return;
    textLines.push('', title + ':');
    cap(list,12).forEach(x => textLines.push('- ' + dayLabel(x) + ' ' + (x.description || x.category || x.type) + ': ' + brl(x.value)));
    if (list.length > 12) textLines.push('- e mais ' + (list.length - 12) + ' no aplicativo…');
  };
  textSection('Vencidas', overdue);
  textSection('Vencem em 7 dias', dueSoon);
  textSection('Pendentes sem data', pendingNoDate);
  textSection(paidTitle, paidList);
  textSection('Entradas de ' + monthName, incomeMonth);
  if (hasAttachment) textLines.push('', 'Em anexo: relatório completo de ' + monthName + ' em PDF, com todas as despesas e entradas do mês.');
  if (unsubscribeUrl) textLines.push('', 'Cancelar recebimento: ' + unsubscribeUrl);

  return {subject:(isTest ? '[Teste] ' : '') + 'Seu relatório semanal — Meu Dinheiro',html:html,text:textLines.join('\n')};
}

/* PDF do mês corrente completo, no mesmo estilo do relatório do app:
   faixa petróleo, cartões de totais, bloco âmbar "Ainda falta pagar" e
   todas as despesas e entradas do mês. Se a conversão falhar, devolve
   null e o e-mail sai sem anexo, em vez de perder o relatório. */
function monthPdfAttachment_(entries, timezone, now) {
  try {
    const localDate = Utilities.formatDate(now, timezone, 'yyyy-MM-dd');
    const currentMonth = localDate.slice(0, 7);
    const monthNames = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
    const monthSlugs = ['janeiro','fevereiro','marco','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
    const monthIndex = Number(currentMonth.slice(5, 7)) - 1;
    const monthName = monthNames[monthIndex];
    const year = currentMonth.slice(0, 4);
    const brl = n => n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
    const sum = list => list.reduce((s,x)=>s+x.value,0);
    const all = (entries || []).map(x => ({
      month:/^\d{4}-\d{2}$/.test(String(x.month || '')) ? String(x.month) : String(x.date || '').slice(0,7),
      paid:x.paid === undefined ? true : x.paid === true,
      type:String(x.type || 'Gasto'),
      description:String(x.description || ''),
      category:String(x.category || ''),
      scheduled:x.scheduled === true,
      dueDate:/^\d{4}-\d{2}-\d{2}$/.test(String(x.dueDate || '')) ? String(x.dueDate) : '',
      person:String(x.person || ''),
      nature:String(x.nature || ''),
      important:x.important === true,
      value:Math.max(0,Number(x.value)||0)
    })).filter(x => x.month === currentMonth);
    const isIncome = x => x.type === 'Entrada';
    const expenses = all.filter(x => !isIncome(x)).sort((a,b)=>a.description.localeCompare(b.description,'pt-BR'));
    const incomes = all.filter(isIncome).sort((a,b)=>a.description.localeCompare(b.description,'pt-BR'));
    const pending = expenses.filter(x => !x.paid).sort((a,b)=>
      (a.dueDate || '9999-12-31').localeCompare(b.dueDate || '9999-12-31') || b.value-a.value);
    const totalIncome = sum(incomes);
    const totalExpenses = sum(expenses);
    const paidExpenses = sum(expenses.filter(x => x.paid));
    const pendingTotal = sum(pending);
    const paidIncome = sum(incomes.filter(x => x.paid));
    const pendingIncome = totalIncome - paidIncome;
    const balance = totalIncome - totalExpenses;
    const generatedAt = Utilities.formatDate(now, timezone, 'dd/MM/yyyy HH:mm');

    const row = x => {
      const meta = [x.category, x.nature, x.person, x.scheduled ? 'programada' : '',
        x.dueDate ? 'vence ' + x.dueDate.slice(8,10) + '/' + x.dueDate.slice(5,7) : ''].filter(Boolean).join(' · ');
      const status = x.paid ? (isIncome(x) ? 'Recebida' : 'Paga') : (isIncome(x) ? 'A receber' : 'Pendente');
      return '<tr><td><b>' + escapeHtml_(x.description || x.category || x.type) + (x.important ? ' ★' : '') + '</b>' +
        (meta ? '<br/><span class="meta">' + escapeHtml_(meta) + '</span>' : '') + '</td>' +
        '<td><span class="badge ' + (x.paid ? 'paid' : 'pending') + '">' + status + '</span></td>' +
        '<td class="amount' + (isIncome(x) ? ' positive' : '') + '">' + (isIncome(x) ? '+ ' : '− ') + brl(x.value) + '</td></tr>';
    };
    const table = (list, emptyText) => list.length
      ? '<table><thead><tr><th>Descrição</th><th>Status</th><th class="amount">Valor</th></tr></thead><tbody>' +
        list.map(row).join('') + '</tbody></table>'
      : '<p class="empty">' + emptyText + '</p>';
    const totalLine = (label, value) => '<p class="total">' + label + ': <b>' + brl(value) + '</b></p>';
    const card = (cls, label, value, sub) =>
      '<td class="cardcell"><div class="card ' + cls + '"><div class="cardlabel">' + label + '</div>' +
      '<div class="cardvalue">' + brl(value) + '</div><div class="cardsub">' + sub + '</div></div></td>';
    const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

    const pendingBlock = pending.length
      ? '<div class="pendingbox"><h2 class="pendingtitle">⚠ Ainda falta pagar <span class="count">' + plural(pending.length,'conta','contas') + '</span></h2>' +
        '<table><tbody>' + pending.map(row).join('') + '</tbody></table>' +
        totalLine('Total que falta pagar', pendingTotal) + '</div>'
      : '<div class="pendingbox done"><h2 class="donetitle">✓ Nada falta pagar</h2>' +
        '<p class="donenote">Todas as despesas de ' + monthName + ' estão pagas.</p></div>';

    const html = '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"/>' +
      '<style>' +
      '@page{size:A4 portrait;margin:12mm}' +
      'body{font:12px Arial,Helvetica,sans-serif;color:#243447;margin:0}' +
      '.band{background:#0b3542;color:#ffffff;padding:18px 20px;border-radius:12px}' +
      '.brand{font-size:20px;font-weight:bold}.sub{color:#b9d4dc;margin-top:2px}.period{color:#dcebf0;margin-top:8px;font-size:12px}' +
      'table{width:100%;border-collapse:collapse}th{padding:6px 8px 6px 0;text-align:left;color:#7a8b93;font-size:10px;border-bottom:1px solid #e3ebef}th.amount{padding-right:0}' +
      'td{padding:7px 8px 7px 0;border-bottom:1px solid #e3ebef;vertical-align:top}td:last-child{padding-right:0}' +
      '.meta{color:#7a8b93;font-size:10px}.amount{text-align:right;white-space:nowrap;font-weight:bold;color:#16303a}.amount.positive{color:#1e7d4f}' +
      '.badge{display:inline-block;padding:3px 9px;border-radius:999px;font-size:10px;font-weight:bold;color:#ffffff;white-space:nowrap}' +
      '.badge.paid{background:#1e7d4f}.badge.pending{background:#b97a12}' +
      '.cards{margin:14px 0 4px}.cardcell{width:25%;padding:0 4px;vertical-align:top}' +
      '.card{border-radius:12px;padding:11px}.cardlabel{font-size:10px;font-weight:bold}.cardvalue{font-size:15px;font-weight:bold;color:#16303a;margin:4px 0 2px}.cardsub{color:#7a8b93;font-size:10px}' +
      '.card.income{background:#e6f4ec}.card.income .cardlabel{color:#1e7d4f}' +
      '.card.expense{background:#e8f1f4}.card.expense .cardlabel{color:#0f6f8c}' +
      '.card.balance{background:#e6f4ec}.card.balance .cardlabel{color:#1e7d4f}' +
      '.card.balance.negative{background:#fdecea}.card.balance.negative .cardlabel{color:#c0392b}' +
      '.card.pending{background:#fdf3e0}.card.pending .cardlabel{color:#b97a12}' +
      'h2{font-size:15px;color:#0f2f3a;margin:20px 0 4px}h2 .count{color:#7a8b93;font-size:11px;font-weight:normal}' +
      '.pendingbox{background:#fdf3e0;border:1px solid #f0d9a8;border-radius:14px;padding:4px 14px 12px;margin-top:16px}' +
      '.pendingbox h2{margin-top:12px}.pendingtitle{color:#7a5510}' +
      '.pendingbox.done{background:#e6f4ec;border-color:#bfe3cf}.donetitle{color:#1e7d4f}.donenote{color:#3d5a4a;margin:4px 0 6px}' +
      '.total{text-align:right;margin:9px 0 0;color:#16303a}' +
      '.empty{padding:16px;text-align:center;color:#7a8b93;background:#f4f8fa;border:1px dashed #d5e2e8;border-radius:10px}' +
      '.footer{margin-top:20px;padding-top:9px;border-top:1px solid #e3ebef;color:#7a8b93;font-size:10px}' +
      'tr{page-break-inside:avoid}thead{display:table-header-group}' +
      '</style></head><body>' +
      '<div class="band"><div class="brand">Meu Dinheiro</div>' +
      '<div class="sub">Relatório financeiro completo</div>' +
      '<div class="period">' + monthName.charAt(0).toUpperCase() + monthName.slice(1) + ' de ' + year + ' · gerado em ' + generatedAt + '</div></div>' +
      '<table class="cards"><tr>' +
      card('income','ENTRADAS',totalIncome,plural(incomes.length,'lançamento','lançamentos')) +
      card('expense','DESPESAS',totalExpenses,plural(expenses.length,'lançamento','lançamentos')) +
      card('balance' + (balance < 0 ? ' negative' : ''),'SALDO DO MÊS',balance,'entradas − despesas') +
      card('pending','AINDA FALTA PAGAR',pendingTotal,plural(pending.length,'conta pendente','contas pendentes')) +
      '</tr></table>' +
      pendingBlock +
      '<h2>Despesas de ' + monthName + ' <span class="count">' + plural(expenses.length,'lançamento','lançamentos') + '</span></h2>' +
      table(expenses, 'Nenhuma despesa neste mês.') +
      (expenses.length ? totalLine('Total de despesas', totalExpenses) + totalLine('Já pago', paidExpenses) : '') +
      '<h2>Entradas de ' + monthName + ' <span class="count">' + plural(incomes.length,'lançamento','lançamentos') + '</span></h2>' +
      table(incomes, 'Nenhuma entrada neste mês.') +
      (incomes.length ? totalLine('Total de entradas', totalIncome) + totalLine('Já recebido', paidIncome) + (pendingIncome ? totalLine('A receber', pendingIncome) : '') : '') +
      '<p class="footer">Documento gerado pelo Meu Dinheiro · ' + plural(all.length,'lançamento','lançamentos') + ' no mês</p>' +
      '</body></html>';

    const blob = HtmlService.createHtmlOutput(html).getAs('application/pdf');
    blob.setName('meu-dinheiro-relatorio-' + monthSlugs[monthIndex] + '-' + year + '.pdf');
    return blob;
  } catch (err) {
    console.error('Falha ao gerar o PDF do mês: ' + err);
    return null;
  }
}

function shiftReportDate_(dateText, offset) {
  const parts = String(dateText).split('-').map(Number);
  const shifted = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + offset));
  return Utilities.formatDate(shifted, 'UTC', 'yyyy-MM-dd');
}

function validateIdentity_(data) {
  if (!data.installationId || !/^inst-[a-zA-Z0-9-]{12,100}$/.test(String(data.installationId))) throw new Error('Identificador inválido.');
  if (!data.secret || String(data.secret).length < 32) throw new Error('Chave da instalação inválida.');
}
function validateEntries_(entries) {
  if (!Array.isArray(entries) || entries.length > 5000) throw new Error('Lista de lançamentos inválida ou muito grande.');
  return entries.map(x => {
    const date = String(x.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Data de lançamento inválida.');
    /* Campos novos são opcionais: cópia antiga (só date/type/description/
       value) continua valendo — mês sai da data e, sem paid, trata como
       pago na data, que era o comportamento do relatório antigo. */
    const month = /^\d{4}-\d{2}$/.test(String(x.month || '')) ? String(x.month) : date.slice(0,7);
    const paid = x.paid === undefined ? true : x.paid === true;
    const paidDate = paid && /^\d{4}-\d{2}-\d{2}$/.test(String(x.paidDate || '')) ? String(x.paidDate) : (paid ? date : '');
    /* Vencimento opcional: cópia antiga sem o campo cai em "sem data". */
    const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(String(x.dueDate || '')) ? String(x.dueDate) : '';
    return {
      date:date,
      month:month,
      paid:paid,
      paidDate:paidDate,
      type:String(x.type || 'Gasto').slice(0,30),
      description:String(x.description || '').slice(0,180),
      category:String(x.category || '').slice(0,60),
      scheduled:x.scheduled === true,
      dueDate:dueDate,
      person:String(x.person || '').slice(0,80),
      nature:String(x.nature || '').slice(0,20),
      important:x.important === true,
      value:Math.max(0,Number(x.value)||0)
    };
  });
}
function validEmail_(email) {
  const value = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw new Error('E-mail inválido.');
  return value;
}
function validTimezone_(timezone) {
  const value = String(timezone || 'America/Sao_Paulo');
  try { Utilities.formatDate(new Date(),value,'yyyy-MM-dd'); return value; }
  catch (err) { return 'America/Sao_Paulo'; }
}
function databaseSheet_() {
  const id = PropertiesService.getScriptProperties().getProperty('WR_DATABASE_ID');
  if (!id) throw new Error('Execute setupWeeklyReportService() primeiro.');
  return SpreadsheetApp.openById(id).getSheetByName(WR.sheetName);
}
function findInstallation_(sheet,id) {
  if (sheet.getLastRow()<2) return 0;
  const values=sheet.getRange(2,1,sheet.getLastRow()-1,1).getValues();
  const index=values.findIndex(r=>String(r[0])===String(id));
  return index<0?0:index+2;
}
function findToken_(sheet,token) {
  if (sheet.getLastRow()<2) return 0;
  const values=sheet.getRange(2,14,sheet.getLastRow()-1,1).getValues();
  const index=values.findIndex(r=>String(r[0])===String(token));
  return index<0?0:index+2;
}
function confirmationUrl_(token) {
  const url=ScriptApp.getService().getUrl();
  if (!url) throw new Error('Implante o serviço como Web App antes de cadastrar e-mails.');
  return url + '?action=confirm&token=' + encodeURIComponent(token);
}
function randomToken_() {
  return Utilities.getUuid().replace(/-/g,'') + Utilities.getUuid().replace(/-/g,'');
}
function digest_(value) {
  const bytes=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,value,Utilities.Charset.UTF_8);
  return Utilities.base64EncodeWebSafe(bytes);
}
function escapeHtml_(value) {
  return String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function jsonOutput_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
