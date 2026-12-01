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

  const flowTestButton = document.getElementById('mobileUpdateFlowTest');
  if (flowTestButton && typeof runMobileUpdateFlowTest === 'function') {
    flowTestButton.addEventListener('click', runMobileUpdateFlowTest);
  }

  $('manualUpdateCheck')?.addEventListener('click', () => {
    appUpdateDismissedVersion = '';
    if (APP_PROFILE === 'mobile' && typeof isMobileUpdatesViewActive === 'function' && isMobileUpdatesViewActive()) {
      const button = $('manualUpdateCheck');
      if (button?.classList.contains('is-update-ready')) {
        $('updateNowBtn')?.click();
        return;
      }
      if (button?.classList.contains('is-update-found') && typeof downloadMobileUpdate === 'function') {
        downloadMobileUpdate();
        return;
      }
      if (button?.classList.contains('is-update-downloading') || button?.classList.contains('is-loading')) return;
      if (typeof clearMobileInlineUpdate === 'function') clearMobileInlineUpdate();
    }
    checkForAppUpdate(true);
  });

  if (APP_PROFILE === 'mobile') {
    $('mobileUpdateInlineLater')?.addEventListener('click', () => {
      if (appUpdatePending) appUpdateDismissedVersion = appUpdatePending.key;
      if (typeof clearMobileInlineUpdate === 'function') clearMobileInlineUpdate();
    });
  }

  const updateUrl = new URL(window.location.href);
  const updateHandoff = updateUrl.searchParams.has('_app_update');
  const finishMobileUpdateOverlay = () => {
    if (APP_PROFILE !== 'mobile') return;
    const overlay = document.getElementById('mobileUpdateInstallOverlay');
    if (overlay) {
      overlay.classList.remove('is-visible');
      setTimeout(() => {
        overlay.hidden = true;
        overlay.querySelector('.mobile-update-install-track')?.classList.remove('is-complete');
      }, 1250);
    }
    delete document.documentElement.dataset.appUpdateHandoff;
  };

  window.addEventListener('app-update-installed', finishMobileUpdateOverlay);
  if (updateHandoff) {
    Promise.resolve(window.__appInitialLoadReady)
      .then(() => {
        window.dispatchEvent(new Event('app-update-installed'));
        clearAppUpdateHandoff();
        toast('Atualização instalada e pronta.');
      })
      .catch(() => {
        finishMobileUpdateOverlay();
        clearAppUpdateHandoff();
        toast('A versão abriu, mas não foi possível concluir o carregamento online.', true);
      });
  } else {
    clearAppUpdateHandoff();
  }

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

    if (mobileInstall) {
      setMobileUpdateButtonState('installing');
      const installOverlay = document.getElementById('mobileUpdateInstallOverlay');
      const installTrack = installOverlay?.querySelector('.mobile-update-install-track');
      const installFill = installTrack?.querySelector('span');
      try {
        if (!installOverlay || !installTrack || !installFill) throw new Error('Tela de instalação indisponível.');
        if (installOverlay.parentElement !== document.body) document.body.appendChild(installOverlay);
        installTrack.hidden = false;
        installTrack.classList.remove('is-complete');
        installFill.style.width = '0%';
        installOverlay.hidden = false;
        requestAnimationFrame(() => installOverlay.classList.add('is-visible'));
        await new Promise((resolve) => requestAnimationFrame(resolve));
        installFill.style.width = '40%';
        if (mobileUpdateValidatedKey !== appUpdatePending.key) await installMobileUpdateNow(appUpdatePending);
        installFill.style.width = '100%';
        installTrack.classList.add('is-complete');
        installTrack.hidden = true;
      } catch (error) {
        if (installOverlay) {
          installOverlay.classList.remove('is-visible');
          installOverlay.hidden = true;
        }
        if (installTrack) installTrack.hidden = false;
        if (nowBtn) {
          nowBtn.disabled = false;
          nowBtn.textContent = 'Atualizar agora';
        }
        if (laterBtn) laterBtn.disabled = false;
        setMobileUpdateButtonState('ready');
        console.error('[App Update] Falha ao preparar instalação:', error);
        toast('Falha na instalação: ' + String(error?.message || error || 'Erro desconhecido').slice(0, 220), true);
        return;
      }
    }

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

  if (APP_PROFILE !== 'mobile') {
    setTimeout(() => checkForAppUpdate(), 1200);
    setInterval(() => {
      if (!document.hidden) checkForAppUpdate();
    }, APP_UPDATE_INTERVAL);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        appUpdateDismissedVersion = '';
        checkForAppUpdate();
      }
    });
    window.addEventListener('focus', () => {
      appUpdateDismissedVersion = '';
      checkForAppUpdate();
    });
  }
}

function syncPrivacyHistoryTitles() {
  document.querySelectorAll('#monthlyHistory .history-month, #mobile-monthlyHistory .history-month').forEach((el) => {
    if (privacyMode) {
      if (el.hasAttribute('title')) {
        el.dataset.privacyTitle = el.getAttribute('title');
        el.removeAttribute('title');
      }
    } else if (el.dataset.privacyTitle) {
      el.setAttribute('title', el.dataset.privacyTitle);
      delete el.dataset.privacyTitle;
    }
  });
}

