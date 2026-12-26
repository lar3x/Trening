// Elastike: imena, slika v izbrani barvi in seznam v nastavitvah (dodaj, izbriši).
// Slike icons/bands/<debelina>.png so bele s sencami; barvo jim da CSS (.band, multiply).
import * as store from './store.js';
import { h, openSheet, iconEl, iconButton, toast, undoToast } from './ui.js';
import { icon } from './icons.js';

const COLORS = {
  yellow: ['Rumena', '#ffd21f'], orange: ['Oranžna', '#ff8a1f'], red: ['Rdeča', '#f03a3e'], pink: ['Roza', '#ff6fae'],
  violet: ['Vijolična', '#9b5cf6'], blue: ['Modra', '#3b82f6'], teal: ['Turkizna', '#22c9c3'], green: ['Zelena', '#34c759'],
  brown: ['Rjava', '#a9714b'], black: ['Črna', '#62636d'], gray: ['Siva', '#a3a7b0'], white: ['Bela', '#ffffff'],
};
const WIDTHS = { xthin: 'zelo tanka', thin: 'tanka', medium: 'srednja', thick: 'debela' };

/** 'red-thin' → "Rdeča, tanka"; stare serije brez debeline samo "Rumena". */
export function bandName(id) {
  if (id === 'bw') return 'Brez elastike';
  const b = store.parseBand(id);
  return b ? COLORS[b.color][0] + (b.width ? `, ${WIDTHS[b.width]}` : '') : '—';
}

/** Slika elastike v njeni barvi; "BW" je brez elastike. */
export function bandEl(id, size = 40) {
  if (id === 'bw') return h('span', { class: 'band-bw', 'aria-hidden': 'true' }, 'BW');
  const { color, width } = store.parseBand(id);
  return h('span', {
    class: 'band', 'aria-hidden': 'true',
    style: { '--band': COLORS[color][1], '--band-img': `url("${new URL(`../icons/bands/${width || 'thin'}.png`, import.meta.url)}")`, width: `${size}px`, height: `${size}px` },
  });
}

/** Okno s seznamom elastik. onChange se pokliče ob vsaki spremembi. */
export function openBands(onChange = () => {}) {
  openSheet({
    title: 'Elastike',
    tall: true,
    body: () => {
      const box = h('div', { class: 'stack' });
      const changed = () => { render(); onChange(); };
      const render = () => {
        const list = store.listBands();
        box.replaceChildren(
          list.length
            ? h('div', { class: 'action-list' }, list.map((id) => h('div', { class: 'action action--row action--band' },
              bandEl(id, 44), h('span', { class: 'action__label' }, bandName(id)),
              iconButton('trash', `Izbriši elastiko ${bandName(id)}`, () => {
                const before = store.listBands();
                store.removeBand(id); changed();
                undoToast('Elastika izbrisana', () => { store.setSetting('bands', before); changed(); });
              }))))
            : h('p', { class: 'sheet__text' }, 'Na seznamu ni nobene elastike.'),
          h('button', { class: 'btn btn--dashed btn--block', type: 'button', onclick: () => openNewBand(changed) }, iconEl('plus', 18), 'Dodaj elastiko'),
          h('p', { class: 'hint' }, 'Izbris ne spremeni shranjenih treningov.'));
      };
      render();
      return box;
    },
  });
}

/** Nova elastika: debelina in barva, zgoraj slika izbrane. */
export function openNewBand(onAdded) {
  let color = 'red', width = 'thin';
  openSheet({
    title: 'Nova elastika',
    body: (close) => {
      const box = h('div', { class: 'stack' });
      const render = () => {
        const id = `${color}-${width}`;
        const exists = store.listBands().includes(id);
        box.replaceChildren(
          h('div', { class: 'form-field' }, h('span', { class: 'form-field__label' }, 'Debelina'),
            h('div', { class: 'band-widths', role: 'radiogroup', 'aria-label': 'Debelina' }, store.BAND_WIDTHS.map((w) => h('button', {
              class: `band-width${w === width ? ' is-on' : ''}`, type: 'button', role: 'radio', 'aria-checked': String(w === width),
              onclick: () => { width = w; render(); },
            }, bandEl(`${color}-${w}`, 60), h('span', null, WIDTHS[w]))))),
          h('div', { class: 'form-field' }, h('span', { class: 'form-field__label' }, 'Barva'),
            h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'Barva' }, store.BAND_COLORS.map((c) => h('button', {
              class: `swatch${c === color ? ' is-on' : ''}`, type: 'button', role: 'radio', 'aria-checked': String(c === color),
              style: { '--sw': COLORS[c][1], '--sw-on': '#14120a' },
              onclick: () => { color = c; render(); },
            }, h('span', { class: 'swatch__dot', html: c === color ? icon('check', 18) : '' }), h('span', { class: 'swatch__name' }, COLORS[c][0]))))),
          h('button', {
            class: 'btn btn--primary btn--block', type: 'button', disabled: exists,
            onclick: () => {
              if (!store.addBand(color, width)) return;
              close(); toast(`${bandName(id)} dodana`); onAdded(id);
            },
          }, exists ? 'Ta je že na seznamu' : 'Dodaj'));
      };
      render();
      return box;
    },
  });
}
