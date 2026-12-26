import test from 'node:test';
import assert from 'node:assert/strict';
import { store, load, plain, workout, normal } from './setup.mjs';

const egg = { id: 'f-egg', name: 'Jajce', base: 'unit', kcal: 75, protein: 6.5, carbs: 0.5, fat: 5, unit: { label: 'kos', grams: 60 } };
const toast = { id: 'f-toast', name: 'Toast', base: 'g100', kcal: 260, protein: 8, carbs: 48, fat: 4, unit: { label: 'rezina', grams: 25 } };
const today = store.todayIso();

test('izvoz in uvoz ohranita vse zbirke', () => {
  load({
    settings: { accent: 'blue', kcalGoal: 1900, bands: ['blue-xthin'] },
    exercises: [{ id: 'e1', name: 'Bench' }], templates: [{ id: 't1', name: 'Push', exerciseIds: ['e1'], hidden: true }],
    workouts: [{ ...workout('2026-12-01', [{ exerciseId: 'e1', note: 'ok', sets: [normal(60, 5), { kind: 'band', band: 'green', reps: 12 }, { kind: 'band', band: 'blue-xthin', reps: 8 }, { kind: 'time', seconds: 45 }] }]), note: 'malo spanja' }],
    bodyweightEntries: [{ id: 'b1', date: '2026-12-01', weightKg: 61.2 }], stepsEntries: [{ id: 's1', date: '2026-12-01', steps: 8432 }],
    measurements: [{ id: 'm1', name: 'Pas' }], measurementEntries: [{ id: 'me1', measurementId: 'm1', date: '2026-12-01', value: 70 }],
    cardioEntries: [{ id: 'c1', date: '2026-12-01', type: 'Tek', durationSec: 1800, distanceKm: 5 }], foods: [egg, toast],
    meals: [{ id: 'x', date: '2026-12-01', name: 'Zajtrk' }],
    foodEntries: [{ id: 'fe1', date: '2026-12-01', meal: 'x', foodId: 'f-egg', name: 'Jajce', qty: 3, unit: 'unit', per: { kcal: 75 } }],
    savedMeals: [{ id: 'sm1', name: 'Jajca zajtrk', items: [store.foodItem(egg, 3, 'unit')] }],
  });
  const before = store.exportJson();
  store.applyBackup(store.readBackup(before).data);
  assert.deepEqual(JSON.parse(store.exportJson()), JSON.parse(before));
});

test('kopija nikoli ne vsebuje ključa in naslova za Drive', () => {
  store.setAiKey('sk-ant-skrivnost'); store.setDriveUrl('https://script.google.com/macros/s/skrivnost/exec');
  assert.equal(store.getAiKey(), 'sk-ant-skrivnost');
  assert.ok(!store.exportJson().includes('skrivnost'));
  store.setAiKey(''); store.setDriveUrl('');
  assert.equal(store.getAiKey(), '');
});

test('moj obrok: shrani, dodaj, sledi živilu in preživi njegov izbris', () => {
  load({ foods: [egg, toast] });
  const m = store.saveSavedMeal({ name: '  Jajca   zajtrk ', items: [store.foodItem(egg, 3, 'unit'), store.foodItem(toast, 1, 'unit')] });
  assert.equal(m.name, 'Jajca zajtrk');
  const meal = store.mealsOn(today)[0].id;
  const added = store.addFoodItems(today, meal, store.listSavedMeals()[0].items);
  assert.deepEqual(added.map((e) => [e.name, e.qty]), [['Jajce', 3], ['Toast', 1]]);
  assert.equal(Math.round(store.foodTotals(today).kcal), 3 * 75 + 65);
  assert.deepEqual(store.foodEntriesOn(today).map((e) => e.name), ['Jajce', 'Toast']);

  store.updateFood('f-egg', { kcal: 80 });
  assert.equal(store.listSavedMeals()[0].items[0].per.kcal, 80);
  store.removeFood('f-egg');
  assert.equal(store.listSavedMeals()[0].items.length, 2);
  assert.equal(store.saveSavedMeal({ id: m.id, name: 'Samo toast', items: [store.foodItem(toast, 2, 'unit')] }).id, m.id);
  assert.equal(store.listSavedMeals().length, 1);
  assert.equal(store.saveSavedMeal({ name: 'Prazen', items: [] }), null);
});

