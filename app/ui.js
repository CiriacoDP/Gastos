/* Meu dinheiro — interface única (layout da prévia aprovada) sobre o motor real da main. */
const APP_VERSION=document.querySelector('meta[name="app-version"]')?.content||'0.0.0';
const APP_PROFILE='unified';
const APP_PROFILE_VERSION=APP_VERSION;
/* ===== Relatório semanal por e-mail (serviço Apps Script separado) =====
   A URL abaixo é a do serviço de relatórios, pública por desenho: quem
   protege é o par installationId + chave secreta gerados neste aparelho e a
   confirmação por e-mail. A URL privada da planilha nunca vai para lá. */
const WEEKLY_REPORT_SERVICE_URL = 'https://script.google.com/macros/s/AKfycbx4WGQNPfj4dAu9yhXSrKreA-0HDKi19BxCXSTXP2iENLiNDc2c-x1J6XiYhvouWak/exec';
const WEEKLY_REPORT_PERIODS = ['previous_week', 'last_7_days', 'current_week'];
let weeklyReportSyncTimer = null;
let weeklyReportEmailTouched = false;
let weeklyReportSyncInFlight = false;
let weeklyReportLastSyncHash = '';

function normalizeWeeklyReportPeriod(period) {
  return WEEKLY_REPORT_PERIODS.includes(period) ? period : 'previous_week';
}

function createWeeklyReportSecret() {
  const bytes = new Uint8Array(32);
  window.crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function ensureWeeklyReportIdentity(settings) {
  if (!/^inst-[a-zA-Z0-9-]{12,100}$/.test(String(settings.installationId || ''))) {
    settings.installationId = createWeeklyReportInstallationId();
  }
  if (!settings.secret || String(settings.secret).length < 32) {
    settings.secret = createWeeklyReportSecret();
  }
  return settings;
}

function weeklyReportStatusText() {
  const s = weeklyReportSettings || {};
  if (!s.enabled) return 'Desativado neste aparelho.';
  if (s.connectionState === 'verified') return 'Conectado ao serviço de e-mail. O relatório sai no dia e horário escolhidos.';
  if (s.connectionState === 'awaiting_confirmation') return 'Conectado. Falta clicar no link de confirmação que chegou no seu e-mail.';
  if (s.connectionState === 'error') return 'Não conectou ao serviço. Toque em Salvar configuração para tentar de novo.';
  return 'Toque em Salvar configuração para conectar ao serviço de e-mail.';
}

function googleAccountEmail() {
  try {
    const email = String((typeof readGoogleAccount === 'function' ? readGoogleAccount() : null)?.email || '').trim().toLowerCase();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '';
  } catch (_) {
    return '';
  }
}

function renderWeeklyReportSettings() {
  if (!weeklyReportSettings) return;
  const emailField = $('weeklyReportEmail');
  const googleEmail = googleAccountEmail();
  if (emailField && document.activeElement !== emailField) {
    /* Campo vazio + conta Google conectada: preenche com o e-mail da conta.
       Só preenche a tela — nada é registrado sem o Salvar explícito, e a
       pessoa pode trocar o endereço livremente. */
    emailField.value = weeklyReportSettings.email
      || (!weeklyReportEmailTouched ? googleEmail : emailField.value);
  }
  const emailHint = $('weeklyReportEmailHint');
  if (emailHint) {
    emailHint.hidden = !(googleEmail && emailField
      && emailField.value.trim().toLowerCase() === googleEmail);
  }
  if ($('weeklyReportDay') && document.activeElement !== $('weeklyReportDay')) $('weeklyReportDay').value = String(weeklyReportSettings.day ?? '0');
  if ($('weeklyReportTime') && document.activeElement !== $('weeklyReportTime')) $('weeklyReportTime').value = weeklyReportSettings.time || '20:00';
  if ($('weeklyReportPeriod') && document.activeElement !== $('weeklyReportPeriod')) $('weeklyReportPeriod').value = normalizeWeeklyReportPeriod(weeklyReportSettings.period);
  if ($('weeklyReportEnabled')) $('weeklyReportEnabled').checked = weeklyReportSettings.enabled === true;
  if ($('weeklyReportStatus')) $('weeklyReportStatus').textContent = weeklyReportStatusText();

  const history = $('weeklyReportHistory');
  if (!history) return;
  history.replaceChildren();
  const items = Array.isArray(weeklyReportSettings.history) ? weeklyReportSettings.history : [];
  if (!items.length) {
    const empty = document.createElement('p');
    empty.className = 'weekly-report-note';
    empty.textContent = 'Nenhuma atividade registrada.';
    history.appendChild(empty);
  } else {
    items.slice(0, 10).forEach((item) => {
      const row = document.createElement('div');
      row.className = 'weekly-report-history-item';
      const label = document.createElement('span');
      label.textContent = item.label || 'Configuração atualizada';
      const date = document.createElement('time');
      date.textContent = formatWeeklyReportDate(item.at);
      row.append(label, date);
      history.appendChild(row);
    });
  }
}

function saveWeeklyReportLocal() {
  try {
    localStorage.setItem(WEEKLY_REPORT_STORAGE_KEY, JSON.stringify(weeklyReportSettings));
    return true;
  } catch (_) {
    return false;
  }
}

function weeklyReportPaidDate(item) {
  const paid = String(item.pagoEm || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(paid)) return paid.slice(0, 10);
  const br = paid.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (br) return br[3] + '-' + br[2] + '-' + br[1];
  return '';
}

function weeklyReportEntryDate(item) {
  /* Lançamento só tem mês no app; sem data de pagamento, entra no dia 1.
     O serviço usa month/paid/paidDate para as seções; date fica por
     compatibilidade com a cópia antiga. */
  return weeklyReportPaidDate(item)
    || (/^\d{4}-\d{2}$/.test(String(item.mes || '')) ? item.mes + '-01' : '');
}

async function collectWeeklyReportEntries() {
  const byId = new Map();
  const add = (item) => {
    if (!item || item.id === undefined || item.id === null || item.id === '') return;
    byId.set(String(item.id), item);
  };
  /* Meses que o relatório alcança: anterior (atrasadas/pagas da semana),
     atual (pendentes, entradas e resumo) e o próximo (programações dos
     próximos dias), mais o mês aberto na tela, do cache local. */
  const now = new Date();
  const realMonth = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
  const months = new Set([realMonth]);
  if (typeof monthOffset === 'function') {
    months.add(monthOffset(realMonth, -1));
    months.add(monthOffset(realMonth, 1));
  }
  if (typeof month === 'string' && month) months.add(month);
  if (typeof readLocalMonthEntries === 'function') {
    for (const target of months) {
      try { (await readLocalMonthEntries(target)).forEach(add); } catch (_) {}
    }
  }
  /* O que está na tela manda por cima do cache (edição otimista recente). */
  const visible = typeof stripVirtualEntries === 'function' ? stripVirtualEntries(entries) : entries;
  (Array.isArray(visible) ? visible : []).forEach(add);
  /* Ocorrências desenhadas de programações do mês atual e do próximo
     entram como pendentes programadas, sem duplicar linha real que já
     exista (a real, já no mapa, manda). */
  if (typeof withDrawnOccurrences === 'function' && typeof monthOffset === 'function') {
    const realRows = [...byId.values()];
    for (const target of [realMonth, monthOffset(realMonth, 1)]) {
      try {
        withDrawnOccurrences(realRows, target)
          .filter((item) => item && item._virtual && !byId.has(String(item.id)))
          .forEach(add);
      } catch (_) {}
    }
  }

  return [...byId.values()]
    .map((item) => {
      const info = decodeCategory(item.categoria);
      const isIncome = item.tipo === 'Entrada';
      return {
        date: weeklyReportEntryDate(item),
        month: /^\d{4}-\d{2}$/.test(String(item.mes || '')) ? item.mes : '',
        paid: item.pago === true,
        paidDate: item.pago ? weeklyReportPaidDate(item) : '',
        type: String(item.tipo || 'Gasto').slice(0, 30),
        description: String(info.description || item.pessoa || '').slice(0, 180),
        category: String(isIncome ? 'Entrada'
          : item.categoriaDespesa || info.category || inferExpenseCategory(info.description) || 'Sem categoria').slice(0, 60),
        scheduled: item._virtual === true,
        dueDate: normalizeVenceEm(item.venceEm) || '',
        person: String(item.pessoa || '').slice(0, 80),
        nature: String(info.nature || '').slice(0, 20),
        important: info.important === true,
        value: Math.abs(Number(item.valor) || 0)
      };
    })
    .filter((item) => item.date && item.month)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-5000);
}

async function weeklyReportPost(action, extra) {
  const s = weeklyReportSettings;
  const response = await fetch(WEEKLY_REPORT_SERVICE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action, installationId: s.installationId, secret: s.secret, ...(extra || {}) })
  });
  if (!response.ok) throw new Error('o serviço respondeu com erro HTTP ' + response.status);
  const data = await response.json().catch(() => null);
  if (!data || data.ok !== true) throw new Error((data && data.error) || 'resposta inválida do serviço');
  return data;
}

async function registerWeeklyReport() {
  const s = weeklyReportSettings;
  const reportEntries = await collectWeeklyReportEntries();
  const data = await weeklyReportPost('register', {
    email: s.email,
    day: Number(s.day),
    time: s.time,
    timezone: s.timezone,
    period: normalizeWeeklyReportPeriod(s.period),
    entries: reportEntries
  });
  weeklyReportLastSyncHash = JSON.stringify(reportEntries);
  s.registered = true;
  /* Mesma instalação e mesmo e-mail já confirmado: o serviço preserva o
     "confirmado" e não manda outro link. Serviço antigo responde
     confirmation_sent e o fluxo de confirmação continua como hoje. */
  const alreadyVerified = data && data.status === 'verified';
  s.connectionState = alreadyVerified ? 'verified' : 'awaiting_confirmation';
  s.registeredAt = new Date().toISOString();
  s.history.unshift({ label: alreadyVerified ? 'Configuração atualizada (e-mail já confirmado)' : 'Confirmação enviada por e-mail', at: s.registeredAt });
  s.history = s.history.slice(0, 10);
  saveWeeklyReportLocal();
  renderWeeklyReportSettings();
  return data;
}

/* Botão Enviar teste: manda agora, com os dados atuais, para o e-mail
   já salvo e confirmado no serviço. Não mexe no envio agendado. */
async function sendWeeklyReportTest() {
  const s = weeklyReportSettings;
  const btn = $('weeklyReportTest');
  if (!s || !s.enabled || !s.registered) {
    toast('Primeiro ative o relatório e toque em Salvar configuração. Depois o teste sai daqui.');
    return;
  }
  const emailField = ($('weeklyReportEmail')?.value || '').trim().toLowerCase();
  if (emailField && emailField !== String(s.email || '').toLowerCase()) {
    toast('Você mudou o e-mail na tela. Toque em Salvar configuração antes de testar, para o teste ir ao endereço certo.');
    return;
  }
  if (s.connectionState === 'awaiting_confirmation') {
    toast('Falta confirmar o e-mail: clique no link que chegou na sua caixa de entrada e teste de novo.');
    return;
  }
  if (btn) { btn.disabled = true; btn.textContent = 'Enviando teste…'; }
  try {
    const reportEntries = await collectWeeklyReportEntries();
    const data = await weeklyReportPost('test', {
      entries: reportEntries,
      period: normalizeWeeklyReportPeriod(s.period),
      timezone: s.timezone
    });
    weeklyReportLastSyncHash = JSON.stringify(reportEntries);
    s.connectionState = 'verified';
    s.history.unshift({ label: 'Teste enviado por e-mail', at: new Date().toISOString() });
    s.history = s.history.slice(0, 10);
    saveWeeklyReportLocal();
    renderWeeklyReportSettings();
    toast('Teste enviado para ' + (data.email || s.email) + '. Confira sua caixa de entrada.');
  } catch (error) {
    toast('Não consegui enviar o teste: ' + error.message, true);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Enviar teste'; }
  }
}

async function disableWeeklyReportRemote() {
  await weeklyReportPost('disable');
  const s = weeklyReportSettings;
  s.registered = false;
  s.connectionState = 'disabled';
  weeklyReportLastSyncHash = '';
  s.history.unshift({ label: 'Relatório desativado no serviço', at: new Date().toISOString() });
  s.history = s.history.slice(0, 10);
  saveWeeklyReportLocal();
  renderWeeklyReportSettings();
}

/* Sync agrupado: render() chama isto o tempo todo; só sai uma chamada,
   depois de 10s sem mudança e só se a cópia realmente mudou. */
function scheduleWeeklyReportSync() {
  const s = weeklyReportSettings;
  if (!s || !s.enabled || !s.registered) return;
  if (weeklyReportSyncTimer) clearTimeout(weeklyReportSyncTimer);
  weeklyReportSyncTimer = setTimeout(() => { void syncWeeklyReportEntries(); }, 10000);
}

async function syncWeeklyReportEntries() {
  const s = weeklyReportSettings;
  if (!s || !s.enabled || !s.registered || weeklyReportSyncInFlight) return;
  weeklyReportSyncInFlight = true;
  try {
    const reportEntries = await collectWeeklyReportEntries();
    const hash = JSON.stringify(reportEntries);
    if (hash === weeklyReportLastSyncHash) return;
    const data = await weeklyReportPost('sync', { entries: reportEntries });
    weeklyReportLastSyncHash = hash;
    s.lastSyncAt = new Date().toISOString();
    if (data.status === 'verified' || data.status === 'awaiting_confirmation') {
      s.connectionState = data.status;
    }
    saveWeeklyReportLocal();
    renderWeeklyReportSettings();
  } catch (error) {
    /* Silencioso: a próxima mudança tenta de novo, sem toast repetido. */
    console.warn('Relatório semanal: sync falhou, tentará na próxima mudança.', error);
  } finally {
    weeklyReportSyncInFlight = false;
  }
}


/* aparência e acessibilidade */
function applyScreenSettings() {
  const r = document.documentElement;
  r.dataset.font = appSettings.screenFont || 'normal';
  r.dataset.density = appSettings.screenDensity || 'normal';
  document.querySelectorAll('[data-size-set]').forEach(b=>b.classList.toggle('on',b.dataset.sizeSet===(appSettings.screenFont||'normal')));
  if (appSettings.screenBold) r.dataset.bold='on'; else delete r.dataset.bold;
  if (appSettings.screenContrast) r.dataset.contrast='high'; else delete r.dataset.contrast;
  if (appSettings.screenReduceMotion) r.dataset.motion='reduce'; else delete r.dataset.motion;
}

