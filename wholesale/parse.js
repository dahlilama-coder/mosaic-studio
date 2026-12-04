// Turns a text, email or photo of an order into draft order lines matched to the catalog.
// Uses Claude when an API key is set up; otherwise a rule-based reader that handles typed orders.

// ---------- rule-based reader ----------

const UNIT_WORDS = {
  cs: 'cs', case: 'cs', cases: 'cs', ca: 'cs', bx: 'bx', box: 'bx', boxes: 'bx',
  lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb', '#': 'lb', ea: 'ea', each: 'ea', pc: 'ea', pcs: 'ea',
  dz: 'dz', doz: 'dz', dozen: 'dz', bag: 'bag', bags: 'bag', gal: 'gal', gallon: 'gal', gallons: 'gal',
  pk: 'pk', pack: 'pk', packs: 'pk', bunch: 'bunch', bunches: 'bunch', flat: 'flat', flats: 'flat',
  qt: 'qt', quart: 'qt', quarts: 'qt', tub: 'tub', tubs: 'tub', jar: 'jar', jars: 'jar', can: 'can', cans: 'can',
  bottle: 'btl', bottles: 'btl', btl: 'btl', loaf: 'loaf', loaves: 'loaf', kg: 'kg', oz: 'oz',
};
const NUM_WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, half: 0.5, dozen: 12 };
const STOP = new Set(['of', 'the', 'and', 'please', 'pls', 'plz', 'thanks', 'thank', 'you', 'for', 'some', 'more', 'need', 'needs', 'we', 'i', 'can', 'get', 'us', 'also', 'x', 'order', 'send', 'with', 'to', 'on', 'my', 'our', 'want', 'like', 'would', 'add', 'hi', 'hey', 'hello']);
const SKIP_LINE = /^(hi|hey|hello|thanks|thank you|thx|regards|best|cheers|sent from|--|from:|to:|subject:|date:|on .+ wrote:)/i;

