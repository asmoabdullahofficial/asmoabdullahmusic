/* =====================================================================
   ASMO ABDULLAH STORE: Cloudflare Worker (single file)
   - USDT / USDC only, on BSC, Polygon, Ethereum, Tron, Solana
   - $1 = unlock a song (stream only), $50 = beat license (+ download)
   - Needs bindings:  DB (D1 database)   and   BUCKET (R2 bucket)
   - No private keys, no secrets. Only your PUBLIC receiving addresses.
   ===================================================================== */

/* ---------- 1) EDIT THESE ---------- */
const CFG = {
  SONG_PRICE: 1,            // USD (use 0.1 while testing!)
  BEAT_PRICE: 50,           // USD
  ORDER_MINUTES: 60,        // pending order expires
  SONG_ACCESS_DAYS: 90,     // how long a song unlock stays valid
  BEAT_DOWNLOADS: 5,        // max downloads per license
  ARTIST: 'ASMO ABDULLAH',
  CONTACT: 'asmoabdullahofficial@gmail.com',
  ALLOWED_ORIGINS: ['https://asmoabdullah.xyz', 'https://www.asmoabdullah.xyz', 'https://asmoabdullahofficial.github.io'],
  WALLETS: {
    evm: '0x75976d4d18cd9de80d6ab1425163ba753df7969d',
    sol: 'AFoB8Ky6N3LwQn27s269jTTjCfiRQyv8Xzig2EAA34P4',
    trx: 'TJuiSYc7FHhpDysrGb4DQfmpvB1M8xB7Eo'
  }
};

