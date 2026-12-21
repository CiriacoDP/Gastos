/* PDF do mês gerado no aparelho, sem biblioteca externa e sem internet:
   PDF vetorial com texto selecionável/pesquisável (fontes padrão Helvetica),
   arquivo leve, capa-resumo, índice com páginas, comparação com o mês
   anterior, gráfico por categoria, Top 5, comprovantes com link e
   checklist de contas pagas sem comprovante. */
(function (global) {
  'use strict';

  var PAGE_W = 595.28; // A4
  var PAGE_H = 841.89;
  var MARGIN = 42;
  var CONTENT_W = PAGE_W - MARGIN * 2;

  var COLORS = {
    band: [0.043, 0.208, 0.259],      // azul petróleo #0b3542
    bandSoft: [0.85, 0.92, 0.94],
    ink: [0.086, 0.188, 0.227],
    muted: [0.478, 0.545, 0.576],
    line: [0.89, 0.922, 0.937],
    green: [0.118, 0.49, 0.31],
    greenBg: [0.902, 0.957, 0.925],
    amber: [0.725, 0.478, 0.07],
    amberBg: [0.992, 0.953, 0.878],
    amberLine: [0.941, 0.851, 0.659],
    red: [0.753, 0.224, 0.169],
    redBg: [0.992, 0.925, 0.914],
    petrol: [0.059, 0.435, 0.549],
    petrolBg: [0.91, 0.945, 0.957],
    bar: [0.059, 0.435, 0.549],
    white: [1, 1, 1]
  };

  /* Larguras Helvetica (unidades/1000) para ASCII imprimível. */
  var WIDTHS = {
    ' ': 278, '!': 278, '"': 355, '#': 556, '$': 556, '%': 889, '&': 667,
    "'": 222, '(': 333, ')': 333, '*': 389, '+': 584, ',': 278, '-': 333,
    '.': 278, '/': 278, ':': 278, ';': 278, '<': 584, '=': 584, '>': 584,
    '?': 556, '@': 1015, '[': 278, '\\': 278, ']': 278, '^': 469, '_': 556,
    '`': 333, '{': 334, '|': 260, '}': 334, '~': 584
  };
  '0123456789'.split('').forEach(function (c) { WIDTHS[c] = 556; });
  var UPPER = { A: 667, B: 667, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 500, K: 667, L: 556, M: 833, N: 722, O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611 };
  var LOWER = { a: 556, b: 556, c: 500, d: 556, e: 556, f: 278, g: 556, h: 556, i: 222, j: 222, k: 500, l: 222, m: 833, n: 556, o: 556, p: 556, q: 556, r: 333, s: 500, t: 278, u: 556, v: 500, w: 722, x: 500, y: 500, z: 500 };
  Object.keys(UPPER).forEach(function (c) { WIDTHS[c] = UPPER[c]; });
  Object.keys(LOWER).forEach(function (c) { WIDTHS[c] = LOWER[c]; });

  function baseChar(c) {
    var map = { 'á': 'a', 'à': 'a', 'â': 'a', 'ã': 'a', 'ä': 'a', 'é': 'e', 'è': 'e', 'ê': 'e', 'ë': 'e', 'í': 'i', 'ì': 'i', 'î': 'i', 'ó': 'o', 'ò': 'o', 'ô': 'o', 'õ': 'o', 'ö': 'o', 'ú': 'u', 'ù': 'u', 'û': 'u', 'ü': 'u', 'ç': 'c', 'ñ': 'n' };
    var lower = c.toLowerCase();
    if (map[lower]) return c === lower ? map[lower] : map[lower].toUpperCase();
    return c;
  }
  function textWidth(text, size, bold) {
    var total = 0;
    String(text).split('').forEach(function (c) {
      var w = WIDTHS[baseChar(c)];
      total += (w == null ? 556 : w);
    });
    return (total / 1000) * size * (bold ? 1.02 : 1);
  }

  /* WinAnsi (CP1252) bytes; caracteres fora do mapa viram alternativa segura. */
  var CP1252 = { '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f };
  function winAnsiBytes(text) {
    var bytes = [];
    String(text).split('').forEach(function (c) {
      var code = c.charCodeAt(0);
      if (code < 128 || (code >= 160 && code <= 255)) bytes.push(code);
      else if (CP1252[c]) bytes.push(CP1252[c]);
      else if (c === '−' || c === '–') bytes.push(0x96);
      else if (c === '★') bytes.push(42); // *
      else if (c === '✓') bytes.push(0x95);
      else bytes.push(63); // ?
    });
    return bytes;
  }
  function pdfString(text) {
    var out = '(';
    winAnsiBytes(text).forEach(function (b) {
      if (b === 40 || b === 41 || b === 92) out += '\\' + String.fromCharCode(b);
      else if (b >= 32 && b < 127) out += String.fromCharCode(b);
      else out += '\\' + b.toString(8).padStart(3, '0');
    });
    return out + ')';
  }
  function num(n) { return String(Math.round(n * 100) / 100); }
  function rgb(c) { return num(c[0]) + ' ' + num(c[1]) + ' ' + num(c[2]); }

  function money(value) {
    var v = Number(value) || 0;
    var sign = v < 0 ? '- ' : '';
    var parts = Math.abs(v).toFixed(2).split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return sign + 'R$ ' + parts[0] + ',' + parts[1];
  }

  /* ---------- documento ---------- */
  function PdfDoc() {
    this.pages = []; // {ops:[], links:[{rect,url}]}
    this.page = null;
    this.y = 0;
  }
  PdfDoc.prototype.newPage = function () {
    this.page = { ops: [], links: [] };
    this.pages.push(this.page);
    this.y = PAGE_H - MARGIN;
    return this.page;
  };
  PdfDoc.prototype.ensure = function (height) {
    if (this.y - height < MARGIN + 18) this.newPage();
  };
  PdfDoc.prototype.rect = function (x, yTop, w, h, color, stroke) {
    var y = yTop - h;
    this.page.ops.push(rgb(color) + (stroke ? ' RG ' : ' rg ') + num(x) + ' ' + num(y) + ' ' + num(w) + ' ' + num(h) + ' re ' + (stroke ? 'S' : 'f'));
  };
  PdfDoc.prototype.line = function (x1, y1, x2, y2, color, width) {
    this.page.ops.push(rgb(color) + ' RG ' + num(width || 0.7) + ' w ' + num(x1) + ' ' + num(y1) + ' m ' + num(x2) + ' ' + num(y2) + ' l S');
  };
  PdfDoc.prototype.text = function (text, x, yBaseline, size, bold, color) {
    this.page.ops.push('BT /' + (bold ? 'F2' : 'F1') + ' ' + num(size) + ' Tf ' + rgb(color || COLORS.ink) + ' rg ' +
      num(x) + ' ' + num(yBaseline) + ' Td ' + pdfString(text) + ' Tj ET');
  };
  PdfDoc.prototype.textRight = function (text, xRight, yBaseline, size, bold, color) {
    this.text(text, xRight - textWidth(text, size, bold), yBaseline, size, bold, color);
  };
  PdfDoc.prototype.wrap = function (text, maxWidth, size, bold) {
    var words = String(text || '').split(/\s+/).filter(Boolean);
    if (!words.length) return [''];
    var lines = [];
    var current = '';
    words.forEach(function (word) {
      var trial = current ? current + ' ' + word : word;
      if (textWidth(trial, size, bold) <= maxWidth || !current) current = trial;
      else { lines.push(current); current = word; }
    });
    if (current) lines.push(current);
    return lines;
  };
  /* Parágrafo com quebra; devolve altura usada. */
  PdfDoc.prototype.paragraph = function (text, x, width, size, bold, color, lineHeight) {
    var lines = this.wrap(text, width, size, bold);
    var lh = lineHeight || size * 1.35;
    var self = this;
    lines.forEach(function (lineText, i) {
      self.text(lineText, x, self.y - size - i * lh, size, bold, color);
    });
    var used = lines.length * lh;
    this.y -= used;
    return used;
  };
  PdfDoc.prototype.triangle = function (cx, cy, up, color) {
    var s = 4.2;
    var pts = up
      ? [[cx, cy + s], [cx - s, cy - s * 0.8], [cx + s, cy - s * 0.8]]
      : [[cx, cy - s], [cx - s, cy + s * 0.8], [cx + s, cy + s * 0.8]];
    this.page.ops.push(rgb(color) + ' rg ' + pts.map(function (p, i) {
      return num(p[0]) + ' ' + num(p[1]) + (i === 0 ? ' m' : ' l');
    }).join(' ') + ' h f');
  };
  PdfDoc.prototype.checkMark = function (cx, cy, color) {
    this.line(cx - 4, cy, cx - 1, cy - 3.4, color, 1.6);
    this.line(cx - 1, cy - 3.4, cx + 4.4, cy + 3.8, color, 1.6);
  };
  PdfDoc.prototype.link = function (x, yTop, w, h, url) {
    if (!url) return;
    this.page.links.push({ rect: [x, yTop - h, x + w, yTop], url: String(url) });
  };

  PdfDoc.prototype.build = function (title) {
    var objects = [];
    function addObject(body) { objects.push(body); return objects.length; } // 1-based
    var fontRegular = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    var fontBold = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    var pagesId = addObject(''); // preenchido depois
    var pageIds = [];
    var self = this;
    this.pages.forEach(function (page) {
      var stream = page.ops.join('\n');
      var contentId = addObject('<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream');
      var annots = '';
      if (page.links.length) {
        var annotIds = page.links.map(function (link) {
          return addObject('<< /Type /Annot /Subtype /Link /Rect [' + link.rect.map(num).join(' ') +
            '] /Border [0 0 0] /A << /S /URI /URI ' + pdfString(link.url) + ' >> >>');
        });
        annots = ' /Annots [' + annotIds.map(function (id) { return id + ' 0 R'; }).join(' ') + ']';
      }
      var pageId = addObject('<< /Type /Page /Parent ' + pagesId + ' 0 R /MediaBox [0 0 ' + num(PAGE_W) + ' ' + num(PAGE_H) +
        '] /Resources << /Font << /F1 ' + fontRegular + ' 0 R /F2 ' + fontBold + ' 0 R >> >> /Contents ' + contentId + ' 0 R' + annots + ' >>');
      pageIds.push(pageId);
    });
    objects[pagesId - 1] = '<< /Type /Pages /Kids [' + pageIds.map(function (id) { return id + ' 0 R'; }).join(' ') + '] /Count ' + pageIds.length + ' >>';
    var infoId = addObject('<< /Title ' + pdfString(title) + ' /Creator (Meu Dinheiro) >>');
    var catalogId = addObject('<< /Type /Catalog /Pages ' + pagesId + ' 0 R >>');

    var out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
    var offsets = [0];
    objects.forEach(function (body, i) {
      offsets.push(out.length);
      out += (i + 1) + ' 0 obj\n' + body + '\nendobj\n';
    });
    var xrefPos = out.length;
    out += 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
    for (var i = 1; i <= objects.length; i++) {
      out += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
    }
    out += 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root ' + catalogId + ' 0 R /Info ' + infoId +
      ' 0 R >>\nstartxref\n' + xrefPos + '\n%%EOF';
    var bytes = new Uint8Array(out.length);
    for (var j = 0; j < out.length; j++) bytes[j] = out.charCodeAt(j) & 0xff;
    return bytes;
  };

  /* ---------- layout do relatório ---------- */
  var SECTIONS = [
    'Resumo e comparação',
    'Ainda falta pagar',
    'Gastos por categoria',
    'Top 5 maiores gastos',
    'Despesas do mês',
    'Entradas do mês',
    'Comprovantes anexados',
    'Checklist: contas sem comprovante'
  ];

  function sectionTitle(doc, title, rightText, sectionPages) {
    doc.ensure(38);
    if (sectionPages && sectionPages[title] == null) sectionPages[title] = doc.pages.length;
    doc.y -= 10;
    doc.text(title, MARGIN, doc.y - 11, 12, true, COLORS.ink);
    if (rightText) doc.textRight(rightText, PAGE_W - MARGIN, doc.y - 10, 8.5, false, COLORS.muted);
    doc.y -= 17;
    doc.line(MARGIN, doc.y, PAGE_W - MARGIN, doc.y, COLORS.line, 0.8);
    doc.y -= 6;
  }

  function entryRow(doc, row) {
    var descLines = doc.wrap(row.description + (row.important ? ' *' : ''), CONTENT_W - 190, 9.5, true);
    var metaLines = row.meta ? doc.wrap(row.meta, CONTENT_W - 190, 8.5, false) : [];
    var height = Math.max(26, descLines.length * 12 + metaLines.length * 10 + 8);
    doc.ensure(height + 4);
    var top = doc.y;
    descLines.forEach(function (lineText, i) {
      doc.text(lineText, MARGIN, top - 11 - i * 12, 9.5, true, COLORS.ink);
    });
    metaLines.forEach(function (lineText, i) {
      doc.text(lineText, MARGIN, top - 11 - descLines.length * 12 - i * 10, 8, false, COLORS.muted);
    });
    // selo de status
    var statusW = textWidth(row.status, 8, true) + 16;
    var statusX = PAGE_W - MARGIN - 108 - statusW;
    doc.rect(statusX, top - 2, statusW, 14, row.paid ? COLORS.green : COLORS.amber);
    doc.text(row.status, statusX + 8, top - 12, 7.5, true, COLORS.white);
    doc.textRight((row.positive ? '+ ' : '- ') + money(Math.abs(row.amount)), PAGE_W - MARGIN, top - 11, 9.5, true, row.positive ? COLORS.green : COLORS.ink);
    doc.y = top - height;
    doc.line(MARGIN, doc.y + 4, PAGE_W - MARGIN, doc.y + 4, COLORS.line, 0.6);
  }

  function totalLine(doc, label, value) {
    doc.ensure(20);
    doc.textRight(label + ':  ' + money(value), PAGE_W - MARGIN, doc.y - 12, 10, true, COLORS.ink);
    doc.y -= 18;
  }

  function renderReport(model, sectionPages) {
    var doc = new PdfDoc();
    var totals = model.totals;

    /* Capa-resumo */
    doc.newPage();
    doc.rect(0, PAGE_H, PAGE_W, 128, COLORS.band);
    doc.text('Meu Dinheiro', MARGIN, PAGE_H - 48, 20, true, COLORS.white);
    doc.text('Relatório financeiro completo', MARGIN, PAGE_H - 68, 9.5, false, COLORS.bandSoft);
    doc.text(model.monthLabel + '  ·  gerado em ' + model.generatedAt, MARGIN, PAGE_H - 88, 9.5, false, COLORS.bandSoft);
    doc.y = PAGE_H - 150;
    doc.paragraph(model.summary, MARGIN, CONTENT_W, 9.5, true, COLORS.ink, 14);
    doc.y -= 8;

    var cards = [
      { label: 'ENTRADAS', value: totals.income, sub: model.counts.income + (model.counts.income === 1 ? ' lançamento' : ' lançamentos'), bg: COLORS.greenBg, fg: COLORS.green },
      { label: 'DESPESAS', value: totals.expenses, sub: model.counts.expenses + (model.counts.expenses === 1 ? ' lançamento' : ' lançamentos'), bg: COLORS.petrolBg, fg: COLORS.petrol },
      { label: 'SALDO DO MÊS', value: totals.balance, sub: 'entradas - despesas', bg: totals.balance < 0 ? COLORS.redBg : COLORS.greenBg, fg: totals.balance < 0 ? COLORS.red : COLORS.green },
      { label: 'AINDA FALTA PAGAR', value: totals.pending, sub: model.counts.pending + (model.counts.pending === 1 ? ' conta pendente' : ' contas pendentes'), bg: COLORS.amberBg, fg: COLORS.amber }
    ];
    var cardW = (CONTENT_W - 12) / 2;
    cards.forEach(function (card, i) {
      var x = MARGIN + (i % 2) * (cardW + 12);
      var top = doc.y - Math.floor(i / 2) * 68;
      doc.rect(x, top, cardW, 60, card.bg);
      doc.text(card.label, x + 12, top - 17, 7.5, true, card.fg);
      doc.text(money(card.value), x + 12, top - 37, 14, true, COLORS.ink);
      doc.text(card.sub, x + 12, top - 52, 8, false, COLORS.muted);
    });
    doc.y -= 146;

    /* Índice (páginas preenchidas na segunda passagem) */
    doc.text('Índice', MARGIN, doc.y - 11, 12, true, COLORS.ink);
    doc.y -= 24;
    SECTIONS.forEach(function (title) {
      var page = sectionPages && sectionPages[title] ? String(sectionPages[title]) : '–';
      doc.text(title, MARGIN, doc.y - 10, 9.5, false, COLORS.ink);
      doc.textRight(page, PAGE_W - MARGIN, doc.y - 10, 9.5, false, COLORS.muted);
      var dotsStart = MARGIN + textWidth(title, 9.5, false) + 8;
      var dotsEnd = PAGE_W - MARGIN - textWidth(page, 9.5, false) - 8;
      for (var x = dotsStart; x < dotsEnd; x += 7) doc.text('.', x, doc.y - 10, 9.5, false, COLORS.line);
      doc.y -= 16;
    });

    /* Resumo e comparação */
    doc.newPage();
    var hasComparison = model.comparison && model.comparison.length &&
      model.comparison.some(function (item) { return item.previous != null && item.previous !== 0; });
    sectionTitle(doc, SECTIONS[0], hasComparison && model.prevMonthLabel ? 'comparado a ' + model.prevMonthLabel.toLowerCase() : '', sectionPages);
    if (hasComparison) {
      model.comparison.forEach(function (item) {
        doc.ensure(24);
        var top = doc.y;
        doc.text(item.label, MARGIN, top - 11, 9.5, true, COLORS.ink);
        doc.textRight(money(item.current), MARGIN + 300, top - 11, 9.5, false, COLORS.ink);
        if (item.previous == null) {
          doc.textRight('sem mês anterior', PAGE_W - MARGIN, top - 11, 8.5, false, COLORS.muted);
        } else {
          var diff = item.current - item.previous;
          var pct = item.previous !== 0 ? (diff / Math.abs(item.previous)) * 100 : null;
          var up = diff > 0;
          var flat = Math.abs(diff) < 0.005;
          var good = item.label === 'Despesas' ? !up : up;
          var color = flat ? COLORS.muted : good ? COLORS.green : COLORS.red;
          var label = flat ? 'igual ao mês anterior'
            : (pct == null ? '' : Math.abs(pct).toFixed(1).replace('.', ',') + '% ') +
              '(' + (diff > 0 ? '+' : '-') + money(Math.abs(diff)) + ')';
          if (!flat) doc.triangle(PAGE_W - MARGIN - textWidth(label, 9, true) - 12, top - 8, up, color);
          doc.textRight(label, PAGE_W - MARGIN, top - 11, 9, true, color);
        }
        doc.y = top - 21;
        doc.line(MARGIN, doc.y + 5, PAGE_W - MARGIN, doc.y + 5, COLORS.line, 0.6);
      });
    } else {
      doc.paragraph('Não foi possível buscar o mês anterior para comparar (sem conexão ou sem dados).', MARGIN, CONTENT_W, 9, false, COLORS.muted);
    }
    doc.y -= 6;
    doc.paragraph('Já pago: ' + money(totals.paidExpenses) + '  ·  Já recebido: ' + money(totals.paidIncome) +
      (totals.pendingIncome ? '  ·  A receber: ' + money(totals.pendingIncome) : ''),
      MARGIN, CONTENT_W, 9, false, COLORS.muted);

    /* Ainda falta pagar */
    sectionTitle(doc, SECTIONS[1], model.pending.length + (model.pending.length === 1 ? ' conta' : ' contas'), sectionPages);
    if (model.pending.length) {
      var boxTop = doc.y + 4;
      model.pending.forEach(function (row) { entryRow(doc, row); });
      totalLine(doc, 'Total que falta pagar', totals.pending);
      doc.rect(MARGIN - 8, boxTop + 6, CONTENT_W + 16, boxTop + 6 - doc.y, COLORS.amberLine, true);
    } else {
      doc.checkMark(MARGIN + 6, doc.y - 10, COLORS.green);
      doc.text('Nada falta pagar: todas as despesas do mês estão pagas.', MARGIN + 20, doc.y - 14, 9.5, false, COLORS.ink);
      doc.y -= 30;
    }

    /* Gastos por categoria */
    sectionTitle(doc, SECTIONS[2], '', sectionPages);
    if (model.categories.length) {
      var maxCat = Math.max.apply(null, model.categories.map(function (c) { return c.total; }));
      model.categories.forEach(function (cat) {
        doc.ensure(34);
        var top = doc.y;
        doc.text(cat.name, MARGIN, top - 10, 9.5, true, COLORS.ink);
        doc.textRight(money(cat.total) + '  ·  ' + cat.percent.toFixed(1).replace('.', ',') + '%', PAGE_W - MARGIN, top - 11, 9.5, false, COLORS.muted);
        doc.rect(MARGIN, top - 17, CONTENT_W, 9, COLORS.petrolBg);
        doc.rect(MARGIN, top - 17, Math.max(6, CONTENT_W * (cat.total / (maxCat || 1))), 9, COLORS.bar);
        doc.y = top - 34;
      });
    } else {
      doc.paragraph('Nenhuma despesa neste mês.', MARGIN, CONTENT_W, 9, false, COLORS.muted);
    }

    /* Top 5 */
    sectionTitle(doc, SECTIONS[3], '', sectionPages);
    if (model.top5.length) {
      model.top5.forEach(function (row, i) {
        doc.ensure(28);
        var top = doc.y;
        doc.text(String(i + 1) + '.', MARGIN, top - 13, 11, true, COLORS.petrol);
        var name = row.description + (row.important ? ' *' : '');
        var lines = doc.wrap(name, CONTENT_W - 150, 9.5, true);
        lines.forEach(function (lineText, j) { doc.text(lineText, MARGIN + 24, top - 13 - j * 13, 9.5, true, COLORS.ink); });
        doc.textRight(money(Math.abs(row.amount)), PAGE_W - MARGIN, top - 13, 9.5, true, COLORS.ink);
        doc.y = top - Math.max(26, lines.length * 13 + 10);
        doc.line(MARGIN, doc.y + 5, PAGE_W - MARGIN, doc.y + 5, COLORS.line, 0.6);
      });
    } else {
      doc.paragraph('Nenhuma despesa neste mês.', MARGIN, CONTENT_W, 9, false, COLORS.muted);
    }

    /* Despesas e Entradas */
    sectionTitle(doc, SECTIONS[4], model.expenses.length + (model.expenses.length === 1 ? ' lançamento' : ' lançamentos'), sectionPages);
    if (model.expenses.length) {
      model.expenses.forEach(function (row) { entryRow(doc, row); });
      totalLine(doc, 'Total de despesas', totals.expenses);
      totalLine(doc, 'Já pago', totals.paidExpenses);
    } else doc.paragraph('Nenhuma despesa neste mês.', MARGIN, CONTENT_W, 9, false, COLORS.muted);

    sectionTitle(doc, SECTIONS[5], model.incomes.length + (model.incomes.length === 1 ? ' lançamento' : ' lançamentos'), sectionPages);
    if (model.incomes.length) {
      model.incomes.forEach(function (row) { entryRow(doc, row); });
      totalLine(doc, 'Total de entradas', totals.income);
      totalLine(doc, 'Já recebido', totals.paidIncome);
      if (totals.pendingIncome) totalLine(doc, 'A receber', totals.pendingIncome);
    } else doc.paragraph('Nenhuma entrada neste mês.', MARGIN, CONTENT_W, 9, false, COLORS.muted);

    /* Comprovantes anexados */
    sectionTitle(doc, SECTIONS[6], model.documents ? model.documents.length + (model.documents.length === 1 ? ' arquivo' : ' arquivos') : '', sectionPages);
    if (model.documents == null) {
      doc.paragraph('Não foi possível listar os comprovantes do mês (backend desatualizado ou sem conexão). ' +
        'Atualize o backend e gere de novo para incluir esta lista.', MARGIN, CONTENT_W, 9, false, COLORS.muted);
    } else if (!model.documents.length) {
      doc.paragraph('Nenhum comprovante anexado aos lançamentos deste mês.', MARGIN, CONTENT_W, 9, false, COLORS.muted);
    } else {
      model.documents.forEach(function (docItem) {
        var nameLines = doc.wrap(docItem.name, CONTENT_W - 90, 9.5, true);
        var meta = [docItem.entryDescription, docItem.folderPath].filter(Boolean).join('  ·  ');
        var metaLines = meta ? doc.wrap(meta, CONTENT_W - 90, 8.5, false) : [];
        var height = nameLines.length * 13 + metaLines.length * 11 + 12;
        doc.ensure(height + 4);
        var top = doc.y;
        nameLines.forEach(function (lineText, i) { doc.text(lineText, MARGIN, top - 11 - i * 12, 9.5, true, COLORS.petrol); });
        metaLines.forEach(function (lineText, i) {
          doc.text(lineText, MARGIN, top - 11 - nameLines.length * 12 - i * 11, 8.5, false, COLORS.muted);
        });
        if (docItem.url) {
          doc.textRight('Abrir', PAGE_W - MARGIN, top - 12, 9.5, true, COLORS.petrol);
          doc.link(MARGIN, top, CONTENT_W, height, docItem.url);
        }
        doc.y = top - height;
        doc.line(MARGIN, doc.y + 4, PAGE_W - MARGIN, doc.y + 4, COLORS.line, 0.6);
      });
    }

    /* Checklist sem comprovante */
    sectionTitle(doc, SECTIONS[7], model.checklist ? model.checklist.length + (model.checklist.length === 1 ? ' conta' : ' contas') : '', sectionPages);
    if (model.checklist == null) {
      doc.paragraph('Sem a lista de comprovantes não dá para montar o checklist deste mês.', MARGIN, CONTENT_W, 9, false, COLORS.muted);
    } else if (!model.checklist.length) {
      doc.checkMark(MARGIN + 6, doc.y - 10, COLORS.green);
      doc.text('Todas as contas pagas do mês têm comprovante anexado.', MARGIN + 20, doc.y - 14, 9.5, false, COLORS.ink);
      doc.y -= 30;
    } else {
      doc.paragraph('Contas pagas ainda sem comprovante anexado:', MARGIN, CONTENT_W, 9, false, COLORS.muted);
      doc.y -= 4;
      model.checklist.forEach(function (row) {
        doc.ensure(28);
        var top = doc.y;
        doc.rect(MARGIN, top - 4, 12, 12, COLORS.muted, true);
        var lines = doc.wrap(row.description, CONTENT_W - 150, 9.5, true);
        lines.forEach(function (lineText, i) { doc.text(lineText, MARGIN + 22, top - 13 - i * 13, 9.5, true, COLORS.ink); });
        doc.textRight(money(Math.abs(row.amount)), PAGE_W - MARGIN, top - 13, 9.5, true, COLORS.ink);
        doc.y = top - Math.max(26, lines.length * 13 + 10);
        doc.line(MARGIN, doc.y + 5, PAGE_W - MARGIN, doc.y + 5, COLORS.line, 0.6);
      });
    }

    /* Rodapé com número de página */
    var totalPages = doc.pages.length;
    doc.pages.forEach(function (page, i) {
      var saved = doc.page;
      doc.page = page;
      doc.line(MARGIN, 34, PAGE_W - MARGIN, 34, COLORS.line, 0.6);
      doc.text('Meu Dinheiro · ' + model.monthLabel, MARGIN, 22, 8, false, COLORS.muted);
      doc.textRight('Página ' + (i + 1) + ' de ' + totalPages, PAGE_W - MARGIN, 22, 8, false, COLORS.muted);
      doc.page = saved;
    });

    return doc;
  }

  function buildMonthReportPdf(model) {
    /* Duas passagens: a primeira descobre em que página cada seção cai
       para o índice sair com os números certos. */
    var sectionPages = {};
    renderReport(model, sectionPages);
    var doc = renderReport(model, sectionPages);
    return doc.build('Meu Dinheiro · ' + model.monthLabel);
  }

  var api = { buildMonthReportPdf: buildMonthReportPdf, money: money, _textWidth: textWidth };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.MD_REPORT_PDF = api;
})(typeof window !== 'undefined' ? window : globalThis);
