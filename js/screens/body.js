// Zaslon TELO: telesna teža, koraki in meritve (obseg pasu, roke …), en vnos na dan, graf.
// Vsi pretekli vnosi so pod #/telo/arhiv.
import * as store from '../store.js';
import {
  h, pageHeader, subHeader, iconButton, iconEl, actionSheet, confirmSheet, promptSheet, openSheet, toast, undoToast, onHold,
  fmt, parseNum, fmtDate, fmtDateLong, fmtRelative, fmtDayShort, fmtDayMonth, weekdayShort, monthName,
} from '../ui.js';
import { lineChart, barChart, periodControl, filterPeriod } from '../chart.js';
import { openSettings } from '../settings.js';
import { openWeeklyAverages } from '../averages.js';

const WEIGHT = 'weight';
const STEPS = 'steps';
let selected = WEIGHT;
let period = '3m';

export const screen = {
  id: 'telo',
  icon: 'scale',
  label: 'Telo',
  render(root, ctx, params) {
    if (params && params[0] === 'arhiv') return renderArchive(root, ctx);
    // #/telo/koraki odpre korake naravnost (za obvestila ali bližnjico).
    // Pot se takoj vrne na #/telo, sicer bi vsak nov izris spet izbral korake.
    if (params && params[0] === 'koraki') { selected = STEPS; history.replaceState(null, '', '#/telo'); }
    checkSelected();
    const m = selected === WEIGHT || selected === STEPS ? null : store.getMeasurement(selected);
    const unit = m ? m.unit : 'kg';
    const entries = m
      ? store.listMeasurementEntries(m.id).map((e) => ({ id: e.id, date: e.date, value: e.value }))
      : store.listBodyweight().map((e) => ({ id: e.id, date: e.date, value: e.weightKg }));

    root.append(pageHeader({ title: 'Telo', right: [iconButton('gear', 'Nastavitve', openSettings)] }));
    const body = h('div', { class: 'content' });

    body.append(measureChips(ctx, true));

    if (selected === STEPS) {
      renderSteps(body, ctx);
      root.append(body);
      return;
    }

    // --- vnos ---
    const today = store.todayIso();
    const todays = entries.find((e) => e.date === today);
    const input = h('input', {
      class: 'big-input', type: 'text', inputmode: 'decimal', autocomplete: 'off',
      placeholder: entries.length ? fmt(entries[entries.length - 1].value, 1) : '0',
      'aria-label': `${m ? m.name : 'Telesna teža'} v ${unit}`,
    });
    if (todays) input.value = fmt(todays.value, 2);
    const date = h('input', { class: 'field', type: 'date', value: today, max: today, 'aria-label': 'Datum' });
    date.addEventListener('change', () => {
      const e = entries.find((x) => x.date === date.value);
      input.value = e ? fmt(e.value, 2) : '';
    });
    const save = () => {
      const v = parseNum(input.value);
      if (v == null) { toast('Vpiši številko'); return; }
      const ok = m ? store.setMeasurementEntry(m.id, date.value || today, v) : store.setBodyweight(date.value || today, v);
      if (!ok) { toast('Ta številka ne gre'); return; }
      toast('Shranjeno');
      ctx.rerender();
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });

    body.append(h('div', { class: 'card card--pad entry-card' },
      h('div', { class: 'entry-card__row' },
        h('label', { class: 'big-field' }, input, h('span', { class: 'big-field__unit' }, unit)),
        h('button', { class: 'btn btn--primary', type: 'button', onclick: save }, 'Shrani')),
      date));

    // Graf sam pokaže zadnjo vrednost in spremembo od začetka obdobja.
    const shown = filterPeriod(entries, period);
    body.append(h('div', { class: 'card card--chart' },
      h('div', { class: 'card-head' }, h('h2', { class: 'card-title chart__title' }, m ? m.name : 'Telesna teža'),
        m ? iconButton('more', `Možnosti za ${m.name}`, () => measurementMenu(ctx, m)) : null),
      lineChart(shown, { unit, digits: 1, minSpan: 2, empty: entries.length ? 'V tem obdobju ni vnosov.' : 'Graf se pokaže po prvem vnosu.' }),
      periodControl(period, (p) => { period = p; ctx.rerender(); })));
    if (!m && entries.length) {
      body.append(h('button', { class: 'btn btn--soft btn--quiet btn--block', type: 'button', onclick: openWeeklyAverages }, iconEl('chart', 18), 'Tedenska povprečja'));
    }

    if (hasEntries()) body.append(archiveLink());

    root.append(body);
  },
};