function applyAppearance() {
  const root = document.documentElement;
  root.dataset.theme = appSettings.appearance === 'system' ? 'auto' : appSettings.appearance;
  root.style.colorScheme = appSettings.appearance === 'system' ? '' : appSettings.appearance;
  // Barra de status acompanha o cabeçalho: petróleo no claro, quase preto no escuro.
  const darkNow = appSettings.appearance === 'dark' || (appSettings.appearance === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelectorAll('meta[name="theme-color"]').forEach(m=>{ m.content = darkNow ? '#04161D' : '#093642'; });
  document.querySelectorAll('[data-theme-set]').forEach(b=>b.classList.toggle('on',(b.dataset.themeSet==='auto'?'system':b.dataset.themeSet)===appSettings.appearance));
}



/* lembrete visual */
const SETTINGS_STORAGE_KEY = 'gastos2026_preferences_v1';
const DEFAULT_SETTINGS = { appearance: 'system', privacyStartup: false, pendingReminder: true };
let appSettings = { ...DEFAULT_SETTINGS };

const WEEKLY_REPORT_STORAGE_KEY = 'gastos2026_weekly_report_v1';
let weeklyReportSettings = null;

async function persistWeeklyReportSettings(eventLabel, options) {
  const explicitSave = !!(options && options.explicitSave);
  const email = ($('weeklyReportEmail')?.value || '').trim();
  const enabled = $('weeklyReportEnabled')?.checked === true;
  if (enabled && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    if ($('weeklyReportEnabled')) $('weeklyReportEnabled').checked = false;
    toast('Informe um e-mail válido antes de ativar o relatório.', true);
    return false;
  }

  const previous = weeklyReportSettings || weeklyReportDefaults();
  const previousEnabled = previous.enabled === true;
  const nowIso = new Date().toISOString();
  weeklyReportSettings = ensureWeeklyReportIdentity({
    ...previous,
    email,
    enabled,
    day: $('weeklyReportDay')?.value ?? '0',
    time: $('weeklyReportTime')?.value || '20:00',
    period: normalizeWeeklyReportPeriod($('weeklyReportPeriod')?.value),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo',
    createdAt: previous.createdAt || nowIso,
    updatedAt: nowIso,
    history: [...(previous.history || [])]
  });
  const s = weeklyReportSettings;
  const scheduleChanged = previous.email !== s.email || String(previous.day) !== String(s.day) ||
    previous.time !== s.time || normalizeWeeklyReportPeriod(previous.period) !== s.period;

  let activity = eventLabel || 'Configuração salva';
  if (previousEnabled !== enabled) activity = enabled ? 'Ativação solicitada' : 'Relatório desativado';
  s.history.unshift({ label: activity, at: nowIso });
  s.history = s.history.slice(0, 10);

  if (!saveWeeklyReportLocal()) {
    toast('Não foi possível salvar a configuração neste aparelho.', true);
    return false;
  }
  renderWeeklyReportSettings();

  /* Desligar apaga a cópia no serviço na hora. */
  if (!enabled && s.registered) {
    try {
      await disableWeeklyReportRemote();
      toast('Relatório desativado e cópia apagada no serviço.');
    } catch (error) {
      toast('Desativado neste aparelho, mas não consegui avisar o serviço: ' + error.message, true);
    }
    return true;
  }

  /* Registrar só no Salvar explícito: cada registro manda e-mail de
     confirmação novo e tem trava de 15 minutos por endereço. */
  if (explicitSave && enabled) {
    if (s.registered && !scheduleChanged && s.connectionState === 'verified') {
      scheduleWeeklyReportSync();
      toast('Relatório já conectado. Configuração salva.');
      return true;
    }
    try {
      const data = await registerWeeklyReport();
      toast(data && data.status === 'verified'
        ? 'Configuração salva. Seu e-mail já estava confirmado, sem precisar de novo link.'
        : 'Conectado. Enviamos um e-mail de confirmação — clique no link para ativar o relatório.');
    } catch (error) {
      s.connectionState = 'error';
      saveWeeklyReportLocal();
      renderWeeklyReportSettings();
      toast('Não conectou ao serviço de relatório: ' + error.message, true);
    }
    return true;
  }

  if (enabled && (!s.registered || scheduleChanged)) {
    toast('Configuração salva neste aparelho. Toque em Salvar configuração para conectar ao serviço.');
  } else if (!enabled) {
    toast('Relatório desativado neste aparelho.');
  }
  return true;
}

function initWeeklyReportSettings() {
  readWeeklyReportSettings();
  weeklyReportSettings = ensureWeeklyReportIdentity({
    ...weeklyReportSettings,
    period: normalizeWeeklyReportPeriod(weeklyReportSettings.period)
  });
  saveWeeklyReportLocal();
  renderWeeklyReportSettings();
  scheduleWeeklyReportSync();
  $('weeklyReportEmail')?.addEventListener('input', () => {
    weeklyReportEmailTouched = true;
    const hint = $('weeklyReportEmailHint');
    const googleEmail = googleAccountEmail();
    if (hint) hint.hidden = !(googleEmail && $('weeklyReportEmail').value.trim().toLowerCase() === googleEmail);
  });
  $('weeklyReportSave')?.addEventListener('click', () => void persistWeeklyReportSettings('Configuração salva', { explicitSave: true }));
  $('weeklyReportTest')?.addEventListener('click', () => void sendWeeklyReportTest());
  $('weeklyReportEnabled')?.addEventListener('change', () => void persistWeeklyReportSettings());
  ['weeklyReportEmail', 'weeklyReportDay', 'weeklyReportTime', 'weeklyReportPeriod'].forEach((id) => {
    $(id)?.addEventListener('change', () => void persistWeeklyReportSettings('Preferências atualizadas'));
  });
  $('weeklyReportRemove')?.addEventListener('click', async () => {
    if (!await appConfirm('Remover a configuração do relatório? A cópia dos lançamentos no serviço de e-mail será apagada e a configuração deste aparelho também.')) return;
    if (weeklyReportSettings.registered) {
      try {
        await disableWeeklyReportRemote();
      } catch (error) {
        toast('Não consegui apagar a cópia no serviço, então nada foi removido: ' + error.message, true);
        return;
      }
    }
    try {
      localStorage.removeItem(WEEKLY_REPORT_STORAGE_KEY);
    } catch (_) {}
    weeklyReportSettings = ensureWeeklyReportIdentity(weeklyReportDefaults());
    weeklyReportLastSyncHash = '';
    renderWeeklyReportSettings();
    toast('Configuração removida e cópia apagada no serviço.');
  });
}


/* Ajustes desktop (2.44.0): menu de seções fixo à esquerda com
   busca; abrir uma seção troca só o conteúdo da direita. No
   celular nada muda: os grupos seguem recolhidos ao tocar. */
function initDesktopSettingsNav(){
  const nav=document.querySelector('.set-desktop-nav');
  if(!nav)return;
  const mq=window.matchMedia('(min-width:960px)');
  const buttons=[...nav.querySelectorAll('[data-set-target]')];
  let current=buttons.find(b=>b.dataset.setTarget==='setGroup-personalizacao')||buttons[0];
  const apply=(btn,anchor)=>{
    current=btn;
    buttons.forEach(b=>b.classList.toggle('on',b===btn));
    document.querySelectorAll('#view-ajustes>.set-group').forEach(group=>{
      const panel=group.querySelector('.set-group-panel');
      const active=panel&&panel.id===btn.dataset.setTarget;
      group.classList.toggle('set-desktop-active',!!active);
      if(active&&mq.matches){panel.hidden=false;group.querySelector('.set-group-head')?.setAttribute('aria-expanded','true');}
    });
    document.querySelectorAll('#view-ajustes .set-row-anchor').forEach(row=>row.classList.remove('set-row-anchor'));
    if(anchor&&mq.matches){
      /* Sem rolar a página: rolar mexia a lateral junto. Só destaca a linha. */
      document.getElementById(anchor)?.closest('.set-row')?.classList.add('set-row-anchor');
    }
  };
  buttons.forEach(btn=>btn.addEventListener('click',()=>apply(btn,btn.dataset.setAnchor)));
  const search=$('setDesktopSearch');
  search?.addEventListener('input',()=>{
    const q=search.value.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
    let visible=0;
    buttons.forEach(btn=>{
      const panel=document.getElementById(btn.dataset.setTarget);
      const hay=(btn.textContent+' '+(panel?panel.textContent:'')).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
      const show=!q||hay.includes(q);
      btn.hidden=!show;if(show)visible++;
    });
    nav.querySelectorAll('.set-desktop-label').forEach(label=>{
      let el=label.nextElementSibling,any=false;
      while(el&&!el.classList.contains('set-desktop-label')){if(el.matches('[data-set-target]')&&!el.hidden)any=true;el=el.nextElementSibling;}
      label.hidden=!any;
    });
    if($('setDesktopEmpty'))$('setDesktopEmpty').hidden=visible>0;
  });
  search?.addEventListener('keydown',e=>{
    if(e.key!=='Enter')return;
    const first=buttons.find(b=>!b.hidden);
    if(first)apply(first,first.dataset.setAnchor);
  });
  const syncMode=()=>{if(mq.matches)apply(current);};
  mq.addEventListener?mq.addEventListener('change',syncMode):mq.addListener(syncMode);
  syncMode();
}

/* Rodapé da sidebar em loop calmo (2.44.0, só desktop): próxima
   conta, sincronização e pendentes da semana a cada ~6s, fade
   suave, pontinhos, pausa no hover, respeita reduzir movimento. */
let sideLoopSlides=[
  {label:'Próxima conta',title:'Nenhuma pendente',sub:'Tudo em dia neste mês',color:'#e8b64c'},
  {label:'Sincronização',title:'Funciona offline',sub:'Dados no aparelho',color:'#2fbf71'},
  {label:'Na semana',title:'Pendentes da semana',sub:'Nada vence nos próximos 7 dias',color:'#9DBEC7'}
];
let sideLoopIndex=0,sideLoopTimer=null,sideLoopHover=false;
function renderSideLoop(){
  const body=$('sideLoopBody');if(!body)return;
  const slide=sideLoopSlides[sideLoopIndex%sideLoopSlides.length];
  if($('sideLoopLabel'))$('sideLoopLabel').textContent=slide.label;
  if($('sideLoopTitle'))$('sideLoopTitle').textContent=slide.title;
  if($('sideLoopSub'))$('sideLoopSub').textContent=slide.sub;
  if($('sideLoopDot'))$('sideLoopDot').style.background=slide.color;
  document.querySelectorAll('.side-loop-dots i').forEach((dot,i)=>dot.classList.toggle('on',i===sideLoopIndex%sideLoopSlides.length));
}
function updateSideLoopSlides(nextBill,pendingExpenses){
  const syncText=($('syncTextSide')?.textContent||'Sincronizado').trim();
  const today=new Date();today.setHours(12,0,0,0);
  const limit=new Date(today);limit.setDate(limit.getDate()+6);
  const key=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
  const week=(pendingExpenses||[]).filter(item=>{const due=normalizeVenceEm(item.venceEm);return due&&due>=key(today)&&due<=key(limit);});
  const weekTotal=week.reduce((sum,item)=>sum+Number(item.valor||0),0);
  sideLoopSlides=[
    nextBill?{label:'Próxima conta',title:decodeCategory(nextBill.categoria).description||'Sem descrição',
      sub:(privacyMode?maskedMoney(nextBill.valor):money(nextBill.valor))+(normalizeVenceEm(nextBill.venceEm)?' · vence '+venceEmLabel(nextBill.venceEm):' · sem data'),color:'#e8b64c'}
      :{label:'Próxima conta',title:'Nenhuma pendente',sub:'Tudo em dia neste mês',color:'#e8b64c'},
    {label:'Sincronização',title:syncText,sub:/sincronizado/i.test(syncText)?'Tudo salvo na planilha':'Dados guardados no aparelho',color:/erro/i.test(syncText)?'#e0655a':'#2fbf71'},
    {label:'Na semana',title:'Pendentes da semana',sub:week.length?week.length+(week.length===1?' conta':' contas')+' · '+(privacyMode?maskedMoney(weekTotal):money(weekTotal)):'Nada vence nos próximos 7 dias',color:'#9DBEC7'}
  ];
  renderSideLoop();
}
function initSideLoop(){
  const box=$('sideLoop');if(!box||sideLoopTimer)return;
  box.addEventListener('mouseenter',()=>{sideLoopHover=true;});
  box.addEventListener('mouseleave',()=>{sideLoopHover=false;});
  renderSideLoop();
  sideLoopTimer=setInterval(()=>{
    if(sideLoopHover||document.hidden)return;
    if(!window.matchMedia('(min-width:960px)').matches)return;
    const reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches||document.documentElement.dataset.motion==='reduce';
    const body=$('sideLoopBody');
    if(reduce||!body){sideLoopIndex=(sideLoopIndex+1)%sideLoopSlides.length;renderSideLoop();return;}
    body.classList.add('fading');
    setTimeout(()=>{sideLoopIndex=(sideLoopIndex+1)%sideLoopSlides.length;renderSideLoop();body.classList.remove('fading');},460);
  },6000);
}

function initAppSettings() {
  initDesktopSettingsNav();
  initSideLoop();
  /* Ajustes recolhidos: cada grupo abre ao tocar no cabeçalho, igual ao filtro. */
  document.querySelectorAll('.set-group-head').forEach(head=>head.addEventListener('click',()=>{
    if(window.matchMedia('(min-width:960px)').matches)return; /* desktop: quem troca é o menu de seções */
    const panel=document.getElementById(head.getAttribute('aria-controls'));
    if(!panel)return;
    const open=head.getAttribute('aria-expanded')==='true';
    head.setAttribute('aria-expanded',String(!open));
    panel.hidden=open;
  }));
  readAppSettings();
  applyAppearance();
  applyScreenSettings();

  if ($('screenBoldSetting')) $('screenBoldSetting').checked = !!appSettings.screenBold;
  if ($('screenContrastSetting')) $('screenContrastSetting').checked = !!appSettings.screenContrast;
  if ($('screenMotionSetting')) $('screenMotionSetting').checked = !!appSettings.screenReduceMotion;

  /* Tamanho do app: aplica na hora, sem sair de Ajustes, e salva no aparelho. */
  document.querySelectorAll('[data-size-set]').forEach(b=>b.addEventListener('click', () => {
    appSettings.screenFont = b.dataset.sizeSet;
    appSettings.screenDensity = 'normal';
    applyScreenSettings();
    saveAppSettings();
  }));
  $('screenBoldSetting')?.addEventListener('change', () => {
    appSettings.screenBold = $('screenBoldSetting').checked;
    applyScreenSettings();
    saveAppSettings();
  });
  $('screenContrastSetting')?.addEventListener('change', () => {
    appSettings.screenContrast = $('screenContrastSetting').checked;
    applyScreenSettings();
    saveAppSettings();
  });
  $('screenMotionSetting')?.addEventListener('change', () => {
    appSettings.screenReduceMotion = $('screenMotionSetting').checked;
    applyScreenSettings();
    saveAppSettings();
  });

  if ($('appearanceSetting')) $('appearanceSetting').value = appSettings.appearance;
  if ($('privacyStartupSetting')) $('privacyStartupSetting').checked = !!appSettings.privacyStartup;
  if ($('pendingReminderSetting')) $('pendingReminderSetting').checked = appSettings.pendingReminder !== false;
  if ($('aboutAppVersion')) $('aboutAppVersion').textContent = 'v' + APP_PROFILE_VERSION;

  $('appearanceSetting')?.addEventListener('change', () => {
    appSettings.appearance = $('appearanceSetting').value;
    applyAppearance();
    saveAppSettings();
  });
  $('privacyStartupSetting')?.addEventListener('change', () => {
    appSettings.privacyStartup = $('privacyStartupSetting').checked;
    setPrivacyMode(appSettings.privacyStartup);
    saveAppSettings();
  });
  $('pendingReminderSetting')?.addEventListener('change', () => {
    appSettings.pendingReminder = $('pendingReminderSetting').checked;
    saveAppSettings();
  });
  $('exportCsvBtn')?.addEventListener('click', exportLoadedEntriesCsv);
  $('exportMonthPdfBtn')?.addEventListener('click', exportMonthPdf);
  $('backupJsonBtn')?.addEventListener('click', exportLoadedEntriesJson);
}

function initPrivacyMode(){
 let saved=false;
 try{saved=localStorage.getItem(PRIVACY_STORAGE_KEY)==='1'}catch(error){}
 if(appSettings.privacyStartup)saved=true;
 setPrivacyMode(saved,false);
}



const GOOGLE_OAUTH_CLIENT_ID='485834779228-hefgbjrm9ep37of97831c914rrdujj9d.apps.googleusercontent.com';
const GOOGLE_ACCOUNT_STORAGE_KEY='gastos_google_account_v1';
async function initGoogleAccount(){
 const signIn=$('googleSignInButton');if(!signIn)return;
 renderGoogleAccount(readGoogleAccount());
 try{
  await loadGoogleIdentityServices();
  window.google.accounts.id.initialize({client_id:GOOGLE_OAUTH_CLIENT_ID,auto_select:false,callback:(response)=>{
   try{
    const encoded=response.credential.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
    const payload=JSON.parse(decodeURIComponent(escape(atob(encoded))));
    const account={name:payload.name||'',email:payload.email||'',picture:payload.picture||''};
    if(!account.email)throw new Error('O Google não retornou o e-mail da conta.');
    localStorage.setItem(GOOGLE_ACCOUNT_STORAGE_KEY,JSON.stringify(account));renderGoogleAccount(account);
    weeklyReportEmailTouched=false;renderWeeklyReportSettings();
   }catch(error){$('googleAccountStatus').textContent='Não foi possível ler os dados retornados pelo Google.';console.error('Falha ao processar o retorno do login Google:',error)}
  }});
  window.google.accounts.id.renderButton(signIn,{type:'standard',theme:'outline',size:'large',text:'signin_with',shape:'rectangular',logo_alignment:'left',width:280});
 }catch(error){$('googleAccountStatus').textContent='Não foi possível carregar o login Google. Verifique sua conexão e tente novamente.';console.error(error)}
 $('googleAccountSignOut')?.addEventListener('click',()=>{
  try{localStorage.removeItem(GOOGLE_ACCOUNT_STORAGE_KEY)}catch(error){}
  prefsDriveToken=null;prefsDriveTokenExpiresAt=0;
  window.google?.accounts?.id?.disableAutoSelect();renderGoogleAccount(null);renderWeeklyReportSettings();
 });
 $('prefsBackupSave')?.addEventListener('click',()=>void savePreferencesBackup());
 $('prefsBackupRestore')?.addEventListener('click',()=>void restorePreferencesBackup());
 $('prefsBackupDelete')?.addEventListener('click',()=>void deletePreferencesBackup());
}

/* ===== Preferências na conta Google (ideia 3) =====
   Cópia explícita na pasta oculta do app no Drive (drive.appdata). O
   consentimento só aparece ao tocar em Salvar/Restaurar/Apagar; sem tocar,
   o login continua só identificação. Nunca vai URL da planilha, lançamento
   ou chave do relatório (lista branca em app/preferences-sync.js). */
const PREFS_BACKUP_META_KEY='md-prefs-backup-meta-v1';
const PREFS_RESERVE_KEY='md-prefs-reserve-v1';
let prefsDriveToken=null;
let prefsDriveTokenExpiresAt=0;
let prefsBackupBusy=false;

function prefsDeviceName(){
 const ua=navigator.userAgent||'';
 if(/iPhone/.test(ua))return 'iPhone';
 if(/iPad/.test(ua))return 'iPad';
 if(/Android/.test(ua))return 'Android';
 if(/Macintosh|Mac OS/.test(ua))return 'Mac';
 if(/Windows/.test(ua))return 'Windows';
 return 'este aparelho';
}
function formatPrefsBackupDate(iso){
 const date=new Date(iso||'');
 if(isNaN(date.getTime()))return '';
 const pad=n=>String(n).padStart(2,'0');
 return pad(date.getDate())+'/'+pad(date.getMonth()+1)+'/'+date.getFullYear()
  +' às '+pad(date.getHours())+':'+pad(date.getMinutes());
}
function readPrefsBackupMeta(){
 try{return JSON.parse(localStorage.getItem(PREFS_BACKUP_META_KEY)||'null')}catch(error){return null}
}
function renderPrefsBackupStatus(){
 const block=$('prefsBackupBlock');if(!block)return;
 const account=readGoogleAccount();
 block.hidden=!(account&&account.email);
 if(block.hidden)return;
 const meta=readPrefsBackupMeta();
 const status=$('prefsBackupStatus');
 if(meta&&meta.email===account.email&&formatPrefsBackupDate(meta.savedAt)){
  status.textContent='Cópia salva em '+formatPrefsBackupDate(meta.savedAt)+' · deste aparelho';
 }else{
  status.textContent='Nenhuma cópia salva deste aparelho ainda. Se já salvou de outro aparelho, toque em Restaurar.';
 }
}
function currentPreferencesState(){
 return window.MDPreferencesSync.sanitizePreferencesState({
  appSettings,
  attachmentFolder:typeof attachmentFolderChoice==='function'?attachmentFolderChoice():{mode:'month'},
  weeklyReport:weeklyReportSettings||{},
  categoryLearning:typeof learnedCategoryRules==='function'?learnedCategoryRules():[],
  customCategories:typeof customCategories==='function'?customCategories():[]
 });
}
function applyPreferencesState(state){
 const clean=window.MDPreferencesSync.sanitizePreferencesState(state);
 appSettings={...appSettings,...clean.appSettings};
 saveAppSettings();
 applyAppearance();
 applyScreenSettings();
 if($('appearanceSetting'))$('appearanceSetting').value=appSettings.appearance;
 if($('privacyStartupSetting'))$('privacyStartupSetting').checked=!!appSettings.privacyStartup;
 if($('pendingReminderSetting'))$('pendingReminderSetting').checked=appSettings.pendingReminder!==false;
 if($('screenBoldSetting'))$('screenBoldSetting').checked=!!appSettings.screenBold;
 if($('screenContrastSetting'))$('screenContrastSetting').checked=!!appSettings.screenContrast;
 if($('screenMotionSetting'))$('screenMotionSetting').checked=!!appSettings.screenReduceMotion;
 setPrivacyMode(appSettings.privacyStartup);
 if(typeof saveAttachmentFolderChoice==='function')saveAttachmentFolderChoice(clean.attachmentFolder);
 if(weeklyReportSettings){
  weeklyReportSettings={...weeklyReportSettings,...clean.weeklyReport};
  saveWeeklyReportLocal();
  renderWeeklyReportSettings();
 }
 /* null = cópia antiga sem o campo: não apaga o que este aparelho aprendeu. */
 if(clean.categoryLearning&&typeof saveLearnedCategoryRules==='function'){
  saveLearnedCategoryRules(clean.categoryLearning);
 }
 if(clean.customCategories&&typeof saveCustomCategories==='function'){
  saveCustomCategories(clean.customCategories);
  if(typeof renderCatSelect==='function')renderCatSelect();
 }
}
/* Token OAuth só no toque do botão. Fica só na memória, nunca salvo. */
async function prefsDriveAccessToken(){
 if(prefsDriveToken&&Date.now()<prefsDriveTokenExpiresAt-60000)return prefsDriveToken;
 await loadGoogleIdentityServices();
 if(!window.google?.accounts?.oauth2)throw new Error('o login Google não ficou disponível');
 const account=readGoogleAccount();
 return new Promise((resolve,reject)=>{
  const client=window.google.accounts.oauth2.initTokenClient({
   client_id:GOOGLE_OAUTH_CLIENT_ID,
   scope:window.MDPreferencesSync.DRIVE_SCOPE,
   hint:account?.email||undefined,
   callback:(response)=>{
    if(response&&response.access_token){
     prefsDriveToken=response.access_token;
     prefsDriveTokenExpiresAt=Date.now()+Number(response.expires_in||3600)*1000;
     resolve(prefsDriveToken);
    }else reject(new Error('o Google não liberou o acesso à pasta do app'));
   },
   error_callback:()=>reject(new Error('permissão não concedida; nada foi alterado'))
  });
  client.requestAccessToken({prompt:''});
 });
}
function prefsDriveClient(){
 return window.MDPreferencesSync.createDriveAppDataClient({getToken:prefsDriveAccessToken});
}
function setPrefsBackupBusy(busy,label){
 prefsBackupBusy=busy;
 ['prefsBackupSave','prefsBackupRestore','prefsBackupDelete'].forEach(id=>{
  const btn=$(id);if(btn)btn.disabled=busy;
 });
 const save=$('prefsBackupSave'),restore=$('prefsBackupRestore');
 if(save)save.textContent=busy&&label==='save'?'Salvando cópia…':'Salvar cópia';
 if(restore)restore.textContent=busy&&label==='restore'?'Buscando cópia…':'Restaurar';
}
function prefsBackupError(error,action){
 if(error&&error.status===401){prefsDriveToken=null;prefsDriveTokenExpiresAt=0;}
 toast('Não consegui '+action+': '+(error?.message||'erro desconhecido')+'. Suas preferências neste aparelho continuam como estavam.',true);
}
async function savePreferencesBackup(){
 if(prefsBackupBusy)return;
 const account=readGoogleAccount();
 if(!account?.email){toast('Conecte a conta Google primeiro.',true);return;}
 setPrefsBackupBusy(true,'save');
 try{
  const client=prefsDriveClient();
  const existing=await client.listBackups();
  if(existing.length){
   const previous=await client.downloadBackup(existing[0].id).catch(()=>null);
   const when=previous&&formatPrefsBackupDate(previous.savedAt);
   const message=when
    ?'Já existe uma cópia salva em '+when+(previous.deviceName?' ('+previous.deviceName+')':'')+'.\nTrocar pela cópia atual deste aparelho?'
    :'Já existe uma cópia na conta, mas não consegui ler a data dela.\nTrocar pela cópia atual deste aparelho?';
   if(!await appConfirm(message,'Salvar cópia'))return;
  }
  const backup=window.MDPreferencesSync.buildPreferencesBackup(currentPreferencesState(),{
   savedAt:new Date().toISOString(),appVersion:APP_VERSION,deviceName:prefsDeviceName()
  });
  await client.uploadBackup(backup,existing[0]?.id||null);
  /* Duplicatas antigas saem para a cópia ser uma só; falha aqui não desfaz o salvar. */
  for(const extra of existing.slice(1))await client.deleteBackup(extra.id).catch(()=>{});
  try{localStorage.setItem(PREFS_BACKUP_META_KEY,JSON.stringify({
   savedAt:backup.savedAt,deviceName:backup.deviceName,email:account.email
  }))}catch(error){}
  renderPrefsBackupStatus();
  toast('Cópia das preferências salva na sua conta Google.');
 }catch(error){prefsBackupError(error,'salvar a cópia');}
 finally{setPrefsBackupBusy(false);}
}
async function restorePreferencesBackup(){
 if(prefsBackupBusy)return;
 const account=readGoogleAccount();
 if(!account?.email){toast('Conecte a conta Google primeiro.',true);return;}
 setPrefsBackupBusy(true,'restore');
 try{
  const client=prefsDriveClient();
  const existing=await client.listBackups();
  if(!existing.length){toast('Nenhuma cópia de preferências nesta conta ainda. Toque em Salvar cópia para criar a primeira.');return;}
  const backup=await client.downloadBackup(existing[0].id);
  if(!backup){toast('A cópia na conta não pôde ser lida. Nada foi alterado neste aparelho.',true);return;}
  const current=currentPreferencesState();
  const changes=window.MDPreferencesSync.describePreferencesChanges(current,backup);
  const when=formatPrefsBackupDate(backup.savedAt);
  if(!changes.length){
   toast('A cópia'+(when?' de '+when:'')+' é igual às preferências atuais. Nada a restaurar.');
   return;
  }
  let message='Restaurar esta cópia?';
  if(when)message+='\nSalva em '+when+(backup.deviceName?' · '+backup.deviceName:'');
  message+='\n\n'+changes.join('\n');
  if(changes.some(change=>change.includes('relatório')||change.includes('Relatório'))){
   message+='\n\nO relatório só muda no serviço depois de Salvar configuração em Ajustes > Automação.';
  }
  if(!await appConfirm(message,'Restaurar'))return;
  /* Reserva local antes de aplicar: Desfazer volta exatamente ao que estava. */
  try{localStorage.setItem(PREFS_RESERVE_KEY,JSON.stringify(current))}catch(error){}
  applyPreferencesState(backup.preferences);
  try{localStorage.setItem(PREFS_BACKUP_META_KEY,JSON.stringify({
   savedAt:backup.savedAt,deviceName:backup.deviceName,email:account.email
  }))}catch(error){}
  renderPrefsBackupStatus();
  toastUndo('Preferências restauradas da conta Google.',()=>{
   let reserve=null;
   try{reserve=JSON.parse(localStorage.getItem(PREFS_RESERVE_KEY)||'null')}catch(error){}
   if(reserve){
    applyPreferencesState(reserve);
    try{localStorage.removeItem(PREFS_RESERVE_KEY)}catch(error){}
    toast('Restauração desfeita. Preferências anteriores de volta.');
   }
  });
 }catch(error){prefsBackupError(error,'restaurar a cópia');}
 finally{setPrefsBackupBusy(false);}
}
async function deletePreferencesBackup(){
 if(prefsBackupBusy)return;
 const account=readGoogleAccount();
 if(!account?.email){toast('Conecte a conta Google primeiro.',true);return;}
 if(!await appConfirm('Apagar a cópia das preferências da conta Google?\nAs preferências deste aparelho não mudam.','Apagar cópia'))return;
 setPrefsBackupBusy(true,'delete');
 try{
  const client=prefsDriveClient();
  const existing=await client.listBackups();
  if(!existing.length){toast('Nenhuma cópia de preferências nesta conta.');return;}
  for(const file of existing)await client.deleteBackup(file.id);
  try{localStorage.removeItem(PREFS_BACKUP_META_KEY)}catch(error){}
  renderPrefsBackupStatus();
  toast('Cópia apagada da conta. Este aparelho continua como estava.');
 }catch(error){prefsBackupError(error,'apagar a cópia');}
 finally{setPrefsBackupBusy(false);}
}


/* Controles de voz, ícones e formatação da interface. */
let activeVoiceRecognition=null;
function startVoiceEntry(){
 const SpeechRecognition=window.SpeechRecognition||window.webkitSpeechRecognition;
 if(!SpeechRecognition){toast('O reconhecimento de voz não está disponível neste navegador. Use a digitação normalmente.',true);return;}
 if(activeVoiceRecognition){try{activeVoiceRecognition.abort();}catch(error){}activeVoiceRecognition=null;}
 const recognition=new SpeechRecognition();
 activeVoiceRecognition=recognition;
 recognition.lang='pt-BR';recognition.continuous=false;recognition.interimResults=true;
 let finalTranscript='',receivedResult=false,recognitionCompleted=false;
 toast('Ouvindo… diga o lançamento em uma frase. Não é necessário abrir o teclado.');
 recognition.onresult=event=>{
  if(recognitionCompleted)return;
  let interim='';
  for(let i=event.resultIndex;i<event.results.length;i++){
   const part=String(event.results[i][0]?.transcript||'').trim();
   if(event.results[i].isFinal)finalTranscript+=' '+part;else interim+=' '+part;
  }
  const transcript=(finalTranscript||interim).trim();
  if(transcript)toast('Entendi: '+transcript.slice(0,90)+(transcript.length>90?'…':''));
  if(finalTranscript.trim()){
   recognitionCompleted=true;receivedResult=true;activeVoiceRecognition=null;
   try{recognition.stop();}catch(error){}
   fillEntryFromSpeech(finalTranscript.trim());
  }
 };
 recognition.onerror=event=>{
  activeVoiceRecognition=null;
  const messages={'not-allowed':'Permita o acesso ao microfone nas configurações do navegador.','service-not-allowed':'O serviço de reconhecimento de voz não está disponível.','no-speech':'Não detectei fala. Tente novamente.','network':'Falha de conexão no serviço de reconhecimento de voz.'};
  toast(messages[event.error]||'Não foi possível reconhecer a fala. Tente novamente.',true);
 };
 recognition.onend=()=>{if(activeVoiceRecognition===recognition)activeVoiceRecognition=null;if(!receivedResult&&!finalTranscript.trim())toast('Não consegui reconhecer a fala. Tente novamente.',true);};
 try{recognition.start();}catch(error){activeVoiceRecognition=null;toast('Não foi possível iniciar o reconhecimento. Verifique a permissão do microfone.',true);}
}
function fillEntryFromSpeech(transcript){
 const original=transcript.trim();
 const normalized=original.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const income=/\b(recebi|recebimento|entrada|salario|ganhei|caiu na conta|me pagaram)\b/.test(normalized);
 const paid=/\b(paguei|pago|paga|pagas|quitado|quitada|ja paguei)\b/.test(normalized);
 const received=/\b(recebi|recebido|recebida|ganhei|caiu na conta|me pagaram)\b/.test(normalized);
 const fixed=/\b(fixa|fixo|mensal|todo mes)\b/.test(normalized);
 const variable=/\b(variavel|eventual|avulsa|avulso)\b/.test(normalized);
 const amountMatch=normalized.match(/(?:r\$\s*)?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:,\d{1,2})?)\s*(?:reais?)?/);
 const categoryMap=[['supermercado','Mercado'],['mercado','Mercado'],['alimentacao','Alimentacao'],['comida','Alimentacao'],['combustivel','Combustivel'],['gasolina','Combustivel'],['moradia','Moradia'],['aluguel','Moradia'],['saude','Saude'],['medico','Saude'],['transporte','Transporte'],['uber','Transporte'],['educacao','Educacao'],['escola','Educacao'],['lazer','Lazer'],['compras','Compras'],['streaming','Streaming'],['assinatura','Assinaturas'],['imposto','Impostos'],['servico','Servicos']];
 const categoryMatch=income?null:categoryMap.find(([word])=>new RegExp('\\b'+word+'\\b').test(normalized));
 const category=categoryMatch?categoryMatch[1]:'';
 openSheet(null,income?'Entrada':'Gasto');
 if(amountMatch)$('amount').value=formatAmountField(amountMatch[1]);
 if(category){$('expenseCategory').value=category;categoryManuallySelected=true;}
 $('paidOnCreate').checked=paid||received;
 if(!income){
  if(fixed)setNature('Fixa');else if(variable)setNature('Variável');
  else if(['Mercado','Alimentacao','Combustivel','Compras','Lazer','Transporte'].includes(category))setNature('Variável');
 }
 let description=original
  .replace(/^\s*(?:despesa|gasto|conta|entrada|recebi|recebimento|ganhei|paguei|pagamento)\s*(?:de|do|da)?\s*/i,'')
  .replace(/(?:r\$\s*)?\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?\s*(?:reais?)?/i,'')
  .replace(/\b(?:categoria|na categoria)\s+[\wÀ-ÿ ]+/i,'')
  .replace(/\b(?:pago|paga|pagas|paguei|pagar|recebido|recebida|no pix|via pix|no credito|no debito|em dinheiro|no cartao|no cartão|cartao|cartão|ontem|hoje|fixa|fixo|variavel|variável|mensal)\b/ig,'')
  .replace(/[,.]+/g,' ').replace(/\s+/g,' ').trim();
 if(category){categoryMap.filter(([,value])=>value===category).forEach(([word])=>{description=description.replace(new RegExp('\\b'+word+'\\b','ig'),'').trim();});}
 if(!description&&category)description=category;
 if(description)$('description').value=description.slice(0,90);
 if(!income&&typeof updateCategorySuggestion==='function')updateCategorySuggestion();
 if(!amountMatch)toast('Reconheci a descrição, mas não identifiquei o valor. Confira os campos.',true);
 else toast('Lançamento interpretado. Confira os campos antes de salvar.');
}

