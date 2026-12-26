// Črtne kode in iskanje izdelkov v Open Food Facts (https://world.openfoodfacts.org, licenca ODbL).
// Koda se kliče samo, če je med lastnimi živili še ni; odgovori se ne shranjujejo,
// shrani se šele izdelek, ki ga uporabnik potrdi (store.createFood).

export const OFF_SOURCE = 'Open Food Facts (ODbL)';

const API = 'https://world.openfoodfacts.org/api/v2/product/';
// Iskanje po imenu je na drugem strežniku; v2 ga nima.
const SEARCH_API = 'https://search.openfoodfacts.org/search';
const FIELDS = 'product_name,product_name_sl,brands,nutriments,serving_quantity,serving_quantity_unit';
// Brskalnik ne dovoli svojega User-Agent, zato se aplikacija predstavi v naslovu. Brez osebnih podatkov.
const APP = 'app_name=Trening&app_version=1.0';
const TIMEOUT_MS = 12000;
// Pravili Open Food Facts: največ 15 branj in 10 iskanj na minuto; iskanje med tipkanjem ni dovoljeno.
const MAX_PER_MIN = { product: 15, search: 10 };

// ---------- črtna koda ----------

/** Kontrolna števka EAN-8, UPC-A in EAN-13 (zadnja števka). */
function checkOk(code) {
  let sum = 0;
  for (let i = code.length - 2, w = 3; i >= 0; i--, w = 4 - w) sum += Number(code[i]) * w;
  return (10 - (sum % 10)) % 10 === Number(code[code.length - 1]);
}

/** Skrajšana UPC-E (8 števk) v polno UPC-A (12 števk). */
function expandUpcE(c) {
  if (!/^[01]\d{7}$/.test(c)) return null;
  const [n, a, b, d, e, f, last, check] = c;
  let body;
  if (last <= '2') body = `${a}${b}${last}0000${d}${e}${f}`;
  else if (last === '3') body = `${a}${b}${d}00000${e}${f}`;
  else if (last === '4') body = `${a}${b}${d}${e}00000${f}`;
  else body = `${a}${b}${d}${e}${f}0000${last}`;
  return n + body + check;
}

/**
 * Enotna oblika kode: 13 števk (UPC-A dobi vodilno ničlo) ali 8 števk (EAN-8).
 * null, če koda ni veljavna (napačna dolžina ali kontrolna števka).
 */
export function normalizeBarcode(raw, { upcE = false } = {}) {
  const c = String(raw ?? '').replace(/[\s-]/g, '');
  if (!/^\d+$/.test(c)) return null;
  if (c.length === 13) return checkOk(c) ? c : null;
  if (c.length === 12) return checkOk(c) ? '0' + c : null;
  if (c.length === 8) {
    if (!upcE && checkOk(c)) return c;
    const full = expandUpcE(c);
    return full && checkOk(full) ? '0' + full : null;
  }
  return null;
}

/** Koda, ki jo natisne trgovina sama (tehtano blago): v bazi je lahko pod njo drug izdelek. */
export function isStoreCode(code) { return code.length === 13 && code[0] === '2'; }

// ---------- izdelek ----------

const val = (v) => {
  const n = typeof v === 'string' ? parseFloat(v) : v;
  return Number.isFinite(n) && n >= 0 ? n : null;
};
const round1 = (n) => (n == null ? null : Math.round(n * 10) / 10);

/** Odgovor API-ja v obliko za obrazec. Manjkajoča vrednost je null (nikoli 0). */
export function parseProduct(p) {
  p = p || {};
  const n = p.nutriments || {};
  const kj = val(n['energy-kj_100g']) ?? val(n.energy_100g);
  const text = (s) => (typeof s === 'string' ? s.trim().replace(/\s+/g, ' ') : '');
  const grams = val(p.serving_quantity);
  return {
    name: text(p.product_name_sl) || text(p.product_name),
    // Iskanje vrne znamke kot seznam z oznako jezika: ["xx:ljubljanske-mlekarne"].
    brand: Array.isArray(p.brands) ? text(p.brands[0]).replace(/^[a-z]{2}:/, '').replace(/-/g, ' ') : text(p.brands).split(',')[0].trim(),
    kcal: round1(val(n['energy-kcal_100g']) ?? (kj == null ? null : kj / 4.184)),
    protein: round1(val(n.proteins_100g)),
    carbs: round1(val(n.carbohydrates_100g)),
    fat: round1(val(n.fat_100g)),
    servingGrams: grams > 0 ? round1(grams) : null,
    liquid: p.serving_quantity_unit === 'ml',
  };
}

