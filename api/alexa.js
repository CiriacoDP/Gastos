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
const NOT_CONNECTED = 'Ainda falta ligar a planilha do Meu dinheiro na skill. Assim que o Diego colar o endereço nas configurações, eu consulto de verdade.';

const SaldoHandler = intentHandler('SaldoIntent', async (i) => { const rows = await fetchEntries(); if (!rows) return speak(i, NOT_CONNECTED); const t = totals(rows); return speakMixed(i, 'saldo-intro', `Saldo previsto: ${money(t.saldo)}. Entradas: ${money(t.entradas)}. Gastos: ${money(t.gastos)}. Falta pagar: ${money(t.aberto)}.`); });
const ContasHandler = intentHandler('ContasIntent', async (i) => { const rows = await fetchEntries(); if (!rows) return speak(i, NOT_CONNECTED); const t = totals(rows); if (!t.abertos.length) return speakAudio(i, 'sem-contas'); const list = t.abertos.slice(0, 5).map(r => `${r.categoria}, ${money(r.valor)}`).join('; '); return speakMixed(i, 'contas-intro', `${t.abertos.length} contas, somando ${money(t.aberto)}. ${list}.`); });
const ResumoHandler = intentHandler('ResumoIntent', async (i) => { const rows = await fetchEntries(); if (!rows) return speak(i, NOT_CONNECTED); const t = totals(rows); return speakMixed(i, 'resumo-intro', `Saldo previsto: ${money(t.saldo)}. Contas em aberto: ${t.abertos.length}, somando ${money(t.aberto)}.`); });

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
  .addRequestHandlers(LaunchHandler, SaldoHandler, ContasHandler, ResumoHandler, AdicionarDespesaHandler, DescricaoDespesaHandler, HelpHandler, StopHandler, FallbackHandler, SessionEndedHandler)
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
