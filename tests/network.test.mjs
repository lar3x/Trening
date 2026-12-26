import test from 'node:test';
import assert from 'node:assert/strict';
import './setup.mjs';
const ai = await import('../js/meal-ai.js');
const off = await import('../js/off.js');

const CLAUDE = 'sk-ant-api03-' + 'x'.repeat(40);
const GEMINI = 'AIza' + 'x'.repeat(35);
const photo = 'data:image/jpeg;base64,/9j/AAAA';
let sent = null;
const reply = (body, status = 200) => { globalThis.fetch = async (url, opts) => { sent = { url, ...opts }; return new Response(JSON.stringify(body), { status }); }; };
const meal = { is_food: true, name: 'Riž s piščancem', note: 'Olje.', items: [{ name: 'Riž', grams: 150, kcal: 195, protein: 4, carbs: 42, fat: 0.5 }, { name: 'Pokvarjeno', grams: 0, kcal: 1, protein: 1, carbs: 1, fat: 1 }] };
const claude = (x, stop = 'end_turn') => ({ stop_reason: stop, model: 'claude-opus-5-5', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify(x) }], usage: { input_tokens: 2000, output_tokens: 500 } });
const gemini = (x) => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(x) }] } }], usageMetadata: { promptTokenCount: 2000, candidatesTokenCount: 500 } });
const code = (c) => (e) => e.code === c;

test('ključ določi ponudnika in gre samo k njemu', async () => {
  assert.equal(ai.providerOf(CLAUDE), 'claude');
  assert.equal(ai.providerOf(GEMINI), 'gemini');
  for (const bad of ['', 'kratek', 'sk-proj-' + 'x'.repeat(40), 'sk-ant-prekratek']) assert.equal(ai.providerOf(bad), null);
  reply(claude(meal)); await ai.estimateMeal({ photo, key: CLAUDE });
  assert.equal(new URL(sent.url).host, 'api.anthropic.com');
  reply(gemini(meal)); await ai.estimateMeal({ photo, key: GEMINI });
  assert.equal(new URL(sent.url).host, 'generativelanguage.googleapis.com');
  assert.ok(!sent.url.includes(GEMINI));
});

test('ocena obroka: samo veljavne sestavine, cena, popravek', async () => {
  reply(claude(meal));
  const r = await ai.estimateMeal({ photo, key: CLAUDE, correction: 'to je kuskus', previous: [{ name: 'Riž', qty: 120 }] });
  assert.deepEqual(r.items.map((i) => i.name), ['Riž']);
  assert.equal(r.usd, (2000 * 4 + 500 * 20) / 1e6);
  assert.match(JSON.parse(sent.body).messages[0].content[1].text, /Riž 120 g[^]*to je kuskus/);
});

test('napake ocene', async () => {
  const run = () => ai.estimateMeal({ photo, key: CLAUDE });
  reply(claude(meal, 'refusal')); await assert.rejects(run, code('refusal'));
  reply(claude(meal, 'max_tokens')); await assert.rejects(run, code('server'));
  reply(claude({ ...meal, is_food: false })); await assert.rejects(run, code('nofood'));
  reply({ error: { message: 'invalid x-api-key' } }, 401); await assert.rejects(run, code('key'));
  reply({ error: { message: 'Your credit balance is too low' } }, 400); await assert.rejects(run, code('credit'));
  reply({ error: { message: 'x' } }, 529); await assert.rejects(run, code('server'));
});

test('izdelek: manjkajoče je prazno, znamka iz iskanja je berljiva', () => {
  assert.deepEqual(off.parseProduct({ product_name: ' Skuta ', brands: ['xx:mu-cuisine'], nutriments: { 'energy-kj_100g': 418.4, proteins_100g: 12 } }),
    { name: 'Skuta', brand: 'mu cuisine', kcal: 100, protein: 12, carbs: null, fat: null, servingGrams: null, liquid: false });
});

test('iskanje izdelkov: slovenski naprej, brez neuporabnih, posebni znaki ne gredo v poizvedbo', async () => {
  const hit = (c, name, kcal) => ({ code: c, product_name: name, nutriments: { 'energy-kcal_100g': kcal } });
  reply({ hits: [hit('5400119538442', 'Skyr', 62), hit('3838800040578', 'Skyr SI', 60), hit('3838800040615', 'Brez kalorij', undefined), hit('5400119538442', 'Dvojnik', 1)] });
  const r = await off.searchProducts('skyr: "(natur)"');
  assert.deepEqual(r.map((p) => p.name), ['Skyr SI', 'Skyr']);
  assert.equal(new URL(sent.url).searchParams.get('q'), 'skyr natur');
});

test('črtne kode', () => {
  assert.equal(off.normalizeBarcode('3838800040578'), '3838800040578');
  assert.equal(off.normalizeBarcode('3838800040579'), null);
});

test('skripta za Drive kopijo doda in nikoli ne prepiše; drugih imen ne sprejme', async () => {
  const { DRIVE_SCRIPT } = await import('../js/drive.js');
  const files = [];
  const trashed = { isTrashed: () => true, createFile: () => assert.fail('mapa v smeteh') };
  const folder = { isTrashed: () => false, createFile: (name, body) => { files.push([name, body]); } };
  let made = 0;
  const DriveApp = {
    getFoldersByName: () => { const l = made ? [trashed, folder] : [trashed]; return { hasNext: () => l.length > 0, next: () => l.shift() }; },
    createFolder: () => { made++; return folder; },
  };
  const doPost = new Function('DriveApp', 'ContentService', `${DRIVE_SCRIPT}; return doPost;`)(DriveApp, { createTextOutput: (t) => t });
  const send = (name, contents) => doPost({ parameter: { name }, postData: { contents } });
  assert.equal(send('trening-kopija-2026-12-26.json', 'dobra'), 'shranjeno');
  assert.equal(send('trening-kopija-2026-12-26.json', 'prazna'), 'shranjeno');
  assert.deepEqual(files.map((f) => f[1]), ['dobra', 'prazna']);
  assert.equal(made, 1);
  assert.equal(send('../skrivnost.html', 'x'), 'napaka');
  assert.equal(files.length, 2);
});