const norm = s => String(s || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9#.\/ ]+/g, ' ').replace(/\s+/g, ' ').trim();
const singular = w => w.length > 3 && w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.length > 3 && /(ch|sh|x|ss|o)es$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w;
const tokens = s => norm(s).split(' ').filter(w => w && !STOP.has(w)).map(singular);

function productIndex(products) {
  return products.map(p => {
    const names = [p.name, p.sku, ...(p.aliases || '').split(/[,;\n]/)].map(x => x.trim()).filter(Boolean);
    return { p, names: names.map(n => ({ text: norm(n), toks: tokens(n) })) };
  });
}

// Similarity between two words: exact, prefix, or one edit apart.
function wordSim(a, b) {
  if (a === b) return 1;
  if (a.length >= 3 && b.length >= 3 && (a.startsWith(b) || b.startsWith(a))) return 0.8;
  if (a.length >= 4 && b.length >= 4 && Math.abs(a.length - b.length) <= 1 && editDistance(a, b) <= 1) return 0.75;
  return 0;
}
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

// Score how well the words of an order line match one catalog name (0..1).
function score(lineToks, name) {
  if (!name.toks.length || !lineToks.length) return 0;
  let hit = 0;
  for (const nt of name.toks) { let best = 0; for (const lt of lineToks) best = Math.max(best, wordSim(lt, nt)); hit += best; }
  let used = 0;
  for (const lt of lineToks) { let best = 0; for (const nt of name.toks) best = Math.max(best, wordSim(lt, nt)); used += best; }
  const recall = hit / name.toks.length, precision = used / lineToks.length;
  return recall * 0.65 + precision * 0.35;
}

export function matchProduct(text, index, preferIds = new Set()) {
  const lt = tokens(text);
  const sku = norm(text);
  let best = null;
  for (const e of index) {
    let s = 0;
    for (const n of e.names) {
      if (n.text === sku || (n.text.length >= 3 && lt.includes(n.text))) { s = Math.max(s, n.text === norm(e.p.sku) ? 1 : 0.97); continue; }
      s = Math.max(s, score(lt, n));
    }
    if (preferIds.has(e.p.id)) s += 0.08;
    if (!best || s > best.score) best = { product: e.p, score: s };
  }
  return best && best.score >= 0.45 ? best : null;
}

// Pull a quantity and unit off an order line: "3 cs romaine", "romaine x3", "romaine - 3 cases", "two flats eggs".
export function splitQty(line) {
  let s = ' ' + line.toLowerCase().replace(/[–—]/g, '-').trim() + ' ';
  let qty = null, unit = null;
  const unitRe = Object.keys(UNIT_WORDS).map(u => u.replace('#', '\\#')).sort((a, b) => b.length - a.length).join('|');
  const num = '(\\d+\\s+\\d+\\/\\d+|\\d+\\s*\\/\\s*\\d+|\\d+(?:\\.\\d+)?)';
  const toNum = t => { t = t.trim(); const m = t.match(/^(\d+)\s+(\d+)\/(\d+)$/); if (m) return +m[1] + m[2] / m[3]; const f = t.match(/^(\d+)\s*\/\s*(\d+)$/); return f ? f[1] / f[2] : parseFloat(t); };
  const tries = [
    new RegExp(`^\\s*(?:[-*•]\\s*)?${num}\\s*(?:x\\s*)?(${unitRe})?\\.?\\s+(?:of\\s+)?`),      // 3 cs romaine / 3x romaine
    new RegExp(`\\s(?:x|qty:?|-|:|=)\\s*${num}\\s*(${unitRe})?\\.?\\s*$`),                       // romaine x3 / romaine - 3 cs
    new RegExp(`\\s${num}\\s*(${unitRe})\\.?\\s*$`),                                              // romaine 3cs
    new RegExp(`\\s${num}\\s*$`),                                                                 // romaine 3
  ];
  for (const re of tries) {
    const m = s.match(re);
    if (m) { qty = toNum(m[1]); unit = m[2] ? UNIT_WORDS[m[2]] : null; s = s.replace(re, ' '); break; }
  }
  if (qty == null) {
    const w = s.match(new RegExp(`^\\s*(a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|half)\\s+(?:(${unitRe})\\s+)?(?:of\\s+)?`));
    if (w) { qty = NUM_WORDS[w[1]]; unit = w[2] ? UNIT_WORDS[w[2]] : null; s = s.replace(w[0], ' '); }
  }
  if (!unit) {
    const u = s.match(new RegExp(`^\\s*(${unitRe})\\.?\\s+(?:of\\s+)?`));
    if (u && qty != null) { unit = UNIT_WORDS[u[1]]; s = s.replace(u[0], ' '); }
  }
  return { qty, unit, text: s.replace(/\s+/g, ' ').trim() };
}

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
export function findDate(text, today = new Date()) {
  const t = text.toLowerCase();
  const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  if (/\btomorrow\b/.test(t)) { const d = new Date(today); d.setDate(d.getDate() + 1); return iso(d); }
  const m = t.match(/\b(?:for|on|by|send|need(?:ed)?|deliver(?:y|ed)?)\s+(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/);
  if (m) { const want = DAYS.findIndex(d => d.startsWith(m[1])); const d = new Date(today); do d.setDate(d.getDate() + 1); while (d.getDay() !== want); return iso(d); }
  const md = t.match(/\b(?:for|on|by)\s+(\d{1,2})\/(\d{1,2})\b/);
  if (md) { const d = new Date(today.getFullYear(), +md[1] - 1, +md[2]); if (d < today) d.setFullYear(d.getFullYear() + 1); return iso(d); }
  return null;
}

export function ruleParse(text, products, preferIds) {
  const index = productIndex(products);
  const lines = [], notes = [];
  const parts = String(text || '').split(/\r?\n|;|,(?![^(]*\))/).map(s => s.trim()).filter(Boolean);
  let po = null;
  for (const part of parts) {
    const pm = part.match(/^(?:po|p\.o\.|purchase order)\s*(?:#|no\.?|number)?\s*:?\s*([a-z0-9-]+)$/i);
    if (pm && /\d/.test(pm[1])) { po = pm[1]; continue; }
    if (SKIP_LINE.test(part) || part.length > 160) { notes.push(part); continue; }
    const { qty, unit, text: rest } = splitQty(part);
    if (!rest) continue;
    const m = matchProduct(rest, index, preferIds);
    if (!m && qty == null) { notes.push(part); continue; }
    lines.push({
      sku: m ? m.product.sku : null, qty: qty ?? 1, unit, text: part,
      confidence: !m || qty == null ? 'low' : m.score >= 0.8 ? 'high' : m.score >= 0.6 ? 'medium' : 'low',
    });
  }
  return { delivery_date: findDate(text), po, notes: notes.filter(n => !SKIP_LINE.test(n)).join(' ').slice(0, 500) || null, lines };
}

// ---------- Claude ----------

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['customer_name', 'delivery_date', 'po', 'notes', 'lines'],
  properties: {
    customer_name: { anyOf: [{ type: 'string' }, { type: 'null' }], description: 'Business or person the order is from, if the message says' },
    delivery_date: { anyOf: [{ type: 'string' }, { type: 'null' }], description: 'Requested delivery date as YYYY-MM-DD, or null' },
    po: { anyOf: [{ type: 'string' }, { type: 'null' }], description: 'Purchase order number, if given' },
    notes: { anyOf: [{ type: 'string' }, { type: 'null' }], description: 'Anything the office should read that is not an order line' },
    lines: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['sku', 'qty', 'unit', 'text', 'confidence'],
        properties: {
          sku: { anyOf: [{ type: 'string' }, { type: 'null' }], description: 'SKU from the catalog, or null when nothing fits' },
          qty: { type: 'number' },
          unit: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          text: { type: 'string', description: 'The line as the customer wrote it' },
          confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
        },
      },
    },
  },
};

function catalogText(products) {
  const rows = products.map(p => `${p.sku}\t${p.name}\t${p.unit}${p.pack ? ' (' + p.pack + ')' : ''}${p.aliases ? '\taka: ' + p.aliases.replace(/\n/g, ', ') : ''}`);
  return 'SKU\tName\tUnit\tOther names\n' + rows.join('\n');
}

let pickedModel = null;
export async function chooseModel(client, configured) {
  if (configured) return configured;
  if (pickedModel) return pickedModel;
  // No model set: use the newest Opus model the account can use.
  const page = await client.models.list({ limit: 50 });
  const ids = (page.data || []).map(m => m.id);
  pickedModel = ids.find(id => /opus/.test(id)) || ids[0];
  if (!pickedModel) throw new Error('No Claude models are available to this API key');
  return pickedModel;
}

export async function aiParse({ client, Anthropic, model, text, image, imageType, products, guide, accountName, today }) {
  // The instructions and catalog stay the same from message to message, so they are cached; everything that changes goes in the user turn.
  const system = `You read wholesale food orders that restaurants and stores send by text message, email or photo, and turn them into order lines for a distributor's office to check.

Match each item to the catalog below by SKU. Customers use shorthand, brand names, misspellings and their own words for products; when a line is ambiguous, prefer the customer's usual items if they are listed. If nothing in the catalog fits, set sku to null and keep the customer's words in text. Use the unit the customer wrote (cs, lb, ea...) or null if none. Do not invent quantities: if a line has no number, use 1 and confidence "low". Use confidence "high" only when both the product and the quantity are clear.

Leave greetings, signatures and chit-chat out of lines; put delivery instructions, substitutions and questions in notes. Turn "tomorrow", "Friday" and the like into a YYYY-MM-DD date, counting from the date given with the message.

Catalog:
${catalogText(products)}`;
  const bySku = new Map(products.map(p => [p.id, p.sku]));
  const usual = guide.map(id => bySku.get(id)).filter(Boolean);
  const context = [
    `Today is ${today}.`,
    accountName ? `This message came from the customer "${accountName}".` : 'The customer is not known yet.',
    usual.length ? `Their usual items: ${usual.join(', ')}.` : '',
  ].filter(Boolean).join('\n');
  const content = [];
  if (image) content.push({ type: 'image', source: { type: 'base64', media_type: imageType, data: Buffer.from(image).toString('base64') } });
  content.push({ type: 'text', text: `${context}\n\n${text ? `Message:\n${text}` : 'The order is in the photo.'}` });

  const response = await client.beta.messages.create({
    model: await chooseModel(client, model),
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
    system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content }],
  });
  if (response.stop_reason === 'refusal') throw new Error('The AI declined to read this message' + (response.stop_details?.explanation ? ': ' + response.stop_details.explanation : ''));
  if (response.stop_reason === 'max_tokens') throw new Error('The order was too long for the AI to finish reading');
  const out = response.content.filter(b => b.type === 'text').map(b => b.text).join('');
  return JSON.parse(out);
}