document.querySelectorAll('#goTransactions, #mobile-goTransactions').forEach(button=>button.addEventListener('click',()=>switchView('transactions')));

document.querySelectorAll('.new-entry').forEach(btn=>{
 btn.addEventListener('click',()=>openSheet(null));
});
document.querySelectorAll('.new-income').forEach(btn=>{
 btn.addEventListener('click',()=>openSheet(null,'Entrada'));
});

document.querySelectorAll('.prev').forEach(btn=>{
 btn.addEventListener('click',()=>shiftMonth(-1));
});
document.querySelectorAll('.next').forEach(btn=>{
 btn.addEventListener('click',()=>shiftMonth(1));
});

/* FORMULÁRIO */
/* Classificação automática: prioriza descrições já cadastradas e depois palavras-chave. */

const CATEGORY_ICON_SVG={
 'play-circle':'<circle cx="12" cy="12" r="10"/><path d="m10 8 6 4-6 4V8Z"/>',
 fuel:'<path d="M3 22V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v17"/><path d="M3 10h12M7 7h4M15 8h2l3 3v7a2 2 0 0 0 4 0v-6l-2-2"/><path d="M7 22v-5h4v5"/>',
 'shopping-cart':'<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6"/>',
 utensils:'<path d="M3 2v7a4 4 0 0 0 4 4h1V2M6 2v20M18 2v20M18 2a4 4 0 0 0-4 4v4h8V6a4 4 0 0 0-4-4Z"/>',
 house:'<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-6v-7h-4v7H4a1 1 0 0 1-1-1V10Z"/>',
 'heart-pulse':'<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"/><path d="M3 12h4l2-3 3 6 2-3h7"/>',
 'car-front':'<path d="m5 17-1 3v2h16v-2l-1-3M5 17l2-8h10l2 8M5 17h14M7 13h.01M17 13h.01M8 21v1M16 21v1"/>',
 'graduation-cap':'<path d="m2 10 10-5 10 5-10 5-10-5Z"/><path d="M6 12v5c4 3 8 3 12 0v-5M22 10v6"/>',
 ticket:'<path d="M2 9a3 3 0 0 0 0 6v4h20v-4a3 3 0 0 1 0-6V5H2v4Z"/><path d="M13 5v2m0 4v2m0 4v2"/>',
 'shopping-bag':'<path d="M5 8h14l1 13H4L5 8Z"/><path d="M9 8a3 3 0 0 1 6 0"/>',
 'receipt-text':'<path d="M4 2v20l4-2 4 2 4-2 4 2V2l-4 2-4-2-4 2-4-2Z"/><path d="M8 9h8M8 13h8M8 17h4"/>',
 smartphone:'<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M11 18h2"/>',
 landmark:'<path d="m3 10 9-7 9 7M4 10h16M5 10v9m5-9v9m4-9v9m5-9v9M3 21h18"/>',
 package:'<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="M3 8v9l9 5 9-5V8M12 13v9"/>',
 'arrow-up-circle':'<circle cx="12" cy="12" r="10"/><path d="M12 16V8m-4 4 4-4 4 4"/>'
};
function categoryIconMarkup(category,isIncome=false){
 const meta=isIncome?{icon:'arrow-up-circle',color:'income'}:(EXPENSE_CATEGORY_META[category]||EXPENSE_CATEGORY_META.Outros);
 const path=CATEGORY_ICON_SVG[meta.icon]||CATEGORY_ICON_SVG.package;
 return '<span class="category-icon cat-'+meta.color+'" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+path+'</svg></span>';
}


/* Inicialização dos eventos de tela, formulário, filtros e conexão. */

