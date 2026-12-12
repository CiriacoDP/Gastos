const Alexa = require('ask-sdk-core');
const { SkillRequestSignatureVerifier, TimestampVerifier } = require('ask-sdk-express-adapter');

const SKILL_ID = process.env.ALEXA_SKILL_ID;

function voice(text) {
  return `<voice name="Vitoria"><prosody rate="100%">${text}</prosody></voice>`;
}

function speak(handlerInput, text, reprompt) {
  const builder = handlerInput.responseBuilder.speak(voice(text));
  if (reprompt) builder.reprompt(voice(reprompt));
  else builder.withShouldEndSession(true);
  return builder.getResponse();
}

const AUDIO_BASE = 'https://gastos-sigma-nine.vercel.app/api/audio?name=';
function speakAudio(handlerInput, name, reprompt) {
  const builder = handlerInput.responseBuilder.speak(`<audio src="${AUDIO_BASE}${name}"/>`);
  if (reprompt) builder.reprompt(voice(reprompt)); else builder.withShouldEndSession(true);
  return builder.getResponse();
}
function speakMixed(handlerInput, audioName, text) {
  return handlerInput.responseBuilder.speak(`<audio src="${AUDIO_BASE}${audioName}"/>` + voice(text)).withShouldEndSession(true).getResponse();
}
const LaunchHandler = {
  canHandle: (i) => Alexa.getRequestType(i.requestEnvelope) === 'LaunchRequest',
  handle: async (i) => {
    await refreshWidget(i).catch(() => {});
    const b = i.responseBuilder.speak(voice('Oi, Diego. Quer saldo, contas, resumo ou lançar uma despesa?')).reprompt(voice('Saldo, contas, resumo ou lançar despesa?'));
    return comTela(i, b, 'Meus gastos', 'Oi, Diego', ['Peça saldo, contas, resumo', 'ou lance uma despesa pelo valor.']).getResponse();
  }
};

function intentHandler(name, fn) {
  return {
    canHandle: (i) => Alexa.getRequestType(i.requestEnvelope) === 'IntentRequest' && Alexa.getIntentName(i.requestEnvelope) === name,
    handle: fn
  };
}


const crypto = require('crypto');
const MEU_DINHEIRO_URL = process.env.MEU_DINHEIRO_URL;

function monthNow() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).formatToParts(new Date());
  const y = parts.find(p => p.type === 'year').value;
  const m = parts.find(p => p.type === 'month').value;
  return `${y}-${m}`;
}
function money(v) {
  return Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
function cleanDesc(c) {
  return String(c || '').replace(/\[!CAT:[A-Za-z]+!\]/g, '').replace(/^\[[^\]]+\]\s*/, '').trim() || 'sem descrição';
}
let entriesCache = { rows: null, expires: 0, pending: null };
async function fetchEntries(force = false) {
  if (!MEU_DINHEIRO_URL) return null;
  if (!force && entriesCache.rows && Date.now() < entriesCache.expires) return entriesCache.rows;
  if (!force && entriesCache.pending) return entriesCache.pending;
  const sep = MEU_DINHEIRO_URL.includes('?') ? '&' : '?';
  const url = `${MEU_DINHEIRO_URL}${sep}action=state&month=${monthNow()}&_=${Date.now()}`;
  entriesCache.pending = (async () => {
    const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const data = await r.json();
    const rows = data.rows || data.entries || data.items || (Array.isArray(data) ? data : []);
    const mapped = rows.map(x => ({
      id: String(x.id ?? x.ID ?? ''),
      revision: Number(x.revision ?? x.Revision ?? 0),
      tipo: String(x.tipo ?? x.Tipo ?? x.type ?? 'Gasto'),
      categoria: cleanDesc(x.categoria ?? x.Categoria ?? x.category ?? ''),
      valor: Number(x.valor ?? x.Valor ?? x.value ?? 0),
      pago: x.pago === true || x.pago === 1 || String(x.pago).toLowerCase() === 'true' || String(x.pago).toLowerCase() === 'sim',
      dia: Number(x.dia ?? x.Dia ?? x.day ?? 0)
    }));
    entriesCache = { rows: mapped, expires: Date.now() + 45000, pending: null };
    return mapped;
  })().catch(e => { entriesCache.pending = null; throw e; });
  return entriesCache.pending;
}
function totals(rows) {
  const entradas = rows.filter(r => r.tipo === 'Entrada').reduce((a, r) => a + r.valor, 0);
  const gastos = rows.filter(r => r.tipo !== 'Entrada').reduce((a, r) => a + r.valor, 0);
  const abertos = rows.filter(r => r.tipo !== 'Entrada' && !r.pago);
  const aberto = abertos.reduce((a, r) => a + r.valor, 0);
  return { entradas, gastos, saldo: entradas - gastos, abertos, aberto };
}

