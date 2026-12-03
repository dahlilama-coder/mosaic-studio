// Renders the Mosaic Studio icon (an ink tile holding four coloured squares) to PNGs and a Windows .ico.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const out = path.join(__dirname, '..', 'build'); fs.mkdirSync(out, { recursive: true });
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  const sizes = [16, 24, 32, 48, 64, 128, 256, 512];
  const pngs = {};
  for (const s of sizes) {
    const data = await p.evaluate(s => {
      const c = document.createElement('canvas'); c.width = c.height = s; const x = c.getContext('2d'); const k = s / 256;
      x.fillStyle = '#1d1b2c'; x.beginPath(); x.roundRect(8 * k, 8 * k, 240 * k, 240 * k, 56 * k); x.fill();
      const t = [['#ff5a4e', 44, 44, 0], ['#ffd23f', 134, 44, 1], ['#3bceac', 44, 134, 2], ['#3a86ff', 134, 134, 3]];
      for (const [col, tx, ty, i] of t) { x.fillStyle = col; x.beginPath();
        if (i === 3) x.ellipse((tx + 39) * k, (ty + 39) * k, 39 * k, 39 * k, 0, 0, Math.PI * 2); else x.roundRect(tx * k, ty * k, 78 * k, 78 * k, 16 * k);
        x.fill(); }
      return c.toDataURL('image/png').split(',')[1];
    }, s);
    pngs[s] = Buffer.from(data, 'base64');
    fs.writeFileSync(path.join(out, `icon-${s}.png`), pngs[s]);
  }
  await b.close();
  // ICO with PNG-compressed entries (supported by Windows Vista and later).
  const ico = sizes.filter(s => s <= 256);
  const header = Buffer.alloc(6 + 16 * ico.length); header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(ico.length, 4);
  let offset = header.length; const bodies = [];
  ico.forEach((s, i) => { const d = pngs[s], o = 6 + 16 * i;
    header.writeUInt8(s === 256 ? 0 : s, o); header.writeUInt8(s === 256 ? 0 : s, o + 1); header.writeUInt8(0, o + 2); header.writeUInt8(0, o + 3);
    header.writeUInt16LE(1, o + 4); header.writeUInt16LE(32, o + 6); header.writeUInt32LE(d.length, o + 8); header.writeUInt32LE(offset, o + 12);
    offset += d.length; bodies.push(d); });
  fs.writeFileSync(path.join(out, 'icon.ico'), Buffer.concat([header, ...bodies]));
  console.log('icon written');
})();