/* chains, tokens (official stablecoin contracts) and public RPC endpoints (fallbacks in order) */
const CHAINS = {
  bsc: { name: 'BNB Smart Chain (BEP20)', type: 'evm', confirmations: 12,
    rpc: ['https://bsc-dataseed.binance.org', 'https://bsc-dataseed1.defibit.io', 'https://bsc.publicnode.com'],
    tokens: { USDT: ['0x55d398326f99059ff775485246999027b3197955', 18], USDC: ['0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d', 18] } },
  polygon: { name: 'Polygon', type: 'evm', confirmations: 30,
    rpc: ['https://polygon-rpc.com', 'https://polygon-bor-rpc.publicnode.com'],
    tokens: { USDT: ['0xc2132d05d31c914a87c6611c10748aeb04b58e8f', 6], USDC: ['0x3c499c542cef5e3811e1192ce70d8cc03d5c3359', 6], 'USDC.e': ['0x2791bca1f2de4661ed88a30c99a7a9449aa84174', 6] } },
  eth: { name: 'Ethereum (ERC20)', type: 'evm', confirmations: 6,
    rpc: ['https://cloudflare-eth.com', 'https://ethereum-rpc.publicnode.com'],
    tokens: { USDT: ['0xdac17f958d2ee523a2206206994597c13d831ec7', 6], USDC: ['0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', 6] } },
  tron: { name: 'Tron (TRC20)', type: 'tron',
    api: 'https://api.trongrid.io',
    tokens: { USDT: ['TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', 6] } },
  sol: { name: 'Solana', type: 'sol',
    rpc: ['https://api.mainnet-beta.solana.com', 'https://solana-rpc.publicnode.com'],
    tokens: { USDC: ['EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 6], USDT: ['Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', 6] } }
};

const LICENSE_TERMS = [
  'Non-exclusive license. The Licensor keeps full ownership of the beat and may license it to others.',
  'Licensee may use the beat in ONE new song and release it on streaming platforms, YouTube and social media, worldwide.',
  'Up to 500,000 combined streams and 1 music video. Above that, contact the Licensor for an upgrade.',
  'Credit is required: "Prod. by ASMO ABDULLAH".',
  'The beat may NOT be resold, re-uploaded on its own, shared, or registered in any Content ID / copyright-claim system by the Licensee.',
  'The license is personal to the Licensee and non-transferable. It is valid only while this License ID shows as valid at the verification link.',
  'Payment is final (blockchain payments cannot be reversed). No refunds after the file is delivered.'
];

/* ---------- 2) helpers ---------- */
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const now = () => Math.floor(Date.now() / 1000);

function corsHeaders(req) {
  const o = req.headers.get('Origin');
  const ok = o && (CFG.ALLOWED_ORIGINS.includes(o));
  return {
    'Access-Control-Allow-Origin': ok ? o : CFG.ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Range',
    'Access-Control-Expose-Headers': 'Content-Range,Accept-Ranges,Content-Length,Content-Disposition',
    'Vary': 'Origin'
  };
}
const json = (req, data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders(req) } });

export function b58ToHex(s) {
  let n = 0n;
  for (const c of s) { const i = B58.indexOf(c); if (i < 0) throw new Error('bad base58'); n = n * 58n + BigInt(i); }
  let h = n.toString(16); if (h.length % 2) h = '0' + h;
  return h;
}
/* tron base58 address -> 20 byte hex (no 0x41 prefix, no checksum) */
export function tronToHex20(addr) { const h = b58ToHex(addr).padStart(50, '0'); return h.slice(2, 42).toLowerCase(); }

function rand(len) {
  const a = new Uint8Array(len); crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function licenseId() {
  const a = new Uint8Array(6); crypto.getRandomValues(a);
  const ch = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const s = [...a].map((b) => ch[b % ch.length]).join('');
  return 'AA-' + s.slice(0, 3) + '-' + s.slice(3, 6) + '-' + new Date().getFullYear();
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtMicro = (m) => (m / 1e6).toFixed(3);
const kindOf = (item) => (/^s-[a-z0-9-]{1,60}$/.test(item) ? 'song' : /^b-[a-z0-9-]{1,60}$/.test(item) ? 'beat' : null);

async function rpc(urls, method, params) {
  let last;
  for (const u of urls) {
    try {
      const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
      if (!r.ok) { last = new Error('rpc http ' + r.status); continue; }
      const j = await r.json();
      if (j.error) { last = new Error(j.error.message || 'rpc error'); continue; }
      return j.result;
    } catch (e) { last = e; }
  }
  throw last || new Error('rpc failed');
}

/* ---------- 3) payment verification ----------
   Each verifier returns { ok:true, micro, token, ts } or { ok:false, reason }.
   "micro" = amount in millionths of a dollar (stablecoins = $1). */
async function verifyEvm(chainId, tx) {
  const C = CHAINS[chainId];
  if (!/^0x[0-9a-fA-F]{64}$/.test(tx)) return { ok: false, reason: 'TX hash format is wrong (0x + 64 characters).' };
  const rc = await rpc(C.rpc, 'eth_getTransactionReceipt', [tx]);
  if (!rc) return { ok: false, reason: 'Transaction not found yet. Wait 1-2 minutes and try again.' };
  if (rc.status !== '0x1') return { ok: false, reason: 'Transaction failed on chain.' };
  const head = parseInt(await rpc(C.rpc, 'eth_blockNumber', []), 16);
  const bn = parseInt(rc.blockNumber, 16);
  if (head - bn + 1 < C.confirmations) return { ok: false, reason: `Waiting for confirmations (${Math.max(0, head - bn + 1)}/${C.confirmations}). Try again in a minute.` };
  const wallet = CFG.WALLETS.evm.toLowerCase().slice(2);
  for (const log of rc.logs || []) {
    if (!log.topics || log.topics[0] !== TRANSFER || log.topics.length < 3) continue;
    const addr = log.address.toLowerCase();
    const tok = Object.entries(C.tokens).find(([, v]) => v[0] === addr);
    if (!tok) continue;
    if (log.topics[2].toLowerCase().slice(-40) !== wallet) continue;
    const raw = BigInt(log.data);
    const dec = tok[1][1];
    const micro = Number(dec >= 6 ? raw / 10n ** BigInt(dec - 6) : raw * 10n ** BigInt(6 - dec));
    const blk = await rpc(C.rpc, 'eth_getBlockByNumber', [rc.blockNumber, false]);
    return { ok: true, micro, token: tok[0], ts: parseInt(blk.timestamp, 16) };
  }
  return { ok: false, reason: 'No USDT/USDC transfer to the store wallet found in this transaction (check network & token).' };
}

async function verifyTron(tx) {
  const C = CHAINS.tron;
  if (!/^[0-9a-fA-F]{64}$/.test(tx)) return { ok: false, reason: 'TX hash format is wrong (64 characters).' };
  const r = await fetch(C.api + '/walletsolidity/gettransactioninfobyid', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ value: tx }) });
  if (!r.ok) throw new Error('tron api ' + r.status);
  const info = await r.json();
  if (!info || !info.id) return { ok: false, reason: 'Transaction not confirmed yet (Tron needs ~1 minute). Try again shortly.' };
  if (info.receipt && info.receipt.result && info.receipt.result !== 'SUCCESS') return { ok: false, reason: 'Transaction failed on chain.' };
  const wallet = tronToHex20(CFG.WALLETS.trx);
  const usdt = tronToHex20(C.tokens.USDT[0]);
  for (const log of info.log || []) {
    if ((log.address || '').toLowerCase().replace(/^41/, '') !== usdt) continue;
    const t = (log.topics || []).map((x) => x.toLowerCase().replace(/^0x/, ''));
    if (t[0] !== TRANSFER.slice(2) || t.length < 3) continue;
    if (t[2].slice(-40) !== wallet) continue;
    const micro = Number(BigInt('0x' + (log.data || '0')));
    return { ok: true, micro, token: 'USDT', ts: Math.floor((info.blockTimeStamp || 0) / 1000) };
  }
  return { ok: false, reason: 'No USDT transfer to the store wallet found in this transaction.' };
}