function downloadSettingsFile(content, type, filename) {
  const blob = new Blob(['\ufeff' + content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function exportMonthPdf() {
  const monthEntries = entries.filter((item) => item.mes === month);
  const reportMonth = monthLabel(month);
  const expenseList = monthEntries.filter((item) => item.tipo !== 'Entrada');
  const incomeList = monthEntries.filter((item) => item.tipo === 'Entrada');
  const pendingList = expenseList.filter((item) => !item.pago);
  const totals = {
    income: sum(incomeList),
    expenses: sum(expenseList),
    pending: sum(pendingList),
    paidExpenses: sum(expenseList.filter((item) => item.pago)),
    paidIncome: sum(incomeList.filter((item) => item.pago)),
    pendingIncome: sum(incomeList.filter((item) => !item.pago))
  };
  totals.balance = totals.income - totals.expenses;

  const byDescription = (a, b) =>
    decodeCategory(a.categoria).description.localeCompare(decodeCategory(b.categoria).description, 'pt-BR');
  const categoryOf = (item, info) =>
    item.tipo === 'Entrada'
      ? 'Entrada'
      : item.categoriaDespesa || info.category || inferExpenseCategory(info.description) || 'Sem categoria';
  const rowOf = (item) => {
    const info = decodeCategory(item.categoria);
    const isIncome = item.tipo === 'Entrada';
    return {
      id: String(item.id),
      description: info.description || 'Sem descrição',
      meta: [categoryOf(item, info), info.nature, item.pessoa, item._virtual ? 'programada' : '',
        normalizeVenceEm(item.venceEm) ? 'Vence ' + venceEmLabel(item.venceEm) + '/' + normalizeVenceEm(item.venceEm).slice(0, 4) : '']
        .filter(Boolean)
        .join(' · '),
      status: item.pago ? (isIncome ? 'Recebida' : 'Paga') : isIncome ? 'A receber' : 'Pendente',
      paid: !!item.pago,
      positive: isIncome,
      important: !!info.important,
      amount: Math.abs(Number(item.valor) || 0)
    };
  };

  toast('Preparando o PDF do mês…');

  /* Mês anterior (comparação) e comprovantes em paralelo: são duas
     chamadas independentes ao servidor, não precisa esperar uma para
     pedir a outra. O mês anterior reaproveita o histórico já carregado
     para a Visão geral; só busca se ainda não tiver. Se falhar, o
     relatório sai sem a comparação. */
  const prevMonth = monthOffset(month, -1);
  const prevRowsPromise = (async () => {
    if (typeof analyticsHistory !== 'undefined' && analyticsHistory.has(prevMonth)) {
      return analyticsHistory.get(prevMonth);
    }
    try {
      const loaded = await fetchMonthsMap([prevMonth]);
      return loaded.get(prevMonth) || null;
    } catch (_) { return null; }
  })();
  const documentsPromise = (async () => {
    try { return await backendAction({ action: 'listMonthDocuments', month }); }
    catch (_) { return null; }
  })();
  const [prevRows, documentsResult] = await Promise.all([prevRowsPromise, documentsPromise]);

  let comparison = null;
  if (Array.isArray(prevRows) && prevRows.length) {
    const prevIncome = sum(prevRows.filter((item) => item.tipo === 'Entrada'));
    const prevExpenses = sum(prevRows.filter((item) => item.tipo !== 'Entrada'));
    comparison = [
      { label: 'Entradas', current: totals.income, previous: prevIncome },
      { label: 'Despesas', current: totals.expenses, previous: prevExpenses },
      { label: 'Saldo do mês', current: totals.balance, previous: prevIncome - prevExpenses }
    ];
  }

  /* Comprovantes do mês (backend novo); sem ele, a seção avisa no PDF. */
  let documents = null;
  {
    const result = documentsResult;
    if (result && result.ok && result.data && Array.isArray(result.data.documents)) {
      const descriptionById = new Map(monthEntries.map((item) => [String(item.id), rowOf(item).description]));
      documents = result.data.documents
        .filter((doc) => doc.entryId)
        .map((doc) => ({
          name: doc.name || 'comprovante',
          entryDescription: descriptionById.get(String(doc.entryId)) || '',
          folderPath: doc.folderPath || '',
          url: doc.url || '',
          _entryId: String(doc.entryId)
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    }
  }

  const categoryTotals = new Map();
  expenseList.forEach((item) => {
    const name = categoryOf(item, decodeCategory(item.categoria));
    categoryTotals.set(name, (categoryTotals.get(name) || 0) + Math.abs(Number(item.valor) || 0));
  });
  const categories = [...categoryTotals.entries()]
    .map(([name, total]) => ({
      name: typeof catDisplay === 'function' ? catDisplay(name) : name,
      total,
      percent: totals.expenses ? (total / totals.expenses) * 100 : 0
    }))
    .sort((a, b) => b.total - a.total);

  const summary =
    (totals.balance >= 0
      ? 'Sobrou ' + money(totals.balance) + ' em ' + reportMonth.toLowerCase() + '.'
      : 'Faltou ' + money(Math.abs(totals.balance)) + ' em ' + reportMonth.toLowerCase() + '.') +
    (pendingList.length
      ? ' Ainda falta pagar ' + money(totals.pending) + ' em ' + pendingList.length +
        (pendingList.length === 1 ? ' conta.' : ' contas.')
      : ' Nada falta pagar.');

  const generatedAt = new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  const monthSlugs = ['janeiro','fevereiro','marco','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
  const fileName = 'meu-dinheiro-relatorio-' + monthSlugs[Number(month.slice(5, 7)) - 1] + '-' + month.slice(0, 4) + '.pdf';

  let pdfBytes;
  try {
    pdfBytes = MD_REPORT_PDF.buildMonthReportPdf({
      monthLabel: reportMonth,
      prevMonthLabel: monthLabel(prevMonth),
      generatedAt,
      summary,
      totals,
      counts: { income: incomeList.length, expenses: expenseList.length, pending: pendingList.length },
      comparison,
      pending: pendingList.slice().sort((a, b) => Math.abs(b.valor) - Math.abs(a.valor)).map(rowOf),
      categories,
      top5: expenseList.slice().sort((a, b) => Math.abs(b.valor) - Math.abs(a.valor)).slice(0, 5).map(rowOf),
      expenses: expenseList.slice().sort(byDescription).map(rowOf),
      incomes: incomeList.slice().sort(byDescription).map(rowOf),
      documents,
      checklist:
        documents == null
          ? null
          : expenseList
              .filter((item) => item.pago && !item._virtual)
              .filter((item) => !documents.some((doc) => doc._entryId === String(item.id)))
              .sort(byDescription)
              .map(rowOf)
    });
  } catch (error) {
    toast('Não foi possível gerar o PDF do mês.', true);
    return;
  }

  const blob = new Blob([pdfBytes], { type: 'application/pdf' });
  showReportPdfActions(blob, fileName, reportMonth);
}

/* Baixar / Compartilhar / Abrir o PDF já gerado no aparelho. */
function showReportPdfActions(blob, fileName, reportMonth) {
  document.querySelectorAll('.report-pdf-overlay').forEach((el) => el.remove());
  const url = URL.createObjectURL(blob);
  const overlay = document.createElement('div');
  overlay.className = 'report-pdf-overlay';
  overlay.innerHTML =
    '<div class="report-pdf-card" role="dialog" aria-label="PDF do mês">' +
    '<strong>PDF de ' + safe(reportMonth.toLowerCase()) + ' pronto</strong>' +
    '<p>Texto selecionável, gerado no aparelho, sem precisar de internet.</p>' +
    '<div class="report-pdf-buttons">' +
    '<button type="button" data-act="share">Compartilhar</button>' +
    '<button type="button" data-act="download">Baixar PDF</button>' +
    '<button type="button" data-act="open">Abrir</button>' +
    '<button type="button" data-act="close">Fechar</button>' +
    '</div></div>';
  const close = () => {
    overlay.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };
  overlay.addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-act]');
    if (!button) {
      if (event.target === overlay) close();
      return;
    }
    const act = button.dataset.act;
    if (act === 'close') close();
    else if (act === 'open') window.open(url, '_blank');
    else if (act === 'download') {
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
    } else if (act === 'share') {
      const file = new File([blob], fileName, { type: 'application/pdf' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: 'Meu Dinheiro · ' + reportMonth });
        } catch (_) {}
      } else {
        toast('Compartilhar não está disponível aqui; use Baixar PDF.', true);
      }
    }
  });
  document.body.appendChild(overlay);
}
function exportLoadedEntriesCsv() {
  const exportEntries = typeof stripVirtualEntries === 'function' ? stripVirtualEntries(entries) : entries;
  if (!exportEntries.length) {
    toast('Não há lançamentos carregados para exportar.', true);
    return;
  }
  const fields = ['id', 'mes', 'pessoa', 'tipo', 'categoria', 'categoriaDespesa', 'valor', 'pago'];
  const quote = (value) => '"' + String(value ?? '').replace(/"/g, '""') + '"';
  const csv = [
    fields.join(';'),
    ...exportEntries.map((row) =>
      fields
        .map((key) =>
          quote(
            key === 'valor'
              ? Number(row[key] || 0).toFixed(2).replace('.', ',')
              : key === 'pago'
                ? row[key]
                  ? 'Sim'
                  : 'Não'
                : row[key]
          )
        )
        .join(';')
    )
  ].join('\r\n');
  downloadSettingsFile(csv, 'text/csv;charset=utf-8', 'meu-dinheiro-lancamentos.csv');
  toast('Arquivo CSV preparado');
}
function exportLoadedEntriesJson() {
  const exportEntries = typeof stripVirtualEntries === 'function' ? stripVirtualEntries(entries) : entries;
  if (!exportEntries.length) {
    toast('Não há lançamentos carregados para salvar.', true);
    return;
  }
  const data = {
    app: 'Meu Dinheiro',
    version: APP_VERSION,
    exportedAt: new Date().toISOString(),
    month,
    entries: exportEntries
  };
  downloadSettingsFile(JSON.stringify(data, null, 2), 'application/json;charset=utf-8', 'meu-dinheiro-backup.json');
  toast('Backup JSON preparado');
}


/* Estado de filtros e meta do painel, associados à interface. */
let amountFilter = 0;
function visible(list){
 return filterEntriesByCriteria(list,{
  query:$('listSearch')?.value||'',filter,detailFilter,importantFilter,amountFilter,
  selectedCategoryFilters,decodeCategory,inferExpenseCategory,money,searchText
 });
}

let incomeFilter='all';
function visibleIncome(list){
 return filterIncomeEntriesByCriteria(list,{
  query:$('incomeSearch')?.value||'',filter:incomeFilter,decodeCategory,money,searchText
 });
}


async function saveOverviewBudget(){
 const target=Number($('budgetInput').value);
 if(!(target>0)){
  toast('Informe uma meta maior que zero.',true);
  $('budgetInput').focus();
  return;
 }
 saveMonthlyBudgetLocal(month,target);
 render();
 toast('Meta salva neste aparelho');
}




window.isEntrySheetOpen=()=>!$('overlay').hidden;


/* Feedback e ponte de eventos exclusivos do mobile. */
function setStatus(t,ok){
 const syncing=/atualizando|sincronizando/i.test(t);
 $('statusText').textContent=ok?'Conectada':t;
 $('headerDateText').textContent=new Date().toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
 $('status').className='status'+(ok?'':' off')+(syncing?' syncing':'');
 if(syncing)$('headerLastSyncText').textContent='Sincronizando...';
 if($('sidebarStatusText'))$('sidebarStatusText').textContent=t;
 if($('sidebarStatusDot'))$('sidebarStatusDot').className='sidebar-status-dot'+(ok?'':' off');
}

function setLastSyncLabel(text,headerText=text){
 if($('lastSyncText'))$('lastSyncText').textContent=text;
 if($('headerLastSyncText'))$('headerLastSyncText').textContent=headerText;
}

function message(id,t,err=false){
 if(!$(id))return;
 $(id).textContent=t;
 $(id).className='msg'+(err?' error':'');
}

let tt;
let summaryToastTimer;
function toast(t,err=false,action=null){
 const el=$('toast');
 el.replaceChildren();
 const icon=document.createElement('span');
 icon.className='toast-icon';
 icon.setAttribute('aria-hidden','true');
 const text=document.createElement('span');
 text.className='toast-message';
 text.textContent=t;
 el.append(icon,text);
 if(action&&action.label&&typeof action.onClick==='function'){
  const btn=document.createElement('button');
  btn.type='button';btn.className='toast-action';btn.textContent=action.label;
  btn.addEventListener('click',()=>{clearTimeout(tt);el.className='toast';void action.onClick();});
  el.appendChild(btn);
  const bar=document.createElement('span');
  bar.className='toast-progress';bar.setAttribute('aria-hidden','true');
  bar.style.animationDuration=(action.timeout||5000)+'ms';
  el.appendChild(bar);
 }
 el.className='toast show'+(err?' error':'')+(action?' has-action':'');
 clearTimeout(tt);
 tt=setTimeout(()=>{el.className='toast'},action?.timeout||(err?7000:3600));
}
function toastUndo(message,onUndo,timeout=window.MDGlobalTools?window.MDGlobalTools.UNDO_MS:5000){toast(message,false,{label:'Desfazer',onClick:onUndo,timeout});}


let appDialogResolver=null;
function showAppDialog(message,confirmMode=false,acceptLabel=''){
 const overlay=$('appDialogOverlay');
 const title=$('appDialogTitle');
 const content=$('appDialogMessage');
 const actions=$('appDialogActions');
 if(appDialogResolver)appDialogResolver(false);
 title.textContent=confirmMode?'Confirmação':'Aviso';
 content.textContent=String(message??'').replace(/\\n/g,'\n');
 actions.replaceChildren();
 return new Promise(resolve=>{
  appDialogResolver=resolve;
  const finish=value=>{
   if(!appDialogResolver)return;
   const done=appDialogResolver;
   appDialogResolver=null;
   overlay.classList.remove('open','pix-confirmation');
   setTimeout(()=>{overlay.hidden=true},180);
   done(value);
  };
  if(confirmMode){
   const cancel=document.createElement('button');
   cancel.type='button';cancel.className='app-dialog-cancel';cancel.textContent='Cancelar';
   cancel.addEventListener('click',()=>finish(false));
   actions.appendChild(cancel);
  }
  const accept=document.createElement('button');
  accept.type='button';accept.className='app-dialog-accept';
  accept.textContent=acceptLabel||(confirmMode?'OK':'Entendi');
  accept.addEventListener('click',()=>finish(true));
  actions.appendChild(accept);
  overlay.hidden=false;
  requestAnimationFrame(()=>overlay.classList.add('open'));
  accept.focus();
 });
}
function appAlert(message){return showAppDialog(message,false)}
function appConfirm(message,acceptLabel=''){return showAppDialog(message,true,acceptLabel)}
$('appDialogOverlay').addEventListener('click',event=>{
 if(event.target===$('appDialogOverlay')){
  const confirmMode=$('appDialogActions').children.length>1;
  if(appDialogResolver){const done=appDialogResolver;appDialogResolver=null;$('appDialogOverlay').classList.remove('open');setTimeout(()=>$('appDialogOverlay').hidden=true,180);done(!confirmMode);}
 }
});
document.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&!$('appDialogOverlay').hidden&&appDialogResolver){
  const confirmMode=$('appDialogActions').children.length>1;
  const done=appDialogResolver;appDialogResolver=null;$('appDialogOverlay').classList.remove('open');setTimeout(()=>$('appDialogOverlay').hidden=true,180);done(!confirmMode);
 }
});


/* ===== Shell único: navegação, render e bindings (visual da prévia) ===== */
let activeView='inicio';
let chipFilter='all';
let incomeChipFilter='all';
let appUpdatePending=null, appUpdateCheckRunning=false, appUpdateDismissedVersion='';
const VIEW_TITLES={inicio:'Visão geral',lancamentos:'Despesas',entradas:'Entradas',busca:'Buscar',vencimentos:'Vencimentos',ajustes:'Ajustes',overview:'Visão geral',transactions:'Despesas',income:'Entradas',connection:'Ajustes',settings:'Ajustes'};
function normView(name){return {overview:'inicio',transactions:'lancamentos',income:'entradas',connection:'ajustes',settings:'ajustes'}[name]||name;}

/* Dica do arrasto: ao entrar em Despesas, a primeira despesa dá
   uma leve arrastada sozinha, uma vez só, pra ensinar o gesto.
   Respeita reduzir movimento (do aparelho e do ajuste do app). */
function maybeSwipeHint(){
  try{
    if(localStorage.getItem('md-swipe-hint-done'))return;
    if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    if(document.documentElement.dataset.motion==='reduce')return;
    if(!window.matchMedia('(max-width:959px)').matches)return;
    setTimeout(()=>{
      const row=document.querySelector('#fullList .tx');
      if(!row||activeView!=='lancamentos')return;
      localStorage.setItem('md-swipe-hint-done','1');
      row.classList.add('swipe-hint');
      setTimeout(()=>row.classList.remove('swipe-hint'),1100);
    },400);
  }catch(_){/* sem dica, sem problema */}
}
function switchView(name){
  activeView=normView(name);
  document.querySelectorAll('.view').forEach(v=>v.classList.toggle('active',v.id==='view-'+activeView));
  document.querySelectorAll('[data-nav]').forEach(b=>b.classList.toggle('active',b.dataset.nav===activeView));
  const sub=$('topSubtitle'); if(sub)sub.textContent=VIEW_TITLES[activeView]||'';
  window.scrollTo(0,0);
  if(activeView!=='lancamentos')exitBulkSelection();
  if(activeView==='lancamentos')maybeSwipeHint();
  if(activeView==='vencimentos')void renderCalendar();
  if(activeView==='busca'&&($('globalSearchInput')?.value||'').trim().length>=2)void renderGlobalSearch();
}
function setStatus(t,ok){
  const desc=$('lastSyncText'); if(desc&&ok)desc.textContent=t;
  if(typeof setSyncSignal==='function'){
    if(/sincronizando|salvando|carregando|atualizando/i.test(t))setSyncSignal('syncing','Sincronizando…');
    else if(!ok&&/offline|aguardando/i.test(t))setSyncSignal('pending','Pendente');
    else if(!ok)setSyncSignal('error','Erro ao sincronizar');
    else if(typeof refreshSyncSignal==='function')void refreshSyncSignal();
    else setSyncSignal('synced','Sincronizado');
  }
}
function setLastSyncLabel(text,headerText=text){
  if($('lastSyncText'))$('lastSyncText').textContent='Última sincronização: '+text;
  if(typeof refreshSyncSignal==='function')void refreshSyncSignal();
}
function message(id,t,err=false){const el=$(id);if(!el)return;el.textContent=t;el.style.color=err?'var(--red)':'';}
function showBanner(t,cfg){
  const b=$('appBanner'); if(!b)return;
  b.classList.toggle('show',!!t);
  $('appBannerText').textContent=t||'';
  $('appBannerBtn').hidden=!cfg;
}
function setPrivacyMode(hidden,persist=true){
  privacyMode=!!hidden;
  document.body.classList.toggle('privacy-mode',privacyMode);
  document.querySelectorAll('.eye-toggle').forEach(btn=>{
    btn.setAttribute('aria-pressed',String(privacyMode));
    btn.setAttribute('aria-label',privacyMode?'Mostrar saldos':'Ocultar saldos');
  });
  applyHiddenValues();
  if(typeof updateDetailSummaries==='function')updateDetailSummaries();
  if(persist){try{localStorage.setItem(PRIVACY_STORAGE_KEY,privacyMode?'1':'0');}catch(_){}}
}
function applyHiddenValues(){
  document.querySelectorAll('.money').forEach(el=>{
    const v=el.getAttribute('data-v'); if(v===null)return;
    const v2=el.getAttribute('data-v2');
    el.textContent=v2!==null
      ? (privacyMode?maskedMoney(Number(v))+' de '+maskedMoney(Number(v2)):money(Number(v))+' de '+money(Number(v2)))
      : (privacyMode?maskedMoney(Number(v)):(el.getAttribute('data-prefix')||'')+money(Number(v)));
  });
}
function setMoney(el,v,prefix){if(!el)return;el.setAttribute('data-v',v);if(prefix)el.setAttribute('data-prefix',prefix);else el.removeAttribute('data-prefix');el.textContent=privacyMode?maskedMoney(v):(prefix||'')+money(v);}
function initPrivacyMode(){
  let saved=false; try{saved=localStorage.getItem(PRIVACY_STORAGE_KEY)==='1';}catch(_){}
  if(appSettings.privacyStartup)saved=true;
  setPrivacyMode(saved,false);
}
function showPendingReminder(){
  if(!appSettings.pendingReminder)return;
  const totals=calculateMonthlyTotals(entries.filter(x=>x.mes===month));
  if(!totals.pendingExpenses.length&&!totals.pendingIncomes.length)return;
  const banner=$('pendingBanner'); if(!banner)return;
  $('pendingBannerText').textContent='Você tem '+totals.pendingExpenses.length+' despesa(s) pendente(s)'+(privacyMode?'':' somando '+money(totals.pendingExpenseTotal))+' em '+monthLabel(month)+'.';
  banner.classList.add('show');
}
function catLabel(item){
  const info=decodeCategory(item.categoria);
  if(item.tipo==='Entrada')return 'Entrada';
  return item.categoriaDespesa||info.category||inferExpenseCategory(info.description)||'Sem categoria';
}
function catDisplay(name){return (EXPENSE_CATEGORY_META[name]&&EXPENSE_CATEGORY_META[name].label)||name;}
/* Ordem padrão das listas: mais recente primeiro. O lançamento não guarda
   data de criação, então a recência é a posição na lista carregada: a
   planilha devolve as linhas na ordem em que foram gravadas (nova entra no
   fim) e lançamento novo também entra no fim de `entries` — inverter a
   posição põe o último adicionado no topo. Ocorrência desenhada de
   programação não foi adicionada agora: fica depois dos lançamentos reais. */
function sortedEntries(list){
  const pos=new Map();
  (typeof entries!=='undefined'&&Array.isArray(entries)?entries:[]).forEach((item,i)=>pos.set(item,i));
  return list.slice().sort((a,b)=>{
    const av=a._virtual?1:0, bv=b._virtual?1:0;
    if(av!==bv)return av-bv;
    return (pos.has(b)?pos.get(b):-1)-(pos.has(a)?pos.get(a):-1);
  });
}
/* Texto completo da conta para colar no WhatsApp do banco (PicPay IA):
   todas as informações, código Pix/boleto por último para a IA ler. */
