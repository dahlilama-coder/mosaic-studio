import { test } from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { splitQty, ruleParse, findDate, parseOrder } from '../parse.js';

const products = [
  { id: 1, sku: 'PR101', name: 'Romaine hearts', unit: 'cs', aliases: 'romaine, rom hearts' },
  { id: 2, sku: 'DY202', name: 'Heavy cream 40%', unit: 'cs', aliases: 'heavy cream, cream, hvy cream' },
  { id: 3, sku: 'FZ601', name: 'French fries 3/8" straight', unit: 'cs', aliases: 'fries' },
  { id: 4, sku: 'DY204', name: 'Large eggs, grade AA', unit: 'cs', aliases: 'eggs' },
  { id: 5, sku: 'MT301', name: 'Chicken breast, boneless', unit: 'cs', aliases: 'chicken breast, chix breast' },
  { id: 6, sku: 'MT302', name: 'Chicken wings, jumbo', unit: 'cs', aliases: 'wings' },
  { id: 7, sku: 'PR104', name: 'Roma tomatoes', unit: 'cs', aliases: 'romas' },
];

test('quantities and units in the ways people write them', () => {
  assert.deepEqual(splitQty('3 cs romaine'), { qty: 3, unit: 'cs', text: 'romaine' });
  assert.deepEqual(splitQty('romaine x3'), { qty: 3, unit: null, text: 'romaine' });
  assert.deepEqual(splitQty('Romaine - 2 cases'), { qty: 2, unit: 'cs', text: 'romaine' });
  assert.deepEqual(splitQty('two flats eggs'), { qty: 2, unit: 'flat', text: 'eggs' });
  assert.deepEqual(splitQty('- 1/2 case cream'), { qty: 0.5, unit: 'cs', text: 'cream' });
  assert.deepEqual(splitQty('chicken breast 40#'), { qty: 40, unit: 'lb', text: 'chicken breast' });
  assert.deepEqual(splitQty('1 1/2 cs fries'), { qty: 1.5, unit: 'cs', text: 'fries' });
  assert.equal(splitQty('ketchup').qty, null);
});

test('matching shorthand and misspellings to the catalog', () => {
  const r = ruleParse('hey its luis\n2cs romain\n1 hvy cream\nchix breast x 2\nwings: 3\n3 roma tomatos\nfries\nthanks!', products);
  assert.deepEqual(r.lines.map(l => [l.sku, l.qty]), [['PR101', 2], ['DY202', 1], ['MT301', 2], ['MT302', 3], ['PR104', 3], ['FZ601', 1]]);
  assert.equal(r.lines.at(-1).confidence, 'low', 'no quantity given');
  assert.equal(r.lines[0].confidence, 'high');
});

test('unknown items are kept for a person to pick', () => {
  const r = ruleParse('2 cs ketchup packets', products);
  assert.equal(r.lines.length, 1); assert.equal(r.lines[0].sku, null);
});

test('delivery days', () => {
  const thu = new Date('2026-12-03T10:00:00');
  assert.equal(findDate('for tomorrow pls', thu), '2026-12-04');
  assert.equal(findDate('order for monday', thu), '2026-12-07');
  assert.equal(findDate('deliver thurs', thu), '2026-12-10');
  assert.equal(findDate('on 1/5', thu), '2027-01-05');
  assert.equal(findDate('please send friday:', thu), '2026-12-04');
  assert.equal(findDate('just the usual', thu), null);
});

// A stand-in for the Claude API client.
function fakeClient(reply) {
  const calls = [];
  return {
    calls,
    models: { list: async () => ({ data: [{ id: 'model-a-opus' }, { id: 'model-b' }] }) },
    beta: { messages: { create: async req => { calls.push(req); if (reply instanceof Error) throw reply; return reply; } } },
  };
}

test('AI reading: request shape and mapping the answer back to products', async () => {
  const answer = { customer_name: 'Harbor', delivery_date: '2026-12-05', po: '77', notes: 'Back door', lines: [{ sku: 'pr101', qty: 2, unit: 'cs', text: '2 rom', confidence: 'high' }, { sku: 'NOPE', qty: 1, unit: null, text: 'mystery', confidence: 'high' }] };
  const client = fakeClient({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(answer) }] });
  const r = await parseOrder({ ai: { client, Anthropic, model: null }, text: '2 rom', image: Buffer.from('xx'), imageType: 'image/jpeg', products, guide: [1], accountName: 'Harbor' });
  assert.equal(r.by, 'ai');
  assert.deepEqual(r.result.lines.map(l => [l.product_id, l.sku, l.confidence]), [[1, 'PR101', 'high'], [null, null, 'low']]);
  const req = client.calls[0];
  assert.equal(req.model, 'model-a-opus', 'picks the newest Opus when no model is set');
  assert.deepEqual(req.betas, ['server-side-fallback-2026-07-01']);
  assert.equal(req.fallbacks, 'default');
  assert.equal(req.output_config.format.type, 'json_schema');
  assert.equal(req.thinking, undefined);
  assert.equal(req.messages[0].content[0].type, 'image');
  assert.equal(req.messages[0].content[0].source.data, Buffer.from('xx').toString('base64'));
  assert.match(req.system[0].text, /PR101\tRomaine hearts\tcs\taka: romaine, rom hearts\n/);
  assert.deepEqual(req.system[0].cache_control, { type: 'ephemeral' });
  assert.doesNotMatch(req.system[0].text, /Harbor|Today is/, 'nothing that changes per message is in the cached part');
  assert.match(req.messages[0].content[1].text, /Their usual items: PR101\./);
});

test('AI problems fall back to the simple reader with a message', async () => {
  const refusal = fakeClient({ stop_reason: 'refusal', stop_details: { explanation: 'nope' }, content: [] });
  let r = await parseOrder({ ai: { client: refusal, Anthropic, model: 'm' }, text: '2 cs romaine', products });
  assert.equal(r.by, 'rules'); assert.match(r.error, /declined/); assert.equal(r.result.lines[0].sku, 'PR101');
  const limited = fakeClient(new Anthropic.RateLimitError(429, { type: 'error', error: { type: 'rate_limit_error', message: 'slow' } }, 'slow', new Headers()));
  r = await parseOrder({ ai: { client: limited, Anthropic, model: 'm' }, text: '2 cs romaine', products });
  assert.equal(r.by, 'rules'); assert.match(r.error, /busy/);
});
