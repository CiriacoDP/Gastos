const Alexa = require('ask-sdk-core');
const { SkillRequestSignatureVerifier, TimestampVerifier } = require('ask-sdk-express-adapter');

const SKILL_ID = process.env.ALEXA_SKILL_ID;

function voice(text) {
  return `<voice name="Camila"><prosody rate="98%" pitch="-5%">${text}</prosody></voice>`;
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

const SaldoHandler = intentHandler('SaldoIntent', (i) => speak(i, 'A consulta ao Meu dinheiro entra na próxima etapa. A skill já está respondendo.'));
const ContasHandler = intentHandler('ContasIntent', (i) => speak(i, 'A consulta de contas entra na próxima etapa. A skill já está respondendo.'));
const ResumoHandler = intentHandler('ResumoIntent', (i) => speak(i, 'O resumo do dia entra na próxima etapa. A skill já está respondendo.'));

const AdicionarDespesaHandler = intentHandler('AdicionarDespesaIntent', (i) => {
  const valor = Alexa.getSlotValue(i.requestEnvelope, 'valor');
  const attrs = i.attributesManager.getSessionAttributes();
  attrs.valorDespesa = valor;
  i.attributesManager.setSessionAttributes(attrs);
  return speak(i, `Despesa de ${valor} reais. Foi de quê? Fala: foi, e a descrição.`, 'Fala: foi, e a descrição da despesa.');
});

const DescricaoDespesaHandler = intentHandler('DescricaoDespesaIntent', (i) => {
  const descricao = Alexa.getSlotValue(i.requestEnvelope, 'descricao');
  const attrs = i.attributesManager.getSessionAttributes();
  const valor = attrs.valorDespesa;
  return speak(i, `Entendi: ${valor || ''} reais de ${descricao}. O lançamento no Meu dinheiro entra na próxima etapa.`);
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