// ---- Widget (Echo Show): DataStore via REST API ----
// Requer no console: interfaces Alexa Presentation Language + Data Store
// (+ extensão alexaext:datastore:10) e, na Vercel, ALEXA_CLIENT_ID e
// ALEXA_CLIENT_SECRET (Tools > Permissions da skill). Sem isso, é no-op.
const DS_NAMESPACE = 'MeuDinheiro';
const DS_KEY = 'resumo';
let lwaCache = { token: null, expires: 0 };
async function lwaToken() {
  const id = process.env.ALEXA_CLIENT_ID, secret = process.env.ALEXA_CLIENT_SECRET;
  if (!id || !secret) return null;
  if (lwaCache.token && Date.now() < lwaCache.expires) return lwaCache.token;
  const body = new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret, scope: 'alexa::datastore' });
  const r = await fetch('https://api.amazon.com/auth/o2/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body });
  if (!r.ok) throw new Error('LWA HTTP ' + r.status + ' ' + (await r.text().catch(() => '')).slice(0, 200));
  const data = await r.json();
  lwaCache = { token: data.access_token, expires: Date.now() + (Number(data.expires_in || 3600) - 60) * 1000 };
  return lwaCache.token;
}

function proximaConta(abertos) {
  if (!abertos.length) return null;
  const hoje = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', day: '2-digit' }).format(new Date()));
  const ordenadas = [...abertos].sort((a, b) => (a.dia || 99) - (b.dia || 99));
  return ordenadas.find(r => r.dia >= hoje) || ordenadas[0];
}
function contasTexto(t) {
  if (!t.abertos.length) return 'Nenhuma conta em aberto';
  const n = t.abertos.length;
  const base = `${n} ${n === 1 ? 'conta' : 'contas'} · ${money(t.aberto)}`;
  const p = proximaConta(t.abertos);
  return p ? `${base}\nPróxima: ${p.categoria}${p.dia ? ` · dia ${p.dia}` : ''} · ${money(p.valor)}` : base;
}
function widgetContent(t) {
  const quando = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date());
  return {
    saldo: money(t.saldo),
    contas: contasTexto(t),
    atualizado: `Atualizado em ${quando}`
  };
}
// Nunca quebra a resposta falada: erro aqui só vai pro log.
async function updateWidget(handlerInput, rows) {
  try {
    const userId = handlerInput.requestEnvelope?.context?.System?.user?.userId;
    const token = userId && await lwaToken();
    if (!token) { console.error('DataStore sem token LWA (envs ALEXA_CLIENT_ID/SECRET?) ou sem userId'); return; }
    // Endpoint regional vem no envelope (pt-BR nem sempre e api.amazonalexa.com).
    const endpoint = process.env.ALEXA_API_ENDPOINT
      || handlerInput.requestEnvelope?.context?.System?.apiEndpoint
      || 'https://api.amazonalexa.com';
    const r = await fetch(`${endpoint}/v1/datastore/commands`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        commands: [{ type: 'PUT_OBJECT', namespace: DS_NAMESPACE, key: DS_KEY, content: widgetContent(totals(rows)) }],
        target: { type: 'USER', id: userId },
        attemptDeliveryUntil: new Date(Date.now() + 24 * 3600 * 1000).toISOString()
      })
    });
    if (!r.ok) console.error('DataStore HTTP', r.status, (await r.text().catch(() => '')).slice(0, 300));
    else console.log('DataStore OK', DS_NAMESPACE, DS_KEY, endpoint);
  } catch (e) { console.error('DataStore erro', e.message); }
}
async function refreshWidget(handlerInput) {
  const rows = await fetchEntries().catch(() => null);
  if (rows) await updateWidget(handlerInput, rows);
}

const NOT_CONNECTED = 'Ainda falta ligar a planilha do Meu dinheiro na skill. Assim que o Diego colar o endereço nas configurações, eu consulto de verdade.';


