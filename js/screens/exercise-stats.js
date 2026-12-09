// Statistika ene vaje (#/napredek/vaja/<id>): PR, koledar "Kdaj sem jo delala" s serijami
// izbranega dne, ocena 1RM. Ni svoj zavihek: usmeri ga Napredek.
import * as store from '../store.js';
import {
  h, subHeader, iconButton, iconEl, actionSheet, confirmSheet, promptSheet, toast, undoToast,
  fmt, fmtClock, fmtRelative, fmtDateLong, monthName, plural,
} from '../ui.js';
import { lineChart, filterPeriod } from '../chart.js';
import { setLabels, BAND_INFO, renameExercise, mergeExercisePicker } from './training.js';

// Obdobje grafa 1RM. id-ji so isti kot v chart.js, da velja filterPeriod.
const PERIODS = [
  { id: '1m', label: '30 dni' },
  { id: '3m', label: '3 mes.' },
  { id: '1y', label: 'Leto' },
  { id: 'all', label: 'Vse' },
];
let period = '1m';

const MONTHS_GENITIVE = ['januarja', 'februarja', 'marca', 'aprila', 'maja', 'junija', 'julija', 'avgusta', 'septembra', 'oktobra', 'novembra', 'decembra'];

// Koledar vaje: prikazan mesec ('YYYY-MM') in izbran dan; ob drugi vaji se ponastavita.
let calFor = null, calMonth = null, calDay = null;

export function renderExerciseStats(root, ctx, id) {
  const ex = store.getExercise(id);
  if (!ex) {
    root.append(subHeader({ back: '#/napredek', title: 'Vaja' }));
    root.append(h('div', { class: 'content' }, h('p', { class: 'muted-note' }, 'Te vaje ni več.')));
    return;
  }
  const sessions = store.exerciseSessions(id);
  // Nazaj tja, od koder si prišla (trening, seznam vaj, Napredek, arhiv).
  const prev = document.body.dataset.prev || '';
  const back = prev.startsWith('#/') && !prev.includes('/vaja/') ? prev : '#/napredek';

  root.append(subHeader({
    back,
    eyebrow: 'Vaja',
    title: ex.name,
    sub: subtitle(sessions),
    right: [iconButton('more', `Možnosti za ${ex.name}`, () => exerciseMenu(ctx, ex))],
  }));

  const body = h('div', { class: 'content' });
  root.append(body);

  if (!sessions.length) {
    body.append(h('p', { class: 'muted-note' }, 'Ko to vajo shraniš v treningu, se tu pokaže njen napredek.'));
    return;
  }

  const kinds = new Set(sessions.flatMap((s) => s.sets.map((x) => x.kind)));
  const strength = sessions.some((s) => s.sets.some(store.countsForStrength));
  const kind = strength ? 'normal' : kinds.has('time') ? 'time' : kinds.has('band') ? 'band' : 'normal';

  const tiles = h('div', { class: 'stat-tiles stat-tiles--one' }, recordTile(ex, sessions, kind));
  body.append(tiles);
  body.append(calendarCard(ex, sessions));
  if (strength) body.append(oneRmCard(ctx, ex));
}