test('ocena s slike je enkraten vnos: ni med živili ne med zadnjimi', () => {
  load({});
  const meal = store.mealsOn(today)[1].id;
  const [e] = store.addFoodItems(today, meal, [{ foodId: '', name: 'Rižota', qty: 1, unit: 'unit', unitLabel: 'porcija', unitGrams: 350, per: { kcal: 520, protein: 20, carbs: 70, fat: 16 } }]);
  assert.equal(store.foodTotals(today).kcal, 520);
  assert.equal(store.listCustomFoods().length, 0);
  assert.equal(store.recentFoods().length, 0);
  assert.ok(store.updateFoodEntry(e.id, { qty: 0.5 }));
  assert.equal(store.foodTotals(today).kcal, 260);
});

test('tedenska povprečja: ponedeljek–nedelja, hrana brez današnjega dne', () => {
  const mon = store.shiftDay(store.weekStart(today), -7), sun = store.shiftDay(mon, 6);
  const food = (id, date, kcal) => ({ id, date, meal: 'lunch', foodId: '', name: 'x', qty: 1, unit: 'unit', per: { kcal, protein: 10 } });
  load({
    bodyweightEntries: [{ id: '1', date: mon, weightKg: 62 }, { id: '2', date: sun, weightKg: 61 }, { id: '3', date: store.shiftDay(sun, 1), weightKg: 60 }],
    foodEntries: [food('a', mon, 1000), food('b', mon, 800), food('c', sun, 2000), food('d', today, 9999)],
  });
  const weeks = store.weeklyAverages();
  assert.deepEqual(weeks.map((w) => w.from), [store.weekStart(today), mon]);
  assert.deepEqual(plain(weeks[1]), { from: mon, to: sun, kg: 61.5, weighIns: 2, kcal: 1900, protein: 15, foodDays: 2 });
  assert.equal(weeks[0].kg, 60);
  assert.equal(weeks[0].kcal, null);
});

test('PR: tudi vaja brez teže, prvi trening ni rekord, isti rekord ima prvi datum', () => {
  const ex = (sets) => [{ exerciseId: 'e1', sets }];
  load({ exercises: [{ id: 'e1', name: 'Zgibi' }], workouts: [workout('2026-12-01', ex([normal(null, 8), normal(null, 9)])), workout('2026-12-08', ex([normal(null, 10)]))] });
  assert.deepEqual({ ...store.personalRecord('e1') }, { weightKg: 0, reps: 10, date: '2026-12-08T10:00:00.000Z' });
  assert.deepEqual([...store.recordSetKeys('e1')], ['w-2026-12-08-Push:0']);
  assert.equal(store.strengthSeries('e1').points.length, 0);
  load({ exercises: [{ id: 'e1', name: 'Bench' }], workouts: [workout('2026-12-15', ex([normal(60, 5)])), workout('2026-12-01', ex([normal(60, 5)]))] });
  assert.equal(store.personalRecord('e1').date.slice(0, 10), '2026-12-01');
});

test('iskanje po datumu v arhivu ne zadene 13. 11.', () => {
  load({ workouts: [workout('2026-11-03', []), workout('2026-11-13', []), workout('2026-11-23', [], '5x5')] });
  assert.deepEqual(store.listWorkouts('3.11.').map((w) => w.date.slice(0, 10)), ['2026-11-03']);
  assert.equal(store.listWorkouts('5x5').length, 1);
  assert.equal(store.listWorkouts('pus').length, 2);
});

test('zadnji cardio istega dne je tisti, ki je bil vpisan zadnji', () => {
  load({ cardioEntries: [{ id: 'a', date: today, type: 'Tek', distanceKm: 10 }, { id: 'b', date: today, type: 'Tek', distanceKm: 5 }] });
  assert.equal(store.listCardio()[0].distanceKm, 5);
});

test('kopija stare aplikacije se uvozi', () => {
  const r = store.readBackup(JSON.stringify({ schemaVersion: 7, exercises: [{ id: 'e', name: 'Počep' }], workouts: [{ id: 'w', name: 'Legs', date: '2026-01-05T09:00:00.000Z', exercises: [{ exerciseId: 'e', sets: [{ weightKg: 80, reps: 5 }] }] }], cardioEntries: [{ id: 'c', date: '2026-01-06', kcal: 300 }] }));
  assert.ok(r.legacy);
  assert.deepEqual([r.counts.workouts, r.counts.cardio], [1, 1]);
  assert.throws(() => store.readBackup('{"a":1}'), /not-a-backup/);
});

test('šumniki in čustveni simboli preživijo zapis, ki je samo ASCII', () => {
  load({ exercises: [{ id: 'e1', name: 'Počep čšž 💪 \\u010d' }] });
  store.updateExercise('e1', { note: 'več "narekovajev" \\ in\nvrstic' });
  const raw = localStorage.getItem('gymapp');
  assert.match(raw, /^[\x00-\x7f]*$/);
  assert.deepEqual(plain(JSON.parse(raw).exercises), plain(JSON.parse(store.exportJson()).exercises));
  assert.equal(JSON.parse(raw).exercises[0].name, 'Počep čšž 💪 \\u010d');
});

