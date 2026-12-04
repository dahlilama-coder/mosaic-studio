import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { openDb } from '../db.js';
import { createApp } from '../app.js';
import { seed } from '../seed.js';

let server, base, db;
const env = { STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_test' };
const stripeCalls = [];
const fakeFetch = async (url, opts) => {
  stripeCalls.push({ url, body: String(opts.body) });
  return new Response(JSON.stringify({ id: 'cs_1', url: 'https://checkout.stripe.test/cs_1' }), { status: 200, headers: { 'content-type': 'application/json' } });
};

before(async () => {
  db = openDb(':memory:');
  server = http.createServer(createApp({ db, env, fetchImpl: fakeFetch }));
  await new Promise(r => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
});
after(() => server.close());

function client() {
  let cookie = '';
  const call = async (method, path, body, headers = {}) => {
    const r = await fetch(base + path, { method, headers: { 'X-Requested-With': 'mosaic', ...(cookie && { cookie }), ...(body && { 'content-type': 'application/json' }), ...headers }, body: body ? JSON.stringify(body) : undefined });
    const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, data: ct.includes('json') ? await r.json() : await r.text(), headers: r.headers };
  };
  return { call, get: p => call('GET', p), post: (p, b) => call('POST', p, b || {}), put: (p, b) => call('PUT', p, b) };
}
const ok = r => { assert.ok(r.status < 300, `${r.status} ${JSON.stringify(r.data)}`); return r.data; };

const admin = client(), cust = client(), rep = client(), other = client(), anon = client();

test('first-run setup creates the admin, once', async () => {
  assert.equal((await anon.get('/api/me')).data.setup, true);
  ok(await admin.post('/api/setup', { company: 'Valley Foods', name: 'Ann', email: 'ann@valley.test', password: 'longpassword' }));
  const me = ok(await admin.get('/api/me'));
  assert.equal(me.user.role, 'admin'); assert.equal(me.company, 'Valley Foods'); assert.equal(me.setup, false);
  assert.equal((await anon.post('/api/setup', { name: 'X', email: 'x@x.test', password: 'longpassword' })).status, 403);
});

test('demo data loads', () => { const r = seed(db); assert.ok(r.orders > 40); });

test('sign in, wrong password, and lockout', async () => {
  assert.equal((await cust.post('/api/login', { email: 'orders@harborstreetgrill.example', password: 'nope' })).status, 401);
  ok(await cust.post('/api/login', { email: 'ORDERS@harborstreetgrill.example', password: 'demo1234' }));
  ok(await rep.post('/api/login', { email: 'rep@example.com', password: 'demo1234' }));
  ok(await other.post('/api/login', { email: 'luis@casaverde.example', password: 'demo1234' }));
  const bad = client();
  for (let i = 0; i < 8; i++) await bad.post('/api/login', { email: 'rep2@example.com', password: 'wrong' });
  assert.equal((await bad.post('/api/login', { email: 'rep2@example.com', password: 'demo1234' })).status, 429);
});

test('requests without the app header or from another site are refused', async () => {
  const r = await fetch(base + '/api/logout', { method: 'POST' });
  assert.equal(r.status, 403);
  const r2 = await cust.call('POST', '/api/orders', { lines: [] }, { origin: 'https://evil.test' });
  assert.equal(r2.status, 403);
});

test('customers see their own prices and only their own data', async () => {
  const me = ok(await cust.get('/api/me'));
  const products = ok(await cust.get('/api/products'));
  const romaine = products.find(p => p.sku === 'PR101');
  assert.equal(romaine.special, true); assert.equal(romaine.price, Math.round(3450 * 0.95));
  assert.equal(romaine.cost, undefined, 'customers never see cost');
  const theirs = ok(await other.get('/api/orders'));
  const mine = ok(await cust.get('/api/orders'));
  assert.ok(mine.every(o => o.account_id === me.user.account_id));
  assert.equal((await cust.get('/api/orders/' + theirs[0].id)).status, 404);
  assert.equal((await cust.get('/api/accounts')).status, 403);
  assert.equal((await cust.get('/api/inbox')).status, 403);
  const guide = ok(await cust.get('/api/guide'));
  assert.ok(guide.length >= 6 && guide[0].pinned);
});

test('a customer places, changes and cancels an order', async () => {
  const me = ok(await cust.get('/api/me'));
  const products = ok(await cust.get('/api/products'));
  const p = sku => products.find(x => x.sku === sku);
  assert.equal((await cust.post('/api/orders', { delivery_date: '2000-01-01', lines: [{ product_id: p('PR101').id, qty: 1 }] })).status, 400, 'no deliveries in the past');
  assert.equal((await cust.post('/api/orders', { lines: [{ product_id: p('PR101').id, qty: 1, unit_price: 1 }] })).data.total, p('PR101').price, 'customers cannot set prices');
  const o = ok(await cust.post('/api/orders', { delivery_date: me.next_delivery, po: 'A-1', lines: [{ product_id: p('PR101').id, qty: 2 }, { product_id: p('FZ601').id, qty: 3 }] }));
  assert.equal(o.total, 2 * p('PR101').price + 3 * p('FZ601').price);
  assert.equal(o.status, 'submitted'); assert.equal(o.source, 'web'); assert.match(o.number, /^SO-\d+$/);
  ok(await cust.put('/api/orders/' + o.id, { lines: [{ product_id: p('PR101').id, qty: 1 }] }));
  assert.equal(ok(await cust.get('/api/orders/' + o.id)).total, p('PR101').price);
  ok(await cust.post(`/api/orders/${o.id}/status`, { status: 'cancelled' }));
  assert.equal((await cust.post(`/api/orders/${o.id}/status`, { status: 'submitted' })).status, 400);
});

test('minimum order and accounts on hold', async () => {
  ok(await admin.put('/api/settings', { min_order: '500' }));
  const products = ok(await cust.get('/api/products'));
  const r = await cust.post('/api/orders', { lines: [{ product_id: products[0].id, qty: 1 }] });
  assert.equal(r.status, 400); assert.match(r.data.error, /minimum/);
  ok(await admin.put('/api/settings', { min_order: '0' }));
});

test('office confirms, delivers and invoices; payments settle oldest first', async () => {
  const me = ok(await cust.get('/api/me'));
  const products = ok(await cust.get('/api/products'));
  const o = ok(await cust.post('/api/orders', { lines: [{ product_id: products.find(x => x.sku === 'MT301').id, qty: 1 }] }));
  assert.equal((await cust.post(`/api/orders/${o.id}/status`, { status: 'confirmed' })).status, 400, 'customers cannot confirm');
  ok(await admin.post(`/api/orders/${o.id}/status`, { status: 'confirmed' }));
  assert.equal((await cust.put('/api/orders/' + o.id, { lines: [] })).status, 400, 'too late for the customer to change it');
  // Office can change price and add a non-catalog line.
  ok(await admin.put('/api/orders/' + o.id, { lines: [{ product_id: products.find(x => x.sku === 'MT301').id, qty: 1, unit_price: '120.00' }, { description: 'Delivery fee', qty: 1, unit_price: '15' }] }));
  const d = ok(await admin.post(`/api/orders/${o.id}/status`, { status: 'delivered' }));
  assert.ok(d.new_invoice_id); assert.equal(d.invoice_number, 'INV-' + (1000 + d.new_invoice_id));
  const inv = ok(await cust.get('/api/invoices/' + d.new_invoice_id));
  assert.equal(inv.total, 13500); assert.equal(inv.balance, 13500); assert.equal(inv.lines.length, 2);
  const acct = me.user.account_id;
  const before = ok(await admin.get('/api/invoices?status=open&account_id=' + acct));
  const owed = before.reduce((s, i) => s + i.balance, 0);
  // Pay everything owed plus $10: all invoices close and $10 stays as credit.
  ok(await admin.post('/api/payments', { account_id: acct, amount: ((owed + 1000) / 100).toFixed(2), method: 'check', ref: '5521' }));
  assert.equal(ok(await admin.get('/api/invoices?status=open&account_id=' + acct)).length, 0);
  const pays = ok(await admin.get('/api/payments?account_id=' + acct)).filter(p => p.ref === '5521');
  assert.equal(pays.reduce((s, p) => s + p.amount, 0), owed + 1000);
  assert.equal(pays.filter(p => !p.invoice_id).length, 1);
  assert.equal((await admin.post(`/api/invoices/${d.new_invoice_id}/void`)).status, 400, 'cannot void a paid invoice');
  // Deleting the payment reopens the invoice.
  const p = pays.find(p => p.invoice_id === d.new_invoice_id);
  ok(await admin.call('DELETE', '/api/payments/' + p.id));
  assert.equal(ok(await admin.get('/api/invoices/' + d.new_invoice_id)).status, 'open');
});

test('aging buckets add up', async () => {
  const aging = ok(await admin.get('/api/aging'));
  for (const b of aging) assert.equal(b.current + b.d30 + b.d60 + b.d90 + b.over90, b.total);
  assert.ok(aging.some(b => b.account_name.startsWith('Casa') && b.total - b.current > 0), 'the late payer shows past due');
});

test('sales reps see their own accounts, who to call, and suggested orders', async () => {
  const d = ok(await rep.get('/api/rep'));
  assert.deepEqual(d.accounts.map(a => a.name).sort(), ['Casa Verde Taqueria', 'Harbor Street Grill', 'Little Oak Café']);
  const casa = d.accounts.find(a => a.name.startsWith('Casa'));
  assert.equal(casa.overdue, true, 'Casa Verde has gone quiet');
  const harbor = d.accounts.find(a => a.name.startsWith('Harbor'));
  assert.ok(harbor.stopped.some(s => s.sku === 'DY204'), 'Harbor stopped buying eggs');
  const oak = d.accounts.find(a => a.name.startsWith('Little'));
  assert.ok(oak.stopped.some(s => s.sku === 'PR108'), 'Little Oak stopped buying lemons');
  assert.equal(d.weeks.length, 12);
  const nonna = ok(await admin.get('/api/accounts')).find(a => a.name.startsWith('Nonna'));
  assert.equal((await rep.get('/api/accounts/' + nonna.id)).status, 404, "another rep's account");
  const acc = ok(await rep.get('/api/accounts/' + casa.id));
  assert.ok(acc.insights.suggested.length > 0);
  // Reps can order for their accounts, including drafts.
  const o = ok(await rep.post('/api/orders', { account_id: casa.id, status: 'draft', lines: acc.insights.suggested.map(s => ({ product_id: s.product_id, qty: s.qty })) }));
  assert.equal(o.status, 'draft'); assert.equal(o.source, 'rep');
  assert.equal((await rep.post('/api/orders', { account_id: nonna.id, lines: [{ product_id: 1, qty: 1 }] })).status, 404);
  assert.equal((await rep.post('/api/products', { sku: 'X', name: 'X' })).status, 403);
});

test('order inbox: rule-based reading, matching the sender, creating the order, learning names', async () => {
  const list = ok(await admin.get('/api/inbox'));
  assert.equal(list.length, 2);
  const text = list.find(m => m.channel === 'text');
  assert.equal(text.account_name, 'Little Oak Café');
  const m = ok(await admin.post(`/api/inbox/${text.id}/read`, {}));
  assert.equal(m.parsed_by, 'rules');
  const skus = m.parsed.lines.map(l => l.sku);
  assert.deepEqual(skus, ['DY201', 'DY202', 'DY204', 'BK502', 'PR103']);
  assert.deepEqual(m.parsed.lines.map(l => l.qty), [2, 1, 1, 3, 1]);
  assert.ok(m.parsed.delivery_date);
  const lines = m.parsed.lines.map(l => ({ product_id: l.product_id, qty: l.qty, raw_text: l.text }));
  lines[3].raw_text = '3 sourdough loafs';
  const o = ok(await admin.post(`/api/inbox/${text.id}/order`, { lines, delivery_date: m.parsed.delivery_date, remember: true }));
  assert.equal(o.source, 'inbox'); assert.equal(o.account_name, 'Little Oak Café');
  assert.equal((await admin.post(`/api/inbox/${text.id}/order`, { lines })).status, 400, 'only once');
  const bread = ok(await admin.get('/api/products?all=1')).find(p => p.sku === 'BK502');
  assert.match(bread.aliases, /sourdough loafs/);
  // The email is from an unknown address: it needs an account picked.
  const email = list.find(m => m.channel === 'email');
  const e = ok(await admin.post(`/api/inbox/${email.id}/read`, {}));
  assert.equal(e.account_name, 'Westside Market Deli', 'matched by the business name in the signature');
  assert.deepEqual(e.parsed.lines.map(l => l.sku), ['DY207', 'BK502', 'PP702', 'PR104']);
  assert.equal(e.parsed.po, '4471');
  ok(await admin.put('/api/inbox/' + email.id, { account_id: null }));
  assert.equal((await admin.post(`/api/inbox/${email.id}/order`, { lines: [{ product_id: 1, qty: 1 }] })).status, 400, 'needs a customer');
});

test('webhooks need the secret key; texts and emails land in the inbox', async () => {
  const key = ok(await admin.get('/api/settings')).inbox_key;
  const sms = (k, form) => fetch(`${base}/api/hooks/sms?key=${k}`, { method: 'POST', body: new URLSearchParams(form) });
  assert.equal((await sms('wrong', { From: '+15552015560', Body: 'x' })).status, 403);
  ok(await admin.put('/api/settings', { sms_reply: 'Thanks & see you <soon>' }));
  const r = await sms(key, { From: '+1 555 201 5560', Body: '3 sourdough\n2 cs sliced cheddar' });
  assert.equal(r.status, 200);
  assert.match(await r.text(), /<Message>Thanks &amp; see you &lt;soon&gt;<\/Message>/);
  const fd = new FormData();
  fd.set('sender', 'tony@nonna.test'); fd.set('subject', 'order'); fd.set('body-plain', '3 cs mozz\n2 crushed tomatoes');
  fd.set('attachment-1', new Blob([Buffer.from('89504e470d0a1a0a', 'hex')], { type: 'image/png' }), 'order.png');
  const er = await fetch(`${base}/api/hooks/email?key=${key}`, { method: 'POST', body: fd });
  assert.equal(er.status, 200);
  const list = ok(await admin.get('/api/inbox'));
  const t = list.find(m => m.channel === 'text' && m.from_addr === '+1 555 201 5560');
  assert.equal(t.account_name, 'Westside Market Deli', 'matched by phone number');
  const em = ok(await admin.get('/api/inbox/' + list.find(m => m.channel === 'email' && m.from_addr === 'tony@nonna.test').id));
  assert.equal(em.has_image, true);
  assert.deepEqual(em.parsed.lines.map(l => l.sku), ['DY205', 'DG405']);
  // Reps only see messages from their accounts.
  const rl = ok(await rep.get('/api/inbox?status=all'));
  assert.ok(rl.every(m => ['Harbor Street Grill', 'Casa Verde Taqueria', 'Little Oak Café'].includes(m.account_name)));
});

test('pasting an order and a photo without AI', async () => {
  const m = ok(await admin.post('/api/inbox', { text: 'fries x 4, 2 bags onions, 1/2 case limes, ketchup', account_id: 1 }));
  assert.deepEqual(m.parsed.lines.map(l => [l.sku, l.qty]), [['FZ601', 4], ['PR105', 2], ['PR109', 0.5]]);
  assert.match(m.parsed.notes, /ketchup/, 'words that match nothing go to the notes for a person to read');
  const png = 'data:image/png;base64,' + Buffer.from('89504e470d0a1a0a', 'hex').toString('base64');
  const p = ok(await admin.post('/api/inbox', { image: png }));
  assert.equal(p.parsed.lines.length, 0); assert.match(p.error, /AI/);
  assert.equal((await admin.post('/api/inbox', { image: 'data:text/html;base64,PGI+' })).status, 400);
});

test('pick list totals and CSV export', async () => {
  const today = ok(await admin.get('/api/me')).next_delivery;
  const pl = ok(await admin.get('/api/picklist?date=' + today));
  const sum = pl.orders.flatMap(o => o.lines).reduce((s, l) => s + l.qty, 0);
  assert.equal(pl.items.reduce((s, i) => s + i.qty, 0), sum);
  const csv = await admin.get('/api/orders/export.csv?date=' + today);
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.match(csv.data, /^﻿?Order,Delivery date/);
});

test('products: CSV import adds and updates, and guards against formula injection on export', async () => {
  const r = ok(await admin.post('/api/products/import', { csv: 'Item Number,Description,Price,UOM,In Stock\nPR101,Romaine hearts,35.00,cs,yes\nNEW1,"=HYPERLINK(""x"")",4.5,ea,no\n,missing sku,1,ea,yes\n' }));
  assert.equal(r.added, 1); assert.equal(r.updated, 1); assert.equal(r.errors.length, 1);
  const all = ok(await admin.get('/api/products?all=1'));
  assert.equal(all.find(p => p.sku === 'PR101').price, 3500);
  assert.equal(all.find(p => p.sku === 'NEW1').in_stock, 0);
  const csv = (await admin.get('/api/products/export.csv')).data;
  assert.match(csv, /"'=HYPERLINK\(""x""\)"/);
});

test('card payments through Stripe', async () => {
  const open = ok(await other.get('/api/invoices?status=open'));
  const inv = open[0];
  const r = ok(await other.post(`/api/invoices/${inv.id}/pay`));
  assert.equal(r.url, 'https://checkout.stripe.test/cs_1');
  assert.match(stripeCalls.at(-1).body, new RegExp(`unit_amount%5D=${inv.balance}`));
  const ev = JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: 'cs_1', payment_intent: 'pi_1', payment_status: 'paid', amount_total: inv.balance, metadata: { invoice_id: String(inv.id), account_id: String(inv.account_id) } } } });
  const t = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac('sha256', env.STRIPE_WEBHOOK_SECRET).update(`${t}.${ev}`).digest('hex');
  const hook = s => fetch(base + '/api/hooks/stripe', { method: 'POST', headers: { 'stripe-signature': s, 'content-type': 'application/json' }, body: ev });
  assert.equal((await hook(`t=${t},v1=${'0'.repeat(64)}`)).status, 400);
  assert.equal((await hook(`t=${t},v1=${sig}`)).status, 200);
  assert.equal((await hook(`t=${t},v1=${sig}`)).status, 200, 'a repeated event is harmless');
  assert.equal(ok(await other.get('/api/invoices/' + inv.id)).status, 'paid');
  assert.equal(ok(await admin.get('/api/payments')).filter(p => p.ref === 'pi_1').length, 1);
});

