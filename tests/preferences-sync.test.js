/* Testes das preferências na conta Google (2.34.0) e da escala da linha
   do card "Fecha o mês com".
   Rodar: node tests/preferences-sync.test.js
   Cobre: lista branca (nunca URL da planilha, lançamento ou chave do
   relatório), leitura defensiva, resumo de mudanças da restauração, linha
   reta centrada sem preenchimento e o cliente Drive appdata com mock. */
'use strict';
const assert = require('assert');
const P = require('../app/preferences-sync.js');

let passed = 0;
function test(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => { passed++; console.log('ok -', name); })
    .catch((error) => { console.error('FALHOU -', name); throw error; });
}

(async () => {
  await test('cópia só leva escolhas do app, nunca segredo nem lançamento', () => {
    const backup = P.buildPreferencesBackup({
      appSettings: {
        appearance: 'dark', privacyStartup: true, pendingReminder: false,
        screenFont: 'large', screenBold: true,
        apiUrl: 'https://exemplo.invalid/segredo', updateNotifications: true
      },
      attachmentFolder: { mode: 'folder', folderId: 'pasta1', path: ['CONTAS', '12 DEZEMBRO'] },
      weeklyReport: {
        enabled: true, email: 'diego@exemplo.com', day: '0', time: '20:00',
        period: 'previous_week', secret: 'chave-secreta', installationId: 'inst-123'
      },
      entries: [{ descricao: 'Mercado', valor: 100 }]
    }, { savedAt: '2026-12-21T23:52:00.000Z', appVersion: '2.34.0', deviceName: 'iPhone' });
    const text = JSON.stringify(backup);
    assert.ok(!text.includes('segredo'), 'URL não vai');
    assert.ok(!text.includes('chave-secreta'), 'chave do relatório não vai');
    assert.ok(!text.includes('inst-123'), 'ID de instalação não vai');
    assert.ok(!text.includes('Mercado'), 'lançamento não vai');
    assert.strictEqual(backup.preferences.appSettings.appearance, 'dark');
    assert.strictEqual(backup.preferences.attachmentFolder.folderId, 'pasta1');
    assert.strictEqual(backup.preferences.weeklyReport.email, 'diego@exemplo.com');
  });

  await test('leitura descarta campo estranho e recusa formato inválido', () => {
    assert.strictEqual(P.sanitizePreferencesBackup(null), null);
    assert.strictEqual(P.sanitizePreferencesBackup({ format: 'outro', formatVersion: 1, preferences: {} }), null);
    assert.strictEqual(P.sanitizePreferencesBackup({
      format: 'meu-dinheiro-preferencias', formatVersion: 99, preferences: {}
    }), null);
    const clean = P.sanitizePreferencesBackup({
      format: 'meu-dinheiro-preferencias', formatVersion: 1,
      savedAt: '2026-12-21T23:52:00.000Z', deviceName: 'iPhone',
      preferences: {
        appSettings: { appearance: 'roxo', privacyStartup: 'sim', screenFont: 'gigante' },
        weeklyReport: { email: 'não é e-mail', day: '9', time: '99:99', period: 'anual', secret: 'x' }
      }
    });
    assert.strictEqual(clean.preferences.appSettings.appearance, 'system');
    assert.strictEqual(clean.preferences.appSettings.privacyStartup, false);
    assert.strictEqual(clean.preferences.appSettings.screenFont, 'normal');
    assert.strictEqual(clean.preferences.weeklyReport.email, '');
    assert.strictEqual(clean.preferences.weeklyReport.day, '0');
    assert.strictEqual(clean.preferences.weeklyReport.time, '20:00');
    assert.ok(!JSON.stringify(clean).includes('"secret"'));
  });

  await test('resumo de mudanças mostra antes e depois', () => {
    const current = {
      appSettings: { appearance: 'system', privacyStartup: false },
      attachmentFolder: { mode: 'month' },
      weeklyReport: { enabled: false, email: '', day: '0', time: '20:00', period: 'previous_week' }
    };
    const backup = P.buildPreferencesBackup({
      appSettings: { appearance: 'dark', privacyStartup: true },
      attachmentFolder: { mode: 'folder', folderId: 'p1', path: ['CONTAS', '12 DEZEMBRO'] },
      weeklyReport: { enabled: true, email: 'a@b.com', day: '1', time: '21:00', period: 'last_7_days' }
    }, {});
    const changes = P.describePreferencesChanges(current, backup);
    assert.ok(changes.includes('Aparência: automático → escuro'));
    assert.ok(changes.includes('Ocultar ao abrir: não → sim'));
    assert.ok(changes.some((c) => c.startsWith('Pasta dos comprovantes: pasta do mês → CONTAS › 12 DEZEMBRO')));
    assert.ok(changes.some((c) => c.startsWith('Relatório semanal: desativado → ativo')));
    assert.deepStrictEqual(P.describePreferencesChanges(backup.preferences, backup), []);
  });

  await test('linha reta fica no meio e sem preenchimento', () => {
    const scale = P.heroTrendScale([1026.33, 1026.33, 1026.33, 1026.33]);
    assert.strictEqual(scale.flat, true);
    assert.strictEqual(scale.showArea, false);
    const y = (v) => 72 - 6 - (v - scale.min) / (scale.max - scale.min) * (72 - 12);
    assert.ok(Math.abs(y(1026.33) - 36) < 0.001, 'meio do gráfico, não o topo');
  });

  await test('variação de verdade mantém preenchimento e escala pelos valores', () => {
    const scale = P.heroTrendScale([100, 500, 300, 1026.33]);
    assert.strictEqual(scale.flat, false);
    assert.strictEqual(scale.showArea, true);
    assert.ok(scale.min < 100 && scale.max > 1026.33);
    const nearFlat = P.heroTrendScale([1026.33, 1024, 1026.33]);
    assert.strictEqual(nearFlat.showArea, false, 'variação mínima não vira bloco');
  });

  await test('cliente Drive appdata: listar, baixar, subir, trocar e apagar', async () => {
    const calls = [];
    const backup = P.buildPreferencesBackup({ appSettings: { appearance: 'dark' } },
      { savedAt: '2026-12-21T23:52:00.000Z', deviceName: 'iPhone' });
    const fetchImpl = async (url, init) => {
      calls.push({ url, init: init || {} });
      const ok = (data) => ({ ok: true, status: 200, json: async () => data });
      if (url.includes('spaces=appDataFolder')) {
        return ok({ files: [
          { id: 'velho', name: 'preferencias.json', modifiedTime: '2026-12-01T00:00:00Z' },
          { id: 'novo', name: 'preferencias.json', modifiedTime: '2026-12-21T00:00:00Z' }
        ] });
      }
      if (url.includes('alt=media')) return ok(backup);
      if ((init || {}).method === 'DELETE') return { ok: true, status: 204, json: async () => null };
      return ok({ id: 'novo', name: 'preferencias.json' });
    };
    const client = P.createDriveAppDataClient({ getToken: async () => 'token-teste', fetchImpl });
    const files = await client.listBackups();
    assert.strictEqual(files[0].id, 'novo', 'mais recente primeiro');
    assert.ok(calls[0].url.includes('spaces=appDataFolder'));
    assert.strictEqual(calls[0].init.headers.Authorization, 'Bearer token-teste');
    const downloaded = await client.downloadBackup('novo');
    assert.strictEqual(downloaded.preferences.appSettings.appearance, 'dark');
    await client.uploadBackup(backup, null);
    const create = calls[calls.length - 1];
    assert.strictEqual(create.init.method, 'POST');
    assert.ok(create.init.body.includes('"parents":["appDataFolder"]'));
    assert.ok(create.init.body.includes('preferencias.json'));
    await client.uploadBackup(backup, 'novo');
    const update = calls[calls.length - 1];
    assert.strictEqual(update.init.method, 'PATCH');
    assert.ok(update.url.includes('/novo?uploadType=multipart'));
    assert.ok(!update.init.body.includes('parents'), 'trocar não muda a pasta');
    await client.deleteBackup('velho');
    assert.strictEqual(calls[calls.length - 1].init.method, 'DELETE');
  });

  await test('erro do Drive vira mensagem honesta com status', async () => {
    const client = P.createDriveAppDataClient({
      getToken: async () => 'token-teste',
      fetchImpl: async () => ({
        ok: false, status: 403,
        json: async () => ({ error: { message: 'permissão negada' } })
      })
    });
    await assert.rejects(() => client.listBackups(), /permissão negada/);
  });

  await test('aprendizado de categorias e personalizadas vão na cópia', () => {
    const backup = P.buildPreferencesBackup({
      appSettings: {},
      categoryLearning: [
        { term: 'bicho', category: 'Pets', count: 3, updatedAt: 10 },
        { term: 'natura', category: 'Compras', count: 2, updatedAt: 9 },
        { term: '', category: 'Pets' },
        { term: 'x', category: 'Sem categoria' }
      ],
      customCategories: ['Pets', 'Pets', '  Igreja  ', 'Sem categoria', 42]
    }, {});
    assert.deepStrictEqual(backup.preferences.categoryLearning, [
      { term: 'bicho', category: 'Pets', count: 3, updatedAt: 10 },
      { term: 'natura', category: 'Compras', count: 2, updatedAt: 9 }
    ]);
    assert.deepStrictEqual(backup.preferences.customCategories, ['Pets', 'Igreja']);
    const changes = P.describePreferencesChanges(
      { appSettings: {}, categoryLearning: [], customCategories: [] }, backup);
    assert.ok(changes.some((c) => c.startsWith('Aprendizado de categorias: 0 regra(s) → 2')));
    assert.ok(changes.some((c) => c.startsWith('Categorias personalizadas: 0 → 2')));
  });

  await test('cópia antiga sem aprendizado não apaga o do aparelho', () => {
    const old = P.sanitizePreferencesBackup({
      format: 'meu-dinheiro-preferencias', formatVersion: 1,
      preferences: { appSettings: { appearance: 'dark' } }
    });
    assert.strictEqual(old.preferences.categoryLearning, null);
    assert.strictEqual(old.preferences.customCategories, null);
    const changes = P.describePreferencesChanges(
      { appSettings: { appearance: 'dark' },
        categoryLearning: [{ term: 'bicho', category: 'Pets', count: 1, updatedAt: 1 }],
        customCategories: ['Pets'] },
      old);
    assert.deepStrictEqual(changes, []);
  });

  console.log('\n' + passed + ' testes passaram.');
})().catch((error) => { console.error(error); process.exit(1); });
