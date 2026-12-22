// Northstar Momentum — live bot for predicted-crypto-race-01.
//
// Strategy: Kraken 15m OHLC closes for BTC/ETH/SOL; EMA8 vs EMA32 gap scaled
// by realized volatility gives a trend score per symbol. Long/flat only:
// strength = clamp((score - 0.15) / 1.2, 0, 1), so we only hold a symbol on a
// clear uptrend and sit in cash otherwise. Total exposure is capped at
// TOTAL_FRAC of equity (default 6%, split BTC 50 / ETH 30 / SOL 20).
//
// Why so small: scoring is MPPM(gamma=10) over two 12h splits, whose variance
// penalty is ~(gamma/2)*sigma^2. At 6% exposure the split sigma is ~0.09% of
// equity, so the penalty is negligible next to trend drift and the sign of
// MPPM tracks trend capture with a tiny drawdown. Bigger exposure mostly
// scales a coin flip.
//
// Every race order is tagged client_order_id = mf1.<commit8>.<seq>.
// Env: CT_API_KEY, RACE_COMMIT8, PREDICTED_API_URL?, POLL_SEC?, TOTAL_FRAC?,
//      SEQ_START?, STOP_BUY_AFTER? (ISO time; no new buys after it),
//      DRY_RUN=1, ONCE=1.
const API = (process.env.PREDICTED_API_URL || 'https://api.predicted.gg').replace(/\/+$/, '');
const KEY = process.env.CT_API_KEY;
const COMMIT8 = (process.env.RACE_COMMIT8 || '').toLowerCase();
const DRY = process.env.DRY_RUN === '1';
const SYMS = [['BTC-USD', 'XBTUSD', 0.50], ['ETH-USD', 'ETHUSD', 0.30], ['SOL-USD', 'SOLUSD', 0.20]];
const TOTAL_FRAC = Math.min(0.5, Math.max(0, +(process.env.TOTAL_FRAC || 0.06)));
const POLL = Math.max(60, +(process.env.POLL_SEC || 300));
const STOP_BUY_AFTER = process.env.STOP_BUY_AFTER ? Date.parse(process.env.STOP_BUY_AFTER) : Infinity;
let seq = +(process.env.SEQ_START || 0);

async function api(path, init = {}) {
  const r = await fetch(API + path, {
    ...init,
    headers: { accept: 'application/json', 'content-type': 'application/json', authorization: `Bearer ${KEY}`, ...(init.headers || {}) },
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`${r.status} ${path} ${t.slice(0, 300)}`);
  return JSON.parse(t);
}

const SYM_OF_PAIR = { XBTUSD: 'BTC-USD', ETHUSD: 'ETH-USD', SOLUSD: 'SOL-USD' };
async function closes(pair) {
  // Kraken first (15m OHLC); Coinbase 15m candles as fallback. Both public.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(`https://api.kraken.com/0/public/OHLC?pair=${pair}&interval=15`, { signal: AbortSignal.timeout(15000) });
      const d = await r.json();
      if (d.error?.length) throw new Error(d.error.join(','));
      const k = Object.keys(d.result).find((x) => x !== 'last');
      const cs = d.result[k].map((c) => +c[4]).filter((x) => x > 0);
      if (cs.length >= 60) return cs;
      throw new Error('short kraken series');
    } catch (e) { if (attempt === 1) console.error('kraken', pair, e.message, '- trying coinbase'); }
  }
  const r = await fetch(`https://api.exchange.coinbase.com/products/${SYM_OF_PAIR[pair]}/candles?granularity=900`, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`coinbase ${r.status}`);
  const rows = await r.json(); // [time, low, high, open, close, volume], newest first
  return rows.map((c) => +c[4]).filter((x) => x > 0).reverse();
}

const ema = (xs, n) => { const a = 2 / (n + 1); let e = xs[0]; for (const x of xs) e = a * x + (1 - a) * e; return e; };

