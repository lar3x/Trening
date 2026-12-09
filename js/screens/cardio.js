// Zaslon CARDIO: kot trening. Vrste aktivnosti so vrstice z ▶ (odpre vnos za to vrsto),
// "+ Nov" za drugo vrsto, vsi vnosi so pod #/cardio/vsi.
import * as store from '../store.js';
import {
  h, header, iconButton, iconEl, openSheet, actionSheet, confirmSheet, toast, undoToast,
  fmt, parseNum, fmtDuration, fmtPace, fmtRelative, monthName, plural,
} from '../ui.js';
import { icon } from '../icons.js';
import { openSettings } from '../settings.js';
import { backHeader } from './archive.js';

// Ponudijo se samo, dokler zgodovina ne pove, kaj delaš ti.
const STARTER_TYPES = ['Tek', 'Kolo', 'Hoja', 'Stairmaster'];
let historyLimit = 20;

export const screen = {
  id: 'cardio',
  icon: 'pulse',
  label: 'Cardio',
  render(root, ctx, params) {
    if (params && params[0] === 'vsi') return renderAll(root, ctx);
    root.append(header('pulse', 'Cardio', iconButton('gear', 'Nastavitve', openSettings)));
    const body = h('div', { class: 'content' });

    body.append(weekSummary());

    // Vrste iz zgodovine (najpogostejša prva). Brez zgodovine samo "Nov".
    const all = store.listCardio();
    const types = store.cardioTypes().filter((t) => !store.isCardioTypeHidden(t));
    const lastOf = (t) => all.find((c) => store.normalizeName(c.type) === store.normalizeName(t)) || null;
    body.append(
      h('div', { class: 'section-head' },
        h('h2', { class: 'section-title' }, 'Cardio'),
        h('button', { class: 'pill-btn', type: 'button', onclick: () => openEntry(ctx, null) }, iconEl('plus', 18), 'Nov')),
      types.length
        ? h('div', { class: 'list' }, types.map((t, i) => typeRow(ctx, t, lastOf(t), i === 0)))
        : h('p', { class: 'muted-note' }, 'Še ni nobenega vnosa.'));

    if (all.length) {
      body.append(h('a', { class: 'btn btn--soft btn--quiet btn--block home-archive', href: '#/cardio/vsi' }, iconEl('calendar', 18), 'Vsi vnosi'));
    }
    root.append(body);
  },
};

/** Vrstica vrste: ime, kdaj zadnjič, zadnji vnos. Dotik ali ▶ odpre vnos za to vrsto. */
function typeRow(ctx, type, last, first) {
  const open = () => openEntry(ctx, type);
  return h('div', { class: 'tpl-row' },
    h('button', { class: 'tpl-row__main', type: 'button', onclick: open, 'aria-label': `Vpiši ${type}` },
      h('span', { class: 'tpl-row__top' },
        h('strong', null, type),
        h('small', null, fmtRelative(last.date))),
      h('span', { class: 'tpl-row__ex' }, describeCardio(last) || '—')),
    iconButton('more', `Možnosti za ${type}`, () => actionSheet(type, [
      { label: 'Skrij', icon: 'eye-off', hint: 'vrneš jo v nastavitvah',
        onSelect: () => {
          store.setCardioTypeHidden(type, true); ctx.rerender();
          undoToast(`${type} skrit`, () => { store.setCardioTypeHidden(type, false); ctx.rerender(); });
        } },
    ])),
    h('button', {
      class: `play-btn${first ? ' play-btn--first' : ''}`, type: 'button',
      'aria-label': `Vpiši ${type}`, onclick: open, html: icon('play', 16),
    }));
}

/** Okno za nov vnos. Z vrsto (▶) je vrsta že izbrana; brez nje (+ Nov) se izbere ali vpiše. */
function openEntry(ctx, type) {
  const last = type ? store.listCardio().find((c) => store.normalizeName(c.type) === store.normalizeName(type)) : null;
  openSheet({
    title: type || 'Nov cardio',
    body: (close) => h('div', { class: 'stack' },
      last ? h('p', { class: 'sheet__text' }, `Zadnjič (${fmtRelative(last.date)}): ${describeCardio(last) || '—'}`) : null,
      cardioForm({
        initial: null,
        fixedType: type,
        hints: last,
        submitLabel: 'Shrani',
        onSubmit: (entry) => {
          if (!store.addCardio(entry)) { toast('Vpiši vsaj trajanje, razdaljo ali kalorije'); return false; }
          close();
          toast(`${entry.type} shranjen`);
          ctx.rerender();
          return true;
        },
      })),
  });
}

