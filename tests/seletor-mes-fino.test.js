/* Seletor de mês fino: ~48px, setas tocáveis de 44px.
   Rodar: node tests/seletor-mes-fino.test.js */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const css = fs.readFileSync(path.join(__dirname, '..', 'app/app.css'), 'utf8');

assert.ok(css.includes('.monthbar{ display:flex;align-items:center;gap:0.5rem;margin:0.875rem 0 0.75rem;'),
  'margens menores no seletor de mês');
assert.ok(css.includes('border-radius:999px; padding:0.0625rem;'),
  'seletor em pílula fina (~48px com as setas de 44px)');
assert.ok(css.includes('.monthbar .nav-btn{ width:2.75rem;height:2.75rem;border-radius:50%;'),
  'setas redondas mantendo toque de 44px');

console.log('seletor-mes-fino.test.js: OK');