// ---- Telas APL no Echo Show (mesmo visual do widget) ----
function aplSupported(i) {
  return !!i.requestEnvelope?.context?.System?.device?.supportedInterfaces?.['Alexa.Presentation.APL'];
}
function screenDoc(titulo, destaque, linhas) {
  const botao = (id, label, arg, filled, spacing) => ({
    id, type: 'TouchWrapper', grow: 1, spacing,
    onPress: [{ type: 'SendEvent', arguments: [arg], flags: { interactionMode: 'STANDARD' } }],
    item: { type: 'Frame', width: '100%', height: '@btnH', borderRadius: '@btnRadius',
      backgroundColor: filled ? '#1E88A8' : '#0A3040',
      ...(filled ? {} : { borderColor: '#35C4B5', borderWidth: '3dp' }),
      item: { type: 'Container', direction: 'row', height: '100%', width: '100%', alignItems: 'center', justifyContent: 'center',
        items: [{ type: 'Text', text: label, color: filled ? '#FFFFFF' : '#D7EEF5', fontSize: '@btnFont', fontWeight: '800', textAlign: 'center', maxLines: 1 }] } }
  });
  // Cada detalhe vira um cartão que preenche a largura; em tela larga e com
  // poucos itens, os cartões ficam lado a lado (landscape do Echo Show 15).
  const cartao = (txt, spacing, grow) => ({
    type: 'Frame', ...(grow ? { grow: 1 } : { width: '100%' }), spacing,
    borderRadius: '@cardRadius', backgroundColor: '#103F52', borderColor: '#1E5A72', borderWidth: '2dp',
    item: { type: 'Container', direction: 'row', width: '100%', alignItems: 'center',
      paddingLeft: '@cardPad', paddingRight: '@cardPad', paddingTop: '@cardPadV', paddingBottom: '@cardPadV',
      items: [{ type: 'Text', text: txt, color: '#EAF6FA', fontSize: '@linhaSize', fontWeight: '700', width: '100%', maxLines: 2 }] }
  });
  const poucos = linhas.length <= 3;
  const detalhes = poucos ? [
    { type: 'Container', when: '${viewport.width >= 700}', direction: 'row', width: '100%', spacing: '@gapCards',
      items: linhas.map((l, idx) => cartao(l, idx === 0 ? undefined : '20dp', true)) },
    { type: 'Container', when: '${viewport.width < 700}', direction: 'column', width: '100%', spacing: '@gapCards',
      items: linhas.map((l, idx) => cartao(l, idx === 0 ? undefined : '16dp', false)) }
  ] : [
    { type: 'Container', direction: 'column', width: '100%', spacing: '@gapCards',
      items: linhas.map((l, idx) => cartao(l, idx === 0 ? undefined : '14dp', false)) }
  ];
  return {
    type: 'APL', version: '2024.2', theme: 'dark',
    resources: [
      // Echo Show 15 landscape (tela grande): tudo proporcional, sem espaço morto.
      { dimensions: { pad: '64dp', titleSize: '40dp', labelSize: '28dp', destaqueSize: '112dp', linhaSize: '36dp', btnH: '96dp', btnFont: '32dp', btnRadius: '24dp', cardRadius: '24dp', cardPad: '36dp', cardPadV: '28dp', gapTop: '48dp', gapCards: '36dp' } },
      { when: '${viewport.width >= 1400}', dimensions: { pad: '110dp', titleSize: '64dp', labelSize: '44dp', destaqueSize: '210dp', linhaSize: '58dp', btnH: '150dp', btnFont: '50dp', btnRadius: '36dp', cardRadius: '36dp', cardPad: '56dp', cardPadV: '44dp', gapTop: '70dp', gapCards: '56dp' } },
      { when: '${viewport.width >= 1000 && viewport.width < 1400}', dimensions: { pad: '84dp', titleSize: '52dp', labelSize: '36dp', destaqueSize: '160dp', linhaSize: '46dp', btnH: '120dp', btnFont: '40dp', btnRadius: '30dp', cardRadius: '30dp', cardPad: '44dp', cardPadV: '36dp', gapTop: '56dp', gapCards: '44dp' } },
      { when: '${viewport.width < 900 || viewport.height < 600}', dimensions: { pad: '44dp', titleSize: '32dp', labelSize: '22dp', destaqueSize: '84dp', linhaSize: '28dp', btnH: '84dp', btnFont: '27dp', btnRadius: '20dp', cardRadius: '20dp', cardPad: '28dp', cardPadV: '22dp', gapTop: '36dp', gapCards: '28dp' } },
      { when: '${viewport.width < 700 || viewport.height < 440}', dimensions: { pad: '28dp', titleSize: '24dp', labelSize: '17dp', destaqueSize: '56dp', linhaSize: '21dp', btnH: '68dp', btnFont: '21dp', btnRadius: '16dp', cardRadius: '16dp', cardPad: '20dp', cardPadV: '16dp', gapTop: '24dp', gapCards: '20dp' } },
      { when: '${viewport.height < 300}', dimensions: { pad: '18dp', titleSize: '19dp', labelSize: '14dp', destaqueSize: '38dp', linhaSize: '17dp', btnH: '52dp', btnFont: '17dp', btnRadius: '14dp', cardRadius: '14dp', cardPad: '16dp', cardPadV: '12dp', gapTop: '14dp', gapCards: '14dp' } }
    ],
    mainTemplate: { parameters: ['payload'], items: [{
      type: 'Frame', width: '100%', height: '100%', backgroundColor: '#0B3B4D',
      background: { type: 'linear', angle: 160, colorRange: ['#0E4A61', '#0B3B4D', '#06222E'], inputRange: [0, 0.55, 1] },
      item: { type: 'Container', direction: 'column', width: '100%', height: '100%',
        paddingLeft: '@pad', paddingRight: '@pad', paddingTop: '@pad', paddingBottom: '@pad',
        items: [
          { type: 'Container', direction: 'row', alignItems: 'center', width: '100%', items: [
            { type: 'Frame', width: '18dp', height: '18dp', borderRadius: '9dp', backgroundColor: '#35C4B5' },
            { type: 'Text', text: 'Meu dinheiro', spacing: '14dp', color: '#FFFFFF', fontSize: '@titleSize', fontWeight: '800', maxLines: 1 }] },
          // Bloco central cresce e centraliza: nada de 80% de tela vazia.
          { type: 'Container', direction: 'column', width: '100%', grow: 1, justifyContent: 'center', items: [
            { type: 'Text', text: titulo.toUpperCase(), color: '#9FD8E8', fontSize: '@labelSize', fontWeight: '700', letterSpacing: '2dp', width: '100%', maxLines: 1 },
            { type: 'Text', text: destaque, spacing: '10dp', color: '#FFFFFF', fontSize: '@destaqueSize', fontWeight: '800', width: '100%', maxLines: 1 },
            ...detalhes
          ] },
          { type: 'Container', direction: 'row', width: '100%', spacing: '@gapCards', items: [
            botao('btnSaldo', 'Saldo', 'verSaldo', false),
            botao('btnGastos', 'Ver gastos', 'verGastos', true, '20dp'),
            botao('btnContas', 'Contas a pagar', 'contasAPagar', false, '20dp')] }
        ] }
    }] }
  };
}
function comTela(i, builder, titulo, destaque, linhas) {
  if (aplSupported(i)) {
    builder.addDirective({ type: 'Alexa.Presentation.APL.RenderDocument', token: 'meuDinheiroTela', document: screenDoc(titulo, destaque, linhas), datasources: {} });
  }
  return builder;
}
const SEM_PLANILHA = 'Não consegui falar com a planilha agora. Tenta de novo daqui a pouquinho.';
async function dadosOuErro(i) {
  try { return await fetchEntries(); } catch (e) { console.error('planilha', e.message); return undefined; }
}


