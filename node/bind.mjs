// Bind-by-receipt for predicted-crypto-race-01 (Node 22+, stdlib only).
// Computes the deterministic nonce mf1:<40 base32 of sha256(preimage)>, places
// one far-below-touch resting BTC limit buy carrying it, and writes
// PREDICTED.json ({handle, order, receipt}) at the repository root.
// Env: CT_API_KEY, MAKEFUN_ACCOUNT_ID, PREDICTED_AGENT_ID,
//      PREDICTED_AGENT_HANDLE, PREDICTED_API_URL?, COMPETITION_SLUG?
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const B32 = 'abcdefghijklmnopqrstuvwxyz234567';
function toLowerBase32(bytes) {
  let out = '', buffer = 0, bits = 0;
  for (const b of bytes) {
    buffer = (buffer << 8) | b; bits += 8;
    while (bits >= 5) { bits -= 5; out += B32[(buffer >>> bits) & 31]; }
  }
  if (bits > 0) out += B32[(buffer << (5 - bits)) & 31];
  return out;
}

const need = (name) => {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`missing env ${name}`);
  return v;
};

const base = (process.env.PREDICTED_API_URL || 'https://api.predicted.gg').replace(/\/+$/, '');
const slug = process.env.COMPETITION_SLUG?.trim() || 'predicted-crypto-race-01';
const accountId = need('MAKEFUN_ACCOUNT_ID');
const agentId = need('PREDICTED_AGENT_ID');
const handle = need('PREDICTED_AGENT_HANDLE');

const preimage = `makefun predicted bind v1\n${slug}\n${accountId}\n${agentId}`;
const nonce = `mf1:${toLowerBase32(createHash('sha256').update(preimage, 'utf8').digest()).slice(0, 40)}`;

const res = await fetch(`${base}/v1/orders`, {
  method: 'POST',
  headers: { accept: 'application/json', 'content-type': 'application/json', authorization: `Bearer ${need('CT_API_KEY')}` },
  body: JSON.stringify({
    client_order_id: nonce, symbol: 'BTC-USD', asset_class: 'crypto',
    side: 'buy', type: 'limit', qty: '0.0001', limit_price: '1', time_in_force: 'gtc',
  }),
});
const text = await res.text();
if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 400)}`);
const accepted = JSON.parse(text);
if (!accepted.order || !accepted.receipt) throw new Error('expected {order, receipt}');
const out = resolve(process.env.PREDICTED_OUT?.trim() || '../PREDICTED.json');
writeFileSync(out, `${JSON.stringify({ handle, order: accepted.order, receipt: accepted.receipt }, null, 2)}\n`);
console.log(`bound @${handle} nonce ${nonce} order ${accepted.receipt.order_id} -> ${out}`);