// Reads a message: Claude if available, otherwise the rule-based reader (text only).
export async function parseOrder({ ai, text, image, imageType, products, guide = [], accountName, today = new Date() }) {
  const todayIso = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  let result, by = 'rules', error = null;
  if (ai) {
    try {
      result = await aiParse({ ...ai, text, image, imageType, products, guide, accountName, today: `${todayIso} (${DAYS[today.getDay()]})` });
      by = 'ai';
    } catch (e) {
      error = describeAiError(e, ai.Anthropic);
    }
  }
  if (!result) {
    if (!text && image) return { result: { lines: [], notes: null, delivery_date: null }, by: 'none', error: error || 'Reading photos needs the AI to be set up (see Settings). Type the order in instead.' };
    result = ruleParse(text, products, new Set(guide));
  }
  const bySku = new Map(products.map(p => [p.sku.toLowerCase(), p]));
  result.lines = (result.lines || []).map(l => {
    const p = l.sku ? bySku.get(String(l.sku).toLowerCase()) : null;
    return { ...l, product_id: p ? p.id : null, sku: p ? p.sku : null, qty: Number(l.qty) > 0 ? Number(l.qty) : 1, confidence: p ? l.confidence : 'low' };
  });
  return { result, by, error };
}

function describeAiError(e, Anthropic) {
  if (Anthropic) {
    if (e instanceof Anthropic.AuthenticationError) return 'The Claude API key was not accepted. Check ANTHROPIC_API_KEY.';
    if (e instanceof Anthropic.PermissionDeniedError) return 'The Claude API key is not allowed to use this model.';
    if (e instanceof Anthropic.RateLimitError) return 'The AI is busy (rate limited). Read with the simple reader instead, or try again in a minute.';
    if (e instanceof Anthropic.BadRequestError) return 'The AI could not take this message: ' + e.message;
    if (e instanceof Anthropic.APIConnectionError) return 'Could not reach the Claude API.';
    if (e instanceof Anthropic.APIError) return `The Claude API returned an error (${e.status}).`;
  }
  return e instanceof SyntaxError ? 'The AI answer could not be read.' : String(e.message || e);
}