function billInfoText(item){
  const info=decodeCategory(item.categoria);
  const lines=[
    'Conta: '+(info.description||'Sem descrição'),
    'Valor: '+money(item.valor),
    'Mês: '+monthLabel(item.mes||month),
    'Categoria: '+catDisplay(catLabel(item))
  ];
  if(item.pessoa)lines.push('Pessoa: '+item.pessoa);
  if(info.nature)lines.push('Natureza: '+info.nature);
  if(info.important)lines.push('Importante: sim');
  if(normalizeVenceEm(item.venceEm))lines.push('Vencimento: '+venceEmLabel(item.venceEm)+'/'+normalizeVenceEm(item.venceEm).slice(0,4));
  lines.push('Status: '+(item.pago?'Paga':'Pendente'));
  if(info.paymentCode)lines.push('',(info.paymentKind==='BOLETO'?'Código do boleto:':'Código Pix:'),info.paymentCode);
  return lines.join('\n');
}
/* Selo de vencimento: só pendente com data. Sem data, linha igual à de hoje. */
function dueBadge(item){
  if(item.pago||item.tipo==='Entrada')return '';
  const due=normalizeVenceEm(item.venceEm);
  if(!due)return '';
  const today=new Date();
  const todayKey=today.getFullYear()+'-'+pad(today.getMonth()+1)+'-'+pad(today.getDate());
  const tomorrow=new Date(today.getFullYear(),today.getMonth(),today.getDate()+1);
  const tomorrowKey=tomorrow.getFullYear()+'-'+pad(tomorrow.getMonth()+1)+'-'+pad(tomorrow.getDate());
  if(due<todayKey)return '<span class="badge due-late">Venceu '+venceEmLabel(due)+'</span>';
  if(due===todayKey)return '<span class="badge due-soon">Vence hoje</span>';
  if(due===tomorrowKey)return '<span class="badge due-soon">Vence amanhã</span>';
  return '<span class="badge due">Vence '+venceEmLabel(due)+'</span>';
}
function txHTML(item,bulk){
  const info=decodeCategory(item.categoria);
  const isIncome=item.tipo==='Entrada';
  const cat=catLabel(item);
  const installment=info.installmentCount?('Parcela '+Math.max(1,monthKeysBetween(info.installmentStart,item.mes,36).length)+'/'+info.installmentCount):'';
  const badges=[
    info.important?'<span class="badge star">★ Importante</span>':'',
    '<span class="badge '+(item.pago?'paid':'pend')+'">'+(item.pago?(isIncome?'Recebida':'Paga'):(isIncome?'A receber':'Pendente'))+'</span>',
    info.paymentKind?'<span class="badge">'+(info.paymentKind==='BOLETO'?'Boleto':'Pix')+'</span>':'',
    installment?'<span class="badge">'+installment+'</span>':'',
    item._virtual?'<span class="badge">Programada</span>':'',
    dueBadge(item)
  ].join('');
  const payLabel=item.pago?'Reabrir':(isIncome?'Receber':'Paga');
  return '<div class="tx-swipe"><div class="tx-actions">'
    +'<button type="button" class="tx-act act-pay" data-pay="'+safe(item.id)+'" aria-label="'+(item.pago?'Reabrir':('Marcar como '+(isIncome?'recebida':'paga')))+'">'+payLabel+'</button>'
    +'<button type="button" class="tx-act act-edit" data-swipe-edit="'+safe(item.id)+'">Editar</button>'
    +'<button type="button" class="tx-act act-delete" data-swipe-delete="'+safe(item.id)+'">Excluir</button></div>'
    +'<div class="tx" role="button" tabindex="0" data-edit="'+safe(item.id)+'">'
    +(bulk&&!isIncome?'<button type="button" class="bulk-check" data-bulk-check="'+safe(item.id)+'" aria-label="Selecionar despesa" aria-pressed="false"><span aria-hidden="true">✓</span></button>':'')
    +'<button type="button" class="pay-toggle'+(item.pago?' paid':'')+'" data-pay="'+safe(item.id)+'" aria-label="'+(item.pago?'Reabrir':'Marcar como '+(isIncome?'recebida':'paga'))+'">'+(item.pago?'✓':'')+'</button>'
    +'<span class="tx-ic '+(isIncome?'in':'out')+'">'+(isIncome?'↗':'↙')+'</span>'
    +'<span class="tx-main"><span class="tx-name">'+safe(info.description||'Sem descrição')+'</span>'
    +'<span class="tx-meta"><span>'+safe(catDisplay(cat))+'</span>'+(info.nature?'<span>· '+safe(info.nature)+'</span>':'')+(item.pessoa?'<span>· '+safe(item.pessoa)+'</span>':'')+'<span class="tx-badges">'+badges+'</span></span></span>'
    +'<span class="tx-side"><span class="tx-value num money" data-v="'+Number(item.valor)+'" data-prefix="'+(isIncome?'+ ':'− ')+'">'+(privacyMode?maskedMoney(item.valor):(isIncome?'+ ':'− ')+money(item.valor))+'</span>'
    +(!item.pago&&!isIncome&&String(info.paymentCode||'').trim()?'<span class="bill-actions"><button type="button" class="copy-bill" data-copy-bill="'+safe(item.id)+'" aria-label="Copiar informações da conta" title="Copiar informações da conta"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg></button>'
      +'<button type="button" class="copy-bill whats-bill" data-whats-bill="'+safe(item.id)+'" aria-label="Enviar informações da conta para o Assistente PicPay no WhatsApp" title="Enviar para o Assistente PicPay no WhatsApp"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38a9.9 9.9 0 0 0 4.79 1.22c5.46 0 9.9-4.45 9.9-9.91C21.94 6.45 17.5 2 12.04 2zm0 18.13a8.2 8.2 0 0 1-4.19-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.2 8.2 0 0 1-1.26-4.36c0-4.54 3.7-8.23 8.24-8.23 4.54 0 8.23 3.7 8.23 8.23 0 4.54-3.69 8.22-8.23 8.22zm4.52-6.16c-.25-.12-1.47-.72-1.69-.81-.23-.08-.39-.12-.56.13-.16.24-.64.8-.78.97-.14.16-.29.18-.54.06-.25-.13-1.05-.39-2-1.23-.74-.66-1.23-1.47-1.38-1.72-.14-.25-.01-.38.11-.51.11-.11.25-.29.37-.43.12-.15.16-.25.25-.41.08-.17.04-.31-.02-.43-.06-.13-.56-1.35-.77-1.84-.2-.49-.41-.42-.56-.43h-.48c-.17 0-.43.06-.66.31-.22.25-.86.85-.86 2.07 0 1.22.89 2.4 1.01 2.56.13.17 1.75 2.67 4.23 3.74.59.26 1.05.41 1.41.52.6.19 1.13.16 1.56.1.48-.07 1.47-.6 1.67-1.18.21-.58.21-1.07.15-1.18-.06-.1-.23-.16-.48-.28z"/></svg></button></span>':'')
    +'</span></div></div>';
}
function bindTxRows(container){
  if(!container)return;
  if(container.id==='fullList')bindBulkRows(container);
  container.querySelectorAll('[data-pay]').forEach(btn=>btn.addEventListener('click',async e=>{
    e.stopPropagation();
    const item=entries.find(x=>String(x.id)===btn.dataset.pay); if(!item)return;
    if(item._virtual){
      /* Pagar ocorrência desenhada cria a linha real uma vez só. */
      try{
        if(typeof setSyncSignal==='function')setSyncSignal('syncing','Sincronizando…');
        await materializeVirtualEntry(item,{pago:true,pagoEm:new Date().toISOString()});
        render(); toast('Pagamento atualizado');
      }catch(err){toast('Não foi possível salvar o pagamento: '+err.message,true);if(typeof refreshSyncSignal==='function')void refreshSyncSignal();}
      return;
    }
    const next=!item.pago;
    const prevPaid=item.pago, prevPagoEm=item.pagoEm, prevRevision=item.revision;
    item.pago=next; item.pagoEm=next?new Date().toISOString():''; render();
    if(typeof setSyncSignal==='function')setSyncSignal('syncing','Sincronizando…');
    try{await queuePaymentChange(item.id,next,prevPaid,prevRevision,item.pagoEm);}
    catch(err){item.pago=prevPaid;item.pagoEm=prevPagoEm;render();toast('Não foi possível salvar o pagamento: '+err.message,true);if(typeof refreshSyncSignal==='function')void refreshSyncSignal();}
  }));
  container.querySelectorAll('[data-copy-bill]').forEach(btn=>btn.addEventListener('click',async e=>{
    e.stopPropagation();
    const item=entries.find(x=>String(x.id)===btn.dataset.copyBill); if(!item)return;
    try{await navigator.clipboard.writeText(billInfoText(item));toast('Informações da conta copiadas. É só colar no WhatsApp.');}
    catch(_){toast('Não consegui copiar automaticamente.',true);}
  }));
  container.querySelectorAll('[data-whats-bill]').forEach(btn=>btn.addEventListener('click',e=>{
    e.stopPropagation();
    const item=entries.find(x=>String(x.id)===btn.dataset.whatsBill); if(!item)return;
    /* Assistente PicPay no WhatsApp, número oficial (11) 99170-0674. */
    window.open('https://wa.me/5511991700674?text='+encodeURIComponent(billInfoText(item)),'_blank');
  }));
  /* Arrastar tipo WhatsApp (só celular, Despesas/Entradas): puxar
     revela Paga/Reabrir, Editar e Excluir; nada acontece pelo
     arrasto, só ao clicar numa opção. */
  const swipeList=['fullList','incomeList'].includes(container.id);
  if(swipeList){
    const OPEN=-168;
    const closeRow=row=>{row.classList.remove('swipe-open');row.style.transform='';};
    container.querySelectorAll('[data-swipe-edit]').forEach(btn=>btn.addEventListener('click',e=>{
      e.stopPropagation();
      const item=entries.find(x=>String(x.id)===btn.dataset.swipeEdit); if(item)openSheet(item);
    }));
    container.querySelectorAll('[data-swipe-delete]').forEach(btn=>btn.addEventListener('click',e=>{
      e.stopPropagation();
      const item=entries.find(x=>String(x.id)===btn.dataset.swipeDelete); if(!item)return;
      /* Mesmo fluxo do excluir no formulário: Desfazer de 5s e, em
         programação, pergunta só esta ou a série toda. */
      openSheet(item); setPendingDeleteState(true); closeSheet();
      $('entryForm')?.requestSubmit();
    }));
    container.querySelectorAll('[data-edit]').forEach(row=>{
      let startX=0,startY=0,dx=0,dragging=false,moved=false;
      row.addEventListener('pointerdown',e=>{
        if(!window.matchMedia('(max-width:959px)').matches)return;
        startX=e.clientX;startY=e.clientY;dx=row.classList.contains('swipe-open')?OPEN:0;dragging=true;moved=false;
        row.classList.add('swipe-dragging');
      });
      row.addEventListener('pointermove',e=>{
        if(!dragging)return;
        const mx=e.clientX-startX,my=e.clientY-startY;
        if(!moved&&Math.abs(my)>Math.abs(mx)&&Math.abs(my)>8){dragging=false;row.classList.remove('swipe-dragging');return;}
        if(Math.abs(mx)>8)moved=true;
        if(!moved)return;
        const base=row.classList.contains('swipe-open')?OPEN:0;
        dx=Math.max(OPEN,Math.min(0,base+mx));
        row.style.transform='translateX('+dx+'px)';
      });
      const end=()=>{
        if(!dragging)return; dragging=false; row.classList.remove('swipe-dragging');
        if(!moved)return;
        if(dx<OPEN/3){
          container.querySelectorAll('.tx.swipe-open').forEach(other=>{if(other!==row)closeRow(other);});
          row.classList.add('swipe-open'); row.style.transform='translateX('+OPEN+'px)';
        }else closeRow(row);
        row.dataset.swipeMoved='1'; setTimeout(()=>delete row.dataset.swipeMoved,350);
      };
      row.addEventListener('pointerup',end);
      row.addEventListener('pointercancel',end);
      row.addEventListener('click',e=>{
        if(row.dataset.swipeMoved){e.stopPropagation();e.preventDefault();return;}
        if(row.classList.contains('swipe-open')){e.stopPropagation();e.preventDefault();closeRow(row);}
      },true);
    });
  }
  container.querySelectorAll('[data-edit]').forEach(row=>{
    const open=()=>{const item=entries.find(x=>String(x.id)===row.dataset.edit);if(item)openSheet(item);};
    row.addEventListener('click',open);
    row.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open();}});
  });
}
function listHTML(list,emptyText,bulk){
  if(!list.length)return '<div class="empty">'+emptyText+'</div>';
  return sortedEntries(list).map(item=>txHTML(item,bulk)).join('');
}

/* ===== Edição em massa (só Despesas, 2.43.0) =====
   Celular: segurar o dedo numa despesa entra na seleção já com ela
   marcada; tocar marca/desmarca; X sai. Computador: caixinha ao
   passar o mouse e Ctrl+clique também marcam. Ações só categoria,
   vencimento e marcar paga/reabrir — nome em massa não entra.
   Cada despesa salva pelo mesmo caminho de sempre (fila offline,
   fingerprint/revisão); ocorrência desenhada de programação vira
   linha real uma vez só, igual ao pagar/editar de hoje. */
let bulkMode=false, bulkMonth='';
const bulkSelected=new Set();
function exitBulkSelection(){
  if(!bulkMode&&!bulkSelected.size)return;
  bulkMode=false; bulkMonth=''; bulkSelected.clear();
  closeBulkSheet(); syncBulkUi();
}
function syncBulkUi(){
  const bar=$('bulkBar');
  if(bar){
    bar.hidden=!bulkMode;
    const n=bulkSelected.size;
    if($('bulkCount'))$('bulkCount').textContent=n+(n===1?' selecionada':' selecionadas');
    bar.querySelectorAll('[data-bulk-open]').forEach(b=>{b.disabled=!n;});
  }
  document.body.classList.toggle('bulk-selecting',bulkMode);
  document.querySelectorAll('#fullList [data-edit]').forEach(row=>{
    const on=bulkSelected.has(String(row.dataset.edit));
    row.classList.toggle('bulk-selected',on);
    const check=row.querySelector('[data-bulk-check]');
    if(check)check.setAttribute('aria-pressed',on?'true':'false');
  });
}
function toggleBulkRow(id,force){
  const key=String(id);
  const on=force!==undefined?force:!bulkSelected.has(key);
  if(on){bulkMode=true;bulkMonth=month;bulkSelected.add(key);}
  else bulkSelected.delete(key);
  if(bulkMode&&!bulkSelected.size){exitBulkSelection();return;}
  syncBulkUi();
}
function bindBulkRows(container){
  container.querySelectorAll('[data-edit]').forEach(row=>{
    let timer=null,startX=0,startY=0;
    const cancel=()=>{if(timer){clearTimeout(timer);timer=null;}};
    row.addEventListener('pointerdown',e=>{
      if(e.pointerType==='mouse')return;
      startX=e.clientX;startY=e.clientY;cancel();
      timer=setTimeout(()=>{
        timer=null;
        row.dataset.bulkLong='1';
        if(navigator.vibrate)navigator.vibrate(10);
        toggleBulkRow(row.dataset.edit,true);
      },450);
    });
    row.addEventListener('pointermove',e=>{
      if(timer&&(Math.abs(e.clientX-startX)>8||Math.abs(e.clientY-startY)>8))cancel();
    });
    row.addEventListener('pointerup',cancel);
    row.addEventListener('pointercancel',cancel);
    row.addEventListener('contextmenu',e=>{if(bulkMode||row.dataset.bulkLong)e.preventDefault();});
    row.addEventListener('click',e=>{
      if(row.dataset.bulkLong){
        delete row.dataset.bulkLong;
        e.stopPropagation();e.preventDefault();return;
      }
      const check=e.target.closest('[data-bulk-check]');
      if(check||bulkMode||e.ctrlKey||e.metaKey){
        e.stopPropagation();e.preventDefault();
        toggleBulkRow(row.dataset.edit);
      }
    },true);
  });
}
function openBulkSheet(section){
  const overlay=$('bulkOverlay'); if(!overlay||!bulkSelected.size)return;
  const n=bulkSelected.size;
  if($('bulkTitle'))$('bulkTitle').textContent='Aplicar nas '+n+(n===1?' selecionada':' selecionadas');
  const sel=$('bulkCategory');
  if(sel&&typeof allCategories==='function'){
    sel.innerHTML='<option value="">Sem categoria</option>'+allCategories().filter(c=>c!=='Sem categoria')
      .map(c=>'<option value="'+safe(c)+'">'+safe(catDisplay(c))+'</option>').join('');
  }
  overlay.querySelectorAll('[data-bulk-section]').forEach(sec=>{
    sec.classList.toggle('bulk-section-focus',sec.dataset.bulkSection===section);
  });
  overlay.hidden=false;
  requestAnimationFrame(()=>overlay.classList.add('open'));
  const focusEl=section==='category'?$('bulkCategory'):section==='due'?$('bulkDue'):$('bulkPay');
  if(focusEl)setTimeout(()=>focusEl.focus(),60);
}
function closeBulkSheet(){
  const overlay=$('bulkOverlay'); if(!overlay)return;
  overlay.classList.remove('open'); overlay.hidden=true;
}
function bulkSnapshot(item){
  return {
    id:String(item.id),revision:Number(item.revision)||0,mes:item.mes,pessoa:item.pessoa,tipo:item.tipo,
    categoria:item.categoria,
    categoriaDespesa:item.categoriaDespesa||decodeCategory(item.categoria).category||'',
    valor:Number(item.valor),pago:!!item.pago,venceEm:normalizeVenceEm(item.venceEm)
  };
}
async function applyBulkChange(change){
  const items=[...bulkSelected]
    .map(id=>entries.find(x=>String(x.id)===id))
    .filter(item=>item&&item.tipo!=='Entrada');
  if(!items.length){exitBulkSelection();return;}
  if(typeof api==='function'&&!api()){toast('Configure a conexão com a planilha primeiro.',true);return;}
  closeBulkSheet();
  let done=0,skipped=0,failed=0;
  if(typeof setSyncSignal==='function')setSyncSignal(navigator.onLine===false?'pending':'syncing',navigator.onLine===false?'Pendente':'Sincronizando…');
  for(const item of items){
    try{
      if(change.paid!==undefined){
        if(!!item.pago===change.paid){skipped++;continue;}
        if(item._virtual){
          if(!change.paid){skipped++;continue;}
          await materializeVirtualEntry(item,{pago:true,pagoEm:new Date().toISOString()});
          done++;continue;
        }
        const prevPaid=item.pago,prevPagoEm=item.pagoEm,prevRevision=item.revision;
        item.pago=change.paid;item.pagoEm=change.paid?new Date().toISOString():'';
        try{await queuePaymentChange(item.id,change.paid,prevPaid,prevRevision,item.pagoEm);done++;}
        catch(err){item.pago=prevPaid;item.pagoEm=prevPagoEm;throw err;}
        continue;
      }
      if(change.category!==undefined){
        const current=item.categoriaDespesa||decodeCategory(item.categoria).category||'';
        if(current===change.category){skipped++;continue;}
        if(item._virtual){
          const real=await materializeVirtualEntry(item,{categoriaDespesa:change.category});
          if((real.categoriaDespesa||'')!==change.category){
            const updated={...real,categoriaDespesa:change.category,
              categoria:String(real.categoria||'').replace(/\s*\[!CAT:[^!\]]+!\]/,'')+(/^[A-Za-z]+$/.test(change.category)?' [!CAT:'+change.category+'!]':'')};
            applySavedEntryLocally(updated);
            await sendRawSave(updated,bulkSnapshot(real));
          }
          done++;continue;
        }
        const updated={...item,categoriaDespesa:change.category,
          categoria:String(item.categoria||'').replace(/\s*\[!CAT:[^!\]]+!\]/,'')+(/^[A-Za-z]+$/.test(change.category)?' [!CAT:'+change.category+'!]':'')};
        Object.keys(updated).forEach(k=>{if(k.startsWith('_'))delete updated[k];});
        applySavedEntryLocally(updated);
        await sendRawSave(updated,bulkSnapshot(item));
        done++;continue;
      }
      if(change.due!==undefined){
        if(normalizeVenceEm(item.venceEm)===change.due){skipped++;continue;}
        if(item._virtual){
          const real=await materializeVirtualEntry(item,{venceEm:change.due});
          if(normalizeVenceEm(real.venceEm)!==change.due){
            const updated={...real,venceEm:change.due};
            applySavedEntryLocally(updated);
            await sendRawSave(updated,bulkSnapshot(real));
          }
          done++;continue;
        }
        const updated={...item,venceEm:change.due};
        Object.keys(updated).forEach(k=>{if(k.startsWith('_'))delete updated[k];});
        applySavedEntryLocally(updated);
        await sendRawSave(updated,bulkSnapshot(item));
        done++;continue;
      }
    }catch(err){failed++;}
  }
  exitBulkSelection();
  render();
  if(typeof refreshSyncSignal==='function')void refreshSyncSignal();
  const parts=[];
  if(done)parts.push(done+(done===1?' despesa atualizada':' despesas atualizadas'));
  if(skipped)parts.push(skipped+' já estava'+(skipped===1?'':'m')+' assim');
  if(failed)parts.push(failed+' não sincronizou'+(failed===1?'':'aram')+' — confira em Ajustes > Dados');
  toast(parts.join(' · ')||'Nada para mudar.',!!failed&&!done);
}
function initBulkSelection(){
  if(window.__bulkBound)return; window.__bulkBound=true;
  $('bulkClose')?.addEventListener('click',exitBulkSelection);
  document.querySelectorAll('[data-bulk-open]').forEach(btn=>
    btn.addEventListener('click',()=>openBulkSheet(btn.dataset.bulkOpen)));
  $('bulkSheetClose')?.addEventListener('click',closeBulkSheet);
  $('bulkOverlay')?.addEventListener('click',e=>{if(e.target===$('bulkOverlay'))closeBulkSheet();});
  $('bulkApplyCategory')?.addEventListener('click',()=>void applyBulkChange({category:$('bulkCategory')?.value||''}));
  $('bulkApplyDue')?.addEventListener('click',()=>{
    const due=normalizeVenceEm($('bulkDue')?.value);
    if(!due){toast('Escolha a data de vencimento.',true);$('bulkDue')?.focus();return;}
    void applyBulkChange({due});
  });
  $('bulkClearDue')?.addEventListener('click',()=>void applyBulkChange({due:null}));
  $('bulkPay')?.addEventListener('click',()=>void applyBulkChange({paid:true}));
  $('bulkReopen')?.addEventListener('click',()=>void applyBulkChange({paid:false}));
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape')return;
    if($('bulkOverlay')&&!$('bulkOverlay').hidden)closeBulkSheet();
    else if(bulkMode)exitBulkSelection();
  });
}
initBulkSelection();
function renderMonthLabels(){
  document.querySelectorAll('.monthNameLabel').forEach(el=>el.textContent=monthLabel(month).split(' de ')[0]);
  document.querySelectorAll('.monthYearLabel').forEach(el=>el.textContent=month.slice(0,4));
  document.querySelectorAll('.monthLabel').forEach(el=>el.textContent=monthLabel(month));
}

/* Card "Fecha o mês com" (opção 1, referência Revolut/Muse Money):
   número grande, selo de comparação com o mês anterior, linha de
   tendência do saldo ao longo do mês e rodapé Hoje na mão / Falta
   pagar. A tendência é o caminho do saldo: pago/recebido entra na
   data do pagamento, pendente entra no vencimento (sem data, no fim
   do mês) — o último ponto é exatamente o fechamento do mês. */
