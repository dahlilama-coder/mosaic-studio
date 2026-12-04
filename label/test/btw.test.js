// Tests for btw.js, the BarTender (.btw) reader, on a small file built here in the same layout as BarTender 2016's.
// Run: node --test label/test
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const BTW = require('../btw.js');

// ---- building blocks
const u32 = v => { const b = Buffer.alloc(4); b.writeInt32LE(v); return b; };
const u16 = v => { const b = Buffer.alloc(2); b.writeInt16LE(v); return b; };
const str = s => { const t = Buffer.from(s, 'utf16le'), n = s.length; return Buffer.concat([Buffer.from([0xff, 0xfe, 0xff]), n < 255 ? Buffer.from([n]) : Buffer.from([0xff, n & 255, n >> 8]), t]); };
const GUID = Buffer.from('8be69ce282d62b46963519dc91a038ff', 'hex');
const MASK = '(???) ???-????';
const boxOptions = () => Buffer.concat([str('Box Options'), str(''), Buffer.from([1]), str(''), u32(0), str(''), Buffer.alloc(24), str('Box 1'), GUID, Buffer.alloc(12)]);

// A text object: value, then a 328-byte block whose fields are counted back from "Box Options".
function textObj(name, value, o) {
  const blk = Buffer.alloc(328);
  const put = (back, buf) => buf.copy(blk, 328 - back);
  put(307, u32(o.fixed ? 1 : 0)); put(303, u32(o.align || 0)); put(295, u32(o.width || 1334));
  put(177, u32(-Math.round(o.size * 20))); put(161, u32(o.bold ? 700 : 400)); blk[328 - 157] = o.italic ? 1 : 0;
  Buffer.from((o.face || 'Arial') + '\0', 'utf16le').copy(blk, 328 - 149);
  put(76, u32(Math.round((o.scale || 1) * 1000))); put(20, u32(o.x)); put(16, u32(o.y));
  return Buffer.concat([str(name), GUID, Buffer.alloc(40), str(MASK), str(''), Buffer.from([0xff, 0xff, 0xff, 0xff]), str(value), blk, boxOptions()]);
}
// A 2 × 2 24-bit bitmap: red, green / blue, white (rows are stored bottom-up).
function bmp() {
  const row = (a, b) => Buffer.concat([Buffer.from([...a, ...b]), Buffer.alloc(2)]);
  const px = Buffer.concat([row([255, 0, 0], [255, 255, 255]), row([0, 0, 255], [0, 255, 0])]);
  const head = Buffer.alloc(54); head.write('BM'); head.writeUInt32LE(54 + px.length, 2); head.writeUInt32LE(54, 10); head.writeUInt32LE(40, 14);
  head.writeInt32LE(2, 18); head.writeInt32LE(2, 22); head.writeUInt16LE(1, 26); head.writeUInt16LE(24, 28);
  return Buffer.concat([head, px]);
}
function pictureObj(name, o) {
  const b = bmp();
  return Buffer.concat([str(name), GUID, Buffer.alloc(30), u32(0), u32(o.nw), u32(o.nh), Buffer.from([0xff, 0xff, 0xff, 0xff]), u32(1), str(''),
    str('BMP'), str(''), str(''), str(''), u32(1), u32(1), u32(0), u32(1), u32(1), u32(o.h), u32(o.w), u32(1000), Buffer.alloc(10),
    str('C:\\Temp\\BTW{0}.TMP'), str('BMP'), u32(b.length), b, Buffer.alloc(8), u32(o.x), u32(o.y), Buffer.alloc(12), boxOptions()]);
}
function devmode() {
  const d = Buffer.alloc(220); Buffer.from('Test Printer 300dpi', 'utf16le').copy(d, 0);
  d.writeUInt16LE(0x0401, 64); d.writeUInt16LE(220, 68); d.writeUInt32LE(1 | 2 | 4 | 8 | 0x400, 72);
  d.writeInt16LE(2, 76); d.writeInt16LE(256, 78); d.writeInt16LE(1524, 80); d.writeInt16LE(1016, 82); d.writeInt16LE(300, 90);
  return d;
}
function makeBTW({ w = 6000, h = 4000, size = '6" x 4"' } = {}) {
  const doc = Buffer.concat([str('BarTender'), str('idbtlf'), Buffer.alloc(16), str('Test Printer 300dpi (Copy 2)'), Buffer.alloc(5), devmode(), Buffer.alloc(40),
    str('<?xml version="1.0" encoding="utf-8"?>\r\n<DatabaseSetup />'), Buffer.from('00000000ffff00010000', 'hex'), u32(w), u32(h), u32(1), Buffer.alloc(16), u32(w), u32(h), Buffer.alloc(40),
    str('Use Printer Settings'), Buffer.alloc(10), Buffer.from([0xff, 0xff, 0xff, 0xff]), u32(125), Buffer.alloc(6), str('PredefinedStocksPage'), Buffer.alloc(20),
    textObj('Text 1', 'HEADLINE', { size: 22, bold: true, fixed: true, align: 1, width: 2500, scale: 0.85, x: -20, y: 800 }),
    textObj('Text 2', 'Weight: ____ kg', { size: 14.5, bold: true, scale: 0.9, x: 3500, y: 3000 }),
    textObj('Text 3', 'ON THE SIDE', { size: 10, x: -4000, y: 500 }),
    pictureObj('Picture 1', { nw: 2400, nh: 800, w: 3000, h: 1000, x: 600, y: 50 }),
    Buffer.alloc(64)]);
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from('0000000d49484452', 'hex'), Buffer.alloc(17)]);
  const header = '\r\nBar Tender Format File\r\n(c) Seagull Scientific, Inc.\r\n-----\r\nApplication: Version=2016 R9; Build=3160\r\nDocument: CompatibleVersion=2016 R1; ArchiveVersion=88734\r\n' +
    `<Metadata><TemplateSize>${size}</TemplateSize><Printer>Test Printer 300dpi</Printer><Title>Test label</Title></Metadata>\r\n-----\r\n`;
  return Buffer.concat([Buffer.from(header, 'latin1'), Buffer.from([0x1a]), u32(88734), u32(2), u32(0), u32(88734), u32(100), u32(10002), str(''), u32(0),
    u32(png.length), png, u32(png.length), png, Buffer.from([0, 1]), zlib.deflateSync(doc)]);
}

