/* Despesas e Entradas no mesmo padrão no celular (2.41.0).
   Rodar: node tests/mesmo-padrao-mobile.test.js */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'app/ui.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'app/app.css'), 'utf8');

/* Cards de resumo nas duas abas, mesmos ids de padrão. */
for (const id of ['expenseCards','expPending','expPaid','expTotal','expStar','incReceived','incPending','incTotal','incForecast','incTotalHint']) {
  assert.ok(html.includes(`id="${id}"`), `card ${id}`);
}
assert.strictEqual((html.match(/summary-cards/g) || []).length, 2, 'duas abas com summary-cards');
for (const id of ['expPending','expPaid','expTotal','expStar']) {
  assert.ok(ui.includes(`setMoney($('${id}')`), `preenche ${id}`);
}

/* Filtros numa linha nas duas: estrela também em Entradas, com função. */
assert.ok(html.includes('data-ifilter="star"'), 'estrela em Entradas');
assert.ok(ui.includes("incomeChipFilter==='star'"), 'filtro estrela funciona');
assert.ok(css.includes('#view-entradas .chips{flex-wrap:nowrap'), 'filtros Entradas numa linha');

/* Buscar vira lupa na barra inferior, na mesma linha dos ícones. */
const nav = html.slice(html.indexOf('class="bottomnav"'));
assert.ok(nav.includes('data-nav="busca"') && nav.includes('Buscar'), 'lupa na barra inferior');
assert.ok(nav.indexOf('data-nav="entradas"') < nav.indexOf('data-nav="busca"'), 'lupa depois de Entradas');
assert.ok(nav.indexOf('data-nav="busca"') < nav.indexOf('data-nav="ajustes"'), 'lupa antes de Ajustes');
assert.ok(css.includes('.bottomnav{grid-template-columns:repeat(5,minmax(0,1fr))}'), 'barra com 5 itens');
assert.ok(ui.includes("b.dataset.nav==='busca'"), 'lupa foca a busca');

/* Só celular: cards de Despesas escondidos no desktop, lista compacta igual. */
assert.ok(css.includes('#expenseCards{display:none}'), 'desktop sem cards novos');
assert.ok(css.includes('#incomeList .tx{padding:.625rem .75rem'), 'Entradas compacta igual Despesas');
assert.ok(css.includes('#view-lancamentos .search-wrap,#view-entradas .search-wrap{display:none}'), 'busca das abas sai no celular');
/* Quarto card de Entradas igual ao de Despesas no celular (2.41.1). */
assert.ok(html.includes('id="incStar"') && html.includes('id="incStarHint"'), 'card Importantes em Entradas');
assert.ok(ui.includes("setMoney($('incStar')"), 'preenche incStar');
assert.ok(css.includes('.card-inc-star{display:none}'), 'desktop sem card novo');
assert.ok(css.includes('#view-entradas .card-inc-forecast{display:none}'), 'celular sem Previsão');
assert.ok(css.includes('#view-entradas .card-inc-star{display:block}'), 'celular com Importantes');
assert.ok(css.includes('grid-auto-rows:1fr'), 'cards com mesma altura');
assert.ok(css.includes('.summary-cards .hint{font-size:.75rem;margin-top:0;white-space:nowrap'), 'hint numa linha só');
console.log('mesmo-padrao-mobile: ok');