/** Izbrana meritev je lahko medtem izbrisana. */
function checkSelected() {
  if (selected !== WEIGHT && selected !== STEPS && !store.getMeasurement(selected)) selected = WEIGHT;
}

/** Izbira, kaj merimo. full: tudi "+ Meritev" in dolg pritisk na svojo meritev za izbris. */
function measureChips(ctx, full = false) {
  const chip = (id, label) => h('button', {
    class: `chip${selected === id ? ' is-on' : ''}`, type: 'button', 'aria-pressed': String(selected === id),
    onclick: () => { selected = id; ctx.rerender(); },
  }, label);
  return h('div', { class: 'chips chips--scroll' },
    chip(WEIGHT, 'Teža'),
    chip(STEPS, 'Koraki'),
    store.listMeasurements().map((x) => (full ? onHold(chip(x.id, x.name), () => measurementMenu(ctx, x)) : chip(x.id, x.name))),
    full ? h('button', { class: 'chip chip--add', type: 'button', onclick: () => newMeasurement(ctx) }, iconEl('plus', 16), 'Meritev') : null);
}

// ---------------------------------------------------------------------------
// Arhiv meritev: vsi vnosi izbrane meritve po mesecih
// ---------------------------------------------------------------------------

let archiveLimit = 60;

const hasEntries = () => store.listBodyweight().length > 0 || store.listSteps().length > 0
  || store.listMeasurements().some((x) => store.listMeasurementEntries(x.id).length > 0);

function archiveLink() {
  return h('a', { class: 'btn btn--soft btn--quiet btn--block', href: '#/telo/arhiv' }, iconEl('calendar', 18), 'Arhiv meritev');
}

/** Vnosi izbrane meritve, najnovejši prvi, z zapisom, popravkom in izbrisom. */
function selectedEntries() {
  if (selected === STEPS) {
    return store.listSteps().reverse().map((e) => {
      const en = store.stepsEnergy(e.steps, e.date);
      return { date: e.date, text: `${fmtSteps(e.steps)} korakov`, side: en ? `≈ ${en.kcal} kcal` : '', value: String(e.steps),
        save: (v) => store.setSteps(e.date, store.parseSteps(v)), remove: () => store.removeSteps(e.id) };
    });
  }
  const m = selected === WEIGHT ? null : store.getMeasurement(selected);
  const unit = m ? m.unit : 'kg';
  const list = (m ? store.listMeasurementEntries(m.id) : store.listBodyweight().map((e) => ({ ...e, value: e.weightKg }))).reverse();
  return list.map((e, i) => {
    const d = list[i + 1] ? Math.round((e.value - list[i + 1].value) * 100) / 100 : 0;
    return { date: e.date, text: `${fmt(e.value, 2)} ${unit}`, side: d ? `${d > 0 ? '+' : '−'}${fmt(Math.abs(d), 2)}` : '', value: String(e.value).replace('.', ','),
      save: (v) => (m ? store.setMeasurementEntry(m.id, e.date, parseNum(v)) : store.setBodyweight(e.date, parseNum(v))),
      remove: () => (m ? store.removeMeasurementEntry(e.id) : store.removeBodyweight(e.id)) };
  });
}