// ---- tests
test('reads the label size, corner radius and printer settings', async () => {
  const r = await BTW.read(makeBTW());
  assert.equal(r.title, 'Test label');
  assert.equal(r.w, 6); assert.equal(r.h, 4);
  assert.equal(r.radius, 0.125);
  assert.deepEqual({ ...r.printer, name: undefined }, { name: undefined, landscape: true, paperH: 6, paperW: 4, dpi: 300 });
  assert.ok(r.preview && r.preview[0] === 0x89);
});

test('reads text: font, size, bold, letter width, paragraph width and alignment, position', async () => {
  const r = await BTW.read(makeBTW());
  const head = r.objects.find(o => o.value === 'HEADLINE');
  assert.equal(head.kind, 'text'); assert.equal(head.face, 'Arial'); assert.equal(head.size, 22); assert.equal(head.bold, true);
  assert.equal(head.scale, 0.85); assert.equal(head.fixed, true); assert.equal(head.align, 'center'); assert.equal(head.w, 2.5);
  assert.ok(Math.abs(head.x - (-0.02 + BTW.ORIGIN)) < 1e-9); assert.ok(Math.abs(head.y - (0.8 + BTW.ORIGIN)) < 1e-9);
  const wt = r.objects.find(o => o.value.startsWith('Weight'));
  assert.equal(wt.size, 14.5); assert.equal(wt.fixed, false); assert.equal(wt.align, 'left'); assert.equal(wt.scale, 0.9);
});

test('leaves out objects parked outside the label', async () => {
  const r = await BTW.read(makeBTW());
  assert.equal(r.objects.length, 3);
  assert.deepEqual(r.skipped.map(o => o.value), ['ON THE SIDE']);
  assert.deepEqual(r.warnings, []);
});

test('reads pictures: shown size, position and the bitmap itself', async () => {
  const r = await BTW.read(makeBTW());
  const p = r.objects.find(o => o.kind === 'picture');
  assert.equal(p.w, 3); assert.equal(p.h, 1);
  assert.ok(Math.abs(p.x - (0.6 + BTW.ORIGIN)) < 1e-9);
  assert.equal(p.image.w, 2); assert.equal(p.image.h, 2);
  // top row red, green; bottom row blue, white; all solid
  assert.deepEqual([...p.image.rgba], [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]);
});

test('peek reads the title, size and preview from the start of a file only', () => {
  const f = makeBTW({ size: '100 mm x 50 mm' });
  const p = BTW.peek(f.subarray(0, 900));
  assert.equal(p.title, 'Test label');
  assert.ok(Math.abs(p.w - 100 / 25.4) < 1e-9 && Math.abs(p.h - 50 / 25.4) < 1e-9);
  assert.ok(p.preview);
});

test('refuses files that are not BarTender labels', async () => {
  await assert.rejects(BTW.read(Buffer.from('{"app":"mosaic-label"}')), /isn’t a BarTender label file/);
});

test('turns rich text into plain text', () => {
  const r = BTW.rtfToText('{\\rtf1\\deff0{\\fonttbl{\\f0 Arial;}}\\f0\\fs20\\b Contains:\\b0  milk\\par wheat}');
  assert.equal(r.text, 'Contains: milk\nwheat'); assert.equal(r.size, 10);
});
