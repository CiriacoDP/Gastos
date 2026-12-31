const fs=require('fs'),assert=require('assert');
const css=fs.readFileSync('app/app.css','utf8');
const js=fs.readFileSync('data-service.js','utf8');
const html=fs.readFileSync('index.html','utf8');
// Sidebar (desktop) mostra só o texto curto: Online/Offline, sem "· Sincronizado"
assert.ok(js.includes("syncTextSide'); if(side)side.textContent=state==='error'?'Erro':state==='synced'?'Online':state==='offline'?'Offline'"), 'lateral mostra só Online/Offline');
assert.ok(html.includes('<span id="syncTextSide">Online</span>'), 'texto inicial da lateral é Online');
// Detalhe continua no title/aria
assert.ok(js.includes("sideBtn.title=text"), 'detalhe fica no title da lateral');
// Olhinho com respiro e ícones sem encolher
assert.ok(css.includes('.side-sync-row .eye-toggle{flex:none;width:3.25rem'), 'olhinho com respiro');
assert.ok(css.includes('.side-sync-btn>svg{flex:none}'), 'ícones não encolhem');
assert.ok(css.includes('#syncTextSide{overflow:hidden;text-overflow:ellipsis'), 'texto corta sem vazar');
console.log('ok pilula-sidebar-desktop');
// Pílula não encolhe na coluna flex da sidebar (sumia no tamanho
// Normal+ / tela baixa, espremida até virar um risquinho)
assert.ok(css.includes('.side-sync-row{display:flex;flex:none;'), 'pílula não encolhe na sidebar');
assert.ok(css.includes('height:100vh; flex-direction:column;gap:0.5rem; overflow-y:auto;'), 'sidebar rola sem espremer');
