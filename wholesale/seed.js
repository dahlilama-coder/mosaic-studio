// Fills an empty database with a demo catalog, customers and four months of order history, so every screen has something to show.
// Run: npm run demo   (uses DATABASE_FILE, like the server)
import { openDb, orderNo } from './db.js';
import { hashPassword } from './app.js';

export function seed(db, { today = new Date(), password = 'demo1234' } = {}) {
  if (db.get('select 1 from products limit 1')) throw new Error('This database already has products. Demo data only goes into an empty database.');
  const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const day = n => { const d = new Date(today); d.setDate(d.getDate() + n); return d; };
  let r = 7;
  const rand = () => (r = (r * 16807) % 2147483647) / 2147483647;

  const P = [
    // sku, name, category, unit, pack, price, cost, aliases
    ['PR101', 'Romaine hearts', 'Produce', 'cs', '3 x 6 ct', 3450, 2600, 'romaine, rom hearts'],
    ['PR102', 'Iceberg lettuce', 'Produce', 'cs', '24 ct', 2995, 2200, 'iceberg, head lettuce'],
    ['PR103', 'Spring mix', 'Produce', 'cs', '3 lb', 1875, 1300, 'mesclun, spring greens, mixed greens'],
    ['PR104', 'Roma tomatoes', 'Produce', 'cs', '25 lb', 3250, 2400, 'romas, plum tomatoes'],
    ['PR105', 'Yellow onions, jumbo', 'Produce', 'bag', '50 lb', 2895, 2000, 'onions, yellow onion'],
    ['PR106', 'Red onions', 'Produce', 'bag', '25 lb', 2450, 1700, 'red onion'],
    ['PR107', 'Russet potatoes 70 ct', 'Produce', 'cs', '50 lb', 3195, 2300, 'potatoes, russets, bakers'],
    ['PR108', 'Lemons 115 ct', 'Produce', 'cs', '115 ct', 4250, 3100, 'lemons'],
    ['PR109', 'Limes 175 ct', 'Produce', 'cs', '175 ct', 3895, 2800, 'limes'],
    ['PR110', 'Hass avocados 48 ct', 'Produce', 'cs', '48 ct', 6250, 4800, 'avocados, avos'],
    ['PR111', 'Cilantro', 'Produce', 'cs', '30 bunch', 2250, 1500, 'cilantro bunches'],
    ['PR112', 'Garlic, peeled', 'Produce', 'jar', '5 lb', 1795, 1200, 'peeled garlic'],
    ['PR113', 'Jalapeños', 'Produce', 'cs', '10 lb', 1650, 1100, 'jalapenos, japs'],
    ['PR114', 'Carrots, jumbo', 'Produce', 'bag', '25 lb', 1895, 1300, 'carrots'],
    ['DY201', 'Whole milk', 'Dairy', 'cs', '4 x 1 gal', 1795, 1350, 'milk, whole milk gallons'],
    ['DY202', 'Heavy cream 40%', 'Dairy', 'cs', '12 x 1 qt', 4350, 3300, 'heavy cream, cream, hvy cream'],
    ['DY203', 'Butter, unsalted', 'Dairy', 'cs', '36 x 1 lb', 12950, 10400, 'butter, unsalted butter'],
    ['DY204', 'Large eggs, grade AA', 'Dairy', 'cs', '15 dz', 5450, 4300, 'eggs, large eggs, flat of eggs'],
    ['DY205', 'Shredded mozzarella', 'Dairy', 'cs', '4 x 5 lb', 6850, 5400, 'mozz, mozzarella, shredded mozz'],
    ['DY206', 'Parmesan, grated', 'Dairy', 'cs', '2 x 5 lb', 7995, 6300, 'parm, parmesan'],
    ['DY207', 'Cheddar, sliced', 'Dairy', 'cs', '4 x 2.5 lb', 5250, 4100, 'cheddar slices, sliced cheddar'],
    ['MT301', 'Chicken breast, boneless', 'Meat', 'cs', '40 lb', 13600, 11200, 'chicken breast, bnls chicken, chix breast'],
    ['MT302', 'Chicken wings, jumbo', 'Meat', 'cs', '40 lb', 11800, 9500, 'wings, chicken wings'],
    ['MT303', 'Ground beef 80/20', 'Meat', 'cs', '4 x 10 lb', 17900, 14800, 'ground beef, burger, 80/20'],
    ['MT304', 'Bacon, thick cut', 'Meat', 'cs', '15 lb', 8950, 7200, 'bacon'],
    ['MT305', 'Pork shoulder, bone-in', 'Meat', 'lb', 'about 8 lb each', 289, 210, 'pork butt, pork shoulder'],
    ['DG401', 'Fryer oil, soybean', 'Dry goods', 'jug', '35 lb', 4895, 3900, 'fryer oil, oil, frying oil'],
    ['DG402', 'All-purpose flour', 'Dry goods', 'bag', '50 lb', 2650, 1900, 'flour, ap flour'],
    ['DG403', 'Granulated sugar', 'Dry goods', 'bag', '50 lb', 3150, 2400, 'sugar'],
    ['DG404', 'Kosher salt', 'Dry goods', 'cs', '9 x 3 lb', 3250, 2300, 'salt, kosher salt'],
    ['DG405', 'Crushed tomatoes #10', 'Dry goods', 'cs', '6 x #10 can', 3895, 2900, 'crushed toms, crushed tomatoes, #10 tomatoes'],
    ['DG406', 'Long grain rice', 'Dry goods', 'bag', '50 lb', 3495, 2600, 'rice'],
    ['DG407', 'Spaghetti', 'Dry goods', 'cs', '20 lb', 2195, 1600, 'pasta, spaghetti'],
    ['DG408', 'Flour tortillas 12"', 'Dry goods', 'cs', '6 x 12 ct', 2495, 1800, 'tortillas, flour tortillas'],
    ['BK501', 'Brioche buns 4"', 'Bakery', 'cs', '8 x 12 ct', 3995, 3000, 'brioche, buns, burger buns'],
    ['BK502', 'Sourdough loaf, sliced', 'Bakery', 'cs', '6 loaves', 2795, 2000, 'sourdough, bread'],
    ['FZ601', 'French fries 3/8" straight', 'Frozen', 'cs', '6 x 5 lb', 3795, 2900, 'fries, french fries, frozen fries'],
    ['FZ602', 'Sweet potato fries', 'Frozen', 'cs', '6 x 2.5 lb', 4495, 3400, 'sweet potato fries, spf'],
    ['PP701', 'To-go clamshell 9x9', 'Paper', 'cs', '200 ct', 4295, 3200, 'clamshells, to go boxes'],
    ['PP702', 'Nitrile gloves, large', 'Paper', 'cs', '10 x 100', 5995, 4600, 'gloves, large gloves'],
  ];
  const pid = {};
  for (const [sku, name, category, unit, pack, price, cost, aliases] of P)
    pid[sku] = db.run('insert into products(sku,name,category,unit,pack,price,cost,aliases) values(?,?,?,?,?,?,?,?)', sku, name, category, unit, pack, price, cost, aliases).id;
  db.run('update products set in_stock=0 where sku=?', 'PR110');

  const user = (email, name, role, account_id = null) => db.run('insert into users(email,name,pass_hash,role,account_id) values(?,?,?,?,?)', email, name, hashPassword(password), role, account_id).id;
  if (!db.get("select 1 from users where role='admin'")) user('admin@example.com', 'Office Admin', 'admin');
  user('office@example.com', 'Pat (office)', 'staff');
  const rep1 = user('rep@example.com', 'Sam Rivera', 'rep');
  const rep2 = user('rep2@example.com', 'Jordan Lee', 'rep');

  const A = [
    // name, code, contact, phone, rep, terms, pattern: [every N days, items {sku:[qty, chance]}], stop: {sku: days ago it stopped}, quietFor
    ['Harbor Street Grill', 'HSG', 'Maria Lopez', '(555) 201-4410', rep1, 14, 3, { PR101: [2, .9], PR104: [1, .8], PR105: [1, .5], DY202: [1, .7], DY203: [1, .4], MT301: [1, .9], MT303: [1, .8], BK501: [2, .8], FZ601: [3, .95], DG401: [2, .7], PP701: [1, .3] }, { DY204: 40 }, 0],
    ['Casa Verde Taqueria', 'CVT', 'Luis Ortega', '(555) 201-7782', rep1, 7, 4, { PR109: [1, .9], PR110: [2, .9], PR111: [1, .95], PR113: [1, .7], PR106: [1, .6], PR104: [2, .8], MT305: [40, .8], DG408: [3, .9], DG406: [1, .4], DY207: [1, .3] }, {}, 12],
    ['Little Oak Café', 'LOC', 'Dana Whitfield', '(555) 201-3321', rep1, 30, 5, { DY201: [2, .95], DY202: [1, .6], DY204: [1, .9], DY203: [1, .7], BK502: [2, .9], PR103: [1, .8], MT304: [1, .7], DG402: [1, .3], DG403: [1, .3] }, { PR108: 45 }, 0],
    ['Nonna Rosa Pizzeria', 'NRP', 'Tony Russo', '(555) 201-9010', rep2, 30, 4, { DY205: [3, .95], DY206: [1, .6], DG405: [2, .9], DG402: [2, .8], DG407: [1, .6], PR105: [1, .5], PR112: [1, .5], MT302: [1, .7], PP701: [1, .5] }, {}, 0],
    ['Westside Market Deli', 'WMD', 'Grace Kim', '(555) 201-5560', rep2, 14, 7, { PR101: [1, .6], DY207: [2, .9], MT303: [1, .4], BK502: [3, .9], PR104: [1, .6], PP702: [1, .5], PP701: [1, .4] }, {}, 0],
  ];
  const acc = [];
  for (const [name, code, contact, phone, rep, terms, every, items, stops, quiet] of A) {
    const id = db.run('insert into accounts(name,code,contact,phone,email,address,rep_id,terms_days,inbox_from) values(?,?,?,?,?,?,?,?,?)',
      name, code, contact, phone, code.toLowerCase() + '@example.com', `${100 + acc.length * 37} Main St\nSpringfield`, rep, terms, phone).id;
    acc.push({ id, name, every, items, stops, quiet, terms });
    // Two lines of special pricing and an order guide from the account's usual items.
    const skus = Object.keys(items);
    db.run('insert into account_prices values(?,?,?)', id, pid[skus[0]], Math.round(P.find(p => p[0] === skus[0])[5] * 0.95));
    skus.slice(0, 6).forEach((s, i) => db.run('insert into guide_items values(?,?,?,?)', id, pid[s], items[s][0], i));
  }
  user('orders@harborstreetgrill.example', 'Maria Lopez', 'customer', acc[0].id);
  user('luis@casaverde.example', 'Luis Ortega', 'customer', acc[1].id);

  const price = (accountId, productId) => db.get('select coalesce(ap.price,p.price) p from products p left join account_prices ap on ap.product_id=p.id and ap.account_id=? where p.id=?', accountId, productId).p;
  // 120 days of history.
  for (const a of acc) {
    for (let d = -120 + Math.floor(rand() * a.every); d <= -1 - a.quiet; d += a.every + (rand() < 0.2 ? 1 : 0)) {
      const lines = [];
      for (const [sku, [qty, chance]] of Object.entries(a.items)) if (rand() < chance) lines.push([sku, Math.max(1, Math.round(qty * (0.7 + rand() * 0.7)))]);
      for (const [sku, ago] of Object.entries(a.stops)) if (-d > ago && rand() < 0.85) lines.push([sku, 1]);
      if (!lines.length) continue;
      const deliv = iso(day(d));
      const status = d < -2 ? 'delivered' : 'confirmed';
      const oid = db.run('insert into orders(account_id,status,source,delivery_date,created_at,submitted_at) values(?,?,?,?,?,?)', a.id, status, rand() < 0.6 ? 'web' : rand() < 0.5 ? 'inbox' : 'rep', deliv, deliv + ' 08:00:00', deliv + 'T08:00:00Z').id;
      let total = 0;
      lines.forEach(([sku, q], i) => { const p = db.get('select * from products where sku=?', sku); const up = price(a.id, p.id); total += q * up; db.run('insert into order_lines(order_id,product_id,description,qty,unit,unit_price,sort) values(?,?,?,?,?,?,?)', oid, p.id, p.name, q, p.unit, up, i); });
      db.run('update orders set total=? where id=?', total, oid);
      if (status === 'delivered') {
        const due = iso(new Date(day(d).getTime() + a.terms * 86400000));
        const inv = db.run('insert into invoices(account_id,order_id,issued,due,total) values(?,?,?,?,?)', a.id, oid, deliv, due, total).id;
        // Most invoices get paid near their due date; Casa Verde runs late.
        const lateBy = a.name.startsWith('Casa') ? 25 : 3;
        const paidOn = new Date(day(d).getTime() + (a.terms + lateBy * rand()) * 86400000);
        if (paidOn < day(-1) && rand() < 0.95) { db.run('insert into payments(account_id,invoice_id,amount,method,ref,received_at) values(?,?,?,?,?,?)', a.id, inv, total, rand() < 0.6 ? 'check' : 'ach', 'CK' + (1000 + inv), iso(paidOn) + ' 10:00:00'); db.run("update invoices set status='paid' where id=?", inv); }
      }
    }
  }
  // Orders waiting for the office, and two messages in the inbox.
  let n = 1; while ([0, 6].includes(day(n).getDay())) n++;
  const next = iso(day(n));
  for (const [a, lines] of [[acc[0], [['PR101', 2], ['MT301', 1], ['FZ601', 3]]], [acc[3], [['DY205', 3], ['DG405', 2]]]]) {
    const oid = db.run("insert into orders(account_id,status,source,delivery_date,submitted_at) values(?,'submitted','web',?,?)", a.id, next, new Date().toISOString()).id;
    let total = 0;
    lines.forEach(([sku, q], i) => { const p = db.get('select * from products where sku=?', sku); const up = price(a.id, p.id); total += q * up; db.run('insert into order_lines(order_id,product_id,description,qty,unit,unit_price,sort) values(?,?,?,?,?,?,?)', oid, p.id, p.name, q, p.unit, up, i); });
    db.run('update orders set total=? where id=?', total, oid);
  }
  db.run("insert into inbox(channel,from_addr,body,account_id,status) values('text',?,?,?,'new')", '(555) 201-3321', 'Hi its Dana from Little Oak. For tomorrow pls:\n2 cs milk\n1 cream\n1 case eggs\n3 sourdough\nspring mix x1\nThanks!', acc[2].id);
  db.run("insert into inbox(channel,from_addr,subject,body,status) values('email',?,?,?,'new')", 'grace@westsidemarket.example', 'Order for Friday', 'Hello,\n\nPlease send Friday:\n- 2 cs cheddar slices\n- 3 sourdough\n- 1 box large gloves\n- 1 cs roma tomatoes\n\nPO 4471\n\nGrace Kim\nWestside Market Deli');
  return { password, orders: db.get('select count(*) n from orders').n, first: orderNo(1) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const db = openDb(process.env.DATABASE_FILE || './data/wholesale.db');
  try {
    const r = seed(db);
    console.log(`Demo data added: ${r.orders} orders.\nSign in with any of these (password: ${r.password}):\n  admin@example.com (admin)\n  office@example.com (office staff)\n  rep@example.com (sales rep)\n  orders@harborstreetgrill.example (customer)`);
  } catch (e) { console.error(e.message); process.exit(1); }
}