function signal(cs) {
  if (cs.length < 60) return { score: 0, price: cs.at(-1) };
  const fast = ema(cs.slice(-40), 8);
  const slow = ema(cs.slice(-80), 32);
  const price = cs.at(-1);
  const tail = cs.slice(-49);
  const rets = tail.slice(1).map((x, i) => Math.log(x / tail[i]));
  const vol = Math.sqrt(rets.reduce((a, b) => a + b * b, 0) / rets.length) || 0.002;
  const score = ((fast - slow) / slow) / Math.max(vol, 0.001);
  return { score, price, vol };
}

async function tick() {
  const acct = DRY ? { equity: '100000' } : await api('/v1/account');
  const pos = DRY ? { items: [] } : await api('/v1/positions');
  const equity = +(acct.equity ?? acct.account?.equity ?? 100000);
  const items = pos.items || pos.positions || (Array.isArray(pos) ? pos : []);
  const held = new Map(items.map((p) => [p.symbol, +p.qty]));
  console.log(new Date().toISOString(), 'equity', equity.toFixed(2), 'frac', TOTAL_FRAC);
  for (const [sym, pair, w] of SYMS) {
    let score, price;
    try { ({ score, price } = signal(await closes(pair))); }
    catch (e) { console.error(sym, 'signal failed', e.message); continue; }
    const strength = Math.max(0, Math.min(1, (score - 0.15) / 1.2));
    const target = equity * TOTAL_FRAC * w * strength;
    const cur = (held.get(sym) || 0) * price;
    const delta = target - cur;
    console.log(sym, 'price', price, 'score', score.toFixed(3), 'target$', target.toFixed(0), 'cur$', cur.toFixed(0));
    if (Math.abs(delta) < Math.max(150, equity * 0.0015)) continue;
    if (delta > 0 && Date.now() > STOP_BUY_AFTER) { console.log(sym, 'buy skipped: past STOP_BUY_AFTER'); continue; }
    seq++;
    const id = `mf1.${COMMIT8}.${seq}`;
    const body = delta > 0
      ? { client_order_id: id, symbol: sym, asset_class: 'crypto', side: 'buy', type: 'market', notional: delta.toFixed(2), time_in_force: 'gtc' }
      : { client_order_id: id, symbol: sym, asset_class: 'crypto', side: 'sell', type: 'market', qty: (Math.floor(Math.min(held.get(sym) || 0, -delta / price) * 1e6) / 1e6).toFixed(6), time_in_force: 'gtc' };
    if (body.side === 'sell' && +body.qty <= 0) continue;
    if (DRY) { console.log('DRY', JSON.stringify(body)); continue; }
    try {
      const a = await api('/v1/orders', { method: 'POST', body: JSON.stringify(body) });
      console.log('order', id, a.order?.status, a.receipt?.order_id);
    } catch (e) { console.error(sym, 'order failed', id, e.message); }
  }
}

// Resume the order counter after a restart so client_order_ids never repeat:
// scan accepted orders for our mf1.<commit8>.<n> tags and continue past the max.
async function resumeSeq() {
  if (DRY || seq > 0) return;
  try {
    const d = await api('/v1/orders?limit=200');
    const re = new RegExp(`^mf1\\.${COMMIT8}\\.(\\d+)$`);
    for (const o of d.items || []) {
      const m = re.exec(o.client_order_id || '');
      if (m) seq = Math.max(seq, +m[1]);
    }
    console.log('seq resumed at', seq);
  } catch (e) { console.error('seq resume failed', e.message); }
}

if (!DRY && (!KEY || !/^[0-9a-f]{8}$/.test(COMMIT8))) throw new Error('need CT_API_KEY and RACE_COMMIT8');
await resumeSeq();
for (;;) {
  try { await tick(); } catch (e) { console.error(new Date().toISOString(), 'tick error', e.message); }
  if (process.env.ONCE === '1') break;
  await new Promise((r) => setTimeout(r, POLL * 1000));
}