function renderAll(root, ctx) {
  root.append(backHeader('Vsi vnosi', '#/cardio'));
  const body = h('div', { class: 'content' });
  body.append(history(ctx));
  root.append(body);
}

function weekSummary() {
  const today = store.todayIso();
  const from = store.weekStart(today);
  const t = store.cardioTotals(from, today);
  // Ena velika številka (km; brez razdalje čas), pod njo ostale tri. Številka in enota skupaj.
  const value = (v, unit) => [v, unit ? h('small', null, unit) : null];
  const time = hoursText(t.durationSec);
  const heroIsKm = t.distanceKm > 0 || !t.durationSec;
  const stat = (v, unit, label) => h('div', { class: 'stat' }, h('strong', { class: 'tabular' }, value(v, unit)), h('span', null, label));
  return h('div', { class: 'card card--glow summary' },
    h('p', { class: 'summary__title' }, 'Ta teden'),
    h('p', { class: 'summary__hero tabular' }, heroIsKm ? value(fmt(t.distanceKm || 0, 1), 'km') : value(time.v, time.unit)),
    h('div', { class: 'summary__stats' },
      stat(String(t.count), null, plural(t.count, ['aktivnost', 'aktivnosti', 'aktivnosti', 'aktivnosti'])),
      heroIsKm ? stat(time.v, time.unit, 'čas') : stat(fmt(t.distanceKm || 0, 1), 'km', 'razdalja'),
      stat(fmt(t.kcal || 0, 0), 'kcal', 'porabljeno')));
}

/** 9300 s → { v: '2:35', unit: 'h' }; 2700 s → { v: '45', unit: 'min' }. */
function hoursText(sec) {
  const m = Math.round((sec || 0) / 60);
  if (m < 60) return { v: String(m), unit: 'min' };
  return { v: `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`, unit: 'h' };
}

/**
 * Obrazec za nov vnos ali popravek. onSubmit vrne true, če je vnos sprejet.
 * fixedType: vrsta je že izbrana (brez izbire); hints: zadnji vnos te vrste za sive namige v poljih.
 */
export function cardioForm({ initial, submitLabel, onSubmit, fixedType = null, hints = null }) {
  const known = store.cardioTypes().filter((t) => !store.isCardioTypeHidden(t));
  const types = [...known, ...STARTER_TYPES.filter((s) => !store.cardioTypes().some((k) => store.normalizeName(k) === store.normalizeName(s)))].slice(0, 8);
  // Pri "+ Nov" je polje prazno: nova vrsta se vpiše ali izbere s čipom.
  let type = fixedType || (initial ? initial.type : '');

  const typeInput = h('input', { class: 'field', type: 'text', placeholder: 'Vrsta aktivnosti', autocomplete: 'off', value: type });
  const chips = h('div', { class: 'chips chips--scroll' });
  const renderChips = () => {
    chips.innerHTML = '';
    for (const t of types) {
      const on = store.normalizeName(t) === store.normalizeName(typeInput.value);
      chips.append(h('button', {
        class: `chip${on ? ' is-on' : ''}`, type: 'button', 'aria-pressed': String(on),
        onclick: () => { typeInput.value = t; renderChips(); },
      }, t));
    }
  };
  typeInput.addEventListener('input', renderChips);
  renderChips();

  const field = (label, unit, mode, value, hint) => {
    const input = h('input', { class: 'field field--num', type: 'text', inputmode: mode, autocomplete: 'off', placeholder: hint != null ? fmt(hint, 1) : '0' });
    if (value != null) input.value = fmt(value, 2);
    return { input, el: h('label', { class: 'form-field' }, h('span', { class: 'form-field__label' }, label),
      h('span', { class: 'form-field__wrap' }, input, h('span', { class: 'form-field__unit' }, unit))) };
  };
  const dur = field('Trajanje', 'min', 'decimal', initial && initial.durationSec != null ? initial.durationSec / 60 : null, hints && hints.durationSec ? Math.round(hints.durationSec / 60) : null);
  const dist = field('Razdalja', 'km', 'decimal', initial ? initial.distanceKm : null, hints && hints.distanceKm);
  const kcal = field('Kalorije', 'kcal', 'numeric', initial ? initial.kcal : null, hints && hints.kcal);
  const date = h('input', { class: 'field', type: 'date', value: initial ? initial.date : store.todayIso(), max: store.todayIso() });

  const submit = () => {
    const minutes = parseNum(dur.input.value);
    const ok = onSubmit({
      type: typeInput.value.trim() || 'Cardio',
      durationSec: minutes != null ? Math.round(minutes * 60) : null,
      distanceKm: parseNum(dist.input.value),
      kcal: parseNum(kcal.input.value),
      date: date.value || store.todayIso(),
    });
    if (ok && !initial) { dur.input.value = ''; dist.input.value = ''; kcal.input.value = ''; }
  };

  return h('div', { class: 'stack' },
    fixedType ? null : h('div', { class: 'stack stack--tight' }, chips, typeInput),
    h('div', { class: 'form-grid' }, dur.el, dist.el, kcal.el,
      h('label', { class: 'form-field' }, h('span', { class: 'form-field__label' }, 'Datum'), date)),
    h('button', { class: 'btn btn--primary btn--block', type: 'button', onclick: submit }, submitLabel));
}

