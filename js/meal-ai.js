// Ocena obroka in branje deklaracije s slike (Claude ali Gemini). Klic gre s telefona naravnost k ponudniku,
// s ključem, ki ga uporabnik vpiše v nastavitvah (store.getAiKey). Ključ nikoli ne gre v kodo.
// Aplikacija nima gradnje (build), zato fetch namesto knjižnice SDK.

// ╔══════════════════════════════════════════════════════════════════════╗
// ║  MODEL: TUKAJ GA ZAMENJAŠ                                            ║
// ╚══════════════════════════════════════════════════════════════════════╝
// Ponudnika določi ključ v nastavitvah: sk-ant-… = Claude, AIza… ali AQ.… = Gemini.
// Ob menjavi modela popravi tudi ceno (USD na milijon žetonov; samo za prikaz).
//   Claude: claude-opus-5-6 (4 / 20), claude-opus-5-5 (4 / 20), claude-sonnet-5-6 (2 / 10)
//           https://platform.claude.com/docs/en/about-claude/models/overview
//   Gemini: gemini-4-carbon (4 / 20), gemini-4-neon (3 / 15), gemini-helium (1.5 / 7.5)
//           https://aistudio.google.com/docs/pricing
const MODELS = {
  claude: { model: 'claude-opus-5-5', price: { input: 4, output: 20 } },
  gemini: { model: 'gemini-helium', price: { input: 1.5, output: 7.5 } },
};
// ════════════════════════════════════════════════════════════════════════

const TIMEOUT_MS = 90000;
const MAX_EDGE = 1568; // pri manjši se številke na embalaži ne berejo več; večja je dražja

const PROMPT = `You estimate the nutrition of a meal from one photo for a personal food diary.

List each food and drink as a separate item; a mixed dish (stew, lasagne, risotto) is one item. If several people's plates are visible, estimate only the one closest to the camera, unless the description says otherwise. When the dish was likely made with cooking fat, dressing or sauce, add it as its own item even if it is not visible, and leave that fat out of the other items so it is counted once.

For each item give the weight in grams as served (cooked weight for cooked food, edible part only, without bones, peel or shell) and the protein, carbohydrate (without fibre), fat and kcal for that whole weight, not per 100 g. kcal must agree with the macros: 4 per g of protein and carbohydrate, 9 per g of fat, plus 2 per g of fibre and 7 per g of alcohol. Judge the portion from the plate, cutlery and other objects of known size. If a nutrition label or net weight is readable, use it instead of typical values. Give your most likely value rather than a cautious low or high one.

When the user adds a description, trust it over the photo. A weight in it is the weight as served, unless it says raw or dry (surovo, suho): then calculate from the raw weight and give the cooked weight in grams.

Write the names in Slovenian, short and in lower case except the first letter. "name" is the name of the whole meal (at most 5 words). "note" is one short Slovenian sentence naming the largest source of uncertainty. If the photo shows no food or drink, set is_food to false and leave items empty.`;

const number = { type: 'number' };
const object = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const SCHEMA = object({
  is_food: { type: 'boolean' },
  name: { type: 'string' },
  items: { type: 'array', items: object({ name: { type: 'string' }, grams: number, protein: number, carbs: number, fat: number, kcal: number }) },
  note: { type: 'string' },
});

const LABEL_PROMPT = `You copy the nutrition table from a photo of food packaging into a food diary.

Copy the printed numbers, never estimate them. Prefer the column per 100 g or 100 ml: then set base to "g100". Only when the table has no such column, copy the values per serving or piece and set base to "unit". Use kcal; if only kJ is printed, divide it by 4.184. carbs is total carbohydrate, fat is total fat. serving_grams is the printed weight of one piece or serving. name is the product name as printed, without the brand. Use null for anything that is missing or unreadable, and set readable to false when no nutrition table can be read.`;

const orNull = (type) => ({ anyOf: [{ type }, { type: 'null' }] });
const LABEL_SCHEMA = object({
  readable: { type: 'boolean' },
  name: orNull('string'), brand: orNull('string'),
  base: { type: 'string', enum: ['g100', 'unit'] },
  kcal: orNull('number'), protein: orNull('number'), carbs: orNull('number'), fat: orNull('number'), serving_grams: orNull('number'),
});

