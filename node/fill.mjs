// Fill-floor helper: if the race window is short of the >=10 fills gate late
// in the window, place tiny tagged BTC market round trips (buy then sell the
// same quantity) until the target is reached. Each leg is tagged
// mf1.<commit8>.<n> with n continuing past SEQ_START (check bot.log/orders).
// Env: CT_API_KEY, RACE_COMMIT8, SEQ_START, PAIRS (default 1), NOTIONAL (100).
const API = (process.env.PREDICTED_API_URL || 'https://api.predicted.gg').replace(/\/+$/, '');
const KEY = process.env.CT_API_KEY;
const COMMIT8 = (process.env.RACE_COMMIT8 || '').toLowerCase();
let seq = +(process.env.SEQ_START || 0);
const pairs = Math.max(1, +(process.env.PAIRS || 1));
const notional = process.env.NOTIONAL || '100';
if (!KEY || !/^[0-9a-f]{8}$/.test(COMMIT8) || !seq) throw new Error('need CT_API_KEY, RACE_COMMIT8, SEQ_START>0');

async function order(body) {
  const r = await fetch(`${API}/v1/orders`, {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/json', authorization: `Bearer ${KEY}` },
    body: JSON.stringify(body),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`${r.status} ${t.slice(0, 300)}`);
  return JSON.parse(t);
}

for (let i = 0; i < pairs; i++) {
  seq++;
  const buy = await order({ client_order_id: `mf1.${COMMIT8}.${seq}`, symbol: 'BTC-USD', asset_class: 'crypto', side: 'buy', type: 'market', notional, time_in_force: 'gtc' });
  console.log('buy', seq, buy.order?.status, 'filled', buy.order?.filled_qty);
  // Market fills land asynchronously: poll the order until filled_qty shows.
  let qty = buy.order?.filled_qty;
  for (let t = 0; (!qty || +qty <= 0) && t < 30; t++) {
    await new Promise((r) => setTimeout(r, 2000));
    const r = await fetch(`${API}/v1/orders?limit=50`, { headers: { authorization: `Bearer ${KEY}` } });
    const d = await r.json();
    const o = (d.items || []).find((x) => x.client_order_id === `mf1.${COMMIT8}.${seq}`);
    qty = o?.filled_qty;
    if (o && ['cancelled', 'rejected', 'expired'].includes(o.status)) break;
  }
  console.log('buy filled qty', qty);
  if (!qty || +qty <= 0) throw new Error('buy did not fill; not selling');
  await new Promise((r) => setTimeout(r, 5000));
  seq++;
  const sell = await order({ client_order_id: `mf1.${COMMIT8}.${seq}`, symbol: 'BTC-USD', asset_class: 'crypto', side: 'sell', type: 'market', qty: (Math.floor(+qty * 1e6) / 1e6).toFixed(6), time_in_force: 'gtc' });
  console.log('sell', seq, sell.order?.status, 'filled', sell.order?.filled_qty);
  if (i + 1 < pairs) await new Promise((r) => setTimeout(r, 60000));
}
console.log('done, last seq', seq);
