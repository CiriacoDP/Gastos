/* Categoria automática local: histórico, aprendizado, personalizadas.
   Rodar: node tests/category-suggest.test.js */
'use strict';
const assert = require('assert');
const C = require('../app/category-suggest.js');

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('ok -', name);
}

const history = [
  { description: 'Natura cartão Madalena', category: 'Compras', amount: 47.9 },
  { description: 'Nubank', category: 'Compras', amount: 850.96 },
  { description: 'Mercearia Cartão Antonia', category: 'Compras', amount: 14 },
  { description: 'Barbearia Cartão Antonia', category: 'Compras', amount: 35 },
  { description: 'Farmácia Pague Menos', category: 'Saude', amount: 86.4 },
  { description: 'Mercado Comper', category: 'Mercado', amount: 612.33 },
  { description: 'Conta de luz', category: 'Moradia', amount: 306.22 },
  { description: 'Internet fibra', category: 'Assinaturas', amount: 119.9 },
  { description: 'Posto Shell gasolina', category: 'Combustivel', amount: 200 },
  { description: 'Padaria do bairro', category: 'Alimentacao', amount: 28.5 },
  { description: 'Escola Pedro', category: 'Educacao', amount: 450 },
  { description: 'Petshop Bicho Solto', category: 'Pets', amount: 189.9 },
  { description: 'Petshop Bicho Solto ração', category: 'Pets', amount: 210 }
];

function suggest(description, extra) {
  return C.suggestCategory({ description, history, ...(extra || {}) });
}

test('descrição parecida com o histórico aplica com certeza', () => {
  const result = suggest('Natura cartão');
  assert.strictEqual(result.category, 'Compras');
  assert.strictEqual(result.level, 'certain');
  assert.strictEqual(result.source, 'historico');
});

test('mesma descrição de antes, categoria personalizada inclusive', () => {
  const result = suggest('Petshop Bicho Solto');
  assert.strictEqual(result.category, 'Pets');
  assert.strictEqual(result.level, 'certain');
});

test('palavra rara identifica: barbearia e mercearia', () => {
  assert.strictEqual(suggest('Barbearia').category, 'Compras');
  assert.strictEqual(suggest('Mercearia').category, 'Compras');
});

test('farmácia e remédio caem em Saúde', () => {
  const result = suggest('Farmácia remédio Pedro');
  assert.strictEqual(result.category, 'Saude');
  assert.strictEqual(result.level, 'certain');
});

test('mercado do mês não confunde com mercado livre', () => {
  assert.strictEqual(suggest('Comper mercado do mês').category, 'Mercado');
  const online = suggest('Mercado Livre fone');
  assert.strictEqual(online.category, 'Compras');
});

test('conta de água e internet seguem o padrão conhecido', () => {
  assert.strictEqual(suggest('Conta de água').category, 'Moradia');
  assert.strictEqual(suggest('Internet').category, 'Assinaturas');
});

test('erro de digitação ainda reconhece', () => {
  assert.strictEqual(suggest('Farmaciaa').category, 'Saude');
  assert.strictEqual(suggest('Supermercdo').category, 'Mercado');
});

test('aprendizado com categoria personalizada reforça e corrige', () => {
  let rules = C.learnCategoryRule([], 'Bicho Solto ração', 'Pets', 1000);
  rules = C.learnCategoryRule(rules, 'Bicho Solto banho', 'Pets', 2000);
  assert.strictEqual(rules[0].count, 2);
  const result = C.suggestCategory({
    description: 'Bicho Solto vacina', history: [], learnedRules: rules
  });
  assert.strictEqual(result.category, 'Pets');
  assert.strictEqual(result.level, 'certain');
  assert.strictEqual(result.source, 'aprendizado');

  rules = C.learnCategoryRule(rules, 'Bicho Solto vacina', 'Saude', 3000);
  assert.strictEqual(rules[0].category, 'Saude');
  assert.strictEqual(rules[0].count, 1, 'correção nova troca a regra');
});

test('histórico dividido vira sugestão, não certeza', () => {
  const divided = [
    { description: 'Loja centro presente', category: 'Compras' },
    { description: 'Loja centro passeio', category: 'Lazer' }
  ];
  const result = C.suggestCategory({ description: 'Loja centro', history: divided });
  assert.strictEqual(result.level, 'suggest');
  assert.ok(['Compras', 'Lazer'].includes(result.category));
});

test('descrição sem evidência não inventa categoria', () => {
  const result = suggest('Xyzabc qwerty');
  assert.strictEqual(result.category, '');
  assert.strictEqual(result.level, '');
});

test('valor parecido ajuda a desempatar', () => {
  const tied = [
    { description: 'Cartão Antonia', category: 'Compras', amount: 35 },
    { description: 'Cartão Madalena', category: 'Moradia', amount: 900 }
  ];
  const result = C.suggestCategory({ description: 'Cartão', history: tied, amount: 36 });
  assert.strictEqual(result.category, 'Compras');
});

test('sanitização do aprendizado descarta lixo e limita', () => {
  const clean = C.sanitizeCategoryLearning([
    { term: 'Bicho Solto', category: 'Pets', count: 3, updatedAt: 5 },
    { term: '', category: 'Pets' },
    { term: 'x', category: 'Sem categoria' },
    { term: 'segredo', category: 'x'.repeat(80), count: 99999 },
    'lixo',
    null
  ]);
  assert.strictEqual(clean.length, 2);
  assert.strictEqual(clean.find((r) => r.term === 'bicho solto').count, 3);
  assert.ok(clean.every((r) => r.category.length <= 30 && r.count <= 999));
});

console.log('\n' + passed + ' testes passaram.');