/** "v treningu Legs · 24-krat od marca" */
function subtitle(sessions) {
  if (!sessions.length) return 'še ni v zgodovini';
  const names = new Map();
  for (const s of sessions) names.set(s.name, (names.get(s.name) || 0) + 1);
  const top = [...names.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const first = new Date(sessions[sessions.length - 1].date);
  const since = MONTHS_GENITIVE[first.getMonth()] + (first.getFullYear() !== new Date().getFullYear() ? ` ${first.getFullYear()}` : '');
  return `v treningu ${top} · ${sessions.length}-krat od ${since}`;
}

// ---------------------------------------------------------------------------
// PR
// ---------------------------------------------------------------------------

function recordTile(ex, sessions, kind) {
  if (kind === 'time') {
    const best = store.exerciseTotals(ex.id).maxSeconds;
    return tile('trophy', 'PR', best ? fmtClock(best) : '—', sub(null, 'najdaljši čas'), true);
  }
  if (kind === 'band') {
    let best = null;
    for (const s of sessions) for (const x of s.sets) if (x.kind === 'band' && x.reps > 0 && (!best || x.reps > best.reps)) best = { ...x, date: s.date };
    return tile('trophy', 'PR', best ? ['×', ` ${best.reps}`] : '—',
      sub(best ? h('b', null, fmtRelative(best.date)) : null, best && best.band ? BAND_INFO[best.band].name : 'največ ponovitev'), true);
  }
  const pr = store.personalRecord(ex.id);
  const { points } = store.strengthSeries(ex.id);
  const best1rm = points.length ? Math.max(...points.map((pt) => pt.value)) : null;
  if (!pr) return tile('trophy', 'PR', '—', sub(null, 'še ni serije s težo'), true);
  return tile('trophy', 'PR', pr.weightKg ? [`${fmt(pr.weightKg, 2)} kg`, h('small', null, `× ${pr.reps}`)] : [String(pr.reps), h('small', null, 'pon')],
    sub(h('b', null, fmtRelative(pr.date)), best1rm ? `ocena 1RM ${fmt(best1rm, 0)} kg` : ''), true);
}

function tile(iconName, title, value, subEl, hi = false) {
  return h('div', { class: `card stat-tile${hi ? ' stat-tile--hi' : ''}` },
    h('div', { class: 'stat-tile__head' }, h('span', { class: 'ring' }, iconEl(iconName, 16)), title),
    h('div', { class: 'stat-tile__val' }, value),
    subEl);
}

function sub(strong, text) {
  return h('div', { class: 'stat-tile__sub' }, strong, text ? h('span', null, text) : null);
}

// ---------------------------------------------------------------------------
// Kdaj sem jo delala: koledar, pod njim serije izbranega dne
// ---------------------------------------------------------------------------

const WEEKDAY_LETTERS = ['P', 'T', 'S', 'Č', 'P', 'S', 'N'];

function calendarCard(ex, sessions) {
  const records = store.recordSetKeys(ex.id);
  const byDay = new Map();
  for (const s of sessions) {
    const d = store.dayOf(s.date);
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d).push(s);
  }
  const prDays = new Set(sessions.filter((s) => s.sets.some((_, i) => records.has(`${s.workoutId}:${i}`))).map((s) => store.dayOf(s.date)));
  if (calFor !== ex.id || !byDay.has(calDay)) {
    calFor = ex.id;
    calDay = store.dayOf(sessions[0].date);
    calMonth = calDay.slice(0, 7);
  }

  const card = h('section', { class: 'card card--pad ex-cal' });
  const paint = () => {
    const today = store.todayIso();
    const [y, m] = calMonth.split('-').map(Number);
    const days = new Date(y, m, 0).getDate();
    const lead = (new Date(y, m - 1, 1, 12).getDay() + 6) % 7;
    const grid = h('div', { class: 'mcal' }, WEEKDAY_LETTERS.map((x) => h('span', { class: 'mcal__wd', 'aria-hidden': 'true' }, x)));
    for (let i = 0; i < lead; i++) grid.append(h('span', { class: 'mcal__d is-out', 'aria-hidden': 'true' }));
    for (let d = 1; d <= days; d++) {
      const k = `${calMonth}-${String(d).padStart(2, '0')}`;
      const done = byDay.has(k);
      const cls = `mcal__d${done ? ' is-train' : ''}${k === today ? ' is-today' : ''}${k > today ? ' is-future' : ''}${k === calDay ? ' is-sel' : ''}`;
      const badge = prDays.has(k) ? h('i', { class: 'mcal__pr', 'aria-hidden': 'true' }, iconEl('trophy', 11)) : null;
      grid.append(done
        ? h('button', {
          class: cls, type: 'button', 'aria-pressed': String(k === calDay),
          'aria-label': `${d}. ${MONTHS_GENITIVE[m - 1]}${prDays.has(k) ? ', nov PR' : ''}, pokaži serije`,
          onclick: () => { calDay = k; paint(); },
        }, String(d), badge)
        : h('span', { class: cls }, String(d)));
    }
    const first = store.dayOf(sessions[sessions.length - 1].date).slice(0, 7);
    const thisMonth = today.slice(0, 7);
    const go = (delta) => {
      const dt = new Date(y, m - 1 + delta, 1, 12);
      calMonth = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      paint();
    };
    const title = monthName(m - 1);
    card.replaceChildren(...[
      h('div', { class: 'card-head' },
        h('div', { class: 'card-head__title' }, h('span', { class: 'ring' }, iconEl('calendar', 16)), h('h2', { class: 'card-title' }, 'Kdaj sem jo delala'))),
      h('div', { class: 'month-head' },
        h('h3', null, `${title.charAt(0).toUpperCase()}${title.slice(1)} ${y}`),
        h('div', { class: 'month-head__nav' },
          h('button', { class: 'month-head__btn', type: 'button', 'aria-label': 'Prejšnji mesec', disabled: calMonth <= first ? true : null, onclick: () => go(-1) }, iconEl('back', 18)),
          h('button', { class: 'month-head__btn', type: 'button', 'aria-label': 'Naslednji mesec', disabled: calMonth >= thisMonth ? true : null, onclick: () => go(1) }, iconEl('chevron', 18)))),
      grid,
      h('div', { class: 'cal-legend' },
        h('span', null, h('i', { class: 'is-train' }), `trening s to vajo`),
        prDays.size ? h('span', null, h('i', { class: 'is-pr' }), 'nov PR') : null,
        h('span', null, h('i', { class: 'is-sel' }), 'izbran dan')),
      dayInfo(byDay.get(calDay) || [], records),
      byDay.size > 1 ? h('p', { class: 'ex-cal__tap' }, [...byDay.keys()].filter((k) => k.startsWith(calMonth)).length > 1
        ? 'Dotakni se drugega rdečega dneva, da vidiš njegove serije.'
        : 'Starejše treninge najdeš s puščico ‹ (prejšnji mesec).') : null,
    ].filter(Boolean));
  };
  paint();
  return card;
}