/** Vrednosti na 100 g, ki niso mogoče (npr. 2000 kcal ali 120 g beljakovin). */
export function looksWrong({ kcal, protein, carbs, fat }) {
  return kcal > 910 || protein > 100 || carbs > 100 || fat > 100 || (protein || 0) + (carbs || 0) + (fat || 0) > 105;
}

const calls = { product: [], search: [] };
const seen = new Map(); // samo do zaprtja aplikacije: ista koda ali iskanje ne kliče dvakrat

/** Klic z omejitvijo na minuto in časovno omejitvijo. Napaka ima code: 'offline' | 'limit' | 'timeout' | 'aborted' | 'server'. */
async function getJson(kind, url, signal) {
  const fail = (c) => Object.assign(new Error(c), { code: c });
  if (navigator.onLine === false) throw fail('offline');
  const now = Date.now();
  calls[kind] = calls[kind].filter((t) => now - t < 60000);
  if (calls[kind].length >= MAX_PER_MIN[kind]) throw fail('limit');
  calls[kind].push(now);

  const ctl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ctl.abort(); }, TIMEOUT_MS);
  const onAbort = () => ctl.abort();
  if (signal) signal.addEventListener('abort', onAbort);
  try {
    const res = await fetch(url, { signal: ctl.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (res.status === 429 || res.status === 503) throw fail('limit');
    if (!res.ok && res.status !== 404) throw fail('server');
    let body;
    try { body = await res.json(); } catch (e) { if (ctl.signal.aborted) throw e; throw fail('server'); }
    // 404 brez njihovega odgovora (status 0) ni "ni izdelka", ampak napaka strežnika.
    if (res.status === 404 && body.status !== 0) throw fail('server');
    return body;
  } catch (e) {
    if (typeof e.code === 'string') throw e;
    if (timedOut) throw fail('timeout');
    if (signal && signal.aborted) throw fail('aborted');
    throw fail('offline');
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

/** Izdelek s to kodo (parseProduct) ali null, če ga v bazi ni. Napake: getJson. */
export async function lookupProduct(code, { signal } = {}) {
  if (!seen.has(code)) {
    const body = await getJson('product', `${API}${code}?fields=${FIELDS}&${APP}`, signal);
    seen.set(code, body.status === 1 && body.product ? parseProduct(body.product) : null);
  }
  return seen.get(code);
}

/**
 * Izdelki po imenu ali znamki: [{ barcode, ...parseProduct }], slovenski naprej, brez
 * tistih brez imena ali kalorij. Kliče se samo na zahtevo, nikoli med tipkanjem.
 */
export async function searchProducts(query, { signal } = {}) {
  // Znaki, ki v njihovem iskalniku kaj pomenijo (narekovaj, dvopičje, oklepaj …), vrnejo napako.
  const q = String(query).replace(/[^\p{L}\p{N}%,.]+/gu, ' ').trim();
  if (!q) return [];
  const key = `?${q.toLowerCase()}`;
  if (!seen.has(key)) {
    const body = await getJson('search', `${SEARCH_API}?q=${encodeURIComponent(q)}&langs=sl,en&page_size=40&fields=code,${FIELDS}`, signal);
    const out = new Map();
    for (const hit of Array.isArray(body.hits) ? body.hits : []) {
      const barcode = normalizeBarcode(hit.code);
      const p = parseProduct(hit);
      if (barcode && !out.has(barcode) && p.name && p.kcal != null) out.set(barcode, { barcode, ...p, slovene: barcode.startsWith('383') || !!hit.product_name_sl });
    }
    seen.set(key, [...out.values()].sort((a, b) => b.slovene - a.slovene));
  }
  return seen.get(key);
}