export function describeCardio(c) {
  const parts = [];
  if (c.distanceKm) parts.push(`${fmt(c.distanceKm, 2)} km`);
  if (c.durationSec) parts.push(fmtDuration(c.durationSec));
  if (c.kcal) parts.push(`${fmt(c.kcal, 0)} kcal`);
  const pace = fmtPace(c.durationSec, c.distanceKm);
  if (pace && /tek|run|hoja|walk/i.test(c.type)) parts.push(pace);
  return parts.join(' · ');
}

function history(ctx) {
  const list = store.listCardio();
  const wrap = h('div');
  if (!list.length) {
    wrap.append(h('p', { class: 'muted-note' }, 'Tu se bodo zbirale tvoje aktivnosti.'));
    return wrap;
  }
  let month = null, group = null;
  for (const c of list.slice(0, historyLimit)) {
    const m = c.date.slice(0, 7);
    if (m !== month) {
      month = m;
      const [y, mm] = m.split('-').map(Number);
      wrap.append(h('p', { class: 'group-label' }, `${monthName(mm - 1)} ${y}`));
      group = h('div', { class: 'list' });
      wrap.append(group);
    }
    group.append(h('button', {
      class: 'list-row', type: 'button',
      onclick: () => actionSheet(`${c.type}, ${fmtRelative(c.date)}`, [
        { label: 'Uredi', icon: 'note', onSelect: () => editCardio(ctx, c) },
        { label: 'Izbriši', icon: 'trash', danger: true, onSelect: async () => {
          if (await confirmSheet({ title: 'Izbrišem vnos?', message: `${c.type}, ${fmtRelative(c.date)}: ${describeCardio(c)}`, confirmLabel: 'Izbriši', danger: true })) {
            const snap = store.snapshot();
            store.removeCardio(c.id); ctx.rerender();
            undoToast('Vnos izbrisan', () => { store.restore(snap); ctx.rerender(); });
          }
        } },
      ]),
    },
    h('span', { class: 'list-row__main' },
      h('span', { class: 'list-row__title' }, c.type, c.source === 'strava' ? h('span', { class: 'badge' }, 'Strava') : null),
      h('span', { class: 'list-row__sub' }, `${fmtRelative(c.date)} · ${describeCardio(c) || 'brez podatkov'}`))));
  }
  if (list.length > historyLimit) {
    wrap.append(h('button', { class: 'btn btn--ghost btn--block', type: 'button', style: { marginTop: '12px' },
      onclick: () => { historyLimit += 40; ctx.rerender(); } }, `Pokaži starejše (${list.length - historyLimit})`));
  }
  return wrap;
}

function editCardio(ctx, c) {
  openSheet({
    title: 'Uredi cardio',
    body: (close) => cardioForm({
      initial: c,
      submitLabel: 'Shrani spremembe',
      onSubmit: (entry) => {
        if (entry.durationSec == null && entry.distanceKm == null && entry.kcal == null) { toast('Vpiši vsaj eno številko'); return false; }
        store.updateCardio(c.id, entry);
        close();
        ctx.rerender();
        return true;
      },
    }),
  });
}