function renderArchive(root, ctx) {
  checkSelected();
  root.append(subHeader({ back: '#/telo', title: 'Arhiv meritev' }));
  const body = h('div', { class: 'content' }, measureChips(ctx));
  root.append(body);
  const all = selectedEntries();
  if (!all.length) { body.append(h('p', { class: 'muted-note' }, 'Tu še ni vnosov.')); return; }

  const wrap = h('div');
  let month = null, group = null;
  for (const e of all.slice(0, archiveLimit)) {
    if (e.date.slice(0, 7) !== month) {
      month = e.date.slice(0, 7);
      const [y, mm] = month.split('-').map(Number);
      group = h('div', { class: 'list' });
      wrap.append(h('p', { class: 'group-label' }, `${monthName(mm - 1)} ${y}`), group);
    }
    const menu = () => actionSheet(`${fmtDate(e.date)}: ${e.text}`, [
      { label: 'Uredi', icon: 'note', onSelect: async () => {
        const v = await promptSheet({ title: fmtDate(e.date), value: e.value, inputmode: 'decimal', confirmLabel: 'Shrani' });
        if (v == null) return;
        if (!e.save(v)) { toast('Ta številka ne gre'); return; }
        ctx.rerender();
      } },
      { label: 'Izbriši', icon: 'trash', danger: true, onSelect: async () => {
        if (!(await confirmSheet({ title: 'Izbrišem vnos?', message: `${fmtDate(e.date)}: ${e.text}`, confirmLabel: 'Izbriši', danger: true }))) return;
        const snap = store.snapshot();
        e.remove(); ctx.rerender();
        undoToast('Vnos izbrisan', () => { store.restore(snap); ctx.rerender(); });
      } },
    ]);
    group.append(onHold(h('button', { class: 'list-row', type: 'button', onclick: menu },
      h('span', { class: 'date-badge' }, h('strong', null, String(Number(e.date.slice(8)))), h('span', null, weekdayShort(e.date))),
      h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title tabular' }, e.text)),
      h('span', { class: 'delta tabular' }, e.side)), menu));
  }
  if (all.length > archiveLimit) {
    wrap.append(h('button', { class: 'list-more', type: 'button', onclick: () => { archiveLimit += 120; ctx.rerender(); } }, `Pokaži starejše (${all.length - archiveLimit})`));
  }
  body.append(wrap);
}

// ---------------------------------------------------------------------------
// Koraki: ena številka na dan, vpisana na roko
// ---------------------------------------------------------------------------

// Vedno s piko pri tisočicah (8.432); toLocaleString bi štirimestna števila pustil brez.
const fmtSteps = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

