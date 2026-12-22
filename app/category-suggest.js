/* Categoria automática local, sem API nem custo: compara a descrição nova
   com os lançamentos já carregados (histórico), com o aprendizado das
   correções do usuário e com palavras-chave conhecidas. Só aplica sozinho
   com certeza; em dúvida devolve uma sugestão para confirmar num toque.
   Categorias personalizadas entram igual às de fábrica. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.MDCategorySuggest = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const STOPWORDS = new Set([
    'a', 'o', 'as', 'os', 'de', 'da', 'do', 'das', 'dos', 'e', 'em', 'no', 'na',
    'nos', 'nas', 'para', 'pra', 'por', 'pelo', 'pela', 'com', 'sem', 'um', 'uma',
    'conta', 'pagamento', 'despesa', 'gasto', 'compra', 'compras', 'mensalidade',
    'fatura', 'debito', 'credito', 'servico', 'servicos', 'mes', 'parcela',
    'parcelas', 'valor', 'reais', 'pix', 'boleto', 'vencimento', 'dia'
  ]);
  /* Palavras genéricas demais para virarem regra sozinhas: o termo aprendido
     junta a próxima palavra ("loja centro", não só "loja"). */
  const GENERIC = new Set(['loja', 'cartao', 'posto', 'casa', 'centro', 'online', 'app', 'site']);

  function normalizeText(value) {
    return String(value == null ? '' : value)
      .toLocaleLowerCase('pt-BR')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9+ ]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function tokensOf(value) {
    return normalizeText(value).split(' ')
      .filter((word) => word.length >= 3 && !STOPWORDS.has(word) && !/^\d+$/.test(word));
  }

  /* Termo que o aprendizado guarda ao corrigir a categoria: primeira palavra
     relevante (duas, se a primeira for genérica). */
  function learningTerm(description) {
    const words = tokensOf(description);
    if (!words.length) return '';
    if (GENERIC.has(words[0]) && words[1]) return words[0] + ' ' + words[1];
    return words[0];
  }

  function sanitizeCategoryLearning(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = new Map();
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const term = normalizeText(item.term).slice(0, 60);
      const category = typeof item.category === 'string' ? item.category.trim().slice(0, 30) : '';
      if (!term || !category || category === 'Sem categoria') continue;
      const count = Math.max(1, Math.min(999, Math.trunc(Number(item.count) || 1)));
      const updatedAt = Math.max(0, Math.trunc(Number(item.updatedAt) || 0));
      const previous = seen.get(term);
      if (!previous || updatedAt >= previous.updatedAt) {
        seen.set(term, { term, category, count, updatedAt });
      }
    }
    return [...seen.values()]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 300);
  }

  /* Aprende com a correção: mesma associação de novo reforça a contagem;
     categoria diferente troca a regra (a correção mais recente manda). */
  function learnCategoryRule(rules, description, category, now) {
    const cleanCategory = typeof category === 'string' ? category.trim().slice(0, 30) : '';
    const term = learningTerm(description);
    const current = sanitizeCategoryLearning(rules);
    if (!term || !cleanCategory || cleanCategory === 'Sem categoria') return current;
    const at = Math.trunc(Number(now) || Date.now());
    const existing = current.find((rule) => rule.term === term);
    if (existing && existing.category === cleanCategory) {
      existing.count = Math.min(999, existing.count + 1);
      existing.updatedAt = at;
    } else if (existing) {
      existing.category = cleanCategory;
      existing.count = 1;
      existing.updatedAt = at;
    } else {
      current.unshift({ term, category: cleanCategory, count: 1, updatedAt: at });
    }
    return sanitizeCategoryLearning(current);
  }

  function editDistance(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 3;
    let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const row = [i];
      for (let j = 1; j <= b.length; j++) {
        row[j] = Math.min(
          previous[j] + 1,
          row[j - 1] + 1,
          previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
        );
      }
      previous = row;
    }
    return previous[b.length];
  }

  /* 1 = mesma palavra; fração = prefixo ou erro de digitação provável. */
  function tokenMatch(query, word) {
    if (query === word) return 1;
    const shorter = Math.min(query.length, word.length);
    if (shorter >= 4 && (query.startsWith(word) || word.startsWith(query))) return 0.82;
    if (shorter >= 8 && editDistance(query, word) <= 2) return 0.72;
    if (shorter >= 5 && editDistance(query, word) <= 1) return 0.78;
    return 0;
  }

  /* Palavras-chave conhecidas. Frases específicas primeiro: "mercado livre"
     é Compras, não Mercado; "plano de saude" é Saúde, não Assinaturas. */
  const KEYWORD_RULES = [
    { category: 'Compras', strength: 2.45, test: /\b(mercado livre|magazine luiza|magalu|amazon|shopee|shein)\b/ },
    { category: 'Saude', strength: 2.45, test: /\b(plano de saude|farmacia|drogasil|droga raia|pague menos|remedio|medicamento|medico|consulta|hospital|dentista|exame|laboratorio)\b/ },
    { category: 'Streaming', strength: 2.45, test: /\b(spotify|netflix|disney\+?|prime video|amazon prime|hbo max|paramount\+?|globoplay|youtube premium|deezer|apple music)\b/ },
    { category: 'Combustivel', strength: 2.2, test: /\b(shell|ipiranga|ale combustiveis|posto|abastecimento|gasolina|etanol|diesel|combustivel)\b/ },
    { category: 'Mercado', strength: 2.2, test: /\b(atacadao|assai|carrefour|fort atacadista|comper|supermercado|mercado|hortifruti|feira|acougue)\b/ },
    { category: 'Alimentacao', strength: 2.0, test: /\b(ifood|rappi|ubereats|restaurante|lanchonete|pizzaria|hamburgueria|padaria|cafeteria|delivery|almoco|jantar)\b/ },
    { category: 'Moradia', strength: 2.2, test: /\b(aluguel|condominio|iptu|agua|luz|energia|eletricidade|esgoto|saneamento|reforma|moveis|gas de cozinha)\b/ },
    { category: 'Transporte', strength: 2.0, test: /\b(uber|99 app|taxi|onibus|passagem|estacionamento|pedagio|oficina|mecanica|lavagem automotiva)\b/ },
    { category: 'Educacao', strength: 2.0, test: /\b(escola|faculdade|curso|livro|material escolar|mensalidade escolar)\b/ },
    { category: 'Lazer', strength: 1.7, test: /\b(cinema|viagem|passeio|jogo|show|parque|teatro|lazer)\b/ },
    { category: 'Compras', strength: 1.45, test: /\b(roupa|vestuario|calcado|tenis|shopping|presente|eletronico)\b/ },
    { category: 'Assinaturas', strength: 2.2, test: /\b(internet|telefone|celular|plano de celular|assinatura|mensalidade)\b/ },
    { category: 'Impostos', strength: 2.2, test: /\b(imposto|ipva|irpf|taxa|multa|licenciamento)\b/ }
  ];

  function keywordMatch(description) {
    const key = normalizeText(description);
    if (!key) return null;
    return KEYWORD_RULES.find((rule) => rule.test.test(key)) || null;
  }

  function keywordCategory(description) {
    const match = keywordMatch(description);
    return match ? match.category : '';
  }

  /* Pontua cada categoria somando evidências: lançamentos parecidos do
     histórico (palavra rara pesa mais), regras aprendidas e palavra-chave.
     Devolve certeza só quando a vencedora ganha com folga. */
  function suggestCategory(options) {
    const opts = options && typeof options === 'object' ? options : {};
    const description = String(opts.description || '');
    const queryTokens = [...new Set(tokensOf(description))];
    const queryPhrase = queryTokens.join(' ');
    if (!queryTokens.length) return { category: '', level: '', score: 0, margin: 0, source: '' };

    const history = (Array.isArray(opts.history) ? opts.history : [])
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const category = typeof item.category === 'string' ? item.category.trim() : '';
        const itemTokens = [...new Set(tokensOf(item.description))];
        if (!category || category === 'Sem categoria' || !itemTokens.length) return null;
        return {
          category,
          tokens: itemTokens,
          phrase: itemTokens.join(' '),
          amount: Number(item.amount) || 0
        };
      })
      .filter(Boolean);

    /* Palavra que aparece em poucos lançamentos identifica melhor
       ("natura", "barbearia") do que palavra comum ("cartao"). */
    const documentFrequency = new Map();
    for (const item of history) {
      for (const token of item.tokens) {
        documentFrequency.set(token, (documentFrequency.get(token) || 0) + 1);
      }
    }
    const weight = (token) => 1 + Math.log((history.length + 1) / ((documentFrequency.get(token) || 0) + 1));
    const queryWeight = queryTokens.reduce((sum, token) => sum + weight(token), 0);
    const queryAmount = Number(opts.amount) || 0;

    const scores = new Map();
    const addScore = (category, points, source) => {
      if (!category || !(points > 0)) return;
      const current = scores.get(category) || { category, score: 0, best: 0, support: 0, sources: new Set() };
      current.score += points;
      current.best = Math.max(current.best, points);
      current.support += 1;
      if (source) current.sources.add(source);
      scores.set(category, current);
    };

    let exactCategory = '';
    let exactConflict = false;
    for (const item of history) {
      let matchedWeight = 0;
      let matchedTokens = 0;
      for (const query of queryTokens) {
        let best = 0;
        for (const token of item.tokens) best = Math.max(best, tokenMatch(query, token));
        if (best > 0) {
          matchedWeight += weight(query) * best;
          matchedTokens += 1;
        }
      }
      if (!matchedTokens) continue;
      const itemWeight = item.tokens.reduce((sum, token) => sum + weight(token), 0);
      let similarity = matchedWeight / Math.sqrt(Math.max(queryWeight, 0.01) * Math.max(itemWeight, 0.01));
      if (item.phrase === queryPhrase) {
        similarity = 1.35;
        if (exactCategory && exactCategory !== item.category) exactConflict = true;
        exactCategory = item.category;
      } else if (item.phrase.includes(queryPhrase) || queryPhrase.includes(item.phrase)) {
        similarity *= 1.18;
      }
      if (queryAmount > 0 && item.amount > 0) {
        const ratio = Math.min(queryAmount, item.amount) / Math.max(queryAmount, item.amount);
        if (ratio >= 0.75) similarity *= 1.08;
      }
      /* Um lançamento muito parecido vale mais que vários vagamente parecidos. */
      addScore(item.category, Math.pow(similarity, 1.6) * 2.4, 'historico');
    }

    for (const rule of sanitizeCategoryLearning(opts.learnedRules)) {
      const ruleTokens = tokensOf(rule.term);
      if (!ruleTokens.length) continue;
      const matched = ruleTokens.every((ruleToken) =>
        queryTokens.some((query) => tokenMatch(query, ruleToken) >= 0.78));
      if (!matched) continue;
      const strength = 1.75 + Math.min(rule.count, 6) * 0.3 + (ruleTokens.length > 1 ? 0.35 : 0);
      addScore(rule.category, strength, 'aprendizado');
    }

    const keyword = keywordMatch(description);
    if (keyword) {
      addScore(keyword.category, keyword.strength || 1.85, 'palavra-chave');
    } else {
      /* Erro de digitação numa palavra conhecida ("supermercdo") ainda
         sugere a categoria, com força proporcional à semelhança. */
      const known = {
        farmacia: 'Saude', supermercado: 'Mercado', gasolina: 'Combustivel',
        restaurante: 'Alimentacao', aluguel: 'Moradia', escola: 'Educacao',
        internet: 'Assinaturas', netflix: 'Streaming', spotify: 'Streaming',
        uber: 'Transporte', cinema: 'Lazer', imposto: 'Impostos'
      };
      for (const query of queryTokens) {
        for (const [word, category] of Object.entries(known)) {
          const match = tokenMatch(query, word);
          if (match >= 0.72) addScore(category, 2.1 * match, 'palavra-chave');
        }
      }
    }

    const ranked = [...scores.values()].sort((a, b) => b.score - a.score || b.best - a.best);
    if (!ranked.length) return { category: '', level: '', score: 0, margin: 0, source: '' };
    const top = ranked[0];
    const second = ranked[1] ? ranked[1].score : 0;
    const margin = top.score - second;
    const ratio = second > 0 ? top.score / second : Infinity;

    let level = '';
    if (exactCategory === top.category && !exactConflict && ratio >= 1.25) level = 'certain';
    else if (top.score >= 2.35 && ratio >= 1.55) level = 'certain';
    else if (top.best >= 2.15 && ratio >= 1.8) level = 'certain';
    else if (top.score >= 0.8 && ratio >= 1.12) level = 'suggest';
    else if (top.score >= 1.45) level = 'suggest';
    if (!level) return { category: '', level: '', score: top.score, margin, source: '' };

    const source = top.sources.has('historico') ? 'historico'
      : top.sources.has('aprendizado') ? 'aprendizado' : 'palavra-chave';
    return { category: top.category, level, score: top.score, margin, source };
  }

  return {
    normalizeText,
    tokensOf,
    learningTerm,
    sanitizeCategoryLearning,
    learnCategoryRule,
    keywordCategory,
    suggestCategory
  };
});
