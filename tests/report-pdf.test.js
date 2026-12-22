'use strict';
/* Testes do PDF do mês (app/report-pdf.js): PDF vetorial gerado no
   aparelho, texto selecionável, sem biblioteca externa. */
const assert = require('node:assert');
const { buildMonthReportPdf, money } = require('../app/report-pdf.js');

const row = (description, amount, paid, positive) => ({
  description,
  meta: 'Moradia · Fixa · Diego',
  status: paid ? (positive ? 'Recebida' : 'Paga') : positive ? 'A receber' : 'Pendente',
  paid: !!paid,
  positive: !!positive,
  important: false,
  amount
});

const expenses = Array.from({ length: 40 }, (_, i) =>
  row('Conta número ' + (i + 1), 100 + i * 37.5, i % 3 !== 0)
);
const model = {
  monthLabel: 'Dezembro de 2026',
  prevMonthLabel: 'Novembro de 2026',
  generatedAt: '15/12/2026, 16:30',
  summary: 'Sobrou R$ 1.234,56 em dezembro de 2026. Ainda falta pagar R$ 890,00 em 3 contas.',
  totals: { income: 8000, expenses: 6765.44, balance: 1234.56, pending: 890, paidExpenses: 5875.44, paidIncome: 8000, pendingIncome: 0 },
  counts: { income: 2, expenses: 40, pending: 3 },
  comparison: [
    { label: 'Entradas', current: 8000, previous: 7500 },
    { label: 'Despesas', current: 6765.44, previous: 7100 },
    { label: 'Saldo do mês', current: 1234.56, previous: 400 }
  ],
  pending: expenses.filter((r) => !r.paid).slice(0, 3),
  categories: [
    { name: 'Moradia', total: 2500, percent: 36.9 },
    { name: 'Mercado', total: 1800, percent: 26.6 }
  ],
  top5: expenses.slice().sort((a, b) => b.amount - a.amount).slice(0, 5),
  expenses,
  incomes: [row('Salário', 7500, true, true)],
  documents: [{
    name: 'Energia elétrica.pdf',
    entryDescription: 'Energia elétrica',
    folderPath: 'CONTAS › 12 DEZEMBRO',
    url: 'https://drive.google.com/file/d/exemplo/view'
  }],
  checklist: expenses.filter((r) => r.paid).slice(0, 4)
};

const bytes = buildMonthReportPdf(model);
const text = Buffer.from(bytes).toString('latin1');
assert.ok(text.startsWith('%PDF-1.4'), 'cabeçalho PDF');
assert.ok(text.includes('%%EOF'), 'fim do PDF');
assert.ok(bytes.length < 300 * 1024, 'arquivo leve: ' + bytes.length + ' bytes');
assert.ok(!text.includes('/Subtype /Image'), 'sem imagem rasterizada');
/* Texto presente como texto (WinAnsi), não desenhado como imagem. */
assert.ok(text.includes('(Meu Dinheiro)'), 'título em texto');
assert.ok(text.includes('Resumo e compara'), 'seção de comparação');
assert.ok(text.includes('Gastos por categoria'), 'gráfico por categoria');
assert.ok(text.includes('Top 5 maiores gastos'), 'top 5');
assert.ok(text.includes('Comprovantes anexados'), 'comprovantes');
assert.ok(text.includes('Checklist'), 'checklist');
assert.ok(text.includes('/Subtype /Link'), 'link do comprovante');
assert.ok(text.includes('drive.google.com'), 'URL do comprovante');
const pageCount = (text.match(/\/Type \/Page[^s]/g) || []).length;
assert.ok(pageCount >= 3, 'várias páginas: ' + pageCount);
assert.ok(text.includes('de ' + pageCount), 'número de página com total');
/* Fluxo compacto: sem capa nem índice, conteúdo já na primeira página. */
assert.ok(!text.includes('ndice'), 'sem índice');
const firstPage = text.split('stream\n')[1] || '';
assert.ok(firstPage.includes('Resumo e compara'), 'resumo já na primeira página');
assert.ok(firstPage.includes('Gastos por categoria'), 'categorias já na primeira página');

/* Sem backend atualizado: seções avisam em vez de fingir. */
const semDocs = buildMonthReportPdf({ ...model, documents: null, checklist: null, comparison: null });
const semDocsText = Buffer.from(semDocs).toString('latin1');
assert.ok(semDocsText.includes('backend desatualizado'), 'aviso sem lista de comprovantes');
assert.ok(semDocsText.includes('m'), 'gera mesmo sem comparação');

/* Mês anterior sem dados (zeros) não vira comparação falsa. */
const semAnterior = buildMonthReportPdf({
  ...model,
  comparison: model.comparison.map((item) => ({ ...item, previous: 0 }))
});
const semAnteriorText = Buffer.from(semAnterior).toString('latin1');
assert.ok(!semAnteriorText.includes('comparado a'), 'sem comparação quando mês anterior está vazio');
assert.ok(semAnteriorText.includes('buscar o m'), 'avisa que não deu para comparar');

assert.strictEqual(money(1234.56), 'R$ 1.234,56');
assert.strictEqual(money(-50), '- R$ 50,00');
console.log('report-pdf.test.js OK (' + pageCount + ' páginas, ' + bytes.length + ' bytes)');