// ---- Lembrete da próxima conta (Reminders API, grátis) ----
// Requer no console: Build > Permissions > Reminders ligado, e o consentimento
// do Diego no app Alexa. Sem consentimento, a skill manda o cartão de permissão.
const REMINDER_PERMISSION = 'alexa::alerts:reminders:skill:readwrite';
function spNowParts() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
  const get = (t) => Number(parts.find(p => p.type === t).value);
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour') % 24, minute: get('minute') };
}
// Lembra 1 dia antes do vencimento, às 9h (SP). Se já passou, no dia, às 9h;
// se também passou, amanhã às 9h.
function reminderWhen(conta) {
  const now = spNowParts();
  let { year, month } = now;
  if (conta.dia < now.day) { month += 1; if (month > 12) { month = 1; year += 1; } }
  const pad = (n) => String(n).padStart(2, '0');
  const asLocal = (y, m, d) => `${y}-${pad(m)}-${pad(d)}T09:00:00.000`;
  const toMs = (y, m, d) => Date.UTC(y, m - 1, d, 12, 0, 0); // 9h SP = 12h UTC
  const dueMs = toMs(year, month, conta.dia);
  let whenMs = dueMs - 24 * 3600 * 1000;
  if (whenMs <= Date.now() + 5 * 60 * 1000) whenMs = dueMs;
  if (whenMs <= Date.now() + 5 * 60 * 1000) whenMs = toMs(now.year, now.month, now.day) + 24 * 3600 * 1000;
  const d = new Date(whenMs + 3 * 3600 * 1000); // volta pra SP pra rotular
  const label = `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)} às 9h`;
  return { scheduledTime: asLocal(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()), label };
}
function offerReminder(i, t) {
  const p = proximaConta(t.abertos);
  if (!p || !p.dia) return '';
  const attrs = i.attributesManager.getSessionAttributes();
  attrs.pendingReminder = { categoria: p.categoria, valor: p.valor, dia: p.dia };
  i.attributesManager.setSessionAttributes(attrs);
  return ' Quer que eu crie um lembrete dela?';
}
const YesHandler = intentHandler('AMAZON.YesIntent', async (i) => {
  const attrs = i.attributesManager.getSessionAttributes();
  if (attrs.pendingPaid) return confirmarPagamento(i, attrs);
  const conta = attrs.pendingReminder;
  if (!conta) return speak(i, 'Sim pra quê? Pede saldo, contas ou resumo que eu ajudo.', 'Saldo, contas ou resumo?');
  attrs.pendingReminder = null;
  i.attributesManager.setSessionAttributes(attrs);
  const system = i.requestEnvelope?.context?.System || {};
  const token = system.apiAccessToken;
  const endpoint = system.apiEndpoint || 'https://api.amazonalexa.com';
  const consent = () => i.responseBuilder
    .speak(voice('Pra criar o lembrete, preciso da sua permissão de lembretes. Te mandei um cartão no app Alexa: abre a skill e libera os lembretes, depois pede de novo.'))
    .withAskForPermissionsConsentCard([REMINDER_PERMISSION])
    .withShouldEndSession(true).getResponse();
  if (!token) return consent();
  const when = reminderWhen(conta);
  const text = `Pagar ${conta.categoria}, ${money(conta.valor)}, dia ${conta.dia}.`;
  try {
    // Não duplica: se já existe lembrete igual ativo, só confirma.
    const list = await fetch(`${endpoint}/v1/alerts/reminders`, { headers: { authorization: `Bearer ${token}` } });
    if (list.status === 401 || list.status === 403) return consent();
    if (list.ok) {
      const data = await list.json().catch(() => ({}));
      const jaTem = (data.alerts || []).some(a => a.status === 'ON' &&
        (a.alertInfo?.spokenInfo?.content || []).some(c => c.text === text));
      if (jaTem) return speak(i, `Esse lembrete já existe: ${conta.categoria}, dia ${conta.dia}.`);
    }
    const r = await fetch(`${endpoint}/v1/alerts/reminders`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        requestTime: new Date().toISOString(),
        trigger: { type: 'SCHEDULED_ABSOLUTE', scheduledTime: when.scheduledTime, timeZoneId: 'America/Sao_Paulo' },
        alertInfo: { spokenInfo: { content: [{ locale: 'pt-BR', text }] } },
        pushNotification: { status: 'ENABLED' }
      })
    });
    if (r.status === 401 || r.status === 403) return consent();
    if (!r.ok) { console.error('Reminders HTTP', r.status); return speak(i, 'Não consegui criar o lembrete agora. Tenta de novo daqui a pouquinho.'); }
    return speak(i, `Pronto: lembrete criado pra ${when.label}, pra pagar ${conta.categoria}, ${money(conta.valor)}.`);
  } catch (e) {
    console.error('Reminders', e.message);
    return speak(i, 'Não consegui criar o lembrete agora. Tenta de novo daqui a pouquinho.');
  }
});
const NoHandler = intentHandler('AMAZON.NoIntent', (i) => {
  const attrs = i.attributesManager.getSessionAttributes();
  const eraPagamento = !!attrs.pendingPaid;
  attrs.pendingReminder = null;
  attrs.pendingPaid = null;
  i.attributesManager.setSessionAttributes(attrs);
  return speak(i, eraPagamento ? 'Beleza, não marquei nada como pago.' : 'Beleza, sem lembrete.');
});

