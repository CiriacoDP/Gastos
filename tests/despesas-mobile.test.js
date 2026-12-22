/* Despesas no celular em linhas compactas (opção A, 2.37.0).
   Rodar: node tests/despesas-mobile.test.js */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'app/ui.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'app/app.css'), 'utf8');

/* Filtros numa linha: estrela e filtros avançados viram ícone no celular,
   com rótulo completo preservado para o desktop e leitores de tela. */
assert.ok(html.includes('class="filter-bar"'), 'barra de filtros');
assert.ok(html.includes('chip-label-short'), 'estrela curta');
assert.ok(html.includes('adv-label-short'), 'filtros avançados curto');
assert.ok(html.includes('★ = importantes · ☰ = filtros avançados'), 'legenda');
for (const f of ['all', 'pend', 'paid', 'star']) {
  assert.ok(html.includes(`data-filter="${f}"`), `filtro ${f} continua`);
}
assert.ok(html.includes('id="advToggle"') && html.includes('id="advPanel"'), 'painel avançado continua');

/* Faixa Falta pagar/Já pago no celular; resumo do desktop intacto. */
assert.ok(ui.includes('Falta pagar') && ui.includes('sum-mobile-paid'), 'faixa mobile');
assert.ok(ui.includes('Total do mês') && ui.includes('sum-desktop'), 'resumo desktop intacto');

/* Selos agrupados para virarem texto colorido numa linha só. */
assert.ok(ui.includes('class="tx-badges"'), 'selos agrupados');
assert.ok(ui.includes('Programada') && ui.includes('dueBadge(item)'), 'selos continuam');

/* Tudo só abaixo de 960px; desktop com display:contents na barra. */
assert.ok(css.includes('@media (max-width:959px)'), 'só mobile');
assert.ok(css.includes('.filter-bar{display:contents}'), 'desktop intacto');
assert.ok(css.includes('#fullList .badge{background:none'), 'selo vira texto');
console.log('despesas-mobile: ok');
