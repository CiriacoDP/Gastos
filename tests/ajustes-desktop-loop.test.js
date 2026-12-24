/* Ajustes desktop + rodapé em loop (2.44.0). Rodar: node tests/ajustes-desktop-loop.test.js */
'use strict';
const assert=require('assert');const fs=require('fs');const path=require('path');const root=path.join(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const ui=fs.readFileSync(path.join(root,'app/ui.js'),'utf8');
const css=fs.readFileSync(path.join(root,'app/app.css'),'utf8');
let passed=0;function test(n,f){f();passed++;console.log('ok -',n);}
test('menu de seções agrupado com busca',()=>{
  assert.ok(html.includes('class="set-desktop-nav"'));
  assert.ok(html.includes('id="setDesktopSearch"'));
  for(const label of ['>Você<','>App<','>Conta<','>Aparência<','>Acessibilidade<','>Categorias<','>Automação<','>Conexão<','>Dados<','>Aplicativo<'])assert.ok(html.includes(label),label);
});
test('só desktop: nav escondida fora de 960px e grupos trocam à direita',()=>{
  assert.ok(css.includes('.set-desktop-nav{display:none}'));
  assert.ok(css.includes('#view-ajustes.active{display:grid;grid-template-columns:15.5rem minmax(0,1fr)'));
  assert.ok(css.includes('#view-ajustes>.set-group.set-desktop-active{display:block}'));
  assert.ok(css.includes('position:sticky;top:1.25rem'));
  assert.ok(css.includes('grid-template-rows:auto minmax(0,1fr)'),'lateral e conteúdo na mesma linha da grade');
  assert.ok(css.includes('.set-desktop-nav{display:block;grid-column:1;grid-row:2'));
  assert.ok(css.includes('#view-ajustes>.set-group{grid-column:2;grid-row:2'));
  assert.ok(css.includes('html{scrollbar-gutter:stable}'),'barra de rolagem não empurra a lateral');
  assert.ok(css.includes('#view-ajustes>.set-group:not(.set-desktop-active)'),'só uma seção visível, sem sobreposição');
  assert.ok(ui.includes("classList.add('set-row-anchor')"),'Acessibilidade destaca sem rolar a página nem a lateral');
  assert.ok(ui.includes("if(window.matchMedia('(min-width:960px)').matches)return;"));
});
test('busca filtra seções e Enter abre a primeira',()=>{
  assert.ok(ui.includes('initDesktopSettingsNav'));
  assert.ok(ui.includes("search?.addEventListener('input'"));
  assert.ok(ui.includes("e.key!=='Enter'"));
});
test('loop calmo: 6s, fade, pontinhos, pausa hover, reduzir movimento',()=>{
  assert.ok(html.includes('id="sideLoop"'));
  assert.ok(ui.includes('},6000);'));
  assert.ok(ui.includes("box.addEventListener('mouseenter'"));
  assert.ok(ui.includes("prefers-reduced-motion: reduce"));
  assert.ok(ui.includes("dataset.motion==='reduce'"));
  assert.ok(css.includes('.side-loop-body.fading{opacity:0}'));
  assert.ok(css.includes('.side-loop-dots i.on'));
});
test('loop mostra próxima conta, sincronização e semana, com privacidade',()=>{
  for(const t of ['Próxima conta','Sincronização','Pendentes da semana','maskedMoney'])assert.ok(ui.includes(t),t);
  assert.ok(ui.includes('updateSideLoopSlides(nextBill,totals.pendingExpenses)'));
});
test('zoom mobile continua bloqueado',()=>{
  assert.ok(html.includes('maximum-scale=1.0, user-scalable=no'));
});
console.log(passed+' testes ok');