const SaldoHandler = intentHandler('SaldoIntent', async (i) => {
  const rows = await dadosOuErro(i);
  if (rows === undefined) return speak(i, SEM_PLANILHA);
  if (!rows) return speak(i, NOT_CONNECTED);
  const t = totals(rows); await updateWidget(i, rows);
  const b = i.responseBuilder.speak(voice(`Seu saldo previsto é ${money(t.saldo)}. Falta pagar ${money(t.aberto)}.`)).withShouldEndSession(true);
  return comTela(i, b, 'Saldo previsto', money(t.saldo),
    [`Entradas: ${money(t.entradas)}`, `Gastos: ${money(t.gastos)}`, `Falta pagar: ${money(t.aberto)}`]).getResponse();
});
const ContasHandler = intentHandler('ContasIntent', async (i) => {
  const rows = await dadosOuErro(i);
  if (rows === undefined) return speak(i, SEM_PLANILHA);
  if (!rows) return speak(i, NOT_CONNECTED);
  const t = totals(rows); await updateWidget(i, rows);
  if (!t.abertos.length) {
    const b = i.responseBuilder.speak(voice('Boa notícia: nenhuma conta em aberto.')).withShouldEndSession(true);
    return comTela(i, b, 'Contas a pagar', 'Tudo pago', ['Nenhuma conta em aberto neste mês.']).getResponse();
  }
  const ordenadas = [...t.abertos].sort((a, b) => (a.dia || 99) - (b.dia || 99));
  const p = proximaConta(t.abertos);
  const oferta = offerReminder(i, t);
  const fala = `Você tem ${t.abertos.length} ${t.abertos.length === 1 ? 'conta' : 'contas'} em aberto, somando ${money(t.aberto)}. A próxima é ${p.categoria}, ${money(p.valor)}${p.dia ? `, dia ${p.dia}` : ''}.${oferta}`;
  const b = oferta
    ? i.responseBuilder.speak(voice(fala)).reprompt(voice('Quer o lembrete da próxima conta? Sim ou não?'))
    : i.responseBuilder.speak(voice(fala)).withShouldEndSession(true);
  return comTela(i, b, 'Contas a pagar', money(t.aberto),
    ordenadas.slice(0, 5).map(r => `${r.dia ? `Dia ${r.dia} · ` : ''}${r.categoria} · ${money(r.valor)}`)).getResponse();
});
const ResumoHandler = intentHandler('ResumoIntent', async (i) => {
  const rows = await dadosOuErro(i);
  if (rows === undefined) return speak(i, SEM_PLANILHA);
  if (!rows) return speak(i, NOT_CONNECTED);
  const t = totals(rows); await updateWidget(i, rows);
  const oferta = offerReminder(i, t);
  const fala = `Saldo previsto de ${money(t.saldo)}. ${t.abertos.length ? `${t.abertos.length} ${t.abertos.length === 1 ? 'conta' : 'contas'} em aberto, ${money(t.aberto)}.` : 'Nenhuma conta em aberto.'}${oferta}`;
  const b = oferta
    ? i.responseBuilder.speak(voice(fala)).reprompt(voice('Quer o lembrete da próxima conta? Sim ou não?'))
    : i.responseBuilder.speak(voice(fala)).withShouldEndSession(true);
  return comTela(i, b, 'Resumo do mês', money(t.saldo),
    [`Entradas: ${money(t.entradas)} · Gastos: ${money(t.gastos)}`, contasTexto(t)]).getResponse();
});

