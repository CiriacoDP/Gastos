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
  handle: (i) => speakAudio(i, 'launch', 'Pode pedir saldo, contas, resumo ou lançar uma despesa.')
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
async function fetchEntries() {
  if (!MEU_DINHEIRO_URL) return null;
  const sep = MEU_DINHEIRO_URL.includes('?') ? '&' : '?';
  const url = `${MEU_DINHEIRO_URL}${sep}action=state&month=${monthNow()}&_=${Date.now()}`;
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const data = await r.json();
  const rows = data.rows || data.entries || data.items || (Array.isArray(data) ? data : []);
  return rows.map(x => ({
    tipo: String(x.tipo ?? x.Tipo ?? x.type ?? 'Gasto'),
    categoria: cleanDesc(x.categoria ?? x.Categoria ?? x.category ?? ''),
    valor: Number(x.valor ?? x.Valor ?? x.value ?? 0),
    pago: x.pago === true || x.pago === 1 || String(x.pago).toLowerCase() === 'true' || String(x.pago).toLowerCase() === 'sim',
    dia: Number(x.dia ?? x.Dia ?? x.day ?? 0)
  }));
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
  if (!r.ok) throw new Error('LWA HTTP ' + r.status);
  const data = await r.json();
  lwaCache = { token: data.access_token, expires: Date.now() + (Number(data.expires_in || 3600) - 60) * 1000 };
  return lwaCache.token;
}
function widgetContent(t) {
  const quando = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date());
  return {
    saldo: money(t.saldo),
    contas: t.abertos.length ? `${t.abertos.length} em aberto · ${money(t.aberto)}` : 'Nenhuma conta em aberto',
    atualizado: `Atualizado em ${quando}`
  };
}
// Nunca quebra a resposta falada: erro aqui só vai pro log.
async function updateWidget(handlerInput, rows) {
  try {
    const userId = handlerInput.requestEnvelope?.context?.System?.user?.userId;
    const token = userId && await lwaToken();
    if (!token) return;
    const endpoint = process.env.ALEXA_API_ENDPOINT || 'https://api.amazonalexa.com';
    const r = await fetch(`${endpoint}/v1/datastore/commands`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        commands: [{ type: 'PUT_OBJECT', namespace: DS_NAMESPACE, key: DS_KEY, content: widgetContent(totals(rows)) }],
        target: { type: 'USER', id: userId },
        attemptDeliveryUntil: new Date(Date.now() + 24 * 3600 * 1000).toISOString()
      })
    });
    if (!r.ok) console.error('DataStore HTTP', r.status);
  } catch (e) { console.error('DataStore', e.message); }
}
async function refreshWidget(handlerInput) {
  const rows = await fetchEntries().catch(() => null);
  if (rows) await updateWidget(handlerInput, rows);
}

const NOT_CONNECTED = 'Ainda falta ligar a planilha do Meu dinheiro na skill. Assim que o Diego colar o endereço nas configurações, eu consulto de verdade.';

const SaldoHandler = intentHandler('SaldoIntent', async (i) => { const rows = await fetchEntries(); if (!rows) return speak(i, NOT_CONNECTED); const t = totals(rows); await updateWidget(i, rows); return speakMixed(i, 'saldo-intro', `Saldo previsto: ${money(t.saldo)}. Entradas: ${money(t.entradas)}. Gastos: ${money(t.gastos)}. Falta pagar: ${money(t.aberto)}.`); });
const ContasHandler = intentHandler('ContasIntent', async (i) => { const rows = await fetchEntries(); if (!rows) return speak(i, NOT_CONNECTED); const t = totals(rows); await updateWidget(i, rows); if (!t.abertos.length) return speakAudio(i, 'sem-contas'); const list = t.abertos.slice(0, 5).map(r => `${r.categoria}, ${money(r.valor)}`).join('; '); return speakMixed(i, 'contas-intro', `${t.abertos.length} contas, somando ${money(t.aberto)}. ${list}.`); });
const ResumoHandler = intentHandler('ResumoIntent', async (i) => { const rows = await fetchEntries(); if (!rows) return speak(i, NOT_CONNECTED); const t = totals(rows); await updateWidget(i, rows); return speakMixed(i, 'resumo-intro', `Saldo previsto: ${money(t.saldo)}. Contas em aberto: ${t.abertos.length}, somando ${money(t.aberto)}.`); });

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
  return speak(i, `Lancei ${money(valor)} de ${descricao} no Meu dinheiro, já como pago.`);
});


const UserEventHandler = {
  canHandle: (i) => Alexa.getRequestType(i.requestEnvelope) === 'Alexa.Presentation.APL.UserEvent',
  handle: (i) => {
    const action = (i.requestEnvelope.request.arguments || [])[0];
    if (action === 'contasAPagar') return ContasHandler.handle(i);
    return ResumoHandler.handle(i);
  }
};
// Widget instalado/atualizado e erro do DataStore: atualiza os valores e confirma em silêncio.
const WidgetLifecycleHandler = {
  canHandle: (i) => ['Alexa.DataStore.PackageManager.UsagesInstalled', 'Alexa.DataStore.PackageManager.UsagesRemoved', 'Alexa.DataStore.PackageManager.UpdateRequest', 'Alexa.DataStore.DataStoreError'].includes(Alexa.getRequestType(i.requestEnvelope)),
  handle: async (i) => { console.log('widget userId', i.requestEnvelope?.context?.System?.user?.userId); await refreshWidget(i); return i.responseBuilder.getResponse(); }
};

const HelpHandler = intentHandler('AMAZON.HelpIntent', (i) => speakAudio(i, 'help', 'O que você quer?'));
const StopHandler = {
  canHandle: (i) => Alexa.getRequestType(i.requestEnvelope) === 'IntentRequest' && ['AMAZON.CancelIntent', 'AMAZON.StopIntent'].includes(Alexa.getIntentName(i.requestEnvelope)),
  handle: (i) => speakAudio(i, 'stop')
};
const FallbackHandler = intentHandler('AMAZON.FallbackIntent', (i) => speakAudio(i, 'fallback', 'O que você quer?'));
const SessionEndedHandler = {
  canHandle: (i) => Alexa.getRequestType(i.requestEnvelope) === 'SessionEndedRequest',
  handle: (i) => i.responseBuilder.getResponse()
};
const ErrorHandler = {
  canHandle: () => true,
  handle: (i, error) => { console.error(error); return speak(i, 'Deu um erro aqui. Tenta de novo.'); }
};

const skill = Alexa.SkillBuilders.custom()
  .addRequestHandlers(LaunchHandler, SaldoHandler, ContasHandler, ResumoHandler, AdicionarDespesaHandler, DescricaoDespesaHandler, HelpHandler, StopHandler, FallbackHandler, UserEventHandler, WidgetLifecycleHandler, SessionEndedHandler)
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