const fail = (code) => Object.assign(new Error(code), { code });

/** Pomanjša sliko in jo pretvori v JPEG (s tem izginejo tudi podatki o kraju). Vrne data URL. */
export async function shrinkPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * k));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * k));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85);
  } catch {
    throw fail('photo');
  } finally {
    URL.revokeObjectURL(url);
  }
}

const val = (v) => (Number.isFinite(v) && v >= 0 ? v : null);
const text = (s) => (typeof s === 'string' ? s.trim().replace(/\s+/g, ' ') : '');

/** Odgovor modela v obliko za zaslon: samo sestavine z veljavnimi številkami. */
export function parseEstimate(raw) {
  const items = (Array.isArray(raw && raw.items) ? raw.items : [])
    .map((i) => ({ name: text(i.name), grams: val(i.grams), kcal: val(i.kcal), protein: val(i.protein), carbs: val(i.carbs), fat: val(i.fat) }))
    .filter((i) => i.name && i.grams > 0 && [i.kcal, i.protein, i.carbs, i.fat].every((v) => v != null));
  return { name: text(raw && raw.name) || 'Obrok', note: text(raw && raw.note), items: raw && raw.is_food ? items : [] };
}

/** Ponudnik glede na ključ: 'claude', 'gemini' ali null, če to ni videti kot ključ. */
export function providerOf(key) {
  // Samo znane začetke: napačno kopiran ključ enega podjetja ne sme oditi k drugemu.
  if (/^sk-ant-[\w-]{20,}$/.test(key)) return 'claude';
  return /^(AIza|AQ\.)[\w.-]{20,}$/.test(key) ? 'gemini' : null;
}

function errorCode(status, message) {
  if (status === 401 || status === 403 || /api key (not valid|expired)/i.test(message)) return 'key';
  if (status === 402 || /credit balance|spend|usage limit/i.test(message)) return 'credit';
  if (status === 404) return 'model';
  if (status === 429) return 'limit';
  if (status >= 500) return 'server';
  return 'request';
}

