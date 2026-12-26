import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import './setup.mjs';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8').replace(/\r\n/g, '\n');
const html = read('index.html');

test('vse datoteke aplikacije so v FILES v sw.js in obstajajo', () => {
  const files = [...read('sw.js').matchAll(/'\.\/([^']+)'/g)].map((m) => m[1]).filter((f) => f !== 'sw.js');
  for (const f of files) assert.ok(existsSync(new URL(f, root)), `${f} ne obstaja`);
  const js = ['js', 'js/screens'].flatMap((d) => readdirSync(new URL(d, root)).filter((f) => f.endsWith('.js')).map((f) => `${d}/${f}`));
  for (const f of js) assert.ok(files.includes(f), `${f} manjka v FILES`);
});

test('prstni odtis skripte v index.html se ujema s Content-Security-Policy', () => {
  const hash = createHash('sha256').update(html.match(/<script>([^]*?)<\/script>/)[1]).digest('base64');
  assert.ok(html.includes(`'sha256-${hash}'`), `v script-src vpiši 'sha256-${hash}'`);
});

test('barve v index.html so enake kot v theme.js', async () => {
  const { ACCENTS } = await import('../js/theme.js');
  const map = new Function(`return ${html.match(/var map = (\{.*?\});/)[1]}`)();
  assert.deepEqual(map, Object.fromEntries(ACCENTS.map((a) => [a.id, [a.fill, a.deep, a.text, a.on.replace('#ffffff', '#fff')]])));
});