test('kopija iz novejše različice se ne uvozi', () => {
  assert.throws(() => store.readBackup(JSON.stringify({ app: 'gymapp', schemaVersion: store.SCHEMA_VERSION + 1, workouts: [] })), /newer/);
});

test('uvoz, ki se ne da shraniti, pusti stare podatke', () => {
  load({ bodyweightEntries: [{ id: 'b', date: '2026-12-01', weightKg: 61 }] });
  const set = localStorage.setItem;
  localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  try {
    assert.equal(store.applyBackup(store.readBackup(JSON.stringify({ app: 'gymapp', schemaVersion: 9, workouts: [] })).data), false);
  } finally { localStorage.setItem = set; }
  assert.equal(JSON.parse(store.exportJson()).bodyweightEntries.length, 1);
});

test('neprebran zapis se ne prepiše, dokler ga uporabnik ne zavrže', async () => {
  localStorage.setItem('gymapp', '{pokvarjeno');
  const other = await import('../js/store.js?pokvarjeno');
  assert.equal(other.unreadableData(), '{pokvarjeno');
  other.setBodyweight('2026-12-01', 60);
  assert.equal(localStorage.getItem('gymapp'), '{pokvarjeno');
  // Uvoz, ki se ne da shraniti, zapisa ne sme sprostiti.
  const set = localStorage.setItem;
  localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  try { assert.equal(other.applyBackup(other.readBackup('{"app":"gymapp","schemaVersion":9,"workouts":[]}').data), false); } finally { localStorage.setItem = set; }
  assert.equal(other.unreadableData(), '{pokvarjeno');
  other.discardUnreadable();
  assert.equal(JSON.parse(localStorage.getItem('gymapp')).app, 'gymapp');
  other.setBodyweight('2026-12-01', 60);
  assert.equal(JSON.parse(localStorage.getItem('gymapp')).bodyweightEntries.length, 1);
});

test('ponovljen trening: preskočena vaja ostane v predlogi', () => {
  load({
    exercises: [{ id: 'e1', name: 'Bench' }, { id: 'e2', name: 'Dips' }], templates: [{ id: 't1', name: 'Push', exerciseIds: ['e1', 'e2'] }],
    workouts: [workout('2026-12-01', [{ exerciseId: 'e1', sets: [normal(60, 5)] }, { exerciseId: 'e2', sets: [normal(null, 8)] }])],
  });
  store.repeatWorkout(store.listWorkouts()[0].id);
  store.updateDraft((d) => { d.exercises[0].sets = [normal(62.5, 5)]; });
  store.saveWorkout();
  assert.deepEqual(plain(JSON.parse(store.exportJson()).templates[0].exerciseIds), ['e1', 'e2']);
});

test('zapisek treninga gre v podatke, naslednji trening je brez njega', () => {
  load({ exercises: [{ id: 'e1', name: 'Bench' }] });
  store.startWorkout('Push');
  store.updateDraft((d) => { d.note = '  malo spanja '; d.exercises.push({ exerciseId: 'e1', note: '', sets: [normal(60, 5)] }); });
  const w = store.saveWorkout();
  assert.equal(JSON.parse(store.exportJson()).workouts[0].note, 'malo spanja');
  assert.equal(store.startWorkout('Push').note, '');
  store.discardDraft();
  assert.equal(store.repeatWorkout(w.id).note, '');
  store.discardDraft();
  assert.equal(store.editWorkout(w.id).note, 'malo spanja');
  store.updateDraft((d) => { d.note = 'dobro spanje'; });
  assert.equal(store.saveWorkout().note, 'dobro spanje');
});

test('elastike: seznam po debelini, dvojnikov ni, izbris in stari zapisi ne spremenijo zgodovine', () => {
  const sets = ['yellow', 'red-thick', 'bw', 'blue-medium', 'neznana', 'red-ogromna', 'red-thin-x'].map((band) => ({ kind: 'band', band, reps: 10 }));
  load({ exercises: [{ id: 'e1', name: 'Poteg' }], workouts: [workout('2026-12-01', [{ exerciseId: 'e1', sets }])] });
  const saved = () => store.listWorkouts()[0].exercises[0].sets.map((s) => s.band);
  assert.deepEqual(saved(), ['yellow', 'red-thick', 'bw', 'blue-medium', null, null, null]);
  assert.deepEqual(store.listBands(), ['yellow-thin', 'green-thin', 'teal-thin', 'red-thin', 'red-thick']);
  assert.ok(store.addBand('black', 'xthin'));
  assert.ok(!store.addBand('black', 'xthin'));
  assert.ok(!store.addBand('zlata', 'thin'));
  assert.equal(store.listBands()[0], 'black-xthin');
  for (const b of store.listBands()) store.removeBand(b);
  assert.deepEqual(store.listBands(), []);
  assert.deepEqual(saved().slice(0, 4), ['yellow', 'red-thick', 'bw', 'blue-medium']);
});

