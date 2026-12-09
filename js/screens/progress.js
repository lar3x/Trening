// Zaslon NAPREDEK: koledar, zadnji PR-ji, gumba Statistika vaje (okno z izbiro vaje)
// in Statistika cardia (#/napredek/cardio). Arhiv treningov je pod TRENING.
import * as store from '../store.js';
import {
  h, header, iconButton, iconEl, openSheet,
  fmt, fmtRelative, fmtDuration, plural, monthName, fmtDayShort, fmtDayMonth,
} from '../ui.js';
import { barChart, periodControl, PERIODS } from '../chart.js';
import { openSettings } from '../settings.js';
import { backHeader } from './archive.js';
import { renderExerciseStats } from './exercise-stats.js';

let period = '3m';
let cardioMetric = 'durationSec';

export const screen = {
  id: 'napredek',
  icon: 'chart',
  label: 'Napredek',
  render(root, ctx, params) {
    // Stare povezave na arhiv vodijo na novo mesto pod TRENING.
    if (params[0] === 'arhiv') { location.replace('#/trening/' + params.map(encodeURIComponent).join('/')); return; }
    if (params[0] === 'vaje') return renderExercises(root, ctx);
    if (params[0] === 'vaja' && params[1]) return renderExerciseStats(root, ctx, params[1]);
    if (params[0] === 'cardio') return renderCardioStats(root, ctx);
    return renderOverview(root, ctx);
  },
};

// ---------------------------------------------------------------------------

function renderOverview(root, ctx) {
  root.append(header('chart', 'Napredek', iconButton('gear', 'Nastavitve', openSettings)));
  const body = h('div', { class: 'content' });

  body.append(calendarCard(ctx));
  const prs = recentRecords();
  if (prs) body.append(prs);
  body.append(
    statButton('dumbbell', 'Statistika vaje', 'PR in ocena 1RM za vsako vajo', () => pickExercise()),
    statButton('pulse', 'Statistika cardia', 'km in čas po tednih in po vrstah', () => { location.hash = '#/napredek/cardio'; }));

  root.append(body);
}

/** "97,5 kg × 5"; pri vaji z lastno težo brez dodatne teže "6 pon". */
function prText(pr, kg) {
  return pr.weightKg ? `${fmt(pr.weightKg, 2)}${kg} × ${pr.reps}` : `${pr.reps} pon`;
}

function statButton(iconName, title, sub, onclick) {
  return h('button', { class: 'card stat-btn', type: 'button', onclick },
    h('span', { class: 'stat-btn__ic' }, iconEl(iconName, 22)),
    h('span', { class: 'stat-btn__t' }, h('b', null, title), h('span', null, sub)),
    iconEl('chevron', 20));
}

/** Zadnji trije rekordi (najtežja serija vaje), najnovejši prvi. Dotik odpre statistiko vaje. */
function recentRecords() {
  const list = store.trainedExercises()
    .map((e) => ({ e, pr: store.personalRecord(e.id) }))
    .filter((x) => x.pr)
    .sort((a, b) => (a.pr.date < b.pr.date ? 1 : a.pr.date > b.pr.date ? -1 : 0))
    .slice(0, 3);
  if (!list.length) return null;
  return h('div', null,
    h('div', { class: 'section-head' }, h('h2', { class: 'section-title' }, 'Zadnji PR-ji')),
    h('div', { class: 'card pr-list' }, list.map(({ e, pr }) => h('a', { class: 'pr-row', href: `#/napredek/vaja/${e.id}` },
      h('span', { class: 'pr-row__ic' }, iconEl('trophy', 17)),
      h('span', { class: 'pr-row__t' }, h('b', null, e.name), h('span', null, fmtRelative(pr.date))),
      h('span', { class: 'pr-row__w tabular' }, prText(pr, ' kg'))))));
}