function heroTrendPoints(monthEntries,monthKey){
  const [y,mo]=monthKey.split('-').map(Number);
  const lastDay=new Date(y,mo,0).getDate();
  const perDay=new Array(lastDay+1).fill(0);
  monthEntries.forEach(item=>{
    const signed=(item.tipo==='Entrada'?1:-1)*Number(item.valor||0);
    let day=lastDay;
    if(item.pago){
      const paidAt=item.pagoEm?new Date(item.pagoEm):null;
      day=paidAt&&!isNaN(paidAt.getTime())
        ?Math.min(lastDay,Math.max(1,paidAt.getFullYear()===y&&paidAt.getMonth()===mo-1?paidAt.getDate():(paidAt<new Date(y,mo-1,1)?1:lastDay)))
        :1;
    }else{
      const due=normalizeVenceEm(item.venceEm);
      if(due&&due.slice(0,7)===monthKey)day=Number(due.slice(8,10));
      else if(due&&due<monthKey+'-01')day=1;
    }
    perDay[day]+=signed;
  });
  let acc=0; const daily=[0];
  for(let d=1;d<=lastDay;d++){acc+=perDay[d];daily[d]=acc;}
  const sampleDays=[...new Set([1,6,11,16,21,26,lastDay].filter(d=>d<=lastDay))];
  return {lastDay,points:sampleDays.map(d=>({day:d,value:daily[d]}))};
}
function renderHeroCard(monthEntries,totals,prevRows,prevTotals,prevKey){
  setMoney($('heroPending'),totals.pendingExpenseTotal);
  const badge=$('heroCompare');
  if(badge){
    const show=!privacyMode&&prevRows.length&&Math.abs(prevTotals.balance)>=0.01;
    badge.hidden=!show;
    if(show){
      const pct=Math.round((totals.balance-prevTotals.balance)/Math.abs(prevTotals.balance)*100);
      const prevName=monthLabel(prevKey).split(' de ')[0].toLowerCase();
      badge.textContent=(pct>0?'▲ ':pct<0?'▼ ':'')+Math.abs(pct)+'% vs '+prevName;
      badge.className='hero-compare '+(pct>0?'up':pct<0?'down':'flat');
    }
  }
  const svg=$('heroTrend');
  if(svg){
    svg.style.visibility=privacyMode?'hidden':'visible';
    const {lastDay,points}=heroTrendPoints(monthEntries,month);
    const W=320,H=72,PAD=6;
    const values=points.map(pt=>pt.value);
    /* Escala pelos valores, não pelo zero: saldo reto (tudo já pago) fica
       no meio e sem preenchimento, em vez de colado no topo com um bloco
       vazio embaixo. */
    const scale=window.MDPreferencesSync.heroTrendScale(values);
    const x=d=>PAD+(d-1)/Math.max(1,lastDay-1)*(W-PAD*2);
    const y=v=>H-PAD-(v-scale.min)/(scale.max-scale.min)*(H-PAD*2);
    const line=points.map(pt=>x(pt.day).toFixed(1)+','+y(pt.value).toFixed(1)).join(' ');
    const area=PAD+','+H+' '+line+' '+(W-PAD)+','+H;
    const dots=points.map(pt=>'<circle cx="'+x(pt.day).toFixed(1)+'" cy="'+y(pt.value).toFixed(1)+'" r="3.2"/>').join('');
    svg.innerHTML=(scale.showArea?'<polygon class="hero-trend-area" points="'+area+'"/>':'')
      +'<polyline class="hero-trend-line" points="'+line+'"/>'+dots;
    const short=typeof monthShort==='function'?monthShort(month):'';
    if($('heroAxisStart'))$('heroAxisStart').textContent='1 '+short;
    if($('heroAxisEnd'))$('heroAxisEnd').textContent=lastDay+' '+short;
  }
}
function render(){
  scheduleWeeklyReportSync();
  renderMonthLabels();
  const monthEntries=entries.filter(x=>x.mes===month);
  const totals=calculateMonthlyTotals(monthEntries);
  setMoney($('kpiBalance'),totals.balance);
  setMoney($('kpiIncome'),totals.incomeTotal); $('kpiIncomeHint').textContent=totals.incomes.length+' lançamentos';
  setMoney($('kpiExpense'),totals.expenseTotal); $('kpiExpenseHint').textContent=totals.expenses.length+' lançamentos';
  setMoney($('kpiPending'),totals.pendingExpenseTotal); $('kpiPendingHint').textContent=totals.pendingExpenses.length+' contas a pagar';
  setMoney($('kpiPaid'),totals.paidExpenseTotal); $('kpiPaidHint').textContent=totals.paidExpenses.length+' contas quitadas';
  setMoney($('kpiAvailableToday'),totals.availableAfterPaid);
  setMoney($('fcReceived'),totals.receivedIncomeTotal);
  setMoney($('fcPaid'),totals.paidExpenseTotal);
  setMoney($('fcAvailable'),totals.availableAfterPaid);
  setMoney($('fcFinal'),totals.balance);
  // meta
  const budget=getMonthlyBudget(month);
  if($('budgetInput')&&document.activeElement!==$('budgetInput'))$('budgetInput').value=budget?formatAmountField(budget):'';
  const pct=budget>0?Math.min(100,Math.round(totals.expenseTotal/budget*100)):0;
  if($('budgetBar'))$('budgetBar').style.width=pct+'%';
  if($('budgetText'))$('budgetText').textContent=budget>0?('Usou '+pct+'% da meta'+(privacyMode?'':' ('+money(totals.expenseTotal)+' de '+money(budget)+')')+'.'):'Defina uma meta para acompanhar o uso do orçamento.';
  const paidPct=totals.expenseTotal>0?Math.round(totals.paidExpenseTotal/totals.expenseTotal*100):0;
  if($('paidPercentLabel'))$('paidPercentLabel').textContent=paidPct+'% pago';
  if($('paidProgressBar'))$('paidProgressBar').style.width=paidPct+'%';
  const paidVals=$('paidPercentValues'); if(paidVals){paidVals.setAttribute('data-v',totals.paidExpenseTotal);paidVals.setAttribute('data-v2',totals.expenseTotal);paidVals.textContent=privacyMode?maskedMoney(totals.paidExpenseTotal)+' de '+maskedMoney(totals.expenseTotal):money(totals.paidExpenseTotal)+' de '+money(totals.expenseTotal);}
  // faixa de resumo do desktop (versão A): próxima conta é a pendente com
  // vencimento mais próximo (vencida primeiro); sem nenhuma com data, cai
  // no destaque atual (importante primeiro, depois maior valor)
  const nextBill=totals.pendingExpenses.slice().sort((a,b)=>{
    const ad=normalizeVenceEm(a.venceEm), bd=normalizeVenceEm(b.venceEm);
    if(ad&&bd&&ad!==bd)return ad<bd?-1:1;
    if(ad&&!bd)return -1;
    if(!ad&&bd)return 1;
    const ai=decodeCategory(a.categoria).important?1:0, bi=decodeCategory(b.categoria).important?1:0;
    if(ai!==bi)return bi-ai;
    return Number(b.valor)-Number(a.valor);
  })[0];
  if($('stripNextBillName'))$('stripNextBillName').textContent=nextBill
    ?(decodeCategory(nextBill.categoria).description||'Sem descrição')
      +(normalizeVenceEm(nextBill.venceEm)?' · vence '+venceEmLabel(nextBill.venceEm):'')
    :'Nenhuma pendente';
  if($('stripNextBillSep'))$('stripNextBillSep').style.display=nextBill?'':'none';
  if($('stripNextBillValue')){$('stripNextBillValue').style.display=nextBill?'':'none';setMoney($('stripNextBillValue'),nextBill?Number(nextBill.valor):0);}
  if(typeof updateSideLoopSlides==='function')updateSideLoopSlides(nextBill,totals.pendingExpenses);
  if($('stripPaidPct'))$('stripPaidPct').textContent=paidPct+'% das despesas';
  if($('stripPaidBar'))$('stripPaidBar').style.width=paidPct+'%';
  const [selYear,selMonth]=month.split('-').map(Number);
  const daysInMonth=new Date(selYear,selMonth,0).getDate();
  const now=new Date();
  const currentMonthKey=now.getFullYear()+'-'+pad(now.getMonth()+1);
  const monthNameOnly=monthLabel(month).split(' de ')[0];
  if($('stripDaysLeft'))$('stripDaysLeft').textContent=month<currentMonthKey?'Mês encerrado':(month===currentMonthKey?((daysInMonth-now.getDate())===1?'1 dia em '+monthNameOnly:(daysInMonth-now.getDate())+' dias em '+monthNameOnly):daysInMonth+' dias em '+monthNameOnly);
  setMoney($('stripDailyAvg'),daysInMonth?totals.expenseTotal/daysInMonth:0);
  // comparativo
  const prevKey=monthOffset(month,-1);
  const prevRows=analyticsHistory.get(prevKey)||[];
  const prevTotals=calculateMonthlyTotals(prevRows);
  const maxCmp=Math.max(totals.incomeTotal,totals.expenseTotal,1);
  if($('cmpIncomeBar'))$('cmpIncomeBar').style.width=Math.round(totals.incomeTotal/maxCmp*100)+'%';
  if($('cmpExpenseBar'))$('cmpExpenseBar').style.width=Math.round(totals.expenseTotal/maxCmp*100)+'%';
  setMoney($('cmpIncomeVal'),totals.incomeTotal); setMoney($('cmpExpenseVal'),totals.expenseTotal);
  if($('prevMonthCompare'))$('prevMonthCompare').textContent=prevRows.length?('Mês anterior: saldo '+(privacyMode?maskedMoney(prevTotals.balance):money(prevTotals.balance))+' · despesas '+(privacyMode?maskedMoney(prevTotals.expenseTotal):money(prevTotals.expenseTotal))+'.'):'Sem dados do mês anterior carregados.';
  renderHeroCard(monthEntries,totals,prevRows,prevTotals,prevKey);
  if($('indExpenses'))$('indExpenses').textContent=totals.expenses.length;
  if($('indPending'))$('indPending').textContent=totals.pendingExpenses.length;
  if($('indStar'))$('indStar').textContent=monthEntries.filter(x=>decodeCategory(x.categoria).important).length;
  if($('indIncome'))$('indIncome').textContent=totals.incomes.length;
  const top5=totals.expenses.slice().sort((a,b)=>Number(b.valor)-Number(a.valor)).slice(0,5);
  if($('top5List')){$('top5List').innerHTML=top5.length?top5.map(txHTML).join(''):'<div class="empty">Nenhuma despesa neste mês.</div>';bindTxRows($('top5List'));}
  const recent=sortedEntries(monthEntries).slice(0,5);
  if($('recentList')){$('recentList').innerHTML=listHTML(recent,'Nenhum lançamento neste mês.')+(monthEntries.length>5?'<button class="see-all" id="seeAll" type="button">Ver todos os lançamentos</button>':'');bindTxRows($('recentList'));const sa=$('seeAll');if(sa)sa.addEventListener('click',()=>switchView('lancamentos'));}
  // categorias
  const byCat=new Map();
  totals.expenses.forEach(item=>{const c=catLabel(item);byCat.set(c,(byCat.get(c)||0)+Number(item.valor));});
  const maxCat=Math.max(...byCat.values(),1);
  if($('catBreakdown'))$('catBreakdown').innerHTML=byCat.size?[...byCat.entries()].sort((a,b)=>b[1]-a[1]).map(([c,v])=>'<div class="cat-row"><span class="cat-name">'+safe(catDisplay(c))+'</span><div class="bar"><i style="width:'+Math.round(v/maxCat*100)+'%"></i></div><span class="cat-val num money" data-v="'+v+'">'+(privacyMode?maskedMoney(v):money(v))+'</span></div>').join(''):'<div class="empty">Sem despesas para agrupar.</div>';
  // evolução 6 meses (histórico carregado + mês atual)
  if($('evolChart')){
    const keys=[-5,-4,-3,-2,-1,0].map(o=>monthOffset(month,o));
    const data=keys.map(k=>{const rows=k===month?monthEntries:(analyticsHistory.get(k)||[]);const t=calculateMonthlyTotals(rows);return{k,income:t.incomeTotal,expense:t.expenseTotal};});
    const maxE=Math.max(...data.flatMap(d=>[d.income,d.expense]),1);
    $('evolChart').innerHTML=data.map(d=>'<div class="evol-col"><div class="evol-bars"><i class="ei" style="height:'+Math.max(3,Math.round(d.income/maxE*100))+'%"></i><i class="eo" style="height:'+Math.max(3,Math.round(d.expense/maxE*100))+'%"></i></div><span class="evol-lab">'+safe(monthShort(d.k))+'</span></div>').join('');
  }
  renderFullList(monthEntries);
  renderIncome(monthEntries,totals);
  globalMonthsCache.set(month,monthEntries);
  if(activeView==='vencimentos')void renderCalendar(false);
  renderCatManage(monthEntries);
  applyHiddenValues();
}

/* ===== Busca global + calendário de vencimentos (só front-end) =====
   Meses vêm do cache do aparelho (fetchMonthsMap) e das ocorrências
   desenhadas das programações; nenhum servidor novo. */
const globalMonthsCache=new Map();
let globalSearchSeq=0;
let calendarMonth='';
let calendarSelected='';
let calendarSeq=0;
async function collectMonthRows(keys){
  const missing=[];
  keys.forEach(key=>{
    if(key===month){globalMonthsCache.set(key,entries.filter(x=>x.mes===month));return;}
    if(globalMonthsCache.has(key))return;
    if(analyticsHistory.has(key)){globalMonthsCache.set(key,analyticsHistory.get(key)||[]);return;}
    missing.push(key);
  });
  for(let i=0;i<missing.length;i+=6){
    const loaded=await fetchMonthsMap(missing.slice(i,i+6));
    loaded.forEach((rows,key)=>{
      globalMonthsCache.set(key,typeof withDrawnOccurrences==='function'?withDrawnOccurrences(rows,key):rows);
    });
    missing.slice(i,i+6).forEach(key=>{if(!globalMonthsCache.has(key))globalMonthsCache.set(key,[]);});
  }
  return keys.map(key=>({key,rows:globalMonthsCache.get(key)||[]}));
}
function globalSearchRow(item){
  const info=decodeCategory(item.categoria);
  return {item,month:item.mes,description:info.description||'Sem descrição',
    category:catDisplay(catLabel(item)),person:item.pessoa||'',
    type:item.tipo,paid:!!item.pago,amount:Number(item.valor||0)};
}
async function openEntryFromAnyMonth(item){
  if(!item)return;
  if(item.mes!==month){
    month=item.mes;saveCurrentMonth();entries=[];
    await load();
    document.dispatchEvent(new CustomEvent('monthchange',{detail:{month}}));
  }
  const found=entries.find(x=>String(x.id)===String(item.id))||item;
  openSheet(found);
}
function bindGlobalRows(container,items){
  if(!container)return;
  container.querySelectorAll('.tx').forEach((row,index)=>{
    const item=items[index];if(!item)return;
    row.addEventListener('click',async e=>{
      if(e.target.closest('[data-copy-bill]')){
        e.stopPropagation();
        try{await navigator.clipboard.writeText(billInfoText(item));toast('Informações da conta copiadas. É só colar no WhatsApp.');}
        catch(_){toast('Não consegui copiar automaticamente.',true);}
        return;
      }
      if(e.target.closest('[data-whats-bill]')){
        e.stopPropagation();
        window.open('https://wa.me/5511991700674?text='+encodeURIComponent(billInfoText(item)),'_blank');
        return;
      }
      void openEntryFromAnyMonth(item);
    });
    row.addEventListener('keydown',e=>{
      if(e.key==='Enter'||e.key===' '){e.preventDefault();void openEntryFromAnyMonth(item);}
    });
  });
}
async function renderGlobalSearch(){
  const input=$('globalSearchInput'),host=$('globalSearchResults'),summary=$('globalSearchSummary');
  if(!input||!host||!summary)return;
  const query=input.value.trim();
  const seq=++globalSearchSeq;
  if(query.length<2){
    host.innerHTML='';
    summary.textContent='Digite pelo menos 2 letras. Busca nos últimos 24 meses e nos próximos 12.';
    return;
  }
  summary.textContent='Buscando em vários meses…';
  const keys=window.MDGlobalTools.monthKeysAround(month,23,12);
  let months;
  try{months=await collectMonthRows(keys);}
  catch(error){if(seq===globalSearchSeq)summary.textContent='Não consegui buscar agora: '+error.message;return;}
  if(seq!==globalSearchSeq||input.value.trim()!==query)return;
  const rows=months.flatMap(({rows})=>rows.map(globalSearchRow));
  const result=window.MDGlobalTools.searchAll(rows,query);
  const fmt=v=>privacyMode?maskedMoney(v):money(v);
  if(!result.count){
    host.innerHTML='<div class="list-card"><div class="empty">Nada encontrado para “'+safe(query)+'”.</div></div>';
    summary.textContent='0 resultados.';
    return;
  }
  const parts=[result.count+(result.count===1?' resultado':' resultados')];
  if(result.expenseTotal)parts.push('− '+fmt(result.expenseTotal)+' em despesas');
  if(result.incomeTotal)parts.push('+ '+fmt(result.incomeTotal)+' em entradas');
  summary.textContent=parts.join(' · ');
  const flat=[];
  host.innerHTML=result.groups.map(group=>{
    const items=group.items.map(row=>row.item);
    flat.push(...items);
    return '<h2 class="section-title search-group-title">'+safe(monthLabel(group.month))+'</h2>'
      +'<div class="list-card global-list">'+items.map(txHTML).join('')+'</div>';
  }).join('');
  bindGlobalRows(host,flat);
}
function calendarTodayKey(){
  const now=new Date();
  return now.getFullYear()+'-'+pad(now.getMonth()+1)+'-'+pad(now.getDate());
}
/* Linha do dia em Vencimentos: pontinho, nome, categoria e valor.
   Tocar abre o lançamento (editar, copiar Pix etc. ficam lá). */
