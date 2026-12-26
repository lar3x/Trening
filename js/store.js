// Edina pot do podatkov. Noben zaslon ne kliče localStorage sam.
import { FOODS } from './foods.js';
// Vse je en JSON objekt pod ključem KEY. Ob spremembi oblike se dvigne
// SCHEMA_VERSION in dopolni migrate(), sicer posodobitev pobriše zgodovino.

const KEY = 'gymapp';
export const SCHEMA_VERSION = 10;
// 2: vaja v treningu ima svoj zapisek (note); trening v teku zna urejati shranjenega (editingId).
// 3: koraki (stepsEntries), en vnos na dan.
// 4: prehrana: lastna živila (foods) in pojedeno (foodEntries).
// 5: trening v teku ima pavzo (draft.pausedAt, draft.pausedSec).
// 6: obroke si ustvariš sama (meals: { id, date, name }); vnos hrane kaže na obrok svojega dne.
//    Stari obroki (breakfast, lunch …) postanejo obroki svojega dne z imeni Zajtrk, Kosilo ….
// 7: predlogo (trening na začetni strani) se da skriti (template.hidden); zgodovina ostane.
// 8: lastno živilo ima črtno kodo, znamko in vir (food.barcode, brand, source); brez njih null.
// 9: moji obroki (savedMeals): shranjene skupine živil s količinami.
//    Strave ni več: cardio nima polj source in stravaId (uvoza nikoli ni bilo, vedno sta bili prazni).
// 10: trening ima zapisek (workout.note). Elastike so po meri: serija ima band 'barva-debelina'
//    (npr. 'red-thin'), seznam za izbiro je v settings.bands. Stare serije ostanejo, kot so
//    ('yellow', 'green', 'teal' brez debeline). Obroki so spet samo štirje; dodatni ostanejo v dneh, kjer imajo hrano.

export const SET_KINDS = ['normal', 'band', 'time', 'empty'];
// Vrste iz stare aplikacije. Ob uvozu ostanejo, kot so (zgodovina se ne
// spremeni), novih pa ni mogoče dodati.
export const LEGACY_KINDS = ['superset', 'dropset', 'myoreps'];
// Elastika = 'barva-debelina'; 'bw' = brez elastike. Imena in slike so v js/bands.js.
export const BAND_COLORS = ['yellow', 'orange', 'red', 'pink', 'violet', 'blue', 'teal', 'green', 'brown', 'black', 'gray', 'white'];
export const BAND_WIDTHS = ['xthin', 'thin', 'medium', 'thick'];
const DEFAULT_BANDS = ['yellow-thin', 'green-thin', 'teal-thin', 'red-thin', 'red-thick'];
export const UNITS = ['cm', 'kg', '%'];

// ---------- pomožne ----------