test('obroki: vedno štirje osnovni, stari dodatni samo s hrano', () => {
  const day = '2026-12-10';
  const food = (id, meal) => ({ id, date: day, meal, foodId: '', name: 'x', qty: 1, unit: 'unit', per: { kcal: 100 } });
  load({
    meals: [{ id: 'm1', date: day, name: 'Obrok 1' }, { id: 'm2', date: day, name: 'kosilo' }, { id: 'm3', date: day, name: 'Prazen' }],
    foodEntries: [food('a', 'm1'), food('b', 'm2')],
  });
  assert.deepEqual(store.mealsOn(day).map((m) => m.name), ['Zajtrk', 'kosilo', 'Večerja', 'Prigrizki', 'Obrok 1']);
  assert.deepEqual(store.mealsOn(today).map((m) => m.id), ['breakfast', 'lunch', 'dinner', 'snack']);
  // Premik v prazen osnovni obrok in nazaj preživi zapis in ponovno branje.
  assert.ok(store.updateFoodEntry('a', { meal: 'dinner' }));
  store.applyBackup(store.readBackup(store.exportJson()).data);
  assert.deepEqual(store.mealsOn(day).map((m) => m.name), ['Zajtrk', 'kosilo', 'Večerja', 'Prigrizki']);
  store.clearMeal(day, 'm2');
  assert.deepEqual(store.foodEntriesOn(day).map((e) => e.id), ['a']);
  assert.equal(store.mealsOn(day)[1].name, 'Kosilo');
});

test('izbris vaje jo odstrani povsod', () => {
  load({
    exercises: [{ id: 'e1', name: 'Bench' }, { id: 'e2', name: 'Dips' }], templates: [{ id: 't1', name: 'Push', exerciseIds: ['e1', 'e2'] }],
    workouts: [workout('2026-12-01', [{ exerciseId: 'e1', sets: [normal(60, 5)] }, { exerciseId: 'e2', sets: [normal(null, 8)] }])],
  });
  assert.equal(store.exerciseUses('e1'), 1);
  store.removeExercise('e1');
  assert.ok(!store.exportJson().includes('"e1"'));
  assert.equal(store.exerciseUses('e2'), 1);
});

test('iskanje živil: besede v poljubnem redu in brez končnic', () => {
  load({});
  const first = (q) => store.searchFoods(q).map((f) => f.name);
  assert.ok(first('riž kuhan').includes('Riž, bel, kuhan'));
  assert.ok(first('jajca').includes('Jajce, trdo kuhano'));
  assert.ok(first('piščanec prsi').includes('Piščančje prsi, pečene'));
  assert.deepEqual(first('losos pečen'), ['Losos, pečen']);
  assert.deepEqual(first('avokado xyz'), []);
});

test('urejen vnos dobi vrednosti živila, kot je zdaj; neodprti ostanejo', () => {
  load({ foods: [{ ...toast, kcal: 630 }] });
  const meal = store.mealsOn(today)[0].id;
  const a = store.addFoodEntry({ meal, foodId: 'f-toast', qty: 200 });
  store.addFoodEntry({ meal, foodId: 'f-toast', qty: 100 });
  store.updateFood('f-toast', { kcal: 260 });
  assert.equal(store.foodTotals(today).kcal, 1890);
  store.updateFoodEntry(a.id, { qty: 2, unit: 'unit' });
  assert.equal(store.foodTotals(today).kcal, 630 + 130);
  assert.deepEqual([a.unitLabel, a.unitGrams], ['rezina', 25]);
  // Kos nima več teže: vnos v kosih se še vedno da urediti, vrednost ostane.
  store.updateFood('f-toast', { unit: null });
  assert.ok(store.updateFoodEntry(a.id, { qty: 3 }));
  assert.equal(store.foodTotals(today).kcal, 630 + 195);
});

test('kopija na Drive: enkrat na teden od ponedeljka, ročni izvoz je ne nadomesti', () => {
  const monday = store.weekStart(today);
  load({});
  assert.ok(store.driveBackupDue());
  load({ settings: { lastDriveAt: store.shiftDay(monday, -1) } });
  store.markBackupDone();
  assert.ok(store.driveBackupDue());
  store.markDriveDone(monday);
  assert.ok(!store.driveBackupDue());
});
