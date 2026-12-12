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
    const cache = CacheService.getScriptCache();
    const rateKey = 'wr-register-' + digest_(email).slice(0,32);
    if (cache.get(rateKey)) throw new Error('Já enviamos uma confirmação recentemente para este endereço. Aguarde 15 minutos.');
    if (MailApp.getRemainingDailyQuota() < 1) throw new Error('A cota diária de e-mails foi atingida. Tente novamente amanhã.');
    const token = randomToken_();
    const expires = Date.now() + 24 * 60 * 60 * 1000;
    const secretHash = digest_(String(data.secret));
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
  const report = buildReport_(entries, period, timezone, new Date(), String(record[13] || ''), true);
  MailApp.sendEmail({to:String(record[2]),subject:report.subject,body:report.text,htmlBody:report.html});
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
      const report = buildReport_(entries, String(r[8]), String(r[7]), now, String(r[13] || ''));
      if (MailApp.getRemainingDailyQuota() < 1) throw new Error('Cota diária de e-mails esgotada.');
      MailApp.sendEmail({to:String(r[2]),subject:report.subject,body:report.text,htmlBody:report.html});
      r[11] = now.toISOString();
      r[12] = periodKey;
      r[10] = now.toISOString();
      sheet.getRange(i+2,1,1,WR.headers.length).setValues([r]);
    } catch (err) {
      console.error('Falha no relatório de ' + r[2] + ': ' + err);
    }
  });
}

function buildReport_(entries, period, timezone, now, unsubscribeToken, isTest) {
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
  const selected = entries.filter(x => x.date >= from && x.date <= to);
  const income = selected.filter(x => x.type === 'Entrada').reduce((s,x)=>s+x.value,0);
  const expense = selected.filter(x => x.type !== 'Entrada').reduce((s,x)=>s+x.value,0);
  const balance = income-expense;
  const brl = n => n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
  const lines = selected.slice().sort((a,b)=>a.date.localeCompare(b.date)).map(x =>
    '<tr><td style="padding:8px;border-bottom:1px solid #e5eaf0">' + escapeHtml_(x.date.split('-').reverse().join('/')) + '</td><td style="padding:8px;border-bottom:1px solid #e5eaf0">' + escapeHtml_(x.type) + '</td><td style="padding:8px;border-bottom:1px solid #e5eaf0">' + escapeHtml_(x.description) + '</td><td style="padding:8px;border-bottom:1px solid #e5eaf0;text-align:right">' + brl(x.value) + '</td></tr>'
  ).join('');
  const unsubscribeUrl = unsubscribeToken ? ScriptApp.getService().getUrl() + '?action=unsubscribe&token=' + encodeURIComponent(unsubscribeToken) : '';
  const unsubscribeLink = unsubscribeUrl ? '<p><a href="' + unsubscribeUrl + '">Cancelar recebimento dos relatórios</a></p>' : '';
  const testNote = isTest ? '<p style="background:#eef4f8;border:1px solid #c9d9e4;border-radius:8px;padding:10px 12px">Este é um <b>e-mail de teste</b>, enviado agora pelo botão Enviar teste do aplicativo. O relatório de verdade continua saindo no dia e horário escolhidos.</p>' : '';
  const html = '<div style="font:14px Arial;color:#243447;max-width:720px;margin:auto"><h2 style="color:#176fc1">Meu Dinheiro · Relatório semanal' + (isTest ? ' (teste)' : '') + '</h2>' + testNote + '<p>Período: <b>' + from.split('-').reverse().join('/') + ' a ' + to.split('-').reverse().join('/') + '</b></p><div style="display:flex;gap:12px;flex-wrap:wrap"><p>Entradas: <b>' + brl(income) + '</b></p><p>Despesas: <b>' + brl(expense) + '</b></p><p>Saldo: <b>' + brl(balance) + '</b></p></div><table style="width:100%;border-collapse:collapse"><thead><tr><th align="left">Data</th><th align="left">Tipo</th><th align="left">Descrição</th><th align="right">Valor</th></tr></thead><tbody>' + (lines || '<tr><td colspan="4">Nenhum lançamento no período.</td></tr>') + '</tbody></table><p style="color:#788696;font-size:11px">Enviado automaticamente pelo Meu Dinheiro.</p>' + unsubscribeLink + '</div>';
  const text = (isTest ? '[TESTE] ' : '') + 'Meu Dinheiro — Relatório semanal\nPeríodo: ' + from + ' a ' + to + '\nEntradas: ' + brl(income) + '\nDespesas: ' + brl(expense) + '\nSaldo: ' + brl(balance) + '\nLançamentos: ' + selected.length + (unsubscribeUrl ? '\nCancelar recebimento: ' + unsubscribeUrl : '');
  return {subject:(isTest ? '[Teste] ' : '') + 'Seu relatório semanal — Meu Dinheiro',html:html,text:text};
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
    return {date:date,type:String(x.type || 'Gasto').slice(0,30),description:String(x.description || '').slice(0,180),value:Math.max(0,Number(x.value)||0)};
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