async function verifySol(tx) {
  const C = CHAINS.sol;
  if (!/^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(tx)) return { ok: false, reason: 'Signature format is wrong.' };
  const res = await rpc(C.rpc, 'getTransaction', [tx, { encoding: 'jsonParsed', commitment: 'finalized', maxSupportedTransactionVersion: 0 }]);
  if (!res) return { ok: false, reason: 'Transaction not finalized yet. Try again in a minute.' };
  if (res.meta && res.meta.err) return { ok: false, reason: 'Transaction failed on chain.' };
  const sum = (arr, mint) => (arr || []).filter((b) => b.owner === CFG.WALLETS.sol && b.mint === mint).reduce((a, b) => a + BigInt(b.uiTokenAmount.amount), 0n);
  for (const [name, [mint]] of Object.entries(C.tokens)) {
    const diff = sum(res.meta.postTokenBalances, mint) - sum(res.meta.preTokenBalances, mint);
    if (diff > 0n) return { ok: true, micro: Number(diff), token: name, ts: res.blockTime || 0 };
  }
  return { ok: false, reason: 'No USDC/USDT transfer to the store wallet found in this transaction.' };
}

async function verifyPayment(chain, tx) {
  const C = CHAINS[chain];
  if (!C) return { ok: false, reason: 'Unknown network.' };
  if (C.type === 'evm') return verifyEvm(chain, tx.trim());
  if (C.type === 'tron') return verifyTron(tx.trim().replace(/^0x/, ''));
  return verifySol(tx.trim());
}

/* ---------- 4) storage helpers ---------- */
async function findKey(env, kind, item) {
  const exts = kind === 'song' ? ['mp3', 'm4a', 'wav'] : ['zip', 'wav', 'mp3'];
  const dir = kind === 'song' ? 'full' : 'beats';
  for (const e of exts) {
    const k = `${dir}/${item}.${e}`;
    if (await env.BUCKET.head(k)) return k;
  }
  return null;
}
const mimeOf = (k) => (k.endsWith('.mp3') ? 'audio/mpeg' : k.endsWith('.m4a') ? 'audio/mp4' : k.endsWith('.wav') ? 'audio/wav' : 'application/zip');

