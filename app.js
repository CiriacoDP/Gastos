
let appServiceWorkerPromise=null;
let appServiceWorkerRegistration=null;
let appServiceWorkerLastCheck=0;
let appServiceWorkerRefreshTimer=null;

function initAppServiceWorker(){appServiceWorkerPromise=Promise.resolve(null);return appServiceWorkerPromise;}


function askServiceWorkerVersion(worker){
 return new Promise(resolve=>{
  if(!worker||typeof MessageChannel==='undefined'){resolve('');return;}
  let finished=false;
  const channel=new MessageChannel();
  const finish=value=>{
   if(finished)return;
   finished=true;
   clearTimeout(timer);
   try{channel.port1.close();channel.port2.close()}catch(error){}
   resolve(value||'');
  };
  const timer=setTimeout(()=>finish(''),700);
  channel.port1.onmessage=event=>finish(event.data?.version||'');
  try{worker.postMessage('GET_APP_VERSION',[channel.port2])}
  catch(error){finish('')}
 });
}

async function waitForAppServiceWorker(registration,maxWait=20000){
 if(!registration||!navigator.serviceWorker)return false;
 // Força uma consulta ao script do Service Worker antes de aguardar a ativação.
 try{await registration.update()}catch(error){}
 const deadline=Date.now()+maxWait;
 while(Date.now()<deadline){
  const active=registration.active||navigator.serviceWorker.controller;
  const activeVersion=await askServiceWorkerVersion(active);
  if(activeVersion===APP_VERSION)return true;
  await new Promise(resolve=>setTimeout(resolve,300));
 }
 return false;
}

function clearAppUpdateHandoff(){
 try{
  const currentUrl=new URL(window.location.href);
  if(currentUrl.searchParams.has('_app_update')){
   currentUrl.searchParams.delete('_app_update');
   currentUrl.searchParams.delete('target');
   window.history.replaceState(null,'',currentUrl.toString());
  }
 }catch(error){}
}


function setDisplayedVersionRows() {
  const updateVersion = $('manualUpdateCurrentVersion');
  if (updateVersion) {
    updateVersion.textContent =
      'Versões instaladas · Shared v' +
      APP_VERSION +
      (APP_PROFILE === 'mobile' ? ' · Mobile v' + APP_PROFILE_VERSION : '');
  }
  const profileLabel = APP_PROFILE === 'mobile' ? 'Mobile' : 'Desktop';
  const rows = [
    { appId: 'settingsAppVersion', serviceId: 'settingsServiceVersion', appLabel: 'Versão do app (' + profileLabel + ')' },
    { appId: 'aboutAppVersion', serviceId: 'aboutServiceVersion', appLabel: 'Versão do app (' + profileLabel + ')' }
  ];
  rows.forEach((item) => {
    const appValue = $(item.appId);
    if (!appValue) return;
    const appRow = appValue.closest('.app-update-current-line');
    if (!appRow) return;
    const appLabel = appRow.querySelector('span');
    if (appLabel) appLabel.textContent = item.appLabel;
    appValue.textContent = 'v' + APP_PROFILE_VERSION;
    let serviceValue = $(item.serviceId);
    if (!serviceValue) {
      const serviceRow = document.createElement('div');
      serviceRow.className = 'app-update-current-line';
      const label = document.createElement('span');
      label.textContent = 'Versão do serviço (Shared)';
      serviceValue = document.createElement('strong');
      serviceValue.id = item.serviceId;
      serviceRow.append(label, serviceValue);
      appRow.insertAdjacentElement('afterend', serviceRow);
    }
    serviceValue.textContent = 'v' + APP_VERSION;
  });
}

function initAppUpdateChecker() {
  appUpdateDismissedVersion = '';
  setDisplayedVersionRows();
  const updatedAt = document.querySelector('[data-header-profile]')?.dataset.appUpdatedAt;
  const updatedTime = updatedAt ? new Date(updatedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
  const updateDate = updatedAt ? new Date(updatedAt) : null;
  const updateDateLabel =
    updateDate && !Number.isNaN(updateDate.getTime())
      ? updateDate.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
      : 'Não disponível';

  if ($('settingsAppUpdatedAt')) $('settingsAppUpdatedAt').textContent = updateDateLabel;
  if ($('headerAppVersion')) $('headerAppVersion').textContent = updatedTime ? 'Atualizado às ' + updatedTime : '';
  if ($('sidebarAppVersion')) $('sidebarAppVersion').textContent = updatedTime ? 'Atualizado às ' + updatedTime : '';

  if (APP_PROFILE === 'mobile') window.initMobileAppUpdateBindings?.();
  else window.initDesktopAppUpdateBindings?.();

  $('updateNowBtn')?.addEventListener('click', async () => {
    if (!appUpdatePending) return;
    if (APP_PROFILE === 'mobile' && isMobileUpdatesViewActive() && !mobileUpdateStageReady) return;
    const mobileInstall = APP_PROFILE === 'mobile' && isMobileUpdatesViewActive();
    const nowBtn = $('updateNowBtn');
    const laterBtn = $('updateLaterBtn');
    if (nowBtn) {
      nowBtn.disabled = true;
      nowBtn.textContent = 'Atualizando…';
    }
    if (laterBtn) laterBtn.disabled = true;

    if (mobileInstall && !(await window.prepareMobileAppUpdateInstall?.(appUpdatePending, nowBtn, laterBtn))) return;

    $('updateOverlay')?.querySelector('.update-card')?.classList.add('is-updating');
    const feedback = $('updateActionFeedback');
    if (APP_PROFILE === 'mobile' && feedback) {
      feedback.textContent = 'Preparando a atualização…';
      feedback.hidden = false;
    }

    try {
      const target = new URL(window.location.href);
      target.searchParams.set('_app_update', Date.now().toString());
      target.searchParams.set('target', appUpdatePending.version);
      target.searchParams.set('updateType', appUpdatePending.type);
      window.location.replace(target.toString());
    } catch (_) {
      window.location.reload();
    }
  });

  $('updateLaterBtn')?.addEventListener('click', () => {
    if (appUpdatePending) appUpdateDismissedVersion = appUpdatePending.key;
    closeAppUpdate();
  });

}

const SETTINGS_STORAGE_KEY = 'gastos2026_preferences_v1';
const DEFAULT_SETTINGS = { appearance: 'system', privacyStartup: false, pendingReminder: true };
let appSettings = { ...DEFAULT_SETTINGS };
function readAppSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) || '{}');
    appSettings = { ...DEFAULT_SETTINGS, ...saved, updateNotifications: false };
  } catch (_) {
    appSettings = { ...DEFAULT_SETTINGS };
  }
}
function saveAppSettings() {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(appSettings));
  } catch (_) {
    toast('Não foi possível salvar as preferências neste aparelho.', true);
  }
}