/** Okno z vajami (zadnja narejena prva); dotik odpre statistiko vaje. */
function pickExercise() {
  const trained = store.trainedExercises()
    .map((e) => ({ ...e, last: store.lastDateFor(e.id) }))
    .sort((a, b) => ((a.last || '') < (b.last || '') ? 1 : -1));
  openSheet({
    title: 'Statistika vaje',
    tall: trained.length > 6,
    body: (close) => trained.length
      ? h('div', { class: 'picker-list' }, trained.map((e) => {
        const pr = store.personalRecord(e.id);
        return h('button', {
          class: 'picker-row picker-row--pr', type: 'button',
          onclick: () => { close(); location.hash = `#/napredek/vaja/${e.id}`; },
        },
        h('span', { class: 'picker-row__main' },
          h('span', { class: 'picker-row__name' }, e.name),
          h('span', { class: 'picker-row__sub' }, `${e.last ? `zadnjič ${fmtRelative(e.last)} · ` : ''}${e.sessions} ${plural(e.sessions, ['trening', 'treninga', 'treningi', 'treningov'])}`)),
        pr ? h('span', { class: 'pr-chip tabular' }, prText(pr, '')) : null);
      }))
      : h('p', { class: 'sheet__text' }, 'Ko shraniš prvi trening, tu izbereš vajo in vidiš njen PR in oceno 1RM.'),
  });
}

const MONTHS_LOC = ['januarju', 'februarju', 'marcu', 'aprilu', 'maju', 'juniju', 'juliju', 'avgustu', 'septembru', 'oktobru', 'novembru', 'decembru'];
let monthOffset = 0;   // 0 = ta mesec, -1 = prejšnji …

/**
 * Koledar meseca: rdeč krog = dan s treningom (povezava na trening v arhivu),
 * obroč = cardio, obris = danes. Pod imenom meseca niz tednov.
 */
function calendarCard(ctx) {
  const today = store.todayIso();
  const now = new Date(today + 'T12:00:00');
  const first = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1, 12);
  const y = first.getFullYear(), m = first.getMonth();
  const days = new Date(y, m + 1, 0).getDate();
  const iso = (d) => store.dayOf(new Date(y, m, d, 12));
  const from = iso(1), to = iso(days);

  // Prvi trening vsakega dne (za povezavo) in število treningov v mesecu.
  const byDay = new Map();
  let trainings = 0;
  for (const w of [...store.listWorkouts()].reverse()) {
    const d = store.dayOf(w.date);
    if (d < from || d > to) continue;
    trainings++;
    if (!byDay.has(d)) byDay.set(d, w.id);
  }
  const { cardio } = store.activityDays();
  const cardioCount = store.cardioTotals(from, to).count;
  const streak = store.weekStreak();

  const grid = h('div', { class: 'mcal' },
    ['P', 'T', 'S', 'Č', 'P', 'S', 'N'].map((x) => h('span', { class: 'mcal__wd', 'aria-hidden': 'true' }, x)));
  const lead = (first.getDay() + 6) % 7;
  for (let i = 0; i < lead; i++) grid.append(h('span', { class: 'mcal__d is-out', 'aria-hidden': 'true' }));
  for (let d = 1; d <= days; d++) {
    const k = iso(d);
    const wid = byDay.get(k);
    const c = cardio.has(k);
    const cls = `mcal__d${wid ? ' is-train' : ''}${c ? ' is-cardio' : ''}${k === today ? ' is-today' : ''}${k > today ? ' is-future' : ''}`;
    const label = `${d}. ${MONTHS_LOC[m].replace(/u$/, 'a')}${wid ? ', trening' : ''}${c ? ', cardio' : ''}`;
    grid.append(wid
      ? h('a', { class: cls, href: `#/trening/arhiv/${wid}`, 'aria-label': `${label}, odpri trening` }, String(d))
      : h('span', { class: cls, 'aria-label': label }, String(d)));
  }

  const go = (delta) => { monthOffset += delta; ctx.rerender(); };
  const title = `${monthName(m).charAt(0).toUpperCase()}${monthName(m).slice(1)} ${y}`;
  return h('section', { class: 'card card--glow card--pad cal-card' },
    h('div', { class: 'month-head' },
      h('div', null,
        h('h3', null, title),
        h('p', { class: 'month-head__sub' }, streak
          ? `${streak} ${plural(streak, ['teden', 'tedna', 'tedni', 'tednov'])} zapored`
          : `${trainings} ${plural(trainings, ['trening', 'treninga', 'treningi', 'treningov'])} · ${cardioCount} cardio`)),
      h('div', { class: 'month-head__nav' },
        h('button', { class: 'month-head__btn', type: 'button', 'aria-label': 'Prejšnji mesec', onclick: () => go(-1) }, iconEl('back', 18)),
        h('button', { class: 'month-head__btn', type: 'button', 'aria-label': 'Naslednji mesec', disabled: monthOffset >= 0 ? true : null, onclick: () => go(1) }, iconEl('chevron', 18)))),
    grid,
    h('div', { class: 'cal-legend' },
      h('span', null, h('i', { class: 'is-train' }), 'trening'),
      h('span', null, h('i', { class: 'is-cardio' }), 'cardio'),
      h('span', null, h('i', { class: 'is-today' }), 'danes')));
}

