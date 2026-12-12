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
function screenDoc(titulo, destaque, linhas, ativo = 'verSaldo') {
  // Layout à prova de viewport: coluna única, larguras percentuais explícitas
  // e alturas/fontes em vh. Sem `grow` e sem height:100% em filho de linha —
  // era isso que colapsava o saldo e empurrava os botões para fora da tela
  // no Echo Show 15 (card vazio enorme à direita).
  const negativo = /^-\s*R\$/.test(String(destaque));
  const corDestaque = negativo ? '#FF9E8A' : '#FFFFFF';
  const lista = linhas.length > 3;
  const mes = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', month: 'long', year: 'numeric' }).format(new Date());

  const botao = (id, label, arg, filled) => ({
    id, type: 'TouchWrapper', width: '24%',
    // SendEvent puro, sem `flags` (campo inválido no comando APL: o toque
    // era descartado em silêncio). A sessão também precisa ficar aberta
    // (reprompt) para o UserEvent voltar pra skill.
    onPress: [{ type: 'SendEvent', arguments: [arg] }],
    item: { type: 'Frame', width: '100%', height: '@btnH', borderRadius: '@btnRadius',
      backgroundColor: filled ? '#1593B4' : '#0A2E40',
      ...(filled ? { background: { type: 'linear', angle: 90, colorRange: ['#1FA8C9', '#127A9C'], inputRange: [0, 1] } }
                 : { borderColor: '#35C4B5', borderWidth: '0.35vh' }),
      shadowColor: '#03141D', shadowOffset: '0dp 8dp', shadowRadius: '18dp',
      item: { type: 'Container', direction: 'column', width: '100%', height: '100%',
        alignItems: 'center', justifyContent: 'center',
        items: [{ type: 'Text', text: label, width: '100%', color: filled ? '#FFFFFF' : '#CFF3EC',
          fontSize: '@btnFont', fontWeight: '800', textAlign: 'center', maxLines: 1 }] } }
  });

  // "Entradas: R$ X" / "Dia 5 · Luz · R$ X" viram cartão com rótulo pequeno
  // e valor grande colorido.
  const parse = (txt) => {
    if (txt && typeof txt === 'object') return { rotulo: txt.rotulo || null, valor: txt.valor, cor: txt.cor || '#EAF6FA' };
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

  const larguraCartao = linhas.length === 1 ? '100%' : linhas.length === 2 ? '49%' : '32.5%';
  const cartao = (txt) => {
    const p = parse(txt);
    return {
      type: 'Frame', width: larguraCartao, height: '@cardH',
      borderRadius: '@cardRadius', backgroundColor: '#0E4258', borderColor: '#256E88', borderWidth: '0.25vh',
      shadowColor: '#03141D', shadowOffset: '0dp 6dp', shadowRadius: '16dp',
      item: { type: 'Container', direction: 'column', width: '100%', height: '100%', justifyContent: 'center',
        paddingLeft: '2vw', paddingRight: '2vw', paddingTop: '2vh', paddingBottom: '2vh',
        items: [
          { type: 'Frame', width: '22%', height: '0.8vh', borderRadius: '0.4vh', backgroundColor: p.cor },
          ...(p.rotulo ? [{ type: 'Text', text: p.rotulo.toUpperCase(), spacing: '1.6vh', width: '100%',
            color: '#9FD8E8', fontSize: '@rotuloSize', fontWeight: '700', letterSpacing: '0.2vh', maxLines: 1 }] : []),
          { type: 'Text', text: p.valor, spacing: p.rotulo ? '0.6vh' : '1.6vh', width: '100%',
            color: p.cor, fontSize: '@linhaSize', fontWeight: '800', maxLines: 2 }
        ] }
    };
  };

  // Mais de 3 linhas (contas/ajuda): lista de faixas cheias, rótulo à
  // esquerda e valor à direita, larguras explícitas somando 100%.
  const faixa = (txt) => {
    const p = parse(txt);
    return {
      type: 'Frame', width: '100%', height: '@faixaH',
      borderRadius: '@cardRadius', backgroundColor: '#0E4258', borderColor: '#256E88', borderWidth: '0.25vh',
      item: { type: 'Container', direction: 'row', width: '100%', height: '100%', alignItems: 'center',
        paddingLeft: '2.5vw', paddingRight: '2.5vw',
        items: [
          { type: 'Frame', width: '0.6vw', height: '55%', borderRadius: '0.3vw', backgroundColor: p.cor },
          { type: 'Text', text: (p.rotulo || p.valor), spacing: '1.5vw', width: p.rotulo ? '52%' : '90%',
            color: '#EAF6FA', fontSize: '@faixaSize', fontWeight: '700', maxLines: 1 },
          ...(p.rotulo ? [{ type: 'Text', text: p.valor, width: '40%', color: p.cor,
            fontSize: '@faixaSize', fontWeight: '800', textAlign: 'right', maxLines: 1 }] : [])
        ] }
    };
  };

  const blocoCartoes = lista
    ? { type: 'Container', direction: 'column', width: '100%', items:
        linhas.map((l, idx) => ({ ...faixa(l), ...(idx ? { spacing: '1.4vh' } : {}) })) }
    : { type: 'Container', direction: 'row', width: '100%', justifyContent: 'spaceBetween',
        items: linhas.map(cartao) };

  return {
    type: 'APL', version: '2024.2', theme: 'dark',
    resources: [
      // Landscape (Echo Show 15 e afins): tudo proporcional à altura.
      { dimensions: { titleSize: '4.4vh', labelSize: '3vh', destaqueSize: lista ? '8.5vh' : '13vh',
        linhaSize: '5vh', rotuloSize: '2.8vh', faixaSize: linhas.length > 5 ? '3.2vh' : '3.8vh', faixaH: linhas.length > 5 ? '6.4vh' : '8.6vh',
        cardH: '21vh', cardRadius: '3vh', btnH: '11vh', btnFont: '3.3vh', btnRadius: '2.6vh', pillDot: '1.8vh' } },
      // Portrait/estreito: fontes menores para caber na largura.
      { when: '${viewport.width < viewport.height}',
        dimensions: { titleSize: '3.2vh', labelSize: '2.2vh', destaqueSize: lista ? '6vh' : '7.5vh',
          linhaSize: '3.4vh', rotuloSize: '2vh', faixaSize: '2.6vh', faixaH: '7.5vh',
          cardH: '16vh', cardRadius: '2.2vh', btnH: '8.5vh', btnFont: '2.6vh', btnRadius: '2vh', pillDot: '1.3vh' } }
    ],
    mainTemplate: { parameters: ['payload'], items: [{
      type: 'Frame', width: '100%', height: '100%', backgroundColor: '#08303F',
      background: { type: 'linear', angle: 145, colorRange: ['#11607C', '#0B3B4D', '#05202C'], inputRange: [0, 0.5, 1] },
      item: { type: 'Container', direction: 'column', width: '100%', height: '100%',
        justifyContent: 'spaceBetween',
        paddingLeft: '5vw', paddingRight: '5vw', paddingTop: '4vh', paddingBottom: '4vh',
        items: [
          // Cabeçalho: marca à esquerda, mês à direita.
          { type: 'Container', direction: 'row', alignItems: 'center', width: '100%', items: [
            { type: 'Frame', width: '@pillDot', height: '@pillDot', borderRadius: '@pillDot', backgroundColor: '#35C4B5' },
            { type: 'Text', text: 'Meu dinheiro', spacing: '1.2vw', width: '55%', color: '#FFFFFF',
              fontSize: '@titleSize', fontWeight: '800', maxLines: 1 },
            { type: 'Text', text: mes, width: '40%', color: '#9FD8E8', fontSize: '@labelSize',
              fontWeight: '600', textAlign: 'right', maxLines: 1 }] },
          // Destaque: rótulo + valor gigante + régua.
          { type: 'Container', direction: 'column', width: '100%', items: [
            { type: 'Container', direction: 'row', alignItems: 'center', width: '100%', items: [
              { type: 'Frame', width: '@pillDot', height: '@pillDot', borderRadius: '@pillDot',
                backgroundColor: negativo ? '#FF9E8A' : '#35C4B5' },
              { type: 'Text', text: titulo.toUpperCase(), spacing: '1.2vw', width: '90%', color: '#9FD8E8',
                fontSize: '@labelSize', fontWeight: '700', letterSpacing: '0.35vh', maxLines: 1 }] },
            { type: 'Text', text: destaque, spacing: '1vh', width: '100%', color: corDestaque,
              fontSize: '@destaqueSize', fontWeight: '800', maxLines: 1 },
            { type: 'Frame', spacing: '2vh', width: '12%', height: '0.7vh', borderRadius: '0.35vh',
              backgroundColor: '#35C4B5' }
          ] },
          blocoCartoes,
          // Botões sempre visíveis no rodapé.
          { type: 'Container', direction: 'row', width: '100%', justifyContent: 'spaceBetween', items: [
            botao('btnSaldo', 'Saldo', 'verSaldo', ativo === 'verSaldo'),
            botao('btnGastos', 'Ver gastos', 'verGastos', ativo === 'verGastos'),
            botao('btnEntradas', 'Entradas', 'verEntradas', ativo === 'verEntradas'),
            botao('btnContas', 'Contas a pagar', 'contasAPagar', ativo === 'contasAPagar')] }
        ] }
    }] }
  };
}
function comTela(i, builder, titulo, destaque, linhas, ativo) {
  if (aplSupported(i)) {
    builder.addDirective({ type: 'Alexa.Presentation.APL.RenderDocument', token: 'meuDinheiroTela', document: screenDoc(titulo, destaque, linhas, ativo), datasources: {} });
  }
  return builder;
}

// ---- Listas roláveis e clicáveis (todos os itens, sem agrupar) ----
function botaoAcao(id, label, args, filled, largura = '24%') {
  return {
    id, type: 'TouchWrapper', width: largura,
    onPress: [{ type: 'SendEvent', arguments: args }],
    item: { type: 'Frame', width: '100%', height: '@btnH', borderRadius: '@btnRadius',
      backgroundColor: filled ? '#1593B4' : '#0A2E40',
      ...(filled ? { background: { type: 'linear', angle: 90, colorRange: ['#1FA8C9', '#127A9C'], inputRange: [0, 1] } }
                 : { borderColor: '#35C4B5', borderWidth: '0.35vh' }),
      shadowColor: '#03141D', shadowOffset: '0dp 8dp', shadowRadius: '18dp',
      item: { type: 'Container', direction: 'column', width: '100%', height: '100%',
        alignItems: 'center', justifyContent: 'center',
        items: [{ type: 'Text', text: label, width: '100%', color: filled ? '#FFFFFF' : '#CFF3EC',
          fontSize: '@btnFont', fontWeight: '800', textAlign: 'center', maxLines: 1 }] } }
  };
}
function rodapeBotoes(ativo) {
  return { type: 'Container', direction: 'row', width: '100%', justifyContent: 'spaceBetween', items: [
    botaoAcao('btnSaldo', 'Saldo', ['verSaldo'], ativo === 'verSaldo'),
    botaoAcao('btnGastos', 'Ver gastos', ['verGastos'], ativo === 'verGastos'),
    botaoAcao('btnEntradas', 'Entradas', ['verEntradas'], ativo === 'verEntradas'),
    botaoAcao('btnContas', 'Contas a pagar', ['contasAPagar'], ativo === 'contasAPagar')] };
}
function cabecalhoTela(titulo, destaque, corDestaque = '#FFFFFF') {
  const mes = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', month: 'long', year: 'numeric' }).format(new Date());
  return [
    { type: 'Container', direction: 'row', alignItems: 'center', width: '100%', items: [
      { type: 'Frame', width: '@pillDot', height: '@pillDot', borderRadius: '@pillDot', backgroundColor: '#35C4B5' },
      { type: 'Text', text: 'Meu dinheiro', spacing: '1.2vw', width: '55%', color: '#FFFFFF',
        fontSize: '@titleSize', fontWeight: '800', maxLines: 1 },
      { type: 'Text', text: mes, width: '40%', color: '#9FD8E8', fontSize: '@labelSize',
        fontWeight: '600', textAlign: 'right', maxLines: 1 }] },
    { type: 'Container', direction: 'column', width: '100%', items: [
      { type: 'Container', direction: 'row', alignItems: 'center', width: '100%', items: [
        { type: 'Frame', width: '@pillDot', height: '@pillDot', borderRadius: '@pillDot', backgroundColor: '#35C4B5' },
        { type: 'Text', text: titulo.toUpperCase(), spacing: '1.2vw', width: '90%', color: '#9FD8E8',
          fontSize: '@labelSize', fontWeight: '700', letterSpacing: '0.35vh', maxLines: 1 }] },
      { type: 'Text', text: destaque, spacing: '0.6vh', width: '100%', color: corDestaque,
        fontSize: '@destaqueLista', fontWeight: '800', maxLines: 1 }] }
  ];
}
function docBase(conteudo, ativo) {
  return {
    type: 'APL', version: '2024.2', theme: 'dark',
    resources: [
      { dimensions: { titleSize: '4.4vh', labelSize: '3vh', destaqueLista: '8vh', itemSize: '3.6vh',
        itemSub: '2.7vh', grupoSize: '3vh', cardH: '17vh', cardRadius: '3vh', btnH: '10vh',
        btnFont: '3.2vh', btnRadius: '2.6vh', pillDot: '1.8vh' } },
      { when: '${viewport.width < viewport.height}',
        dimensions: { titleSize: '3.2vh', labelSize: '2.2vh', destaqueLista: '5.5vh', itemSize: '2.8vh',
          itemSub: '2.1vh', grupoSize: '2.3vh', cardH: '13vh', cardRadius: '2.2vh', btnH: '8vh',
          btnFont: '2.4vh', btnRadius: '2vh', pillDot: '1.3vh' } }
    ],
    mainTemplate: { parameters: ['payload'], items: [{
      type: 'Frame', width: '100%', height: '100%', backgroundColor: '#08303F',
      background: { type: 'linear', angle: 145, colorRange: ['#11607C', '#0B3B4D', '#05202C'], inputRange: [0, 0.5, 1] },
      item: { type: 'Container', direction: 'column', width: '100%', height: '100%',
        justifyContent: 'spaceBetween',
        paddingLeft: '5vw', paddingRight: '5vw', paddingTop: '3.5vh', paddingBottom: '3.5vh',
        items: [...conteudo, rodapeBotoes(ativo)] }
    }] }
  };
}
// itens: {grupo} vira cabeçalho de grupo; {rotulo, detalhe, valor, cor, args} vira linha clicável.
function listDoc(titulo, total, itens, ativo) {
  const linhas = itens.map((it, idx) => {
    const espaco = idx ? { spacing: '1.2vh' } : {};
    if (it.grupo) {
      return { ...espaco, type: 'Container', direction: 'row', width: '100%', height: '6vh', alignItems: 'center', items: [
        { type: 'Text', text: it.grupo, width: '68%', color: it.cor || '#9FD8E8', fontSize: '@grupoSize',
          fontWeight: '800', letterSpacing: '0.15vh', maxLines: 1 },
        { type: 'Text', text: it.valor || '', width: '30%', color: it.cor || '#9FD8E8', fontSize: '@grupoSize',
          fontWeight: '800', textAlign: 'right', maxLines: 1 }] };
    }
    return { ...espaco, id: `item${idx}`, type: 'TouchWrapper', width: '100%',
      onPress: [{ type: 'SendEvent', arguments: it.args }],
      item: { type: 'Frame', width: '100%', height: '9.5vh', borderRadius: '@cardRadius',
        backgroundColor: '#0E4258', borderColor: '#256E88', borderWidth: '0.25vh',
        item: { type: 'Container', direction: 'row', width: '100%', height: '100%', alignItems: 'center',
          paddingLeft: '2.5vw', paddingRight: '2.5vw',
          items: [
            { type: 'Frame', width: '0.6vw', height: '55%', borderRadius: '0.3vw', backgroundColor: it.cor },
            { type: 'Container', direction: 'column', spacing: '1.5vw', width: '62%', items: [
              { type: 'Text', text: it.rotulo, width: '100%', color: '#EAF6FA', fontSize: '@itemSize',
                fontWeight: '700', maxLines: 1 },
              { type: 'Text', text: it.detalhe || '', width: '100%', color: '#9FD8E8', fontSize: '@itemSub',
                fontWeight: '600', maxLines: 1 }] },
            { type: 'Text', text: it.valor, width: '30%', color: it.cor, fontSize: '@itemSize',
              fontWeight: '800', textAlign: 'right', maxLines: 1 }] } } };
  });
  // Sequence vertical com altura definida: rola com o dedo, header e rodapé fixos.
  const lista = { type: 'Sequence', scrollDirection: 'vertical', width: '100%', height: '52vh', items: linhas };
  return docBase([...cabecalhoTela(titulo, total), lista], ativo);
}
function comLista(i, builder, titulo, total, itens, ativo) {
  if (aplSupported(i)) {
    builder.addDirective({ type: 'Alexa.Presentation.APL.RenderDocument', token: 'meuDinheiroTela',
      document: listDoc(titulo, total, itens, ativo), datasources: {} });
  }
  return builder;
}
function cartaoInfo(rotulo, valor, cor) {
  return { type: 'Frame', width: '32.5%', height: '@cardH', borderRadius: '@cardRadius',
    backgroundColor: '#0E4258', borderColor: '#256E88', borderWidth: '0.25vh',
    shadowColor: '#03141D', shadowOffset: '0dp 6dp', shadowRadius: '16dp',
    item: { type: 'Container', direction: 'column', width: '100%', height: '100%', justifyContent: 'center',
      paddingLeft: '2vw', paddingRight: '2vw', paddingTop: '2vh', paddingBottom: '2vh',
      items: [
        { type: 'Frame', width: '22%', height: '0.8vh', borderRadius: '0.4vh', backgroundColor: cor },
        { type: 'Text', text: rotulo, spacing: '1.4vh', width: '100%', color: '#9FD8E8',
          fontSize: '@itemSub', fontWeight: '700', letterSpacing: '0.2vh', maxLines: 1 },
        { type: 'Text', text: valor, spacing: '0.6vh', width: '100%', color: cor,
          fontSize: '@itemSize', fontWeight: '800', maxLines: 2 }] } };
}
// Detalhe de um item + confirmação Sim/Não clicável (mesmo doc, ações diferentes).
function detalheDoc(titulo, item, ativo, acoes) {
  const conteudo = [
    ...cabecalhoTela(titulo, money(item.valor), item.cor),
    { type: 'Container', direction: 'row', width: '100%', justifyContent: 'spaceBetween', items: [
      cartaoInfo('DESCRIÇÃO', item.categoria, '#EAF6FA'),
      cartaoInfo(item.tipo === 'Entrada' ? 'DIA' : 'VENCIMENTO', item.dia ? `Dia ${item.dia}` : 'Sem dia', '#9FD8E8'),
      cartaoInfo('SITUAÇÃO', item.situacao, item.cor)] },
    { type: 'Container', direction: 'row', width: '100%', justifyContent: 'spaceBetween', items: acoes }
  ];
  return docBase(conteudo, ativo);
}
function comDetalhe(i, builder, titulo, item, ativo, acoes) {
  if (aplSupported(i)) {
    builder.addDirective({ type: 'Alexa.Presentation.APL.RenderDocument', token: 'meuDinheiroTela',
      document: detalheDoc(titulo, item, ativo, acoes), datasources: {} });
  }
  return builder;
}
function argsItem(lista, r) {
  return ['itemDetalhe', lista, r.id || '', r.categoria, String(r.valor), String(r.dia || 0)];
}

// Tela com botões: sessão ABERTA (reprompt), senão o toque não volta pra
// skill como UserEvent e os botões parecem mortos.
function builderTela(i, fala) {
  return i.responseBuilder.speak(voice(fala))
    .reprompt(voice('Toque em Saldo, Ver gastos, Entradas ou Contas a pagar. Ou peça por voz.'));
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
  const b = builderTela(i, `Seu saldo previsto é ${money(t.saldo)}. Falta pagar ${money(t.aberto)}.`);
  return comTela(i, b, 'Saldo previsto', money(t.saldo),
    [`Entradas: ${money(t.entradas)}`, `Gastos: ${money(t.gastos)}`, `Falta pagar: ${money(t.aberto)}`], 'verSaldo').getResponse();
});
const ContasHandler = intentHandler('ContasIntent', async (i) => {
  const rows = await dadosOuErro(i);
  if (rows === undefined) return speak(i, SEM_PLANILHA);
  if (!rows) return speak(i, NOT_CONNECTED);
  const t = totals(rows); await updateWidget(i, rows);
  if (!t.abertos.length) {
    const b = builderTela(i, 'Boa notícia: nenhuma conta em aberto.');
    return comTela(i, b, 'Contas a pagar', 'Tudo pago', ['Nenhuma conta em aberto neste mês.'], 'contasAPagar').getResponse();
  }
  const ordenadas = [...t.abertos].sort((a, b) => (a.dia || 99) - (b.dia || 99));
  const p = proximaConta(t.abertos);
  const oferta = offerReminder(i, t);
  const fala = `Você tem ${t.abertos.length} ${t.abertos.length === 1 ? 'conta' : 'contas'} em aberto, somando ${money(t.aberto)}. A próxima é ${p.categoria}, ${money(p.valor)}${p.dia ? `, dia ${p.dia}` : ''}.${oferta}`;
  const b = oferta
    ? i.responseBuilder.speak(voice(fala)).reprompt(voice('Quer o lembrete da próxima conta? Sim ou não? Ou toque numa opção da tela.'))
    : builderTela(i, fala);
  const itensContas = ordenadas.map(r => ({ rotulo: r.categoria,
    detalhe: `${r.dia ? `Vence dia ${r.dia}` : 'Sem dia de vencimento'} · pendente`,
    valor: money(r.valor), cor: '#FFC978', args: argsItem('contasAPagar', r) }));
  return comLista(i, b, 'Contas a pagar', money(t.aberto), itensContas, 'contasAPagar').getResponse();
});
const ResumoHandler = intentHandler('ResumoIntent', async (i) => {
  const rows = await dadosOuErro(i);
  if (rows === undefined) return speak(i, SEM_PLANILHA);
  if (!rows) return speak(i, NOT_CONNECTED);
  const t = totals(rows); await updateWidget(i, rows);
  const oferta = offerReminder(i, t);
  const fala = `Saldo previsto de ${money(t.saldo)}. ${t.abertos.length ? `${t.abertos.length} ${t.abertos.length === 1 ? 'conta' : 'contas'} em aberto, ${money(t.aberto)}.` : 'Nenhuma conta em aberto.'}${oferta}`;
  const b = oferta
    ? i.responseBuilder.speak(voice(fala)).reprompt(voice('Quer o lembrete da próxima conta? Sim ou não? Ou toque numa opção da tela.'))
    : builderTela(i, fala);
  return comTela(i, b, 'Resumo do mês', money(t.saldo),
    [`Entradas: ${money(t.entradas)}`, `Gastos: ${money(t.gastos)}`, `Falta pagar: ${money(t.aberto)}`], 'verSaldo').getResponse();
});