async function serveObject(req, env, key, extra = {}) {
  const hasRange = req.headers.get('Range');
  const o = await env.BUCKET.get(key, hasRange ? { range: req.headers } : undefined);
  if (!o) return new Response('Not found', { status: 404, headers: corsHeaders(req) });
  const h = new Headers({ 'Content-Type': mimeOf(key), 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store', ...corsHeaders(req), ...extra });
  let status = 200;
  if (hasRange && o.range) {
    const start = o.range.offset ?? 0;
    const len = o.range.length ?? (o.size - start);
    h.set('Content-Range', `bytes ${start}-${start + len - 1}/${o.size}`);
    h.set('Content-Length', String(len));
    status = 206;
  } else h.set('Content-Length', String(o.size));
  return new Response(o.body, { status, headers: h });
}

async function getPaidOrder(env, id, key) {
  if (!/^[a-f0-9]{16}$/.test(id || '') || !/^[a-f0-9]{32}$/.test(key || '')) return null;
  const o = await env.DB.prepare('SELECT * FROM orders WHERE id=? AND secret=?').bind(id, key).first();
  return o && o.status === 'paid' && !o.revoked ? o : null;
}

/* ---------- 5) routes ---------- */
async function createOrder(req, env) {
  const b = await req.json().catch(() => ({}));
  const item = String(b.item || '');
  const kind = kindOf(item);
  if (!kind) return json(req, { error: 'Bad item.' }, 400);
  if (!(await findKey(env, kind, item))) return json(req, { error: 'This item is not available yet.' }, 404);
  const ip = req.headers.get('CF-Connecting-IP') || 'x';
  const t = now();
  const rate = await env.DB.prepare("SELECT COUNT(*) c FROM orders WHERE ip=? AND created>?").bind(ip, t - 3600).first();
  if (rate.c >= 12) return json(req, { error: 'Too many orders. Try again later.' }, 429);

  const base = Math.round((kind === 'song' ? CFG.SONG_PRICE : CFG.BEAT_PRICE) * 1e6);
  // unique amount among pending orders: base + k * 0.001
  const used = await env.DB.prepare("SELECT amount FROM orders WHERE status='pending' AND expires>?").bind(t).all();
  const taken = new Set((used.results || []).map((r) => r.amount));
  let amount = 0;
  for (let i = 0; i < 200; i++) {
    const k = 1 + Math.floor(Math.random() * 99);
    const a = base + k * 1000;
    if (!taken.has(a)) { amount = a; break; }
  }
  if (!amount) return json(req, { error: 'Busy, try again in a minute.' }, 503);

  const id = rand(8), secret = rand(16);
  await env.DB.prepare('INSERT INTO orders (id,secret,item,kind,amount,status,created,expires,name,email,ip) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, secret, item, kind, amount, 'pending', t, t + CFG.ORDER_MINUTES * 60, String(b.name || '').slice(0, 80), String(b.email || '').slice(0, 120), ip).run();
  return json(req, { order: id, key: secret, item, kind, amount: fmtMicro(amount), expires: t + CFG.ORDER_MINUTES * 60 });
}

async function verifyOrder(req, env) {
  const b = await req.json().catch(() => ({}));
  const id = String(b.order || ''), key = String(b.key || ''), chain = String(b.chain || ''), tx = String(b.tx || '').trim();
  const o = await env.DB.prepare('SELECT * FROM orders WHERE id=? AND secret=?').bind(id, key).first();
  if (!o) return json(req, { error: 'Order not found.' }, 404);
  if (o.status === 'paid') return json(req, { status: 'paid' });
  if (o.expires < now()) return json(req, { error: 'This order expired. Please start a new one (do NOT pay the old amount).' }, 410);
  if (!tx || tx.length > 120) return json(req, { error: 'Paste the transaction hash.' }, 400);

  const txKey = (CHAINS[chain] && CHAINS[chain].type === 'evm' ? tx.toLowerCase() : tx);
  const dup = await env.DB.prepare('SELECT 1 FROM orders WHERE tx=? AND chain=?').bind(txKey, chain).first();
  if (dup) return json(req, { error: 'This transaction was already used for another order.' }, 409);

  let v;
  try { v = await verifyPayment(chain, tx); } catch (e) { return json(req, { error: 'Could not reach the blockchain right now. Try again in a minute.' }, 502); }
  if (!v.ok) return json(req, { error: v.reason }, 422);
  if (v.ts && v.ts < o.created - 120) return json(req, { error: 'This payment was made before the order was created.' }, 422);
  if (v.micro !== o.amount) return json(req, { error: `Amount mismatch. Received ${fmtMicro(v.micro)} ${v.token}, order needs exactly ${fmtMicro(o.amount)}. Contact ${CFG.CONTACT} with your TX hash.` }, 422);

  const t = now();
  const lic = o.kind === 'beat' ? licenseId() : null;
  const until = o.kind === 'song' ? t + CFG.SONG_ACCESS_DAYS * 86400 : null;
  const res = await env.DB.prepare("UPDATE orders SET status='paid',tx=?,chain=?,token=?,paid=?,license=?,until=? WHERE id=? AND status='pending'")
    .bind(txKey, chain, v.token, t, lic, until, id).run();
  if (!res.success) return json(req, { error: 'Could not save. Contact support with your TX hash.' }, 500);
  return json(req, { status: 'paid', license: lic });
}

async function orderStatus(req, env, id, key) {
  const o = await env.DB.prepare('SELECT * FROM orders WHERE id=? AND secret=?').bind(id, key).first();
  if (!o) return json(req, { error: 'Not found' }, 404);
  const expired = o.status === 'pending' && o.expires < now();
  return json(req, { status: expired ? 'expired' : o.status, item: o.item, kind: o.kind, license: o.license, until: o.until, downloads_left: o.kind === 'beat' ? Math.max(0, CFG.BEAT_DOWNLOADS - (o.downloads || 0)) : null });
}

function licenseHtml(o, valid) {
  const d = new Date((o.paid || 0) * 1000).toISOString().slice(0, 10);
  const title = o.item.replace(/^b-/, '').replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Beat License ${esc(o.license)}</title><meta name="robots" content="noindex">
<style>body{font:16px/1.55 Georgia,serif;max-width:760px;margin:0 auto;padding:28px 20px;color:#111}h1{font-size:26px;margin:0 0 4px}
.id{font:600 15px monospace;background:#f3efe3;padding:4px 8px;border-radius:4px}table{border-collapse:collapse;width:100%;margin:18px 0}td{border-bottom:1px solid #ddd;padding:8px 4px;vertical-align:top;word-break:break-all}
td:first-child{width:36%;color:#555}li{margin:6px 0}.ok{color:#0a7a32;font-weight:700}.bad{color:#b00020;font-weight:700}.btn{display:inline-block;margin:14px 8px 0 0;padding:10px 16px;background:#111;color:#fff;border-radius:6px;text-decoration:none;font:600 14px sans-serif;border:0;cursor:pointer}
@media print{.btn{display:none}}</style></head><body>
<h1>Beat License Agreement</h1><div>${esc(CFG.ARTIST)} (Licensor)</div>
<p>Status: <span class="${valid ? 'ok' : 'bad'}">${valid ? 'VALID' : 'REVOKED'}</span> &nbsp; License ID: <span class="id">${esc(o.license)}</span></p>
<table><tr><td>Beat</td><td>${esc(title)}</td></tr><tr><td>License type</td><td>Non-exclusive</td></tr>
<tr><td>Licensee</td><td>${esc(o.name || 'Anonymous (holder of this license ID)')}</td></tr>
<tr><td>Date</td><td>${d}</td></tr><tr><td>Price paid</td><td>${fmtMicro(o.amount)} ${esc(o.token)} on ${esc(CHAINS[o.chain]?.name || o.chain)}</td></tr>
<tr><td>Payment TX</td><td>${esc(o.tx)}</td></tr></table>
<h3>Terms</h3><ol>${LICENSE_TERMS.map((t) => '<li>' + esc(t) + '</li>').join('')}</ol>
<p>Verify this license any time: <b>${esc(CFG.ALLOWED_ORIGINS[0])}/store.html?license=${esc(o.license)}</b><br>Contact: ${esc(CFG.CONTACT)}</p>
<button class="btn" onclick="window.print()">Print / Save as PDF</button></body></html>`;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname;
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(req) });
    try {
      if (p === '/api/config') {
        return json(req, {
          songPrice: CFG.SONG_PRICE, beatPrice: CFG.BEAT_PRICE, orderMinutes: CFG.ORDER_MINUTES,
          wallets: CFG.WALLETS, songDays: CFG.SONG_ACCESS_DAYS,
          chains: Object.fromEntries(Object.entries(CHAINS).map(([k, v]) => [k, { name: v.name, tokens: Object.keys(v.tokens), wallet: v.type === 'evm' ? CFG.WALLETS.evm : v.type === 'tron' ? CFG.WALLETS.trx : CFG.WALLETS.sol }])),
          terms: LICENSE_TERMS
        });
      }
      if (p === '/api/order' && req.method === 'POST') return await createOrder(req, env);
      if (p === '/api/verify' && req.method === 'POST') return await verifyOrder(req, env);

      let m;
      if ((m = p.match(/^\/api\/order\/([a-f0-9]{16})$/))) return await orderStatus(req, env, m[1], url.searchParams.get('key'));

      if ((m = p.match(/^\/api\/preview\/([sb]-[a-z0-9-]{1,60})$/))) return await serveObject(req, env, `preview/${m[1]}.mp3`, { 'Cache-Control': 'public, max-age=3600' });

      if ((m = p.match(/^\/api\/stream\/([a-f0-9]{16})$/))) {
        const o = await getPaidOrder(env, m[1], url.searchParams.get('key'));
        if (!o || o.kind !== 'song') return new Response('Forbidden', { status: 403, headers: corsHeaders(req) });
        if (o.until && o.until < now()) return new Response('Access expired', { status: 403, headers: corsHeaders(req) });
        const k = await findKey(env, 'song', o.item);
        return k ? await serveObject(req, env, k, { 'Content-Disposition': 'inline' }) : new Response('Not found', { status: 404, headers: corsHeaders(req) });
      }

      if ((m = p.match(/^\/api\/download\/([a-f0-9]{16})$/))) {
        const o = await getPaidOrder(env, m[1], url.searchParams.get('key'));
        if (!o || o.kind !== 'beat') return new Response('Forbidden', { status: 403, headers: corsHeaders(req) });
        if ((o.downloads || 0) >= CFG.BEAT_DOWNLOADS) return new Response('Download limit reached. Contact ' + CFG.CONTACT, { status: 403, headers: corsHeaders(req) });
        const k = await findKey(env, 'beat', o.item);
        if (!k) return new Response('Not found', { status: 404, headers: corsHeaders(req) });
        if (!req.headers.get('Range')) await env.DB.prepare('UPDATE orders SET downloads=COALESCE(downloads,0)+1 WHERE id=?').bind(o.id).run();
        const ext = k.split('.').pop();
        return await serveObject(req, env, k, { 'Content-Disposition': `attachment; filename="${o.item}-${o.license}.${ext}"` });
      }

      if ((m = p.match(/^\/api\/license\/([a-f0-9]{16})$/))) {
        const o = await getPaidOrder(env, m[1], url.searchParams.get('key'));
        if (!o || o.kind !== 'beat') return new Response('Forbidden', { status: 403 });
        return new Response(licenseHtml(o, !o.revoked), { headers: { 'Content-Type': 'text/html;charset=utf-8', 'Cache-Control': 'no-store' } });
      }

      if (p === '/api/check') { // public license check (no personal data except the chosen name)
        const id = (url.searchParams.get('license') || '').toUpperCase();
        if (!/^AA-[A-Z0-9]{3}-[A-Z0-9]{3}-\d{4}$/.test(id)) return json(req, { valid: false });
        const o = await env.DB.prepare("SELECT item,name,paid,revoked FROM orders WHERE license=? AND status='paid'").bind(id).first();
        if (!o) return json(req, { valid: false });
        return json(req, { valid: !o.revoked, beat: o.item.replace(/^b-/, ''), licensee: o.name || 'Anonymous', date: new Date(o.paid * 1000).toISOString().slice(0, 10), type: 'Non-exclusive' });
      }
      return new Response('ASMO store API', { status: 200, headers: corsHeaders(req) });
    } catch (e) {
      return json(req, { error: 'Server error. Try again.' }, 500);
    }
  }
};