// ---------------------------------------------------------------------------
// Statistika cardia
// ---------------------------------------------------------------------------

function renderCardioStats(root, ctx) {
  root.append(backHeader('Statistika cardia', '#/napredek'));
  const body = h('div', { class: 'content' });
  root.append(body);
  if (!store.listCardio().length) {
    body.append(h('p', { class: 'muted-note' }, 'Ko vpišeš prvi cardio, se tu pokažejo kilometri in čas po tednih.'));
    return;
  }
  body.append(periodControl(period, (p) => { period = p; ctx.rerender(); }));

  const today = store.todayIso();
  const p = PERIODS.find((x) => x.id === period);
  const from = p && p.days ? store.shiftDay(today, -p.days) : '0000-01-01';
  const list = store.listCardio().filter((c) => c.date >= from && c.date <= today);
  const t = store.cardioTotals(from, today);

  const stat = (v, unit, label, hi) => h('div', { class: `cal-stat${hi ? ' cal-stat--hi' : ''}` },
    h('b', { class: 'tabular' }, v, unit ? h('small', null, ` ${unit}`) : null), h('span', null, label));
  body.append(h('div', { class: 'cal-stats' },
    stat(fmt(t.distanceKm || 0, 1), 'km', 'skupaj', true),
    stat(...hoursMin(t.durationSec), 'čas'),
    stat(String(t.count), null, plural(t.count, ['aktivnost', 'aktivnosti', 'aktivnosti', 'aktivnosti']))));

  body.append(cardioCard(ctx));
  body.append(byTypeCard(list));
}

/** 10380 s → ['2:53', 'h']; 2700 s → ['45', 'min']. */
function hoursMin(sec) {
  const m = Math.round((sec || 0) / 60);
  return m < 60 ? [String(m), 'min'] : [`${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`, 'h'];
}

/** Po vrstah v obdobju: kolikokrat, km, čas in najdaljša razdalja. */
function byTypeCard(list) {
  const map = new Map();
  for (const c of list) {
    const k = store.normalizeName(c.type);
    const x = map.get(k) || { name: c.type, n: 0, km: 0, sec: 0, maxKm: 0 };
    x.n++; x.km += c.distanceKm || 0; x.sec += c.durationSec || 0;
    if ((c.distanceKm || 0) > x.maxKm) x.maxKm = c.distanceKm;
    map.set(k, x);
  }
  const rows = [...map.values()].sort((a, b) => b.n - a.n);
  const card = h('section', { class: 'card card--pad' },
    h('div', { class: 'card-head' },
      h('div', { class: 'card-head__title' }, h('span', { class: 'ring' }, iconEl('layers', 16)), h('h2', { class: 'card-title' }, 'Po vrstah'))));
  if (!rows.length) { card.append(h('p', { class: 'hint' }, 'V tem obdobju ni vnosov.')); return card; }
  card.append(h('div', null, rows.map((x) => {
    const parts = [`${x.n}-krat`];
    if (x.km) parts.push(`${fmt(x.km, 1)} km`);
    if (x.sec) parts.push(fmtDuration(x.sec));
    return h('div', { class: 'type-row' },
      h('span', { class: 'type-row__t' }, h('b', null, x.name), h('span', null, parts.join(' · '))),
      x.maxKm ? h('span', { class: 'type-row__best' }, h('small', null, 'najdlje'), h('b', { class: 'tabular' }, `${fmt(x.maxKm, 1)} km`)) : null);
  })));
  return card;
}

