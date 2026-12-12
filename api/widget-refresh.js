// Atualiza o widget do Echo Show fora de sessão (DataStore REST API).
// Disparar por agendador externo (ex.: a cada 60s) com header
// Authorization: Bearer <CRON_SECRET>. Envs necessárias na Vercel:
// CRON_SECRET, ALEXA_CLIENT_ID, ALEXA_CLIENT_SECRET, ALEXA_USER_ID
// (userId aparece no log da Vercel ao instalar o widget / usar a skill),
// MEU_DINHEIRO_URL (já existe). Sem envs, responde 501 e não faz nada.
function monthNow() {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).formatToParts(new Date());
  return `${p.find(x => x.type === 'year').value}-${p.find(x => x.type === 'month').value}`;
}
const money = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const cleanDesc = (c) => String(c || '').replace(/\[!CAT:[A-Za-z]+!\]/g, '').replace(/^\[[^\]]+\]\s*/, '').trim() || 'sem descrição';

module.exports = async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) { res.status(401).json({ ok: false }); return; }
  const { ALEXA_CLIENT_ID: id, ALEXA_CLIENT_SECRET: clientSecret, ALEXA_USER_ID: userId, MEU_DINHEIRO_URL: url } = process.env;
  if (!id || !clientSecret || !userId || !url) { res.status(501).json({ ok: false, error: 'envs faltando' }); return; }
  try {
    const sep = url.includes('?') ? '&' : '?';
    const r = await fetch(`${url}${sep}action=state&month=${monthNow()}&_=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) throw new Error('planilha HTTP ' + r.status);
    const data = await r.json();
    const rows = (data.rows || data.entries || data.items || []).map(x => ({
      tipo: String(x.tipo ?? x.Tipo ?? x.type ?? 'Gasto'),
      categoria: cleanDesc(x.categoria ?? x.Categoria ?? x.category ?? ''),
      valor: Number(x.valor ?? x.Valor ?? x.value ?? 0),
      pago: x.pago === true || x.pago === 1 || ['true', 'sim'].includes(String(x.pago).toLowerCase())
    }));
    const entradas = rows.filter(x => x.tipo === 'Entrada').reduce((a, x) => a + x.valor, 0);
    const gastos = rows.filter(x => x.tipo !== 'Entrada').reduce((a, x) => a + x.valor, 0);
    const abertos = rows.filter(x => x.tipo !== 'Entrada' && !x.pago);
    const aberto = abertos.reduce((a, x) => a + x.valor, 0);
    const quando = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date());
    const content = {
      saldo: money(entradas - gastos),
      contas: abertos.length ? `${abertos.length} em aberto · ${money(aberto)}` : 'Nenhuma conta em aberto',
      atualizado: `Atualizado em ${quando}`
    };
    const tokenRes = await fetch('https://api.amazon.com/auth/o2/token', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: clientSecret, scope: 'alexa::datastore' })
    });
    if (!tokenRes.ok) throw new Error('LWA HTTP ' + tokenRes.status);
    const { access_token } = await tokenRes.json();
    const endpoint = process.env.ALEXA_API_ENDPOINT || 'https://api.amazonalexa.com';
    const ds = await fetch(`${endpoint}/v1/datastore/commands`, {
      method: 'POST', headers: { authorization: `Bearer ${access_token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        commands: [{ type: 'PUT_OBJECT', namespace: 'MeuDinheiro', key: 'resumo', content }],
        target: { type: 'USER', id: userId },
        attemptDeliveryUntil: new Date(Date.now() + 3600 * 1000).toISOString()
      })
    });
    if (!ds.ok) throw new Error('DataStore HTTP ' + ds.status);
    res.status(200).json({ ok: true, content });
  } catch (e) { console.error(e); res.status(500).json({ ok: false, error: e.message }); }
};
