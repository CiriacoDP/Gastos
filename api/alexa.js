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
  const negativo = /^-\s*R\$/.test(String(destaque));
  const corDestaque = negativo ? '#FF9E8A' : '#FFFFFF';
  const botao = (id, label, arg, filled, spacing) => ({
    id, type: 'TouchWrapper', grow: 1, spacing,
    onPress: [{ type: 'SendEvent', arguments: [arg], flags: { interactionMode: 'STANDARD' } }],
    item: { type: 'Frame', width: '100%', height: '@btnH', borderRadius: '@btnRadius',
      backgroundColor: filled ? '#1593B4' : '#0A2E40',
      ...(filled ? { background: { type: 'linear', angle: 90, colorRange: ['#1FA8C9', '#127A9C'], inputRange: [0, 1] } }
                 : { borderColor: '#35C4B5', borderWidth: '3dp' }),
      shadowColor: '#03141D', shadowOffset: '0dp 8dp', shadowRadius: '18dp',
      item: { type: 'Container', direction: 'row', height: '100%', width: '100%', alignItems: 'center', justifyContent: 'center',
        items: [{ type: 'Text', text: label, color: filled ? '#FFFFFF' : '#CFF3EC', fontSize: '@btnFont', fontWeight: '800', textAlign: 'center', maxLines: 1 }] } }
  });
  // "Entradas: R$ X" / "Dia 5 · Luz · R$ X" viram cartão com rótulo pequeno
  // e valor grande colorido — hierarquia de verdade, não texto corrido.
  const parse = (txt) => {
    const s = String(txt);
    const cor = /entrada/i.test(s) ? '#4ADE9E' : /gasto/i.test(s) ? '#FF9E8A'
      : /falta|conta|vence|próxima/i.test(s) ? '#FFC978' : '#EAF6FA';
    let m = s.match(/^([^:·]{2,28}):\s*(.+)$/);
    if (m) return { rotulo: m[1], valor: m[2], cor };
    const partes = s.split(' · ');
    if (partes.length >= 3) return { rotulo: partes.slice(0, -1).join(' · '), valor: partes[partes.length - 1], cor };
    if (partes.length === 2) return { rotulo: partes[0], valor: partes[1], cor };
    return { rotulo: null, valor: s, cor };
  };
  const cartao = (txt, spacing) => {
    const p = parse(txt);
    return {
      type: 'Frame', width: '100%', spacing, grow: 1,
      borderRadius: '@cardRadius', backgroundColor: '#0E4258', borderColor: '#256E88', borderWidth: '2dp',
      shadowColor: '#03141D', shadowOffset: '0dp 6dp', shadowRadius: '16dp',
      item: { type: 'Container', direction: 'row', width: '100%', height: '100%', alignItems: 'center',
        paddingLeft: '@cardPad', paddingRight: '@cardPad', paddingTop: '@cardPadV', paddingBottom: '@cardPadV',
        items: [
          { type: 'Frame', width: '@accentW', height: '72%', borderRadius: '@accentW', backgroundColor: p.cor },
          { type: 'Container', direction: 'column', grow: 1, spacing: '@cardPad', justifyContent: 'center', items: [
            ...(p.rotulo ? [{ type: 'Text', text: p.rotulo.toUpperCase(), color: '#9FD8E8', fontSize: '@rotuloSize', fontWeight: '700', letterSpacing: '1.5dp', width: '100%', maxLines: 1 }] : []),
            { type: 'Text', text: p.valor, spacing: p.rotulo ? '4dp' : undefined, color: p.cor, fontSize: '@linhaSize', fontWeight: '800', width: '100%', maxLines: 2 }
          ] }
        ] }
    };
  };
  const cards = (gap) => linhas.map((l, idx) => cartao(l, idx === 0 ? undefined : gap));
  const hero = (align) => ([
    { type: 'Container', direction: 'row', alignItems: 'center', width: '100%', justifyContent: align, items: [
      { type: 'Frame', width: '@pillDot', height: '@pillDot', borderRadius: '@pillDot', backgroundColor: negativo ? '#FF9E8A' : '#35C4B5' },
      { type: 'Text', text: titulo.toUpperCase(), spacing: '14dp', color: '#9FD8E8', fontSize: '@labelSize', fontWeight: '700', letterSpacing: '2.5dp', maxLines: 1 }] },
    { type: 'Text', text: destaque, spacing: '14dp', color: corDestaque, fontSize: '@destaqueSize', fontWeight: '800', width: '100%', textAlign: align === 'center' ? 'center' : 'left', maxLines: 1 },
    { type: 'Frame', spacing: '22dp', width: '@ruleW', height: '6dp', borderRadius: '3dp', backgroundColor: '#35C4B5', alignSelf: align === 'center' ? 'center' : 'start' }
  ]);
  return {
    type: 'APL', version: '2024.2', theme: 'dark',
    resources: [
      { dimensions: { pad: '56dp', padV: '44dp', titleSize: '36dp', labelSize: '26dp', destaqueSize: '104dp', linhaSize: '38dp', rotuloSize: '22dp', btnH: '92dp', btnFont: '31dp', btnRadius: '24dp', cardRadius: '26dp', cardPad: '34dp', cardPadV: '24dp', gapCards: '26dp', accentW: '8dp', pillDot: '16dp', ruleW: '120dp' } },
      { when: '${viewport.width >= 1400}', dimensions: { pad: '96dp', padV: '72dp', titleSize: '54dp', labelSize: '40dp', destaqueSize: '176dp', linhaSize: '60dp', rotuloSize: '34dp', btnH: '136dp', btnFont: '46dp', btnRadius: '34dp', cardRadius: '38dp', cardPad: '52dp', cardPadV: '38dp', gapCards: '40dp', accentW: '12dp', pillDot: '24dp', ruleW: '180dp' } },
      { when: '${viewport.width >= 1000 && viewport.width < 1400}', dimensions: { pad: '76dp', padV: '56dp', titleSize: '46dp', labelSize: '33dp', destaqueSize: '140dp', linhaSize: '48dp', rotuloSize: '28dp', btnH: '112dp', btnFont: '38dp', btnRadius: '28dp', cardRadius: '32dp', cardPad: '42dp', cardPadV: '30dp', gapCards: '32dp', accentW: '10dp', pillDot: '20dp', ruleW: '150dp' } },
      { when: '${viewport.width < 900 || viewport.height < 600}', dimensions: { pad: '42dp', padV: '34dp', titleSize: '30dp', labelSize: '21dp', destaqueSize: '78dp', linhaSize: '29dp', rotuloSize: '18dp', btnH: '80dp', btnFont: '26dp', btnRadius: '20dp', cardRadius: '22dp', cardPad: '27dp', cardPadV: '19dp', gapCards: '20dp', accentW: '7dp', pillDot: '14dp', ruleW: '96dp' } },
      { when: '${viewport.width < 700 || viewport.height < 440}', dimensions: { pad: '27dp', padV: '22dp', titleSize: '23dp', labelSize: '16dp', destaqueSize: '52dp', linhaSize: '21dp', rotuloSize: '14dp', btnH: '64dp', btnFont: '20dp', btnRadius: '16dp', cardRadius: '17dp', cardPad: '19dp', cardPadV: '13dp', gapCards: '14dp', accentW: '6dp', pillDot: '11dp', ruleW: '72dp' } },
      { when: '${viewport.height < 300}', dimensions: { pad: '17dp', padV: '14dp', titleSize: '18dp', labelSize: '13dp', destaqueSize: '36dp', linhaSize: '16dp', rotuloSize: '11dp', btnH: '50dp', btnFont: '16dp', btnRadius: '14dp', cardRadius: '14dp', cardPad: '15dp', cardPadV: '10dp', gapCards: '10dp', accentW: '5dp', pillDot: '9dp', ruleW: '54dp' } }
    ],
    mainTemplate: { parameters: ['payload'], items: [{
      type: 'Frame', width: '100%', height: '100%', backgroundColor: '#08303F',
      background: { type: 'linear', angle: 145, colorRange: ['#11607C', '#0B3B4D', '#05202C'], inputRange: [0, 0.5, 1] },
      item: { type: 'Container', direction: 'column', width: '100%', height: '100%',
        paddingLeft: '@pad', paddingRight: '@pad', paddingTop: '@padV', paddingBottom: '@padV',
        items: [
          // Cabeçalho: marca à esquerda, mês à direita.
          { type: 'Container', direction: 'row', alignItems: 'center', width: '100%', items: [
            { type: 'Frame', width: '@pillDot', height: '@pillDot', borderRadius: '@pillDot', backgroundColor: '#35C4B5' },
            { type: 'Text', text: 'Meu dinheiro', spacing: '14dp', color: '#FFFFFF', fontSize: '@titleSize', fontWeight: '800', maxLines: 1 },
            { type: 'Container', grow: 1 },
            { type: 'Text', text: new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', month: 'long', year: 'numeric' }).format(new Date()),
              color: '#9FD8E8', fontSize: '@labelSize', fontWeight: '600', maxLines: 1 }] },
          // Landscape (Echo Show 15): saldo gigante à esquerda, cartões
          // preenchendo a direita — tela cheia, sem vazio.
          { type: 'Container', when: '${viewport.width >= 900}', direction: 'row', width: '100%', grow: 1,
            spacing: '@gapCards', alignItems: 'center', items: [
              { type: 'Container', direction: 'column', grow: 1.15, justifyContent: 'center', items: hero('start') },
              { type: 'Container', direction: 'column', grow: 1, height: '100%', spacing: '@pad', justifyContent: 'center',
                items: cards('@gapCards') }
            ] },
          // Portrait/estreito: saldo centralizado em cima, cartões embaixo.
          { type: 'Container', when: '${viewport.width < 900}', direction: 'column', width: '100%', grow: 1,
            spacing: '@gapCards', justifyContent: 'center', items: [
              ...hero('center'),
              { type: 'Container', direction: 'column', width: '100%', spacing: '@gapCards', items: cards('@gapCards') }
            ] },
          // Botões sempre visíveis no rodapé.
          { type: 'Container', direction: 'row', width: '100%', spacing: '@gapCards', items: [
            botao('btnSaldo', 'Saldo', 'verSaldo', false),
            botao('btnGastos', 'Ver gastos', 'verGastos', true, '@gapCards'),
            botao('btnContas', 'Contas a pagar', 'contasAPagar', false, '@gapCards')] }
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
    [`Entradas: ${money(t.entradas)}`, `Gastos: ${money(t.gastos)}`, `Falta pagar: ${money(t.aberto)}`]).getResponse();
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