function renderSteps(body, ctx) {
  const entries = store.listSteps();
  const today = store.todayIso();
  const kcalOf = (e) => store.stepsEnergy(e.steps, e.date);

  // vpis: številka iz aplikacije Zdravje, prepisana na roko
  const todays = entries.find((e) => e.date === today);
  const input = h('input', {
    class: 'big-input', type: 'text', inputmode: 'numeric', autocomplete: 'off',
    placeholder: entries.length ? fmtSteps(entries[entries.length - 1].steps) : '0', 'aria-label': 'Koraki',
  });
  if (todays) input.value = String(todays.steps);
  const date = h('input', { class: 'field', type: 'date', value: today, max: today, 'aria-label': 'Datum' });
  date.addEventListener('change', () => {
    const e = entries.find((x) => x.date === date.value);
    input.value = e ? String(e.steps) : '';
  });
  const save = () => {
    const steps = store.parseSteps(input.value);
    if (steps == null) { toast('Vpiši številko'); return; }
    const day = date.value || today;
    if (!store.setSteps(day, steps)) { toast('Ta številka ne gre'); return; }
    const en = store.stepsEnergy(steps, day);
    toast(`Vpisano: ${fmtSteps(steps)} korakov${en ? ` ≈ ${en.kcal} kcal` : ''}, ${day === today ? 'danes' : fmtWeekday(day)}`);
    ctx.rerender();
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
  body.append(h('div', { class: 'card card--pad entry-card' },
    h('div', { class: 'entry-card__row' },
      h('label', { class: 'big-field' }, input, h('span', { class: 'big-field__unit' }, 'korakov')),
      h('button', { class: 'btn btn--primary', type: 'button', onclick: save }, 'Shrani')),
    date));

  // zadnjih 14 dni
  const byDay = new Map(entries.map((e) => [e.date, e.steps]));
  // Poudarjen je zadnji dan z vpisom (danes še ni nujno vpisan).
  const from14 = store.shiftDay(today, -13);
  const lastDay = entries.length && entries[entries.length - 1].date >= from14 ? entries[entries.length - 1].date : today;
  const bars = [];
  for (let i = 13; i >= 0; i--) {
    const d = store.shiftDay(today, -i);
    bars.push({ label: fmtDayShort(d), title: i === 0 ? 'danes' : i === 1 ? 'včeraj' : fmtDayMonth(d), value: byDay.get(d) || 0, highlight: d === lastDay });
  }
  body.append(h('div', { class: 'card card--chart' },
    h('h2', { class: 'card-title chart__title' }, 'Koraki, zadnjih 14 dni'),
    barChart(bars, {
      unit: 'korakov', format: fmtSteps, current: 'danes', per: 'na dan', avgNonZero: true,
      empty: entries.length ? 'V zadnjih 14 dneh ni vnosov.' : 'Graf se pokaže po prvem vnosu.',
    })));

  // kalorije iz korakov (ocena; ne prišteje se k cardiu, da hoja ne šteje dvakrat)
  const missing = store.stepsEnergyMissing();
  if (missing) {
    body.append(h('button', {
      class: 'hint-row', type: 'button',
      onclick: () => { selected = WEIGHT; ctx.rerender(); },
    },
    h('span', { class: 'ring' }, iconEl('flame', 16)),
    h('span', { class: 'list-row__main' },
      h('span', { class: 'list-row__title' }, 'Kalorije iz korakov'),
      h('span', { class: 'list-row__sub' }, 'Vpiši svojo težo pod "Teža".'))));
  } else if (entries.length) {
    const last = entries[entries.length - 1];
    const lastEn = kcalOf(last);
    const week = entries.filter((e) => e.date > store.shiftDay(today, -7)).map(kcalOf).filter(Boolean);
    const avg = week.length ? week.reduce((n, e) => n + e.kcal, 0) / week.length : 0;
    body.append(h('section', { class: 'card card--glow card--pad' },
      h('div', { class: 'card-head' },
        h('div', { class: 'card-head__title' }, h('span', { class: 'ring' }, iconEl('flame', 16)), h('h2', { class: 'card-title' }, 'Kalorije iz korakov'))),
      h('div', { class: 'cal-stats cal-stats--2' },
        h('div', { class: 'cal-stat cal-stat--hi' },
          h('b', { class: 'tabular' }, lastEn ? `${lastEn.kcal} kcal` : '—'),
          h('span', null, `${last.date === today ? 'danes' : fmtRelative(last.date)}${lastEn && lastEn.km ? ` · ${fmt(lastEn.km, 1)} km` : ''}`)),
        h('div', { class: 'cal-stat' },
          h('b', { class: 'tabular' }, week.length ? `${fmt(avg, 0)} kcal` : '—'),
          h('span', null, 'povprečje 7 dni')))));
  }

  if (hasEntries()) body.append(archiveLink());
}

function fmtWeekday(day) {
  return `${fmtDateLong(day).split(',')[0]} ${fmtDate(day).slice(0, -5)}`;
}

async function newMeasurement(ctx) {
  const name = await promptSheet({ title: 'Nova meritev', placeholder: 'npr. Pas, Boki, Roka', confirmLabel: 'Naprej' });
  if (!name) return;
  openSheet({
    title: `Enota za "${name}"`,
    body: (close) => h('div', { class: 'action-list' },
      [['cm', 'Centimetri (obseg)'], ['kg', 'Kilogrami'], ['%', 'Odstotek (npr. maščoba)']].map(([u, label]) =>
        h('button', { class: 'action', type: 'button', onclick: () => {
          const m = store.createMeasurement(name, u);
          selected = m.id;
          close();
          ctx.rerender();
        } }, h('span', { class: 'action__label' }, label), h('span', { class: 'action__hint' }, u)))),
  });
}

function measurementMenu(ctx, m) {
  actionSheet(m.name, [
    { label: 'Izbriši meritev in vse vnose', icon: 'trash', danger: true, onSelect: async () => {
      if (await confirmSheet({ title: `Izbrišem "${m.name}"?`, message: 'Izbrisani bodo tudi vsi vnosi te meritve.', confirmLabel: 'Izbriši', danger: true })) {
        const snap = store.snapshot();
        store.removeMeasurement(m.id);
        selected = WEIGHT;
        ctx.rerender();
        undoToast(`${m.name} izbrisana`, () => { store.restore(snap); selected = m.id; ctx.rerender(); });
      }
    } },
  ]);
}