const WEEKLY_REPORT_STORAGE_KEY = 'gastos2026_weekly_report_v1';
let weeklyReportSettings=null;
function weeklyReportDefaults() {
  return {
    email: '',
    enabled: false,
    day: '0',
    time: '20:00',
    period: 'previous_week',
    installationId: '',
    createdAt: '',
    updatedAt: '',
    lastSentAt: '',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'local',
    history: []
  };
}
function createWeeklyReportInstallationId() {
  const token = window.crypto?.randomUUID
    ? window.crypto.randomUUID()
    : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
  return 'inst-' + token;
}
function readWeeklyReportSettings() {
  const defaults = weeklyReportDefaults();
  try {
    const saved = JSON.parse(localStorage.getItem(WEEKLY_REPORT_STORAGE_KEY) || 'null');
    weeklyReportSettings = saved && typeof saved === 'object' ? { ...defaults, ...saved } : defaults;
  } catch (_) {
    weeklyReportSettings = defaults;
  }
  if (!Array.isArray(weeklyReportSettings.history)) weeklyReportSettings.history = [];
}
function persistWeeklyReportSettings(eventLabel) {
  const email = ($('weeklyReportEmail')?.value || '').trim();
  const enabled = $('weeklyReportEnabled')?.checked === true;
  if (enabled && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    if ($('weeklyReportEnabled')) $('weeklyReportEnabled').checked = false;
    toast('Informe um e-mail válido antes de ativar o relatório.', true);
    return false;
  }

  const previousEnabled = weeklyReportSettings?.enabled === true;
  const nowIso = new Date().toISOString();
  weeklyReportSettings = {
    ...(weeklyReportSettings || weeklyReportDefaults()),
    email,
    enabled,
    day: $('weeklyReportDay')?.value ?? '0',
    time: $('weeklyReportTime')?.value || '20:00',
    period: $('weeklyReportPeriod')?.value || 'previous_week',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'local',
    installationId: weeklyReportSettings?.installationId || createWeeklyReportInstallationId(),
    createdAt: weeklyReportSettings?.createdAt || nowIso,
    updatedAt: nowIso,
    history: [...(weeklyReportSettings?.history || [])]
  };

  let activity = eventLabel || 'Configuração salva';
  if (previousEnabled !== enabled) {
    activity = enabled ? 'Ativação solicitada' : 'Relatório desativado';
  }
  weeklyReportSettings.history.unshift({ label: activity, at: nowIso });
  weeklyReportSettings.history = weeklyReportSettings.history.slice(0, 10);

  try {
    localStorage.setItem(WEEKLY_REPORT_STORAGE_KEY, JSON.stringify(weeklyReportSettings));
  } catch (_) {
    toast('Não foi possível salvar a configuração neste aparelho.', true);
    return false;
  }

  renderWeeklyReportSettings();
  toast('Preferência salva neste aparelho. O envio remoto ainda não está conectado.', !enabled);
  return true;
}
function initWeeklyReportSettings() {
  readWeeklyReportSettings();
  renderWeeklyReportSettings();
  $('weeklyReportSave')?.addEventListener('click', () => persistWeeklyReportSettings('Configuração salva'));
  $('weeklyReportEnabled')?.addEventListener('change', () => persistWeeklyReportSettings());
  ['weeklyReportEmail', 'weeklyReportDay', 'weeklyReportTime', 'weeklyReportPeriod'].forEach((id) => {
    $(id)?.addEventListener('change', () => persistWeeklyReportSettings('Preferências atualizadas'));
  });
  $('weeklyReportRemove')?.addEventListener('click', async () => {
    if (!await appConfirm('Remover a configuração do relatório deste aparelho? O e-mail, a agenda, o identificador e o histórico local serão apagados.')) return;
    try {
      localStorage.removeItem(WEEKLY_REPORT_STORAGE_KEY);
    } catch (_) {}
    weeklyReportSettings = weeklyReportDefaults();
    renderWeeklyReportSettings();
    toast('Configuração removida deste aparelho.');
  });
}
function initAppSettings() {
  readAppSettings();
  applyAppearance();
  applyScreenSettings();

  if ($('screenFontSetting')) $('screenFontSetting').value = appSettings.screenFont || 'normal';
  if ($('screenDensitySetting')) $('screenDensitySetting').value = appSettings.screenDensity || 'normal';
  if ($('screenBoldSetting')) $('screenBoldSetting').checked = !!appSettings.screenBold;
  if ($('screenContrastSetting')) $('screenContrastSetting').checked = !!appSettings.screenContrast;
  if ($('screenMotionSetting')) $('screenMotionSetting').checked = !!appSettings.screenReduceMotion;

  $('screenFontSetting')?.addEventListener('change', () => {
    appSettings.screenFont = $('screenFontSetting').value;
    applyScreenSettings();
    saveAppSettings();
  });
  $('screenDensitySetting')?.addEventListener('change', () => {
    appSettings.screenDensity = $('screenDensitySetting').value;
    applyScreenSettings();
    saveAppSettings();
  });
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
function downloadSettingsFile(content, type, filename) {
  const blob = new Blob(['\ufeff' + content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function exportMonthPdf() {
  const monthEntries = entries.filter((item) => item.mes === month);
  const reportMonth = monthLabel(month);
  const totalIncome = sum(monthEntries.filter((item) => item.tipo === 'Entrada'));
  const totalExpenses = sum(monthEntries.filter((item) => item.tipo !== 'Entrada'));
  const balance = totalIncome - totalExpenses;
  const paidIncome = sum(monthEntries.filter((item) => item.tipo === 'Entrada' && item.pago));
  const pendingIncome = sum(monthEntries.filter((item) => item.tipo === 'Entrada' && !item.pago));
  const paidExpenses = sum(monthEntries.filter((item) => item.tipo !== 'Entrada' && item.pago));
  const pendingExpenses = sum(monthEntries.filter((item) => item.tipo !== 'Entrada' && !item.pago));

  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    toast('O navegador bloqueou o relatório. Permita pop-ups para este aplicativo e tente novamente.', true);
    return;
  }

  const rows = monthEntries.slice().sort((a, b) => {
    if (a.tipo !== b.tipo) return a.tipo === 'Entrada' ? 1 : -1;
    return decodeCategory(a.categoria).description.localeCompare(decodeCategory(b.categoria).description, 'pt-BR');
  });

  const tableRows = rows
    .map((item) => {
      const info = decodeCategory(item.categoria);
      const isIncome = item.tipo === 'Entrada';
      const category = isIncome ? 'Entrada' : info.category || inferExpenseCategory(info.description) || 'Sem categoria';
      const nature = isIncome ? '—' : info.nature || '—';
      return (
        '<tr><td><span class="type ' +
        (isIncome ? 'income' : 'expense') +
        '">' +
        (isIncome ? 'Entrada' : 'Despesa') +
        '</span></td>' +
        '<td><strong>' +
        safe(info.description || 'Sem descrição') +
        (info.important ? ' ★' : '') +
        '</strong></td>' +
        '<td>' +
        safe(category) +
        (nature !== '—' ? '<small>' + safe(nature) + '</small>' : '') +
        '<small>' +
        safe(item.pessoa || '—') +
        '</small></td>' +
        '<td><span class="status ' +
        (item.pago ? 'paid' : 'pending') +
        '">' +
        (item.pago ? (isIncome ? 'Recebida' : 'Paga') : isIncome ? 'A receber' : 'Pendente') +
        '</span></td>' +
        '<td class="amount ' +
        (isIncome ? 'positive' : '') +
        '">' +
        (isIncome ? '+ ' : '− ') +
        safe(money(item.valor)) +
        '</td></tr>'
      );
    })
    .join('');

  const generatedAt = new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  const html =
    '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Meu Dinheiro · ' +
    safe(reportMonth) +
    '</title><style>' +
    '*{box-sizing:border-box}html{background:#edf2f7}body{margin:0;background:#edf2f7;color:#172334;font:13px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif}.page{width:min(820px,calc(100% - 36px));margin:24px auto;padding:24px;background:#fff;border:1px solid #e1e8ef;border-radius:18px;box-shadow:0 12px 36px rgba(25,45,70,.08)}' +
    '.top{display:flex;justify-content:space-between;align-items:flex-start;gap:20px;padding-bottom:14px;border-bottom:3px solid #2478bd}.brand{font-size:11px;font-weight:850;letter-spacing:2px;color:#2478bd;text-transform:uppercase}.title{margin:7px 0 4px;font-size:28px;line-height:1.15;letter-spacing:-.8px}.subtitle{margin:0;color:#6c7b8b;font-size:12px}.period{padding:10px 14px;border:1px solid #dce5ed;border-radius:11px;background:#f5f8fb;color:#526579;font-size:11px;font-weight:750;white-space:nowrap}' +
    '.summary{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px;margin:14px 0 10px}.metric{min-width:0;padding:11px 13px;border:1px solid #e2e9f0;border-radius:13px;background:#f8fafc}.metric span{display:block;color:#6b7a8a;font-size:10px;font-weight:800;letter-spacing:.7px;text-transform:uppercase}.metric strong{display:block;margin-top:4px;font-size:18px;line-height:1.2;overflow-wrap:anywhere}.metric.income strong{color:#16865f}.metric.expense strong{color:#c34c55}.metric.balance strong{color:' +
    (balance >= 0 ? '#16865f' : '#c34c55') +
    '}' +
    '.details{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin:0 0 16px}.detail{min-width:0;padding:8px 11px;border-radius:10px;background:#f1f5f8}.detail span{display:block;color:#758497;font-size:10px}.detail strong{display:block;margin-top:2px;font-size:12px;color:#263548}.section-title{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 7px}.section-title h2{margin:0;font-size:16px;letter-spacing:-.2px}.section-title span{color:#758497;font-size:11px}' +
    'table{width:100%;table-layout:fixed;border-collapse:collapse;font-size:9px}th{padding:6px 6px;background:#eef3f7;color:#53677d;text-align:left;font-size:9px;letter-spacing:.45px;text-transform:uppercase;border-bottom:1px solid #dce5ed}td{padding:5px 6px;border-bottom:1px solid #e8edf2;vertical-align:middle;overflow-wrap:anywhere}td strong{font-size:10px;font-weight:750}td small{display:block;margin-top:2px;color:#8290a0;font-size:8px}th:nth-child(1){width:12%}th:nth-child(2){width:31%}th:nth-child(3){width:25%}th:nth-child(4){width:15%}th:nth-child(5){width:17%}.type,.status{display:inline-block;padding:4px 7px;border-radius:6px;font-size:9px;font-weight:750;white-space:normal}.type.income{background:#e6f5ee;color:#16865f}.type.expense{background:#fff0ed;color:#b94c46}.status.paid{background:#eaf5ef;color:#16865f}.status.pending{background:#fff5df;color:#986b16}.amount{text-align:right;white-space:nowrap;font-weight:800;font-variant-numeric:tabular-nums;overflow-wrap:normal}.amount.positive{color:#16865f}.empty{padding:28px;text-align:center;color:#758497;background:#f8fafc;border:1px dashed #d5dee8;border-radius:10px}.footer{display:flex;justify-content:space-between;gap:12px;margin-top:14px;padding-top:8px;border-top:1px solid #e3e9ef;color:#8793a1;font-size:9px}' +
    '.actions{position:sticky;top:0;z-index:2;display:flex;justify-content:flex-end;gap:9px;padding:14px max(18px,calc((100% - 1120px)/2));background:rgba(237,242,247,.94);backdrop-filter:blur(12px)}.actions button{min-height:42px;padding:10px 17px;border:0;border-radius:10px;background:#176fc1;color:#fff;font-weight:750;font-size:12px;cursor:pointer}.actions .secondary{background:#e4ebf2;color:#34485d}' +
    '@page{size:A4 portrait;margin:10mm}@media print{html,body{background:#fff}.page{width:100%;max-width:none;margin:0;padding:0;border:0;border-radius:0;box-shadow:none}.actions{display:none}.metric,.detail,th,.period{-webkit-print-color-adjust:exact;print-color-adjust:exact}tr{break-inside:avoid;page-break-inside:avoid}.section-title{break-after:avoid}thead{display:table-header-group}}' +
    '@media(max-width:650px){.page{width:100%;margin:0;padding:20px 14px;border:0;border-radius:0;box-shadow:none}.title{font-size:23px}.summary{gap:7px}.metric{padding:11px 9px}.metric span{font-size:9px}.metric strong{font-size:14px}.details{grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin-bottom:20px}.detail{padding:9px}.top{gap:9px}.period{padding:8px;font-size:9px}.section-title h2{font-size:14px}table{font-size:9px}th,td{padding:7px 4px}th{font-size:8px;letter-spacing:0}td strong{font-size:9px}.type,.status{padding:3px 4px;font-size:8px}.amount{font-size:9px}.actions{padding:10px 14px}.actions button{flex:1;padding:9px 8px;font-size:11px}}' +
    '</style></head><body><div class="actions"><button class="secondary" id="closeReport" type="button">Fechar</button><button class="secondary" id="downloadReport" type="button">Baixar PDF</button><button id="printReport" type="button">Imprimir</button></div><main class="page">' +
    '<header class="top"><div><div class="brand">Meu Dinheiro</div><h1 class="title">Relatório financeiro</h1><p class="subtitle">Resumo de movimentações e situação financeira do período</p></div><div class="period">' +
    safe(reportMonth) +
    '</div></header>' +
    '<section class="summary"><div class="metric income"><span>Total de entradas</span><strong>' +
    safe(money(totalIncome)) +
    '</strong></div><div class="metric expense"><span>Total de despesas</span><strong>' +
    safe(money(totalExpenses)) +
    '</strong></div><div class="metric balance"><span>Saldo do mês</span><strong>' +
    safe(money(balance)) +
    '</strong></div></section>' +
    '<section class="details"><div class="detail"><span>Entradas recebidas</span><strong>' +
    safe(money(paidIncome)) +
    '</strong></div><div class="detail"><span>Entradas a receber</span><strong>' +
    safe(money(pendingIncome)) +
    '</strong></div><div class="detail"><span>Despesas pagas</span><strong>' +
    safe(money(paidExpenses)) +
    '</strong></div><div class="detail"><span>Despesas pendentes</span><strong>' +
    safe(money(pendingExpenses)) +
    '</strong></div></section>' +
    '<section><div class="section-title"><h2>Lançamentos do mês</h2><span>' +
    rows.length +
    ' ' +
    (rows.length === 1 ? 'registro' : 'registros') +
    '</span></div>' +
    (rows.length
      ? '<table><thead><tr><th>Tipo</th><th>Descrição</th><th>Categoria / pessoa</th><th>Status</th><th style="text-align:right">Valor</th></tr></thead><tbody>' +
        tableRows +
        '</tbody></table>'
      : '<div class="empty">Nenhum lançamento cadastrado neste mês.</div>') +
    '</section><footer class="footer"><span>Documento gerado pelo Meu Dinheiro</span><span>Gerado em ' +
    safe(generatedAt) +
    '</span></footer></main><script>' +
    'document.getElementById("printReport").addEventListener("click",function(){if(typeof window.print==="function"){window.focus();window.print()}else{alert("A impressão não está disponível neste navegador. Abra o relatório no Safari e tente novamente.")}});' +
    'document.getElementById("downloadReport").addEventListener("click",async function(){var button=this;button.disabled=true;button.textContent="Preparando PDF…";try{if(typeof html2pdf!=="function")throw new Error("A ferramenta de PDF não foi carregada. Verifique a conexão e tente novamente.");await html2pdf().set({margin:[8,8,8,8],filename:"meu-dinheiro-relatorio-' +
    safe(reportMonth).replace(/[^a-zA-Z0-9]+/g, '-') +
    '.pdf",image:{type:"jpeg",quality:0.96},html2canvas:{scale:2,useCORS:true,backgroundColor:"#ffffff",scrollY:0},jsPDF:{unit:"mm",format:"a4",orientation:"portrait"},pagebreak:{mode:["css","legacy"]}}).from(document.querySelector(".page")).save();}catch(error){alert(error.message||"Não foi possível baixar o PDF. Use a opção Imprimir.");}finally{button.disabled=false;button.textContent="Baixar PDF";}});' +
    'document.getElementById("closeReport").addEventListener("click",function(){window.close()});' +
    '<\/script><script src="https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js"><\/script></body></html>';

  try {
    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
    try {
      printWindow.focus();
    } catch (_) {}
    toast('Relatório preparado. Você pode baixar o PDF ou imprimir.');
  } catch (_) {
    printWindow.close();
    toast('Não foi possível preparar o relatório em PDF.', true);
  }
}
function exportLoadedEntriesCsv() {
  if (!entries.length) {
    toast('Não há lançamentos carregados para exportar.', true);
    return;
  }
  const fields = ['id', 'mes', 'pessoa', 'tipo', 'categoria', 'categoriaDespesa', 'valor', 'pago'];
  const quote = (value) => '"' + String(value ?? '').replace(/"/g, '""') + '"';
  const csv = [
    fields.join(';'),
    ...entries.map((row) =>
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
  if (!entries.length) {
    toast('Não há lançamentos carregados para salvar.', true);
    return;
  }
  const data = {
    app: 'Meu Dinheiro',
    version: APP_VERSION,
    exportedAt: new Date().toISOString(),
    month,
    entries
  };
  downloadSettingsFile(JSON.stringify(data, null, 2), 'application/json;charset=utf-8', 'meu-dinheiro-backup.json');
  toast('Backup JSON preparado');
}
function initPrivacyMode(){
 let saved=false;
 try{saved=localStorage.getItem(PRIVACY_STORAGE_KEY)==='1'}catch(error){}
 if(appSettings.privacyStartup)saved=true;
 setPrivacyMode(saved,false);
}

$('privacyToggle').addEventListener('click',()=>setPrivacyMode(!privacyMode));

function extractEntries(data){
 if(Array.isArray(data))return data;
 const candidates=[
  data?.entries,data?.data,data?.lancamentos,data?.movimentacoes,
  data?.state?.entries,data?.result?.entries
 ];
 return candidates.find(Array.isArray)||null;
}

const MESES=['janeiro','fevereiro','marco','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];

function normMonth(v){
 const s=String(v??'').trim();
 if(/^\d{4}-\d{2}$/.test(s))return s;
 if(/^\d{4}-\d{2}-\d{2}T/.test(s)){
  const d=new Date(s);
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}`;
 }
 let m=s.match(/^(\d{4})-(\d{2})-\d{2}$/);
 if(m)return m[1]+'-'+m[2];
 m=s.match(/^(\d{1,2})\/(\d{4})$/);
 if(m)return m[2]+'-'+m[1].padStart(2,'0');
 m=s.match(/^\d{1,2}\/(\d{1,2})\/(\d{4})$/);
 if(m)return m[2]+'-'+m[1].padStart(2,'0');
 const t=s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
 const i=MESES.findIndex(n=>t.startsWith(n)||t.startsWith(n.slice(0,3)));
 if(i>=0){
  const y=(t.match(/\d{4}/)||['2026'])[0];
  return y+'-'+pad(i+1);
 }
 return s;
}

function normalizeEntry(x){
 const paid=x.pago??x.Pago??x.paid??false;
 let categoria=String(x.categoria??x.Categoria??x.category??'');
 const markerCategory=(categoria.match(/\[!CAT:([A-Za-z]+)!\]/)||[])[1]||'';
 const storedCategory=String(x.categoriaDespesa??x.CategoriaDespesa??'').trim();
 const categoriaDespesa=storedCategory||markerCategory;
 // Compatibilidade entre o formato antigo (marcador) e a coluna nova.
 if(categoriaDespesa&&!/\[!CAT:[A-Za-z]+!\]/.test(categoria)){
  categoria+=' [!CAT:'+categoriaDespesa+'!]';
 }
 return {
  ...x,
  id:String(x.id??x.ID??x.Id??''),
  mes:normMonth(x.mes??x.Mes??x.month??''),
  pessoa:String(x.pessoa??x.Pessoa??x.person??''),
  tipo:String(x.tipo??x.Tipo??x.type??'Gasto'),
  categoria,
  categoriaDespesa,
  valor:Number(x.valor??x.Valor??x.value??0),
  pago:paid===true||paid===1||paid==='1'||
   String(paid).toLowerCase()==='true'||String(paid).toLowerCase()==='sim'
 };
}

const coreFeedback={
 status:(text,ok)=>window.__uiBridge.feedback('status',{text,ok}),
 banner:(text,configure)=>window.__uiBridge.feedback('banner',{text,configure}),
 toast:(text,error)=>window.__uiBridge.feedback('toast',{text,error})
};

async function load() {
 const requestedMonth = month;
 const url = api();

 if (!url) {
  coreFeedback.status('Configure a conexão', false);
  coreFeedback.banner('O app ainda não está ligado à planilha. Configure a conexão para carregar seus lançamentos.', true);
  window.__uiBridge.notify('load');
  return false;
 }

 coreFeedback.status('Atualizando…', true);
 const res = await dataServiceLoad(requestedMonth);

 if (!res.ok) {
  if (month !== requestedMonth) return false;
  entries = [];
  monthExists = false;
  const connectionError = res.error || 'A planilha não respondeu corretamente.';
  coreFeedback.status('Falha na conexão', false);
  $('lastSyncText').textContent = 'Falha ao sincronizar';
  if ($('headerLastSyncText')) $('headerLastSyncText').textContent = 'Falha na conexão';
  message('connectionMessage', 'Não foi possível conectar à planilha: ' + connectionError, true);
  coreFeedback.banner('Falha ao consultar a planilha. Abra Configurações > Conexão e confira a URL e a implantação do Apps Script.', true);
  window.__uiBridge.notify('load');
  coreFeedback.toast('Falha ao conectar à planilha.', true);
  return false;
 }

 if (res.hasBudget) {
  monthlyBudgets[requestedMonth] = res.budget;
 }

 if (month !== requestedMonth) return true;
 monthExists = res.exists;
 entries = res.rows;
 const syncedAt = res.syncedAt || new Date();
 $('lastSyncText').textContent = syncedAt.toLocaleDateString('pt-BR') + ' às ' + syncedAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
 $('headerLastSyncText').textContent = 'Atualizado às ' + syncedAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
 const shortMonth = monthShort(month);
 coreFeedback.status('Conectada · ' + entries.length + ' · ' + shortMonth.charAt(0).toUpperCase() + shortMonth.slice(1) + '/' + month.slice(0, 4), true);
 coreFeedback.banner('');
 window.__uiBridge.notify('load');
 void loadAnalyticsHistory();
 if (pendingDeferredCheckMonth === requestedMonth) {
  pendingDeferredCheckMonth = '';
  void checkDeferredInstallments(requestedMonth, res.rows);
 }
 return true;
}

async function flushPaymentChanges() {
 if (paymentSyncTimer) {
  clearTimeout(paymentSyncTimer);
  paymentSyncTimer = null;
 }
 if (!pendingPaymentChanges.size && !paymentSyncInFlight && !writeInFlight) return true;
 if (pendingPaymentChanges.size) coreFeedback.status('Salvando pagamentos…', true);
 const res = await runFlushPaymentChanges();
 if (res.reason === 'empty') return true;
 if (res.reason === 'missing_url') {
  coreFeedback.toast('Pagamentos alterados aguardando conexão com a planilha.', true);
  return false;
 }
 const refreshed = res.needsReload ? await load() : true;
 if (!res.ok) {
  coreFeedback.toast('Não consegui salvar todos os pagamentos (' + res.sent + ' de ' + res.total + '). Vou tentar novamente.', true);
 } else if (refreshed && res.total > 0) {
  coreFeedback.toast(res.total === 1 ? 'Pagamento atualizado' : res.total + ' pagamentos atualizados');
 }
 return !!res.ok && refreshed;
}

function applySavedEntriesLocally(items){
 items.forEach(item=>{
  const saved={...item};
  if(saved.id===undefined||saved.id===null||saved.id===''){
   saved.id='local-pending-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8);
  }
  const key=String(saved.id);
  locallySavedEntries.set(key,saved);
  const index=entries.findIndex(row=>String(row.id)===key);
  if(index>=0)entries[index]=saved;
  else entries.push(saved);
 });
 window.__uiBridge.notify('entries-saved');
}

function applySavedEntryLocally(item){
 applySavedEntriesLocally([item]);
}

function removeLocalSeriesEntries(seriesId,afterMonth){
 if(!seriesId)return;
 entries=entries.filter(row=>{
  const category=decodeCategory(row.categoria);
  if(category.seriesId!==seriesId||row.mes<=afterMonth)return true;
  locallySavedEntries.delete(String(row.id));
  return false;
 });
}

async function post(payload, refreshAfterSave = true) {
 const url = api();
 if (!url) {
  coreFeedback.toast('Configure a conexão com a planilha primeiro.', true);
  coreFeedback.banner('O app ainda não está ligado à planilha. Configure a conexão.', true);
  return null;
 }
 coreFeedback.status('Salvando…', true);
 writeInFlight = true;
 try {
  const res = await dataServicePost(payload);
  writeInFlight = true;
  if (!res.ok) {
   coreFeedback.status('Erro ao sincronizar', false);
   coreFeedback.banner('Não consegui salvar: ' + res.error);
   coreFeedback.toast(res.error, true);
   return null;
  }
  if (refreshAfterSave) {
   const refreshed = await load();
   if (!refreshed) {
    const errMsg = 'A gravação foi confirmada, mas a lista não atualizou. Toque em Atualizar para recarregar os dados.';
    coreFeedback.status('Salvo · atualização pendente', false);
    coreFeedback.banner(errMsg);
    coreFeedback.toast(errMsg, true);
   }
  }
  return res.data;
 } finally {
  writeInFlight = false;
 }
}

function monthKeysBetween(start,end,maxMonths=60){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(start)||!/^\d{4}-(0[1-9]|1[0-2])$/.test(end))throw new Error('Informe os meses inicial e final.');
 if(start>end)throw new Error('O mês inicial não pode ser posterior ao mês final.');
 const keys=[];
 let cursor=start;
 while(cursor<=end){
  keys.push(cursor);
  if(keys.length>maxMonths)throw new Error('O período máximo permitido é de '+maxMonths+' meses.');
  cursor=monthOffset(cursor,1);
 }
 return keys;
}
async function checkDeferredInstallments(targetMonth,currentRows){
 try{
  if(!api())return;
  const historyStart=monthOffset(targetMonth,-35);
  const historyEnd=monthOffset(targetMonth,-1);
  const historical=await fetchMonthRange(historyStart,historyEnd);
  const schedules=new Map();

  historical.forEach(row=>{
   const category=decodeCategory(row.categoria);
   if(!category.seriesId||!category.installmentStart||!category.installmentCount)return;
   if(targetMonth<=category.installmentStart||targetMonth>category.seriesEnd)return;
   const previous=schedules.get(category.seriesId);
   if(!previous||row.mes===category.installmentStart)schedules.set(category.seriesId,{row,category});
  });

  const due=[...schedules.entries()].filter(([seriesId])=>
   !currentRows.some(row=>decodeCategory(row.categoria).seriesId===seriesId)
  );
  if(!due.length)return;

  const descriptions=due.map(([,schedule])=>{
   const installment=monthKeysBetween(schedule.category.installmentStart,targetMonth,36).length;
   return '• '+schedule.category.description+' — parcela '+installment+'/'+schedule.category.installmentCount;
  });
  const confirmed=await window.__uiBridge.confirm(
   'Você tem '+due.length+' parcela(s) programada(s) para '+monthLabel(targetMonth)+':\\n\\n'+
   descriptions.join('\\n')+'\\n\\nDeseja adicionar agora?'
  );
  if(!confirmed)return;

  writeInFlight=true;
  let created=0;
  try{
   for(const [,schedule] of due){
    const source=schedule.row;
    const category=schedule.category;
    const installment=monthKeysBetween(category.installmentStart,targetMonth,36).length;
    const installmentDescription=category.description+' (Parcela '+installment+'/'+category.installmentCount+')';
    const installmentCategory=encodeCategory(installmentDescription,category.nature||'Fixa',source.tipo,category.important,category.seriesId,category.seriesEnd,category.category,category.paymentCode,category.paymentKind,category.installmentStart,category.installmentCount);
    await sendRawSave({
     id:undefined,
     mes:targetMonth,
     pessoa:source.pessoa||'',
     tipo:source.tipo,
     categoria:installmentCategory,
     categoriaDespesa:source.categoriaDespesa||category.category||'',
     valor:Number(source.valor),
     pago:false
    });
    created++;
   }
  }finally{
   writeInFlight=false;
  }
  toast(created+' parcela(s) adicionada(s) a '+monthLabel(targetMonth)+'.');
  await load();
 }catch(error){
  writeInFlight=false;
  toast('Não consegui conferir as parcelas deste mês: '+error.message,true);
 }
}

function sameExpenseIdentity(candidate,reference){
 const a=decodeCategory(candidate.categoria);
 const b=decodeCategory(reference.categoria);
 return candidate.tipo===reference.tipo &&
  String(candidate.pessoa||'').trim()===String(reference.pessoa||'').trim() &&
  a.nature===b.nature &&
  searchText(a.description)===searchText(b.description);
}

const IMPORTANT_MARKER='[!IMPORTANTE!]';
// Aceita também o marcador antigo, criado antes de armazenar o mês final da série.
const SERIES_MARKER_REGEX=/\[!SERIE:([A-Za-z0-9_-]{6,80})(?::([^!\]]*))?!\]/;
const INSTALLMENT_MARKER_REGEX=/\[!PARCELAS:(\d{4}-(?:0[1-9]|1[0-2])):(\d{1,2})!\]/;

function normalizeSeriesEnd(value){
 const raw=String(value||'').trim();
 if(/^\d{4}-(?:0[1-9]|1[0-2])$/.test(raw))return raw;
 const parsed=new Date(raw);
 if(!Number.isNaN(parsed.getTime()))return parsed.getUTCFullYear()+'-'+pad(parsed.getUTCMonth()+1);
 const match=raw.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}\s+(\d{4})\b/i);
 if(match){
  const months={jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,oct:10,nov:11,dec:12};
  return match[2]+'-'+pad(months[match[1].toLowerCase()]);
 }
 return '';
}

function createSeriesId(){
 const generated=window.crypto?.randomUUID?.();
 return generated?generated.replace(/-/g,''):'s'+Date.now().toString(36)+Math.random().toString(36).slice(2,12);
}

function decodeCategory(raw){
 const text=String(raw||'');
 const important=text.includes(IMPORTANT_MARKER);
 const seriesMatch=text.match(SERIES_MARKER_REGEX);
 const installmentMatch=text.match(INSTALLMENT_MARKER_REGEX);
 const categoryMatch=text.match(/\[!CAT:([A-Za-z]+)!\]/);
 const paymentMatch=text.match(/\[!PGTO:(PIX|BOLETO):([A-Za-z0-9_-]+)!\]/);
 const clean=text.replace(IMPORTANT_MARKER,'').replace(SERIES_MARKER_REGEX,'').replace(INSTALLMENT_MARKER_REGEX,'').replace(/\[!CAT:[A-Za-z]+!\]/,'').replace(/\[!PGTO:(?:PIX|BOLETO):[A-Za-z0-9_-]+!\]/,'').trim();
 const m=clean.match(/^\[(Fixa|Variável)\]\s*/);
 let paymentCode='';
 if(paymentMatch){try{paymentCode=decodeURIComponent(escape(atob(paymentMatch[2].replace(/-/g,'+').replace(/_/g,'/'))));}catch(error){}}
 return {
  important,
  seriesId:seriesMatch?seriesMatch[1]:'',
  seriesEnd:seriesMatch?normalizeSeriesEnd(seriesMatch[2]):'',
  installmentStart:installmentMatch?installmentMatch[1]:'',
  installmentCount:installmentMatch?Number(installmentMatch[2]):0,
  nature:m?m[1]:'',
  category:categoryMatch?categoryMatch[1]:'',
  paymentKind:paymentMatch?paymentMatch[1]:'',
  paymentCode,
  description:m?clean.replace(m[0],''):clean
 };
}

function encodeCategory(desc,nat,tp,important,seriesId='',seriesEnd='',category='',paymentCode='',paymentKind='',installmentStart='',installmentCount=0){
 const base=tp==='Entrada'?desc:`[${nat}] ${desc}`;
 const code=String(paymentCode||'').trim();
 const encoded=code?btoa(unescape(encodeURIComponent(code))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''):'';
 return base
  +(category?' [!CAT:'+category+'!]':'')
  +(important?' '+IMPORTANT_MARKER:'')
  +(seriesId?' [!SERIE:'+seriesId+':'+seriesEnd+'!]':'')
  +(installmentStart&&installmentCount?' [!PARCELAS:'+installmentStart+':'+installmentCount+'!]':'')
  +(encoded?' [!PGTO:'+(paymentKind==='BOLETO'?'BOLETO':'PIX')+':'+encoded+'!]':'');
}

function searchText(value){
 return String(value==null?'':value)
  .toLocaleLowerCase('pt-BR')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g,'')
  .trim();
}

let amountFilter = 0;

function visible(list){
 const rawQuery=($('listSearch')?.value||'').trim();
 const query=searchText(rawQuery);
 return list.filter(x=>{
  if(filter==='pending'&&x.pago)return false;
  if(filter==='paid'&&!x.pago)return false;
  if(filter==='income'&&x.tipo!=='Entrada')return false;

  const category=decodeCategory(x.categoria);
  if(detailFilter==='fixed'&&(x.tipo==='Entrada'||category.nature!=='Fixa'))return false;
  if(detailFilter==='variable'&&(x.tipo==='Entrada'||category.nature!=='Variável'))return false;
  if(importantFilter&&!category.important)return false;
  if(amountFilter>0&&Number(x.valor)>amountFilter)return false;
  if(selectedCategoryFilters.size){
   const effectiveCategory=category.category||inferExpenseCategory(category.description)||'Sem categoria';
   if(!selectedCategoryFilters.has(effectiveCategory))return false;
  }

  if(query){
   const state=x.pago?'pago paga quitado quitada recebido recebida':'pendente em aberto nao pago nao paga';
   const typeText=x.tipo==='Entrada'?'entrada receita renda':(category.nature==='Fixa'?'despesa fixa gasto fixo':category.nature==='Variável'?'despesa variavel gasto variavel':'despesa gasto');
   const amountText=money(x.valor);
   const text=[category.description,x.pessoa,x.tipo,category.nature,typeText,state,amountText].map(searchText).join(' ');
   const digitsQuery=query.replace(/\D/g,'');
   const digitsText=text.replace(/\\D/g,'')+' '+String(Number(x.valor)||0).replace(/\\D/g,'');
   if(!text.includes(query)&&!(digitsQuery.length>0&&digitsText.includes(digitsQuery)))return false;
  }
  return true;
 });
}

let incomeFilter='all';

function visibleIncome(list){
 const query=searchText($('incomeSearch')?.value||'');
 return list.filter(x=>{
  if(x.tipo!=='Entrada')return false;
  if(incomeFilter==='pending'&&x.pago)return false;
  if(incomeFilter==='received'&&!x.pago)return false;
  if(query){
   const category=decodeCategory(x.categoria);
   const state=x.pago?'recebida recebidas recebido recebidos pago paga':'a receber pendente pendentes em aberto';
   const searchable=[category.description,x.pessoa,'entrada receita renda',state,money(x.valor)].map(searchText).join(' ');
   const digitsQuery=query.replace(/\\D/g,'');
   const digitsText=searchable.replace(/\\D/g,'');
   if(!searchable.includes(query)&&!(digitsQuery&&digitsText.includes(digitsQuery)))return false;
  }
  return true;
 });
}

function monthOffset(base,offset){
 const [y,m]=base.split('-').map(Number);
 const d=new Date(y,m-1+offset,1);
 return d.getFullYear()+'-'+pad(d.getMonth()+1);
}
function monthShort(value){
 const [y,m]=value.split('-').map(Number);
 return new Date(y,m-1,1).toLocaleDateString('pt-BR',{month:'short'}).replace('.','');
}
async function loadAnalyticsHistory(force = false) {
 const isDesktop = window.matchMedia('(min-width: 980px)').matches;
 const requestedBase = month;
 if (analyticsHistoryLoading) return;
 if (!force && analyticsHistoryBase === requestedBase && Date.now() - analyticsHistoryFetchedAt < 90000) return;
 analyticsHistoryLoading = true;
 analyticsHistoryBase = requestedBase;
 analyticsHistoryFetchedAt = Date.now();
 if (!api()) {
  analyticsHistoryLoading = false;
  return;
 }
 const historyMonths = isDesktop
  ? Array.from({ length: 5 }, (_, i) => monthOffset(requestedBase, i - 5))
  : [monthOffset(requestedBase, -1)];
 renderAnalytics(entries.filter(x => x.mes === month));
 try {
  const loaded = await fetchMonthsMap(historyMonths);
  loaded.forEach((rows, key) => {
   analyticsHistory.set(key, rows);
  });
 } finally {
  analyticsHistoryLoading = false;
  renderAnalytics(entries.filter(x => x.mes === month));
  if (month !== requestedBase) loadAnalyticsHistory(true);
 }
}

function getMonthlyBudget(monthKey){
 return Number(monthlyBudgets[monthKey]||0)||0;
}


})();

document.querySelectorAll('[data-settings-open]').forEach(button=>button.addEventListener('click',()=>openSettingsPage(button.dataset.settingsOpen)));
document.querySelectorAll('[data-settings-back]').forEach(button=>button.addEventListener('click',()=>switchView('connection')));
document.getElementById('settingsConnectionBack').addEventListener('click',()=>switchView('connection'));

function switchView(name){
 if(window.isMobileViewTransitionBusy?.())return;
 const previousScrollY=window.scrollY;
 let mobileNavigationPreselected=false;
 const applyView=()=>{
  document.body.classList.toggle('settings-detail-open',name.startsWith('settings'));
  document.body.classList.toggle('settings-updates-open',name==='settingsUpdates');
  document.body.classList.toggle('settings-test-open',name==='settingsTest');
  document.body.classList.toggle('settings-section-open',name==='connection'||name.startsWith('settings'));
  document.body.classList.toggle('expenses-screen-open',name==='transactions');
  if(name==='connection')showSettingsHome();
  if(name!=='transactions'){
   const search=$('listSearch');
   if(search){search.value='';$('clearSearch').hidden=true;if(!$('transactionSearch').classList.contains('search-collapsed'))setTransactionSearchOpen(false);}
  }
  document.querySelectorAll('.view').forEach(v=>v.classList.toggle('active',v.id===name));
  window.syncMobileHeaderHeading?.();
  const selected=name.startsWith('settings')?'connection':name;
  const selectedIndex=window.APP_NAV_TABS.findIndex(tab=>tab.view===selected);
  if(!mobileNavigationPreselected&&selectedIndex>=0)window.selectMobileNav(selectedIndex,false);
  window.syncQuickAdd?.();
  if(!name.startsWith('settings'))window.scrollTo({top:0,behavior:'smooth'});
 };
 const current=document.querySelector('.view.active')?.id;
 if(current===name){window.syncMobileHeaderHeading?.();return;}
 const isSettingsView=id=>id==='connection'||id.startsWith('settings');
 const useMobileSlide=window.__overviewProfile==='mobile'&&current&&!document.documentElement.classList.contains('screen-reduce-motion');
 if(useMobileSlide){
  const currentNavigationView=isSettingsView(current)?'connection':current;
  const nextNavigationView=isSettingsView(name)?'connection':name;
  const currentNavigationIndex=window.APP_NAV_TABS.findIndex(tab=>tab.view===currentNavigationView);
  const nextNavigationIndex=window.APP_NAV_TABS.findIndex(tab=>tab.view===nextNavigationView);
  const goingBack=(isSettingsView(current)&&isSettingsView(name))?name==='connection':currentNavigationIndex>=0&&nextNavigationIndex>=0&&nextNavigationIndex<currentNavigationIndex;
  const transitioned=window.runMobileViewTransition?.({current,name,goingBack,previousScrollY,nextNavigationIndex,onNavigationPreselected:()=>{mobileNavigationPreselected=true;},applyView});
  if(transitioned)return;
 }
 applyView();
 if(name.startsWith('settings')&&!useMobileSlide){
  requestAnimationFrame(()=>{
   const root=document.documentElement,previousBehavior=root.style.scrollBehavior;
   root.style.scrollBehavior='auto';window.scrollTo(0,previousScrollY);
   requestAnimationFrame(()=>{root.style.scrollBehavior=previousBehavior;});
  });
 }
}

/* RECONHECIMENTO DE VOZ: usa SpeechRecognition, sem gravar arquivo de áudio.
   O formulário só abre depois da interpretação e nunca salva automaticamente. */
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
 const fixed=/\b(fixa|fixo|mensal|todo mes)\b/.test(normalized);
 const variable=/\b(variavel|eventual|avulsa|avulso)\b/.test(normalized);
 const amountMatch=normalized.match(/(?:r\$\s*)?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:,\d{1,2})?)\s*(?:reais?)?/);
 const categoryMap=[['supermercado','Mercado'],['mercado','Mercado'],['alimentacao','Alimentacao'],['comida','Alimentacao'],['combustivel','Combustivel'],['gasolina','Combustivel'],['moradia','Moradia'],['aluguel','Moradia'],['saude','Saude'],['medico','Saude'],['transporte','Transporte'],['uber','Transporte'],['educacao','Educacao'],['escola','Educacao'],['lazer','Lazer'],['compras','Compras'],['streaming','Streaming'],['assinatura','Assinaturas'],['imposto','Impostos'],['servico','Servicos']];
 const categoryMatch=income?null:categoryMap.find(([word])=>new RegExp('\\b'+word+'\\b').test(normalized));
 const category=categoryMatch?categoryMatch[1]:'';
 openSheet(null,income?'Entrada':'Gasto');
 if(amountMatch)$('amount').value=formatAmountField(amountMatch[1]);
 if(category){$('expenseCategory').value=category;categoryManuallySelected=true;}
 if(!income){
  $('paidOnCreate').checked=paid;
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
function inferNatureFromDescription(description){
 const key=searchText(description);
 if(!key)return '';

 // Reaproveita a natureza de um lançamento já cadastrado com a mesma descrição.
 const known=entries.find(item=>{
  if(item.tipo==='Entrada')return false;
  const category=decodeCategory(item.categoria);
  return category.nature && searchText(category.description)===key;
 });
 if(known)return decodeCategory(known.categoria).nature;

 const rules=[
  {nature:'Fixa',test:/\b(internet|energia|eletricidade|eletrica|conta de luz|luz|agua|saneamento|esgoto|aluguel|condominio|iptu|ipva|seguro|financiamento|prestacao|mensalidade|assinatura|streaming|telefone|celular|plano de saude|escola|faculdade)\b/},
  {nature:'Variável',test:/\b(cartao|cartao de credito|fatura|mercado|supermercado|feira|acougue|padaria|restaurante|lanchonete|delivery|ifood|combustivel|gasolina|etanol|diesel|farmacia|remedio|roupa|vestuario|lazer|cinema|viagem|presente|manutencao|estacionamento|pedagio)\b/}
 ];
 const match=rules.find(rule=>rule.test.test(key));
 return match?match.nature:'';
}

const EXPENSE_CATEGORY_META={
 Streaming:{label:'Streaming',icon:'play-circle',color:'streaming'},
 Combustivel:{label:'Combustível',icon:'fuel',color:'fuel'},
 Mercado:{label:'Mercado',icon:'shopping-cart',color:'market'},
 Alimentacao:{label:'Alimentação',icon:'utensils',color:'food'},
 Moradia:{label:'Moradia',icon:'house',color:'home'},
 Saude:{label:'Saúde',icon:'heart-pulse',color:'health'},
 Transporte:{label:'Transporte',icon:'car-front',color:'transport'},
 Educacao:{label:'Educação',icon:'graduation-cap',color:'education'},
 Lazer:{label:'Lazer',icon:'ticket',color:'leisure'},
 Compras:{label:'Compras',icon:'shopping-bag',color:'shopping'},
 Servicos:{label:'Serviços',icon:'receipt-text',color:'services'},
 Assinaturas:{label:'Assinaturas',icon:'smartphone',color:'subscriptions'},
 Impostos:{label:'Impostos',icon:'landmark',color:'taxes'},
 Outros:{label:'Outros',icon:'package',color:'other'}
};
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
const CATEGORY_LEARNING_KEY='meuDinheiro.categoryLearning.v1';
const CATEGORY_LEARNING_STOPWORDS=new Set(['conta','pagamento','despesa','gasto','compra','mensalidade','fatura','debito','credito','cartao','servico','servicos','de','da','do','das','dos']);
function learnedCategoryRules(){
 try{
  const saved=JSON.parse(localStorage.getItem(CATEGORY_LEARNING_KEY)||'[]');
  return Array.isArray(saved)?saved.filter(x=>x&&typeof x.term==='string'&&typeof x.category==='string'):[];
 }catch(error){return [];}
}
function categoryLearningTerm(description){
 const words=searchText(description).split(/\s+/).filter(Boolean);
 return words.find(word=>word.length>=3&&!CATEGORY_LEARNING_STOPWORDS.has(word))||'';
}
function learnExpenseCategory(description,category){
 const term=categoryLearningTerm(description);
 if(!term||!EXPENSE_CATEGORY_META[category])return false;
 const rules=learnedCategoryRules();
 const existing=rules.findIndex(rule=>rule.term===term);
 const updated={term,category,updatedAt:Date.now()};
 if(existing>=0)rules[existing]=updated;
 else rules.push(updated);
 try{localStorage.setItem(CATEGORY_LEARNING_KEY,JSON.stringify(rules));return true;}
 catch(error){return false;}
}
function inferLearnedCategory(description){
 const words=searchText(description).split(/\s+/).filter(Boolean);
 if(!words.length)return '';
 const matches=learnedCategoryRules().filter(rule=>words.includes(rule.term)).sort((a,b)=>b.term.length-a.term.length);
 return matches[0]?.category||'';
}

function inferExpenseCategory(description){
 const key=searchText(description);
 if(!key)return '';
 const learned=inferLearnedCategory(description);
 if(learned)return learned;
 const rules=[
  {category:'Streaming',test:/\b(spotify|netflix|disney\+?|prime video|amazon prime|hbo max|max|paramount\+?|globoplay|youtube premium|deezer|apple music)\b/},
  {category:'Combustivel',test:/\b(shell|ipiranga|ale combustiveis|posto|abastecimento|gasolina|etanol|diesel|combustivel)\b/},
  {category:'Mercado',test:/\b(atacadao|assai|carrefour|fort atacadista|comper|supermercado|mercado|hortifruti|feira|acougue)\b/},
  {category:'Alimentacao',test:/\b(ifood|rappi|ubereats|restaurante|lanchonete|pizzaria|hamburgueria|padaria|cafeteria|delivery|almoco|jantar)\b/},
  {category:'Saude',test:/\b(farmacia|drogasil|droga raia|pague menos|remedio|medicamento|medico|consulta|hospital|dentista|exame|laboratorio|plano de saude)\b/},
  {category:'Moradia',test:/\b(aluguel|condominio|iptu|agua|luz|energia|eletricidade|esgoto|saneamento|reforma|moveis|gas de cozinha)\b/},
  {category:'Transporte',test:/\b(uber|99 app|taxi|onibus|passagem|estacionamento|pedagio|oficina|mecanica|lavagem automotiva)\b/},
  {category:'Educacao',test:/\b(escola|faculdade|curso|livro|material escolar|mensalidade escolar)\b/},
  {category:'Lazer',test:/\b(cinema|viagem|passeio|jogo|show|parque|teatro|lazer)\b/},
  {category:'Compras',test:/\b(cartao(?: de credito)?(?: madalena)?|roupa|vestuario|calcado|tenis|shopping|loja|presente|eletronico|mercado livre|amazon|shopee|magazine luiza|magalu|shein)\b/},
  {category:'Assinaturas',test:/\b(internet|telefone|celular|plano de celular|assinatura|mensalidade)\b/},
  {category:'Impostos',test:/\b(imposto|ipva|irpf|taxa|multa|licenciamento)\b/}
 ];
 const match=rules.find(rule=>rule.test.test(key));
 return match?match.category:'';
}

$('copyPaymentBtn').addEventListener('click',async()=>{
 const value=$('paymentCodeInput').value.trim();if(!value){toast('Esta conta ainda não tem código de pagamento.',true);return;}
 try{
  if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(value);
  else{const field=$('paymentCodeInput');field.focus();field.select();if(!document.execCommand('copy'))throw new Error('Selecione e copie o código manualmente.');}
  toast('Código copiado. Cole no aplicativo do banco.');
 }catch(error){toast(error.message||'Não consegui copiar o código.',true);}
});
$('clearPaymentBtn').addEventListener('click',()=>{$('paymentCodeInput').value='';$('paymentCodeKind').textContent='';$('paymentCodeStatus').textContent='Código removido. Salve a conta para confirmar.';});
$('paymentCodeInput').addEventListener('input',()=>{$('paymentCodeStatus').textContent=$('paymentCodeInput').value.trim()?'Código alterado. Salve a conta para guardar.':'Nenhum código salvo nesta conta.';});
document.addEventListener('keydown',event=>{const scanner=$('paymentScanner');if(event.key==='Escape'&&scanner&&!scanner.hidden)closePaymentScanner();});

function parseAmountField(value){
 const raw=String(value??'').trim().replace(/\s/g,'');
 if(!raw)return NaN;
 const normalized=raw.includes(',')?raw.replace(/\./g,'').replace(',','.'):raw;
 const number=Number(normalized);
 return Number.isFinite(number)?number:NaN;
}
function formatAmountField(value){
 const number=typeof value==='number'?value:parseAmountField(value);
 return Number.isFinite(number)&&number>=0
  ?new Intl.NumberFormat('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}).format(number)
  :'';
}
$('amount').addEventListener('blur',()=>{
 const value=parseAmountField($('amount').value);
 if(Number.isFinite(value))$('amount').value=formatAmountField(value);
});

function openSheet(item,defaultType='Gasto'){
 editingId=item?item.id:null;
 pendingDelete=false;
 editingSnapshot=item?{
  id:String(item.id),mes:item.mes,pessoa:item.pessoa,tipo:item.tipo,
  categoria:item.categoria,categoriaDespesa:item.categoriaDespesa||decodeCategory(item.categoria).category||'',valor:Number(item.valor),pago:!!item.pago
 }:null;
 const c=item?decodeCategory(item.categoria):null;
 categoryManuallySelected=!!(c&&c.category);

 $('sheetTitle').textContent=item
  ?(item.tipo==='Entrada'?'Editar entrada':'Editar despesa')
  :(defaultType==='Entrada'?'Nova entrada':'Nova despesa');
 $('description').value=c?c.description:'';
 $('expenseCategory').value=(item&&item.categoriaDespesa)|| (c&&c.category) || inferExpenseCategory(c?c.description:'');
 $('amount').value=item?formatAmountField(item.valor):'';
 $('fMonth').value=item?(item.mes||month):month;

 setType(item?(item.tipo||'Gasto'):defaultType);
 setNature(c&&c.nature?c.nature:'Fixa');

 $('importantFlag').checked=!!(c&&c.important);
 $('paidOnCreate').checked=!!(item&&item.pago);
 $('paidOnCreateWrap').hidden=type==='Entrada'||!!item;
 $('paymentCodeInput').value=c&&c.paymentCode?c.paymentCode:'';
 $('paymentCodeStatus').textContent=c&&c.paymentCode?'Código salvo nesta conta.':'Nenhum código salvo nesta conta.';
 $('paymentCodeKind').textContent=c&&c.paymentKind?(c.paymentKind==='BOLETO'?'Boleto':'Pix'):'';
 $('repeatMonthly').checked=!!(item&&c&&c.seriesId&&!c.installmentCount);
 $('repeatUntil').value=(c&&c.seriesEnd)||monthOffset($('fMonth').value,11);
 $('deferredInstallments').checked=!!(item&&c&&c.installmentCount);
 $('installmentCount').value=(c&&c.installmentCount)||2;
 $('recurrenceFields').hidden=type==='Entrada';
 $('recurrenceUntilWrap').hidden=!$('repeatMonthly').checked;
 $('installmentCountWrap').hidden=!$('deferredInstallments').checked;
 $('monthlyRecurrenceNote').hidden=!$('repeatMonthly').checked;
 $('installmentNote').hidden=!$('deferredInstallments').checked;
 $('fMonthLabel').textContent=$('deferredInstallments').checked?'Mês da primeira parcela':'Mês';
 $('deleteBtn').hidden=!item;
 $('deleteBtn').textContent='Excluir lançamento';
 $('deleteBtn').classList.remove('marked');
 $('deletePendingNote').hidden=true;
 $('paymentPanel').hidden=type==='Entrada';
 $('saveBtn').textContent='Salvar';
 ['description','amount','fMonth','importantFlag','repeatMonthly','repeatUntil','deferredInstallments','installmentCount'].forEach(id=>{if($(id))$(id).disabled=false;});
 $('natureSeg').querySelectorAll('button').forEach(button=>button.disabled=false);
 $('expenseCategory').disabled=false;
 document.body.classList.add('sheet-open');
 $('overlay').hidden=false;
 $('overlay').querySelector('.sheet').scrollTop=0;
 requestAnimationFrame(()=>$('overlay').classList.add('open'));

 // O formulário abre sem foco automático para manter o teclado fechado.
}

function closeSheet(){
 $('overlay').classList.remove('open');
 setTimeout(()=>{
  $('overlay').hidden=true;
  document.body.classList.remove('sheet-open');
 },280);
}

$('typeSeg').addEventListener('click',e=>{
 const b=e.target.closest('button');
 if(b)setType(b.dataset.type);
});

$('natureSeg').addEventListener('click',e=>{
 const b=e.target.closest('button');
 if(b)setNature(b.dataset.nature);
});

let categoryManuallySelected=false;
$('expenseCategory').addEventListener('change',()=>{categoryManuallySelected=true;});
$('description').addEventListener('input',()=>{
 if(editingId||type==='Entrada')return;
 const description=$('description').value;
 const detected=inferNatureFromDescription(description);
 if(detected)setNature(detected);
 if(!categoryManuallySelected)$('expenseCategory').value=inferExpenseCategory(description);
});

$('cancelBtn').addEventListener('click',closeSheet);

$('overlay').addEventListener('click',e=>{
 if(e.target===$('overlay'))closeSheet();
});

document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&!$('overlay').hidden)closeSheet();
});

function entryFingerprint(item){
 return JSON.stringify([String(item.id),item.mes,item.pessoa,item.tipo,item.categoria,item.categoriaDespesa||'',Number(item.valor),!!item.pago]);
}
async function validateEditingSnapshot() {
 if (!editingId || !editingSnapshot) return true;
 if (!api()) return false;
 const snap = await fetchEntrySnapshot(editingSnapshot.mes, editingId);
 if (!snap.ok) {
  await appAlert('Não consegui verificar se este lançamento foi alterado por outra pessoa. Por segurança, nada foi gravado. Tente novamente.');
  return false;
 }
 if (snap.reason === 'not_found') {
  await appAlert('Este lançamento não está mais na planilha. Vou atualizar a lista; suas alterações não foram gravadas.');
  if (editingSnapshot.mes === month) await load();
  return false;
 }
 if (entryFingerprint(snap.entry) !== entryFingerprint(editingSnapshot)) {
  await appAlert('Outra pessoa alterou este lançamento enquanto você o editava. Suas alterações não foram gravadas para evitar sobrescrever os dados. A lista será atualizada.');
  if (editingSnapshot.mes === month) await load();
  return false;
 }
 return true;
}


$('entryForm').addEventListener('submit',async e=>{
 e.preventDefault();
 const amountValue=parseAmountField($('amount').value);
 if(!Number.isFinite(amountValue)||amountValue<=0){
  toast('Informe um valor válido maior que zero.',true);
  $('amount').focus();
  return;
 }

 if(pendingPaymentChanges.size&&!await flushPaymentChanges()){
  toast('Finalize a sincronização dos pagamentos antes de salvar.',true);
  return;
 }

 const old=editingId?entries.find(x=>String(x.id)===String(editingId)):null;
 const oldCategory=old?decodeCategory(old.categoria):null;
 const wasSeriesId=oldCategory?.seriesId||'';
 const wantsMonthly=type!=='Entrada'&&$('repeatMonthly').checked;
 const wantsDeferred=type!=='Entrada'&&$('deferredInstallments').checked;
 if(wantsMonthly&&wantsDeferred){toast('Escolha repetição mensal ou parcelas progressivas, não as duas opções.');$('saveBtn').disabled=false;return;}
 const installmentCount=wantsDeferred?Number($('installmentCount').value):0;
 if(wantsDeferred&&(!Number.isInteger(installmentCount)||installmentCount<2||installmentCount>36)){toast('Informe entre 2 e 36 parcelas.',true);$('installmentCount').focus();return;}
 const installmentStart=wantsDeferred?(oldCategory?.installmentStart||$('fMonth').value):'';
 const seriesId=(wantsMonthly||wantsDeferred)?(wasSeriesId||createSeriesId()):'';
 const seriesEnd=wantsDeferred?monthOffset(installmentStart,installmentCount-1):(wantsMonthly?$('repeatUntil').value:'');
 const item={
  id:editingId||undefined,
  mes:$('fMonth').value,
  pessoa:old?old.pessoa:'',
  tipo:type,
  categoria:encodeCategory($('description').value.trim(),nature,type,$('importantFlag').checked,seriesId,seriesEnd,$('expenseCategory').value,$('paymentCodeInput').value,$('paymentCodeInput').value.trim()?(String($('paymentCodeKind').textContent).toLowerCase().includes('boleto')?'BOLETO':'PIX'):'',installmentStart,installmentCount),
  categoriaDespesa:type==='Entrada'?'':$('expenseCategory').value,
  valor:amountValue,
  pago:old?!!old.pago:(type!=='Entrada'&&$('paidOnCreate').checked)
 };

 let repeatMonths=[];
 if(wantsMonthly){
  try{repeatMonths=monthKeysBetween(item.mes,$('repeatUntil').value,36);}
  catch(error){toast(error.message,true);$('repeatUntil').focus();return;}
 }

 $('saveBtn').disabled=true;
 const unchanged=await validateEditingSnapshot();
 if(!unchanged){
  $('saveBtn').disabled=false;
  return;
 }

 // Só uma escolha manual ensina o classificador. Mudanças corrigem a regra anterior.
 if(!pendingDelete&&type!=='Entrada'&&categoryManuallySelected&&
    $('expenseCategory').value&&
    (!oldCategory||oldCategory.category!==$('expenseCategory').value)){
  learnExpenseCategory($('description').value.trim(),$('expenseCategory').value);
 }

 if(pendingDelete){
  const target=old;
  if(!target){
   toast('Não encontrei o lançamento para excluir. Atualize a lista e tente novamente.',true);
   $('saveBtn').disabled=false;
   return;
  }

  const category=decodeCategory(target.categoria);
  const seriesId=category.seriesId;
  const description=category.description||'despesa';
  month=target.mes;
  saveCurrentMonth();
  closeSheet();
  toast(seriesId?'Excluindo sequência mensal…':'Excluindo lançamento…');
  writeInFlight=true;
  let deleted=0;
  let total=1;
  try{
   if(seriesId){
    const seriesEnd=category.seriesEnd||monthOffset(target.mes,35);
    const past=await fetchSeriesRange(monthOffset(target.mes,-35),monthOffset(target.mes,-1),seriesId);
    const future=await fetchSeriesRange(monthOffset(target.mes,1),seriesEnd,seriesId);
    const linked=[...new Map([...past,...future]
     .filter(row=>String(row.id)!==String(target.id))
     .map(row=>[String(row.id),row])).values()];
    total=linked.length+1;

    // Remove as outras ocorrências primeiro e a atual por último.
    for(const linkedItem of linked){
     await sendRawDelete(linkedItem.id);
     deleted++;
    }
   }

   await sendRawDelete(target.id);
   deleted++;
   toast(seriesId
    ?'Sequência excluída: '+deleted+' de '+total+' lançamento(s) removido(s).'
    :'Lançamento excluído.');
  }catch(error){
   toast('A exclusão parou após '+deleted+' de '+total+' lançamento(s). '+error.message,true);
  }finally{
   writeInFlight=false;
   $('saveBtn').disabled=false;
   void load();
  }
  return;
 }

 month=item.mes;
 saveCurrentMonth();

 // A retirada da recorrência exige uma confirmação antes de fechar e excluir os próximos meses.
 const removingMonthlySeries=!!(wasSeriesId&&!wantsMonthly&&!wantsDeferred);
 let cancelledSeriesRemoval=false;
 if(!removingMonthlySeries){
  closeSheet();
  toast(wantsMonthly?'Salvando despesas mensais…':'Salvando…');
 }

 try{
  writeInFlight=true;

  if(removingMonthlySeries){
   setStatus('Verificando despesas futuras…',true);
   const futureEnd=oldCategory.seriesEnd||monthOffset(item.mes,36);
   const future=await fetchSeriesRange(monthOffset(item.mes,1),futureEnd,wasSeriesId);

   if(future.length){
    const confirmed=await appConfirm(
     'Desativar a repetição e EXCLUIR '+future.length+' ocorrência(s) futura(s) desta despesa?\\n\\n'+
     'A despesa de '+monthLabel(item.mes)+' será mantida. Todas as ocorrências dos meses seguintes serão removidas da planilha.\\n\\n'+
     'Esta ação não pode ser desfeita.'
    );
    if(!confirmed){
     cancelledSeriesRemoval=true;
     $('repeatMonthly').checked=true;
     $('recurrenceUntilWrap').hidden=false;
     toast('Alteração cancelada. A despesa continua mensal.');
     return;
    }
   }

   closeSheet();
   toast(future.length?'Excluindo despesas futuras…':'Desativando repetição…');
   let deleted=0;
   for(const futureItem of future){
    await sendRawDelete(futureItem.id);
    deleted++;
   }
   await sendRawSave(item);
   removeLocalSeriesEntries(wasSeriesId,item.mes);
   applySavedEntryLocally(item);
   toast(deleted
    ?'Repetição desativada. '+deleted+' ocorrência(s) futura(s) excluída(s).'
    :'Repetição desativada. Não havia ocorrências futuras.');
   return;
  }

  if(wantsDeferred){
   setStatus('Salvando programação de parcelas…',true);
   await sendRawSave(item);
   applySavedEntryLocally(item);
   toast(editingId?'Programação de parcelas atualizada.':'Primeira parcela salva. O aplicativo perguntará antes de cadastrar cada mês seguinte.');
   return;
  }

  if(wantsMonthly){
   setStatus('Conferindo ocorrências mensais…',true);
   const futureStart=monthOffset(item.mes,1);
   const futureEnd=repeatMonths.length>1?repeatMonths[repeatMonths.length-1]:futureStart;
   const futureRows=repeatMonths.length>1
    ?await fetchMonthRange(futureStart,futureEnd)
    :[];
   const existingFuture=futureRows.filter(x=>decodeCategory(x.categoria).seriesId===seriesId);
   const coveredMonths=new Set(existingFuture.map(x=>x.mes));
   const legacyMatches=[];
   const ambiguousMonths=[];

   // Reaproveita ocorrências antigas ainda sem identificador de série, mas só quando há uma candidata única por mês.
   if(editingId){
    const reference=old||item;
    const monthsToCheck=repeatMonths.filter(key=>key!==item.mes&&!coveredMonths.has(key));
    for(const monthKey of monthsToCheck){
     const candidates=futureRows.filter(x=>
      x.mes===monthKey &&
      !decodeCategory(x.categoria).seriesId &&
      sameExpenseIdentity(x,reference)
     );
     if(candidates.length===1){
      legacyMatches.push(candidates[0]);
      coveredMonths.add(monthKey);
     }else if(candidates.length>1){
      ambiguousMonths.push(monthKey);
     }
    }
   }

   if(ambiguousMonths.length){
    await appAlert('Encontrei mais de uma despesa com a mesma descrição nos meses '+ambiguousMonths.map(monthLabel).join(', ')+'. Não vou vincular nem criar nada nesses meses para evitar alterar o lançamento errado. Diferencie as despesas e tente novamente.');
    $('saveBtn').disabled=false;
    return;
   }

   const linkedFuture=[...existingFuture,...legacyMatches];
   const missingMonths=repeatMonths.filter(key=>key!==item.mes&&!coveredMonths.has(key));

   // A opção mensal e o mês final já foram escolhidos no formulário; criar apenas as ocorrências ausentes sem popup.

   if(editingId)await sendRawSave(item);
   for(const existingItem of linkedFuture){
    const c=decodeCategory(existingItem.categoria);
    const category=encodeCategory(c.description,c.nature||'Fixa',existingItem.tipo,c.important,seriesId,seriesEnd,$('expenseCategory').value,c.paymentCode,c.paymentKind);
    if(category!==existingItem.categoria||existingItem.categoriaDespesa!==$('expenseCategory').value)await sendRawSave({...existingItem,categoria:category,categoriaDespesa:$('expenseCategory').value});
   }

   const localSeriesEntries=[];
   if(editingId){
    localSeriesEntries.push(item);
    for(const existingItem of linkedFuture){
     const c=decodeCategory(existingItem.categoria);
     const category=encodeCategory(c.description,c.nature||'Fixa',existingItem.tipo,c.important,seriesId,seriesEnd,$('expenseCategory').value,c.paymentCode,c.paymentKind);
     localSeriesEntries.push({...existingItem,categoria:category,categoriaDespesa:$('expenseCategory').value});
    }
   }
   let saved=0;
   try{
    const monthsToCreate=editingId?missingMonths:repeatMonths;
    for(const monthKey of monthsToCreate){
     const occurrence={...item,id:undefined,mes:monthKey,pago:monthKey===item.mes?item.pago:false};
     await sendRawSave(occurrence);
     localSeriesEntries.push(occurrence);
     saved++;
    }
   }catch(error){
    if(localSeriesEntries.length)applySavedEntriesLocally(localSeriesEntries);
    toast('Foram criadas '+saved+' ocorrência(s). '+error.message,true);
    throw error;
   }
   if(localSeriesEntries.length)applySavedEntriesLocally(localSeriesEntries);

   toast(editingId?'Despesa mensal atualizada.':'Despesa mensal criada.');
   return;
  }

  if(editingId){
   await sendRawSave(item);
   applySavedEntryLocally(item);
   toast('Despesa salva');
  }else{
   const result=await post({action:'save',item},false);
   if(result){
    applySavedEntryLocally(item);
    toast('Salvo');
   }else{
    render();
    return;
   }
  }
  }catch(error){
  toast('Não foi possível concluir a alteração: '+error.message,true);
 }finally{
  writeInFlight=false;
  $('saveBtn').disabled=false;
  // Cancelar a confirmação não alterou a planilha; nos demais casos, atualizar em segundo plano.
  if(!cancelledSeriesRemoval)void load();
 }
});


$('deleteBtn').addEventListener('click',()=>{
 if(!editingId)return;
 setPendingDeleteState(!pendingDelete);
 toast(pendingDelete?'Exclusão marcada. Clique em Salvar exclusão para continuar.':'Exclusão desmarcada.');
});

$('list').addEventListener('click',handleRowClick);
$('incomeList').addEventListener('click',handleRowClick);

$('searchToggle').addEventListener('click',()=>{
 if($('transactionSearch').classList.contains('search-collapsed'))setTransactionSearchOpen(true);
 $('listSearch').focus();
});
document.addEventListener('click',e=>{
 const wrapper=$('transactionSearch');
 if(!wrapper||wrapper.classList.contains('search-collapsed'))return;
 if(wrapper.contains(e.target))return;
 if(!$('listSearch').value.trim())setTransactionSearchOpen(false);
});
$('listSearch').addEventListener('input',()=>{
 $('clearSearch').hidden=!$('listSearch').value;
 render();
});
$('clearSearch').addEventListener('click',()=>{
 $('listSearch').value='';
 $('clearSearch').hidden=true;
 render();
 $('listSearch').focus();
});
$('incomeSearchToggle').addEventListener('click',()=>{
 setIncomeSearchOpen($('incomeSearchWrap').classList.contains('search-collapsed'));
});
$('incomeSearch').addEventListener('keydown',e=>{if(e.key==='Escape')setIncomeSearchOpen(false)});
$('incomeSearch').addEventListener('input',()=>{
 $('clearIncomeSearch').hidden=!$('incomeSearch').value;
 render();
});
$('clearIncomeSearch').addEventListener('click',()=>{
 $('incomeSearch').value='';
 $('clearIncomeSearch').hidden=true;
 render();
 $('incomeSearch').focus();
});
$('incomeFilters').addEventListener('click',e=>{
 const button=e.target.closest('[data-income-filter]');
 if(!button)return;
 incomeFilter=button.dataset.incomeFilter;
 [...$('incomeFilters').children].forEach(item=>item.classList.toggle('on',item===button));
 render();
});
$('filterToggle').addEventListener('click',()=>{
 const panel=$('advancedFilters');
 const opening=panel.hidden;
 panel.hidden=!opening;
 $('filterToggle').setAttribute('aria-expanded',String(opening));
 $('filterChevron').textContent=opening?'⌃':'⌄';
});
$('natureFilterOptions').addEventListener('click',e=>{
 const button=e.target.closest('[data-detail-filter]');
 if(!button)return;
 detailFilter=button.dataset.detailFilter;
 updateAdvancedFilterUI();
 render();
});
$('amountFilterOptions').addEventListener('click',e=>{
 const button=e.target.closest('[data-amount-filter]');
 if(!button)return;
 amountFilter=Number(button.dataset.amountFilter)||0;
 updateAdvancedFilterUI();
 render();
});
$('categoryFilters').addEventListener('click',e=>{
 const button=e.target.closest('[data-category-filter]');
 if(!button)return;
 const key=button.dataset.categoryFilter;
 if(key==='all')selectedCategoryFilters.clear();
 else if(selectedCategoryFilters.has(key))selectedCategoryFilters.delete(key);
 else selectedCategoryFilters.add(key);
 render();
 updateAdvancedFilterUI();
});
$('importantFilterOption').addEventListener('click',()=>{
 importantFilter=!importantFilter;
 updateAdvancedFilterUI();
 render();
});
$('clearAdvancedFilters').addEventListener('click',()=>{
 detailFilter='all';
 amountFilter=0;
 importantFilter=false;
 selectedCategoryFilters.clear();
 updateAdvancedFilterUI();
 render();
});
updateAdvancedFilterUI();

$('filters').addEventListener('click',e=>{
 const b=e.target.closest('[data-filter]');
 if(!b)return;

 filter=b.dataset.filter;
 [...$('filters').children].forEach(x=>x.classList.toggle('on',x===b));
 render();
});

$('refreshBtn').addEventListener('click',async()=>{
 if(pendingPaymentChanges.size&&!await flushPaymentChanges())return;
 const button=$('refreshBtn');
 button.classList.add('refreshing');
 try{
  await load();
 }finally{
  button.classList.remove('refreshing');
 }
});


$('fMonth').addEventListener('change',()=>{
 if(!$('repeatUntil').value||$('repeatUntil').value<$('fMonth').value){
  $('repeatUntil').value=monthOffset($('fMonth').value,11);
 }
});
$('repeatMonthly').addEventListener('change',()=>{
 if($('repeatMonthly').checked){$('deferredInstallments').checked=false;$('installmentCountWrap').hidden=true;}
 $('recurrenceUntilWrap').hidden=!$('repeatMonthly').checked;
 $('monthlyRecurrenceNote').hidden=!$('repeatMonthly').checked;
 $('installmentNote').hidden=true;
 $('fMonthLabel').textContent='Mês';
});
$('deferredInstallments').addEventListener('change',()=>{
 if($('deferredInstallments').checked){$('repeatMonthly').checked=false;$('recurrenceUntilWrap').hidden=true;}
 $('installmentCountWrap').hidden=!$('deferredInstallments').checked;
 $('installmentNote').hidden=!$('deferredInstallments').checked;
 $('monthlyRecurrenceNote').hidden=true;
 $('fMonthLabel').textContent=$('deferredInstallments').checked?'Mês da primeira parcela':'Mês';
});

async function saveOverviewBudget(){
 const target=Number($('budgetInput').value);
 if(!(target>0)){
  toast('Informe uma meta maior que zero.',true);
  $('budgetInput').focus();
  return;
 }
 if(!api()){
  toast('Conecte o aplicativo à planilha para sincronizar a meta.',true);
  return;
 }
 const saved=await post({action:'saveBudget',month,value:target},true);
 if(!saved)return;
 monthlyBudgets[month]=target;
 renderAnalytics(entries.filter(x=>x.mes===month));
 toast('Meta sincronizada com todos os dispositivos');
}
document.querySelectorAll('#saveBudget, #mobile-saveBudget').forEach(button=>button.addEventListener('click',saveOverviewBudget));


$('connectBtn').addEventListener('click',async()=>{
 const url=$('apiUrl').value.trim();

 if(!url){
  message('connectionMessage','Cole a URL do Web App.',true);
  return;
 }
 if(!/^https:\/\/script\.google\.com\/macros\/s\/[^\s]+\/exec(?:[?#].*)?$/i.test(url)){
  message('connectionMessage','A URL não parece ser um endereço válido do Google Apps Script publicado como Web App (/exec).',true);
  return;
 }

 stored=url;
 try{localStorage.setItem(STORAGE_KEY,url)}catch(e){}
 message('connectionMessage','URL salva. Testando a conexão com a planilha…');
 const connected=await load();
 if(connected)message('connectionMessage','Conexão confirmada. Planilha sincronizada neste navegador.');
 });

// Atualização de conferência em segundo plano. Navegação e toques não disparam leitura.
const AUTO_SYNC_INTERVAL=30000;
let pollInFlight=false;
setInterval(async()=>{
 if(document.hidden || !$('overlay').hidden || pollInFlight || writeInFlight ||
    paymentSyncInFlight || pendingPaymentChanges.size || paymentSyncTimer || !api()) return;
 pollInFlight=true;
 try{await load()}finally{pollInFlight=false}
},AUTO_SYNC_INTERVAL);

// Não há sincronização automática ao trocar de aba ou voltar ao aplicativo.

// Mantém a área segura e a barra do navegador alinhadas ao tema ativo.
(function syncSystemThemeColor(){
 const root=document.documentElement;
 const meta=document.querySelector('meta[name="theme-color"]');
 const mobile=window.__appProfile==='mobile';
 const media=window.matchMedia('(prefers-color-scheme: dark)');
 const update=()=>{
  if(!meta)return;
  const color=mobile
   ?getComputedStyle(root).getPropertyValue('--bg').trim()||'#f2f2f7'
   :(media.matches?'#090e14':'#f3f6fa');
  meta.setAttribute('content',color);
 };
 update();
 if(media.addEventListener)media.addEventListener('change',update);
 else if(media.addListener)media.addListener(update);
 if(mobile&&window.MutationObserver){
  new MutationObserver(update).observe(root,{attributes:true,attributeFilter:['data-theme']});
 }
})();


/* Login Google: identifica a conta nesta instalação, sem solicitar acesso ao Drive. */
const GOOGLE_OAUTH_CLIENT_ID='485834779228-hefgbjrm9ep37of97831c914rrdujj9d.apps.googleusercontent.com';
const GOOGLE_ACCOUNT_STORAGE_KEY='gastos_google_account_v1';
let googleIdentityScriptPromise=null;
function loadGoogleIdentityServices(){
 if(window.google?.accounts?.id)return Promise.resolve();
 if(googleIdentityScriptPromise)return googleIdentityScriptPromise;
 googleIdentityScriptPromise=new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.src='https://accounts.google.com/gsi/client';script.async=true;script.defer=true;
  script.onload=()=>window.google?.accounts?.id?resolve():reject(new Error('O serviço de login Google não ficou disponível.'));
  script.onerror=()=>reject(new Error('Não foi possível carregar o login Google.'));
  document.head.appendChild(script);
 });
 return googleIdentityScriptPromise;
}
function readGoogleAccount(){
 try{return JSON.parse(localStorage.getItem(GOOGLE_ACCOUNT_STORAGE_KEY)||'null')}catch(error){return null}
}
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
   }catch(error){$('googleAccountStatus').textContent='Não foi possível ler os dados retornados pelo Google.';console.error('Falha ao processar o retorno do login Google:',error)}
  }});
  window.google.accounts.id.renderButton(signIn,{type:'standard',theme:'outline',size:'large',text:'signin_with',shape:'rectangular',logo_alignment:'left',width:280});
 }catch(error){$('googleAccountStatus').textContent='Não foi possível carregar o login Google. Verifique sua conexão e tente novamente.';console.error(error)}
 $('googleAccountSignOut')?.addEventListener('click',()=>{
  try{localStorage.removeItem(GOOGLE_ACCOUNT_STORAGE_KEY)}catch(error){}
  window.google?.accounts?.id?.disableAutoSelect();renderGoogleAccount(null);
 });
}
initAppSettings();
initPrivacyMode();
initWeeklyReportSettings();
initGoogleAccount();
if(APP_PROFILE==='mobile')window.initMobilePaymentScanner?.();
else window.initDesktopVisualDeveloperMode?.();
window.__uiBridge.register(window.__appProfile,{
 applyPrivacy:initPrivacyMode,
 render:()=>render(),
 switchView:(name,options)=>switchView(name,options),
 onStateChange:()=>render(),
 feedback:(kind,data={})=>{
  if(kind==='status')setStatus(data.text,data.ok);
  else if(kind==='banner')showBanner(data.text,data.configure);
  else if(kind==='toast')toast(data.text,data.error);
 },
 confirm:message=>appConfirm(message)
});
initAppUpdateChecker();
window.__uiBridge.switchView('overview');
window.__appInitialLoadReady=load().then(showPendingReminder);

/* Mede a área real da janela e atualiza o perfil ao redimensionar/orientar. */
(function syncViewportProfile(){
 const root=document.documentElement;
 const update=()=>{
  const width=Math.round(window.innerWidth||root.clientWidth||0);
  const height=Math.round(window.innerHeight||root.clientHeight||0);
  const visualHeight=Math.round(window.visualViewport?.height||height);
  const visualTop=Math.round(window.visualViewport?.offsetTop||0);
  const ratio=height?width/height:1;
  root.style.setProperty('--app-viewport-width',width+'px');
  root.style.setProperty('--app-viewport-height',height+'px');
  root.style.setProperty('--visual-viewport-height',visualHeight+'px');
  root.style.setProperty('--visual-viewport-offset-top',visualTop+'px');
  root.style.setProperty('--app-viewport-ratio',ratio.toFixed(3));
  root.dataset.screenShape=ratio>=1.6?'wide':ratio>=1.25?'balanced':'tall';
  root.dataset.screenClass=width>=1650?'large':width>=1100?'desktop':width>=700?'tablet':'mobile';
 };
 update();
 window.addEventListener('resize',update,{passive:true});
 window.addEventListener('orientationchange',update,{passive:true});
 if(window.visualViewport)window.visualViewport.addEventListener('resize',update,{passive:true});
})();

