// Mosaic Wholesale: the web server's request handling. server.js starts it; the tests drive it directly.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { orderNo, invoiceNo } from './db.js';
import { parseOrder } from './parse.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(here, 'public');
const SESSION_DAYS = 30;
const MAX_BODY = 15 * 1024 * 1024;
const STAFF = ['admin', 'staff'];
const INSIDE = ['admin', 'staff', 'rep'];
const ALL = ['admin', 'staff', 'rep', 'customer'];

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const fail = (status, message) => { throw new HttpError(status, message); };

// ---------- small utilities ----------

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(pw, salt, 32, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}
export function checkPassword(pw, stored) {
  const [kind, salt, key] = String(stored).split('$');
  if (kind !== 'scrypt' || !salt || !key) return false;
  const got = crypto.scryptSync(String(pw), Buffer.from(salt, 'hex'), 32, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(got, Buffer.from(key, 'hex'));
}
const isoDate = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return isoDate(d); };
const daysBetween = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000);
const cents = v => { const n = Math.round(Number(String(v ?? '').replace(/[$,\s]/g, '')) * 100); return Number.isFinite(n) ? n : null; };
const str = (v, max = 500) => v == null ? null : String(v).trim().slice(0, max) || null;
const int = v => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : null; };
const validDate = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(new Date(v + 'T12:00:00')) ? v : null;

function csvCell(v) { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? '"' + (/^[=+\-@]/.test(s) ? "'" : '') + s.replace(/"/g, '""') + '"' : s; }
export function toCsv(rows, cols) { return [cols.map(c => c[0]).join(','), ...rows.map(r => cols.map(c => csvCell(typeof c[1] === 'function' ? c[1](r) : r[c[1]])).join(','))].join('\r\n') + '\r\n'; }
export function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  text = String(text).replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim()));
}

// ---------- the app ----------