export function newId() {
  if (globalThis.crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

function pad(n) { return String(n).padStart(2, '0'); }

/** Lokalni dan kot 'YYYY-MM-DD'. toISOString() bi vzel UTC in po polnoči zgrešil dan. */
export function dayOf(dateLike) {
  const d = dateLike instanceof Date ? dateLike : new Date(dateLike);
  if (isNaN(d)) return todayIso();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function todayIso() { return dayOf(new Date()); }

/** Primerjava imen brez velikih črk, šumnikov in odvečnih presledkov. */
export function normalizeName(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function num(v) {
  const n = typeof v === 'string' ? parseFloat(v.replace(',', '.')) : v;
  return Number.isFinite(n) ? n : null;
}
function str(v, fallback = '') { return typeof v === 'string' ? v : fallback; }
/** 'red-thin' → { color: 'red', width: 'thin' }; stari zapis brez debeline ima width null; neznano null. */
export function parseBand(id) {
  const [color, width = null, more] = str(id).split('-');
  return BAND_COLORS.includes(color) && (width === null || BAND_WIDTHS.includes(width)) && more === undefined ? { color, width } : null;
}
function arr(v) { return Array.isArray(v) ? v.filter((x) => x != null) : []; }

const collator = new Intl.Collator('sl', { sensitivity: 'base' });
const byName = (a, b) => collator.compare(a.name, b.name);

// ---------- shramba ----------

function empty() {
  return {
    app: 'gymapp',
    schemaVersion: SCHEMA_VERSION,
    settings: { accent: 'red' },
    exercises: [],
    templates: [],
    workouts: [],
    bodyweightEntries: [],
    measurements: [],
    measurementEntries: [],
    cardioEntries: [],
    stepsEntries: [],
    foods: [],
    foodEntries: [],
    meals: [],
    savedMeals: [],
    draft: null,
    legacy: null,
  };
}

// Zapis, ki se ga ne da prebrati: dokler uporabnik ne izbere, kaj z njim, se nič ne prepiše.
let unreadable = null;
let data = load();

function load() {
  let raw = null;
  unreadable = null;
  try {
    raw = localStorage.getItem(KEY);
    if (!raw) return empty();
    return migrate(JSON.parse(raw));
  } catch {
    unreadable = raw;
    return empty();
  }
}

/** Neprebrani zapis kot besedilo (za izvoz) ali null. */
export function unreadableData() { return unreadable; }
/** "Začni na novo": od zdaj se spet shranjuje, čez neprebrani zapis. */
export function discardUnreadable() { unreadable = null; persist(); }

// Odprto še v drugem zavihku: prevzemi, kar je shranil, sicer bi ga naslednji vnos tu prepisal.
if (globalThis.addEventListener) {
  addEventListener('storage', (e) => {
    if (e.key !== KEY || !e.newValue) return;
    data = load();
    dispatchEvent(new Event('app:rerender'));
  });
}

/**
 * Samo znaki ASCII (č → \u010d; JSON.parse jih prebere enako): Safari ima 5 MB prostora in
 * ob enem samem šumniku šteje 2 bajta za vsak znak, tako pa gre vanj dvakrat več.
 * TextDecoder naredi niz, ki je tudi v pomnilniku enobajten.
 */
function toAscii(json) {
  const s = json.replace(/[^\x00-\x7f]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  return new TextDecoder().decode(new TextEncoder().encode(s));
}

let saveErrorHandler = null;
/** Zaslon se prijavi, da pokaže opozorilo, ko shranjevanje ne uspe. */
export function onSaveError(fn) { saveErrorHandler = fn; }

function persist() {
  if (unreadable) { if (saveErrorHandler) saveErrorHandler(); return false; }
  try {
    localStorage.setItem(KEY, toAscii(JSON.stringify(data)));
    return true;
  } catch (e) {
    console.error('Shranjevanje ni uspelo', e);
    if (saveErrorHandler) saveErrorHandler(e);
    return false;
  }
}

/** Posnetek vseh podatkov pred brisanjem; restore() ga vrne ("Razveljavi"). */
export function snapshot() { return JSON.stringify(data); }
export function restore(snap) {
  data = JSON.parse(snap);
  persist();
}

// ---------- migracije in čiščenje ----------

function cleanSet(s) {
  s = s || {};
  let kind = str(s.kind);
  let band = s.band ?? null;
  if (band === 'red') band = 'red-thin';
  if (!kind) kind = band ? 'band' : 'normal';
  if (![...SET_KINDS, ...LEGACY_KINDS].includes(kind)) kind = 'normal';
  return {
    kind,
    weightKg: num(s.weightKg),
    reps: num(s.reps),
    band: kind === 'band' && (band === 'bw' || parseBand(band)) ? band : null,
    seconds: kind === 'time' ? num(s.seconds) : null,
    done: !!s.done,
  };
}

function cleanWorkoutExercises(list) {
  return arr(list)
    .filter((e) => e && typeof e.exerciseId === 'string')
    .map((e) => ({ exerciseId: e.exerciseId, note: str(e.note), sets: arr(e.sets).map(cleanSet) }));
}

function migrate(d) {
  if (!d || typeof d !== 'object') return empty();
  // Kopija iz prejšnje aplikacije (Fitnes-aplikacija, schemaVersion do 7).
  if (d.app !== 'gymapp') return fromLegacy(d);

  const out = empty();
  out.settings = { ...out.settings, ...(d.settings || {}) };
  out.exercises = arr(d.exercises).map((e) => ({
    id: str(e.id) || newId(),
    name: str(e.name),
    note: str(e.note),
    usesBodyweight: !!e.usesBodyweight,
    createdAt: str(e.createdAt, new Date().toISOString()),
  }));
  out.templates = arr(d.templates).map((t) => ({
    id: str(t.id) || newId(),
    name: str(t.name),
    exerciseIds: arr(t.exerciseIds).filter((x) => typeof x === 'string'),
    updatedAt: str(t.updatedAt, new Date().toISOString()),
    hidden: !!t.hidden,
  }));
  out.workouts = arr(d.workouts).map((w) => ({
    id: str(w.id) || newId(),
    name: str(w.name),
    templateId: w.templateId ?? null,
    date: str(w.date, new Date().toISOString()),
    durationSec: num(w.durationSec),
    note: str(w.note),
    exercises: cleanWorkoutExercises(w.exercises),
  }));
  out.bodyweightEntries = arr(d.bodyweightEntries)
    .filter((b) => num(b.weightKg) != null)
    .map((b) => ({ id: str(b.id) || newId(), date: str(b.date), weightKg: num(b.weightKg) }));
  out.measurements = arr(d.measurements).map((m) => ({
    id: str(m.id) || newId(),
    name: str(m.name),
    unit: UNITS.includes(m.unit) ? m.unit : 'cm',
    createdAt: str(m.createdAt, new Date().toISOString()),
  }));
  out.measurementEntries = arr(d.measurementEntries)
    .filter((m) => num(m.value) != null)
    .map((m) => ({ id: str(m.id) || newId(), measurementId: str(m.measurementId), date: str(m.date), value: num(m.value) }));
  out.cardioEntries = arr(d.cardioEntries).map(cleanCardio);
  out.stepsEntries = arr(d.stepsEntries)
    .filter((x) => num(x.steps) != null && /^\d{4}-\d{2}-\d{2}$/.test(str(x.date)))
    .map((x) => ({ id: str(x.id) || newId(), date: x.date, steps: Math.round(num(x.steps)) }));
  out.foods = arr(d.foods).map(cleanFood).filter((f) => f.name);
  out.foodEntries = arr(d.foodEntries).map(cleanFoodEntry).filter(Boolean);
  out.meals = arr(d.meals).map(cleanMeal).filter(Boolean);
  ensureEntryMeals(out);
  out.savedMeals = arr(d.savedMeals).map(cleanSavedMeal).filter(Boolean);
  out.draft = d.draft && typeof d.draft === 'object'
    ? {
        name: str(d.draft.name),
        templateId: d.draft.templateId ?? null,
        startedAt: str(d.draft.startedAt, new Date().toISOString()),
        note: str(d.draft.note),
        exercises: cleanWorkoutExercises(d.draft.exercises),
        editingId: typeof d.draft.editingId === 'string' ? d.draft.editingId : null,
        repeatOf: typeof d.draft.repeatOf === 'string' ? d.draft.repeatOf : null,
        durationSec: num(d.draft.durationSec),
        pausedAt: typeof d.draft.pausedAt === 'string' ? d.draft.pausedAt : null,
        pausedSec: Math.max(0, num(d.draft.pausedSec) || 0),
      }
    : null;
  out.legacy = d.legacy ?? null;
  // Zbirke iz novejše različice ostanejo, tudi če jih ta še ne pozna.
  for (const k of Object.keys(d)) if (!(k in out)) out[k] = d[k];
  return out;
}

function cleanCardio(c) {
  return {
    id: str(c.id) || newId(),
    date: str(c.date, todayIso()),
    type: str(c.type, 'Cardio') || 'Cardio',
    durationSec: num(c.durationSec),
    distanceKm: num(c.distanceKm),
    kcal: num(c.kcal),
  };
}

/** Pretvori zapis stare aplikacije (schemaVersion 1–7) v novo obliko. */
function fromLegacy(old) {
  if (!Array.isArray(old.workouts)) throw new Error('not-a-backup');
  const d = {
    app: 'gymapp',
    schemaVersion: SCHEMA_VERSION,
    // Stara aplikacija barve ni imela: null pomeni "obdrži trenutno".
    settings: { accent: null },
    exercises: old.exercises,
    templates: old.templates,
    workouts: old.workouts,
    bodyweightEntries: old.bodyweightEntries,
    measurements: arr(old.measurements).map((m) => ({ ...m, unit: m.unit || 'cm' })),
    measurementEntries: arr(old.measurementEntries).map((m) => ({ ...m, value: m.value ?? m.valueCm })),
    // Stari cardio je bil samo kcal na dan.
    cardioEntries: arr(old.cardioEntries).map((c) => ({ id: c.id, date: c.date, type: 'Cardio', kcal: c.kcal })),
    draft: old.draft,
    // Obroki stare aplikacije se ne prikazujejo; ostanejo shranjeni, da se nič ne izgubi.
    legacy: arr(old.meals).length ? { meals: old.meals, importedAt: new Date().toISOString() } : null,
  };
  return migrate(d);
}

// ---------- nastavitve ----------

export function getSettings() { return { ...data.settings }; }
export function setSetting(key, value) {
  data.settings[key] = value;
  persist();
}

// Ključ za oceno s slike (Claude ali Gemini) je v svojem zapisu, ne med podatki: varnostna kopija ga zato nikoli ne vsebuje.
// Enako naslov skripte za samodejno kopijo na Drive (js/drive.js).
function getSecret(name) { try { return localStorage.getItem(name) || ''; } catch { return ''; } }
function setSecret(name, value) {
  try {
    if (value) localStorage.setItem(name, value); else localStorage.removeItem(name);
    return true;
  } catch { return false; }
}
export const getAiKey = () => getSecret('gymapp-ai-key');
export const setAiKey = (key) => setSecret('gymapp-ai-key', key);
export const getDriveUrl = () => getSecret('gymapp-drive-url');
export const setDriveUrl = (url) => setSecret('gymapp-drive-url', url);

// ---------- elastike ----------
// Seznam za izbiro pri treningu. Serija si zapomni barvo in debelino sama, zato izbris s seznama
// zgodovine ne spremeni.

/** Elastike s seznama, od najtanjše do najdebelejše. */
export function listBands() {
  const own = data.settings.bands;
  const list = Array.isArray(own) ? [...new Set(own)].filter((b) => parseBand(b) && parseBand(b).width) : DEFAULT_BANDS;
  const rank = (b) => BAND_WIDTHS.indexOf(parseBand(b).width);
  return [...list].sort((a, b) => rank(a) - rank(b));
}

/** Doda elastiko; false, če je že na seznamu ali ni veljavna. */
export function addBand(color, width) {
  const id = `${color}-${width}`;
  if (!width || !parseBand(id) || listBands().includes(id)) return false;
  setSetting('bands', [...listBands(), id]);
  return true;
}

export function removeBand(id) { setSetting('bands', listBands().filter((b) => b !== id)); }

// ---------- vaje ----------

export function getExercise(id) { return data.exercises.find((e) => e.id === id) || null; }

export function listExercises() { return [...data.exercises].sort(byName); }

export function findExerciseByName(name) {
  const n = normalizeName(name);
  return data.exercises.find((e) => normalizeName(e.name) === n) || null;
}

export function searchExercises(query, excludeIds = []) {
  const q = normalizeName(query);
  const ex = new Set(excludeIds);
  const list = listExercises().filter((e) => !ex.has(e.id));
  if (!q) return list;
  const starts = [], contains = [];
  for (const e of list) {
    const n = normalizeName(e.name);
    if (n.startsWith(q)) starts.push(e);
    else if (n.includes(q)) contains.push(e);
  }
  return [...starts, ...contains];
}

export function createExercise(name) {
  const clean = String(name).trim().replace(/\s+/g, ' ');
  if (!clean) return null;
  const existing = findExerciseByName(clean);
  if (existing) return existing;
  const e = { id: newId(), name: clean, note: '', usesBodyweight: false, createdAt: new Date().toISOString() };
  data.exercises.push(e);
  persist();
  return e;
}

export function updateExercise(id, patch) {
  const e = getExercise(id);
  if (!e) return false;
  if ('name' in patch) {
    const clean = String(patch.name).trim().replace(/\s+/g, ' ');
    const other = findExerciseByName(clean);
    if (!clean || (other && other.id !== id)) return false;
    e.name = clean;
  }
  if ('note' in patch) e.note = String(patch.note);
  if ('usesBodyweight' in patch) e.usesBodyweight = !!patch.usesBodyweight;
  persist();
  return true;
}

/** V koliko shranjenih treningih je vaja. */
export function exerciseUses(id) { return data.workouts.filter((w) => w.exercises.some((x) => x.exerciseId === id)).length; }

/** Zbriše vajo iz vseh zapisov: register, predloge, zgodovina, trening v teku. */
export function removeExercise(id) {
  data.exercises = data.exercises.filter((e) => e.id !== id);
  for (const t of data.templates) t.exerciseIds = t.exerciseIds.filter((x) => x !== id);
  for (const w of data.workouts) w.exercises = w.exercises.filter((x) => x.exerciseId !== id);
  if (data.draft) data.draft.exercises = data.draft.exercises.filter((x) => x.exerciseId !== id);
  persist();
}

/**
 * Združi vajo fromId v intoId (dvojnika z različnima imenoma). Vsi treningi,
 * predloge in trening v teku dobijo intoId; če ima trening obe, se serije
 * združijo v eno vajo. Splošna zapiska se združita. fromId izgine.
 */
export function mergeExercises(fromId, intoId) {
  const from = getExercise(fromId), into = getExercise(intoId);
  if (!from || !into || fromId === intoId) return false;
  const fold = (list) => {
    const out = [];
    for (const e of list) {
      const id = e.exerciseId === fromId ? intoId : e.exerciseId;
      const same = id === intoId ? out.find((x) => x.exerciseId === intoId) : null;
      if (same) {
        same.sets = [...same.sets, ...e.sets];
        same.note = [same.note, e.note].filter(Boolean).join(' · ');
      } else out.push({ ...e, exerciseId: id });
    }
    return out;
  };
  for (const w of data.workouts) w.exercises = fold(w.exercises);
  if (data.draft) data.draft.exercises = fold(data.draft.exercises);
  for (const t of data.templates) t.exerciseIds = [...new Set(t.exerciseIds.map((x) => (x === fromId ? intoId : x)))];
  if (from.note && from.note !== into.note) into.note = [into.note, from.note].filter(Boolean).join('\n');
  data.exercises = data.exercises.filter((e) => e.id !== fromId);
  persist();
  return true;
}

// ---------- predloge ----------

export function getTemplate(id) { return data.templates.find((t) => t.id === id) || null; }

/**
 * Uredi predlogo brez treninga. name: novo ime (dobijo ga tudi pretekli treningi
 * s starim imenom, da "zadnjič" in arhiv ostaneta povezana); vrne false, če ime
 * že ima druga predloga. exerciseIds: nov seznam vaj v tem vrstnem redu.
 */
export function updateTemplate(id, { name = null, exerciseIds = null } = {}) {
  const t = getTemplate(id);
  if (!t) return false;
  if (name != null) {
    const clean = String(name).trim().replace(/\s+/g, ' ');
    const other = findTemplateByName(clean);
    if (!clean || (other && other.id !== id)) return false;
    const old = normalizeName(t.name);
    for (const w of data.workouts) if (normalizeName(w.name) === old) w.name = clean;
    if (data.draft && normalizeName(data.draft.name) === old) data.draft.name = clean;
    t.name = clean;
  }
  if (exerciseIds) t.exerciseIds = [...new Set(exerciseIds)].filter((x) => getExercise(x));
  t.updatedAt = new Date().toISOString();
  persist();
  return true;
}

export function listTemplates() {
  return data.templates.map((t) => {
    const last = latestWorkoutByName(t.name);
    return { ...t, count: t.exerciseIds.length, lastDate: last ? last.date : null };
  });
}

/** Skrije predlogo z začetne strani ali jo spet pokaže. Treningi in statistika ostanejo. */
export function setTemplateHidden(id, hidden) {
  const t = getTemplate(id);
  if (!t) return false;
  t.hidden = !!hidden;
  persist();
  return true;
}

/** Predloga s tem imenom (tudi skrita) ali null. */
export function templateByName(name) { return findTemplateByName(name); }

export function removeTemplate(id) {
  data.templates = data.templates.filter((t) => t.id !== id);
  persist();
}

function findTemplateByName(name) {
  const n = normalizeName(name);
  return data.templates.find((t) => normalizeName(t.name) === n) || null;
}

function latestWorkoutByName(name) {
  const n = normalizeName(name);
  let best = null;
  for (const w of data.workouts) {
    if (normalizeName(w.name) === n && (!best || w.date > best.date)) best = w;
  }
  return best;
}

// ---------- trening v teku ----------

export function getDraft() { return data.draft; }

/**
 * Začne trening. Iz predloge prinese vaje in toliko praznih serij, kot jih je bilo zadnjič.
 * fresh: brez vaj iz predloge z istim imenom (ob shranjevanju jo nove vaje nadomestijo).
 */
export function startWorkout(name, templateId = null, { fresh = false } = {}) {
  const t = fresh ? null : templateId ? data.templates.find((x) => x.id === templateId) : findTemplateByName(name);
  const exercises = [];
  if (t) {
    for (const exerciseId of t.exerciseIds) {
      if (!getExercise(exerciseId)) continue;
      exercises.push({ exerciseId, note: '', sets: emptySetsLike(lastSetsFor(exerciseId)) });
    }
  }
  data.draft = {
    name: String(name).trim() || (t ? t.name : 'Trening'),
    templateId: t ? t.id : null,
    startedAt: new Date().toISOString(),
    note: '',
    exercises,
    editingId: null,
    repeatOf: null,
    durationSec: null,
    pausedAt: null,
    pausedSec: 0,
  };
  persist();
  return data.draft;
}

/** Prazne serije istih vrst in v istem številu kot podane (vsaj ena). */
export function emptySetsLike(sets) {
  return sets.length
    ? sets.map((s) => cleanSet({ kind: SET_KINDS.includes(s.kind) ? s.kind : 'normal' }))
    : [cleanSet({ kind: 'normal' })];
}

/**
 * Ponovi shranjen trening: iste vaje v istem vrstnem redu in prav toliko
 * serij istih vrst, prazne. "Zadnjič" ob serijah kaže prav ta trening.
 */
export function repeatWorkout(id) {
  if (data.draft) return null;
  const w = data.workouts.find((x) => x.id === id);
  if (!w) return null;
  const t = findTemplateByName(w.name);
  data.draft = {
    name: w.name,
    templateId: t ? t.id : null,
    startedAt: new Date().toISOString(),
    note: '',
    exercises: w.exercises
      .filter((e) => getExercise(e.exerciseId))
      .map((e) => ({ exerciseId: e.exerciseId, note: '', sets: emptySetsLike(e.sets) })),
    editingId: null,
    repeatOf: w.id,
    durationSec: null,
    pausedAt: null,
    pausedSec: 0,
  };
  persist();
  return data.draft;
}

/** Odpre shranjen trening v urejevalniku. Shranjevanje ga prepiše na mestu. */
export function editWorkout(id) {
  if (data.draft) return null;
  const w = data.workouts.find((x) => x.id === id);
  if (!w) return null;
  data.draft = {
    name: w.name,
    templateId: w.templateId,
    startedAt: w.date,
    note: w.note,
    exercises: w.exercises.map((e) => ({ exerciseId: e.exerciseId, note: e.note, sets: e.sets.map((s) => ({ ...s, done: false })) })),
    editingId: w.id,
    repeatOf: null,
    durationSec: w.durationSec,
    pausedAt: null,
    pausedSec: 0,
  };
  persist();
  return data.draft;
}

/** Vsaka sprememba treninga gre skozi to: telefon zna aplikacijo kadarkoli ubiti. */
export function updateDraft(mutator) {
  if (!data.draft) return;
  mutator(data.draft);
  persist();
}

/** Koliko sekund trening teče: od začetka do zdaj (ali do pavze), brez časa na pavzi. */
export function draftElapsedSec(d = data.draft, now = Date.now()) {
  if (!d) return null;
  const start = Date.parse(d.startedAt);
  if (isNaN(start)) return null;
  const end = d.pausedAt ? Date.parse(d.pausedAt) : now;
  return (end - start) / 1000 - (d.pausedSec || 0);
}

/** Ustavi ali spet požene štoparico treninga v teku. */
export function toggleDraftPause(now = Date.now()) {
  updateDraft((d) => {
    if (d.pausedAt) {
      const p = Date.parse(d.pausedAt);
      d.pausedSec = (d.pausedSec || 0) + (isNaN(p) ? 0 : Math.max(0, (now - p) / 1000));
      d.pausedAt = null;
    } else {
      d.pausedAt = new Date(now).toISOString();
    }
  });
}

export function discardDraft() {
  data.draft = null;
  persist();
}

export function newSet(kind = 'normal') { return cleanSet({ kind }); }

function setIsEmpty(s) {
  if (s.kind === 'empty') return false;
  if (s.kind === 'time') return s.seconds == null;
  if (s.kind === 'band') return s.reps == null && !s.band;
  return s.weightKg == null && s.reps == null;
}

/** Shrani trening v zgodovino in prepiše predlogo z istim imenom. */
export function saveWorkout() {
  const d = data.draft;
  if (!d) return null;
  const exercises = d.exercises
    .map((e) => ({ exerciseId: e.exerciseId, note: (e.note || '').trim(), sets: e.sets.filter((s) => !setIsEmpty(s)).map((s) => ({ ...s, done: false })) }))
    // Vaja z zapiskom ostane tudi brez serij ("rama me je bolela, izpustil").
    .filter((e) => e.sets.length > 0 || e.note);

  const started = new Date(d.startedAt);

  // Urejanje shranjenega: prepiše ga na mestu, predloge ne spreminja.
  // Brez serij ostane prejšnja različica (brisanje gre prek arhiva).
  if (d.editingId) {
    const w = data.workouts.find((x) => x.id === d.editingId);
    const ok = !!w && exercises.length > 0;
    if (ok) {
      w.name = d.name;
      w.date = isNaN(started) ? w.date : started.toISOString();
      w.note = (d.note || '').trim();
      w.exercises = exercises;
    }
    data.draft = null;
    persist();
    return ok ? w : null;
  }
  const elapsed = Math.round(draftElapsedSec(d));
  const w = {
    id: newId(),
    name: d.name,
    templateId: null,
    date: isNaN(started) ? new Date().toISOString() : started.toISOString(),
    durationSec: elapsed > 0 && elapsed < 6 * 3600 ? elapsed : null,
    note: (d.note || '').trim(),
    exercises,
  };

  // Predloga dobi vse vaje, tudi tiste brez serij: naslednjič naj se spet ponudijo.
  let t = findTemplateByName(d.name);
  if (!t) {
    t = { id: newId(), name: d.name, exerciseIds: [], updatedAt: '', hidden: false };
    data.templates.push(t);
  }
  // Kdor trening spet naredi, ga ni opustil: skrita predloga se pokaže.
  t.hidden = false;
  // Ponovljen trening nima vaj, ki so bile takrat preskočene; v predlogi ostanejo na koncu.
  const ids = d.exercises.map((e) => e.exerciseId);
  t.exerciseIds = d.repeatOf ? [...ids, ...t.exerciseIds.filter((x) => !ids.includes(x))] : ids;
  t.updatedAt = new Date().toISOString();
  w.templateId = t.id;

  if (exercises.length) data.workouts.push(w);
  data.draft = null;
  persist();
  return exercises.length ? w : null;
}

// ---------- zgodovina ----------

/**
 * Vaja iz zadnjega treninga (kjerkoli), v katerem je bila: { date, sets, note, noteDate }.
 * before: samo treningi pred tem časom (pri urejanju starega treninga).
 * exclude: id treninga, ki se ne šteje (tisti, ki se ureja).
 * from: id treninga, ki ima prednost (pri ponovitvi treninga).
 */
export function lastEntryFor(exerciseId, { before = null, exclude = null, from = null } = {}) {
  if (from) {
    const w = data.workouts.find((x) => x.id === from);
    const e = w && w.exercises.find((x) => x.exerciseId === exerciseId);
    if (e && e.sets.length) return { date: w.date, sets: e.sets, note: e.note, noteDate: w.date };
  }
  // Serije iz zadnjega treninga, kjer so bile; zapisek iz zadnjega, kjer je bila vaja
  // (lahko tudi brez serij: "rama me je bolela, izpustil").
  let best = null, latest = null;
  for (const w of data.workouts) {
    if (w.id === exclude || (before && w.date >= before)) continue;
    const e = w.exercises.find((x) => x.exerciseId === exerciseId);
    if (!e) continue;
    if (!latest || w.date > latest.date) latest = { date: w.date, note: e.note };
    if (e.sets.length && (!best || w.date > best.date)) best = { date: w.date, sets: e.sets };
  }
  if (best) return { ...best, note: latest.note, noteDate: latest.date };
  if (latest && latest.note) return { date: latest.date, sets: [], note: latest.note, noteDate: latest.date };
  return null;
}

/** Kje iskati "zadnjič" za trening v teku. */
export function lastContext(draft = data.draft) {
  if (!draft) return {};
  if (draft.editingId) return { before: draft.startedAt, exclude: draft.editingId };
  // Trening, vpisan za nazaj, gleda samo treninge pred svojim datumom.
  return { from: draft.repeatOf, before: draft.startedAt };
}

/** Serije iz zadnjega treninga (kjerkoli), v katerem je bila vaja. */
export function lastSetsFor(exerciseId, opts) {
  const e = lastEntryFor(exerciseId, opts);
  return e ? e.sets : [];
}

export function lastDateFor(exerciseId) {
  let best = null;
  for (const w of data.workouts) {
    if (w.exercises.some((x) => x.exerciseId === exerciseId) && (!best || w.date > best)) best = w.date;
  }
  return best;
}

export function listWorkouts(query = '') {
  const q = normalizeName(query);
  const list = [...data.workouts].sort((a, b) => (a.date < b.date ? 1 : -1));
  if (!q) return list;
  return list.filter((w) => {
    const d = new Date(w.date);
    const hay = normalizeName(`${w.name} ${dayOf(d)} ${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}`);
    // Datum od začetka številke: "3.11." ni tudi 13. 11.
    if (/^\d/.test(q)) return [q, q.replace(/\s/g, '')].some((x) => new RegExp(`(^|\\D)${x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(hay));
    return hay.includes(q);
  });
}

export function removeWorkout(id) {
  data.workouts = data.workouts.filter((w) => w.id !== id);
  persist();
}

// ---------- moč ----------

export function countsForStrength(s) { return s.kind === 'normal' && s.reps > 0; }

/** Ocena 1RM. Zapisana samo tukaj. */
export function estimate1RM(weightKg, reps) {
  if (!(reps > 0) || weightKg == null) return null;
  return weightKg * (1 + (Math.sqrt(reps) - 1) / 5);
}

export function bodyweightAt(day) {
  const list = listBodyweight();
  if (!list.length) return null;
  let found = null;
  for (const b of list) if (b.date <= day) found = b;
  return (found || list[0]).weightKg;
}

/** Vaje, ki so vsaj enkrat v zgodovini, s številom treningov. */
export function trainedExercises() {
  const counts = new Map();
  for (const w of data.workouts) for (const e of w.exercises) counts.set(e.exerciseId, (counts.get(e.exerciseId) || 0) + 1);
  return listExercises().filter((e) => counts.has(e.id)).map((e) => ({ ...e, sessions: counts.get(e.id) }));
}

/** Najboljša ocena 1RM po treningih, najstarejši prvi. */
export function strengthSeries(exerciseId) {
  const ex = getExercise(exerciseId);
  const points = [];
  let needsBodyweight = false;
  const sorted = [...data.workouts].sort((a, b) => (a.date < b.date ? -1 : 1));
  for (const w of sorted) {
    const e = w.exercises.find((x) => x.exerciseId === exerciseId);
    if (!e) continue;
    const day = dayOf(w.date);
    const bw = ex && ex.usesBodyweight ? bodyweightAt(day) : 0;
    if (ex && ex.usesBodyweight && bw == null) { needsBodyweight = true; continue; }
    let best = null;
    for (const s of e.sets) {
      if (!countsForStrength(s)) continue;
      const v = estimate1RM((s.weightKg || 0) + bw, s.reps);
      if (v > 0 && (best == null || v > best)) best = v;
    }
    if (best != null) points.push({ date: day, value: best });
  }
  return { points, needsBodyweight };
}

/** Najtežja serija v zgodovini (pri isti teži tista z več ponovitvami, prva takšna). Brez vpisane teže šteje kot 0 kg. */
export function personalRecord(exerciseId) {
  let best = null;
  for (const w of data.workouts) {
    const e = w.exercises.find((x) => x.exerciseId === exerciseId);
    if (!e) continue;
    for (const s of e.sets) {
      if (!countsForStrength(s)) continue;
      const kg = s.weightKg || 0;
      const same = best && kg === best.weightKg;
      if (!best || kg > best.weightKg || (same && (s.reps > best.reps || (s.reps === best.reps && w.date < best.date)))) {
        best = { weightKg: kg, reps: s.reps, date: w.date };
      }
    }
  }
  return best;
}

// ---------- statistika ene vaje ----------

/** Treningi s to vajo (samo s serijami), najnovejši prvi: [{ workoutId, name, date, sets }]. */
export function exerciseSessions(exerciseId) {
  const out = [];
  for (const w of data.workouts) {
    const e = w.exercises.find((x) => x.exerciseId === exerciseId);
    if (e && e.sets.length) out.push({ workoutId: w.id, name: w.name, date: w.date, sets: e.sets });
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : -1));
}

/**
 * Serije, ki so ob svojem času presegle dotedanji rekord (isto pravilo kot
 * personalRecord); prvi trening z vajo še nima česa preseči. Vrne Set ključev `${workoutId}:${indeks serije}`.
 */
export function recordSetKeys(exerciseId) {
  const keys = new Set();
  let best = null;
  for (const s of exerciseSessions(exerciseId).reverse()) {
    const hadRecord = !!best;
    s.sets.forEach((x, i) => {
      if (!countsForStrength(x)) return;
      const kg = x.weightKg || 0;
      if (!best || kg > best.weightKg || (kg === best.weightKg && x.reps > best.reps)) {
        if (hadRecord) keys.add(`${s.workoutId}:${i}`);
        best = { weightKg: kg, reps: x.reps };
      }
    });
  }
  return keys;
}

// ---------- telesna teža ----------

export function listBodyweight() {
  return [...data.bodyweightEntries].sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** En vnos na dan; ponoven vpis istega dne prepiše. */
export function setBodyweight(day, kg) {
  const v = num(kg);
  if (v == null || v <= 0) return false;
  const e = data.bodyweightEntries.find((b) => b.date === day);
  if (e) e.weightKg = v;
  else data.bodyweightEntries.push({ id: newId(), date: day, weightKg: v });
  persist();
  return true;
}

export function removeBodyweight(id) {
  data.bodyweightEntries = data.bodyweightEntries.filter((b) => b.id !== id);
  persist();
}

// ---------- koraki ----------
// Ena ročna številka na dan (iz Zdravja na telefonu).

export function listSteps() {
  return [...data.stepsEntries].sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** En vnos na dan; ponoven vpis istega dne prepiše (koraki čez dan rastejo). */
export function setSteps(day, steps) {
  const v = num(steps);
  if (v == null || v < 0 || v > 200000 || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const e = data.stepsEntries.find((x) => x.date === day);
  if (e) e.steps = Math.round(v);
  else data.stepsEntries.push({ id: newId(), date: day, steps: Math.round(v) });
  persist();
  return true;
}

// Kalorije na korak pri 70 kg za običajno hojo (pogost preprost izračun):
// 1000 korakov ≈ 40 kcal; za drugo težo sorazmerno.
const KCAL_PER_STEP_AT_70KG = 0.04;

/** Dolžina koraka v cm, ocenjena iz višine (0,414 × višina); brez višine null. */
export function strideCm() {
  const height = num(data.settings.heightCm);
  return height > 0 ? height * 0.414 : null;
}

/**
 * Ocena kalorij hoje iz korakov: koraki × 0,04 × (teža / 70).
 * Teža je zadnja vpisana do tega dne. Razdalja (km) je samo za prikaz in je
 * null, dokler ni v nastavitvah višine.
 * Vrne { kcal, km } ali null, če ni vpisane teže.
 */
export function stepsEnergy(steps, day = todayIso()) {
  const weightKg = bodyweightAt(day);
  if (!(weightKg > 0) || !(steps > 0)) return null;
  const stride = strideCm();
  return {
    kcal: Math.round(steps * KCAL_PER_STEP_AT_70KG * (weightKg / 70)),
    km: stride > 0 ? (steps * stride) / 100000 : null,
  };
}

/** Kaj manjka za oceno kalorij iz korakov: 'weight' ali null. */
export function stepsEnergyMissing() {
  if (!data.bodyweightEntries.length) return 'weight';
  return null;
}

export function removeSteps(id) {
  data.stepsEntries = data.stepsEntries.filter((x) => x.id !== id);
  persist();
}

/** Prebere korake: "8432", "8.432", "8 432". Vrne število ali null. */
export function parseSteps(text) {
  const m = String(text || '').match(/\d[\d.,\s\u00a0\u202f']*/);
  if (!m) return null;
  // Decimalni del (",5" ali ".0") odreže; ostale pike, vejice in presledki so ločila tisočic.
  const steps = parseInt(m[0].trim().replace(/[.,]\d{1,2}$/, '').replace(/\D/g, ''), 10);
  return steps <= 200000 ? steps : null;
}

// ---------- meritve ----------

export function listMeasurements() { return [...data.measurements].sort(byName); }
export function getMeasurement(id) { return data.measurements.find((m) => m.id === id) || null; }

export function createMeasurement(name, unit = 'cm') {
  const clean = String(name).trim().replace(/\s+/g, ' ');
  if (!clean) return null;
  const n = normalizeName(clean);
  const existing = data.measurements.find((m) => normalizeName(m.name) === n);
  if (existing) return existing;
  const m = { id: newId(), name: clean, unit: UNITS.includes(unit) ? unit : 'cm', createdAt: new Date().toISOString() };
  data.measurements.push(m);
  persist();
  return m;
}

export function removeMeasurement(id) {
  data.measurements = data.measurements.filter((m) => m.id !== id);
  data.measurementEntries = data.measurementEntries.filter((e) => e.measurementId !== id);
  persist();
}

export function listMeasurementEntries(measurementId) {
  return data.measurementEntries
    .filter((e) => e.measurementId === measurementId)
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}

export function setMeasurementEntry(measurementId, day, value) {
  const v = num(value);
  if (v == null) return false;
  const e = data.measurementEntries.find((x) => x.measurementId === measurementId && x.date === day);
  if (e) e.value = v;
  else data.measurementEntries.push({ id: newId(), measurementId, date: day, value: v });
  persist();
  return true;
}

export function removeMeasurementEntry(id) {
  data.measurementEntries = data.measurementEntries.filter((e) => e.id !== id);
  persist();
}

// ---------- cardio ----------

export function listCardio() {
  // Obrnjeno, da je pri istem dnevu prvi zadnji vpis.
  return [...data.cardioEntries].reverse().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

export function addCardio(entry) {
  const c = cleanCardio({ ...entry, id: newId() });
  if (c.durationSec == null && c.distanceKm == null && c.kcal == null) return null;
  data.cardioEntries.push(c);
  // Vnos skrite vrste jo spet pokaže (kot shranjen trening skrito predlogo).
  const hidden = arr(data.settings.hiddenCardioTypes);
  if (hidden.includes(normalizeName(c.type))) data.settings.hiddenCardioTypes = hidden.filter((x) => x !== normalizeName(c.type));
  persist();
  return c;
}

export function updateCardio(id, patch) {
  const i = data.cardioEntries.findIndex((c) => c.id === id);
  if (i < 0) return false;
  data.cardioEntries[i] = cleanCardio({ ...data.cardioEntries[i], ...patch, id });
  persist();
  return true;
}

export function removeCardio(id) {
  data.cardioEntries = data.cardioEntries.filter((c) => c.id !== id);
  persist();
}

/** Vrste cardia iz zgodovine, najpogostejše prve. */
export function cardioTypes() {
  const counts = new Map();
  for (const c of data.cardioEntries) {
    const key = normalizeName(c.type);
    const cur = counts.get(key) || { name: c.type, n: 0 };
    cur.n++;
    counts.set(key, cur);
  }
  return [...counts.values()].sort((a, b) => b.n - a.n).map((x) => x.name);
}

/** Skrite vrste cardia (v nastavitvah, po normaliziranem imenu): ni jih na zaslonu Cardio, vnosi ostanejo. */
export function isCardioTypeHidden(name) {
  return arr(data.settings.hiddenCardioTypes).includes(normalizeName(name));
}

export function setCardioTypeHidden(name, hidden) {
  const k = normalizeName(name);
  const list = arr(data.settings.hiddenCardioTypes).filter((x) => x !== k);
  if (hidden) list.push(k);
  data.settings.hiddenCardioTypes = list;
  persist();
}

// ---------- prehrana ----------
// Živilo: vrednosti so na 100 g (base 'g100') ali na eno enoto (base 'unit', npr.
// ploščica z deklaracije "na kos"). unit = { label, grams } omogoči vnos v kosih;
// grams je pri base 'unit' neobvezen. Vgrajena živila (js/foods.js) imajo id 'c<koda>'.
// Vnos (foodEntry) hrani vrednosti za 1 g ali 1 enoto (per), da zgodovina ostane,
// tudi ko živilo popraviš ali izbrišeš.
// Skeniran izdelek ima še barcode (13 ali 8 števk, js/off.js), brand in source ('off' = Open Food Facts).

// Vsak dan ima štiri obroke (Zajtrk, Kosilo, Večerja, Prigrizki); zapišejo se šele, ko dobijo hrano.
// Obrok = { id, date, name, createdAt }; vnos hrane ima meal = id obroka svojega dne.
// V shemah 6–9 se je dalo obroke dodati in preimenovati: v dneh, ko imajo hrano, ostanejo za štirimi.
// Obroki iz sheme 4–5 imajo id-je spodaj in dobijo ta imena (v tem vrstnem redu).
// Funkcija (ne konstanta), ker jo migrate() kliče že ob nalaganju modula.
function oldMeals() { return [['breakfast', 'Zajtrk'], ['lunch', 'Kosilo'], ['dinner', 'Večerja'], ['snack', 'Prigrizki']]; }

function cleanMeal(m) {
  m = m || {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str(m.date))) return null;
  return {
    id: str(m.id) || newId(),
    date: m.date,
    name: str(m.name).trim().replace(/\s+/g, ' ') || 'Obrok',
    createdAt: str(m.createdAt, new Date().toISOString()),
  };
}

/** Vsak vnos hrane mora imeti obrok svojega dne; manjkajoče se ustvarijo (tudi stari breakfast, lunch …). */
function ensureEntryMeals(d) {
  const has = new Set(d.meals.map((m) => `${m.date}|${m.id}`));
  const missing = new Map();
  for (const e of d.foodEntries) {
    const k = `${e.date}|${e.meal}`;
    if (!has.has(k) && !missing.has(k)) missing.set(k, e);
  }
  const OLD = oldMeals();
  const rank = (id) => { const i = OLD.findIndex(([x]) => x === id); return i < 0 ? 99 : i; };
  const list = [...missing.values()].sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : rank(a.meal) - rank(b.meal)));
  list.forEach((e, i) => {
    const old = OLD.find(([x]) => x === e.meal);
    // createdAt po vrstnem redu, da Zajtrk ostane pred Kosilom.
    const t = new Date(e.date + 'T00:00:00'); t.setSeconds(rank(e.meal) === 99 ? 50 + (i % 9) : rank(e.meal));
    d.meals.push({ id: e.meal, date: e.date, name: old ? old[1] : 'Obrok', createdAt: t.toISOString() });
  });
}

const BUILTIN_FOODS = FOODS.map(([code, name, kcal, protein, carbs, fat, label, grams]) => ({
  id: 'c' + code, name, base: 'g100', kcal, protein, carbs, fat,
  unit: label ? { label, grams } : null, builtin: true,
}));
const BUILTIN_BY_ID = new Map(BUILTIN_FOODS.map((f) => [f.id, f]));

function cleanFood(f) {
  f = f || {};
  const base = f.base === 'unit' ? 'unit' : 'g100';
  const grams = num(f.unit && f.unit.grams);
  const unit = base === 'unit' || grams > 0
    ? { label: str(f.unit && f.unit.label) || 'kos', grams: grams > 0 ? grams : null }
    : null;
  return {
    id: str(f.id) || newId(),
    name: str(f.name).trim().replace(/\s+/g, ' '),
    base,
    kcal: Math.max(0, num(f.kcal) || 0),
    protein: Math.max(0, num(f.protein) || 0),
    carbs: Math.max(0, num(f.carbs) || 0),
    fat: Math.max(0, num(f.fat) || 0),
    unit,
    barcode: /^(\d{8}|\d{13})$/.test(str(f.barcode)) ? f.barcode : null,
    brand: str(f.brand).trim().replace(/\s+/g, ' ') || null,
    source: f.source === 'off' ? 'off' : null,
    createdAt: str(f.createdAt, new Date().toISOString()),
  };
}

function cleanFoodEntry(e) {
  e = e || {};
  const qty = num(e.qty);
  if (!(qty > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(str(e.date))) return null;
  const per = e.per || {};
  return {
    id: str(e.id) || newId(),
    date: e.date,
    meal: str(e.meal) || 'snack',
    foodId: str(e.foodId),
    name: str(e.name) || 'Hrana',
    qty,
    unit: e.unit === 'unit' ? 'unit' : 'g',
    unitLabel: str(e.unitLabel) || null,
    unitGrams: num(e.unitGrams),
    per: { kcal: num(per.kcal) || 0, protein: num(per.protein) || 0, carbs: num(per.carbs) || 0, fat: num(per.fat) || 0 },
    createdAt: str(e.createdAt, new Date().toISOString()),
  };
}

export function getFood(id) {
  return BUILTIN_BY_ID.get(id) || data.foods.find((f) => f.id === id) || null;
}

/** Lastno živilo s to črtno kodo (kot jo vrne normalizeBarcode) ali null. */
export function foodByBarcode(code) { return (code && data.foods.find((f) => f.barcode === code)) || null; }

export function listCustomFoods() { return [...data.foods].sort(byName); }

/** Iskanje po vseh živilih: najprej imena, ki se začnejo z iskanim, nato besede, nato vsebovano. */
export function searchFoods(query, limit = 60) {
  const q = normalizeName(query);
  const all = [...data.foods, ...BUILTIN_FOODS];
  if (!q) return [...all].sort(byName).slice(0, limit);
  // Zadnja skupina: vse besede v katerem koli vrstnem redu, brez končnic ("riž kuhan", "jajca" → Jajce).
  const stems = q.split(/[\s,]+/).filter(Boolean).map((w) => w.slice(0, w.length > 5 ? -2 : w.length > 4 ? -1 : undefined));
  const a = [], b = [], c = [];
  for (const f of all) {
    const n = normalizeName(f.name);
    const words = n.split(/[\s,(]+/);
    if (n.startsWith(q)) a.push(f);
    else if (words.some((w) => w.startsWith(q))) b.push(f);
    else {
      if (f.brand) words.push(...normalizeName(f.brand).split(/[\s,(]+/));
      if (n.includes(q) || stems.every((s) => words.some((w) => w.startsWith(s)))) c.push(f);
    }
  }
  // "piš" najde tudi "Pistacije"; ime, ki se ujema s šumniki vred, gre naprej.
  const raw = String(query).toLowerCase().trim();
  const exactFirst = (x, y) => (y.name.toLowerCase().startsWith(raw) - x.name.toLowerCase().startsWith(raw)) || byName(x, y);
  return [...a.sort(exactFirst), ...b.sort(byName), ...c.sort(byName)].slice(0, limit);
}

/** Hranilne vrednosti za 1 g (unit 'g') ali 1 enoto (unit 'unit'). null, če ni mogoče. */
export function foodPer(food, unit) {
  const v = { kcal: food.kcal, protein: food.protein, carbs: food.carbs, fat: food.fat };
  const grams = food.unit && food.unit.grams;
  let factor;
  if (food.base === 'g100') factor = unit === 'unit' ? (grams ? grams / 100 : null) : 1 / 100;
  else factor = unit === 'unit' ? 1 : (grams ? 1 / grams : null);
  if (factor == null) return null;
  return { kcal: v.kcal * factor, protein: v.protein * factor, carbs: v.carbs * factor, fat: v.fat * factor };
}

/** Enote, v katerih se živilo lahko vpiše: 'g' in/ali 'unit'. */
export function foodUnits(food) {
  const out = [];
  if (food.base === 'g100' || (food.unit && food.unit.grams)) out.push('g');
  if (food.unit) out.push('unit');
  return out;
}

export function entryTotals(e) {
  return { kcal: e.per.kcal * e.qty, protein: e.per.protein * e.qty, carbs: e.per.carbs * e.qty, fat: e.per.fat * e.qty };
}

export function addFoodEntry({ date = todayIso(), meal, foodId, qty, unit = 'g' }) {
  const food = getFood(foodId);
  const q = num(qty);
  const per = food && foodPer(food, unit);
  if (!food || !per || !(q > 0) || !getMeal(date, meal)) return null;
  return addFoodItems(date, meal, [foodItem(food, q, unit)])[0] || null;
}

/** Živilo s količino: { foodId, name, qty, unit, unitLabel, unitGrams, per } (per = vrednosti na 1 g ali 1 enoto). */
export function foodItem(food, qty, unit) {
  return {
    foodId: food.id, name: food.name, qty, unit,
    unitLabel: food.unit ? food.unit.label : null, unitGrams: food.unit ? food.unit.grams : null, per: foodPer(food, unit),
  };
}

/**
 * Doda več živil v obrok naenkrat (moj obrok) ali enkraten vnos brez živila na seznamu
 * (ocena s slike: foodId prazen). Vrne dodane vnose.
 */
export function addFoodItems(date, meal, items) {
  if (!getMeal(date, meal)) return [];
  const now = Date.now();
  // createdAt po vrsti, da ostane vrstni red živil.
  const added = items.map((x, i) => cleanFoodEntry({ ...x, id: newId(), date, meal, createdAt: new Date(now + i).toISOString() })).filter(Boolean);
  if (!added.length) return [];
  ensureMeal(date, meal);
  data.foodEntries.push(...added);
  persist();
  return added;
}

/** Popravi količino, enoto ali obrok. Nova enota vzame vrednosti iz živila, če še obstaja. */
/** Vrednosti vzame od živila, kot je zdaj (to kaže tudi okno); vnosi, ki jih nihče ne odpre, ostanejo. */
export function updateFoodEntry(id, patch) {
  const e = data.foodEntries.find((x) => x.id === id);
  if (!e) return false;
  const qty = 'qty' in patch ? num(patch.qty) : e.qty;
  const unit = patch.unit || e.unit;
  const food = getFood(e.foodId);
  const item = food && foodItem(food, qty, unit);
  if (!(qty > 0) || (unit !== e.unit && !(item && item.per))) return false;
  if (item && item.per) Object.assign(e, { unit, per: item.per, unitLabel: item.unitLabel, unitGrams: item.unitGrams });
  e.qty = qty;
  if (patch.meal && getMeal(e.date, patch.meal)) { ensureMeal(e.date, patch.meal); e.meal = patch.meal; }
  persist();
  return true;
}

export function removeFoodEntry(id) {
  data.foodEntries = data.foodEntries.filter((e) => e.id !== id);
  persist();
}

export function foodEntriesOn(day) {
  return data.foodEntries.filter((e) => e.date === day)
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
}

export function foodTotals(day) {
  const t = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  for (const e of data.foodEntries) {
    if (e.date !== day) continue;
    const x = entryTotals(e);
    t.kcal += x.kcal; t.protein += x.protein; t.carbs += x.carbs; t.fat += x.fat;
  }
  return t;
}

/** Zadnji vnos tega živila (za "zadnjič" in hitro dodajanje). */
export function lastFoodEntry(foodId) {
  let best = null;
  for (const e of data.foodEntries) {
    if (e.foodId === foodId && (!best || e.date > best.date || (e.date === best.date && e.createdAt > best.createdAt))) best = e;
  }
  return best;
}

/** Nazadnje vpisana živila (vsako enkrat), najnovejša prva; samo ta, ki še obstajajo. */
export function recentFoods(limit = 30) {
  const sorted = [...data.foodEntries].sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : (a.createdAt < b.createdAt ? 1 : -1)));
  const seen = new Set(), out = [];
  for (const e of sorted) {
    if (seen.has(e.foodId)) continue;
    seen.add(e.foodId);
    const food = getFood(e.foodId);
    if (food) out.push({ food, last: e });
    if (out.length >= limit) break;
  }
  return out;
}

export function createFood(input) {
  const f = cleanFood({ ...input, id: newId() });
  if (!f.name) return null;
  data.foods.push(f);
  persist();
  return f;
}

export function updateFood(id, input) {
  const i = data.foods.findIndex((f) => f.id === id);
  if (i < 0) return false;
  const f = cleanFood({ ...data.foods[i], ...input, id });
  if (!f.name) return false;
  data.foods[i] = f;
  // Ime v preteklih vnosih sledi živilu; vrednosti ostanejo, kot so bile vpisane.
  for (const e of data.foodEntries) if (e.foodId === id) e.name = f.name;
  persist();
  return true;
}

/** Izbriše lastno živilo; pretekli vnosi ostanejo (imajo svoje vrednosti). */
export function removeFood(id) {
  data.foods = data.foods.filter((f) => f.id !== id);
  persist();
}

// ---------- moji obroki ----------
// Shranjena skupina živil s količinami ("Jajca zajtrk": 3 jajca, 1 toast), ki se doda naenkrat.

function cleanSavedMeal(m) {
  m = m || {};
  const name = str(m.name).trim().replace(/\s+/g, ' ');
  // Postavka je kot vnos hrane, samo brez dneva in obroka.
  const items = arr(m.items).map((x) => cleanFoodEntry({ ...x, date: '2000-01-01' })).filter(Boolean)
    .map(({ foodId, name: n, qty, unit, unitLabel, unitGrams, per }) => ({ foodId, name: n, qty, unit, unitLabel, unitGrams, per }));
  return name && items.length ? { id: str(m.id) || newId(), name, items, createdAt: str(m.createdAt, new Date().toISOString()) } : null;
}

/** Moji obroki po abecedi. Vrednosti sledijo živilu, dokler je na seznamu. */
export function listSavedMeals() {
  return [...data.savedMeals].sort(byName).map((m) => ({
    ...m,
    items: m.items.map((x) => {
      const food = getFood(x.foodId);
      return food && foodPer(food, x.unit) ? foodItem(food, x.qty, x.unit) : { ...x };
    }),
  }));
}

/** Shrani nov obrok (id null) ali prepiše obstoječega. Vrne ga ali null (brez imena ali živil). */
export function saveSavedMeal({ id = null, name, items }) {
  const old = id && data.savedMeals.find((m) => m.id === id);
  const m = cleanSavedMeal({ id: old ? id : newId(), name, items, createdAt: old ? old.createdAt : undefined });
  if (!m) return null;
  if (old) data.savedMeals[data.savedMeals.indexOf(old)] = m;
  else data.savedMeals.push(m);
  persist();
  return m;
}

export function removeSavedMeal(id) {
  data.savedMeals = data.savedMeals.filter((m) => m.id !== id);
  persist();
}

// ---------- obroki ----------

/**
 * Obroki dneva: vedno štirje osnovni, za njimi drugi iz starejših različic, če imajo hrano.
 * Star obrok z istim imenom (npr. "Kosilo" s svojim id-jem) stoji na mestu osnovnega.
 */
export function mealsOn(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return [];
  const used = new Set(data.foodEntries.filter((e) => e.date === day).map((e) => e.meal));
  const own = data.meals.filter((m) => m.date === day && used.has(m.id));
  const take = (test) => { const i = own.findIndex(test); return i < 0 ? null : own.splice(i, 1)[0]; };
  const byId = oldMeals().map(([id]) => take((m) => m.id === id));
  const basic = oldMeals().map(([id, name], i) => byId[i]
    || take((m) => normalizeName(m.name) === normalizeName(name))
    || cleanMeal({ id, date: day, name, createdAt: new Date(`${day}T00:00:0${i}`).toISOString() }));
  return [...basic, ...own.sort((x, y) => (x.createdAt < y.createdAt ? -1 : x.createdAt > y.createdAt ? 1 : 0))];
}

/** Osnovni obrok se zapiše med podatke, ko dobi prvo hrano. */
function ensureMeal(day, id) {
  const m = getMeal(day, id);
  if (m && !data.meals.some((x) => x.date === day && x.id === id)) data.meals.push(m);
}

export function getMeal(day, id) {
  return mealsOn(day).find((m) => m.id === id) || null;
}

/** Izbriše vso hrano v obroku; obrok ostane prazen. */
export function clearMeal(day, id) {
  data.foodEntries = data.foodEntries.filter((e) => !(e.date === day && e.meal === id));
  persist();
}

/** Dnevni cilji iz nastavitev; null pomeni, da cilja ni. */
export function nutritionGoals() {
  const s = data.settings;
  const g = (k) => (num(s[k]) > 0 ? num(s[k]) : null);
  return { kcal: g('kcalGoal'), protein: g('proteinGoal'), carbs: g('carbsGoal'), fat: g('fatGoal') };
}

// ---------- koledar in povzetki ----------

/** Ponedeljek tedna, v katerem je dan. */
export function weekStart(day) {
  const d = new Date(day + 'T12:00:00');
  const wd = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - wd);
  return dayOf(d);
}

export function activityDays() {
  const training = new Set(data.workouts.map((w) => dayOf(w.date)));
  const cardio = new Set(data.cardioEntries.map((c) => c.date));
  return { training, cardio };
}

/** Zaporedni tedni (do vključno tega ali prejšnjega) z vsaj enim treningom ali cardiem. */
export function weekStreak() {
  const { training, cardio } = activityDays();
  const weeks = new Set([...training, ...cardio].map(weekStart));
  let w = weekStart(todayIso());
  let streak = 0;
  // Ta teden še teče: če še ni aktivnosti, se niz šteje od prejšnjega.
  if (!weeks.has(w)) w = shiftDay(w, -7);
  while (weeks.has(w)) { streak++; w = shiftDay(w, -7); }
  return streak;
}

/**
 * Povprečja po tednih (ponedeljek–nedelja), najnovejši prvi, samo tedni s podatki:
 * [{ from, to, kg, weighIns, kcal, protein, foodDays }]. Hrana šteje samo dneve z vnosi
 * in brez današnjega, ker ta še ni končan.
 */
export function weeklyAverages() {
  const today = todayIso();
  const weeks = new Map();
  const week = (day) => {
    const from = weekStart(day);
    if (!weeks.has(from)) weeks.set(from, { from, to: shiftDay(from, 6), kgSum: 0, weighIns: 0, kcalSum: 0, proteinSum: 0, days: new Set() });
    return weeks.get(from);
  };
  for (const b of data.bodyweightEntries) { const w = week(b.date); w.kgSum += b.weightKg; w.weighIns++; }
  for (const e of data.foodEntries) {
    if (e.date >= today) continue;
    const w = week(e.date), x = entryTotals(e);
    w.kcalSum += x.kcal; w.proteinSum += x.protein; w.days.add(e.date);
  }
  const avg = (sum, n) => (n ? sum / n : null);
  return [...weeks.values()].sort((a, b) => (a.from < b.from ? 1 : -1)).map((w) => ({
    from: w.from, to: w.to,
    kg: avg(w.kgSum, w.weighIns), weighIns: w.weighIns,
    kcal: avg(w.kcalSum, w.days.size), protein: avg(w.proteinSum, w.days.size), foodDays: w.days.size,
  }));
}

export function shiftDay(day, delta) {
  const d = new Date(day + 'T12:00:00');
  d.setDate(d.getDate() + delta);
  return dayOf(d);
}

export function cardioTotals(fromDay, toDay) {
  const t = { count: 0, durationSec: 0, distanceKm: 0, kcal: 0 };
  for (const c of data.cardioEntries) {
    if (c.date < fromDay || c.date > toDay) continue;
    t.count++;
    t.durationSec += c.durationSec || 0;
    t.distanceKm += c.distanceKm || 0;
    t.kcal += c.kcal || 0;
  }
  return t;
}

// ---------- varnostna kopija ----------

export function exportJson() { return JSON.stringify(data, null, 1); }
export function backupName() { return `trening-kopija-${todayIso()}.json`; }

const BACKUP_EVERY_DAYS = 30;
const BACKUP_SNOOZE_DAYS = 3;

/** Kopija je narejena: naslednji opomnik čez 30 dni. */
export function markBackupDone(day = todayIso()) {
  data.settings.lastBackupAt = day;
  data.settings.backupRemindOn = shiftDay(todayIso(), BACKUP_EVERY_DAYS);
  persist();
}

/** Kopija na Drive gre enkrat na teden (od ponedeljka); ročni izvoz je ne nadomesti. */
export function markDriveDone(day) {
  data.settings.lastDriveAt = day;
  markBackupDone(day);
}
export function driveBackupDue() {
  return !(data.settings.lastDriveAt >= weekStart(todayIso()));
}

/** "Kasneje": opomnik se vrne čez nekaj dni. */
export function snoozeBackupReminder() {
  data.settings.backupRemindOn = shiftDay(todayIso(), BACKUP_SNOOZE_DAYS);
  persist();
}

/**
 * Ali je čas za opomnik. Štetje začne, ko je v aplikaciji prvi podatek,
 * da prazen telefon ne opominja za prazno kopijo.
 */
export function backupReminderDue() {
  if (!hasData()) return false;
  if (!data.settings.backupRemindOn) {
    data.settings.backupRemindOn = shiftDay(todayIso(), BACKUP_EVERY_DAYS);
    persist();
    return false;
  }
  return todayIso() >= data.settings.backupRemindOn;
}

/** Ali je v aplikaciji sploh kaj, kar bi bilo škoda izgubiti. */
export function hasData() {
  const s = summary();
  return s.workouts + s.cardio + s.bodyweight + s.steps + s.food + data.measurementEntries.length > 0;
}

export function lastBackupDay() { return data.settings.lastBackupAt || null; }

export function summary(d = data) {
  return {
    workouts: d.workouts.length,
    exercises: d.exercises.length,
    cardio: d.cardioEntries.length,
    bodyweight: d.bodyweightEntries.length,
    steps: (d.stepsEntries || []).length,
    food: (d.foodEntries || []).length,
  };
}

/** Prebere in preveri kopijo (nove ali stare aplikacije). Ne uveljavi je. */
export function readBackup(text) {
  let parsed;
  try { parsed = JSON.parse(text); } catch { throw new Error('not-json'); }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.workouts)) throw new Error('not-a-backup');
  if (parsed.app === 'gymapp' && parsed.schemaVersion > SCHEMA_VERSION) throw new Error('newer');
  const d = migrate(parsed);
  return { data: d, counts: summary(d), legacy: parsed.app !== 'gymapp' };
}

/** Zamenja vse podatke s kopijo. Vrne false (in pusti stare), če se ne dajo shraniti. */
export function applyBackup(d) {
  const old = data;
  data = d;
  // Stara aplikacija nastavitev ni imela: ostanejo trenutne (barva, cilji, višina).
  if (!data.settings.accent) data.settings = { ...old.settings };
  data.settings.lastBackupAt = todayIso();
  data.settings.backupRemindOn = shiftDay(todayIso(), BACKUP_EVERY_DAYS);
  const bad = unreadable;
  unreadable = null;
  if (persist()) return true;
  unreadable = bad;
  data = old;
  return false;
}