function calTxHTML(item){
  const info=decodeCategory(item.categoria);
  const kind=item.tipo==='Entrada'?'income':(item.pago?'paid':'pending');
  const meta=[catDisplay(catLabel(item)),item.pago?(item.tipo==='Entrada'?'Recebida':'Paga'):(item.tipo==='Entrada'?'A receber':'Pendente')].join(' · ');
  return '<div class="tx cal-tx" role="button" tabindex="0" data-edit="'+safe(item.id)+'">'
    +'<span class="cal-dot '+kind+'"></span>'
    +'<span class="cal-tx-main"><span class="cal-tx-name">'+safe(info.description||'Sem descrição')+'</span>'
    +'<span class="cal-tx-meta">'+safe(meta)+'</span></span>'
    +'<span class="cal-tx-value num">'+(privacyMode?maskedMoney(item.valor):money(item.valor))+'</span></div>';
}
async function renderCalendar(loadMissing=true){
  const grid=$('calGrid');if(!grid)return;
  const GT=window.MDGlobalTools;
  if(!calendarMonth)calendarMonth=month;
  if($('calMonthName'))$('calMonthName').textContent=monthLabel(calendarMonth).split(' de ')[0];
  if($('calMonthYear'))$('calMonthYear').textContent=calendarMonth.slice(0,4);
  const seq=++calendarSeq;
  const keys=[GT.monthOffsetKey(calendarMonth,-1),calendarMonth,GT.monthOffsetKey(calendarMonth,1)];
  let months;
  try{months=loadMissing?await collectMonthRows(keys):keys.map(key=>({key,rows:globalMonthsCache.get(key)||(key===month?entries.filter(x=>x.mes===month):[])}));}
  catch(error){if(seq===calendarSeq)grid.innerHTML='<div class="empty">Não consegui carregar o mês: '+safe(error.message)+'</div>';return;}
  if(seq!==calendarSeq)return;
  const allItems=months.flatMap(({rows})=>rows);
  const monthItems=allItems.filter(item=>item.mes===calendarMonth);
  const today=calendarTodayKey();
  if(!calendarSelected||calendarSelected.slice(0,7)!==calendarMonth){
    const firstDue=monthItems.filter(item=>normalizeVenceEm(item.venceEm)).map(item=>normalizeVenceEm(item.venceEm)).sort()[0];
    calendarSelected=today.slice(0,7)===calendarMonth?today:(firstDue||calendarMonth+'-01');
  }
  const model=GT.calendarModel(calendarMonth,monthItems.map(item=>({...item,venceEm:normalizeVenceEm(item.venceEm)})),today);
  grid.innerHTML=model.cells.map(cell=>{
    if(!cell.inMonth)return '<span class="cal-day empty" aria-hidden="true"></span>';
    const dots=cell.dots.map(kind=>'<span class="cal-dot '+kind+'"></span>').join('');
    return '<button type="button" class="cal-day'+(cell.isToday?' today':'')+(cell.date===calendarSelected?' selected':'')
      +'" data-cal-day="'+cell.date+'" role="gridcell" aria-pressed="'+(cell.date===calendarSelected)+'" aria-label="Dia '+cell.day+(cell.count?', '+cell.count+' vencimento(s)':'')+'">'
      +'<span class="cal-day-num">'+cell.day+'</span><span class="cal-dots">'+dots+'</span></button>';
  }).join('');
  grid.querySelectorAll('[data-cal-day]').forEach(btn=>btn.addEventListener('click',()=>{
    calendarSelected=btn.dataset.calDay;void renderCalendar(false);
  }));
  const selectedDate=new Date(calendarSelected+'T12:00:00');
  const dayLabel=selectedDate.toLocaleDateString('pt-BR',{weekday:'long',day:'numeric',month:'long'});
  if($('calDayTitle'))$('calDayTitle').textContent=dayLabel.charAt(0).toUpperCase()+dayLabel.slice(1);
  const dayItems=allItems.filter(item=>normalizeVenceEm(item.venceEm)===calendarSelected)
    .sort((a,b)=>(a.pago?1:0)-(b.pago?1:0)||Number(b.valor)-Number(a.valor));
  const fmt=v=>privacyMode?maskedMoney(v):money(v);
  const hint=$('calDayHint');
  if(hint){
    const pendingDue=dayItems.some(item=>item.tipo!=='Entrada'&&!item.pago);
    hint.className='cal-day-hint'+(pendingDue&&calendarSelected<today?' due-late':pendingDue&&calendarSelected===today?' due-today':'');
    hint.textContent=pendingDue&&calendarSelected<today?'Venceu neste dia'
      :pendingDue&&calendarSelected===today?'Vence hoje'
      :dayItems.length?dayItems.length+(dayItems.length===1?' lançamento':' lançamentos'):'';
  }
  const list=$('calDayList');
  if(list){
    list.innerHTML=dayItems.length?dayItems.map(calTxHTML).join(''):'<div class="cal-empty">Nada vence neste dia.</div>';
    bindGlobalRows(list,dayItems);
  }
  /* Card Na semana: total a vencer, próxima conta depois do dia
     selecionado e se o resto da semana está livre. */
  const dated=allItems.map(item=>({...item,venceEm:normalizeVenceEm(item.venceEm)}));
  const week=GT.weekDueTotal(dated,calendarSelected);
  if($('calWeekTotal'))$('calWeekTotal').textContent=fmt(week.total);
  if($('calWeekHint'))$('calWeekHint').textContent=week.count
    ?'a vencer nesta semana · '+week.count+(week.count===1?' conta':' contas')
    :'Nada a vencer nesta semana.';
  const weekPending=dated.filter(item=>item.tipo!=='Entrada'&&!item.pago&&item.venceEm&&item.venceEm>=week.start&&item.venceEm<=week.end)
    .sort((a,b)=>a.venceEm<b.venceEm?-1:a.venceEm>b.venceEm?1:Number(b.valor)-Number(a.valor));
  const next=weekPending.find(item=>item.venceEm>calendarSelected);
  const nextBox=$('calWeekNext');
  if(nextBox){
    nextBox.hidden=!next;
    if(next){
      const nextDate=new Date(next.venceEm+'T12:00:00');
      const weekday=nextDate.toLocaleDateString('pt-BR',{weekday:'short'}).replace('.','');
      const name=decodeCategory(next.categoria).description||'Sem descrição';
      if($('calWeekNextLabel'))$('calWeekNextLabel').textContent=weekday.charAt(0).toUpperCase()+weekday.slice(1)+' '+nextDate.getDate()+' · '+name;
      if($('calWeekNextValue'))$('calWeekNextValue').textContent=fmt(next.valor);
      const after=weekPending.filter(item=>item.venceEm>next.venceEm).length;
      if($('calWeekNextSub'))$('calWeekNextSub').textContent=after
        ?'E mais '+after+(after===1?' conta':' contas')+' depois dela.'
        :'Resto da semana livre.';
    }
  }
  /* Faixa das pendentes sem data: é o motivo da tela parecer vazia. */
  const noDate=monthItems.filter(item=>item.tipo!=='Entrada'&&!item.pago&&!item._virtual&&!normalizeVenceEm(item.venceEm));
  const strip=$('calNoDate');
  if(strip){
    strip.hidden=!noDate.length;
    if(noDate.length&&$('calNoDateText'))$('calNoDateText').textContent=noDate.length+(noDate.length===1?' conta pendente sem data de vencimento':' contas pendentes sem data de vencimento');
  }
}