export function createApp({ db, env = process.env, anthropic = null, now = () => new Date(), fetchImpl = fetch }) {
  const routes = [];
  const route = (method, pattern, roles, fn) => {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([0-9]+)'; }) + '$');
    routes.push({ method, re, keys, roles, fn });
  };
  const today = () => isoDate(now());
  const company = () => db.setting('company_name', 'Mosaic Wholesale');
  if (!db.setting('inbox_key')) db.setSetting('inbox_key', crypto.randomBytes(18).toString('base64url'));
  if (!db.setting('delivery_days')) db.setSetting('delivery_days', '1,2,3,4,5');
  if (!db.setting('cutoff')) db.setSetting('cutoff', '15:00');

  // ----- access rules -----
  function scopeAccount(user, accountId) {
    const a = db.get('select * from accounts where id=?', accountId);
    if (!a) fail(404, 'Account not found');
    if (user.role === 'customer' && user.account_id !== a.id) fail(404, 'Account not found');
    if (user.role === 'rep' && a.rep_id !== user.id) fail(404, 'Account not found');
    return a;
  }
  function accountFilter(user, alias = 'a') {
    if (user.role === 'customer') return [`${alias}.id = ?`, [user.account_id]];
    if (user.role === 'rep') return [`${alias}.rep_id = ?`, [user.id]];
    return ['1=1', []];
  }

  // ----- dates -----
  function nextDelivery(from = now()) {
    const days = db.setting('delivery_days', '1,2,3,4,5').split(',').map(Number).filter(n => n >= 0 && n <= 6);
    const [ch, cm] = db.setting('cutoff', '15:00').split(':').map(Number);
    const d = new Date(from);
    const pastCutoff = d.getHours() * 60 + d.getMinutes() >= (ch || 0) * 60 + (cm || 0);
    d.setDate(d.getDate() + (pastCutoff ? 2 : 1));
    for (let i = 0; i < 8 && days.length && !days.includes(d.getDay()); i++) d.setDate(d.getDate() + 1);
    return isoDate(d);
  }

  // ----- pricing and orders -----
  function priceFor(accountId, productId) {
    const r = db.get('select coalesce(ap.price, p.price) price from products p left join account_prices ap on ap.product_id=p.id and ap.account_id=? where p.id=?', accountId, productId);
    return r ? r.price : 0;
  }
  function cleanLines(accountId, lines, canSetPrice) {
    if (!Array.isArray(lines)) fail(400, 'Order lines are missing');
    const out = [];
    for (const l of lines) {
      const qty = Number(l.qty);
      if (!(qty > 0) || qty > 100000) fail(400, 'Each line needs a quantity above zero');
      const pid = int(l.product_id);
      let p = null;
      if (pid) { p = db.get('select * from products where id=?', pid); if (!p) fail(400, 'A product on this order no longer exists'); }
      if (!p && !canSetPrice) fail(400, 'Pick a product for every line');
      const description = str(l.description, 200) || (p ? p.name : null);
      if (!description) fail(400, 'A line has no product or description');
      let unit_price = p ? priceFor(accountId, p.id) : 0;
      if (canSetPrice && l.unit_price != null && l.unit_price !== '') { const c = Number.isInteger(l.unit_price) ? l.unit_price : cents(l.unit_price); if (c == null || c < 0) fail(400, 'Bad price'); unit_price = c; }
      out.push({ product_id: p ? p.id : null, description, qty, unit: str(l.unit, 20) || (p ? p.unit : null), unit_price, raw_text: str(l.raw_text, 300) });
    }
    if (!out.length) fail(400, 'The order has no lines');
    return out;
  }
  function saveLines(orderId, lines) {
    db.run('delete from order_lines where order_id=?', orderId);
    let total = 0;
    lines.forEach((l, i) => {
      db.run('insert into order_lines(order_id,product_id,description,qty,unit,unit_price,raw_text,sort) values(?,?,?,?,?,?,?,?)', orderId, l.product_id, l.description, l.qty, l.unit, l.unit_price, l.raw_text, i);
      total += Math.round(l.qty * l.unit_price);
    });
    db.run('update orders set total=? where id=?', total, orderId);
    return total;
  }
  function orderOut(o) {
    const a = db.get('select name from accounts where id=?', o.account_id);
    const inv = db.get('select id,status from invoices where order_id=? and status!=?', o.id, 'void');
    return { ...o, number: orderNo(o.id), account_name: a?.name, invoice_id: inv?.id ?? null, invoice_number: inv ? invoiceNo(inv.id) : null };
  }
  function getOrder(user, id) {
    const o = db.get('select * from orders where id=?', id);
    if (!o) fail(404, 'Order not found');
    scopeAccount(user, o.account_id);
    if (user.role === 'customer' && o.status === 'draft') fail(404, 'Order not found');
    return o;
  }
  function createInvoice(o) {
    const a = db.get('select terms_days from accounts where id=?', o.account_id);
    const issued = today();
    const r = db.run('insert into invoices(account_id,order_id,issued,due,total) values(?,?,?,?,?)', o.account_id, o.id, issued, addDays(issued, a.terms_days ?? 30), o.total);
    return r.id;
  }

  // ----- invoices and balances -----
  const invoiceSelect = `select i.*, a.name account_name, coalesce((select sum(amount) from payments p where p.invoice_id=i.id),0) paid from invoices i join accounts a on a.id=i.account_id`;
  function invoiceOut(i) { return { ...i, number: invoiceNo(i.id), order_number: i.order_id ? orderNo(i.order_id) : null, balance: i.status === 'void' ? 0 : i.total - i.paid, overdue: i.status === 'open' && i.due < today() ? daysBetween(i.due, today()) : 0 }; }
  function refreshInvoice(id) {
    const i = db.get(invoiceSelect + ' where i.id=?', id);
    if (i && i.status !== 'void') db.run('update invoices set status=? where id=?', i.paid >= i.total ? 'paid' : 'open', id);
  }
  function balances(where = '1=1', args = []) {
    const rows = db.all(`${invoiceSelect} where i.status='open' and ${where.replace(/\ba\./g, 'a.')}`, ...args).map(invoiceOut);
    const by = new Map();
    for (const i of rows) {
      const b = by.get(i.account_id) || { account_id: i.account_id, account_name: i.account_name, current: 0, d30: 0, d60: 0, d90: 0, over90: 0, total: 0 };
      const k = i.overdue <= 0 ? 'current' : i.overdue <= 30 ? 'd30' : i.overdue <= 60 ? 'd60' : i.overdue <= 90 ? 'd90' : 'over90';
      b[k] += i.balance; b.total += i.balance; by.set(i.account_id, b);
    }
    return [...by.values()].sort((x, y) => y.total - x.total);
  }
  function recordPayment({ account_id, invoice_id, amount, method, ref, note, user_id }) {
    return db.tx(() => {
      const ids = [];
      if (invoice_id) {
        ids.push(db.run('insert into payments(account_id,invoice_id,amount,method,ref,note,created_by) values(?,?,?,?,?,?,?)', account_id, invoice_id, amount, method, ref, note, user_id).id);
        refreshInvoice(invoice_id);
        return ids;
      }
      // No invoice picked: pay off the oldest open invoices first; anything left over stays on account.
      let left = amount;
      for (const i of db.all(invoiceSelect + " where i.account_id=? and i.status='open' order by i.due, i.id", account_id)) {
        if (left <= 0) break;
        const pay = Math.min(left, i.total - i.paid);
        if (pay <= 0) continue;
        ids.push(db.run('insert into payments(account_id,invoice_id,amount,method,ref,note,created_by) values(?,?,?,?,?,?,?)', account_id, i.id, pay, method, ref, note, user_id).id);
        refreshInvoice(i.id); left -= pay;
      }
      if (left > 0) ids.push(db.run('insert into payments(account_id,invoice_id,amount,method,ref,note,created_by) values(?,?,?,?,?,?,?)', account_id, null, left, method, ref, (note ? note + ' ' : '') + '(unapplied credit)', user_id).id);
      return ids;
    });
  }

  // ----- buying patterns, for reps and the office -----
  function insights(accountId) {
    const t = today();
    const orders = db.all("select id, substr(created_at,1,10) day, total from orders where account_id=? and status in ('submitted','confirmed','delivered') order by day", accountId);
    const days = [...new Set(orders.map(o => o.day))];
    const gaps = days.slice(1).map((d, i) => daysBetween(days[i], d)).filter(g => g > 0);
    const recentGaps = gaps.slice(-8).sort((a, b) => a - b);
    const typicalGap = recentGaps.length ? recentGaps[Math.floor(recentGaps.length / 2)] : null;
    const last = days.at(-1) || null;
    const since = last ? daysBetween(last, t) : null;
    const overdue = typicalGap != null && since != null && since > Math.max(typicalGap * 1.5, typicalGap + 2);
    const sum = (from, to) => orders.filter(o => o.day > from && o.day <= to).reduce((s, o) => s + o.total, 0);
    const last30 = sum(addDays(t, -30), t), prior30 = sum(addDays(t, -60), addDays(t, -30));
    const weeks = [];
    for (let w = 11; w >= 0; w--) { const end = addDays(t, -7 * w), start = addDays(end, -7); weeks.push({ week: addDays(start, 1), total: sum(start, end) }); }
    // Items: how often bought, how much, and whether they've dropped off.
    const lines = db.all(`select l.product_id, p.name, p.sku, p.unit, l.qty, substr(o.created_at,1,10) day
      from order_lines l join orders o on o.id=l.order_id join products p on p.id=l.product_id
      where o.account_id=? and o.status in ('submitted','confirmed','delivered') and substr(o.created_at,1,10) > ?`, accountId, addDays(t, -180));
    const items = new Map();
    for (const l of lines) {
      const it = items.get(l.product_id) || { product_id: l.product_id, name: l.name, sku: l.sku, unit: l.unit, days: new Set(), qtys: [], last: null };
      it.days.add(l.day); it.qtys.push(l.qty); if (!it.last || l.day > it.last) it.last = l.day; items.set(l.product_id, it);
    }
    const stopped = [], usual = [];
    for (const it of items.values()) {
      const ds = [...it.days].sort();
      const g = ds.slice(1).map((d, i) => daysBetween(ds[i], d)).sort((a, b) => a - b);
      const gap = g.length ? g[Math.floor(g.length / 2)] : null;
      const qs = [...it.qtys].sort((a, b) => a - b);
      const out = { product_id: it.product_id, name: it.name, sku: it.sku, unit: it.unit, times: ds.length, last: it.last, every_days: gap, usual_qty: qs[Math.floor(qs.length / 2)], days_since: daysBetween(it.last, t) };
      if (ds.length >= 3 && gap && out.days_since > Math.max(gap * 2.5, 14)) stopped.push(out);
      else if (ds.length >= 2) usual.push(out);
    }
    stopped.sort((a, b) => b.times - a.times);
    // Suggested order: usual items that are due, at their usual quantity.
    const suggested = usual.filter(u => u.every_days && u.days_since >= u.every_days * 0.8).sort((a, b) => b.times - a.times)
      .map(u => ({ product_id: u.product_id, name: u.name, sku: u.sku, unit: u.unit, qty: u.usual_qty, reason: `usually every ${u.every_days} days, last ${u.days_since} days ago` }));
    return { last_order: last, days_since: since, typical_gap: typicalGap, overdue, last30, prior30, weeks, stopped: stopped.slice(0, 20), usual: usual.sort((a, b) => b.times - a.times), suggested, orders: orders.length };
  }

  // ----- the order inbox -----
  function aiConfig() {
    if (!anthropic || db.setting('ai_off') === '1') return null;
    return { client: anthropic.client, Anthropic: anthropic.Anthropic, model: env.AI_MODEL || db.setting('ai_model') || null };
  }
  function matchAccount(from) {
    if (!from) return null;
    const f = String(from).toLowerCase();
    const digits = f.replace(/\D/g, '').slice(-10);
    for (const a of db.all('select id, inbox_from, phone, email from accounts where active=1')) {
      const keys = [a.inbox_from, a.phone, a.email].filter(Boolean).join(',').toLowerCase().split(/[,;\n]+/).map(k => k.trim()).filter(Boolean);
      for (const k of keys) {
        const kd = k.replace(/\D/g, '');
        if (k.includes('@') ? f.includes(k) : kd.length >= 7 && digits.length >= 7 && kd.slice(-10) === digits) return a.id;
      }
    }
    return null;
  }
  async function readInbox(id, { rulesOnly = false } = {}) {
    const m = db.get('select * from inbox where id=?', id);
    const text = [m.subject, m.body].filter(Boolean).join('\n');
    if (!m.account_id) {
      // A message that names one of the customers (often in the signature) is from that customer.
      const hay = text.toLowerCase();
      const named = db.all('select id, name from accounts where active=1 order by length(name) desc').find(a => a.name.length >= 4 && hay.includes(a.name.toLowerCase()));
      if (named) { db.run('update inbox set account_id=? where id=?', named.id, id); m.account_id = named.id; }
    }
    const products = db.all('select id, sku, name, unit, pack, aliases from products where active=1 order by name');
    const guide = m.account_id ? [...new Set([
      ...db.all('select product_id from guide_items where account_id=?', m.account_id).map(r => r.product_id),
      ...db.all("select distinct l.product_id from order_lines l join orders o on o.id=l.order_id where o.account_id=? and l.product_id is not null and o.created_at > datetime('now','-120 days')", m.account_id).map(r => r.product_id),
    ])] : [];
    const account = m.account_id ? db.get('select name from accounts where id=?', m.account_id) : null;
    const { result, by, error } = await parseOrder({ ai: rulesOnly ? null : aiConfig(), text, image: m.image, imageType: m.image_type, products, guide, accountName: account?.name, today: now() });
    if (!m.account_id && result.customer_name) {
      const a = db.get('select id from accounts where active=1 and (name like ? or ? like \'%\' || name || \'%\') order by length(name) desc', '%' + result.customer_name + '%', result.customer_name);
      if (a) db.run('update inbox set account_id=? where id=?', a.id, id);
    }
    db.run('update inbox set parse_json=?, parsed_by=?, error=?, status=case when status=\'new\' then \'drafted\' else status end where id=?', JSON.stringify(result), by, error, id);
  }
  async function addInbox({ channel, from, subject, body, image, imageType, accountId }) {
    if (!body && !image) fail(400, 'The message is empty');
    if (image && !/^image\/(png|jpeg|gif|webp)$/.test(imageType)) fail(400, 'Photos must be JPEG, PNG, GIF or WebP');
    const r = db.run('insert into inbox(channel,from_addr,subject,body,image,image_type,account_id) values(?,?,?,?,?,?,?)',
      channel, str(from, 200), str(subject, 300), str(body, 20000), image || null, image ? imageType : null, accountId || matchAccount(from));
    await readInbox(r.id);
    return r.id;
  }
  function inboxOut(m, full) {
    const a = m.account_id ? db.get('select name from accounts where id=?', m.account_id) : null;
    const out = { id: m.id, channel: m.channel, from_addr: m.from_addr, subject: m.subject, body: m.body, has_image: !!m.image_type, received_at: m.received_at, status: m.status, account_id: m.account_id, account_name: a?.name ?? null, order_id: m.order_id, order_number: m.order_id ? orderNo(m.order_id) : null, parsed_by: m.parsed_by, error: m.error };
    if (full) out.parsed = m.parse_json ? JSON.parse(m.parse_json) : null;
    return out;
  }
  const inboxKeyOk = q => { const k = db.setting('inbox_key'); const got = String(q.get('key') || ''); return got.length === k.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(k)); };

  // ----- Stripe (optional) -----
  const stripeOn = () => !!env.STRIPE_SECRET_KEY;
  async function stripe(pathname, form) {
    const r = await fetchImpl('https://api.stripe.com/v1/' + pathname, { method: 'POST', headers: { Authorization: 'Bearer ' + env.STRIPE_SECRET_KEY, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form) });
    const j = await r.json();
    if (!r.ok) fail(502, 'Card payments are not working right now: ' + (j.error?.message || r.status));
    return j;
  }
  function stripeSignatureOk(raw, header) {
    if (!env.STRIPE_WEBHOOK_SECRET || !header) return false;
    const parts = Object.fromEntries(String(header).split(',').map(p => p.split('=')).filter(p => p.length === 2).map(([k, v]) => [k, v]));
    const sigs = String(header).split(',').filter(p => p.startsWith('v1=')).map(p => p.slice(3));
    if (!parts.t || !sigs.length || Math.abs(Date.now() / 1000 - Number(parts.t)) > 600) return false;
    const want = crypto.createHmac('sha256', env.STRIPE_WEBHOOK_SECRET).update(parts.t + '.' + raw).digest('hex');
    return sigs.some(s => s.length === want.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(want)));
  }

  // ========== routes ==========

  // ----- sign in -----
  route('GET', '/api/me', null, ({ user }) => ({
    user: user ? { id: user.id, name: user.name, email: user.email, role: user.role, account_id: user.account_id, account_name: user.account_id ? db.get('select name from accounts where id=?', user.account_id)?.name : null } : null,
    company: company(), setup: !db.get('select 1 from users limit 1'),
    next_delivery: nextDelivery(), delivery_days: db.setting('delivery_days'), cutoff: db.setting('cutoff'),
    min_order: Number(db.setting('min_order', '0')) || 0, stripe: stripeOn(), today: today(),
  }));
  route('POST', '/api/setup', null, ({ req, body, res }) => {
    if (db.get('select 1 from users limit 1')) fail(403, 'Setup is already done');
    const email = str(body.email, 200), name = str(body.name, 100), pw = String(body.password || '');
    if (!email || !email.includes('@') || !name) fail(400, 'Enter your name and email');
    if (pw.length < 8) fail(400, 'Use a password of at least 8 characters');
    const id = db.run('insert into users(email,name,pass_hash,role) values(?,?,?,?)', email, name, hashPassword(pw), 'admin').id;
    if (str(body.company, 100)) db.setSetting('company_name', str(body.company, 100));
    startSession(req, res, id);
    return { ok: true };
  });
  const attempts = new Map();
  route('POST', '/api/login', null, ({ req, body, res, ip }) => {
    const key = ip + '|' + String(body.email || '').toLowerCase();
    const a = attempts.get(key) || { n: 0, until: 0 };
    if (a.until > Date.now()) fail(429, 'Too many tries. Wait a few minutes and try again.');
    const u = db.get('select * from users where email=? and active=1', String(body.email || '').trim());
    if (!u || !checkPassword(body.password || '', u.pass_hash)) {
      a.n++; if (a.n >= 8) { a.until = Date.now() + 5 * 60000; a.n = 0; } attempts.set(key, a);
      fail(401, 'Wrong email or password');
    }
    attempts.delete(key);
    startSession(req, res, u.id);
    return { ok: true };
  });
  route('POST', '/api/logout', null, ({ req, res }) => {
    const t = cookieToken(req); if (t) db.run('delete from sessions where token=?', hashToken(t));
    res.setHeader('Set-Cookie', cookie('', 0, req));
    return { ok: true };
  });
  route('POST', '/api/password', ALL, ({ user, body }) => {
    if (!checkPassword(body.old || '', user.pass_hash)) fail(400, 'Your current password is wrong');
    if (String(body.new || '').length < 8) fail(400, 'Use a password of at least 8 characters');
    db.run('update users set pass_hash=? where id=?', hashPassword(body.new), user.id);
    return { ok: true };
  });

  // ----- dashboard -----
  route('GET', '/api/dashboard', INSIDE, ({ user }) => {
    const [w, a] = accountFilter(user);
    const t = today();
    const count = (sql, ...args) => db.get(`select count(*) n, coalesce(sum(o.total),0) total from orders o join accounts a on a.id=o.account_id where ${w} and ${sql}`, ...a, ...args);
    const ar = balances(w, a);
    return {
      to_confirm: count("o.status='submitted'"),
      today_orders: count("o.status!='draft' and o.status!='cancelled' and substr(o.created_at,1,10)=?", t),
      next_delivery: { date: nextDelivery(), ...count("o.delivery_date=? and o.status in ('submitted','confirmed')", nextDelivery()) },
      inbox_new: user.role === 'rep' ? db.get("select count(*) n from inbox m join accounts a on a.id=m.account_id where a.rep_id=? and m.status in ('new','drafted')", user.id).n : db.get("select count(*) n from inbox where status in ('new','drafted')").n,
      ar_total: ar.reduce((s, b) => s + b.total, 0), ar_overdue: ar.reduce((s, b) => s + b.total - b.current, 0),
      week_sales: db.get(`select coalesce(sum(o.total),0) t from orders o join accounts a on a.id=o.account_id where ${w} and o.status in ('submitted','confirmed','delivered') and substr(o.created_at,1,10) > ?`, ...a, addDays(t, -7)).t,
    };
  });

  // ----- products -----
  route('GET', '/api/products', ALL, ({ user, query }) => {
    const all = STAFF.includes(user.role) && query.get('all') === '1';
    const rows = db.all(`select * from products ${all ? '' : 'where active=1'} order by category, name`);
    const acct = user.role === 'customer' ? user.account_id : int(query.get('account_id'));
    if (acct && user.role !== 'customer') scopeAccount(user, acct);
    const special = acct ? new Map(db.all('select product_id, price from account_prices where account_id=?', acct).map(r => [r.product_id, r.price])) : new Map();
    return rows.map(p => {
      const out = { id: p.id, sku: p.sku, name: p.name, category: p.category, unit: p.unit, pack: p.pack, price: special.get(p.id) ?? p.price, list_price: p.price, special: special.has(p.id), in_stock: p.in_stock, active: p.active };
      if (user.role !== 'customer') { out.aliases = p.aliases; if (STAFF.includes(user.role)) out.cost = p.cost; }
      return out;
    });
  });
  function productFields(b, partial) {
    const f = {};
    if (!partial || 'sku' in b) { f.sku = str(b.sku, 40); if (!f.sku) fail(400, 'Every product needs a SKU'); }
    if (!partial || 'name' in b) { f.name = str(b.name, 200); if (!f.name) fail(400, 'Every product needs a name'); }
    for (const k of ['category', 'pack', 'aliases']) if (!partial || k in b) f[k] = str(b[k], k === 'aliases' ? 1000 : 100);
    if (!partial || 'unit' in b) f.unit = str(b.unit, 20) || 'ea';
    for (const k of ['price', 'cost']) if (!partial || k in b) { const c = cents(b[k] ?? 0); if (c == null || c < 0) fail(400, `Bad ${k}`); f[k] = c; }
    for (const k of ['in_stock', 'active']) if (k in b) f[k] = b[k] ? 1 : 0;
    return f;
  }
  function upsertProduct(f, id) {
    const dup = db.get('select id from products where sku=? and id!=?', f.sku ?? '', id ?? 0);
    if (dup && f.sku) fail(400, `SKU ${f.sku} is already used`);
    if (id) { const k = Object.keys(f); if (k.length) db.run(`update products set ${k.map(x => x + '=?').join(',')} where id=?`, ...k.map(x => f[x]), id); return id; }
    const k = Object.keys(f);
    return db.run(`insert into products(${k.join(',')}) values(${k.map(() => '?').join(',')})`, ...k.map(x => f[x])).id;
  }
  route('POST', '/api/products', STAFF, ({ body }) => ({ id: upsertProduct(productFields(body, false)) }));
  route('PUT', '/api/products/:id', STAFF, ({ body, params }) => {
    if (!db.get('select 1 from products where id=?', params.id)) fail(404, 'Product not found');
    upsertProduct(productFields(body, true), +params.id); return { ok: true };
  });
  route('POST', '/api/products/import', STAFF, ({ body }) => {
    const rows = parseCsv(body.csv || '');
    if (rows.length < 2) fail(400, 'The file has no product rows');
    const head = rows[0].map(h => h.trim().toLowerCase().replace(/[^a-z]/g, ''));
    const col = (...names) => head.findIndex(h => names.includes(h));
    const c = { sku: col('sku', 'item', 'itemno', 'itemnumber', 'code', 'productcode'), name: col('name', 'description', 'product', 'productname', 'itemname'), category: col('category', 'dept', 'department', 'group'), unit: col('unit', 'uom', 'unitofmeasure'), pack: col('pack', 'packsize', 'size'), price: col('price', 'sellprice', 'unitprice', 'listprice'), cost: col('cost', 'unitcost'), aliases: col('aliases', 'othernames', 'alias'), in_stock: col('instock', 'stock', 'available') };
    if (c.sku < 0 || c.name < 0) fail(400, 'The first row must have column names, including SKU and Name');
    let added = 0, updated = 0; const errors = [];
    db.tx(() => rows.slice(1).forEach((r, i) => {
      try {
        const b = {}; for (const [k, j] of Object.entries(c)) if (j >= 0 && r[j] != null && r[j] !== '') b[k] = r[j];
        if ('in_stock' in b) b.in_stock = !/^(0|no|n|false|out)$/i.test(b.in_stock.trim());
        const ex = db.get('select id from products where sku=?', String(b.sku || '').trim());
        if (ex) { upsertProduct(productFields(b, true), ex.id); updated++; } else { upsertProduct(productFields({ price: 0, cost: 0, ...b }, false)); added++; }
      } catch (e) { errors.push(`Row ${i + 2}: ${e.message}`); }
    }));
    return { added, updated, errors: errors.slice(0, 20) };
  });
  route('GET', '/api/products/export.csv', STAFF, () => ({ csv: toCsv(db.all('select * from products order by sku'), [['SKU', 'sku'], ['Name', 'name'], ['Category', 'category'], ['Unit', 'unit'], ['Pack', 'pack'], ['Price', r => (r.price / 100).toFixed(2)], ['Cost', r => (r.cost / 100).toFixed(2)], ['In stock', r => r.in_stock ? 'yes' : 'no'], ['Active', r => r.active ? 'yes' : 'no'], ['Aliases', 'aliases']]), name: 'products.csv' }));

  // ----- accounts -----
  route('GET', '/api/accounts', INSIDE, ({ user }) => {
    const [w, a] = accountFilter(user);
    const bal = new Map(balances(w, a).map(b => [b.account_id, b]));
    return db.all(`select a.*, u.name rep_name, (select max(substr(o.created_at,1,10)) from orders o where o.account_id=a.id and o.status in ('submitted','confirmed','delivered')) last_order
      from accounts a left join users u on u.id=a.rep_id where ${w} order by a.active desc, a.name`, ...a)
      .map(x => ({ ...x, balance: bal.get(x.id)?.total || 0, overdue_balance: bal.has(x.id) ? bal.get(x.id).total - bal.get(x.id).current : 0 }));
  });
  route('GET', '/api/accounts/:id', INSIDE, ({ user, params }) => {
    const a = scopeAccount(user, +params.id);
    return {
      account: { ...a, rep_name: a.rep_id ? db.get('select name from users where id=?', a.rep_id)?.name : null },
      users: db.all("select id, name, email, active from users where account_id=? and role='customer'", a.id),
      prices: db.all('select ap.product_id, ap.price, p.name, p.sku, p.price list_price from account_prices ap join products p on p.id=ap.product_id where ap.account_id=? order by p.name', a.id),
      guide: db.all('select g.product_id, g.par, p.name, p.sku, p.unit from guide_items g join products p on p.id=g.product_id where g.account_id=? order by g.sort, p.name', a.id),
      insights: insights(a.id),
      balance: balances('a.id=?', [a.id])[0] || { total: 0, current: 0, d30: 0, d60: 0, d90: 0, over90: 0 },
    };
  });
  function accountFields(b) {
    const f = { name: str(b.name, 200) };
    if (!f.name) fail(400, 'The account needs a name');
    for (const k of ['code', 'contact', 'phone', 'email', 'address', 'notes', 'inbox_from']) f[k] = str(b[k], k === 'notes' || k === 'address' ? 2000 : 200);
    f.terms_days = Math.max(0, Math.min(365, int(b.terms_days) ?? 30));
    f.credit_limit = Math.max(0, cents(b.credit_limit ?? 0) ?? 0);
    f.rep_id = int(b.rep_id) || null;
    if (f.rep_id && !db.get("select 1 from users where id=? and role in ('rep','admin','staff')", f.rep_id)) fail(400, 'That sales rep does not exist');
    f.active = b.active === false || b.active === 0 ? 0 : 1;
    return f;
  }
  route('POST', '/api/accounts', STAFF, ({ body }) => { const f = accountFields(body); const k = Object.keys(f); return { id: db.run(`insert into accounts(${k}) values(${k.map(() => '?')})`, ...k.map(x => f[x])).id }; });
  route('PUT', '/api/accounts/:id', STAFF, ({ body, params, user }) => { scopeAccount(user, +params.id); const f = accountFields(body); const k = Object.keys(f); db.run(`update accounts set ${k.map(x => x + '=?')} where id=?`, ...k.map(x => f[x]), +params.id); return { ok: true }; });
  route('PUT', '/api/accounts/:id/prices', STAFF, ({ body, params, user }) => {
    const a = scopeAccount(user, +params.id), pid = int(body.product_id);
    if (!db.get('select 1 from products where id=?', pid)) fail(400, 'Product not found');
    if (body.price == null || body.price === '') db.run('delete from account_prices where account_id=? and product_id=?', a.id, pid);
    else { const c = cents(body.price); if (c == null || c < 0) fail(400, 'Bad price'); db.run('insert into account_prices values(?,?,?) on conflict do update set price=excluded.price', a.id, pid, c); }
    return { ok: true };
  });
  route('PUT', '/api/accounts/:id/guide', INSIDE, ({ body, params, user }) => {
    const a = scopeAccount(user, +params.id);
    if (!Array.isArray(body.items)) fail(400, 'No items');
    db.tx(() => {
      db.run('delete from guide_items where account_id=?', a.id);
      body.items.forEach((it, i) => { const pid = int(it.product_id); if (pid && db.get('select 1 from products where id=?', pid)) db.run('insert or ignore into guide_items values(?,?,?,?)', a.id, pid, Number(it.par) > 0 ? Number(it.par) : null, i); });
    });
    return { ok: true };
  });

  // ----- the customer's order guide: pinned items plus what they usually buy -----
  route('GET', '/api/guide', ALL, ({ user, query }) => {
    const acct = user.role === 'customer' ? user.account_id : int(query.get('account_id'));
    if (!acct) fail(400, 'Pick an account');
    scopeAccount(user, acct);
    const ins = insights(acct);
    const pinned = db.all('select product_id, par from guide_items where account_id=? order by sort', acct);
    const seen = new Set(pinned.map(p => p.product_id));
    const history = new Map(ins.usual.concat(ins.stopped).map(u => [u.product_id, u]));
    const items = [...pinned.map(p => ({ product_id: p.product_id, par: p.par, pinned: true })), ...ins.usual.filter(u => !seen.has(u.product_id)).map(u => ({ product_id: u.product_id, par: null, pinned: false }))];
    return items.map(i => { const h = history.get(i.product_id); return { ...i, last: h?.last ?? null, usual_qty: h?.usual_qty ?? i.par ?? null, times: h?.times ?? 0 }; });
  });

  // ----- orders -----
  route('GET', '/api/orders', ALL, ({ user, query }) => {
    const [w, a] = accountFilter(user);
    const conds = [w], args = [...a];
    const status = query.get('status');
    if (status === 'open') conds.push("o.status in ('submitted','confirmed')");
    else if (status) { conds.push('o.status=?'); args.push(status); }
    if (user.role === 'customer') conds.push("o.status!='draft'");
    if (validDate(query.get('date'))) { conds.push('o.delivery_date=?'); args.push(query.get('date')); }
    if (int(query.get('account_id'))) { conds.push('o.account_id=?'); args.push(int(query.get('account_id'))); }
    const q = str(query.get('q'), 100);
    if (q) { const n = q.replace(/^so-?/i, ''); conds.push("(a.name like ? or o.po like ? or o.id=?)"); args.push('%' + q + '%', '%' + q + '%', /^\d+$/.test(n) ? +n - 1000 : -1); }
    const limit = Math.min(500, int(query.get('limit')) || 200);
    return db.all(`select o.* from orders o join accounts a on a.id=o.account_id where ${conds.join(' and ')} order by o.id desc limit ${limit}`, ...args).map(orderOut);
  });
  route('GET', '/api/orders/:id', ALL, ({ user, params }) => {
    const o = getOrder(user, +params.id);
    const lines = db.all('select l.*, p.sku, p.in_stock from order_lines l left join products p on p.id=l.product_id where l.order_id=? order by l.sort', o.id);
    const by = o.created_by ? db.get('select name, role from users where id=?', o.created_by) : null;
    return { ...orderOut(o), lines, created_by_name: by?.name ?? null, created_by_role: by?.role ?? null };
  });
  route('POST', '/api/orders', ALL, ({ user, body }) => {
    const acct = user.role === 'customer' ? user.account_id : int(body.account_id);
    if (!acct) fail(400, 'Pick an account');
    const a = scopeAccount(user, acct);
    if (!a.active) fail(400, 'This account is on hold. Call the office to place an order.');
    const lines = cleanLines(acct, body.lines, user.role !== 'customer');
    const status = INSIDE.includes(user.role) && body.status === 'draft' ? 'draft' : 'submitted';
    const delivery = validDate(body.delivery_date) || nextDelivery();
    if (user.role === 'customer' && delivery < nextDelivery()) fail(400, `The earliest delivery for a new order is ${nextDelivery()}`);
    const min = Number(db.setting('min_order', '0')) || 0;
    const id = db.tx(() => {
      const id = db.run('insert into orders(account_id,status,source,delivery_date,po,notes,created_by,submitted_at) values(?,?,?,?,?,?,?,?)',
        acct, status, user.role === 'customer' ? 'web' : user.role === 'rep' ? 'rep' : 'office', delivery, str(body.po, 60), str(body.notes, 2000), user.id, status === 'submitted' ? new Date().toISOString() : null).id;
      const total = saveLines(id, lines);
      if (user.role === 'customer' && min && total < min) fail(400, `The minimum order is $${(min / 100).toFixed(2)}`);
      return id;
    });
    return orderOut(db.get('select * from orders where id=?', id));
  });
  route('PUT', '/api/orders/:id', ALL, ({ user, params, body }) => {
    const o = getOrder(user, +params.id);
    if (user.role === 'customer' && o.status !== 'submitted') fail(400, 'This order is already being packed. Call the office to change it.');
    if (['delivered', 'cancelled'].includes(o.status)) fail(400, `This order is ${o.status} and can't be changed`);
    db.tx(() => {
      if (body.lines) saveLines(o.id, cleanLines(o.account_id, body.lines, user.role !== 'customer'));
      const delivery = 'delivery_date' in body ? validDate(body.delivery_date) || o.delivery_date : o.delivery_date;
      if (user.role === 'customer' && delivery !== o.delivery_date && delivery < nextDelivery()) fail(400, `The earliest delivery date is ${nextDelivery()}`);
      db.run('update orders set delivery_date=?, po=?, notes=? where id=?', delivery, 'po' in body ? str(body.po, 60) : o.po, 'notes' in body ? str(body.notes, 2000) : o.notes, o.id);
    });
    return orderOut(db.get('select * from orders where id=?', o.id));
  });
  route('POST', '/api/orders/:id/status', ALL, ({ user, params, body }) => {
    const o = getOrder(user, +params.id), to = body.status;
    const allowed = {
      customer: { submitted: ['cancelled'] },
      rep: { draft: ['submitted', 'cancelled'], submitted: ['cancelled'] },
      staff: { draft: ['submitted', 'cancelled'], submitted: ['confirmed', 'cancelled', 'delivered'], confirmed: ['delivered', 'submitted', 'cancelled'], cancelled: ['submitted'] },
    }[STAFF.includes(user.role) ? 'staff' : user.role];
    if (!(allowed[o.status] || []).includes(to)) fail(400, `Can't change a ${o.status} order to ${to}`);
    let invoice_id = null;
    db.tx(() => {
      db.run('update orders set status=?, submitted_at=coalesce(submitted_at, ?) where id=?', to, to === 'submitted' ? new Date().toISOString() : null, o.id);
      if (to === 'delivered' && !db.get("select 1 from invoices where order_id=? and status!='void'", o.id)) invoice_id = createInvoice({ ...o, total: db.get('select total from orders where id=?', o.id).total });
    });
    return { ...orderOut(db.get('select * from orders where id=?', o.id)), new_invoice_id: invoice_id };
  });
  route('GET', '/api/orders/export.csv', STAFF, ({ query }) => {
    const date = validDate(query.get('date'));
    const rows = db.all(`select o.id, o.delivery_date, o.status, o.po, a.name account, a.code, l.description, p.sku, l.qty, l.unit, l.unit_price from orders o join accounts a on a.id=o.account_id join order_lines l on l.order_id=o.id left join products p on p.id=l.product_id where o.status in ('submitted','confirmed','delivered') ${date ? 'and o.delivery_date=?' : ''} order by o.id, l.sort`, ...(date ? [date] : []));
    return { csv: toCsv(rows, [['Order', r => orderNo(r.id)], ['Delivery date', 'delivery_date'], ['Status', 'status'], ['Account', 'account'], ['Account code', 'code'], ['PO', 'po'], ['SKU', 'sku'], ['Item', 'description'], ['Qty', 'qty'], ['Unit', 'unit'], ['Unit price', r => (r.unit_price / 100).toFixed(2)], ['Line total', r => (Math.round(r.qty * r.unit_price) / 100).toFixed(2)]]), name: `orders-${date || 'all'}.csv` };
  });
  route('GET', '/api/picklist', STAFF, ({ query }) => {
    const date = validDate(query.get('date')) || nextDelivery();
    const orders = db.all("select o.* from orders o where o.delivery_date=? and o.status in ('submitted','confirmed') order by o.id", date).map(orderOut);
    const items = db.all(`select coalesce(p.sku,'') sku, l.description, l.unit, p.category, sum(l.qty) qty, count(distinct l.order_id) orders from order_lines l join orders o on o.id=l.order_id left join products p on p.id=l.product_id
      where o.delivery_date=? and o.status in ('submitted','confirmed') group by coalesce(l.product_id, l.description), l.unit order by p.category, l.description`, date);
    const lines = db.all("select l.* from order_lines l join orders o on o.id=l.order_id where o.delivery_date=? and o.status in ('submitted','confirmed') order by l.sort", date);
    return { date, items, orders: orders.map(o => ({ ...o, lines: lines.filter(l => l.order_id === o.id) })) };
  });

  // ----- inbox -----
  route('GET', '/api/inbox', INSIDE, ({ user, query }) => {
    const st = query.get('status') || 'open';
    const cond = st === 'open' ? "m.status in ('new','drafted')" : st === 'all' ? '1=1' : 'm.status=?';
    const args = st === 'open' || st === 'all' ? [] : [st];
    const scope = user.role === 'rep' ? 'and a.rep_id=?' : '';
    return db.all(`select m.* from inbox m left join accounts a on a.id=m.account_id where ${cond} ${scope} order by m.id desc limit 300`, ...args, ...(scope ? [user.id] : [])).map(m => inboxOut(m, false));
  });
  const getInbox = (user, id) => {
    const m = db.get('select * from inbox where id=?', id);
    if (!m) fail(404, 'Message not found');
    if (user.role === 'rep' && (!m.account_id || db.get('select rep_id from accounts where id=?', m.account_id)?.rep_id !== user.id)) fail(404, 'Message not found');
    return m;
  };
  route('GET', '/api/inbox/:id', INSIDE, ({ user, params }) => inboxOut(getInbox(user, +params.id), true));
  route('GET', '/api/inbox/:id/image', INSIDE, ({ user, params, res }) => {
    const m = getInbox(user, +params.id);
    if (!m.image) fail(404, 'No photo');
    res.writeHead(200, { 'Content-Type': m.image_type, 'Cache-Control': 'private, max-age=3600' }); res.end(Buffer.from(m.image));
    return undefined;
  });
  route('POST', '/api/inbox', INSIDE, async ({ user, body }) => {
    let image = null, imageType = null;
    if (body.image) {
      const m = String(body.image).match(/^data:(image\/[a-z]+);base64,(.+)$/);
      if (!m) fail(400, 'Could not read the photo');
      imageType = m[1]; image = Buffer.from(m[2], 'base64');
    }
    const accountId = int(body.account_id);
    if (accountId) scopeAccount(user, accountId);
    if (user.role === 'rep' && !accountId) fail(400, 'Pick which of your accounts this order is from');
    const id = await addInbox({ channel: image ? 'photo' : 'paste', from: body.from || user.name, subject: null, body: str(body.text, 20000), image, imageType, accountId });
    return inboxOut(db.get('select * from inbox where id=?', id), true);
  });
  route('PUT', '/api/inbox/:id', INSIDE, ({ user, params, body }) => {
    const m = getInbox(user, +params.id);
    if ('account_id' in body) { const a = int(body.account_id); if (a) scopeAccount(user, a); db.run('update inbox set account_id=? where id=?', a, m.id); }
    if ('status' in body) { if (!['new', 'drafted', 'ignored'].includes(body.status)) fail(400, 'Bad status'); db.run('update inbox set status=? where id=?', body.status, m.id); }
    return inboxOut(db.get('select * from inbox where id=?', m.id), true);
  });
  route('POST', '/api/inbox/:id/read', INSIDE, async ({ user, params, body }) => {
    const m = getInbox(user, +params.id);
    await readInbox(m.id, { rulesOnly: !!body.rules });
    return inboxOut(db.get('select * from inbox where id=?', m.id), true);
  });
  route('POST', '/api/inbox/:id/order', INSIDE, ({ user, params, body }) => {
    const m = getInbox(user, +params.id);
    if (m.order_id) fail(400, `This message already became order ${orderNo(m.order_id)}`);
    const acct = int(body.account_id) || m.account_id;
    if (!acct) fail(400, 'Pick the account this order is for');
    scopeAccount(user, acct);
    const lines = cleanLines(acct, body.lines, true);
    const id = db.tx(() => {
      const id = db.run('insert into orders(account_id,status,source,delivery_date,po,notes,created_by,submitted_at,inbox_id) values(?,?,?,?,?,?,?,?,?)',
        acct, 'submitted', 'inbox', validDate(body.delivery_date) || nextDelivery(), str(body.po, 60), str(body.notes, 2000), user.id, new Date().toISOString(), m.id).id;
      saveLines(id, lines);
      db.run("update inbox set status='done', order_id=?, account_id=? where id=?", id, acct, m.id);
      if (body.remember) for (const l of body.lines) {
        // Teach the reader: the customer's words for a product become one of its other names.
        const words = str(l.raw_text, 80), pid = int(l.product_id);
        if (!words || !pid) continue;
        const text = words.toLowerCase().replace(/^[\s\-*•\d./x]+(cs|case|cases|lb|lbs|ea|bx|box|dz|bag|bags|pk)?\.?\s+/i, '').trim();
        const p = db.get('select aliases, name from products where id=?', pid);
        if (text.length >= 3 && text !== p.name.toLowerCase() && !(p.aliases || '').toLowerCase().split(',').map(s => s.trim()).includes(text))
          db.run('update products set aliases=? where id=?', [p.aliases, text].filter(Boolean).join(', ').slice(0, 1000), pid);
      }
      return id;
    });
    return orderOut(db.get('select * from orders where id=?', id));
  });
  // Text messages, e.g. from Twilio: point the number's "A message comes in" webhook here.
  route('POST', '/api/hooks/sms', null, async ({ query, form, res }) => {
    if (!inboxKeyOk(query)) fail(403, 'Bad key');
    let image = null, imageType = null;
    const mediaUrl = form.get('MediaUrl0'), mediaType = form.get('MediaContentType0');
    if (mediaUrl && /^image\//.test(mediaType || '') && env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && /^https:\/\/api\.twilio\.com\//.test(mediaUrl)) {
      const r = await fetchImpl(mediaUrl, { headers: { Authorization: 'Basic ' + Buffer.from(env.TWILIO_ACCOUNT_SID + ':' + env.TWILIO_AUTH_TOKEN).toString('base64') } });
      if (r.ok) { image = Buffer.from(await r.arrayBuffer()); imageType = mediaType.split(';')[0]; }
    }
    const body = form.get('Body') || form.get('body') || form.get('text') || '';
    await addInbox({ channel: 'text', from: form.get('From') || form.get('from'), body: body || (mediaUrl && !image ? '(photo — open it in your SMS provider: ' + mediaUrl + ')' : ''), image, imageType });
    const reply = db.setting('sms_reply');
    res.writeHead(200, { 'Content-Type': 'text/xml' });
    res.end(`<?xml version="1.0" encoding="UTF-8"?><Response>${reply ? '<Message>' + reply.replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c])) + '</Message>' : ''}</Response>`);
    return undefined;
  });
  // Emails, from an inbound-mail service (Mailgun, SendGrid, Postmark...) or anything that can POST.
  route('POST', '/api/hooks/email', null, async ({ query, form, json }) => {
    if (!inboxKeyOk(query)) fail(403, 'Bad key');
    const get = (...k) => { for (const x of k) { const v = json ? json[x] : form.get(x); if (v && typeof v === 'string') return v; } return null; };
    let image = null, imageType = null;
    if (form) for (const [, v] of form) if (v && typeof v === 'object' && /^image\/(png|jpeg|gif|webp)/.test(v.type)) { image = Buffer.from(await v.arrayBuffer()); imageType = v.type.split(';')[0]; break; }
    const text = get('stripped-text', 'body-plain', 'text', 'TextBody', 'body', 'plain') || (get('html', 'HtmlBody', 'body-html') || '').replace(/<style[\s\S]*?<\/style>|<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ');
    const id = await addInbox({ channel: 'email', from: get('sender', 'from', 'From', 'FromFull'), subject: get('subject', 'Subject'), body: text, image, imageType });
    return { ok: true, id };
  });

  // ----- invoices and payments -----
  route('GET', '/api/invoices', ALL, ({ user, query }) => {
    const [w, a] = accountFilter(user);
    const conds = [w], args = [...a];
    const st = query.get('status');
    if (st === 'overdue') { conds.push("i.status='open' and i.due<?"); args.push(today()); }
    else if (st) { conds.push('i.status=?'); args.push(st); }
    if (int(query.get('account_id'))) { conds.push('i.account_id=?'); args.push(int(query.get('account_id'))); }
    return db.all(`${invoiceSelect} where ${conds.join(' and ')} order by i.id desc limit 500`, ...args).map(invoiceOut);
  });
  route('GET', '/api/invoices/:id', ALL, ({ user, params }) => {
    const i = db.get(invoiceSelect + ' where i.id=?', +params.id);
    if (!i) fail(404, 'Invoice not found');
    const a = scopeAccount(user, i.account_id);
    return {
      ...invoiceOut(i), account: { name: a.name, address: a.address, code: a.code, terms_days: a.terms_days },
      lines: i.order_id ? db.all('select l.*, p.sku from order_lines l left join products p on p.id=l.product_id where order_id=? order by sort', i.order_id) : [],
      order: i.order_id ? db.get('select delivery_date, po from orders where id=?', i.order_id) : null,
      payments: db.all('select id, amount, method, ref, received_at, note from payments where invoice_id=? order by id', i.id),
      from: { name: company(), address: db.setting('company_address'), phone: db.setting('company_phone'), email: db.setting('company_email'), remit: db.setting('remit_note') },
    };
  });
  route('POST', '/api/invoices/:id/void', STAFF, ({ params }) => {
    const i = db.get(invoiceSelect + ' where i.id=?', +params.id);
    if (!i) fail(404, 'Invoice not found');
    if (i.paid > 0) fail(400, 'This invoice has payments on it. Remove them first.');
    db.run("update invoices set status='void' where id=?", i.id);
    if (i.order_id) db.run("update orders set status='confirmed' where id=? and status='delivered'", i.order_id);
    return { ok: true };
  });
  route('GET', '/api/aging', INSIDE, ({ user }) => { const [w, a] = accountFilter(user); return balances(w, a); });
  route('GET', '/api/payments', INSIDE, ({ user, query }) => {
    const [w, a] = accountFilter(user);
    const acct = int(query.get('account_id'));
    return db.all(`select p.*, a.name account_name from payments p join accounts a on a.id=p.account_id where ${w} ${acct ? 'and p.account_id=?' : ''} order by p.id desc limit 300`, ...a, ...(acct ? [acct] : []))
      .map(p => ({ ...p, invoice_number: p.invoice_id ? invoiceNo(p.invoice_id) : null }));
  });
  route('POST', '/api/payments', STAFF, ({ user, body }) => {
    const acct = int(body.account_id);
    scopeAccount(user, acct);
    const amount = cents(body.amount);
    if (!amount || amount <= 0) fail(400, 'Enter the amount received');
    const inv = int(body.invoice_id);
    if (inv) { const i = db.get(invoiceSelect + ' where i.id=?', inv); if (!i || i.account_id !== acct) fail(400, 'That invoice is not on this account'); if (i.status !== 'open') fail(400, 'That invoice is not open'); }
    const method = ['check', 'cash', 'card', 'ach', 'other'].includes(body.method) ? body.method : 'other';
    return { ids: recordPayment({ account_id: acct, invoice_id: inv, amount, method, ref: str(body.ref, 100), note: str(body.note, 300), user_id: user.id }) };
  });
  route('DELETE', '/api/payments/:id', STAFF, ({ params }) => {
    const p = db.get('select * from payments where id=?', +params.id);
    if (!p) fail(404, 'Payment not found');
    db.run('delete from payments where id=?', p.id);
    if (p.invoice_id) refreshInvoice(p.invoice_id);
    return { ok: true };
  });
  route('POST', '/api/invoices/:id/pay', ALL, async ({ user, params, origin }) => {
    if (!stripeOn()) fail(400, 'Card payments are not set up');
    const i = db.get(invoiceSelect + ' where i.id=?', +params.id);
    if (!i) fail(404, 'Invoice not found');
    scopeAccount(user, i.account_id);
    const bal = invoiceOut(i).balance;
    if (i.status !== 'open' || bal <= 0) fail(400, 'This invoice is already paid');
    const s = await stripe('checkout/sessions', {
      mode: 'payment', 'line_items[0][quantity]': '1', 'line_items[0][price_data][currency]': (env.CURRENCY || 'usd').toLowerCase(),
      'line_items[0][price_data][unit_amount]': String(bal), 'line_items[0][price_data][product_data][name]': `${company()} invoice ${invoiceNo(i.id)}`,
      'metadata[invoice_id]': String(i.id), 'metadata[account_id]': String(i.account_id), client_reference_id: invoiceNo(i.id),
      success_url: `${origin}/#/invoices/${i.id}?paid=1`, cancel_url: `${origin}/#/invoices/${i.id}`,
    });
    return { url: s.url };
  });
  route('POST', '/api/hooks/stripe', null, ({ raw, req }) => {
    if (!stripeSignatureOk(raw, req.headers['stripe-signature'])) fail(400, 'Bad signature');
    const ev = JSON.parse(raw);
    if (ev.type === 'checkout.session.completed' && ev.data?.object?.payment_status === 'paid') {
      const s = ev.data.object, inv = int(s.metadata?.invoice_id), acct = int(s.metadata?.account_id);
      const ref = String(s.payment_intent || s.id);
      if (inv && acct && db.get('select 1 from invoices where id=? and account_id=?', inv, acct) && !db.get("select 1 from payments where method='card' and ref=?", ref)) {
        const i = db.get(invoiceSelect + ' where i.id=?', inv);
        const amt = Number(s.amount_total) || 0;
        recordPayment({ account_id: acct, invoice_id: i.status === 'open' && amt <= i.total - i.paid ? inv : null, amount: amt, method: 'card', ref, note: 'Paid online', user_id: null });
      }
    }
    return { received: true };
  });

  // ----- sales reps -----
  route('GET', '/api/rep', INSIDE, ({ user, query }) => {
    let repId = user.role === 'rep' ? user.id : int(query.get('rep_id'));
    const accounts = db.all(`select a.id, a.name, a.phone, a.contact, a.rep_id from accounts a where a.active=1 ${repId ? 'and a.rep_id=?' : ''} order by a.name`, ...(repId ? [repId] : []));
    const bal = new Map(balances().map(b => [b.account_id, b]));
    const rows = accounts.map(a => {
      const i = insights(a.id);
      const b = bal.get(a.id);
      return { ...a, last_order: i.last_order, days_since: i.days_since, typical_gap: i.typical_gap, overdue: i.overdue, last30: i.last30, prior30: i.prior30, stopped: i.stopped.slice(0, 5), suggested_count: i.suggested.length, balance: b?.total || 0, past_due: b ? b.total - b.current : 0, weeks: i.weeks.map(w => w.total) };
    });
    const weeks = rows.length ? rows[0].weeks.map((_, k) => rows.reduce((s, r) => s + r.weeks[k], 0)) : [];
    return { accounts: rows, weeks, week_starts: rows.length ? insights(rows[0].id).weeks.map(w => w.week) : [] };
  });

  // ----- people -----
  route('GET', '/api/users', STAFF, ({ user }) => db.all(`select u.id, u.name, u.email, u.role, u.account_id, u.active, a.name account_name from users u left join accounts a on a.id=u.account_id ${user.role === 'admin' ? '' : "where u.role='customer'"} order by u.role, u.name`));
  route('GET', '/api/reps', INSIDE, () => db.all("select id, name from users where role='rep' and active=1 order by name"));
  route('POST', '/api/users', STAFF, ({ user, body }) => {
    const role = body.role;
    if (!['admin', 'staff', 'rep', 'customer'].includes(role)) fail(400, 'Pick a role');
    if (user.role !== 'admin' && role !== 'customer') fail(403, 'Only an admin can add office staff and reps');
    const email = str(body.email, 200), name = str(body.name, 100);
    if (!email || !email.includes('@') || !name) fail(400, 'Enter a name and email');
    if (db.get('select 1 from users where email=?', email)) fail(400, 'Someone already signs in with that email');
    const acct = role === 'customer' ? int(body.account_id) : null;
    if (role === 'customer' && !db.get('select 1 from accounts where id=?', acct)) fail(400, 'Pick the customer account');
    const pw = String(body.password || '') || crypto.randomBytes(6).toString('base64url');
    if (pw.length < 8) fail(400, 'Use a password of at least 8 characters');
    const id = db.run('insert into users(email,name,pass_hash,role,account_id) values(?,?,?,?,?)', email, name, hashPassword(pw), role, acct).id;
    return { id, password: body.password ? null : pw };
  });
  route('PUT', '/api/users/:id', STAFF, ({ user, params, body }) => {
    const u = db.get('select * from users where id=?', +params.id);
    if (!u || (user.role !== 'admin' && u.role !== 'customer')) fail(404, 'User not found');
    if (u.id === user.id && (body.active === false || (body.role && body.role !== u.role))) fail(400, "You can't remove your own access");
    const name = 'name' in body ? str(body.name, 100) || u.name : u.name;
    const email = 'email' in body ? str(body.email, 200) || u.email : u.email;
    if (email !== u.email && db.get('select 1 from users where email=? and id!=?', email, u.id)) fail(400, 'Someone already signs in with that email');
    const role = user.role === 'admin' && ['admin', 'staff', 'rep', 'customer'].includes(body.role) ? body.role : u.role;
    const active = 'active' in body ? (body.active ? 1 : 0) : u.active;
    db.run('update users set name=?, email=?, role=?, active=? where id=?', name, email, role, active, u.id);
    let password = null;
    if (body.reset_password) { password = crypto.randomBytes(6).toString('base64url'); db.run('update users set pass_hash=? where id=?', hashPassword(password), u.id); }
    if (!active || body.reset_password) db.run('delete from sessions where user_id=?', u.id);
    return { ok: true, password };
  });

  // ----- settings -----
  const SETTINGS = ['company_name', 'company_address', 'company_phone', 'company_email', 'remit_note', 'delivery_days', 'cutoff', 'min_order', 'sms_reply', 'ai_model', 'ai_off'];
  route('GET', '/api/settings', ['admin'], () => ({
    ...Object.fromEntries(SETTINGS.map(k => [k, db.setting(k)])), inbox_key: db.setting('inbox_key'),
    ai_ready: !!anthropic, ai_model_env: env.AI_MODEL || null, stripe: stripeOn(), stripe_webhook: !!env.STRIPE_WEBHOOK_SECRET, twilio_media: !!(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN),
  }));
  route('PUT', '/api/settings', ['admin'], ({ body }) => {
    for (const k of SETTINGS) if (k in body) {
      let v = String(body[k] ?? '').trim().slice(0, 2000);
      if (k === 'cutoff' && v && !/^\d{1,2}:\d{2}$/.test(v)) fail(400, 'Cutoff time should look like 15:00');
      if (k === 'delivery_days') v = v.split(',').map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6).join(',');
      if (k === 'min_order') v = String(cents(v || 0) ?? 0);
      if (k === 'ai_off') v = body[k] ? '1' : '';
      db.setSetting(k, v);
    }
    if (body.new_inbox_key) db.setSetting('inbox_key', crypto.randomBytes(18).toString('base64url'));
    return { ok: true };
  });

  // A copy of the whole database, for safekeeping.
  route('GET', '/api/backup', ['admin'], ({ res }) => {
    const tmp = path.join(os.tmpdir(), `mw-backup-${crypto.randomBytes(6).toString('hex')}.db`);
    db.exec(`vacuum into '${tmp}'`);
    const data = fs.readFileSync(tmp); fs.unlinkSync(tmp);
    res.writeHead(200, { 'Content-Type': 'application/vnd.sqlite3', 'Content-Disposition': `attachment; filename="wholesale-backup-${today()}.db"`, 'Cache-Control': 'no-store' });
    res.end(data);
    return undefined;
  });

  // ========== HTTP plumbing ==========

  const hashToken = t => crypto.createHash('sha256').update(t).digest('hex');
  const secureCookies = req => env.COOKIE_SECURE === '1' || req.headers['x-forwarded-proto'] === 'https' || !!req.socket?.encrypted;
  const cookie = (val, maxAge, req) => `mw_session=${val}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureCookies(req) ? '; Secure' : ''}`;
  function startSession(req, res, userId) {
    const token = crypto.randomBytes(32).toString('base64url');
    db.run('insert into sessions values(?,?,?)', hashToken(token), userId, Date.now() + SESSION_DAYS * 86400000);
    db.run('delete from sessions where expires<?', Date.now());
    res.setHeader('Set-Cookie', cookie(token, SESSION_DAYS * 86400, req));
  }
  function cookieToken(req) { const m = String(req.headers.cookie || '').match(/(?:^|;\s*)mw_session=([^;]+)/); return m ? m[1] : null; }
  function userFor(req) {
    const t = cookieToken(req);
    if (!t) return null;
    const s = db.get('select * from sessions where token=? and expires>?', hashToken(t), Date.now());
    if (!s) return null;
    return db.get('select * from users where id=? and active=1', s.user_id) || null;
  }
  function readBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = []; let size = 0;
      req.on('data', c => { size += c.length; if (size > MAX_BODY) { reject(new HttpError(413, 'That upload is too big (15 MB limit)')); req.destroy(); } else chunks.push(c); });
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });
  }
  function send(res, status, data) {
    if (res.headersSent) return;
    if (data && typeof data.csv === 'string') {
      res.writeHead(status, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${data.name}"` });
      return res.end('﻿' + data.csv);
    }
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  }
  const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
  function serveStatic(pathname, res) {
    const rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
    const file = path.join(PUBLIC, rel);
    if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return false;
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': rel === 'index.html' ? 'no-cache' : 'public, max-age=300' });
    fs.createReadStream(file).pipe(res);
    return true;
  }

  return async function handle(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    const host = req.headers.host || 'localhost';
    const url = new URL(req.url, 'http://' + host);
    const proto = env.COOKIE_SECURE === '1' || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
    const origin = env.PUBLIC_URL ? env.PUBLIC_URL.replace(/\/$/, '') : `${proto}://${host}`;
    try {
      if (!url.pathname.startsWith('/api/')) {
        if (req.method === 'GET' || req.method === 'HEAD') { if (serveStatic(url.pathname, res)) return; }
        return send(res, 404, { error: 'Not found' });
      }
      const r = routes.find(r => r.method === req.method && r.re.test(url.pathname));
      if (!r) return send(res, 404, { error: 'Not found' });
      const isHook = url.pathname.startsWith('/api/hooks/');
      // Cross-site request protection: the app's own pages send this header; other sites can't without CORS.
      if (req.method !== 'GET' && !isHook) {
        if (req.headers['x-requested-with'] !== 'mosaic') return send(res, 403, { error: 'Request refused' });
        if (req.headers.origin && req.headers.origin !== origin && new URL(req.headers.origin).host !== host) return send(res, 403, { error: 'Request refused' });
      }
      const user = userFor(req);
      if (r.roles && !user) return send(res, 401, { error: 'Please sign in' });
      if (r.roles && !r.roles.includes(user.role)) return send(res, 403, { error: "You don't have access to that" });
      const raw = req.method === 'GET' ? Buffer.alloc(0) : await readBody(req);
      const ct = String(req.headers['content-type'] || '');
      let body = {}, form = null, json = null;
      if (ct.includes('application/json') && raw.length) { try { json = JSON.parse(raw.toString('utf8')); } catch { return send(res, 400, { error: 'Bad JSON' }); } body = json && typeof json === 'object' ? json : {}; }
      else if (/multipart\/form-data|application\/x-www-form-urlencoded/.test(ct)) form = await new Response(raw, { headers: { 'content-type': ct } }).formData();
      const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(url.pathname.match(r.re)[i + 1])]));
      const ip = req.socket?.remoteAddress || '';
      const out = await r.fn({ req, res, user, body, form: form || new URLSearchParams(), json, raw: raw.toString('utf8'), params, query: url.searchParams, ip, origin });
      if (out !== undefined) send(res, 200, out);
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      console.error(e);
      send(res, 500, { error: 'Something went wrong on the server' });
    }
  };
}
