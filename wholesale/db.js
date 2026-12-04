// Database: one SQLite file, opened with Node's built-in driver (no native modules to build).
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const SCHEMA = `
create table if not exists settings (key text primary key, value text);
create table if not exists users (
  id integer primary key, email text not null unique collate nocase, name text not null,
  pass_hash text not null, role text not null check (role in ('admin','staff','rep','customer')),
  account_id integer references accounts(id), active integer not null default 1,
  created_at text not null default (datetime('now')));
create table if not exists sessions (
  token text primary key, user_id integer not null references users(id), expires integer not null);
create table if not exists accounts (
  id integer primary key, name text not null, code text, contact text, phone text, email text,
  address text, rep_id integer references users(id), terms_days integer not null default 30,
  credit_limit integer not null default 0, notes text, inbox_from text, active integer not null default 1,
  created_at text not null default (datetime('now')));
create table if not exists products (
  id integer primary key, sku text not null unique collate nocase, name text not null, category text,
  unit text not null default 'ea', pack text, price integer not null default 0, cost integer not null default 0,
  aliases text, in_stock integer not null default 1, active integer not null default 1);
create table if not exists account_prices (
  account_id integer not null references accounts(id), product_id integer not null references products(id),
  price integer not null, primary key (account_id, product_id));
create table if not exists guide_items (
  account_id integer not null references accounts(id), product_id integer not null references products(id),
  par real, sort integer not null default 0, primary key (account_id, product_id));
create table if not exists orders (
  id integer primary key, account_id integer not null references accounts(id),
  status text not null default 'submitted' check (status in ('draft','submitted','confirmed','delivered','cancelled')),
  source text not null default 'web', delivery_date text, po text, notes text,
  created_by integer references users(id), created_at text not null default (datetime('now')),
  submitted_at text, total integer not null default 0, inbox_id integer);
create table if not exists order_lines (
  id integer primary key, order_id integer not null references orders(id) on delete cascade,
  product_id integer references products(id), description text not null, qty real not null,
  unit text, unit_price integer not null default 0, raw_text text, sort integer not null default 0);
create table if not exists invoices (
  id integer primary key, account_id integer not null references accounts(id), order_id integer references orders(id),
  issued text not null, due text not null, total integer not null,
  status text not null default 'open' check (status in ('open','paid','void')));
create table if not exists payments (
  id integer primary key, account_id integer not null references accounts(id), invoice_id integer references invoices(id),
  amount integer not null, method text not null, ref text, received_at text not null default (datetime('now')),
  note text, created_by integer references users(id));
create table if not exists inbox (
  id integer primary key, channel text not null, from_addr text, subject text, body text,
  image blob, image_type text, received_at text not null default (datetime('now')),
  status text not null default 'new' check (status in ('new','drafted','done','ignored')),
  account_id integer references accounts(id), order_id integer references orders(id),
  parse_json text, parsed_by text, error text);
create index if not exists orders_acct on orders(account_id, created_at);
create index if not exists orders_deliv on orders(delivery_date, status);
create index if not exists lines_order on order_lines(order_id);
create index if not exists inv_acct on invoices(account_id, status);
create index if not exists pay_inv on payments(invoice_id);
`;

export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('pragma journal_mode = wal; pragma foreign_keys = on; pragma busy_timeout = 5000;');
  db.exec(SCHEMA);
  return wrap(db);
}

// Small helpers on top of the raw driver.
function wrap(db) {
  const cache = new Map();
  const st = sql => { let s = cache.get(sql); if (!s) { s = db.prepare(sql); cache.set(sql, s); } return s; };
  const clean = args => args.map(a => a === undefined ? null : typeof a === 'boolean' ? (a ? 1 : 0) : a);
  return {
    raw: db,
    all: (sql, ...a) => st(sql).all(...clean(a)).map(r => ({ ...r })),
    get: (sql, ...a) => { const r = st(sql).get(...clean(a)); return r ? { ...r } : undefined; },
    run: (sql, ...a) => { const r = st(sql).run(...clean(a)); return { id: Number(r.lastInsertRowid), changes: Number(r.changes) }; },
    exec: sql => db.exec(sql),
    tx(fn) {
      db.exec('begin immediate');
      try { const r = fn(); db.exec('commit'); return r; } catch (e) { db.exec('rollback'); throw e; }
    },
    setting(key, fallback = '') { const r = st('select value from settings where key=?').get(key); return r ? r.value : fallback; },
    setSetting(key, value) { st('insert into settings(key,value) values(?,?) on conflict(key) do update set value=excluded.value').run(key, String(value ?? '')); },
    close: () => db.close(),
  };
}

export const orderNo = id => 'SO-' + (1000 + id);
export const invoiceNo = id => 'INV-' + (1000 + id);
