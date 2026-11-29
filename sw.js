'use strict';

const APP_VERSION = '2.17.2';
const CACHE_PREFIX = 'meu-dinheiro-pwa-';
const CACHE_NAME = CACHE_PREFIX + APP_VERSION;
const UPDATE_STAGE_CACHE = 'meu-dinheiro-update-stage-v1';

const APP_ROOT_URL = new URL('./', self.registration.scope);
const ROOT_KEY = APP_ROOT_URL.href;
const INDEX_URL = new URL('index.html', APP_ROOT_URL).href;
const VERSION_URL = new URL('version.json', APP_ROOT_URL).href;
const MANIFEST_URL = new URL('manifest.webmanifest', APP_ROOT_URL).href;
const ICON_URL = new URL('assets/app-icon.png', APP_ROOT_URL).href;

async function fetchNoStore(url) {
  return fetch(url + (url.includes('?') ? '&' : '?') + '_sw=' + Date.now(), {
    cache: 'no-store',
    redirect: 'follow'
  });
}

async function getStagedResponse(url) {
  try {
    const stage = await caches.open(UPDATE_STAGE_CACHE);
    return await stage.match(url);
  } catch (error) {
    return null;
  }
}

async function fetchStagedOrNetwork(url) {
  return await getStagedResponse(url) || await fetchNoStore(url);
}

async function installCurrentShell() {
  const htmlResponse = await fetchStagedOrNetwork(INDEX_URL);
  if (!htmlResponse.ok) {
    throw new Error('O HTML da versão ' + APP_VERSION + ' ainda não está disponível');
  }

  const html = await htmlResponse.clone().text();
  const expectedMeta = '<meta name="app-version" content="' + APP_VERSION + '">';
  if (!html.includes(expectedMeta)) {
    throw new Error('O HTML publicado ainda não corresponde à versão ' + APP_VERSION);
  }

  const cache = await caches.open(CACHE_NAME);

  // O HTML só entra no cache novo depois de confirmar sua versão.
  await cache.put(ROOT_KEY, htmlResponse.clone());
  await cache.put(INDEX_URL, htmlResponse.clone());

  // O manifesto pode estar terminando de propagar; só o guarda quando corresponder.
  try {
    const versionResponse = await fetchStagedOrNetwork(VERSION_URL);
    if (versionResponse.ok) {
      const release = await versionResponse.clone().json();
      if (release.version === APP_VERSION && release.ready === true) {
        await cache.put(VERSION_URL, versionResponse.clone());
      }
    }
  } catch (error) {
    // A checagem de versão sempre tenta a rede antes de usar esta cópia local.
  }

  // Arquivos auxiliares são opcionais; a versão principal não depende deles.
  for (const url of [MANIFEST_URL, ICON_URL]) {
    try {
      const response = await fetchStagedOrNetwork(url);
      if (response.ok) await cache.put(url, response.clone());
    } catch (error) {
      // A cópia local desses itens pode ser preenchida na próxima visita.
    }
  }
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    try {
      await installCurrentShell();
      await self.skipWaiting();
    } catch (error) {
      // Se o Pages ainda estiver publicando, a instalação falha com segurança.
      // O registro tentará novamente quando o app voltar a ficar ativo.
      const existing = await caches.keys();
      if (!existing.includes(CACHE_NAME)) await caches.delete(CACHE_NAME);
      throw error;
    }
  })());
});

self.addEventListener('message', event => {
  if (event.data === 'GET_APP_VERSION' && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ version: APP_VERSION });
    return;
  }
  if (event.data?.type === 'INSTALL_STAGED_UPDATE') {
    event.waitUntil((async () => {
      const reply = event.ports && event.ports[0];
      try {
        const stage = await caches.open(UPDATE_STAGE_CACHE);
        const metaUrl = new URL('__update_stage_meta__.json', APP_ROOT_URL).href;
        const metaResponse = await stage.match(metaUrl);
        if (!metaResponse) throw new Error('Metadados da atualização não encontrados.');
        const meta = await metaResponse.json();
        if (!Array.isArray(meta.files) || !meta.files.length) throw new Error('Lista de arquivos inválida.');
        const cache = await caches.open(CACHE_NAME);
        for (const path of meta.files) {
          const url = new URL(path, APP_ROOT_URL).href;
          const staged = await stage.match(url);
          if (!staged) throw new Error('Arquivo temporário ausente: ' + path);
          await cache.put(url, staged.clone());
        }
        if (reply) reply.postMessage({ ok: true, version: meta.version });
      } catch (error) {
        if (reply) reply.postMessage({ ok: false, error: error.message || String(error) });
      }
    })());
    return;
  }
  if (event.data?.type === 'CLEAR_UPDATE_STAGE') {
    event.waitUntil(caches.delete(UPDATE_STAGE_CACHE));
  }
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