function setPrivacyMode(hidden, persist = true) {
  privacyMode = !!hidden;
  document.body.classList.toggle('privacy-mode', privacyMode);
  const button = $('privacyToggle');
  if (button) {
    button.classList.toggle('active', privacyMode);
    button.setAttribute('aria-pressed', String(privacyMode));
    button.setAttribute('aria-label', privacyMode ? 'Mostrar saldos e gastos' : 'Ocultar saldos e gastos');
    button.title = privacyMode ? 'Mostrar saldos e gastos' : 'Ocultar saldos e gastos';
  }
  syncPrivacyHistoryTitles();
  if (persist) {
    try {
      localStorage.setItem(PRIVACY_STORAGE_KEY, privacyMode ? '1' : '0');
    } catch (_) {}
  }
}

const SETTINGS_STORAGE_KEY = 'gastos2026_preferences_v1';
const DEFAULT_SETTINGS = { appearance: 'system', privacyStartup: false, pendingReminder: true, updateNotifications: false };
let appSettings = { ...DEFAULT_SETTINGS };

function readAppSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) || '{}');
    appSettings = { ...DEFAULT_SETTINGS, ...saved };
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
let weeklyReportSettings = null;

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

function formatWeeklyReportDate(value, emptyLabel = 'Ainda não configurada') {
  if (!value) return emptyLabel;
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function renderWeeklyReportSettings() {
  if (!weeklyReportSettings) return;
  if ($('weeklyReportEmail')) $('weeklyReportEmail').value = weeklyReportSettings.email || '';
  if ($('weeklyReportDay')) $('weeklyReportDay').value = String(weeklyReportSettings.day ?? '0');
  if ($('weeklyReportTime')) $('weeklyReportTime').value = weeklyReportSettings.time || '20:00';
  if ($('weeklyReportPeriod')) $('weeklyReportPeriod').value = weeklyReportSettings.period || 'previous_week';
  if ($('weeklyReportEnabled')) $('weeklyReportEnabled').checked = weeklyReportSettings.enabled === true;
  if ($('weeklyReportStatus')) {
    $('weeklyReportStatus').textContent = weeklyReportSettings.enabled ? 'Preferência local salva' : 'Desativada neste aparelho';
  }
  if ($('weeklyReportConnection')) {
    $('weeklyReportConnection').textContent = 'Serviço de e-mail não conectado';
  }
  if ($('weeklyReportService')) $('weeklyReportService').textContent = 'Aguardando integração';
  if ($('weeklyReportInstallId')) {
    $('weeklyReportInstallId').textContent = weeklyReportSettings.installationId || 'Ainda não cadastrado';
  }
  if ($('weeklyReportTimezone')) $('weeklyReportTimezone').textContent = weeklyReportSettings.timezone || 'Fuso local';
  if ($('weeklyReportUpdatedAt')) {
    $('weeklyReportUpdatedAt').textContent = formatWeeklyReportDate(weeklyReportSettings.updatedAt);
  }
  if ($('weeklyReportLastSent')) {
    $('weeklyReportLastSent').textContent = formatWeeklyReportDate(weeklyReportSettings.lastSentAt, 'Ainda não enviado');
  }

  const history = $('weeklyReportHistory');
  if (!history) return;
  history.replaceChildren();
  if (!weeklyReportSettings.history.length) {
    const empty = document.createElement('p');
    empty.className = 'weekly-report-note';
    empty.textContent = 'Nenhuma atividade registrada.';
    history.appendChild(empty);
  } else {
    weeklyReportSettings.history.slice(0, 10).forEach((item) => {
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

function applyScreenSettings() {
  const r = document.documentElement;
  r.dataset.screenFont = appSettings.screenFont || 'normal';
  r.dataset.screenDensity = appSettings.screenDensity || 'normal';
  r.classList.toggle('screen-bold', !!appSettings.screenBold);
  r.classList.toggle('screen-high-contrast', !!appSettings.screenContrast);
  r.classList.toggle('screen-reduce-motion', !!appSettings.screenReduceMotion);
}

function applyAppearance() {
  const root = document.documentElement;
  root.dataset.theme = appSettings.appearance === 'system' ? 'system' : appSettings.appearance;
  const manualLight = document.getElementById('manualLightTheme');
  if (manualLight) manualLight.disabled = appSettings.appearance !== 'light';
  root.style.colorScheme = appSettings.appearance === 'system' ? '' : appSettings.appearance;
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
  if ($('updateNotificationsSetting')) $('updateNotificationsSetting').checked = appSettings.updateNotifications === true;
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
  $('updateNotificationsSetting')?.addEventListener('change', async () => {
    const enabled = $('updateNotificationsSetting').checked;
    if (!enabled) {
      appSettings.updateNotifications = false;
      saveAppSettings();
      return;
    }
    if (!('serviceWorker' in navigator) || !('Notification' in window)) {
      $('updateNotificationsSetting').checked = false;
      appSettings.updateNotifications = false;
      saveAppSettings();
      toast('Este navegador não oferece suporte a notificações.', true);
      return;
    }
    try {
      const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
      if (permission !== 'granted') {
        $('updateNotificationsSetting').checked = false;
        appSettings.updateNotifications = false;
        saveAppSettings();
        toast(permission === 'denied' ? 'Permissão bloqueada. Autorize as notificações nos ajustes do aparelho.' : 'Permissão de notificações não concedida.', true);
        return;
      }
      $('updateNotificationsSetting').checked = false;
      appSettings.updateNotifications = false;
      saveAppSettings();
      throw new Error('Notificações em segundo plano não estão disponíveis: o aplicativo opera sem Service Worker persistente.');
    } catch (_) {
      $('updateNotificationsSetting').checked = false;
      appSettings.updateNotifications = false;
      saveAppSettings();
      toast('Não foi possível ativar as notificações neste aparelho.', true);
    }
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