function cardioCard(ctx) {
  const card = h('section', { class: 'card card--pad' });
  const metrics = [['durationSec', 'Čas'], ['distanceKm', 'km'], ['kcal', 'kcal']];
  card.append(h('div', { class: 'card-head' },
    h('div', { class: 'card-head__title' }, h('span', { class: 'ring' }, iconEl('pulse', 16)), h('h2', { class: 'card-title' }, 'Po tednih')),
    h('div', { class: 'segmented segmented--small' }, metrics.map(([id, label]) => h('button', {
      class: `segmented__btn${cardioMetric === id ? ' is-on' : ''}`, type: 'button', 'aria-pressed': String(cardioMetric === id),
      onclick: () => { cardioMetric = id; ctx.rerender(); },
    }, label)))));

  const weeksByPeriod = { '1m': 5, '3m': 13, '1y': 26, all: 26 };
  const n = weeksByPeriod[period] || 13;
  const today = store.todayIso();
  const thisWeek = store.weekStart(today);
  const weeks = [];
  for (let i = n - 1; i >= 0; i--) {
    const from = store.shiftDay(thisWeek, -7 * i);
    weeks.push({ i, from, t: store.cardioTotals(from, store.shiftDay(from, 6)) });
  }
  // Če izbrana mera v obdobju nima podatkov (npr. stari vnosi imajo samo kcal), vzemi tisto, ki jih ima.
  const has = (m) => weeks.some((w) => w.t[m] > 0);
  if (!has(cardioMetric)) {
    const alt = metrics.map(([id]) => id).find(has);
    if (alt) {
      cardioMetric = alt;
      card.querySelectorAll('.segmented__btn').forEach((b, k) => {
        const on = metrics[k][0] === alt;
        b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on));
      });
    }
  }
  const bars = weeks.map(({ i, from, t }) => ({
    label: fmtDayShort(from),
    title: i === 0 ? 'ta teden' : `teden od ${fmtDayMonth(from)}`,
    value: cardioMetric === 'durationSec' ? Math.round(t.durationSec / 60) : t[cardioMetric],
    highlight: i === 0,
  }));
  card.append(barChart(bars, {
    unit: cardioMetric === 'durationSec' ? 'min' : cardioMetric === 'distanceKm' ? 'km' : 'kcal',
    digits: cardioMetric === 'distanceKm' ? 1 : 0,
    current: 'ta teden',
    per: 'na teden',
    empty: 'Še ni vnosov cardia v tem obdobju.',
  }));
  return card;
}

// ---------------------------------------------------------------------------
// Vaje in rekordi
// ---------------------------------------------------------------------------

function renderExercises(root, ctx) {
  root.append(backHeader('Vaje in rekordi', '#/napredek'));
  const body = h('div', { class: 'content' });
  const list = store.listExercises();
  if (!list.length) {
    body.append(h('p', { class: 'muted-note' }, 'Vaje se dodajo med treningom.'));
  } else {
    // Dotik vaje odpre njeno statistiko; preimenovanje in brisanje sta v njenem meniju ⋯.
    body.append(h('div', { class: 'list' }, list.map((ex) => {
      const pr = store.personalRecord(ex.id);
      const last = store.lastDateFor(ex.id);
      return h('a', { class: 'list-row', href: `#/napredek/vaja/${ex.id}` },
        h('span', { class: 'list-row__main' },
          h('span', { class: 'list-row__title' }, ex.name),
          h('span', { class: 'list-row__sub' }, last ? `zadnjič ${fmtRelative(last)}` : 'še ni v zgodovini')),
        pr ? h('span', { class: 'pr-chip tabular' }, prText(pr, '')) : null,
        iconEl('chevron', 18));
    })));
  }
  root.append(body);
}
