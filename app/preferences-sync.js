/* Preferências na conta Google (ideia 3): cópia explícita das escolhas do
   app na pasta oculta do próprio app no Drive (drive.appdata). Esse escopo
   só enxerga essa pasta: não lê arquivos pessoais, não vê a planilha nem a
   CONTAS. Nada é automático: salvar, restaurar e apagar são botões, e o
   consentimento do Google só aparece ao tocar num deles.
   Nunca vai na cópia: URL da planilha, lançamentos, valores, chave/ID do
   serviço de relatórios, token ou qualquer segredo — a montagem é por
   lista branca e a leitura descarta qualquer campo fora dela. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.MDPreferencesSync = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const BACKUP_FILENAME = 'preferencias.json';
  const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
  const BACKUP_FORMAT = 'meu-dinheiro-preferencias';
  const BACKUP_FORMAT_VERSION = 1;

  const APPEARANCES = ['system', 'light', 'dark'];
  const SCREEN_FONTS = ['small', 'normal', 'large', 'xlarge'];
  const WEEKLY_PERIODS = ['previous_week', 'last_7_days', 'current_week'];
  const WEEKLY_DAYS = ['0', '1', '2', '3', '4', '5', '6'];

  const isObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
  const pickEnum = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);
  const pickBool = (value, fallback) => (typeof value === 'boolean' ? value : fallback);

  /* Só as escolhas do app, campo a campo. Qualquer outra coisa que esteja
     no objeto de origem (URL, segredo, lançamento) fica de fora. */
  function sanitizeAppSettings(raw) {
    const s = isObject(raw) ? raw : {};
    return {
      appearance: pickEnum(s.appearance, APPEARANCES, 'system'),
      privacyStartup: pickBool(s.privacyStartup, false),
      pendingReminder: pickBool(s.pendingReminder, true),
      screenFont: pickEnum(s.screenFont, SCREEN_FONTS, 'normal'),
      screenBold: pickBool(s.screenBold, false),
      screenContrast: pickBool(s.screenContrast, false),
      screenReduceMotion: pickBool(s.screenReduceMotion, false)
    };
  }

  function sanitizeAttachmentFolder(raw) {
    const s = isObject(raw) ? raw : {};
    if (s.mode === 'folder' && typeof s.folderId === 'string' && s.folderId.trim()) {
      const path = Array.isArray(s.path) && s.path.length
        ? s.path.map((part) => String(part).slice(0, 80)).slice(0, 12)
        : ['CONTAS'];
      return { mode: 'folder', folderId: s.folderId.trim().slice(0, 200), path };
    }
    return { mode: 'month' };
  }

  /* Agenda do relatório semanal, sem chave nem ID de instalação: restaurar
     não conecta aparelho novo ao serviço sozinho; isso continua sendo o
     Salvar configuração explícito em Ajustes > Automação. */
  function sanitizeWeeklyReportSchedule(raw) {
    const s = isObject(raw) ? raw : {};
    const email = typeof s.email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.email.trim())
      ? s.email.trim().slice(0, 200) : '';
    const time = typeof s.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s.time) ? s.time : '20:00';
    return {
      enabled: pickBool(s.enabled, false),
      email,
      day: pickEnum(String(s.day ?? '0'), WEEKLY_DAYS, '0'),
      time,
      period: pickEnum(s.period, WEEKLY_PERIODS, 'previous_week')
    };
  }

  /* Aprendizado da categoria automática e categorias personalizadas.
     Cópia antiga, sem esses campos, devolve null = "não mexe no que está
     neste aparelho", para restaurar cópia velha não apagar aprendizado. */
  function sanitizeCategoryLearning(raw) {
    if (!Array.isArray(raw)) return null;
    const seen = new Map();
    for (const item of raw) {
      if (!isObject(item)) continue;
      const term = typeof item.term === 'string' ? item.term.trim().slice(0, 60) : '';
      const category = typeof item.category === 'string' ? item.category.trim().slice(0, 30) : '';
      if (!term || !category || category === 'Sem categoria') continue;
      const count = Math.max(1, Math.min(999, Math.trunc(Number(item.count) || 1)));
      const updatedAt = Math.max(0, Math.trunc(Number(item.updatedAt) || 0));
      const previous = seen.get(term);
      if (!previous || updatedAt >= previous.updatedAt) {
        seen.set(term, { term, category, count, updatedAt });
      }
    }
    return [...seen.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 300);
  }

  function sanitizeCustomCategories(raw) {
    if (!Array.isArray(raw)) return null;
    return [...new Set(raw
      .filter((name) => typeof name === 'string')
      .map((name) => name.trim().slice(0, 30))
      .filter((name) => name && name !== 'Sem categoria'))].slice(0, 100);
  }

  function sanitizePreferencesState(raw) {
    const s = isObject(raw) ? raw : {};
    return {
      appSettings: sanitizeAppSettings(s.appSettings),
      attachmentFolder: sanitizeAttachmentFolder(s.attachmentFolder),
      weeklyReport: sanitizeWeeklyReportSchedule(s.weeklyReport),
      categoryLearning: sanitizeCategoryLearning(s.categoryLearning),
      customCategories: sanitizeCustomCategories(s.customCategories)
    };
  }

  function buildPreferencesBackup(state, meta) {
    const m = isObject(meta) ? meta : {};
    return {
      format: BACKUP_FORMAT,
      formatVersion: BACKUP_FORMAT_VERSION,
      savedAt: typeof m.savedAt === 'string' && m.savedAt ? m.savedAt : new Date().toISOString(),
      appVersion: typeof m.appVersion === 'string' ? m.appVersion.slice(0, 30) : '',
      deviceName: typeof m.deviceName === 'string' ? m.deviceName.slice(0, 60) : '',
      preferences: sanitizePreferencesState(state)
    };
  }

  /* Leitura defensiva: arquivo de outro formato, versão futura ou campo
     estranho não entra. Retorna null quando não é uma cópia válida. */
  function sanitizePreferencesBackup(raw) {
    if (!isObject(raw) || raw.format !== BACKUP_FORMAT) return null;
    if (Number(raw.formatVersion) !== BACKUP_FORMAT_VERSION) return null;
    if (!isObject(raw.preferences)) return null;
    return buildPreferencesBackup(raw.preferences, {
      savedAt: typeof raw.savedAt === 'string' ? raw.savedAt : '',
      appVersion: raw.appVersion,
      deviceName: raw.deviceName
    });
  }

  const APPEARANCE_LABELS = { system: 'automático', light: 'claro', dark: 'escuro' };
  const FONT_LABELS = { small: 'pequeno', normal: 'normal', large: 'grande', xlarge: 'maior' };
  const DAY_LABELS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  const PERIOD_LABELS = {
    previous_week: 'semana anterior', last_7_days: 'últimos 7 dias', current_week: 'semana atual'
  };
  const yesNo = (value) => (value ? 'sim' : 'não');
  const folderLabel = (folder) => (folder.mode === 'folder' ? folder.path.join(' › ') : 'pasta do mês');

  /* Resumo do que muda ao restaurar, para a confirmação mostrar antes. */
  function describePreferencesChanges(currentRaw, backupRaw) {
    const current = sanitizePreferencesState(currentRaw);
    const next = sanitizePreferencesState(isObject(backupRaw) ? backupRaw.preferences : null);
    const changes = [];
    const a = current.appSettings;
    const b = next.appSettings;
    if (a.appearance !== b.appearance) {
      changes.push('Aparência: ' + APPEARANCE_LABELS[a.appearance] + ' → ' + APPEARANCE_LABELS[b.appearance]);
    }
    if (a.privacyStartup !== b.privacyStartup) {
      changes.push('Ocultar ao abrir: ' + yesNo(a.privacyStartup) + ' → ' + yesNo(b.privacyStartup));
    }
    if (a.pendingReminder !== b.pendingReminder) {
      changes.push('Resumo de pendências ao abrir: ' + yesNo(a.pendingReminder) + ' → ' + yesNo(b.pendingReminder));
    }
    if (a.screenFont !== b.screenFont) {
      changes.push('Tamanho: ' + FONT_LABELS[a.screenFont] + ' → ' + FONT_LABELS[b.screenFont]);
    }
    if (a.screenBold !== b.screenBold) changes.push('Texto em negrito: ' + yesNo(a.screenBold) + ' → ' + yesNo(b.screenBold));
    if (a.screenContrast !== b.screenContrast) changes.push('Alto contraste: ' + yesNo(a.screenContrast) + ' → ' + yesNo(b.screenContrast));
    if (a.screenReduceMotion !== b.screenReduceMotion) {
      changes.push('Reduzir animações: ' + yesNo(a.screenReduceMotion) + ' → ' + yesNo(b.screenReduceMotion));
    }
    if (folderLabel(current.attachmentFolder) !== folderLabel(next.attachmentFolder)
      || current.attachmentFolder.folderId !== next.attachmentFolder.folderId) {
      changes.push('Pasta dos comprovantes: ' + folderLabel(current.attachmentFolder)
        + ' → ' + folderLabel(next.attachmentFolder));
    }
    const w = current.weeklyReport;
    const x = next.weeklyReport;
    if (w.enabled !== x.enabled) changes.push('Relatório semanal: ' + (w.enabled ? 'ativo' : 'desativado') + ' → ' + (x.enabled ? 'ativo' : 'desativado'));
    if (w.email !== x.email) changes.push('E-mail do relatório: ' + (w.email || 'vazio') + ' → ' + (x.email || 'vazio'));
    if (w.day !== x.day || w.time !== x.time) {
      changes.push('Dia/horário do relatório: ' + DAY_LABELS[Number(w.day)] + ' às ' + w.time
        + ' → ' + DAY_LABELS[Number(x.day)] + ' às ' + x.time);
    }
    if (w.period !== x.period) {
      changes.push('Período do relatório: ' + PERIOD_LABELS[w.period] + ' → ' + PERIOD_LABELS[x.period]);
    }
    if (next.categoryLearning
      && JSON.stringify(current.categoryLearning || []) !== JSON.stringify(next.categoryLearning)) {
      changes.push('Aprendizado de categorias: ' + (current.categoryLearning || []).length
        + ' regra(s) → ' + next.categoryLearning.length + ' regra(s)');
    }
    if (next.customCategories
      && JSON.stringify(current.customCategories || []) !== JSON.stringify(next.customCategories)) {
      changes.push('Categorias personalizadas: ' + (current.customCategories || []).length
        + ' → ' + next.customCategories.length);
    }
    return changes;
  }

  /* Escala da linha de tendência do card "Fecha o mês com". Sem variação
     (tudo já pago/recebido, saldo reto) a linha fica no meio e sem
     preenchimento — antes a escala incluía o zero, a linha colava no topo
     e sobrava um bloco vazio embaixo. Variação pequena em relação ao valor
     também é centrada, sem exagerar a inclinação. */
  function heroTrendScale(values) {
    const nums = (Array.isArray(values) ? values : []).map(Number).filter(Number.isFinite);
    if (!nums.length) return { min: -1, max: 1, flat: true, showArea: false };
    const rawMin = Math.min(...nums);
    const rawMax = Math.max(...nums);
    const range = rawMax - rawMin;
    const center = (rawMin + rawMax) / 2;
    const minRange = Math.max(1, Math.abs(center) * 0.02);
    const flat = range < 0.01;
    const effective = Math.max(range, minRange) * 1.3;
    return {
      min: center - effective / 2,
      max: center + effective / 2,
      flat,
      showArea: !flat && range >= minRange
    };
  }

  /* Cliente da pasta oculta do app. getToken() resolve o acesso OAuth
     (consentimento só no toque do botão, quem chama decide); fetchImpl é
     injetável para teste. */
  function createDriveAppDataClient(options) {
    const opts = isObject(options) ? options : {};
    const getToken = opts.getToken;
    const fetchImpl = opts.fetchImpl || (typeof fetch !== 'undefined' ? fetch : null);
    if (typeof getToken !== 'function' || typeof fetchImpl !== 'function') {
      throw new Error('Cliente do Drive sem token ou sem fetch.');
    }
    const FILES_URL = 'https://www.googleapis.com/drive/v3/files';
    const UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';

    async function request(url, init) {
      const token = await getToken();
      const response = await fetchImpl(url, {
        ...(init || {}),
        headers: { Authorization: 'Bearer ' + token, ...((init && init.headers) || {}) }
      });
      if (!response.ok) {
        let detail = '';
        try {
          const data = await response.json();
          detail = (data && data.error && data.error.message) || '';
        } catch (_) {}
        const error = new Error(detail || ('o Drive respondeu com erro HTTP ' + response.status));
        error.status = response.status;
        throw error;
      }
      return response;
    }

    async function listBackups() {
      const query = "name='" + BACKUP_FILENAME + "' and trashed=false";
      const url = FILES_URL + '?spaces=appDataFolder&q=' + encodeURIComponent(query)
        + '&fields=' + encodeURIComponent('files(id,name,modifiedTime,size)') + '&pageSize=20';
      const data = await (await request(url)).json().catch(() => null);
      const files = data && Array.isArray(data.files) ? data.files.filter((f) => f && f.id) : [];
      return files.sort((a, b) => String(b.modifiedTime || '').localeCompare(String(a.modifiedTime || '')));
    }

    async function downloadBackup(fileId) {
      const response = await request(FILES_URL + '/' + encodeURIComponent(fileId) + '?alt=media');
      const raw = await response.json().catch(() => null);
      return sanitizePreferencesBackup(raw);
    }

    function multipartBody(metadata, backup) {
      const boundary = 'md-prefs-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
      const body = '--' + boundary + '\r\n'
        + 'Content-Type: application/json; charset=UTF-8\r\n\r\n'
        + JSON.stringify(metadata) + '\r\n'
        + '--' + boundary + '\r\n'
        + 'Content-Type: application/json; charset=UTF-8\r\n\r\n'
        + JSON.stringify(backup) + '\r\n'
        + '--' + boundary + '--';
      return { boundary, body };
    }

    async function uploadBackup(backup, existingId) {
      const metadata = existingId
        ? { name: BACKUP_FILENAME, mimeType: 'application/json' }
        : { name: BACKUP_FILENAME, mimeType: 'application/json', parents: ['appDataFolder'] };
      const { boundary, body } = multipartBody(metadata, backup);
      const url = UPLOAD_URL + (existingId ? '/' + encodeURIComponent(existingId) : '')
        + '?uploadType=multipart&fields=' + encodeURIComponent('id,name,modifiedTime');
      const response = await request(url, {
        method: existingId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
        body
      });
      return response.json().catch(() => null);
    }

    async function deleteBackup(fileId) {
      await request(FILES_URL + '/' + encodeURIComponent(fileId), { method: 'DELETE' });
    }

    return { listBackups, downloadBackup, uploadBackup, deleteBackup };
  }

  return {
    BACKUP_FILENAME,
    DRIVE_SCOPE,
    sanitizeAppSettings,
    sanitizeAttachmentFolder,
    sanitizeWeeklyReportSchedule,
    sanitizeCategoryLearning,
    sanitizeCustomCategories,
    sanitizePreferencesState,
    buildPreferencesBackup,
    sanitizePreferencesBackup,
    describePreferencesChanges,
    heroTrendScale,
    createDriveAppDataClient
  };
});