const AdicionarDespesaHandler = intentHandler('AdicionarDespesaIntent', (i) => {
  const valor = Alexa.getSlotValue(i.requestEnvelope, 'valor');
  const attrs = i.attributesManager.getSessionAttributes();
  attrs.valorDespesa = valor;
  i.attributesManager.setSessionAttributes(attrs);
  return speak(i, `Despesa de ${valor} reais. Foi de quê? Fala: foi, e a descrição.`, 'Fala: foi, e a descrição da despesa.');
});

const DescricaoDespesaHandler = intentHandler('DescricaoDespesaIntent', async (i) => {
  const descricao = Alexa.getSlotValue(i.requestEnvelope, 'descricao');
  const attrs = i.attributesManager.getSessionAttributes();
  const valor = Number(attrs.valorDespesa || 0);
  if (!MEU_DINHEIRO_URL) return speak(i, NOT_CONNECTED);
  if (!valor || !descricao) return speak(i, 'Não peguei o valor ou a descrição. Tenta de novo: lança despesa de tantos reais.');
  const body = { action: 'save', id: crypto.randomUUID(), mes: monthNow(), tipo: 'Gasto', categoria: descricao, valor, pago: true };
  const r = await fetch(MEU_DINHEIRO_URL, { method: 'POST', headers: { 'content-type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || data.ok === false || data.conflict) return speak(i, 'A planilha recusou o lançamento. Confere no Meu dinheiro se entrou.');
  entriesCache = { rows: null, expires: 0, pending: null };
  refreshWidget(i).catch(() => {});
  return speak(i, `Pronto: lancei ${money(valor)} de ${descricao}, já como pago.`);
});



// ---- Marcar conta como paga por voz (com confirmação) ----
// Reaproveita a ação togglePaid do Meu dinheiro (mesmo caminho do app):
// exige id, expectedPaid e expectedRevision; conflito não grava nada.
function normTxt(t) {
  return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}
function acharConta(abertos, termo) {
  const q = normTxt(termo).replace(/^(a|o|as|os|de|da|do|conta de|conta do|conta da) /, '');
  if (!q || q === 'proxima' || q === 'proxima conta' || q === 'a proxima') return proximaConta(abertos);
  const tokens = q.split(' ').filter(w => w.length > 2 && !['conta', 'paga', 'pago'].includes(w));
  let melhor = null, melhorNota = 0, empate = false;
  for (const r of abertos) {
    const nome = normTxt(r.categoria);
    let nota = 0;
    if (nome === q) nota = 100;
    else if (nome.includes(q) || q.includes(nome)) nota = 80;
    else nota = tokens.filter(w => nome.includes(w)).length * 10;
    if (nota > melhorNota) { melhor = r; melhorNota = nota; empate = false; }
    else if (nota === melhorNota && nota > 0) empate = true;
  }
  return melhorNota > 0 && !empate ? melhor : null;
}
const MarcarPagaHandler = intentHandler('MarcarPagaIntent', async (i) => {
  const rows = await dadosOuErro(i);
  if (rows === undefined) return speak(i, SEM_PLANILHA);
  if (!rows) return speak(i, NOT_CONNECTED);
  const t = totals(rows);
  if (!t.abertos.length) return speak(i, 'Boa notícia: nenhuma conta em aberto pra marcar.');
  const termo = Alexa.getSlotValue(i.requestEnvelope, 'conta');
  const conta = acharConta(t.abertos, termo);
  if (!conta) {
    const lista = [...t.abertos].sort((a, b) => (a.dia || 99) - (b.dia || 99)).slice(0, 5)
      .map(r => `${r.categoria}, ${money(r.valor)}`).join('; ');
    return speak(i, `Não achei essa conta em aberto. As que faltam são: ${lista}. Fala de novo, por exemplo: marca a próxima conta como paga.`,
      'Qual conta eu marco como paga?');
  }
  const attrs = i.attributesManager.getSessionAttributes();
  attrs.pendingReminder = null;
  attrs.pendingPaid = { id: conta.id, categoria: conta.categoria, valor: conta.valor, dia: conta.dia, revision: conta.revision };
  i.attributesManager.setSessionAttributes(attrs);
  const fala = `Marco a conta ${conta.categoria}, de ${money(conta.valor)}${conta.dia ? `, dia ${conta.dia}` : ''}, como paga?`;
  const b = i.responseBuilder.speak(voice(fala)).reprompt(voice('Marco como paga? Sim ou não?'));
  return comTela(i, b, 'Marcar como paga', money(conta.valor),
    [conta.categoria, conta.dia ? `Vence dia ${conta.dia}` : 'Sem dia de vencimento', 'Confirma falando sim']).getResponse();
});
async function confirmarPagamento(i, attrs) {
  const conta = attrs.pendingPaid;
  attrs.pendingPaid = null;
  i.attributesManager.setSessionAttributes(attrs);
  if (!MEU_DINHEIRO_URL) return speak(i, NOT_CONNECTED);
  if (!conta.id) return speak(i, 'Não consegui identificar essa conta na planilha. Marca pelo Meu dinheiro, por favor.');
  try {
    const body = { action: 'togglePaid', id: conta.id, pago: true, pagoEm: new Date().toISOString(), expectedPaid: false, expectedRevision: conta.revision };
    const r = await fetch(MEU_DINHEIRO_URL, { method: 'POST', headers: { 'content-type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok || data.ok === false || data.conflict) {
      return speak(i, `A planilha não aceitou marcar ${conta.categoria} como paga, pode ter mudado por lá. Confere no Meu dinheiro.`);
    }
  } catch (e) {
    console.error('togglePaid', e.message);
    return speak(i, SEM_PLANILHA);
  }
  entriesCache = { rows: null, expires: 0, pending: null };
  const rows = await fetchEntries(true).catch(() => null);
  if (rows) await updateWidget(i, rows);
  const resto = rows ? totals(rows) : null;
  const extra = resto ? (resto.abertos.length
    ? ` Ainda faltam ${resto.abertos.length} ${resto.abertos.length === 1 ? 'conta' : 'contas'}, ${money(resto.aberto)}.`
    : ' Agora não falta nenhuma conta.') : '';
  const b = i.responseBuilder.speak(voice(`Pronto: ${conta.categoria}, ${money(conta.valor)}, marcada como paga.${extra}`)).withShouldEndSession(true);
  return comTela(i, b, 'Conta paga', money(conta.valor),
    [conta.categoria, resto ? contasTexto(resto) : 'Widget atualizado']).getResponse();
}

const UserEventHandler = {
  canHandle: (i) => Alexa.getRequestType(i.requestEnvelope) === 'Alexa.Presentation.APL.UserEvent',
  handle: (i) => {
    const action = (i.requestEnvelope.request.arguments || [])[0];
    if (action === 'contasAPagar') return ContasHandler.handle(i);
    if (action === 'verSaldo') return SaldoHandler.handle(i);
    return ResumoHandler.handle(i);
  }
};
// Widget instalado/atualizado e erro do DataStore: atualiza os valores e confirma em silêncio.
const WidgetLifecycleHandler = {
  canHandle: (i) => ['Alexa.DataStore.PackageManager.UsagesInstalled', 'Alexa.DataStore.PackageManager.UsagesRemoved', 'Alexa.DataStore.PackageManager.UpdateRequest', 'Alexa.DataStore.DataStoreError'].includes(Alexa.getRequestType(i.requestEnvelope)),
  handle: async (i) => { console.log('widget userId', i.requestEnvelope?.context?.System?.user?.userId); await refreshWidget(i); return i.responseBuilder.getResponse(); }
};

const HelpHandler = intentHandler('AMAZON.HelpIntent', (i) => {
  const fala = 'Você pode pedir: qual meu saldo, quais contas faltam, resumo do mês, lançar uma despesa falando o valor, ou marcar uma conta como paga. O que você quer?';
  const b = i.responseBuilder.speak(voice(fala)).reprompt(voice('Saldo, contas, resumo ou lançar despesa?'));
  return comTela(i, b, 'Como usar', 'Meus gastos', ['“Qual meu saldo?”', '“Quais contas faltam?”', '“Resumo do mês”', '“Lança despesa de 50 reais”', '“Marca a próxima conta como paga”']).getResponse();
});
const StopHandler = {
  canHandle: (i) => Alexa.getRequestType(i.requestEnvelope) === 'IntentRequest' && ['AMAZON.CancelIntent', 'AMAZON.StopIntent'].includes(Alexa.getIntentName(i.requestEnvelope)),
  handle: (i) => speakAudio(i, 'stop')
};
const FallbackHandler = intentHandler('AMAZON.FallbackIntent', (i) => speak(i, 'Não peguei. Posso falar seu saldo, as contas que faltam, o resumo do mês, ou lançar uma despesa. Qual você quer?', 'Saldo, contas, resumo ou lançar despesa?'));
const SessionEndedHandler = {
  canHandle: (i) => Alexa.getRequestType(i.requestEnvelope) === 'SessionEndedRequest',
  handle: (i) => i.responseBuilder.getResponse()
};
const ErrorHandler = {
  canHandle: () => true,
  handle: (i, error) => { console.error(error); return speak(i, 'Ops, tropecei aqui. Tenta de novo, ou pede saldo, contas ou resumo.'); }
};

const skill = Alexa.SkillBuilders.custom()
  .addRequestHandlers(LaunchHandler, SaldoHandler, ContasHandler, ResumoHandler, AdicionarDespesaHandler, DescricaoDespesaHandler, MarcarPagaHandler, YesHandler, NoHandler, HelpHandler, StopHandler, FallbackHandler, UserEventHandler, WidgetLifecycleHandler, SessionEndedHandler)
  .addErrorHandlers(ErrorHandler)
  .create();

module.exports = async (req, res) => {
  if (req.method !== 'POST') { res.status(405).send('Method Not Allowed'); return; }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const textBody = Buffer.concat(chunks).toString('utf8');
  try {
    await new SkillRequestSignatureVerifier().verify(textBody, req.headers);
    await new TimestampVerifier().verify(textBody);
    const envelope = JSON.parse(textBody);
    const appId = envelope?.context?.System?.application?.applicationId || envelope?.session?.application?.applicationId;
    if (!SKILL_ID || appId !== SKILL_ID) { res.status(400).send('Invalid skill'); return; }
    const response = await skill.invoke(envelope);
    res.status(200).json(response);
  } catch (error) {
    console.error(error);
    res.status(400).send('Bad Request');
  }
};

module.exports.config = { api: { bodyParser: false } };