function extractVersionFromHtml(html) {
  const tag = html.match(/<meta[^>]*name=["']app-version["'][^>]*>/i)?.[0] || '';
  return tag.match(/content=["']([^"']+)["']/i)?.[1] || '';
}

function compareVersions(a, b) {
  const left = String(a || '').split('.').map(Number);
  const right = String(b || '').split('.').map(Number);
  if (left.length !== 3 || right.length !== 3 || [...left, ...right].some(n => !Number.isInteger(n))) return 0;
  for (let i = 0; i < 3; i++) {
    if (left[i] > right[i]) return 1;
    if (left[i] < right[i]) return -1;
  }
  return 0;
}

async function networkFirstDocument(request) {
  const cache = await caches.open(CACHE_NAME);
  if (new URL(request.url).searchParams.has('_update_download')) {
    return fetch(request, { cache: 'no-store' });
  }
  const staged = await getStagedResponse(ROOT_KEY) || await getStagedResponse(INDEX_URL);
  if (staged) {
    const stagedHtml = await staged.clone().text();
    const stagedVersion = extractVersionFromHtml(stagedHtml);
    if (stagedVersion && compareVersions(stagedVersion, APP_VERSION) >= 0) {
      await cache.put(ROOT_KEY, staged.clone());
      await cache.put(INDEX_URL, staged.clone());
      return staged;
    }
  }
  try {
    const response = await fetch(request, { cache: 'no-store' });
    if (response && response.ok) {
      const html = await response.clone().text();
      const deployedVersion = extractVersionFromHtml(html);

      // Nunca substitui uma cópia mais nova por HTML antigo servido temporariamente pela CDN.
      if (deployedVersion && compareVersions(deployedVersion, APP_VERSION) >= 0) {
        await cache.put(ROOT_KEY, response.clone());
        await cache.put(INDEX_URL, response.clone());
        return response;
      }

      const current = await cache.match(ROOT_KEY) || await cache.match(INDEX_URL);
      return current || response;
    }
    return response;
  } catch (error) {
    const cached = await cache.match(ROOT_KEY) || await cache.match(INDEX_URL);
    if (cached) return cached;
    return new Response(
      'O aplicativo está sem conexão e ainda não há uma cópia local disponível. Conecte-se à internet e abra novamente.',
      { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
    );
  }
}

async function networkFirstResource(request, canonicalUrl) {
  if (new URL(request.url).searchParams.has('_update_download')) {
    return fetch(request, { cache: 'no-store' });
  }
  const staged = await getStagedResponse(canonicalUrl);
  if (staged) {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(canonicalUrl, staged.clone());
    return staged;
  }
  try {
    const response = await fetch(request, { cache: 'no-store' });
    if (response && response.ok) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(canonicalUrl, response.clone());
    }
    return response;
  } catch (error) {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(canonicalUrl);
    if (cached) return cached;
    return Response.error();
  }
}

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const targetUrl = event.notification.data && event.notification.data.url
      ? event.notification.data.url
      : ROOT_KEY;
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if ('focus' in client) {
        await client.focus();
        return;
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(targetUrl);
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  if (path.endsWith('/overview-desktop.html') || path.endsWith('/overview-mobile.html')) {
    event.respondWith(networkFirstResource(request, url.origin + path));
    return;
  }
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Nunca intercepta Apps Script, APIs externas ou outros domínios.
  const isAppDocument = request.mode === 'navigate' ||
    url.pathname === new URL(ROOT_KEY).pathname ||
    url.pathname === new URL(INDEX_URL).pathname;

  if (isAppDocument) {
    event.respondWith(networkFirstDocument(request));
    return;
  }

  if (url.pathname === new URL(VERSION_URL).pathname) {
    event.respondWith(networkFirstResource(request, VERSION_URL));
    return;
  }

  const canonicalUrl = url.origin + url.pathname;

  // CSS dos perfis usa rede primeiro para receber atualizações independentes; cache fica como fallback offline.
  if (request.destination === 'style') {
    event.respondWith(networkFirstResource(request, canonicalUrl));
    return;
  }

  if (
    request.destination === 'image' ||
    request.destination === 'manifest' ||
    request.destination === 'script' ||
    request.destination === 'font'
  ) {
    event.respondWith(networkFirstResource(request, canonicalUrl));
  }
});