/** Serije izbranega dne z besedami: "1. serija · 97,5 kg × 5 ponovitev". */
function dayInfo(list, records) {
  if (!list.length) return null;
  const title = fmtDateLong(list[0].date);
  return h('div', { class: 'ex-day' }, list.map((s) => {
    const labels = setLabels(s.sets);
    return h('div', null,
      h('h4', null, `${title.charAt(0).toUpperCase()}${title.slice(1)}`, h('small', null, ` · trening ${s.name}`)),
      s.sets.map((x, i) => (x.kind === 'empty' ? null : h('a', { class: 'ex-set', href: `#/trening/arhiv/${s.workoutId}` },
        h('span', { class: 'ex-set__n' }, /^\d+$/.test(labels[i]) ? `${labels[i]}. serija` : labels[i]),
        h('span', { class: 'ex-set__v' }, setWords(x)),
        records.has(`${s.workoutId}:${i}`) ? h('span', { class: 'ex-set__pr' }, iconEl('trophy', 13), 'PR') : null))));
  }));
}

function setWords(x) {
  const reps = (n) => `${n} ${plural(n, ['ponovitev', 'ponovitvi', 'ponovitve', 'ponovitev'])}`;
  if (x.kind === 'time') return x.seconds ? h('b', { class: 'tabular' }, fmtClock(x.seconds)) : '—';
  if (x.kind === 'band') return [h('b', null, x.band ? BAND_INFO[x.band].name : 'Elastika'), x.reps != null ? ` × ${reps(x.reps)}` : ''];
  if (!x.weightKg) return x.reps != null ? h('b', null, reps(x.reps)) : '—';
  return [h('b', { class: 'tabular' }, `${fmt(x.weightKg, 2)} kg`), x.reps != null ? ` × ${reps(x.reps)}` : ''];
}

// ---------------------------------------------------------------------------
// Ocena 1RM skozi čas
// ---------------------------------------------------------------------------

function oneRmCard(ctx, ex) {
  const { points, needsBodyweight } = store.strengthSeries(ex.id);
  const shown = filterPeriod(points, period);
  const card = h('section', { class: 'card card--chart' },
    h('div', { class: 'card-head' },
      h('div', { class: 'card-head__title' }, h('span', { class: 'ring' }, iconEl('chart', 16)), h('h2', { class: 'card-title' }, 'Ocena 1RM'))));
  if (needsBodyweight && !points.length) {
    card.append(h('p', { class: 'hint' }, 'To je vaja z lastno težo. Vpiši telesno težo na zaslonu Telo, da se graf lahko izriše.'));
    return card;
  }
  card.append(lineChart(shown, { unit: 'kg', digits: 1, minSpan: 4, empty: 'V tem obdobju te vaje ni bilo.' }));
  card.append(h('div', { class: 'segmented', role: 'tablist', 'aria-label': 'Obdobje grafa' }, PERIODS.map((p) => h('button', {
    class: `segmented__btn${p.id === period ? ' is-on' : ''}`, type: 'button', role: 'tab',
    'aria-selected': String(p.id === period),
    onclick: () => { period = p.id; ctx.rerender(); },
  }, p.label))));
  return card;
}

// ---------------------------------------------------------------------------

function exerciseMenu(ctx, ex) {
  actionSheet(ex.name, [
    { label: 'Preimenuj', icon: 'note', onSelect: async () => {
      const page = `#/napredek/vaja/${ex.id}`;
      const keep = await renameExercise(ex, page);
      if (keep && keep !== ex.id) location.hash = `#/napredek/vaja/${keep}`;
      else ctx.rerender();
    } },
    { label: 'Združi z drugo vajo', icon: 'layers', hint: 'dvojnik z drugim imenom',
      onSelect: () => mergeExercisePicker(ex, `#/napredek/vaja/${ex.id}`, (into) => { location.hash = `#/napredek/vaja/${into.id}`; }) },
    { label: ex.usesBodyweight ? 'Vaja z lastno težo: DA' : 'Vaja z lastno težo: NE', icon: 'scale',
      hint: 'graf moči prišteje telesno težo',
      onSelect: () => { store.updateExercise(ex.id, { usesBodyweight: !ex.usesBodyweight }); ctx.rerender(); } },
    { label: 'Izbriši vajo povsod', icon: 'trash', danger: true, onSelect: async () => {
      if (await confirmSheet({ title: `Izbrišem "${ex.name}"?`, message: 'Vaja izgine iz vseh treningov, predlog in grafov. Takoj zatem lahko še razveljaviš.', confirmLabel: 'Izbriši povsod', danger: true })) {
        const snap = store.snapshot();
        store.removeExercise(ex.id);
        location.hash = '#/napredek';
        undoToast(`${ex.name} izbrisana`, () => { store.restore(snap); location.hash = `#/napredek/vaja/${ex.id}`; });
      }
    } },
  ]);
}