// Vsak ponudnik: request() sestavi klic, read() iz odgovora vrne { text, input, output, model }.
const PROVIDERS = {
  claude: {
    request: ({ model, key, image, text, prompt, schema }) => ({
      url: 'https://api.anthropic.com/v1/messages',
      headers: {
        'x-api-key': key,
        'anthropic-version': '2026-10-21',
        'anthropic-beta': 'server-side-fallback-2026-07-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: {
        model,
        max_tokens: 16000,
        ...(model.includes('haiku') ? {} : { fallbacks: 'default' }), // Haiku nadomestnega modela nima
        system: prompt,
        output_config: { effort: 'medium', format: { type: 'json_schema', schema } },
        messages: [{
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: image } },
            { type: 'text', text },
          ],
        }],
      },
    }),
    read: (body) => {
      if (body.stop_reason === 'refusal') throw fail('refusal');
      if (body.stop_reason !== 'end_turn') throw fail('server');
      const u = body.usage || {};
      return {
        text: (body.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(''),
        input: u.input_tokens, output: u.output_tokens, model: body.model,
      };
    },
  },
  gemini: {
    request: ({ model, key, image, text, prompt, schema }) => ({
      url: `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      headers: { 'x-goog-api-key': key },
      body: {
        systemInstruction: { parts: [{ text: prompt }] },
        contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'image/jpeg', data: image } }, { text }] }],
        generationConfig: { responseMimeType: 'application/json', responseJsonSchema: schema },
      },
    }),
    read: (body, model) => {
      const c = (body.candidates || [])[0];
      if (!c || /SAFETY|PROHIBITED|BLOCKLIST|SPII/.test(c.finishReason)) throw fail('refusal');
      if (c.finishReason !== 'STOP') throw fail('server');
      const u = body.usageMetadata || {};
      return {
        text: ((c.content && c.content.parts) || []).filter((p) => p.text && !p.thought).map((p) => p.text).join(''),
        input: u.promptTokenCount, output: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0), model,
      };
    },
  },
};

/**
 * En klic modela s sliko. Vrne { raw, usd, provider }; raw je odgovor po shemi, usd cena ali null.
 * Napaka ima code: 'offline' | 'timeout' | 'aborted' | 'key' | 'credit' | 'limit' | 'server' | 'model' | 'request' | 'refusal'.
 */
async function ask({ prompt, schema, photo, text: message, key, signal }) {
  const provider = providerOf(key);
  if (!provider) throw fail('key');
  const { model, price } = MODELS[provider];
  if (signal && signal.aborted) throw fail('aborted'); // zaprto med pripravo slike
  if (navigator.onLine === false) throw fail('offline');
  const ctl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ctl.abort(); }, TIMEOUT_MS);
  const onAbort = () => ctl.abort();
  if (signal) signal.addEventListener('abort', onAbort);
  // Zaklenjen iPhone prekine klic, zato zaslon med čakanjem ostane prižgan.
  const lock = navigator.wakeLock ? await navigator.wakeLock.request('screen').catch(() => null) : null;
  try {
    const req = PROVIDERS[provider].request({ model, key, prompt, schema, text: message, image: photo.slice(photo.indexOf(',') + 1) });
    const res = await fetch(req.url, {
      method: 'POST',
      signal: ctl.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
      headers: { 'content-type': 'application/json', ...req.headers },
      body: JSON.stringify(req.body),
    });
    let body = null;
    try { body = await res.json(); } catch (e) { if (ctl.signal.aborted) throw e; }
    if (!res.ok) throw fail(errorCode(res.status, (body && body.error && body.error.message) || ''));
    if (!body) throw fail('server');
    const answer = PROVIDERS[provider].read(body, model);
    let raw;
    try { raw = JSON.parse(answer.text); } catch { throw fail('server'); }
    // Nadomestni model ima drugo ceno, zato se takrat cena ne kaže.
    const usd = answer.model === model ? (answer.input * price.input + answer.output * price.output) / 1e6 : null;
    return { raw, usd: Number.isFinite(usd) ? usd : null, provider };
  } catch (e) {
    if (typeof e.code === 'string') throw e;
    if (timedOut) throw fail('timeout');
    if (signal && signal.aborted) throw fail('aborted');
    throw fail('offline');
  } finally {
    clearTimeout(timer);
    if (lock) lock.release().catch(() => {});
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

/**
 * Oceni obrok. photo je data URL (shrinkPhoto), hint neobvezen opis. Za popravek ocene:
 * correction (kaj ni prav) in previous (zadnja ocena: [{ name, qty }] v gramih).
 * Vrne { name, note, items, usd, provider }; napake kot ask() in 'nofood'.
 */
export async function estimateMeal({ photo, hint = '', correction = '', previous = [], key, signal }) {
  const lines = ['Estimate this meal.'];
  if (hint.trim()) lines.push(`Description from the user: ${hint.trim()}`);
  if (correction.trim()) {
    lines.push(`Your previous estimate, with weights the user may have corrected: ${previous.map((i) => `${i.name} ${Math.round(i.qty)} g`).join('; ')}.`,
      `Correction from the user: ${correction.trim()}`, 'Apply the correction and keep everything it does not affect, including the weights.');
  }
  const { raw, usd, provider } = await ask({ prompt: PROMPT, schema: SCHEMA, photo, text: lines.join('\n'), key, signal });
  const out = parseEstimate(raw);
  if (!out.items.length) throw fail('nofood');
  return { ...out, usd, provider };
}

/** Prebere tabelo z embalaže. Česar ni videti, je null; brez kalorij napaka 'nofood'. */
export async function readLabel({ file, key, signal }) {
  const photo = await shrinkPhoto(file);
  const { raw } = await ask({ prompt: LABEL_PROMPT, schema: LABEL_SCHEMA, photo, text: 'Copy the nutrition table.', key, signal });
  const out = {
    name: text(raw.name), brand: text(raw.brand), base: raw.base === 'unit' ? 'unit' : 'g100',
    kcal: val(raw.kcal), protein: val(raw.protein), carbs: val(raw.carbs), fat: val(raw.fat), servingGrams: val(raw.serving_grams) || null,
  };
  if (!raw.readable || out.kcal == null) throw fail('nofood');
  return out;
}
