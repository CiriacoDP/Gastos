/* Indicador de conexão: Online/Offline; sem internet nunca vira “Erro”.
   Erro real de servidor/conflito continua erro quando há internet.
   Rodar: node tests/online-offline.test.js */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const ds = fs.readFileSync(path.join(root, 'data-service.js'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'app/ui.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'app/app.css'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

assert.ok(ds.includes("offline:'Offline'"), 'estado Offline existe');
assert.ok(ds.includes("synced:'Online · Sincronizado'"), 'sincronizado indica Online');
assert.ok(ds.includes("const isOffline=typeof navigator!=='undefined'&&navigator.onLine===false"),
  'offline vem do aparelho');
assert.ok(ds.includes("if(isOffline&&state!=='offline')"),
  'qualquer estado vira Offline sem internet');
assert.ok(ds.includes("state='offline';label=label&&label!=='Pendente'?('Offline · '+label.replace(/^Erro ao /,'').replace(/^Pendente · /,'')):'Offline'"),
  'detalhe pendente preservado sem dizer Erro');
assert.ok(ds.includes("pillText.textContent=state==='error'?'Erro':state==='synced'?'Online':state==='offline'?'Offline':state==='syncing'?'Sincronizando…':state==='pending'?'Pendente':text"),
  'pílula curta mostra Online/Offline e Erro só online');
assert.ok(ds.includes("if(navigator.onLine===false)setSyncSignal('offline'"),
  'refresh prioriza Offline sobre leitura falhada');
assert.ok(ds.includes("if(!pending.length){await refreshSyncSignal();return;}"),
  'voltar a internet troca Offline por Online mesmo sem pendentes');
assert.ok(ui.includes("setSyncSignal('offline','Offline')"),
  'status offline não cai em Pendente/Erro');
assert.ok(css.includes('.sync-pill.offline') && css.includes('.side-sync-btn.offline'),
  'Offline estilizado no celular e no computador');
assert.ok(html.includes('id="syncPillText">Online<'), 'estado inicial indica Online');

console.log('online-offline.test.js: OK');
