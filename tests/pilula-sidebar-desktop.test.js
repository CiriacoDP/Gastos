const fs=require('fs'),assert=require('assert');
const css=fs.readFileSync('app/app.css','utf8');
assert.ok(css.includes('#syncTextSide{overflow:hidden;text-overflow:ellipsis'), 'texto da pílula corta sem vazar');
assert.ok(css.includes('.side-sync-btn>svg{flex:none}'), 'ícones não encolhem');
assert.ok(/\.side-sync-btn\{[^}]*font-size:0\.75rem/.test(css), 'fonte menor na sidebar');
console.log('ok pilula-sidebar-desktop');