// ---- Telas de lista: gastos discriminados e entradas recebidas/a receber ----
async function mostrarGastos(i, falaExtra = '') {
  const rows = await dadosOuErro(i);
  if (rows === undefined) return speak(i, SEM_PLANILHA);
  if (!rows) return speak(i, NOT_CONNECTED);
  const t = totals(rows); await updateWidget(i, rows);
  // Por dia do mês (sem dia por último), maior valor primeiro no mesmo dia.
  const gastos = rows.filter(r => r.tipo !== 'Entrada')
    .sort((a, b) => (a.dia || 99) - (b.dia || 99) || b.valor - a.valor);
  if (!gastos.length) {
    return comTela(i, builderTela(i, falaExtra + 'Nenhum gasto lançado neste mês.'), 'Gastos do mês', money(0),
      ['Nenhum gasto neste mês.'], 'verGastos').getResponse();
  }
  const pago = gastos.filter(r => r.pago).reduce((a, r) => a + r.valor, 0);
  const itens = gastos.map(r => ({ rotulo: `${r.pago ? '✓' : '●'} ${r.categoria}`,
    detalhe: `${r.dia ? `Dia ${r.dia} · ` : ''}${r.pago ? 'pago' : 'pendente'} · toque para detalhe`,
    valor: money(r.valor), cor: r.pago ? '#4ADE9E' : '#FFC978', args: argsItem('verGastos', r) }));
  const fala = `${falaExtra}Gastos do mês: ${money(t.gastos)}. Já pago: ${money(pago)}. Pendente: ${money(t.aberto)}. Role a lista e toque num gasto para ver o detalhe.`;
  return comLista(i, builderTela(i, fala), 'Gastos do mês', money(t.gastos), itens, 'verGastos').getResponse();
}
async function mostrarEntradas(i, falaExtra = '') {
  const rows = await dadosOuErro(i);
  if (rows === undefined) return speak(i, SEM_PLANILHA);
  if (!rows) return speak(i, NOT_CONNECTED);
  const t = totals(rows); await updateWidget(i, rows);
  const entradas = rows.filter(r => r.tipo === 'Entrada')
    .sort((a, b) => (a.dia || 99) - (b.dia || 99) || b.valor - a.valor);
  if (!entradas.length) {
    return comTela(i, builderTela(i, falaExtra + 'Nenhuma entrada lançada neste mês.'), 'Entradas do mês', money(0),
      ['Nenhuma entrada neste mês.'], 'verEntradas').getResponse();
  }
  const recebidas = entradas.filter(r => r.pago);
  const aReceber = entradas.filter(r => !r.pago);
  const sub = (lista) => lista.reduce((a, r) => a + r.valor, 0);
  const linha = (r) => ({ rotulo: `${r.pago ? '✓' : '●'} ${r.categoria}`,
    detalhe: `${r.dia ? `Dia ${r.dia} · ` : ''}${r.pago ? 'recebida' : 'a receber'} · toque para detalhe`,
    valor: money(r.valor), cor: r.pago ? '#4ADE9E' : '#FFC978', args: argsItem('verEntradas', r) });
  // Todos os itens, separados por grupo com subtotal, numa lista rolável só.
  const itens = [
    { grupo: `✓ RECEBIDAS (${recebidas.length})`, valor: money(sub(recebidas)), cor: '#4ADE9E' },
    ...recebidas.map(linha),
    { grupo: `● A RECEBER (${aReceber.length})`, valor: money(sub(aReceber)), cor: '#FFC978' },
    ...aReceber.map(linha)
  ];
  const fala = `${falaExtra}Entradas do mês: ${money(t.entradas)}. Já recebido: ${money(sub(recebidas))}. A receber: ${money(sub(aReceber))}. Role a lista e toque numa entrada para ver o detalhe.`;
  return comLista(i, builderTela(i, fala), 'Entradas do mês', money(t.entradas), itens, 'verEntradas').getResponse();
}
// Toque numa linha da lista: detalhe com Voltar e, se pendente, marcar paga/recebida.
async function mostrarDetalhe(i, lista, id, categoria, valor, dia) {
  const rows = await dadosOuErro(i);
  if (rows === undefined) return speak(i, SEM_PLANILHA);
  if (!rows) return speak(i, NOT_CONNECTED);
  const item = rows.find(r => id && r.id === id)
    || rows.find(r => r.categoria === categoria && r.valor === Number(valor) && r.dia === Number(dia));
  if (!item) return speak(i, 'Esse item mudou na planilha. Abre a lista de novo, por favor.',
    'Toque em Saldo, Ver gastos, Entradas ou Contas a pagar.');
  const entrada = item.tipo === 'Entrada';
  const situacao = item.pago ? (entrada ? 'Recebida' : 'Pago') : (entrada ? 'A receber' : 'Pendente');
  const view = { ...item, situacao, cor: item.pago ? '#4ADE9E' : '#FFC978' };
  const attrs = i.attributesManager.getSessionAttributes();
  attrs.detalheAtual = { lista, id: item.id, categoria: item.categoria, valor: item.valor, dia: item.dia };
  i.attributesManager.setSessionAttributes(attrs);
  const acoes = [botaoAcao('btnVoltar', '← Voltar à lista', [lista], false, item.pago ? '100%' : '49%')];
  if (!item.pago) {
    acoes.push(botaoAcao('btnMarcar', entrada ? 'Marcar como recebida' : 'Marcar como paga',
      ['pedirConfirmacao'], true, '49%'));
  }
  const fala = `${item.categoria}: ${money(item.valor)}${item.dia ? `, dia ${item.dia}` : ''}. Situação: ${situacao.toLowerCase()}.`;
  const b = builderTela(i, fala);
  return comDetalhe(i, b, entrada ? 'Entrada' : 'Gasto', view, lista, acoes).getResponse();
}
// Toque em Marcar como paga/recebida: confirmação Sim/Não na tela (e por voz).
async function pedirConfirmacao(i) {
  const attrs = i.attributesManager.getSessionAttributes();
  const atual = attrs.detalheAtual;
  if (!atual) return speak(i, 'Abre um item da lista primeiro, por favor.', 'Toque numa lista da tela.');
  const rows = await dadosOuErro(i);
  if (rows === undefined) return speak(i, SEM_PLANILHA);
  if (!rows) return speak(i, NOT_CONNECTED);
  const item = rows.find(r => atual.id && r.id === atual.id)
    || rows.find(r => r.categoria === atual.categoria && r.valor === atual.valor && r.dia === atual.dia);
  if (!item || item.pago) return mostrarDetalhe(i, atual.lista, atual.id, atual.categoria, atual.valor, atual.dia);
  const entrada = item.tipo === 'Entrada';
  attrs.pendingReminder = null;
  attrs.pendingPaid = { id: item.id, categoria: item.categoria, valor: item.valor, dia: item.dia,
    revision: item.revision, tipo: item.tipo, voltar: atual.lista };
  i.attributesManager.setSessionAttributes(attrs);
  const verbo = entrada ? 'recebida' : 'paga';
  const fala = `Marco ${item.categoria}, de ${money(item.valor)}${item.dia ? `, dia ${item.dia}` : ''}, como ${verbo}?`;
  const view = { ...item, situacao: `Confirmar ${verbo}?`, cor: '#FFC978' };
  const acoes = [
    botaoAcao('btnSim', `Sim, marcar ${verbo}`, ['confirmarPago'], true, '49%'),
    botaoAcao('btnNao', 'Não, voltar', ['voltarDetalhe'], false, '49%')];
  const b = i.responseBuilder.speak(voice(fala)).reprompt(voice(`Marco como ${verbo}? Toque em Sim ou Não, ou fale sim ou não.`));
  return comDetalhe(i, b, entrada ? 'Marcar como recebida' : 'Marcar como paga', view, atual.lista, acoes).getResponse();
}
const GastosHandler = intentHandler('GastosIntent', mostrarGastos);
const EntradasHandler = intentHandler('EntradasIntent', mostrarEntradas);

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
  attrs.pendingPaid = { id: conta.id, categoria: conta.categoria, valor: conta.valor, dia: conta.dia,
    revision: conta.revision, tipo: conta.tipo, voltar: 'contasAPagar' };
  attrs.detalheAtual = { lista: 'contasAPagar', id: conta.id, categoria: conta.categoria, valor: conta.valor, dia: conta.dia };
  i.attributesManager.setSessionAttributes(attrs);
  const fala = `Marco a conta ${conta.categoria}, de ${money(conta.valor)}${conta.dia ? `, dia ${conta.dia}` : ''}, como paga?`;
  const b = i.responseBuilder.speak(voice(fala)).reprompt(voice('Marco como paga? Toque em Sim ou Não, ou fale sim ou não.'));
  const view = { ...conta, situacao: 'Confirmar paga?', cor: '#FFC978' };
  const acoes = [
    botaoAcao('btnSim', 'Sim, marcar paga', ['confirmarPago'], true, '49%'),
    botaoAcao('btnNao', 'Não, voltar', ['voltarDetalhe'], false, '49%')];
  return comDetalhe(i, b, 'Marcar como paga', view, 'contasAPagar', acoes).getResponse();
});
async function confirmarPagamento(i, attrs) {
  const conta = attrs.pendingPaid;
  attrs.pendingPaid = null;
  i.attributesManager.setSessionAttributes(attrs);
  const entrada = conta.tipo === 'Entrada';
  const verbo = entrada ? 'recebida' : 'paga';
  if (!MEU_DINHEIRO_URL) return speak(i, NOT_CONNECTED);
  if (!conta.id) return speak(i, `Não consegui identificar esse item na planilha. Marca pelo Meu dinheiro, por favor.`);
  try {
    const body = { action: 'togglePaid', id: conta.id, pago: true, pagoEm: new Date().toISOString(), expectedPaid: false, expectedRevision: conta.revision };
    const r = await fetch(MEU_DINHEIRO_URL, { method: 'POST', headers: { 'content-type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok || data.ok === false || data.conflict) {
      return speak(i, `A planilha não aceitou marcar ${conta.categoria} como ${verbo}, pode ter mudado por lá. Confere no Meu dinheiro.`);
    }
  } catch (e) {
    console.error('togglePaid', e.message);
    return speak(i, SEM_PLANILHA);
  }
  entriesCache = { rows: null, expires: 0, pending: null };
  const rows = await fetchEntries(true).catch(() => null);
  if (rows) await updateWidget(i, rows);
  const feito = `Pronto: ${conta.categoria}, ${money(conta.valor)}, marcada como ${verbo}. `;
  // Volta pra lista de onde veio, já atualizada e rolável.
  if (conta.voltar === 'verGastos') return mostrarGastos(i, feito);
  if (conta.voltar === 'verEntradas') return mostrarEntradas(i, feito);
  const resto = rows ? totals(rows) : null;
  const extra = resto ? (resto.abertos.length
    ? `Ainda faltam ${resto.abertos.length} ${resto.abertos.length === 1 ? 'conta' : 'contas'}, ${money(resto.aberto)}.`
    : 'Agora não falta nenhuma conta.') : '';
  const b = builderTela(i, feito + extra);
  return comTela(i, b, 'Conta paga', money(conta.valor),
    [conta.categoria, resto ? contasTexto(resto) : 'Widget atualizado'], 'contasAPagar').getResponse();
}

const UserEventHandler = {
  canHandle: (i) => Alexa.getRequestType(i.requestEnvelope) === 'Alexa.Presentation.APL.UserEvent',
  handle: (i) => {
    const args = i.requestEnvelope.request.arguments || [];
    const action = args[0];
    console.log('APL UserEvent', action);
    if (action === 'contasAPagar') return ContasHandler.handle(i);
    if (action === 'verGastos') return mostrarGastos(i);
    if (action === 'verEntradas') return mostrarEntradas(i);
    if (action === 'verSaldo') return SaldoHandler.handle(i);
    if (action === 'itemDetalhe') return mostrarDetalhe(i, args[1], args[2], args[3], args[4], args[5]);
    if (action === 'pedirConfirmacao') return pedirConfirmacao(i);
    if (action === 'confirmarPago') {
      const attrs = i.attributesManager.getSessionAttributes();
      if (attrs.pendingPaid) return confirmarPagamento(i, attrs);
      return speak(i, 'Nada pra confirmar agora. Toque numa lista da tela.', 'Toque em Saldo, Ver gastos, Entradas ou Contas a pagar.');
    }
    if (action === 'voltarDetalhe') {
      const attrs = i.attributesManager.getSessionAttributes();
      attrs.pendingPaid = null;
      i.attributesManager.setSessionAttributes(attrs);
      const atual = attrs.detalheAtual;
      if (atual) return mostrarDetalhe(i, atual.lista, atual.id, atual.categoria, atual.valor, atual.dia);
      return ResumoHandler.handle(i);
    }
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
  .addRequestHandlers(LaunchHandler, SaldoHandler, ContasHandler, ResumoHandler, GastosHandler, EntradasHandler, AdicionarDespesaHandler, DescricaoDespesaHandler, MarcarPagaHandler, YesHandler, NoHandler, HelpHandler, StopHandler, FallbackHandler, UserEventHandler, WidgetLifecycleHandler, SessionEndedHandler)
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
