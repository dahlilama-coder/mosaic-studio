// Mosaic Wholesale web app: one page, three kinds of users (customers, sales reps, office staff).

// ---------- helpers ----------
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const raw = s => new Raw(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const part = v => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(part).join('') : v === false || v == null ? '' : esc(v);
const h = (strs, ...vals) => raw(strs.reduce((o, s, i) => o + s + (i < vals.length ? part(vals[i]) : ''), ''));
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const money = c => (c < 0 ? '-$' : '$') + (Math.abs(c || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dollars = c => c == null ? '' : (c / 100).toFixed(2);
const qtyText = q => Number(q).toLocaleString('en-US', { maximumFractionDigits: 3 });
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const fmtDate = d => { if (!d) return ''; const x = new Date(d.slice(0, 10) + 'T12:00:00'); return `${DAY[x.getDay()]} ${x.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`; };
const fmtWhen = t => { if (!t) return ''; const x = new Date(t.includes('T') || t.endsWith('Z') ? t : t.replace(' ', 'T') + 'Z'); return x.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); };
const pill = (s, text) => h`<span class="pill ${s}">${text || s}</span>`;
const pct = (a, b) => b ? Math.round((a - b) / b * 100) : null;

async function api(method, url, body) {
  const r = await fetch(url, { method, headers: { 'X-Requested-With': 'mosaic', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : null;
  if (r.status === 401 && me?.user) { me.user = null; render(); }
  if (!r.ok) throw new Error(data?.error || `Error ${r.status}`);
  return data;
}
const GET = url => api('GET', url);
function toast(msg, bad) { const t = $('#toast'); t.textContent = msg; t.className = 'show' + (bad ? ' bad' : ''); clearTimeout(toast.t); toast.t = setTimeout(() => t.className = '', bad ? 5000 : 2500); }
const tryIt = fn => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message, true); } };
function download(url) { const a = document.createElement('a'); a.href = url; a.click(); }

// A dialog with a form. fields(): html; onSubmit(form data, dialog) => true to close.
function dialog(title, inner, onSubmit, { wide, okText = 'Save', onOpen } = {}) {
  const d = document.createElement('dialog');
  if (wide) d.className = 'wide';
  d.innerHTML = h`<form method="dialog"><h2>${title}</h2>${inner}<div class="row end"><button value="cancel" formnovalidate>Cancel</button>${okText ? h`<button class="primary" value="ok">${okText}</button>` : ''}</div></form>`;
  document.body.append(d);
  const f = $('form', d);
  f.addEventListener('submit', async e => {
    if (e.submitter?.value !== 'ok') return;
    e.preventDefault();
    const data = Object.fromEntries(new FormData(f));
    for (const c of $$('input[type=checkbox]', f)) data[c.name] = c.checked;
    try { if (await onSubmit(data, d) !== false) d.close(); } catch (err) { toast(err.message, true); }
  });
  d.addEventListener('close', () => d.remove());
  d.showModal();
  onOpen?.(d);
  return d;
}
const field = (label, name, value = '', attrs = '') => h`<label class="f">${label}<input name="${name}" value="${value ?? ''}" ${raw(attrs)}></label>`;

// ---------- state ----------
let me = null;
const cartKey = acct => `mw_cart_${me.user.id}_${acct}`;
function getCart(acct) { try { return JSON.parse(localStorage.getItem(cartKey(acct))) || { lines: {}, editing: null }; } catch { return { lines: {}, editing: null }; } }
function saveCart(acct, cart) { localStorage.setItem(cartKey(acct), JSON.stringify(cart)); }
const isStaff = () => ['admin', 'staff'].includes(me.user.role);
const isInside = () => me.user.role !== 'customer';

// ---------- router ----------
const routes = [];
const page = (re, roles, fn) => routes.push({ re, roles, fn });
function go(path) { if (location.hash === '#' + path) render(); else location.hash = path; }
window.addEventListener('hashchange', () => render());

async function render() {
  const app = $('#app');
  if (!me) { try { me = await GET('/api/me'); } catch (e) { app.innerHTML = h`<div class="loading">Can't reach the server. ${e.message}</div>`; return; } }
  if (me.setup) return setupView(app);
  if (!me.user) return loginView(app);
  const hash = location.hash.slice(1) || '/';
  const [path, qs] = hash.split('?');
  const query = new URLSearchParams(qs || '');
  let r = routes.find(r => r.re.test(path) && r.roles.includes(me.user.role));
  if (!r) { go(home()); return; }
  shell(app, path);
  const main = $('main', app);
  main.innerHTML = '<div class="loading">Loading…</div>';
  try { await r.fn(main, path.match(r.re).slice(1), query); }
  catch (e) { main.innerHTML = h`<div class="alert bad">${e.message}</div>`; }
}
const home = () => ({ customer: '/order', rep: '/rep', staff: '/', admin: '/' })[me.user.role];

function shell(app, path) {
  const role = me.user.role;
  const links = {
    customer: [['/order', 'Order'], ['/orders', 'My orders'], ['/invoices', 'Invoices']],
    rep: [['/rep', 'My accounts'], ['/new-order', 'New order'], ['/inbox', 'Inbox'], ['/orders', 'Orders'], ['/invoices', 'Invoices']],
    staff: [['/', 'Today'], ['/orders', 'Orders'], ['/inbox', 'Inbox'], ['/picklist', 'Pick list'], ['/new-order', 'New order'], ['/accounts', 'Customers'], ['/products', 'Products'], ['/invoices', 'Invoices'], ['/rep', 'Sales'], ['/people', 'Logins']],
  }[role === 'admin' ? 'staff' : role];
  if (role === 'admin') links.push(['/settings', 'Settings']);
  const active = l => l === '/' ? path === '/' : path === l || path.startsWith(l + '/');
  if (!$('.top', app)) app.innerHTML = '<header class="top"></header><main></main>';
  $('.top', app).innerHTML = h`<div class="brand"><img src="icon.svg" alt="">${me.company}</div>
    <nav>${links.map(([l, t]) => h`<a href="#${l}" class="${active(l) ? 'on' : ''}">${t}${l === '/inbox' && me.inboxCount ? h`<span class="badge">${me.inboxCount}</span>` : ''}</a>`)}</nav>
    <div class="who"><span class="hide-sm">${me.user.account_name || me.user.name}</span> <button id="menu">Account ▾</button></div>`;
  $('#menu').onclick = accountMenu;
}
function accountMenu() {
  const d = dialog(me.user.name, h`<p class="muted">${me.user.email}${me.user.account_name ? ' · ' + me.user.account_name : ''}</p>
    <div class="row"><button type="button" id="chpw">Change password</button><button type="button" id="out">Sign out</button></div>`, () => true, { okText: null });
  $('#out', d).onclick = tryIt(async () => { await api('POST', '/api/logout'); me = null; d.close(); location.hash = ''; render(); });
  $('#chpw', d).onclick = () => { d.close(); dialog('Change password', h`${field('Current password', 'old', '', 'type="password" required autocomplete="current-password"')}${field('New password (8+ characters)', 'new', '', 'type="password" required minlength="8" autocomplete="new-password"')}`,
    async v => { await api('POST', '/api/password', v); toast('Password changed'); }); };
}

// ---------- sign in / first run ----------
function loginView(app) {
  app.innerHTML = h`<div class="login"><div class="brand"><img src="icon.svg" alt="">${me.company}</div>
    <form class="card" id="f"><h1>Sign in</h1>${field('Email', 'email', '', 'type="email" required autocomplete="username" autofocus')}${field('Password', 'password', '', 'type="password" required autocomplete="current-password"')}
    <button class="primary big">Sign in</button><p class="muted small">No login yet? Ask your sales rep or the office to set one up for you.</p></form></div>`;
  $('#f').onsubmit = tryIt(async e => { e.preventDefault(); await api('POST', '/api/login', Object.fromEntries(new FormData(e.target))); me = null; render(); });
}
function setupView(app) {
  app.innerHTML = h`<div class="login"><div class="brand"><img src="icon.svg" alt="">Mosaic Wholesale</div>
    <form class="card" id="f"><h1>Set up</h1><p class="muted">Create the first admin login. Do this right after you put the app online.</p>
    ${field('Company name', 'company', '', 'required')}${field('Your name', 'name', '', 'required')}${field('Email', 'email', '', 'type="email" required')}${field('Password (8+ characters)', 'password', '', 'type="password" required minlength="8"')}
    <button class="primary big">Create admin login</button></form></div>`;
  $('#f').onsubmit = tryIt(async e => { e.preventDefault(); await api('POST', '/api/setup', Object.fromEntries(new FormData(e.target))); me = null; render(); });
}

// ---------- ordering (customers, reps and staff) ----------
page(/^\/order$/, ['customer'], (main, _, q) => orderView(main, me.user.account_id, q));
page(/^\/new-order$/, ['rep', 'staff', 'admin'], async (main, _, q) => {
  const acct = Number(q.get('account'));
  if (acct) return orderView(main, acct, q);
  const accounts = (await GET('/api/accounts')).filter(a => a.active);
  main.innerHTML = h`<div class="head"><div><h1>New order</h1><p class="muted">Who is it for?</p></div></div>
    <input class="search" id="s" placeholder="Search customers" autofocus>
    <div class="tablewrap" style="margin-top:.8rem"><table><tbody id="list"></tbody></table></div>`;
  const draw = () => { const s = $('#s').value.toLowerCase(); $('#list').innerHTML = h`${accounts.filter(a => a.name.toLowerCase().includes(s) || (a.code || '').toLowerCase().includes(s)).map(a => h`<tr class="click" data-id="${a.id}"><td><b>${a.name}</b> <span class="muted">${a.code || ''}</span></td><td class="muted">${a.last_order ? 'Last order ' + fmtDate(a.last_order) : 'No orders yet'}</td></tr>`)}`; };
  $('#s').oninput = draw; draw();
  $('#list').onclick = e => { const tr = e.target.closest('tr'); if (tr) go('/new-order?account=' + tr.dataset.id); };
});

async function orderView(main, acct, q) {
  const inside = isInside();
  const [products, guide, account] = await Promise.all([GET('/api/products' + (inside ? '?account_id=' + acct : '')), GET('/api/guide?account_id=' + acct), inside ? GET('/api/accounts/' + acct) : null]);
  const byId = new Map(products.map(p => [p.id, p]));
  const cart = getCart(acct);
  if (q.get('suggest') && account) for (const s of account.insights.suggested) if (byId.has(s.product_id)) cart.lines[s.product_id] = s.qty;
  if (q.get('suggest')) { saveCart(acct, cart); history.replaceState(null, '', '#/new-order?account=' + acct); }
  let tab = guide.length ? 'usual' : 'all', search = '', cat = '';
  const name = account ? account.account.name : me.user.account_name;
  main.innerHTML = h`<div class="head"><div><h1>${cart.editing ? `Changing order ${cart.editing.number}` : inside ? `Order for ${name}` : 'Place an order'}</h1>
      <p class="muted">${cart.editing ? h`<button class="link" id="stopedit">Stop changing this order</button>` : h`Next delivery: <b>${fmtDate(me.next_delivery)}</b>${me.cutoff ? h` · order by ${me.cutoff} for next-day delivery` : ''}`}</p></div>
      ${inside ? h`<div class="actions"><a class="btn" href="#/accounts/${acct}">Customer page</a></div>` : ''}</div>
    ${account && !account.account.active ? h`<div class="alert bad">This account is on hold.</div>` : ''}
    <div class="tabs"><button data-tab="usual">Usual items</button><button data-tab="all">All products</button></div>
    <div class="row" style="margin-bottom:.8rem"><input class="search" id="s" placeholder="Search products, e.g. romaine"><select id="cat"><option value="">All categories</option>${[...new Set(products.map(p => p.category).filter(Boolean))].map(c => h`<option>${c}</option>`)}</select></div>
    <div class="tablewrap" id="list"></div>
    <div class="cartbar"><span id="sum" class="sum"></span><button class="primary big" id="review">Review order →</button></div>`;
  const row = (p, extra = '') => {
    const n = cart.lines[p.id] || 0;
    return h`<div class="prod ${n ? 'incart' : ''}" data-id="${p.id}"><div><div class="name">${p.name}</div><div class="meta">${p.sku} · ${p.pack ? p.pack + ' · ' : ''}per ${p.unit}${p.special ? ' · your price' : ''} ${p.in_stock ? '' : h`<span class="out">Out of stock</span>`} ${raw(extra)}</div></div>
      <div class="price">${money(p.price)}<div class="muted small">/${p.unit}</div></div>
      <div class="ctl"><button data-d="-1" aria-label="Less">−</button><input inputmode="decimal" value="${n || ''}" aria-label="Quantity of ${p.name}"><button data-d="1" aria-label="More">+</button></div></div>`;
  };
  const draw = () => {
    $$('.tabs button', main).forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    const s = search.toLowerCase();
    const match = p => (!s || (p.name + ' ' + p.sku + ' ' + (p.category || '')).toLowerCase().includes(s)) && (!cat || p.category === cat);
    let html = '';
    if (tab === 'usual') {
      const items = guide.map(g => ({ g, p: byId.get(g.product_id) })).filter(x => x.p && match(x.p));
      html = items.length ? items.map(({ g, p }) => row(p, g.last ? `· last ordered ${esc(fmtDate(g.last))}${g.usual_qty ? ', usually ' + esc(qtyText(g.usual_qty)) : ''}` : '').s).join('') : '<div class="empty">No usual items yet. They show up here after a few orders.</div>';
    } else {
      let last = null;
      for (const p of products.filter(match)) { if (p.category !== last) { html += h`<div class="cat">${p.category || 'Other'}</div>`.s; last = p.category; } html += row(p).s; }
      html ||= '<div class="empty">Nothing matches.</div>';
    }
    $('#list').innerHTML = html;
    sum();
  };
  const sum = () => {
    const ids = Object.keys(cart.lines).filter(id => cart.lines[id] > 0 && byId.has(+id));
    const total = ids.reduce((t, id) => t + Math.round(cart.lines[id] * byId.get(+id).price), 0);
    $('#sum').textContent = ids.length ? `${ids.length} item${ids.length > 1 ? 's' : ''} · ${money(total)}` : 'Your order is empty';
    $('#review').disabled = !ids.length;
  };
  const set = (id, n, el) => {
    n = Math.max(0, Math.round(Number(n) * 100) / 100 || 0);
    if (n) cart.lines[id] = n; else delete cart.lines[id];
    saveCart(acct, cart);
    if (el) { el.classList.toggle('incart', !!n); const inp = $('input', el); if (document.activeElement !== inp) inp.value = n || ''; }
    sum();
  };
  $('.tabs', main).onclick = e => { if (e.target.dataset.tab) { tab = e.target.dataset.tab; draw(); } };
  $('#s').oninput = e => { search = e.target.value; if (search && tab === 'usual' && !guide.some(g => byId.get(g.product_id)?.name.toLowerCase().includes(search.toLowerCase()))) tab = 'all'; draw(); };
  $('#cat').onchange = e => { cat = e.target.value; tab = 'all'; draw(); };
  $('#list').onclick = e => { const b = e.target.closest('button[data-d]'); if (!b) return; const el = b.closest('.prod'); const id = +el.dataset.id; set(id, (cart.lines[id] || 0) + Number(b.dataset.d), el); };
  $('#list').oninput = e => { if (e.target.matches('input')) { const el = e.target.closest('.prod'); set(+el.dataset.id, e.target.value, el); } };
  $('#list').addEventListener('change', e => { if (e.target.matches('input')) e.target.value = cart.lines[+e.target.closest('.prod').dataset.id] || ''; });
  $('#review').onclick = () => go(inside ? `/cart?account=${acct}` : '/cart');
  $('#stopedit')?.addEventListener('click', () => { saveCart(acct, { lines: {}, editing: null }); render(); });
  draw();
}

page(/^\/cart$/, ['customer', 'rep', 'staff', 'admin'], async (main, _, q) => {
  const inside = isInside();
  const acct = inside ? Number(q.get('account')) : me.user.account_id;
  if (!acct) return go(home());
  const products = await GET('/api/products' + (inside ? '?account_id=' + acct : ''));
  const byId = new Map(products.map(p => [p.id, p]));
  const cart = getCart(acct);
  const back = inside ? `/new-order?account=${acct}` : '/order';
  const ed = cart.editing;
  const draw = () => {
    const ids = Object.keys(cart.lines).map(Number).filter(id => byId.has(id) && cart.lines[id] > 0);
    const total = ids.reduce((t, id) => t + Math.round(cart.lines[id] * byId.get(id).price), 0);
    const short = me.min_order && !inside && total < me.min_order;
    main.innerHTML = h`<div class="head"><div><h1>${ed ? `Changes to ${ed.number}` : 'Review your order'}</h1><p><a href="#${back}">← Keep shopping</a></p></div></div>
      ${ids.length ? h`<div class="tablewrap"><table><thead><tr><th>Item</th><th class="num">Price</th><th class="num">Qty</th><th class="num">Total</th><th></th></tr></thead><tbody>
        ${ids.map(id => { const p = byId.get(id); return h`<tr data-id="${id}"><td><b>${p.name}</b><div class="muted small">${p.sku} · ${p.pack || ''} ${p.in_stock ? '' : h`<span class="flag bad">Out of stock — we'll call you</span>`}</div></td><td class="num">${money(p.price)}/${p.unit}</td><td class="num"><input class="qty" inputmode="decimal" value="${cart.lines[id]}"></td><td class="num">${money(Math.round(cart.lines[id] * p.price))}</td><td><button class="link danger" data-rm>Remove</button></td></tr>`; })}
      </tbody><tfoot><tr><td colspan="3">Total</td><td class="num">${money(total)}</td><td></td></tr></tfoot></table></div>
      ${short ? h`<div class="alert" style="margin-top:1rem">The minimum order is ${money(me.min_order)}.</div>` : ''}
      <div class="card" style="margin-top:1rem"><div class="grid3">
        <label class="f">Delivery date<input type="date" id="date" value="${ed?.delivery_date || cart.date || me.next_delivery}" ${inside ? '' : raw(`min="${esc(me.next_delivery)}"`)}></label>
        ${field('PO number (optional)', 'po', ed?.po ?? cart.po ?? '', 'id="po" maxlength="60"')}
        <div></div>
        <label class="f span2">Notes for the driver or office (optional)<textarea id="notes" rows="2" style="min-height:3rem">${ed?.notes ?? cart.notes ?? ''}</textarea></label>
      </div>
      <div class="row end" style="margin-top:1rem">${inside && !ed ? h`<button id="draft">Save as draft</button>` : ''}<button class="primary big" id="place" ${short ? 'disabled' : ''}>${ed ? 'Save changes' : 'Place order'}</button></div></div>`
      : h`<div class="card empty">Your order is empty. <a href="#${back}">Add items</a></div>`}`;
    $$('tr[data-id]', main).forEach(tr => {
      const id = +tr.dataset.id;
      $('input', tr).onchange = e => { const n = Number(e.target.value); if (n > 0) cart.lines[id] = n; else delete cart.lines[id]; saveCart(acct, cart); draw(); };
      $('[data-rm]', tr).onclick = () => { delete cart.lines[id]; saveCart(acct, cart); draw(); };
    });
    for (const k of ['date', 'po', 'notes']) $('#' + k)?.addEventListener('change', e => { if (ed) ed[k === 'date' ? 'delivery_date' : k] = e.target.value; else cart[k] = e.target.value; saveCart(acct, cart); });
    const submit = status => tryIt(async () => {
      const body = { account_id: acct, delivery_date: $('#date').value, po: $('#po').value, notes: $('#notes').value, lines: ids.map(id => ({ product_id: id, qty: cart.lines[id] })), status };
      const o = ed ? await api('PUT', '/api/orders/' + ed.id, body) : await api('POST', '/api/orders', body);
      saveCart(acct, { lines: {}, editing: null });
      toast(ed ? 'Order updated' : status === 'draft' ? 'Draft saved' : `Order ${o.number} placed. Thank you!`);
      go('/orders/' + o.id);
    });
    $('#place')?.addEventListener('click', submit('submitted'));
    $('#draft')?.addEventListener('click', submit('draft'));
  };
  draw();
});

// ---------- orders ----------
const STATUS_TEXT = { draft: 'Draft', submitted: 'New', confirmed: 'Confirmed', delivered: 'Delivered', cancelled: 'Cancelled' };
page(/^\/orders$/, ['customer', 'rep', 'staff', 'admin'], async (main, _, q) => {
  const st = q.get('status') ?? (isStaff() ? 'open' : '');
  const date = q.get('date') || '';
  const search = q.get('q') || '';
  const params = new URLSearchParams({ ...(st && { status: st }), ...(date && { date }), ...(search && { q: search }) });
  const orders = await GET('/api/orders?' + params);
  const tabs = isInside() ? [['open', 'Open'], ['submitted', 'New'], ['confirmed', 'Confirmed'], ['delivered', 'Delivered'], ['draft', 'Drafts'], ['cancelled', 'Cancelled'], ['', 'All']] : [];
  const link = o => '#/orders?' + new URLSearchParams(Object.fromEntries(Object.entries({ status: st, date, q: search, ...o }).filter(([, v]) => v !== '' && v != null)));
  main.innerHTML = h`<div class="head"><div><h1>${isInside() ? 'Orders' : 'My orders'}</h1></div><div class="actions">
      ${isStaff() ? h`<button id="csv">Export CSV</button><button class="primary" id="confirmAll" ${orders.some(o => o.status === 'submitted') ? '' : 'disabled'}>Confirm all new</button>` : ''}
      ${me.user.role === 'customer' ? h`<a class="btn primary" href="#/order">New order</a>` : ''}</div></div>
    ${tabs.length ? h`<div class="tabs">${tabs.map(([k, t]) => h`<a href="${link({ status: k || '' })}" class="${st === k ? 'on' : ''}">${t}</a>`)}</div>
    <div class="row" style="margin-bottom:.8rem"><input class="search" id="q" placeholder="Search customer, PO or order number" value="${search}"><label class="row small muted">Delivery <input type="date" id="date" value="${date}"></label>${date ? h`<a href="${link({ date: '' })}">Any date</a>` : ''}</div>` : ''}
    <div class="tablewrap">${orders.length ? h`<table><thead><tr><th>Order</th>${isInside() ? h`<th>Customer</th>` : ''}<th>Delivery</th><th>Status</th><th class="hide-sm">From</th><th class="num">Total</th></tr></thead><tbody>
      ${orders.map(o => h`<tr class="click" data-id="${o.id}"><td><b>${o.number}</b>${o.po ? h`<div class="muted small">PO ${o.po}</div>` : ''}</td>${isInside() ? h`<td>${o.account_name}</td>` : ''}<td class="nowrap">${fmtDate(o.delivery_date)}</td><td>${pill(o.status, STATUS_TEXT[o.status])}${o.invoice_number ? h` <span class="muted small">${o.invoice_number}</span>` : ''}</td><td class="hide-sm muted small">${{ web: 'Online', inbox: 'Text/email', rep: 'Sales rep', office: 'Office' }[o.source] || o.source}</td><td class="num">${money(o.total)}</td></tr>`)}
    </tbody><tfoot><tr><td colspan="${isInside() ? 5 : 4}">${orders.length} order${orders.length > 1 ? 's' : ''}</td><td class="num">${money(orders.reduce((s, o) => s + o.total, 0))}</td></tr></tfoot></table>` : h`<div class="empty">No orders here.</div>`}</div>`;
  $('tbody', main)?.addEventListener('click', e => { const tr = e.target.closest('tr'); if (tr) go('/orders/' + tr.dataset.id); });
  $('#q')?.addEventListener('change', e => location.hash = link({ q: e.target.value }).slice(1));
  $('#date')?.addEventListener('change', e => location.hash = link({ date: e.target.value }).slice(1));
  $('#csv')?.addEventListener('click', () => download('/api/orders/export.csv' + (date ? '?date=' + date : '')));
  $('#confirmAll')?.addEventListener('click', tryIt(async () => {
    const todo = orders.filter(o => o.status === 'submitted');
    if (!confirm(`Confirm ${todo.length} new order${todo.length > 1 ? 's' : ''}?`)) return;
    for (const o of todo) await api('POST', `/api/orders/${o.id}/status`, { status: 'confirmed' });
    toast(`${todo.length} confirmed`); render();
  }));
});

page(/^\/orders\/(\d+)$/, ['customer', 'rep', 'staff', 'admin'], async (main, [id]) => {
  const o = await GET('/api/orders/' + id);
  const staff = isStaff();
  const editable = staff && ['draft', 'submitted', 'confirmed'].includes(o.status);
  const products = editable ? await GET('/api/products?account_id=' + o.account_id) : [];
  const lines = o.lines.map(l => ({ ...l }));
  const btns = [];
  if (staff && o.status === 'submitted') btns.push(['confirmed', 'Confirm', 'primary']);
  if (staff && ['submitted', 'confirmed'].includes(o.status)) btns.push(['delivered', 'Mark delivered + invoice', '']);
  if ((staff || me.user.role === 'rep') && o.status === 'draft') btns.push(['submitted', 'Submit', 'primary']);
  if (staff && o.status === 'cancelled') btns.push(['submitted', 'Reopen', '']);
  if (o.status === 'submitted' || (staff && ['draft', 'confirmed'].includes(o.status)) || (me.user.role === 'rep' && o.status === 'draft')) btns.push(['cancelled', 'Cancel order', 'danger']);
  const draw = () => {
    const total = lines.reduce((s, l) => s + Math.round(l.qty * l.unit_price), 0);
    main.innerHTML = h`<div class="head noprint"><div><h1>Order ${o.number} ${pill(o.status, STATUS_TEXT[o.status])}</h1>
        <p class="muted">${isInside() ? h`<a href="#/accounts/${o.account_id}">${o.account_name}</a> · ` : ''}Delivery ${fmtDate(o.delivery_date)}${o.po ? ' · PO ' + o.po : ''} · placed ${fmtWhen(o.submitted_at || o.created_at)}${o.created_by_name && isInside() ? ' by ' + o.created_by_name : ''}</p></div>
      <div class="actions">${btns.map(([s, t, c]) => h`<button class="${c}" data-st="${s}">${t}</button>`)}
        ${o.invoice_id ? h`<a class="btn" href="#/invoices/${o.invoice_id}">Invoice ${o.invoice_number}</a>` : ''}
        ${me.user.role === 'customer' && o.status === 'submitted' ? h`<button id="change">Change order</button>` : ''}
        <button id="again">Order again</button><button id="print">Print</button></div></div>
      <div class="doc">
        <div class="dochead"><div><h2 style="margin-top:0">${me.company}</h2><div class="muted">Packing slip</div></div><div class="right"><b>${o.number}</b><div>${o.account_name}</div><div>Delivery ${fmtDate(o.delivery_date)}</div>${o.po ? h`<div>PO ${o.po}</div>` : ''}</div></div>
        ${o.notes || editable ? h`<label class="f" style="margin-bottom:1rem">Notes${editable ? h`<textarea id="notes" rows="2" style="min-height:3rem">${o.notes || ''}</textarea>` : h`<div style="color:var(--ink)">${o.notes}</div>`}</label>` : ''}
        ${editable ? h`<div class="row noprint" style="margin-bottom:.8rem"><label class="row small muted">Delivery <input type="date" id="date" value="${o.delivery_date}"></label>${field('', 'po', o.po || '', 'id="po" placeholder="PO number" style="width:10rem"')}</div>` : ''}
        <table><thead><tr><th>SKU</th><th>Item</th><th class="num">Qty</th><th>Unit</th><th class="num">Price</th><th class="num">Total</th>${editable ? h`<th class="noprint"></th>` : ''}</tr></thead><tbody>
        ${lines.map((l, i) => h`<tr data-i="${i}"><td class="muted">${l.sku || '—'}</td><td>${l.description}${l.product_id && l.in_stock === 0 ? h` <span class="flag bad small">out of stock</span>` : ''}${l.raw_text && isInside() ? h`<div class="muted small">“${l.raw_text}”</div>` : ''}</td>
          <td class="num">${editable ? h`<input class="qty" data-k="qty" value="${l.qty}" inputmode="decimal">` : qtyText(l.qty)}</td><td>${l.unit || ''}</td>
          <td class="num">${editable ? h`<input class="money" data-k="unit_price" value="${dollars(l.unit_price)}" inputmode="decimal">` : money(l.unit_price)}</td><td class="num">${money(Math.round(l.qty * l.unit_price))}</td>
          ${editable ? h`<td class="noprint"><button class="link danger" data-rm>Remove</button></td>` : ''}</tr>`)}
        </tbody><tfoot><tr><td colspan="5">Total</td><td class="num">${money(total)}</td>${editable ? h`<td class="noprint"></td>` : ''}</tr></tfoot></table>
        ${editable ? h`<div class="row noprint" style="margin-top:.8rem"><input class="search" id="add" list="plist" placeholder="Add a product: type a name or SKU"><datalist id="plist">${products.map(p => h`<option value="${p.sku} — ${p.name}">`)}</datalist><span class="spacer"></span><button class="primary" id="save">Save changes</button></div>` : ''}
      </div>`;
    $$('[data-st]', main).forEach(b => b.onclick = tryIt(async () => {
      if (b.dataset.st === 'cancelled' && !confirm('Cancel this order?')) return;
      if (editable && b.dataset.st !== 'cancelled') await save(true);
      const r = await api('POST', `/api/orders/${o.id}/status`, { status: b.dataset.st });
      toast(r.new_invoice_id ? `Delivered. Invoice ${r.invoice_number} created.` : `Order ${STATUS_TEXT[r.status].toLowerCase()}`);
      render();
    }));
    $$('tr[data-i] input', main).forEach(inp => inp.onchange = () => { const l = lines[+inp.closest('tr').dataset.i]; if (inp.dataset.k === 'qty') l.qty = Number(inp.value) || 0; else l.unit_price = Math.round(Number(inp.value.replace(/[$,]/g, '')) * 100) || 0; draw(); });
    $$('[data-rm]', main).forEach(b => b.onclick = () => { lines.splice(+b.closest('tr').dataset.i, 1); draw(); });
    $('#add')?.addEventListener('change', e => { const sku = e.target.value.split(' — ')[0].trim().toLowerCase(); const p = products.find(p => p.sku.toLowerCase() === sku); if (!p) return; lines.push({ product_id: p.id, sku: p.sku, description: p.name, qty: 1, unit: p.unit, unit_price: p.price, in_stock: p.in_stock }); draw(); $('#add').focus(); });
    $('#save')?.addEventListener('click', tryIt(() => save()));
    $('#print').onclick = () => print();
    $('#again').onclick = () => { const acct = o.account_id; const c = getCart(acct); c.editing = null; for (const l of o.lines) if (l.product_id) c.lines[l.product_id] = l.qty; saveCart(acct, c); go(isInside() ? `/cart?account=${acct}` : '/cart'); };
    $('#change')?.addEventListener('click', () => { const c = { lines: {}, editing: { id: o.id, number: o.number, delivery_date: o.delivery_date, po: o.po, notes: o.notes } }; for (const l of o.lines) if (l.product_id) c.lines[l.product_id] = l.qty; saveCart(o.account_id, c); go('/order'); });
  };
  async function save(quiet) {
    await api('PUT', '/api/orders/' + o.id, { lines: lines.map(l => ({ product_id: l.product_id, description: l.description, qty: l.qty, unit: l.unit, unit_price: l.unit_price, raw_text: l.raw_text })), notes: $('#notes')?.value, po: $('#po')?.value, delivery_date: $('#date')?.value });
    if (!quiet) { toast('Saved'); render(); }
  }
  draw();
});

// ---------- pick list ----------
page(/^\/picklist$/, ['staff', 'admin'], async (main, _, q) => {
  const p = await GET('/api/picklist' + (q.get('date') ? '?date=' + q.get('date') : ''));
  const slips = q.get('slips') === '1';
  main.innerHTML = h`<div class="head noprint"><div><h1>Pick list</h1><p class="muted">New and confirmed orders for delivery on this day.</p></div>
      <div class="actions"><input type="date" id="date" value="${p.date}"><label class="check"><input type="checkbox" id="slips" ${slips ? 'checked' : ''}> Packing slips too</label><button class="primary" id="print">Print</button></div></div>
    <div class="doc ${slips ? 'pagebreak' : ''}"><div class="dochead"><div><h2 style="margin-top:0">Pick list · ${fmtDate(p.date)}</h2><div class="muted">${p.orders.length} orders · ${p.items.length} products</div></div><div class="right muted">${me.company}</div></div>
      ${p.items.length ? h`<table><thead><tr><th>✓</th><th>SKU</th><th>Item</th><th class="num">Qty</th><th>Unit</th><th class="num">Orders</th></tr></thead><tbody>
      ${p.items.map(i => h`<tr><td>☐</td><td class="muted">${i.sku}</td><td>${i.description}</td><td class="num"><b>${qtyText(i.qty)}</b></td><td>${i.unit || ''}</td><td class="num muted">${i.orders}</td></tr>`)}</tbody></table>` : h`<div class="empty">No orders for this day yet.</div>`}
      <h3>Orders</h3><table><tbody>${p.orders.map(o => h`<tr><td><a href="#/orders/${o.id}">${o.number}</a></td><td>${o.account_name}</td><td>${pill(o.status, STATUS_TEXT[o.status])}</td><td class="muted small">${o.notes || ''}</td></tr>`)}</tbody></table></div>
    ${slips ? p.orders.map(o => h`<div class="doc pagebreak" style="margin-top:1rem"><div class="dochead"><div><h2 style="margin-top:0">${me.company}</h2><div class="muted">Packing slip</div></div><div class="right"><b>${o.number}</b><div>${o.account_name}</div><div>Delivery ${fmtDate(o.delivery_date)}</div>${o.po ? h`<div>PO ${o.po}</div>` : ''}</div></div>
      ${o.notes ? h`<p><b>Notes:</b> ${o.notes}</p>` : ''}<table><thead><tr><th>✓</th><th>Item</th><th class="num">Qty</th><th>Unit</th></tr></thead><tbody>${o.lines.map(l => h`<tr><td>☐</td><td>${l.description}</td><td class="num">${qtyText(l.qty)}</td><td>${l.unit || ''}</td></tr>`)}</tbody></table></div>`) : ''}`;
  $('#date').onchange = e => go(`/picklist?date=${e.target.value}${slips ? '&slips=1' : ''}`);
  $('#slips').onchange = e => go(`/picklist?date=${p.date}${e.target.checked ? '&slips=1' : ''}`);
  $('#print').onclick = () => print();
});

// ---------- inbox ----------
page(/^\/inbox(?:\/(\d+))?$/, ['rep', 'staff', 'admin'], async (main, [id], q) => {
  const st = q.get('status') || 'open';
  const [list, accounts, products] = await Promise.all([GET('/api/inbox?status=' + st), GET('/api/accounts'), GET('/api/products')]);
  me.inboxCount = st === 'open' ? list.length : me.inboxCount;
  main.innerHTML = h`<div class="head"><div><h1>Order inbox</h1><p class="muted">Orders that came in by text, email or photo. Check what was read, fix anything flagged, and turn it into an order.</p></div>
      <div class="actions"><button class="primary" id="new">+ Add a text, email or photo</button>${me.user.role === 'admin' ? h`<a class="btn" href="#/settings">Connect texts and email</a>` : ''}</div></div>
    <div class="tabs">${[['open', 'To do'], ['done', 'Done'], ['ignored', 'Ignored'], ['all', 'All']].map(([k, t]) => h`<a href="#/inbox?status=${k}" class="${st === k ? 'on' : ''}">${t}</a>`)}</div>
    <div class="inbox"><div class="msglist">${list.length ? list.map(m => h`<div class="msg ${String(m.id) === id ? 'on' : ''}" data-id="${m.id}"><div class="from"><span>${m.account_name || m.from_addr || 'Unknown sender'}</span><span class="muted small nowrap">${fmtWhen(m.received_at)}</span></div>
        <div class="prev">${{ text: '💬', email: '✉️', photo: '📷', paste: '📋' }[m.channel] || ''} ${m.subject || m.body || (m.has_image ? 'Photo' : '')}</div><div>${pill(m.status, { new: 'New', drafted: 'Ready to check', done: 'Order ' + (m.order_number || ''), ignored: 'Ignored' }[m.status])}</div></div>`) : h`<div class="empty">Nothing here.</div>`}</div>
      <div id="detail">${id ? '' : h`<div class="card empty">Pick a message on the left.</div>`}</div></div>`;
  $('.msglist', main).onclick = e => { const m = e.target.closest('.msg'); if (m) go(`/inbox/${m.dataset.id}?status=${st}`); };
  $('#new').onclick = () => newInboxDialog(accounts, st);
  if (id) await inboxDetail($('#detail'), +id, accounts, products, st);
});

function newInboxDialog(accounts, st) {
  let image = null;
  const d = dialog('Add an order to read', h`<p class="muted small">Paste a text message or email, or add a photo of a handwritten or printed order.</p>
    <label class="f">Customer${accountSelect(accounts, null, me.user.role !== 'rep')}</label>
    <label class="f">Message<textarea name="text" rows="7" placeholder="2 cs romaine&#10;1 case heavy cream&#10;fries x3"></textarea></label>
    <label class="f">Photo (optional)<input type="file" name="photo" accept="image/*" capture="environment"></label><div id="prev"></div>`,
  async v => {
    if (!v.text.trim() && !image) throw new Error('Paste the message or add a photo');
    toast('Reading the order…');
    const m = await api('POST', '/api/inbox', { text: v.text, account_id: v.account_id || null, image });
    go(`/inbox/${m.id}?status=${st}`);
  }, { okText: 'Read order' });
  $('input[type=file]', d).onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    image = await shrinkImage(f);
    $('#prev', d).innerHTML = h`<img src="${image}" style="max-width:100%;max-height:200px;border-radius:6px">`;
  };
}
// Phone photos are large: scale to at most 1600px on the long side, as JPEG.
function shrinkImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => { const s = Math.min(1, 1600 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(img.src); resolve(c.toDataURL('image/jpeg', 0.85)); };
    img.onerror = () => reject(new Error("That file isn't a photo I can read"));
    img.src = URL.createObjectURL(file);
  });
}
const accountSelect = (accounts, sel, allowNone = true, name = 'account_id') => h`<select name="${name}">${allowNone ? h`<option value="">— Not sure yet —</option>` : ''}${accounts.filter(a => a.active || a.id === sel).map(a => h`<option value="${a.id}" ${a.id === sel ? 'selected' : ''}>${a.name}</option>`)}</select>`;

async function inboxDetail(el, id, accounts, products, st) {
  let m = await GET('/api/inbox/' + id);
  if (!m.parsed && m.status !== 'done') { el.innerHTML = '<div class="card loading">Reading the order…</div>'; m = await api('POST', `/api/inbox/${id}/read`, {}); }
  const bySku = new Map(products.map(p => [p.sku.toLowerCase(), p]));
  const byId = new Map(products.map(p => [p.id, p]));
  const parsed = m.parsed || { lines: [] };
  let lines = parsed.lines.map(l => ({ product_id: l.product_id, qty: l.qty, unit: l.unit, raw_text: l.text, confidence: l.confidence }));
  const done = m.status === 'done';
  const draw = () => {
    const acct = m.account_id;
    const total = lines.reduce((s, l) => s + (byId.get(l.product_id)?.price || 0) * l.qty, 0);
    el.innerHTML = h`<div class="card">
      <div class="row"><b>${m.from_addr || 'Unknown sender'}</b><span class="muted small">${fmtWhen(m.received_at)} · ${{ text: 'Text message', email: 'Email', photo: 'Photo', paste: 'Pasted' }[m.channel]}</span><span class="spacer"></span>
        ${!done ? h`<button id="ignore">${m.status === 'ignored' ? 'Move back to to-do' : 'Ignore'}</button>` : h`<a class="btn" href="#/orders/${m.order_id}">Open order ${m.order_number}</a>`}</div>
      ${m.subject ? h`<h3>${m.subject}</h3>` : ''}
      <div class="original" style="margin-top:.6rem">${m.has_image ? h`<img src="/api/inbox/${m.id}/image" alt="Photo of the order">` : ''}${m.body || ''}</div>
      ${m.error ? h`<div class="alert" style="margin-top:.8rem">${m.error}${m.parsed_by === 'rules' ? ' The simple reader was used instead.' : ''}</div>` : ''}
    </div>
    ${done ? '' : h`<div class="card"><div class="row"><h2 style="margin:0">Order</h2><span class="muted small">${m.parsed_by === 'ai' ? 'Read by AI' : m.parsed_by === 'rules' ? 'Read by the simple reader' : ''}</span><span class="spacer"></span>
        <button id="reread">Read again</button>${m.parsed_by === 'ai' ? h`<button id="rules">Use simple reader</button>` : ''}</div>
      <div class="grid3" style="margin:.8rem 0"><label class="f">Customer${accountSelect(accounts, acct, true, 'acct')}</label>
        <label class="f">Delivery date<input type="date" id="date" value="${parsed.delivery_date || me.next_delivery}"></label>${field('PO number', 'po', parsed.po || '', 'id="po"')}</div>
      ${!acct ? h`<div class="alert">${parsed.customer_name ? `The message says it's from “${parsed.customer_name}”, but no customer matched. ` : ''}Pick the customer. Tip: put their phone number or email in “Texts/emails from” on their customer page so messages match automatically.</div>` : ''}
      <div class="tablewrap"><table><thead><tr><th>They wrote</th><th>Product</th><th class="num">Qty</th><th>Check</th><th></th></tr></thead><tbody>
      ${lines.map((l, i) => { const p = byId.get(l.product_id); return h`<tr data-i="${i}" class="${p ? l.confidence : 'low'}"><td class="small">${l.raw_text || ''}</td>
        <td><input list="plist" class="pick" style="width:100%;min-width:220px" value="${p ? `${p.sku} — ${p.name}` : ''}" placeholder="Pick a product">${p ? h`<div class="muted small">${p.pack || ''} · per ${p.unit}${l.unit && l.unit !== p.unit ? h` · <span class="flag">they said “${l.unit}”</span>` : ''}${p.in_stock ? '' : h` · <span class="flag bad">out of stock</span>`}</div>` : ''}</td>
        <td class="num"><input class="qty" value="${l.qty}" inputmode="decimal"></td><td>${p ? pill(l.confidence, { high: 'Looks right', medium: 'Check', low: 'Check' }[l.confidence]) : pill('low', 'Pick product')}</td><td><button class="link danger" data-rm>Remove</button></td></tr>`; })}
      </tbody></table></div>
      <datalist id="plist">${products.map(p => h`<option value="${p.sku} — ${p.name}">`)}</datalist>
      <div class="row" style="margin-top:.6rem"><button id="addline">+ Add line</button><span class="spacer"></span><span class="muted">About ${money(Math.round(total))}</span></div>
      <label class="f" style="margin-top:.8rem">Notes<textarea id="notes" rows="2" style="min-height:3rem">${parsed.notes || ''}</textarea></label>
      <div class="row end" style="margin-top:.8rem"><label class="check small"><input type="checkbox" id="remember" checked> Remember these names for next time</label><button class="primary big" id="create">Create order</button></div></div>`}`;
    if (done) return;
    $('[name=acct]', el).onchange = tryIt(async e => { m = await api('PUT', '/api/inbox/' + m.id, { account_id: e.target.value || null }); draw(); });
    $('#ignore').onclick = tryIt(async () => { await api('PUT', '/api/inbox/' + m.id, { status: m.status === 'ignored' ? 'new' : 'ignored' }); go('/inbox?status=' + st); });
    $('#reread').onclick = tryIt(async () => { el.innerHTML = '<div class="card loading">Reading the order…</div>'; await api('POST', `/api/inbox/${m.id}/read`, {}); render(); });
    $('#rules')?.addEventListener('click', tryIt(async () => { await api('POST', `/api/inbox/${m.id}/read`, { rules: true }); render(); }));
    $$('tr[data-i]', el).forEach(tr => {
      const l = lines[+tr.dataset.i];
      $('.pick', tr).onchange = e => { const p = bySku.get(e.target.value.split(' — ')[0].trim().toLowerCase()); l.product_id = p ? p.id : null; l.confidence = 'high'; draw(); };
      $('.qty', tr).onchange = e => { l.qty = Number(e.target.value) || 0; draw(); };
      $('[data-rm]', tr).onclick = () => { lines.splice(+tr.dataset.i, 1); draw(); };
    });
    $('#addline').onclick = () => { lines.push({ product_id: null, qty: 1, unit: null, raw_text: '', confidence: 'high' }); draw(); $$('.pick', el).at(-1).focus(); };
    $('#create').onclick = tryIt(async () => {
      const bad = lines.filter(l => !l.product_id);
      if (bad.length) throw new Error(`Pick a product for ${bad.length === 1 ? 'the line' : 'the ' + bad.length + ' lines'} marked “Pick product”, or remove ${bad.length === 1 ? 'it' : 'them'}`);
      if (!m.account_id) throw new Error('Pick the customer first');
      const o = await api('POST', `/api/inbox/${m.id}/order`, { account_id: m.account_id, delivery_date: $('#date').value, po: $('#po').value, notes: $('#notes').value, remember: $('#remember').checked, lines: lines.filter(l => l.qty > 0).map(l => ({ product_id: l.product_id, qty: l.qty, raw_text: l.raw_text })) });
      toast(`Order ${o.number} created`); go('/orders/' + o.id);
    });
  };
  draw();
}

// ---------- staff home ----------
page(/^\/$/, ['staff', 'admin'], async main => {
  const d = await GET('/api/dashboard');
  me.inboxCount = d.inbox_new;
  shell($('#app'), '/');
  main.innerHTML = h`<div class="head"><div><h1>Today</h1><p class="muted">${fmtDate(me.today)}</p></div><div class="actions"><a class="btn primary" href="#/new-order">New order</a></div></div>
    <div class="cards">
      <a class="stat ${d.to_confirm.n ? 'warn' : ''}" href="#/orders?status=submitted"><div class="n">${d.to_confirm.n}</div><div class="l">New orders to confirm · ${money(d.to_confirm.total)}</div></a>
      <a class="stat ${d.inbox_new ? 'warn' : ''}" href="#/inbox"><div class="n">${d.inbox_new}</div><div class="l">Texts and emails to check</div></a>
      <a class="stat" href="#/picklist?date=${d.next_delivery.date}"><div class="n">${d.next_delivery.n}</div><div class="l">Orders for ${fmtDate(d.next_delivery.date)} · ${money(d.next_delivery.total)}</div></a>
      <a class="stat" href="#/orders?status="><div class="n">${d.today_orders.n}</div><div class="l">Orders placed today</div></a>
      <a class="stat" href="#/rep"><div class="n">${money(d.week_sales)}</div><div class="l">Sales, last 7 days</div></a>
      <a class="stat ${d.ar_overdue ? 'bad' : ''}" href="#/invoices?status=overdue"><div class="n">${money(d.ar_overdue)}</div><div class="l">Past due of ${money(d.ar_total)} owed</div></a>
    </div>
    <h2>Getting started</h2><div class="card"><ol class="muted" style="margin:0;padding-left:1.2rem;line-height:1.9">
      <li><a href="#/products">Add your products</a> (or import a spreadsheet)</li><li><a href="#/accounts">Add your customers</a> with their phone numbers and special prices</li>
      <li><a href="#/people">Give each customer a login</a> so they can order online</li><li>${me.user.role === 'admin' ? h`<a href="#/settings">Connect your order line and email</a>` : 'Connect your order line and email (admin: Settings)'} so texts and emails land in the inbox</li></ol></div>`;
});

// ---------- sales reps ----------
const spark = vals => { const max = Math.max(...vals, 1); const w = 90 / Math.max(vals.length - 1, 1); return h`<svg class="spark" viewBox="0 0 90 26"><polyline fill="none" stroke="#2b7a5f" stroke-width="2" points="${vals.map((v, i) => `${(i * w).toFixed(1)},${(24 - v / max * 22).toFixed(1)}`).join(' ')}"/></svg>`; };
const bars = (vals, labels) => { const max = Math.max(...vals, 1); return h`<div class="bars">${vals.map((v, i) => h`<div style="height:${Math.max(1, v / max * 100)}%" title="${labels?.[i] ? 'Week of ' + fmtDate(labels[i]) + ': ' : ''}${money(v)}"></div>`)}</div>${labels ? h`<div class="barlabels">${labels.map((l, i) => h`<span>${i % 3 === 0 ? new Date(l + 'T12:00:00').toLocaleDateString('en-US', { month: 'numeric', day: 'numeric' }) : ''}</span>`)}</div>` : ''}`; };
const change = (a, b) => { const p = pct(a, b); return p == null ? '' : h`<span class="${p >= 0 ? 'up' : 'down'}">${p >= 0 ? '▲' : '▼'} ${Math.abs(p)}%</span>`; };

page(/^\/rep$/, ['rep', 'staff', 'admin'], async (main, _, q) => {
  const repId = q.get('rep') || '';
  const [d, reps] = await Promise.all([GET('/api/rep' + (repId ? '?rep_id=' + repId : '')), isStaff() ? GET('/api/reps') : []]);
  const a = d.accounts;
  const needCall = a.filter(x => x.overdue || x.stopped.length || x.past_due);
  const total30 = a.reduce((s, x) => s + x.last30, 0), prior30 = a.reduce((s, x) => s + x.prior30, 0);
  main.innerHTML = h`<div class="head"><div><h1>${me.user.role === 'rep' ? 'My accounts' : 'Sales'}</h1><p class="muted">${a.length} active customers · last 30 days ${money(total30)} ${change(total30, prior30)} vs the 30 before</p></div>
      ${isStaff() ? h`<div class="actions"><select id="rep"><option value="">All reps</option>${reps.map(r => h`<option value="${r.id}" ${String(r.id) === repId ? 'selected' : ''}>${r.name}</option>`)}</select></div>` : ''}</div>
    <div class="card"><div class="row"><b>Weekly sales</b><span class="muted small">last 12 weeks; this week so far in yellow</span></div>${bars(d.weeks, d.week_starts)}</div>
    <h2>Who to call ${needCall.length ? h`<span class="pill overdue">${needCall.length}</span>` : ''}</h2>
    ${needCall.length ? h`<div class="tablewrap"><table><tbody>${needCall.map(x => h`<tr class="click" data-id="${x.id}"><td><b>${x.name}</b><div class="muted small">${x.contact || ''} ${x.phone ? h`· <a href="tel:${x.phone}">${x.phone}</a>` : ''}</div></td><td>
      ${x.overdue ? h`<div class="flag">No order in ${x.days_since} days (usually every ${x.typical_gap})</div>` : ''}
      ${x.stopped.length ? h`<div class="flag">Stopped buying: ${x.stopped.map(s => s.name).join(', ')}</div>` : ''}
      ${x.past_due ? h`<div class="flag bad">${money(x.past_due)} past due</div>` : ''}</td><td class="right">${x.suggested_count ? h`<a class="btn" href="#/new-order?account=${x.id}&suggest=1">Suggested order (${x.suggested_count})</a>` : ''}</td></tr>`)}</tbody></table></div>` : h`<div class="card empty">Everyone is ordering as usual.</div>`}
    <h2>All accounts</h2><div class="tablewrap"><table><thead><tr><th>Customer</th><th>Last order</th><th class="hide-sm">Usually every</th><th class="num">Last 30 days</th><th class="hide-sm">12 weeks</th><th class="num">Owes</th></tr></thead><tbody>
      ${a.map(x => h`<tr class="click" data-id="${x.id}"><td><b>${x.name}</b></td><td class="nowrap ${x.overdue ? 'flag' : ''}">${x.last_order ? `${fmtDate(x.last_order)} (${x.days_since}d)` : 'Never'}</td><td class="hide-sm">${x.typical_gap ? x.typical_gap + ' days' : '—'}</td>
        <td class="num">${money(x.last30)} ${change(x.last30, x.prior30)}</td><td class="hide-sm">${spark(x.weeks)}</td><td class="num ${x.past_due ? 'flag bad' : ''}">${money(x.balance)}</td></tr>`)}</tbody></table></div>`;
  $$('tr.click', main).forEach(tr => tr.onclick = e => { if (!e.target.closest('a')) go('/accounts/' + tr.dataset.id); });
  $('#rep')?.addEventListener('change', e => go('/rep' + (e.target.value ? '?rep=' + e.target.value : '')));
});

// ---------- customers ----------
page(/^\/accounts$/, ['staff', 'admin'], async main => {
  const [accounts, reps] = await Promise.all([GET('/api/accounts'), GET('/api/reps')]);
  main.innerHTML = h`<div class="head"><div><h1>Customers</h1><p class="muted">${accounts.filter(a => a.active).length} active</p></div><div class="actions"><button class="primary" id="add">+ Add customer</button></div></div>
    <input class="search" id="s" placeholder="Search customers" style="margin-bottom:.8rem"><div class="tablewrap"><table><thead><tr><th>Customer</th><th class="hide-sm">Contact</th><th>Rep</th><th>Last order</th><th class="num">Owes</th></tr></thead><tbody id="list"></tbody></table></div>`;
  const draw = () => { const s = $('#s').value.toLowerCase(); $('#list').innerHTML = h`${accounts.filter(a => (a.name + ' ' + (a.code || '') + ' ' + (a.contact || '')).toLowerCase().includes(s)).map(a => h`<tr class="click" data-id="${a.id}"><td><b>${a.name}</b> <span class="muted">${a.code || ''}</span>${a.active ? '' : h` ${pill('void', 'On hold')}`}</td><td class="hide-sm">${a.contact || ''}<div class="muted small">${a.phone || ''}</div></td><td>${a.rep_name || '—'}</td><td class="nowrap">${a.last_order ? fmtDate(a.last_order) : '—'}</td><td class="num ${a.overdue_balance ? 'flag bad' : ''}">${money(a.balance)}</td></tr>`)}`; };
  $('#s').oninput = draw; draw();
  $('#list').onclick = e => { const tr = e.target.closest('tr'); if (tr) go('/accounts/' + tr.dataset.id); };
  $('#add').onclick = () => accountDialog(null, reps);
});
function accountDialog(a, reps) {
  a ||= { terms_days: 30, active: 1 };
  dialog(a.id ? 'Edit customer' : 'Add customer', h`<div class="grid2">${field('Business name', 'name', a.name, 'required')}${field('Account code', 'code', a.code)}
    ${field('Contact person', 'contact', a.contact)}${field('Phone', 'phone', a.phone, 'type="tel"')}${field('Email', 'email', a.email, 'type="email"')}
    <label class="f">Sales rep<select name="rep_id"><option value="">None</option>${reps.map(r => h`<option value="${r.id}" ${r.id === a.rep_id ? 'selected' : ''}>${r.name}</option>`)}</select></label>
    ${field('Payment terms (days)', 'terms_days', a.terms_days, 'type="number" min="0" max="365"')}${field('Credit limit ($, 0 = none)', 'credit_limit', dollars(a.credit_limit || 0), 'inputmode="decimal"')}
    <label class="f span2">Delivery address<textarea name="address" rows="2" style="min-height:3rem">${a.address || ''}</textarea></label>
    <label class="f span2">Texts/emails from (phone numbers and emails, comma separated)<input name="inbox_from" value="${a.inbox_from || ''}" placeholder="(555) 201-4410, orders@example.com"></label>
    <label class="f span2">Notes (office only)<textarea name="notes" rows="2" style="min-height:3rem">${a.notes || ''}</textarea></label>
    <label class="check"><input type="checkbox" name="active" ${a.active ? 'checked' : ''}> Active (uncheck to put on hold)</label></div>`,
  async v => { if (a.id) { await api('PUT', '/api/accounts/' + a.id, v); render(); } else { const r = await api('POST', '/api/accounts', v); go('/accounts/' + r.id); } toast('Saved'); }, { wide: true });
}

page(/^\/accounts\/(\d+)$/, ['rep', 'staff', 'admin'], async (main, [id]) => {
  const [d, orders, invoices, reps, products] = await Promise.all([GET('/api/accounts/' + id), GET('/api/orders?account_id=' + id + '&limit=15'), GET('/api/invoices?status=open&account_id=' + id), isStaff() ? GET('/api/reps') : [], GET('/api/products?account_id=' + id)]);
  const a = d.account, i = d.insights;
  main.innerHTML = h`<div class="head"><div><h1>${a.name} ${a.active ? '' : pill('void', 'On hold')}</h1><p class="muted">${raw([a.contact, a.phone && h`<a href="tel:${a.phone}">${a.phone}</a>`, a.email && h`<a href="mailto:${a.email}">${a.email}</a>`, a.rep_name && 'Rep: ' + a.rep_name, `Net ${a.terms_days}`].filter(Boolean).map(part).join(' · '))}</p></div>
      <div class="actions">${isStaff() ? h`<button id="edit">Edit</button>` : ''}<a class="btn primary" href="#/new-order?account=${a.id}">New order</a></div></div>
    ${a.notes && isInside() ? h`<div class="alert">${a.notes}</div>` : ''}
    <div class="cards">
      <div class="stat ${i.overdue ? 'warn' : ''}"><div class="n">${i.last_order ? i.days_since + 'd' : '—'}</div><div class="l">since last order${i.typical_gap ? ` · usually every ${i.typical_gap} days` : ''}</div></div>
      <div class="stat"><div class="n">${money(i.last30)}</div><div class="l">last 30 days ${change(i.last30, i.prior30)}</div></div>
      <div class="stat ${d.balance.total - d.balance.current ? 'bad' : ''}"><div class="n">${money(d.balance.total)}</div><div class="l">owed · ${money(d.balance.total - d.balance.current)} past due</div></div>
    </div>
    <div class="grid2"><div class="card"><b>Weekly sales</b>${bars(i.weeks.map(w => w.total), i.weeks.map(w => w.week))}</div>
      <div class="card"><div class="row"><b>Suggested order</b><span class="spacer"></span>${i.suggested.length ? h`<a class="btn primary" href="#/new-order?account=${a.id}&suggest=1">Start order with these</a>` : ''}</div>
        ${i.suggested.length ? h`<table style="margin-top:.5rem"><tbody>${i.suggested.slice(0, 8).map(s => h`<tr><td>${s.name}<div class="muted small">${s.reason}</div></td><td class="num">${qtyText(s.qty)} ${s.unit}</td></tr>`)}</tbody></table>` : h`<p class="muted">Nothing due yet, going by what they usually buy.</p>`}</div></div>
    ${i.stopped.length ? h`<h2>Stopped buying</h2><div class="tablewrap"><table><thead><tr><th>Product</th><th>Bought</th><th>Usually every</th><th>Last time</th></tr></thead><tbody>${i.stopped.map(s => h`<tr><td><b>${s.name}</b></td><td>${s.times} times</td><td>${s.every_days} days</td><td class="flag">${fmtDate(s.last)} (${s.days_since} days ago)</td></tr>`)}</tbody></table></div>` : ''}
    <h2>Recent orders</h2><div class="tablewrap">${orders.length ? h`<table><tbody>${orders.map(o => h`<tr class="click" data-o="${o.id}"><td><b>${o.number}</b></td><td>${fmtDate(o.delivery_date)}</td><td>${pill(o.status, STATUS_TEXT[o.status])}</td><td class="num">${money(o.total)}</td></tr>`)}</tbody></table>` : h`<div class="empty">No orders yet.</div>`}</div>
    <h2>Open invoices</h2><div class="tablewrap">${invoices.length ? invoiceTable(invoices) : h`<div class="empty">Nothing owed.</div>`}</div>
    <h2>Order guide</h2><p class="muted small">The items this customer sees first under “Usual items”. Items they buy regularly are added automatically after the ones listed here.</p>
    <div class="tablewrap"><table><tbody id="guide">${d.guide.map(g => h`<tr data-pid="${g.product_id}"><td>${g.name} <span class="muted small">${g.sku}</span></td><td class="num">${g.par ? 'usual qty ' + qtyText(g.par) : ''}</td><td class="right"><button class="link danger" data-rm>Remove</button></td></tr>`)}</tbody></table></div>
    <div class="row" style="margin-top:.5rem"><input class="search" id="gadd" list="plist" placeholder="Add to guide: type a name or SKU"><datalist id="plist">${products.map(p => h`<option value="${p.sku} — ${p.name}">`)}</datalist></div>
    ${isStaff() ? h`<h2>Special prices</h2><div class="tablewrap">${d.prices.length ? h`<table><thead><tr><th>Product</th><th class="num">List</th><th class="num">Their price</th><th></th></tr></thead><tbody>${d.prices.map(p => h`<tr data-pid="${p.product_id}"><td>${p.name} <span class="muted small">${p.sku}</span></td><td class="num muted">${money(p.list_price)}</td><td class="num"><b>${money(p.price)}</b></td><td class="right"><button class="link danger" data-unprice>Remove</button></td></tr>`)}</tbody></table>` : h`<div class="empty">Everything at list price.</div>`}</div>
      <div class="row" style="margin-top:.5rem"><input class="search" id="padd" list="plist" placeholder="Product"><input class="money" id="pprice" placeholder="Price" inputmode="decimal"><button id="psave">Set price</button></div>
      <h2>Logins</h2><div class="tablewrap">${d.users.length ? h`<table><tbody>${d.users.map(u => h`<tr><td>${u.name}</td><td>${u.email}</td><td>${u.active ? '' : pill('void', 'Off')}</td></tr>`)}</tbody></table>` : h`<div class="empty">Nobody at this customer can sign in yet.</div>`}</div>
      <div class="row" style="margin-top:.5rem"><button id="login">+ Give someone a login</button></div>` : ''}`;
  $$('[data-o]', main).forEach(tr => tr.onclick = () => go('/orders/' + tr.dataset.o));
  $$('[data-inv]', main).forEach(tr => tr.onclick = () => go('/invoices/' + tr.dataset.inv));
  $('#edit')?.addEventListener('click', () => accountDialog(a, reps));
  const findP = v => products.find(p => p.sku.toLowerCase() === v.split(' — ')[0].trim().toLowerCase());
  const saveGuide = tryIt(async items => { await api('PUT', `/api/accounts/${a.id}/guide`, { items }); render(); });
  const guideItems = () => d.guide.map(g => ({ product_id: g.product_id, par: g.par }));
  $('#gadd').onchange = e => { const p = findP(e.target.value); if (p) saveGuide([...guideItems(), { product_id: p.id }]); };
  $$('#guide [data-rm]', main).forEach(b => b.onclick = () => saveGuide(guideItems().filter(g => g.product_id !== +b.closest('tr').dataset.pid)));
  $('#psave')?.addEventListener('click', tryIt(async () => { const p = findP($('#padd').value); if (!p) throw new Error('Pick a product'); await api('PUT', `/api/accounts/${a.id}/prices`, { product_id: p.id, price: $('#pprice').value }); render(); }));
  $$('[data-unprice]', main).forEach(b => b.onclick = tryIt(async () => { await api('PUT', `/api/accounts/${a.id}/prices`, { product_id: +b.closest('tr').dataset.pid, price: null }); render(); }));
  $('#login')?.addEventListener('click', () => userDialog({ role: 'customer', account_id: a.id }, [a]));
});

// ---------- products ----------
page(/^\/products$/, ['staff', 'admin'], async main => {
  const products = await GET('/api/products?all=1');
  main.innerHTML = h`<div class="head"><div><h1>Products</h1><p class="muted">${products.filter(p => p.active).length} for sale</p></div>
      <div class="actions"><button id="import">Import CSV</button><button id="export">Export CSV</button><button class="primary" id="add">+ Add product</button></div></div>
    <input class="search" id="s" placeholder="Search products" style="margin-bottom:.8rem"><div class="tablewrap"><table><thead><tr><th>SKU</th><th>Name</th><th class="hide-sm">Category</th><th>Unit</th><th class="num">Price</th><th class="num hide-sm">Margin</th><th></th></tr></thead><tbody id="list"></tbody></table></div>`;
  const draw = () => { const s = $('#s').value.toLowerCase(); $('#list').innerHTML = h`${products.filter(p => (p.sku + ' ' + p.name + ' ' + (p.category || '') + ' ' + (p.aliases || '')).toLowerCase().includes(s)).map(p => h`<tr class="click" data-id="${p.id}"><td class="muted">${p.sku}</td><td><b>${p.name}</b><div class="muted small">${p.pack || ''}</div></td><td class="hide-sm">${p.category || ''}</td><td>${p.unit}</td><td class="num">${money(p.price)}</td><td class="num hide-sm muted">${p.price ? Math.round((p.price - p.cost) / p.price * 100) + '%' : ''}</td><td>${p.active ? '' : pill('void', 'Not for sale')} ${p.in_stock ? '' : pill('overdue', 'Out')}</td></tr>`)}`; };
  $('#s').oninput = draw; draw();
  $('#list').onclick = e => { const tr = e.target.closest('tr'); if (tr) productDialog(products.find(p => p.id === +tr.dataset.id)); };
  $('#add').onclick = () => productDialog(null);
  $('#export').onclick = () => download('/api/products/export.csv');
  $('#import').onclick = () => {
    const d = dialog('Import products', h`<p class="muted small">A CSV file with a header row. Needs <b>SKU</b> and <b>Name</b>; can also have Category, Unit, Pack, Price, Cost, In stock and Aliases. Rows with a SKU you already have update that product.</p><input type="file" accept=".csv,text/csv" name="file" required>`,
      async (_, dlg) => { const f = $('input[type=file]', dlg).files[0]; if (!f) throw new Error('Pick a file'); const r = await api('POST', '/api/products/import', { csv: await f.text() }); toast(`${r.added} added, ${r.updated} updated`); if (r.errors.length) alert('Some rows were skipped:\n' + r.errors.join('\n')); render(); }, { okText: 'Import' });
  };
});
function productDialog(p) {
  p ||= { unit: 'cs', active: 1, in_stock: 1, price: 0, cost: 0 };
  dialog(p.id ? 'Edit product' : 'Add product', h`<div class="grid2">${field('SKU', 'sku', p.sku, 'required')}${field('Name', 'name', p.name, 'required')}
    ${field('Category', 'category', p.category, 'list="cats"')}<datalist id="cats">${['Produce', 'Dairy', 'Meat', 'Seafood', 'Dry goods', 'Bakery', 'Frozen', 'Beverages', 'Paper'].map(c => h`<option>${c}</option>`)}</datalist>
    ${field('Pack size', 'pack', p.pack, 'placeholder="e.g. 4 x 1 gal"')}${field('Sold by (unit)', 'unit', p.unit, 'placeholder="cs, lb, ea, bag" required')}
    ${field('Price ($)', 'price', dollars(p.price), 'inputmode="decimal" required')}${field('Cost ($)', 'cost', dollars(p.cost), 'inputmode="decimal"')}
    <label class="f span2">Other names customers use (comma separated) — helps the inbox read orders<input name="aliases" value="${p.aliases || ''}"></label>
    <label class="check"><input type="checkbox" name="in_stock" ${p.in_stock ? 'checked' : ''}> In stock</label><label class="check"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}> For sale</label></div>`,
  async v => { await api(p.id ? 'PUT' : 'POST', '/api/products' + (p.id ? '/' + p.id : ''), v); toast('Saved'); render(); }, { wide: true });
}

// ---------- invoices ----------
const invoiceTable = list => h`<table><thead><tr><th>Invoice</th>${isInside() ? h`<th>Customer</th>` : ''}<th>Date</th><th>Due</th><th>Status</th><th class="num">Total</th><th class="num">Balance</th></tr></thead><tbody>
  ${list.map(i => h`<tr class="click" data-inv="${i.id}"><td><b>${i.number}</b></td>${isInside() ? h`<td>${i.account_name}</td>` : ''}<td class="nowrap">${fmtDate(i.issued)}</td><td class="nowrap">${fmtDate(i.due)}</td><td>${i.overdue ? pill('overdue', `${i.overdue} days late`) : pill(i.status, { open: 'Open', paid: 'Paid', void: 'Void' }[i.status])}</td><td class="num">${money(i.total)}</td><td class="num">${money(i.balance)}</td></tr>`)}</tbody></table>`;

page(/^\/invoices$/, ['customer', 'rep', 'staff', 'admin'], async (main, _, q) => {
  const st = q.get('status') ?? 'open';
  const [list, aging, payments] = await Promise.all([GET('/api/invoices' + (st ? '?status=' + st : '')), isInside() ? GET('/api/aging') : null, isInside() && st === 'payments' ? GET('/api/payments') : null]);
  const owed = list.reduce((s, i) => s + i.balance, 0);
  const tabs = [['open', 'Open'], ['overdue', 'Past due'], ['paid', 'Paid'], ['', 'All'], ...(isInside() ? [['aging', 'Who owes what'], ['payments', 'Payments']] : [])];
  main.innerHTML = h`<div class="head"><div><h1>Invoices</h1><p class="muted">${st === 'open' || st === 'overdue' ? `${list.length} invoices · ${money(owed)} owed` : ''}</p></div>
      <div class="actions">${isStaff() ? h`<button class="primary" id="pay">Record a payment</button>` : ''}</div></div>
    <div class="tabs">${tabs.map(([k, t]) => h`<a href="#/invoices?status=${k}" class="${st === k ? 'on' : ''}">${t}</a>`)}</div>
    <div class="tablewrap">${st === 'aging' ? h`<table><thead><tr><th>Customer</th><th class="num">Not due</th><th class="num">1–30 late</th><th class="num">31–60</th><th class="num">61–90</th><th class="num">90+</th><th class="num">Total</th></tr></thead><tbody>
        ${aging.map(b => h`<tr class="click" data-acct="${b.account_id}"><td><b>${b.account_name}</b></td>${['current', 'd30', 'd60', 'd90', 'over90'].map(k => h`<td class="num ${k !== 'current' && b[k] ? 'flag bad' : ''}">${b[k] ? money(b[k]) : '—'}</td>`)}<td class="num"><b>${money(b.total)}</b></td></tr>`)}</tbody>
        <tfoot><tr><td>Total</td>${['current', 'd30', 'd60', 'd90', 'over90', 'total'].map(k => h`<td class="num">${money(aging.reduce((s, b) => s + b[k], 0))}</td>`)}</tr></tfoot></table>`
      : st === 'payments' ? h`<table><thead><tr><th>Received</th><th>Customer</th><th>How</th><th>Reference</th><th>Invoice</th><th class="num">Amount</th>${isStaff() ? h`<th></th>` : ''}</tr></thead><tbody>${payments.map(p => h`<tr><td class="nowrap">${fmtDate(p.received_at)}</td><td>${p.account_name}</td><td>${p.method}</td><td>${p.ref || ''}<div class="muted small">${p.note || ''}</div></td><td>${p.invoice_number || 'On account'}</td><td class="num">${money(p.amount)}</td>${isStaff() ? h`<td><button class="link danger" data-delpay="${p.id}">Delete</button></td>` : ''}</tr>`)}</tbody></table>`
      : list.length ? invoiceTable(list) : h`<div class="empty">No invoices here.</div>`}</div>`;
  $$('[data-inv]', main).forEach(tr => tr.onclick = () => go('/invoices/' + tr.dataset.inv));
  $$('[data-acct]', main).forEach(tr => tr.onclick = () => go('/accounts/' + tr.dataset.acct));
  $$('[data-delpay]', main).forEach(b => b.onclick = tryIt(async () => { if (!confirm('Delete this payment? The invoice will show as owed again.')) return; await api('DELETE', '/api/payments/' + b.dataset.delpay); render(); }));
  $('#pay')?.addEventListener('click', () => paymentDialog());
});
async function paymentDialog(inv) {
  const accounts = await GET('/api/accounts');
  let open = inv ? [inv] : [];
  const d = dialog('Record a payment', h`<label class="f">Customer${accountSelect(accounts.filter(a => a.balance > 0 || a.id === inv?.account_id), inv?.account_id ?? null, !inv)}</label>
    <label class="f">Apply to<select name="invoice_id"><option value="">Oldest invoices first</option></select></label>
    <div class="grid2">${field('Amount ($)', 'amount', inv ? dollars(inv.balance) : '', 'inputmode="decimal" required')}<label class="f">How<select name="method"><option value="check">Check</option><option value="ach">Bank transfer (ACH)</option><option value="cash">Cash</option><option value="card">Card</option><option value="other">Other</option></select></label>
    ${field('Check # or reference', 'ref')}${field('Note', 'note')}</div>`,
  async v => { await api('POST', '/api/payments', v); toast('Payment recorded'); render(); });
  const sel = $('[name=invoice_id]', d);
  const fill = async acct => {
    if (!inv) open = acct ? await GET('/api/invoices?status=open&account_id=' + acct) : [];
    sel.innerHTML = h`<option value="">Oldest invoices first</option>${open.map(i => h`<option value="${i.id}" ${i.id === inv?.id ? 'selected' : ''}>${i.number} · due ${fmtDate(i.due)} · ${money(i.balance)} owed</option>`)}`;
  };
  $('[name=account_id]', d).onchange = e => fill(e.target.value);
  fill(inv?.account_id);
}

page(/^\/invoices\/(\d+)$/, ['customer', 'rep', 'staff', 'admin'], async (main, [id], q) => {
  const i = await GET('/api/invoices/' + id);
  main.innerHTML = h`<div class="head noprint"><div><h1>Invoice ${i.number} ${i.overdue ? pill('overdue', `${i.overdue} days late`) : pill(i.status, { open: 'Open', paid: 'Paid', void: 'Void' }[i.status])}</h1>${isInside() ? h`<p><a href="#/accounts/${i.account_id}">${i.account_name}</a>${i.order_id ? h` · <a href="#/orders/${i.order_id}">Order ${i.order_number}</a>` : ''}</p>` : ''}</div>
      <div class="actions">${me.stripe && i.status === 'open' && i.balance > 0 ? h`<button class="primary" id="card">Pay ${money(i.balance)} by card</button>` : ''}
        ${isStaff() && i.status === 'open' ? h`<button class="primary" id="pay">Record payment</button><button class="danger" id="void">Void</button>` : ''}<button id="print">Print</button></div></div>
    ${q.get('paid') ? h`<div class="alert ok noprint">Thank you! Your payment is being processed and will show here shortly.</div>` : ''}
    <div class="doc"><div class="dochead"><div><h2 style="margin-top:0">${i.from.name}</h2><div class="addr muted">${i.from.address || ''}</div><div class="muted">${[i.from.phone, i.from.email].filter(Boolean).join(' · ')}</div></div>
      <div class="right"><h2 style="margin-top:0">INVOICE</h2><div><b>${i.number}</b></div><div>Date: ${fmtDate(i.issued)}</div><div>Due: ${fmtDate(i.due)}</div>${i.order?.po ? h`<div>PO: ${i.order.po}</div>` : ''}</div></div>
      <p><b>Bill to:</b><br>${i.account.name}${i.account.code ? ` (${i.account.code})` : ''}<span class="addr">${i.account.address ? '\n' + i.account.address : ''}</span></p>
      <table><thead><tr><th>Item</th><th class="num">Qty</th><th>Unit</th><th class="num">Price</th><th class="num">Amount</th></tr></thead><tbody>
      ${i.lines.map(l => h`<tr><td>${l.description}${l.sku ? h`<div class="muted small">${l.sku}</div>` : ''}</td><td class="num">${qtyText(l.qty)}</td><td>${l.unit || ''}</td><td class="num">${money(l.unit_price)}</td><td class="num">${money(Math.round(l.qty * l.unit_price))}</td></tr>`)}</tbody>
      <tfoot><tr><td colspan="4">Total</td><td class="num">${money(i.total)}</td></tr>${i.payments.map(p => h`<tr><td colspan="4" style="font-weight:400">Payment ${fmtDate(p.received_at)} · ${p.method}${p.ref ? ' ' + p.ref : ''}</td><td class="num" style="font-weight:400">−${money(p.amount)}</td></tr>`)}
      <tr><td colspan="4">Balance due</td><td class="num">${money(i.balance)}</td></tr></tfoot></table>
      <p class="muted small" style="margin-top:1.5rem">Terms: net ${i.account.terms_days} days.${i.from.remit ? ' ' + i.from.remit : ''}</p></div>`;
  $('#print').onclick = () => print();
  $('#pay')?.addEventListener('click', () => paymentDialog(i));
  $('#void')?.addEventListener('click', tryIt(async () => { if (!confirm('Void this invoice? The order goes back to confirmed.')) return; await api('POST', `/api/invoices/${i.id}/void`); render(); }));
  $('#card')?.addEventListener('click', tryIt(async () => { const r = await api('POST', `/api/invoices/${i.id}/pay`); location.href = r.url; }));
});

// ---------- logins ----------
page(/^\/people$/, ['staff', 'admin'], async main => {
  const [users, accounts] = await Promise.all([GET('/api/users'), GET('/api/accounts')]);
  const ROLE = { admin: 'Admin', staff: 'Office', rep: 'Sales rep', customer: 'Customer' };
  main.innerHTML = h`<div class="head"><div><h1>Logins</h1><p class="muted">${me.user.role === 'admin' ? 'Everyone who can sign in.' : 'Customer logins. An admin manages office and rep logins.'}</p></div><div class="actions"><button class="primary" id="add">+ Add login</button></div></div>
    <div class="tablewrap"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Customer</th><th></th></tr></thead><tbody>${users.map(u => h`<tr class="click" data-id="${u.id}"><td><b>${u.name}</b></td><td>${u.email}</td><td>${ROLE[u.role]}</td><td>${u.account_name || ''}</td><td>${u.active ? '' : pill('void', 'Off')}</td></tr>`)}</tbody></table></div>`;
  $('#add').onclick = () => userDialog({ role: 'customer' }, accounts);
  $$('tr.click', main).forEach(tr => tr.onclick = () => editUserDialog(users.find(u => u.id === +tr.dataset.id)));
});
function showPassword(email, pw) { dialog('Login ready', h`<p>Send these to them. They can change the password after signing in.</p><div class="card"><div>Address: <b>${location.origin}</b></div><div>Email: <b>${email}</b></div><div>Password: <b style="font-family:monospace;font-size:1.1rem">${pw}</b></div></div>`, () => true, { okText: 'Done' }); }
function userDialog(u, accounts) {
  const admin = me.user.role === 'admin';
  const d = dialog('Add login', h`<div class="grid2">${field('Name', 'name', '', 'required')}${field('Email', 'email', '', 'type="email" required')}
    <label class="f">Role<select name="role">${(admin ? ['customer', 'rep', 'staff', 'admin'] : ['customer']).map(r => h`<option value="${r}" ${r === u.role ? 'selected' : ''}>${{ customer: 'Customer (orders for one business)', rep: 'Sales rep', staff: 'Office staff', admin: 'Admin (everything, incl. settings)' }[r]}</option>`)}</select></label>
    <label class="f" id="acctwrap">Customer${accountSelect(accounts, u.account_id ?? null, false)}</label>
    ${field('Password (leave empty to make one up)', 'password', '', 'type="text" minlength="8" autocomplete="off"')}</div>`,
  async v => { if (v.role !== 'customer') delete v.account_id; const r = await api('POST', '/api/users', v); if (r.password) showPassword(v.email, r.password); else toast('Login added'); render(); });
  const role = $('[name=role]', d); const sync = () => $('#acctwrap', d).style.display = role.value === 'customer' ? '' : 'none'; role.onchange = sync; sync();
}
function editUserDialog(u) {
  const admin = me.user.role === 'admin';
  const d = dialog('Edit login', h`<div class="grid2">${field('Name', 'name', u.name, 'required')}${field('Email', 'email', u.email, 'type="email" required')}
    ${admin && u.role !== 'customer' ? h`<label class="f">Role<select name="role">${['rep', 'staff', 'admin'].map(r => h`<option value="${r}" ${r === u.role ? 'selected' : ''}>${{ rep: 'Sales rep', staff: 'Office staff', admin: 'Admin' }[r]}</option>`)}</select></label>` : ''}
    <label class="check"><input type="checkbox" name="active" ${u.active ? 'checked' : ''}> Can sign in</label></div>
    <button type="button" id="reset">Make a new password</button>`,
  async v => { await api('PUT', '/api/users/' + u.id, v); toast('Saved'); render(); });
  $('#reset', d).onclick = tryIt(async () => { if (!confirm(`Make a new password for ${u.name}? Their old one stops working.`)) return; const r = await api('PUT', '/api/users/' + u.id, { reset_password: true }); d.close(); showPassword(u.email, r.password); });
}

// ---------- settings ----------
page(/^\/settings$/, ['admin'], async main => {
  const s = await GET('/api/settings');
  const base = location.origin;
  const days = s.delivery_days.split(',').filter(Boolean).map(Number);
  main.innerHTML = h`<div class="head"><div><h1>Settings</h1></div></div>
    <form id="f"><div class="card"><h2 style="margin-top:0">Your business</h2><div class="grid2">${field('Company name', 'company_name', s.company_name)}${field('Phone', 'company_phone', s.company_phone)}${field('Email', 'company_email', s.company_email)}
      <label class="f">Address (shown on invoices)<textarea name="company_address" rows="2" style="min-height:3rem">${s.company_address}</textarea></label>
      <label class="f span2">Payment note on invoices<input name="remit_note" value="${s.remit_note}" placeholder="Make checks payable to …"></label></div></div>
    <div class="card"><h2 style="margin-top:0">Ordering</h2><div class="grid3">
      <div class="f"><span class="muted small">Delivery days</span><div class="row">${DAY.map((d, i) => h`<label class="check"><input type="checkbox" data-day="${i}" ${days.includes(i) ? 'checked' : ''}> ${d}</label>`)}</div></div>
      ${field('Order cutoff for next-day delivery', 'cutoff', s.cutoff, 'type="time"')}${field('Minimum online order ($, 0 = none)', 'min_order', dollars(Number(s.min_order) || 0), 'inputmode="decimal"')}</div></div>
    <div class="card"><h2 style="margin-top:0">Order inbox</h2>
      <p>${s.ai_ready ? h`<span class="pill ok">AI reading is on</span> Texts, emails and photos are read with Claude.` : h`<span class="pill">AI reading is off</span> Typed orders are read with the simple reader; photos need AI. To turn AI on, set <code>ANTHROPIC_API_KEY</code> on the server and restart it.`}</p>
      ${s.ai_ready ? h`<div class="grid2">${field('AI model (leave empty to use the newest Opus model)', 'ai_model', s.ai_model, s.ai_model_env ? 'disabled placeholder="Set by AI_MODEL on the server"' : '')}<label class="check"><input type="checkbox" name="ai_off" ${s.ai_off ? 'checked' : ''}> Pause AI reading (use the simple reader)</label></div>` : ''}
      <h3>Text messages</h3><p class="muted small">With Twilio (or any SMS service that can call a webhook), set the number's “A message comes in” webhook to POST:</p><div class="original">${base}/api/hooks/sms?key=${s.inbox_key}</div>
      ${s.twilio_media ? '' : h`<p class="muted small">To read photos sent by text, also set <code>TWILIO_ACCOUNT_SID</code> and <code>TWILIO_AUTH_TOKEN</code> on the server.</p>`}
      ${field('Automatic reply to texts (optional)', 'sms_reply', s.sms_reply, 'placeholder="Got it, thanks! We\'ll confirm your order shortly."')}
      <h3>Email</h3><p class="muted small">Set up an order address with an inbound-email service (Mailgun Routes, SendGrid Inbound Parse, Postmark…) and have it POST each email to:</p><div class="original">${base}/api/hooks/email?key=${s.inbox_key}</div>
      <p class="row"><button type="button" id="newkey" class="danger">Make a new secret key</button><span class="muted small">Do this if the addresses above leak. Update your SMS and email services afterwards.</span></p></div>
    <div class="card"><h2 style="margin-top:0">Card payments</h2>${s.stripe ? h`<p><span class="pill ok">On</span> Customers can pay invoices by card with Stripe.${s.stripe_webhook ? '' : h` <span class="flag bad">STRIPE_WEBHOOK_SECRET is not set, so payments won't be recorded automatically.</span>`}</p><p class="muted small">Stripe webhook address (event: checkout.session.completed): <code>${base}/api/hooks/stripe</code></p>` : h`<p class="muted">Off. To let customers pay invoices by card, set <code>STRIPE_SECRET_KEY</code> and <code>STRIPE_WEBHOOK_SECRET</code> on the server.</p>`}</div>
    <div class="card"><h2 style="margin-top:0">Backup</h2><p class="muted">Download a copy of everything (customers, orders, invoices, logins). Keep it somewhere safe; it holds password hashes and customer details.</p><a class="btn" href="/api/backup">Download backup</a></div>
    <div class="row end" style="margin-top:1rem"><button class="primary big">Save settings</button></div></form>`;
  $('#f').onsubmit = tryIt(async e => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target));
    v.delivery_days = $$('[data-day]', main).filter(c => c.checked).map(c => c.dataset.day).join(',');
    if ($('[name=ai_off]', main)) v.ai_off = $('[name=ai_off]', main).checked;
    await api('PUT', '/api/settings', v); me = null; toast('Settings saved'); render();
  });
  $('#newkey').onclick = tryIt(async () => { if (!confirm('Make a new key? Texts and emails stop arriving until you update the addresses in your SMS and email services.')) return; await api('PUT', '/api/settings', { new_inbox_key: true }); render(); });
});

render();