function advState(){
  const cats=[...document.querySelectorAll('#advCats input:checked')].map(i=>i.value);
  return {nature:$('advNature')?.value||'',maxOn:!!$('advMaxOn')?.checked,max:Number($('advMax')?.value||10000),cats,starOnly:!!$('advStarOnly')?.checked};
}
function renderFullList(monthEntries){
  monthEntries=monthEntries||entries.filter(x=>x.mes===month);
  const adv=advState();
  let list=monthEntries.filter(item=>{
    const info=decodeCategory(item.categoria);
    if(item.tipo==='Entrada')return false; // tela Despesas: entradas ficam na tela Entradas
    if(chipFilter==='pend'&&item.pago)return false;
    if(chipFilter==='paid'&&!item.pago)return false;
    if(chipFilter==='star'&&!info.important)return false;
    if(adv.nature&&info.nature.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')!==adv.nature)return false;
    if(adv.maxOn&&Number(item.valor)>adv.max)return false;
    if(adv.cats.length&&!adv.cats.includes(catLabel(item)))return false;
    if(adv.starOnly&&!info.important)return false;
    return true;
  });
  const q=searchText($('searchInput')?.value||'');
  if(q){
    list=list.filter(item=>{
      const info=decodeCategory(item.categoria);
      const text=searchText([info.description,catDisplay(catLabel(item)),item.pessoa,item.pago?'pago':'pendente',money(item.valor)].join(' '));
      const digits=q.replace(/\D/g,'');
      return text.includes(q)||(digits.length>=2&&text.replace(/\D/g,'').includes(digits));
    });
  }
  if($('visibleCount'))$('visibleCount').textContent=list.length+' despesa(s) visível(is) em '+monthLabel(month);
  if($('expenseSummary')){const exp=monthEntries.filter(x=>x.tipo!=='Entrada');const tot=exp.reduce((a,x)=>a+Number(x.valor||0),0);const pendList=exp.filter(x=>!x.pago);const pend=pendList.reduce((a,x)=>a+Number(x.valor||0),0);const paid=tot-pend;const starList=exp.filter(x=>decodeCategory(x.categoria).important);const cnt=(n,one,many)=>n+' '+(n===1?one:many);setMoney($('expPending'),pend);if($('expPendingHint'))$('expPendingHint').textContent=cnt(pendList.length,'conta','contas');setMoney($('expPaid'),paid);if($('expPaidHint'))$('expPaidHint').textContent=cnt(exp.length-pendList.length,'conta','contas');setMoney($('expTotal'),tot);if($('expTotalHint'))$('expTotalHint').textContent=cnt(exp.length,'despesa','despesas');setMoney($('expStar'),starList.reduce((a,x)=>a+Number(x.valor||0),0));if($('expStarHint'))$('expStarHint').textContent=cnt(starList.length,'conta','contas');const fmt=v=>privacyMode?maskedMoney(v):money(v);$('expenseSummary').innerHTML='<span class="sum-desktop">Total do mês <strong class="num">'+fmt(tot)+'</strong></span><span class="sum-desktop">Pendente <strong class="num">'+fmt(pend)+'</strong></span><span class="sum-desktop">Já pago <strong class="num">'+fmt(paid)+'</strong></span><span class="sum-mobile"><small>Falta pagar</small><strong class="num">'+fmt(pend)+'</strong></span><span class="sum-mobile sum-mobile-paid"><small>Já pago</small><strong class="num">'+fmt(paid)+'</strong></span>';}
  if(bulkMonth&&bulkMonth!==month)exitBulkSelection();
  if($('fullList')){$('fullList').innerHTML=listHTML(list,'Nenhuma despesa encontrada.',true);bindTxRows($('fullList'));syncBulkUi();}
  const count=(adv.nature?1:0)+(adv.maxOn?1:0)+adv.cats.length+(adv.starOnly?1:0);
  const badge=$('advCount'); if(badge){badge.hidden=!count;badge.style.display=count?'':'none';badge.textContent=count;}
  if($('filterSummary'))$('filterSummary').textContent=count?count+' filtro(s) avançado(s) ativo(s).':'';
}
function renderIncome(monthEntries,totals){
  totals=totals||calculateMonthlyTotals(monthEntries);
  setMoney($('incReceived'),totals.receivedIncomeTotal); if($('incReceivedHint'))$('incReceivedHint').textContent=totals.receivedIncomes.length+' entradas';
  setMoney($('incPending'),totals.pendingIncomeTotal); if($('incPendingHint'))$('incPendingHint').textContent=totals.pendingIncomes.length+' entradas';
  setMoney($('incTotal'),totals.incomeTotal); if($('incTotalHint'))$('incTotalHint').textContent=totals.incomes.length+' entradas';
  setMoney($('incForecast'),totals.availableAfterPaid);
  const incStarList=totals.incomes.filter(item=>decodeCategory(item.categoria).important);setMoney($('incStar'),incStarList.reduce((a,x)=>a+Number(x.valor||0),0));if($('incStarHint'))$('incStarHint').textContent=incStarList.length+(incStarList.length===1?' entrada':' entradas');
  let list=totals.incomes.filter(item=>{
    if(incomeChipFilter==='pend'&&item.pago)return false;
    if(incomeChipFilter==='paid'&&!item.pago)return false;
    if(incomeChipFilter==='star'&&!decodeCategory(item.categoria).important)return false;
    return true;
  });
  const q=searchText($('incomeSearch')?.value||'');
  if(q)list=list.filter(item=>searchText(decodeCategory(item.categoria).description+' '+item.pessoa).includes(q));
  if($('incomeList')){$('incomeList').innerHTML=listHTML(list,'Nenhuma entrada neste mês.');bindTxRows($('incomeList'));}
}

/* ===== Categorias (gestão) ===== */
const CUSTOM_CATEGORIES_KEY='meuDinheiro.customCategories.v1';
function customCategories(){try{const v=JSON.parse(localStorage.getItem(CUSTOM_CATEGORIES_KEY)||'[]');return Array.isArray(v)?v.filter(x=>typeof x==='string'&&x.trim()):[];}catch(_){return[];}}
function saveCustomCategories(list){try{localStorage.setItem(CUSTOM_CATEGORIES_KEY,JSON.stringify(list));}catch(_){}}
function allCategories(){
  const base=Object.keys(EXPENSE_CATEGORY_META);
  const extra=customCategories().filter(c=>!base.includes(c)&&c!=='Sem categoria');
  return [...base,...extra,'Sem categoria'];
}
function renderCatSelect(){
  const sel=$('expenseCategory'); if(!sel)return;
  const current=sel.value;
  sel.innerHTML='<option value="">Sem categoria</option>'+allCategories().filter(c=>c!=='Sem categoria').map(c=>'<option value="'+safe(c)+'">'+safe(catDisplay(c))+'</option>').join('');
  if(current)sel.value=current;
}
let renamingCat='', deletingCat='', expandedCat='', catPanelOpen=false;
function renderCatManage(monthEntries){
  renderCatSelect();
  const host=$('catManageList'); if(!host)return;
  const cats=allCategories();
  const countEl=$('catCount');
  if(countEl)countEl.textContent=(cats.length-1)+' categorias';
  const panel=$('catPanel'), toggle=$('catToggle');
  if(panel)panel.hidden=!catPanelOpen;
  if(toggle)toggle.setAttribute('aria-expanded',catPanelOpen?'true':'false');
  monthEntries=monthEntries||entries.filter(x=>x.mes===month);
  host.innerHTML=cats.map(cat=>{
    const rows=monthEntries.filter(x=>x.tipo!=='Entrada'&&catLabel(x)===cat);
    const total=rows.reduce((s,x)=>s+Number(x.valor),0);
    const protectedCat=cat==='Sem categoria';
    const expanded=!protectedCat&&(expandedCat===cat||renamingCat===cat||deletingCat===cat);
    let actions='';
    if(expanded){
      if(renamingCat===cat)actions='<input class="cat-rename-input" id="catRenameInput" value="'+safe(catDisplay(cat))+'" maxlength="30"><button type="button" class="mini-btn solid" data-cat-rename-save="'+safe(cat)+'">Salvar</button><button type="button" class="mini-btn" data-cat-cancel>Cancelar</button>';
      else if(deletingCat===cat)actions='<span style="font-weight:700;color:var(--red)">Excluir e mover lançamentos para “Sem categoria”?</span><button type="button" class="mini-btn danger" data-cat-delete-confirm="'+safe(cat)+'">Confirmar exclusão</button><button type="button" class="mini-btn" data-cat-cancel>Cancelar</button>';
      else actions='<button type="button" class="mini-btn" data-cat-rename="'+safe(cat)+'">Renomear</button><button type="button" class="mini-btn danger" data-cat-delete="'+safe(cat)+'">Excluir</button>';
    }
    const meta='<span class="cat-manage-meta">'+rows.length+' · <span class="money" data-v="'+total+'">'+(privacyMode?maskedMoney(total):money(total))+'</span></span>';
    const head=protectedCat
      ? '<div class="cat-manage-head"><span class="set-name">'+safe(catDisplay(cat))+'</span>'+meta+'</div>'
      : '<button type="button" class="cat-manage-head" data-cat-expand="'+safe(cat)+'" aria-expanded="'+(expanded?'true':'false')+'"><span class="set-name">'+safe(catDisplay(cat))+'</span>'+meta+'<svg class="cat-chevron'+(expanded?' open':'')+'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>';
    return '<div class="cat-manage-row">'+head
      +(actions?'<div class="cat-manage-actions">'+actions+'</div>':'')+'</div>';
  }).join('');
  host.querySelectorAll('[data-cat-expand]').forEach(b=>b.addEventListener('click',()=>{
    const cat=b.dataset.catExpand;
    if(expandedCat===cat&&renamingCat!==cat&&deletingCat!==cat)expandedCat='';
    else expandedCat=cat;
    if(renamingCat&&renamingCat!==cat)renamingCat='';
    if(deletingCat&&deletingCat!==cat)deletingCat='';
    render();
  }));
  host.querySelectorAll('[data-cat-rename]').forEach(b=>b.addEventListener('click',()=>{renamingCat=b.dataset.catRename;deletingCat='';expandedCat=renamingCat;render();$('catRenameInput')?.focus();}));
  host.querySelectorAll('[data-cat-delete]').forEach(b=>b.addEventListener('click',()=>{deletingCat=b.dataset.catDelete;renamingCat='';expandedCat=deletingCat;render();}));
  host.querySelectorAll('[data-cat-cancel]').forEach(b=>b.addEventListener('click',()=>{renamingCat='';deletingCat='';render();}));
  host.querySelectorAll('[data-cat-rename-save]').forEach(b=>b.addEventListener('click',()=>renameCategory(b.dataset.catRenameSave,$('catRenameInput')?.value||'')));
  host.querySelectorAll('[data-cat-delete-confirm]').forEach(b=>b.addEventListener('click',()=>deleteCategory(b.dataset.catDeleteConfirm)));
  // filtros avançados de categorias
  const adv=$('advCats');
  if(adv&&!adv.children.length){
    adv.innerHTML=allCategories().map(c=>'<label class="check-pill"><input type="checkbox" value="'+safe(c)+'"> '+safe(catDisplay(c))+'</label>').join('');
    adv.querySelectorAll('input').forEach(i=>i.addEventListener('change',()=>renderFullList()));
  }
}
async function reclassifyCategory(oldName,newName){
  // Varre uma janela ampla de meses e atualiza os afetados pelo fluxo real.
  let changed=0;
  const start=monthOffset(month,-35), end=monthOffset(month,35);
  const rows=await fetchMonthRange(start,end);
  for(const row of rows){
    if(row.tipo==='Entrada'||catLabel(row)!==oldName)continue;
    const info=decodeCategory(row.categoria);
    const marker=/^[A-Za-z]+$/.test(newName)?newName:'';
    const categoria=encodeCategory(info.description,info.nature||'Fixa',row.tipo,info.important,info.seriesId,info.seriesEnd,marker,info.paymentCode,info.paymentKind,info.installmentStart,info.installmentCount);
    await sendRawSave({...row,categoria,categoriaDespesa:newName==='Sem categoria'?'':newName},row);
    changed++;
  }
  /* Programações com essa categoria acompanham, senão a desenhada volta. */
  if(typeof schedulesSupported==='function'&&schedulesSupported()&&window.__scheduleStore){
    for(const schedule of window.__scheduleStore.schedules){
      if(schedule.categoriaDespesa===oldName){
        await saveScheduleFlow({...schedule,categoriaDespesa:newName==='Sem categoria'?'':newName},schedule.revision);
      }
    }
  }
  return changed;
}
async function renameCategory(oldName,newRaw){
  const newName=String(newRaw||'').trim().slice(0,30);
  if(!newName){toast('Informe o novo nome da categoria.',true);return;}
  if(allCategories().some(c=>searchText(catDisplay(c))===searchText(newName)&&c!==oldName)){toast('Já existe uma categoria com esse nome.',true);return;}
  try{
    toast('Renomeando categoria…');
    const changed=await reclassifyCategory(oldName,newName);
    const custom=customCategories().filter(c=>c!==oldName);
    if(!EXPENSE_CATEGORY_META[newName])custom.push(newName);
    saveCustomCategories(custom);
    renamingCat=''; expandedCat='';
    toast('Categoria renomeada. '+changed+' lançamento(s) atualizado(s).');
    await load();
  }catch(err){toast('Não foi possível renomear: '+err.message,true);}
}
async function deleteCategory(name){
  try{
    toast('Excluindo categoria…');
    const changed=await reclassifyCategory(name,'Sem categoria');
    saveCustomCategories(customCategories().filter(c=>c!==name));
    deletingCat=''; expandedCat='';
    toast('Categoria excluída. '+changed+' lançamento(s) movido(s) para “Sem categoria”.');
    await load();
  }catch(err){toast('Não foi possível excluir: '+err.message,true);}
}
/* ===== Conta Google (render) ===== */
function renderGoogleAccount(account){
  const name=$('googleAccountName'), status=$('googleAccountStatus'), out=$('googleAccountSignOut'), btn=$('googleSignInButton');
  if(account&&account.email){
    if(name)name.textContent=account.name||'Conta Google';
    if(status)status.textContent=account.email+' · só identificação';
    if(out)out.hidden=false; if(btn)btn.hidden=true;
  }else{
    if(name)name.textContent='Conta Google';
    if(status)status.textContent='Só identificação — sem acesso a Drive ou planilhas';
    if(out)out.hidden=true; if(btn)btn.hidden=false;
  }
  if(typeof renderPrefsBackupStatus==='function')renderPrefsBackupStatus();
}
/* ===== Atualizações ===== */
function appUpdateDismissed(key){
  if(appUpdateDismissedVersion===key)return true;
  try{return localStorage.getItem('md-update-dismissed')===key;}catch(_){return false;}
}
function showAppUpdate(release,force=false){
  appUpdatePending=release;
  if(!force&&appUpdateDismissed(release.key))return;
  if($('updateCurrentVersion'))$('updateCurrentVersion').textContent='v'+APP_VERSION;
  if($('updateNewVersion'))$('updateNewVersion').textContent='v'+release.version;
  const notes=$('updateReleaseNotes');
  if(notes){const raw=Array.isArray(release.notes)?release.notes[0]:release.notes;notes.textContent=raw||'Melhorias e ajustes no aplicativo.';}
  const banner=$('updateBanner');
  if(banner&&banner.hidden){banner.hidden=false;requestAnimationFrame(()=>banner.classList.add('show'));}
}
function closeAppUpdate(){
  const banner=$('updateBanner');
  if(banner){banner.classList.remove('show');setTimeout(()=>banner.hidden=true,180);}
}
function setUpdatePigState(state){
  const row=$('manualUpdateCheck'); if(row)row.dataset.updateState=state;
}
async function checkForAppUpdate(manual=false){
  if(appUpdateCheckRunning)return;
  appUpdateCheckRunning=true;
  const desc=$('updateDesc');
  const startedAt=Date.now();
  if(manual){setUpdatePigState('search');if(desc)desc.textContent='Procurando atualização…';}
  try{
    const res=await fetch('./version.json?check='+Date.now(),{cache:'no-store'});
    if(!res.ok)throw new Error('consulta falhou');
    const release=await res.json();
    if(!release||release.ready!==true||!validAppVersion(release.version))throw new Error('versão não pronta');
    if(manual){const wait=1000-(Date.now()-startedAt);if(wait>0)await new Promise(r=>setTimeout(r,wait));}
    if(compareAppVersions(release.version,APP_VERSION)>0){
      setUpdatePigState('new');
      if(desc)desc.textContent='Nova versão v'+release.version+' disponível';
      showAppUpdate({type:'shared',version:release.version,notes:release.notes,key:'shared:'+release.version},manual);
    }else{setUpdatePigState('ok');if(desc)desc.textContent='Você já está na versão mais recente (v'+APP_VERSION+')';}
  }catch(_){setUpdatePigState('ok');if(desc)desc.textContent='Não foi possível verificar agora. Confira a conexão.';}
  finally{appUpdateCheckRunning=false;}
}
function initAppUpdateChecker(){
  if($('updateDesc'))$('updateDesc').textContent='Versão atual v'+APP_VERSION+' · toque para verificar';
  $('manualUpdateCheck')?.addEventListener('click',()=>checkForAppUpdate(true));
  $('updateLaterBtn')?.addEventListener('click',()=>{
    if(appUpdatePending){
      appUpdateDismissedVersion=appUpdatePending.key;
      try{localStorage.setItem('md-update-dismissed',appUpdatePending.key);}catch(_){}
    }
    closeAppUpdate();
  });
  $('updateNowBtn')?.addEventListener('click',async()=>{
    const btn=$('updateNowBtn'); if(btn)btn.disabled=true;
    const fb=$('updateActionFeedback'); if(fb){fb.hidden=false;fb.textContent='Atualizando…';}
    const target=appUpdatePending?.version||'';
    try{
      if(appUpdatePending)await window.applyAppUpdateThroughServiceWorker?.(appUpdatePending);
    }catch(err){
      // Uma tentativa forçada por versão: limpa o cache e recarrega,
      // em vez de deixar o card travado. Sem loop.
      let tried=''; try{tried=sessionStorage.getItem('md-update-tried')||'';}catch(_){}
      if(tried===target){if(fb)fb.textContent='Não foi possível atualizar: '+err.message;if(btn)btn.disabled=false;return;}
      try{sessionStorage.setItem('md-update-tried',target);}catch(_){}
      try{const keys=await caches.keys();await Promise.all(keys.filter(k=>k.startsWith('gastos-app-shell-')).map(k=>caches.delete(k)));}catch(_){}
    }
    const url=new URL(window.location.href);url.searchParams.set('_app_update',target||'1');
    window.location.replace(url.toString());
  });
  if('serviceWorker' in navigator){
    navigator.serviceWorker.getRegistration().then(reg=>{
      if(!reg)return;
      if(reg.waiting&&navigator.serviceWorker.controller)checkForAppUpdate(false);
      reg.addEventListener('updatefound',()=>{
        const worker=reg.installing;
        worker?.addEventListener('statechange',()=>{
          if(worker.state==='installed'&&navigator.serviceWorker.controller)checkForAppUpdate(false);
        });
      });
    }).catch(()=>{});
  }
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkForAppUpdate(false);});
  setTimeout(()=>checkForAppUpdate(false),4000);
  setInterval(()=>{if(!document.hidden)checkForAppUpdate(false);},5*60*1000);
}
/* ===== Conexão ===== */
async function testConnection(){
  const url=($('apiUrl')?.value||'').trim();
  if(!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)){message('connectionMessage','Informe uma URL válida do Google Apps Script (…/exec).',true);return;}
  message('connectionMessage','Testando conexão…');
  try{
    const rows=await fetchMonthEntriesRaw(month,url);
    message('connectionMessage','Conexão OK. A planilha respondeu ('+(Array.isArray(rows)?rows.length:0)+' lançamento(s) neste mês).');
  }catch(err){message('connectionMessage','Não foi possível conectar: '+err.message,true);}
}
function saveConnection(){
  const url=($('apiUrl')?.value||'').trim();
  if(!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)){message('connectionMessage','Informe uma URL válida do Google Apps Script (…/exec).',true);return;}
  try{localStorage.setItem(STORAGE_KEY,url);}catch(_){}
  message('connectionMessage','URL salva. Sincronizando…');
  void load();
}
/* ===== Bindings ===== */
window.initProfileUIBindings=function(){
  document.querySelectorAll('[data-nav]').forEach(b=>b.addEventListener('click',()=>{switchView(b.dataset.nav);if(b.dataset.nav==='busca')setTimeout(()=>$('globalSearchInput')?.focus(),60);}));
  document.querySelectorAll('[data-month-shift]').forEach(b=>b.addEventListener('click',()=>shiftMonth(Number(b.dataset.monthShift))));
  document.querySelectorAll('.eye-toggle').forEach(b=>b.addEventListener('click',()=>setPrivacyMode(!privacyMode)));
  const sync=async()=>{if(typeof setSyncSignal==='function')setSyncSignal('syncing','Sincronizando…');try{if(typeof syncOutbox==='function')await syncOutbox();}catch(_){}void load();};
  $('syncBtnTop')?.addEventListener('click',sync);
  $('syncBtnSide')?.addEventListener('click',sync);
  $('syncRow')?.addEventListener('click',sync);
  $('pendingDismiss')?.addEventListener('click',()=>$('pendingBanner')?.classList.remove('show'));
  $('appBannerBtn')?.addEventListener('click',()=>{switchView('ajustes');$('apiUrl')?.focus();});
  /* Menu rápido: flutuante no celular e "+ Novo lançamento" na lateral abrem o mesmo menu. */
  let quickTrigger=null;
  const quickMenu=$('quickMenu'),quickScrim=$('quickScrim');
  const closeQuickMenu=(returnFocus=false)=>{
    if(!quickMenu||quickMenu.hidden)return;
    quickMenu.hidden=true;
    if(quickScrim)quickScrim.hidden=true;
    [$('fabBtn'),$('sideNew')].forEach(b=>b?.setAttribute('aria-expanded','false'));
    if(returnFocus)quickTrigger?.focus();
  };
  const openQuickMenu=trigger=>{
    if(!quickMenu)return;
    if(!quickMenu.hidden&&quickTrigger===trigger){closeQuickMenu(true);return;}
    quickTrigger=trigger;
    quickMenu.hidden=false;
    if(quickScrim)quickScrim.hidden=false;
    [$('fabBtn'),$('sideNew')].forEach(b=>b?.setAttribute('aria-expanded',String(b===trigger)));
    const r=trigger.getBoundingClientRect(),w=quickMenu.offsetWidth,h=quickMenu.offsetHeight;
    const isFab=trigger.id==='fabBtn';
    let left=isFab?r.right-w:r.left;
    left=Math.max(12,Math.min(left,window.innerWidth-w-12));
    let top=isFab?r.top-h-12:r.bottom+10;
    if(top+h>window.innerHeight-12)top=Math.max(12,r.top-h-10);
    quickMenu.style.left=left+'px';
    quickMenu.style.top=top+'px';
    quickMenu.querySelector('button')?.focus();
  };
  window.closeQuickMenu=closeQuickMenu;
  $('fabBtn')?.addEventListener('click',e=>openQuickMenu(e.currentTarget));
  $('sideNew')?.addEventListener('click',e=>openQuickMenu(e.currentTarget));
  quickScrim?.addEventListener('click',()=>closeQuickMenu(true));
  quickMenu?.addEventListener('click',e=>{
    const b=e.target.closest('[data-quick]');
    if(!b)return;
    const action=b.dataset.quick;
    closeQuickMenu(false);
    if(action==='expense')openSheet(null,'Gasto');
    else if(action==='income')openSheet(null,'Entrada');
    else if(action==='quick-expense'){openSheet(null,'Gasto');window.startQuickExpense?.();}
    else if(action==='paste-receipt')window.openPasteReceiptPicker?.();
    else if(action==='inbox-receipts')window.openInboxPicker?.();
    else if(action==='report')exportMonthPdf();
  });
  quickMenu?.addEventListener('keydown',e=>{
    if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;
    e.preventDefault();
    const items=[...quickMenu.querySelectorAll('button')];
    const i=items.indexOf(document.activeElement);
    const next=e.key==='ArrowDown'?(i+1)%items.length:(i-1+items.length)%items.length;
    items[next]?.focus();
  });
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&quickMenu&&!quickMenu.hidden)closeQuickMenu(true);
  });
  window.addEventListener('resize',()=>closeQuickMenu(false));
  $('shortcutSearch')?.addEventListener('click',()=>{switchView('busca');setTimeout(()=>$('globalSearchInput')?.focus(),60);});
  $('shortcutCalendar')?.addEventListener('click',()=>switchView('vencimentos'));
  let globalSearchTimer;
  $('globalSearchInput')?.addEventListener('input',()=>{clearTimeout(globalSearchTimer);globalSearchTimer=setTimeout(()=>void renderGlobalSearch(),250);});
  $('calPrev')?.addEventListener('click',()=>{calendarMonth=window.MDGlobalTools.monthOffsetKey(calendarMonth||month,-1);calendarSelected='';void renderCalendar();});
  $('calNext')?.addEventListener('click',()=>{calendarMonth=window.MDGlobalTools.monthOffsetKey(calendarMonth||month,1);calendarSelected='';void renderCalendar();});
  $('calNoDate')?.addEventListener('click',async()=>{
    if(calendarMonth&&calendarMonth!==month){
      month=calendarMonth;saveCurrentMonth();entries=[];
      await load();
      document.dispatchEvent(new CustomEvent('monthchange',{detail:{month}}));
    }
    switchView('lancamentos');
    document.querySelector('[data-filter="pend"]')?.click();
  });
  $('shortcutPdf')?.addEventListener('click',exportMonthPdf);
  /* Atalhos do desktop: cada um cai no filtro, tela ou ação certa. */
  const shortcutFilter=filter=>{switchView('lancamentos');document.querySelector(`[data-filter="${filter}"]`)?.click();};
  $('shortcutPending')?.addEventListener('click',()=>shortcutFilter('pend'));
  $('shortcutStar')?.addEventListener('click',()=>shortcutFilter('star'));
  $('shortcutSchedules')?.addEventListener('click',()=>{
    openSheet(null,'Gasto');
    setTimeout(()=>$('repeatMonthly')?.scrollIntoView({block:'center',behavior:'smooth'}),80);
  });
  $('shortcutQuick')?.addEventListener('click',()=>{openSheet(null,'Gasto');window.startQuickExpense?.();});
  $('shortcutEmail')?.addEventListener('click',()=>void sendWeeklyReportTest());
  $('shortcutSync')?.addEventListener('click',sync);
  $('searchInput')?.addEventListener('input',()=>renderFullList());
  $('incomeSearch')?.addEventListener('input',()=>renderIncome(entries.filter(x=>x.mes===month)));
  document.querySelectorAll('[data-filter]').forEach(b=>b.addEventListener('click',()=>{
    chipFilter=b.dataset.filter;
    document.querySelectorAll('[data-filter]').forEach(x=>x.classList.toggle('active',x===b));
    renderFullList();
  }));
  document.querySelectorAll('[data-ifilter]').forEach(b=>b.addEventListener('click',()=>{
    incomeChipFilter=b.dataset.ifilter;
    document.querySelectorAll('[data-ifilter]').forEach(x=>x.classList.toggle('active',x===b));
    renderIncome(entries.filter(x=>x.mes===month));
  }));
  $('advToggle')?.addEventListener('click',()=>{const p=$('advPanel');if(p)p.hidden=!p.hidden;});
  $('advNature')?.addEventListener('change',()=>renderFullList());
  $('advMax')?.addEventListener('input',()=>{if($('advMaxLabel'))$('advMaxLabel').textContent=money(Number($('advMax').value));renderFullList();});
  $('advMaxOn')?.addEventListener('change',()=>renderFullList());
  $('advStarOnly')?.addEventListener('change',()=>renderFullList());
  $('advApply')?.addEventListener('click',()=>renderFullList());
  $('advClear')?.addEventListener('click',()=>{
    if($('advNature'))$('advNature').value='';
    if($('advMax'))$('advMax').value=10000;
    if($('advMaxLabel'))$('advMaxLabel').textContent=money(10000);
    if($('advMaxOn'))$('advMaxOn').checked=false;
    if($('advStarOnly'))$('advStarOnly').checked=false;
    document.querySelectorAll('#advCats input').forEach(i=>i.checked=false);
    renderFullList();
  });
  $('budgetSave')?.addEventListener('click',async()=>{
    const target=parseAmountField($('budgetInput')?.value||'');
    if(!(target>0)){toast('Informe uma meta maior que zero.',true);return;}
    saveMonthlyBudgetLocal(month,target); render(); toast('Meta salva neste aparelho');
  });
  // tema (segmentado da prévia)
  document.querySelectorAll('[data-theme-set]').forEach(b=>b.addEventListener('click',()=>{
    appSettings.appearance=b.dataset.themeSet==='auto'?'system':b.dataset.themeSet;
    applyAppearance(); saveAppSettings();
  }));
  $('connectBtn')?.addEventListener('click',saveConnection);
  $('copyApiUrlBtn')?.addEventListener('click',async()=>{
    const btn=$('copyApiUrlBtn'), url=($('apiUrl')?.value||'').trim();
    if(!url){toast('Não há URL para copiar.',true);return;}
    try{
      await navigator.clipboard.writeText(url);
      if(btn){btn.textContent='Copiado';setTimeout(()=>{btn.textContent='Copiar';},1600);}
      toast('URL copiada.');
    }catch(_){$('apiUrl')?.select();toast('Selecione e copie a URL.',true);}
  });
  $('apiTestBtn')?.addEventListener('click',testConnection);
  $('catToggle')?.addEventListener('click',()=>{catPanelOpen=!catPanelOpen;if(!catPanelOpen){expandedCat='';renamingCat='';deletingCat='';}render();});
  $('catClose')?.addEventListener('click',()=>{catPanelOpen=false;expandedCat='';renamingCat='';deletingCat='';render();$('catToggle')?.focus();});
  $('addCatBtn')?.addEventListener('click',()=>{
    const name=($('newCatInput')?.value||'').trim().slice(0,30);
    if(!name){toast('Informe o nome da categoria.',true);return;}
    if(allCategories().some(c=>searchText(catDisplay(c))===searchText(name))){toast('Já existe uma categoria com esse nome.',true);return;}
    const custom=customCategories(); custom.push(name); saveCustomCategories(custom);
    if($('newCatInput'))$('newCatInput').value='';
    const adv=$('advCats'); if(adv)adv.innerHTML='';
    expandedCat=name; render(); toast('Categoria adicionada.');
  });
  $('voiceBtn')?.addEventListener('click',startVoiceEntry);
  // pagamento: copiar/limpar/detectar tipo
  const updatePayKind=()=>{
    const code=($('paymentCodeInput')?.value||'').trim();
    const kind=!code?'':(/^\d{44,47}$/.test(code.replace(/[\s.]/g,''))?'Boleto':'Pix');
    if($('paymentCodeKind'))$('paymentCodeKind').textContent=kind;
    if($('paymentCodeStatus'))$('paymentCodeStatus').textContent=code?'Código informado. Salve a conta para guardar.':'Nenhum código salvo nesta conta.';
  };
  $('paymentCodeInput')?.addEventListener('input',updatePayKind);
  $('copyPaymentBtn')?.addEventListener('click',async()=>{
    const code=($('paymentCodeInput')?.value||'').trim();
    if(!code){toast('Não há código para copiar.',true);return;}
    try{await navigator.clipboard.writeText(code);toast('Código copiado.');}
    catch(_){$('paymentCodeInput').select();toast('Selecione e copie o código.',true);}
  });
  $('clearPaymentBtn')?.addEventListener('click',()=>{const i=$('paymentCodeInput');if(i){i.value='';i.dispatchEvent(new Event('input',{bubbles:true}));}updatePayKind();});
  // formulário: toggles de repetição/parcelas
  const syncRecur=()=>{
    const repeat=!!$('repeatMonthly')?.checked, parc=!!$('deferredInstallments')?.checked;
    if($('recurrenceUntilWrap'))$('recurrenceUntilWrap').hidden=!repeat;
    if($('monthlyRecurrenceNote'))$('monthlyRecurrenceNote').hidden=!repeat;
    if($('installmentCountWrap'))$('installmentCountWrap').hidden=!parc;
    if($('installmentNote'))$('installmentNote').hidden=!parc;
    if($('dueDayWrap'))$('dueDayWrap').hidden=!(repeat||parc);
    if($('fMonthLabel'))$('fMonthLabel').textContent=parc?'Mês da primeira parcela':'Mês';
  };
  $('repeatMonthly')?.addEventListener('change',syncRecur);
  $('deferredInstallments')?.addEventListener('change',syncRecur);
  document.addEventListener('click',e=>{if(e.target.closest('#overlay'))setTimeout(syncRecur,0);});
  $('fPaidEdit')?.addEventListener('change',async()=>{
    const item=entries.find(x=>String(x.id)===String(editingId)); if(!item)return;
    if(item._virtual){
      if(!$('fPaidEdit').checked)return;
      try{
        const real=await materializeVirtualEntry(item,{pago:true,pagoEm:new Date().toISOString()});
        editingId=real.id;
        editingSnapshot={id:String(real.id),revision:0,mes:real.mes,pessoa:real.pessoa,tipo:real.tipo,categoria:real.categoria,categoriaDespesa:real.categoriaDespesa||'',valor:Number(real.valor),pago:true,venceEm:normalizeVenceEm(real.venceEm)};
        render(); toast('Pagamento atualizado');
      }catch(err){$('fPaidEdit').checked=false;toast('Não foi possível salvar o pagamento: '+err.message,true);}
      return;
    }
    const next=$('fPaidEdit').checked;
    const prevPaid=item.pago, prevPagoEm=item.pagoEm, prevRevision=item.revision;
    item.pago=next; item.pagoEm=next?new Date().toISOString():''; render();
    if(typeof setSyncSignal==='function')setSyncSignal('syncing','Sincronizando…');
    try{await queuePaymentChange(item.id,next,prevPaid,prevRevision,item.pagoEm);}
    catch(err){item.pago=prevPaid;item.pagoEm=prevPagoEm;$('fPaidEdit').checked=prevPaid;render();toast('Não foi possível salvar o pagamento: '+err.message,true);}
  });
  $('closeSheet')?.addEventListener('click',closeSheet);
  window.initEntryFormBindings?.();
  // relógio do cabeçalho (só desktop, centralizado entre título e seletor)
  const tick=()=>{
    const nowDate=new Date();
    document.querySelectorAll('.head-clock-time').forEach(el=>el.textContent=nowDate.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',second:'2-digit'}));
    const rawDate=nowDate.toLocaleDateString('pt-BR',{weekday:'long',day:'numeric',month:'long'});
    const niceDate=rawDate.replace(/(^| de )(\p{L})/gu,(m,prefix,letter)=>prefix+letter.toLocaleUpperCase('pt-BR'));
    document.querySelectorAll('.head-clock-date').forEach(el=>el.textContent=niceDate);
  };
  tick(); setInterval(tick,1000);
  // zoom bloqueado (gestos), como na main
  document.addEventListener('gesturestart',e=>e.preventDefault());
  document.addEventListener('gesturechange',e=>e.preventDefault());
  document.addEventListener('touchmove',e=>{if(e.touches.length>1)e.preventDefault();},{passive:false});
  renderCatSelect();
};
window.isEntrySheetOpen=()=>!$('overlay')?.hidden;
