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
  handle: (i) => {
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
  if (!r.ok) throw new Error('LWA HTTP ' + r.status);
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


// ---- Telas APL no Echo Show (mesmo visual do widget) ----
function aplSupported(i) {
  return !!i.requestEnvelope?.context?.System?.device?.supportedInterfaces?.['Alexa.Presentation.APL'];
}
function screenDoc(titulo, destaque, linhas) {
  const linha = (txt, size, color, weight, spacing) => ({ type: 'Text', text: txt, fontSize: size, color, fontWeight: weight, spacing, width: '100%', maxLines: 3 });
  const botao = (id, label, arg, filled, spacing) => ({
    id, type: 'TouchWrapper', grow: 1, spacing,
    onPress: [{ type: 'SendEvent', arguments: [arg], flags: { interactionMode: 'STANDARD' } }],
    item: { type: 'Frame', width: '100%', height: '@btnH', borderRadius: '16dp',
      backgroundColor: filled ? '#1E88A8' : '#0A3040',
      ...(filled ? {} : { borderColor: '#35C4B5', borderWidth: '2dp' }),
      item: { type: 'Container', direction: 'row', height: '100%', width: '100%', alignItems: 'center', justifyContent: 'center',
        items: [{ type: 'Text', text: label, color: filled ? '#FFFFFF' : '#D7EEF5', fontSize: '@btnFont', fontWeight: '800', textAlign: 'center', maxLines: 1 }] } }
  });
  return {
    type: 'APL', version: '2024.2', theme: 'dark',
    resources: [
      { dimensions: { pad: '36dp', titleSize: '26dp', destaqueSize: '54dp', linhaSize: '24dp', btnH: '64dp', btnFont: '21dp' } },
      { when: '${viewport.width < 700 || viewport.height < 420}', dimensions: { pad: '24dp', titleSize: '21dp', destaqueSize: '40dp', linhaSize: '19dp', btnH: '54dp', btnFont: '18dp' } },
      { when: '${viewport.height < 300}', dimensions: { pad: '16dp', titleSize: '18dp', destaqueSize: '30dp', linhaSize: '16dp', btnH: '46dp', btnFont: '16dp' } }
    ],
    mainTemplate: { parameters: ['payload'], items: [{
      type: 'Frame', width: '100%', height: '100%', backgroundColor: '#0B3B4D',
      background: { type: 'linear', angle: 160, colorRange: ['#0E4A61', '#0B3B4D', '#06222E'], inputRange: [0, 0.55, 1] },
      item: { type: 'Container', direction: 'column', width: '100%', height: '100%',
        paddingLeft: '@pad', paddingRight: '@pad', paddingTop: '@pad', paddingBottom: '@pad',
        items: [
          { type: 'Container', direction: 'row', alignItems: 'center', items: [
            { type: 'Frame', width: '12dp', height: '12dp', borderRadius: '6dp', backgroundColor: '#35C4B5' },
            { type: 'Text', text: 'Meu dinheiro', spacing: '10dp', color: '#FFFFFF', fontSize: '@titleSize', fontWeight: '800' }] },
          linha(titulo.toUpperCase(), '15dp', '#9FD8E8', '700', '28dp'),
          linha(destaque, '@destaqueSize', '#FFFFFF', '800', '6dp'),
          ...linhas.map((l, idx) => linha(l, '@linhaSize', '#D7EEF5', '600', idx === 0 ? '18dp' : '8dp')),
          { type: 'Container', grow: 1 },
          { type: 'Container', direction: 'row', width: '100%', spacing: '20dp', items: [
            botao('btnSaldo', 'Saldo', 'verSaldo', false),
            botao('btnGastos', 'Ver gastos', 'verGastos', true, '16dp'),
            botao('btnContas', 'Contas a pagar', 'contasAPagar', false, '16dp')] }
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

const SaldoHandler = intentHandler('SaldoIntent', async (i) => {
  const rows = await dadosOuErro(i);
  if (rows === undefined) return speak(i, SEM_PLANILHA);
  if (!rows) return speak(i, NOT_CONNECTED);
  const t = totals(rows); updateWidget(i, rows);
  const b = i.responseBuilder.speak(voice(`Seu saldo previsto é ${money(t.saldo)}. Falta pagar ${money(t.aberto)}.`)).withShouldEndSession(true);
  return comTela(i, b, 'Saldo previsto', money(t.saldo),
    [`Entradas: ${money(t.entradas)}`, `Gastos: ${money(t.gastos)}`, `Falta pagar: ${money(t.aberto)}`]).getResponse();
});
const ContasHandler = intentHandler('ContasIntent', async (i) => {
  const rows = await dadosOuErro(i);
  if (rows === undefined) return speak(i, SEM_PLANILHA);
  if (!rows) return speak(i, NOT_CONNECTED);
  const t = totals(rows); updateWidget(i, rows);
  if (!t.abertos.length) {
    const b = i.responseBuilder.speak(voice('Boa notícia: nenhuma conta em aberto.')).withShouldEndSession(true);
    return comTela(i, b, 'Contas a pagar', 'Tudo pago', ['Nenhuma conta em aberto neste mês.']).getResponse();
  }
  const ordenadas = [...t.abertos].sort((a, b) => (a.dia || 99) - (b.dia || 99));
  const p = proximaConta(t.abertos);
  const fala = `Você tem ${t.abertos.length} ${t.abertos.length === 1 ? 'conta' : 'contas'} em aberto, somando ${money(t.aberto)}. A próxima é ${p.categoria}, ${money(p.valor)}${p.dia ? `, dia ${p.dia}` : ''}.`;
  const b = i.responseBuilder.speak(voice(fala)).withShouldEndSession(true);
  return comTela(i, b, 'Contas a pagar', money(t.aberto),
    ordenadas.slice(0, 5).map(r => `${r.dia ? `Dia ${r.dia} · ` : ''}${r.categoria} · ${money(r.valor)}`)).getResponse();
});
const ResumoHandler = intentHandler('ResumoIntent', async (i) => {
  const rows = await dadosOuErro(i);
  if (rows === undefined) return speak(i, SEM_PLANILHA);
  if (!rows) return speak(i, NOT_CONNECTED);
  const t = totals(rows); updateWidget(i, rows);
  const fala = `Saldo previsto de ${money(t.saldo)}. ${t.abertos.length ? `${t.abertos.length} ${t.abertos.length === 1 ? 'conta' : 'contas'} em aberto, ${money(t.aberto)}.` : 'Nenhuma conta em aberto.'}`;
  const b = i.responseBuilder.speak(voice(fala)).withShouldEndSession(true);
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
  const fala = 'Você pode pedir: qual meu saldo, quais contas faltam, resumo do mês, ou lançar uma despesa falando o valor. O que você quer?';
  const b = i.responseBuilder.speak(voice(fala)).reprompt(voice('Saldo, contas, resumo ou lançar despesa?'));
  return comTela(i, b, 'Como usar', 'Meus gastos', ['“Qual meu saldo?”', '“Quais contas faltam?”', '“Resumo do mês”', '“Lança despesa de 50 reais”']).getResponse();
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
