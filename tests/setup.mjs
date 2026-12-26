// Testi: node --test tests/*.test.mjs (Node 22 ali novejši, brez odvisnosti). Podatki so izmišljeni.
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => { mem.set(k, String(v)); },
  removeItem: (k) => { mem.delete(k); },
};
export const store = await import('../js/store.js');

/** Naloži podatke, kot bi jih uvozili iz kopije. */
export function load(data) {
  const { data: d } = store.readBackup(JSON.stringify({ app: 'gymapp', schemaVersion: store.SCHEMA_VERSION, workouts: [], ...data }));
  store.applyBackup(d);
}
export const plain = (x) => JSON.parse(JSON.stringify(x));
export const workout = (date, exercises, name = 'Push') => ({ id: `w-${date}-${name}`, name, date: `${date}T10:00:00.000Z`, exercises });
export const normal = (weightKg, reps) => ({ kind: 'normal', weightKg, reps });
