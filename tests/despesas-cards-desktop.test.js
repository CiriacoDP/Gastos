/* Despesas igual a Entradas no desktop (2.46.0): 4 cards de resumo
   no topo, linha de texto de totais fora, celular intacto.
   Rodar: node tests/despesas-cards-desktop.test.js */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'app/ui.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'app/app.css'), 'utf8');

/* Cards de Despesas: os quatro do desktop + Importantes (celular). */
for (const id of ['expPaid', 'expPending', 'expTotal', 'expForecast', 'expStar']) {
  assert.ok(html.includes(`id="${id}"`), `card ${id}`);
}
assert.ok(html.includes('card-exp-forecast'), 'card Previsão em Despesas');
assert.ok(html.includes('Recebido − despesas pagas'), 'hint da Previsão igual ao de Entradas');

/* Preenchimento: todos via setMoney (ocultar valores mascara igual). */
for (const id of ['expPaid', 'expPending', 'expTotal', 'expForecast', 'expStar']) {
  assert.ok(ui.includes(`setMoney($('${id}')`), `preenche ${id} via setMoney`);
}
/* Previsão de Despesas = mesma conta de Entradas: recebido − pago. */
assert.ok(
  ui.includes("setMoney($('expForecast'),monthEntries.filter(x=>x.tipo==='Entrada'&&x.pago)"),
  'expForecast soma entradas recebidas'
);
assert.ok(ui.includes(')-paid);'), 'expForecast subtrai despesas pagas');

/* Desktop: cards visíveis na ordem de Entradas, Importantes fora,
   linha de texto de totais escondida. */
const desktop = css.slice(css.indexOf('Despesas igual a Entradas no desktop'));
assert.ok(desktop.includes('#expenseCards{display:grid}'), 'cards visíveis no desktop');
assert.ok(desktop.includes('.card-exp-paid{order:1}'), 'Já pago primeiro');
assert.ok(desktop.includes('.card-exp-pending{order:2}'), 'Falta pagar segundo');
assert.ok(desktop.includes('.card-exp-total{order:3}'), 'Total terceiro');
assert.ok(desktop.includes('.card-exp-forecast{display:block;order:4}'), 'Previsão quarto');
assert.ok(desktop.includes('.card-exp-star{display:none}'), 'Importantes fora no desktop');
assert.ok(css.includes('#view-lancamentos .cards,#view-entradas .cards{grid-column:1/-1}'), 'cards largura toda nas duas');
assert.ok(!css.includes('.month-summary{grid-column:1/-1;display:flex'), 'linha de totais fora do desktop');

/* Celular intacto: Previsão escondida, Importantes continua o quarto. */
assert.ok(css.includes('.card-inc-star,.card-exp-forecast{display:none}'), 'Previsão escondida fora do desktop');
assert.ok(css.includes('#view-lancamentos .month-summary,#view-lancamentos #visibleCount'), 'celular segue sem faixa');
console.log('despesas-cards-desktop: ok');