test('logins: staff add customers, only admins add staff, people get turned off', async () => {
  const office = client();
  ok(await office.post('/api/login', { email: 'office@example.com', password: 'demo1234' }));
  assert.equal((await office.post('/api/users', { role: 'staff', name: 'X', email: 'x@x.test' })).status, 403);
  const u = ok(await office.post('/api/users', { role: 'customer', name: 'Chef', email: 'chef@nonna.test', account_id: 4 }));
  assert.ok(u.password.length >= 8);
  const chef = client();
  ok(await chef.post('/api/login', { email: 'chef@nonna.test', password: u.password }));
  ok(await office.put('/api/users/' + u.id, { active: false }));
  assert.equal((await chef.get('/api/orders')).status, 401, 'turning a login off ends its sessions');
  assert.equal((await admin.put('/api/users/1', { active: false })).status, 400, "can't lock yourself out");
  assert.equal((await office.get('/api/settings')).status, 403);
});

test('admins can download a backup that opens as a database', async () => {
  const r = await admin.get('/api/backup');
  assert.equal(r.status, 200);
  assert.ok(r.data.startsWith('SQLite format 3'));
  assert.match(r.headers.get('content-disposition'), /wholesale-backup-/);
  assert.equal((await rep.get('/api/backup')).status, 403);
  const buf = Buffer.from(await (await fetch(base + '/api/backup', { headers: { cookie: '' } })).arrayBuffer());
  assert.ok(buf.length < 200, 'not without signing in');
});

test('static files and security headers', async () => {
  const r = await fetch(base + '/');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
  const rawGet = p => new Promise(res => http.get({ host: 'localhost', port: server.address().port, path: p }, r => { r.resume(); res(r.statusCode); }));
  for (const p of ['/%2e%2e/db.js', '/..%2fdb.js', '/..%5cdb.js', '/../package.json']) assert.equal(await rawGet(p), 404, p);
  assert.equal(await rawGet('/app.js'), 200);
});
