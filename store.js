/* ASMO ABDULLAH store front-end. Edit API below after you deploy the Worker. */
const API = 'https://asmo-store.abusaidomantel.workers.dev';

const $ = (s, r = document) => r.querySelector(s);
const el = (t, a = {}, k = []) => { const n = document.createElement(t); for (const x in a) x === 'text' ? n.textContent = a[x] : n.setAttribute(x, a[x]); k.forEach((c) => n.appendChild(c)); return n; };
const J = async (p, o) => { const r = await fetch(API + p, o); let d = {}; try { d = await r.json(); } catch (e) {} if (!r.ok) throw new Error(d.error || 'Request failed'); return d; };
const post = (p, b) => J(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
const store = { get() { try { return JSON.parse(localStorage.getItem('asmo-orders') || '{}'); } catch (e) { return {}; } }, set(v) { try { localStorage.setItem('asmo-orders', JSON.stringify(v)); } catch (e) {} } };
let CFG = null, CAT = { songs: [], beats: [] };
$('#yr').textContent = new Date().getFullYear();

const dlg = $('#dlg'), dBody = $('#dBody');
$('#dX').onclick = () => { dBody.textContent = ''; dlg.close(); };
dlg.addEventListener('close', () => { dBody.textContent = ''; stopPoll(); });
let pollT = null; const stopPoll = () => { clearInterval(pollT); pollT = null; };

function card(it, kind) {
  const art = el('div', { class: 'art' }, [el('span', { text: it.title })]);
  if (it.cover) art.appendChild(el('img', { src: it.cover, alt: '', loading: 'lazy' }));
  const prev = el('audio', { controls: '', preload: 'none', src: `${API}/api/preview/${it.id}` });
  const owned = Object.entries(store.get()).find(([, v]) => v.item === it.id && v.paid);
  const buy = el('button', { class: 'btn', text: owned ? 'Open' : kind === 'song' ? 'Unlock $' + CFG.songPrice : 'License $' + CFG.beatPrice });
  buy.onclick = () => (owned ? openOwned(owned[0]) : checkout(it, kind));
  const meta = kind === 'beat' ? `${it.bpm || ''} BPM · ${it.key || ''}` : 'Full song · stream';
  return el('article', { class: 'card' }, [art, el('div', { class: 'cb' }, [el('h3', { text: it.title }), el('p', { text: meta }), prev, el('div', { class: 'row' }, [buy])])]);
}
function render() {
  $('#pSong').textContent = '$' + CFG.songPrice; $('#pBeat').textContent = '$' + CFG.beatPrice;
  const sg = $('#songGrid'), bg = $('#beatGrid'); sg.textContent = ''; bg.textContent = '';
  CAT.songs.forEach((s) => sg.appendChild(card(s, 'song')));
  CAT.beats.forEach((b) => bg.appendChild(card(b, 'beat')));
  const t = $('#terms'); t.textContent = ''; CFG.terms.forEach((x) => t.appendChild(el('li', { text: x })));
  renderMine();
}

/* ---- checkout ---- */
function checkout(it, kind) {
  dBody.textContent = ''; $('#dTitle').textContent = it.title;
  const price = kind === 'song' ? CFG.songPrice : CFG.beatPrice;
  const name = el('input', { placeholder: kind === 'beat' ? 'Your name (printed on the license)' : 'Name (optional)', maxlength: '80' });
  const email = el('input', { placeholder: 'Email (optional)', type: 'email', maxlength: '120' });
  const go = el('button', { class: 'btn', text: `Continue: $${price}` });
  const err = el('div', { class: 'err' });
  go.onclick = async () => {
    go.disabled = true; err.textContent = '';
    try { const o = await post('/api/order', { item: it.id, name: name.value, email: email.value }); saveOrder(o); payStep(o, it); }
    catch (e) { err.textContent = e.message; go.disabled = false; }
  };
  dBody.append(el('div', { class: 'field' }, [el('label', { text: 'Name' }), name]), el('div', { class: 'field' }, [el('label', { text: 'Email' }), email]),
    el('p', { class: 'note', text: `You pay with USDT or USDC. The exact amount is shown next. ${kind === 'song' ? `Unlock lasts ${CFG.songDays} days.` : 'You get a license PDF and the beat download.'}` }), go, err);
  dlg.showModal();
}
function saveOrder(o) { const s = store.get(); s[o.order] = { key: o.key, item: o.item, kind: o.kind, paid: false, amount: o.amount }; store.set(s); }

function payStep(o, it) {
  dBody.textContent = '';
  const chain = el('select'); Object.entries(CFG.chains).forEach(([k, v]) => chain.appendChild(el('option', { value: k, text: v.name })));
  const addr = el('code'), tokens = el('p', { class: 'note' });
  const set = () => { const c = CFG.chains[chain.value]; addr.textContent = c.wallet; tokens.textContent = 'Accepted here: ' + c.tokens.join(' or '); };
  chain.onchange = set; set();
  const copy = (get, b) => b.onclick = () => { (navigator.clipboard ? navigator.clipboard.writeText(get()) : Promise.reject()).then(() => { b.textContent = 'Copied'; setTimeout(() => (b.textContent = 'Copy'), 1500); }).catch(() => {}); };
  const cb1 = el('button', { class: 'btn ghost', text: 'Copy' }); copy(() => addr.textContent, cb1);
  const am = el('button', { class: 'btn ghost', text: 'Copy' }); copy(() => o.amount, am);
  const tx = el('input', { placeholder: 'Paste your transaction hash here' });
  const vbtn = el('button', { class: 'btn', text: 'Verify payment' });
  const msg = el('div', { class: 'err' });
  const left = el('p', { class: 'note' });
  const tick = () => { const s = Math.max(0, o.expires - Math.floor(Date.now() / 1000)); left.textContent = s ? `Order valid for ${Math.floor(s / 60)} min ${s % 60}s` : 'Order expired. Close and start again.'; };
  tick(); stopPoll(); pollT = setInterval(tick, 1000);
  vbtn.onclick = async () => {
    vbtn.disabled = true; msg.className = 'note'; msg.textContent = 'Checking the blockchain...';
    try { await post('/api/verify', { order: o.order, key: o.key, chain: chain.value, tx: tx.value }); const s = store.get(); s[o.order].paid = true; store.set(s); stopPoll(); render(); openOwned(o.order, true); }
    catch (e) { msg.className = 'err'; msg.textContent = e.message; vbtn.disabled = false; }
  };
  dBody.append(
    el('div', { class: 'warn', text: 'Send EXACTLY the amount below (the extra cents identify your order). If you pay from an exchange, add the withdrawal fee on top so the full amount arrives. Use the network selected below only.' }),
    el('div', { class: 'field' }, [el('label', { text: '1. Network' }), chain]), tokens,
    el('div', { class: 'field' }, [el('label', { text: '2. Send exactly' }), el('div', { class: 'addr' }, [el('div', { class: 'amt', text: o.amount }), am])]),
    el('div', { class: 'field' }, [el('label', { text: 'To this address' }), el('div', { class: 'addr' }, [addr, cb1])]), left,
    el('div', { class: 'field' }, [el('label', { text: '3. Transaction hash (TX ID)' }), tx]), vbtn, msg,
    el('p', { class: 'note', text: `Save your order: ${o.order} / ${o.key}. It is also stored in this browser.` }));
}

/* ---- owned items ---- */
async function openOwned(order, fresh) {
  const s = store.get(), rec = s[order]; if (!rec) return;
  dBody.textContent = ''; $('#dTitle').textContent = fresh ? 'Payment confirmed' : 'Your purchase';
  let st; try { st = await J(`/api/order/${order}?key=${rec.key}`); } catch (e) { dBody.append(el('p', { class: 'err', text: e.message })); dlg.showModal(); return; }
  if (st.status !== 'paid') { dBody.append(el('p', { class: 'note', text: 'Status: ' + st.status })); dlg.showModal(); return; }
  if (rec.kind === 'song') {
    const a = el('audio', { controls: '', autoplay: '', src: `${API}/api/stream/${order}?key=${rec.key}` });
    dBody.append(el('p', { class: 'okmsg', text: 'Unlocked. Enjoy.' }), a, el('p', { class: 'note', text: 'Valid until ' + new Date(st.until * 1000).toLocaleDateString() }));
  } else {
    dBody.append(el('p', { class: 'okmsg', text: 'License ID: ' + st.license }),
      el('a', { class: 'btn', href: `${API}/api/download/${order}?key=${rec.key}`, text: 'Download beat (' + st.downloads_left + ' left)' }),
      el('a', { class: 'btn ghost', target: '_blank', rel: 'noopener', href: `${API}/api/license/${order}?key=${rec.key}`, text: 'Open license (print / save PDF)' }));
  }
  dBody.append(el('p', { class: 'note', text: `Order ${order} · Key ${rec.key}. Keep this to restore on another device.` }));
  if (!dlg.open) dlg.showModal();
}
function renderMine() {
  const box = $('#mineList'); box.textContent = '';
  const list = Object.entries(store.get()).filter(([, v]) => v.paid);
  if (!list.length) { box.appendChild(el('p', { class: 'note', text: 'Nothing here yet.' })); return; }
  list.forEach(([id, v]) => { const b = el('button', { class: 'btn ghost', text: 'Open' }); b.onclick = () => openOwned(id);
    box.appendChild(el('div', { class: 'pur' }, [el('div', {}, [el('b', { text: v.item.replace(/^[sb]-/, '').replace(/-/g, ' ') }), el('small', { text: (v.kind === 'beat' ? 'Beat license' : 'Song') + ' · order ' + id })]), b])); });
}
$('#restore').onsubmit = async (e) => {
  e.preventDefault(); const o = e.target.o.value.trim(), k = e.target.k.value.trim();
  try { const st = await J(`/api/order/${o}?key=${k}`); if (st.status !== 'paid') throw new Error('That order is not paid.'); const s = store.get(); s[o] = { key: k, item: st.item, kind: st.kind, paid: true }; store.set(s); render(); }
  catch (er) { alert(er.message); }
};
async function checkLicense(id) {
  const out = $('#licOut'); out.textContent = 'Checking...';
  try { const r = await J('/api/check?license=' + encodeURIComponent(id.trim())); out.textContent = r.valid ? `VALID: beat "${r.beat}", licensee ${r.licensee}, ${r.date}, ${r.type}.` : 'Not found or revoked.'; }
  catch (e) { out.textContent = e.message; }
}
$('#lic').onsubmit = (e) => { e.preventDefault(); checkLicense(e.target.l.value); };

(async function init() {
  try { [CFG, CAT] = await Promise.all([J('/api/config'), fetch('store-catalog.json?v=' + Date.now()).then((r) => r.json())]); render(); }
  catch (e) { $('#songGrid').appendChild(el('p', { class: 'err', text: 'Store is offline: ' + e.message })); }
  const q = new URLSearchParams(location.search).get('license'); if (q) { $('#lic').l.value = q; checkLicense(q); location.hash = '#verify'; }
})();
