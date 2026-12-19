// Nastavitve (zobnik): barva poudarka, varnostna kopija, uvoz iz stare aplikacije.
import * as store from './store.js';
import { OFF_SOURCE } from './off.js';
import { ACCENTS, currentAccent, setAccent } from './theme.js';
import { h, openSheet, iconEl, confirmSheet, toast, fmtDate, fmtRelative, parseNum } from './ui.js';
import { icon } from './icons.js';

export function openSettings() {
  let changed = false;
  openSheet({
    title: 'Nastavitve',
    tall: true,
    // Spremenjena višina vpliva na kalorije korakov: zaslon se ob zaprtju na novo izriše.
    onClose: () => { if (changed) window.dispatchEvent(new Event('app:rerender')); },
    body: () => {
      const wrap = h('div', { class: 'stack stack--loose' });

      // --- barva: gumb s trenutno barvo, izbira v svojem oknu ---
      const colorBtn = h('button', { class: 'action', type: 'button', onclick: () => openColors(() => paintColor()) });
      const paintColor = () => {
        const a = currentAccent();
        colorBtn.replaceChildren(
          h('span', { class: 'color-dot', style: { background: a.fill } }),
          h('span', { class: 'action__label' }, 'Barva'),
          h('span', { class: 'action__hint' }, a.name),
          iconEl('chevron', 18));
      };
      paintColor();
      wrap.append(h('section', null, h('h3', { class: 'settings-title' }, 'Videz'), h('div', { class: 'action-list' }, colorBtn)));

      // --- skriti treningi ---
      const hiddenBtn = h('button', { class: 'action', type: 'button', onclick: () => openHidden(() => { changed = true; paintHidden(); }) });
      const paintHidden = () => {
        const n = store.listTemplates().filter((t) => t.hidden).length + store.cardioTypes().filter(store.isCardioTypeHidden).length;
        hiddenBtn.replaceChildren(iconEl('eye-off', 20), h('span', { class: 'action__label' }, 'Skriti treningi'),
          h('span', { class: 'action__hint' }, n ? String(n) : ''), iconEl('chevron', 18));
      };
      paintHidden();
      wrap.append(h('section', null, h('h3', { class: 'settings-title' }, 'Trening'), h('div', { class: 'action-list' }, hiddenBtn)));

      // --- telo ---
      const height = h('input', {
        class: 'field field--num', type: 'text', inputmode: 'numeric', autocomplete: 'off',
        placeholder: 'npr. 168', 'aria-label': 'Višina v centimetrih',
      });
      const cur = store.getSettings().heightCm;
      if (cur) height.value = String(cur);
      height.addEventListener('change', () => {
        if (!height.value.trim()) { store.setSetting('heightCm', null); changed = true; return; }
        const v = parseNum(height.value);
        if (v == null || v < 100 || v > 230) { toast('Višina v centimetrih, med 100 in 230'); return; }
        store.setSetting('heightCm', Math.round(v));
        height.value = String(Math.round(v));
        changed = true;
        toast('Višina shranjena');
      });
      wrap.append(h('section', null,
        h('h3', { class: 'settings-title' }, 'Telo'),
        h('label', { class: 'form-field' },
          h('span', { class: 'form-field__label' }, 'Višina'),
          h('span', { class: 'form-field__wrap' }, height, h('span', { class: 'form-field__unit' }, 'cm')))));

      // --- prehrana: cilji v svojem oknu ---
      const goalsBtn = h('button', { class: 'action', type: 'button', onclick: () => openGoals(() => { changed = true; paintGoals(); }) });
      const paintGoals = () => {
        const kcal = store.getSettings().kcalGoal;
        goalsBtn.replaceChildren(iconEl('food', 20), h('span', { class: 'action__label' }, 'Cilji'),
          h('span', { class: 'action__hint' }, kcal ? `${kcal} kcal` : ''), iconEl('chevron', 18));
      };
      paintGoals();
      wrap.append(h('section', null, h('h3', { class: 'settings-title' }, 'Prehrana'), h('div', { class: 'action-list' }, goalsBtn)));

      // --- kopija ---
      const fileInput = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
      fileInput.addEventListener('change', () => importFile(fileInput));
      wrap.append(h('section', null,
        h('h3', { class: 'settings-title' }, 'Varnostna kopija'),
        h('div', { class: 'action-list' },
          h('button', { class: 'action', type: 'button', onclick: exportBackup },
            iconEl('download', 20), h('span', { class: 'action__label' }, 'Izvozi kopijo'),
            h('span', { class: 'action__hint' }, store.lastBackupDay() ? `zadnja ${fmtDate(store.lastBackupDay())}` : '')),
          h('button', { class: 'action', type: 'button', onclick: () => fileInput.click() },
            iconEl('upload', 20), h('span', { class: 'action__label' }, 'Uvozi kopijo'))),
        fileInput));

      // Vir podatkov o živilih zahtevata licenci (CC BY 4.0, ODbL), zato ostane.
      wrap.append(h('p', { class: 'fineprint' }, 'Živila: Ciqual 2025, ANSES (CC BY 4.0)', h('br'), `Podatki: ${OFF_SOURCE}`));
      return wrap;
    },
  });
}

/** Izvozi kopijo (deljenje na telefonu, prenos drugje). Vrne true, če je uspelo. */
export async function exportBackup() {
  const name = `trening-kopija-${store.todayIso()}.json`;
  const text = store.exportJson();
  const file = new File([text], name, { type: 'application/json' });
  // Na telefonu je deljenje (Datoteke, Drive, e-pošta) prijaznejše od prenosa.
  if (navigator.canShare && navigator.canShare({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ files: [file], title: name }); store.markBackupDone(); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const url = URL.createObjectURL(file);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  store.markBackupDone();
  toast('Kopija prenesena');
  return true;
}

async function importFile(input) {
  const f = input.files && input.files[0];
  input.value = '';
  if (!f) return;
  let result;
  try {
    result = store.readBackup(await f.text());
  } catch (e) {
    toast(e.message === 'not-json' ? 'To ni datoteka JSON' : 'Ta datoteka ni kopija treningov');
    return;
  }
  const cur = store.summary();
  const c = result.counts;
  const ok = await confirmSheet({
    title: result.legacy ? 'Uvozim kopijo stare aplikacije?' : 'Uvozim kopijo?',
    message: `Kopija: ${c.workouts} treningov, ${c.exercises} vaj, ${c.cardio} cardio, ${c.bodyweight} tehtanj.\nNa telefonu zdaj: ${cur.workouts} treningov, ${cur.cardio} cardio.\nTrenutni podatki bodo zamenjani.${result.legacy ? ' Prehrana iz stare aplikacije se ne prikazuje, ostane pa shranjena.' : ''}`,
    confirmLabel: 'Uvozi in zamenjaj',
    danger: true,
  });
  if (!ok) return;
  store.applyBackup(result.data);
  location.reload();
}

/** Skriti treningi in vrste cardia: vsak z gumbom Pokaži. */
function openHidden(onChange) {
  openSheet({
    title: 'Skriti treningi',
    body: () => {
      const box = h('div', { class: 'stack' });
      const row = (name, sub, show) => h('div', { class: 'action action--row' },
        h('span', { class: 'action__label' }, name, h('small', null, sub)),
        h('button', {
          class: 'pill-btn', type: 'button', 'aria-label': `Pokaži ${name}`,
          onclick: () => { show(); toast(`${name} je spet viden`); onChange(); render(); },
        }, iconEl('eye', 18), 'Pokaži'));
      const render = () => {
        const tpls = store.listTemplates().filter((t) => t.hidden);
        const cardio = store.cardioTypes().filter(store.isCardioTypeHidden);
        const lastCardio = (t) => store.listCardio().find((c) => store.normalizeName(c.type) === store.normalizeName(t));
        box.replaceChildren(...[
          !tpls.length && !cardio.length ? h('p', { class: 'sheet__text' }, 'Ni skritih treningov.') : null,
          tpls.length ? h('div', null, h('h3', { class: 'settings-title' }, 'Trening'), h('div', { class: 'action-list' },
            tpls.map((t) => row(t.name, t.lastDate ? `zadnjič ${fmtRelative(t.lastDate)}` : '', () => store.setTemplateHidden(t.id, false))))) : null,
          cardio.length ? h('div', null, h('h3', { class: 'settings-title' }, 'Cardio'), h('div', { class: 'action-list' },
            cardio.map((t) => { const l = lastCardio(t); return row(t, l ? `zadnjič ${fmtRelative(l.date)}` : '', () => store.setCardioTypeHidden(t, false)); }))) : null,
        ].filter(Boolean));
      };
      render();
      return box;
    },
  });
}

/** Okno s cilji prehrane; vsaka sprememba se shrani takoj. */
function openGoals(onChange) {
  openSheet({
    title: 'Cilji prehrane',
    body: () => {
      const goalRow = (key, label, unit, stepBy, max) => {
        const input = h('input', {
          class: 'stepper__input tabular', type: 'text', inputmode: 'numeric', autocomplete: 'off',
          placeholder: '—', 'aria-label': `${label} v ${unit}`,
        });
        const show = () => { const v = store.getSettings()[key]; input.value = v ? String(v) : ''; };
        const save = (v) => {
          if (v == null) store.setSetting(key, null);
          else store.setSetting(key, Math.max(0, Math.min(max, Math.round(v))) || null);
          show();
          onChange();
        };
        input.addEventListener('change', () => {
          const v = parseNum(input.value);
          if (input.value.trim() && (v == null || v < 0)) { toast('Vpiši število'); show(); return; }
          save(input.value.trim() ? v : null);
        });
        const bump = (dir) => {
          const cur = parseNum(input.value) || 0;
          save(Math.max(0, Math.round(cur / stepBy) * stepBy + dir * stepBy) || null);
        };
        show();
        return h('div', { class: 'goal-row' },
          h('div', { class: 'goal-row__label' }, h('b', null, label)),
          h('div', { class: 'stepper' },
            h('button', { class: 'icon-btn', type: 'button', 'aria-label': `${label}: manj`, onclick: () => bump(-1) }, iconEl('minus', 18)),
            h('label', { class: 'stepper__box' }, input, h('small', null, unit)),
            h('button', { class: 'icon-btn', type: 'button', 'aria-label': `${label}: več`, onclick: () => bump(1) }, iconEl('plus', 18))));
      };
      return h('div', { class: 'goal-list' },
        goalRow('kcalGoal', 'Dnevni cilj', 'kcal', 50, 10000),
        goalRow('proteinGoal', 'Beljakovine', 'g', 5, 1000),
        goalRow('carbsGoal', 'Oglj. hidrati', 'g', 5, 1000),
        goalRow('fatGoal', 'Maščobe', 'g', 5, 1000));
    },
  });
}

/** Okno z barvami; dotik barve jo takoj uporabi. */
function openColors(onChange) {
  openSheet({
    title: 'Barva',
    body: () => {
      const swatches = h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'Barva poudarka' });
      const render = () => {
        swatches.innerHTML = '';
        const cur = currentAccent().id;
        for (const a of ACCENTS) {
          swatches.append(h('button', {
            class: `swatch${a.id === cur ? ' is-on' : ''}`, type: 'button', role: 'radio',
            'aria-checked': String(a.id === cur), 'aria-label': a.name,
            style: { '--sw': a.fill, '--sw-on': a.on },
            onclick: () => { setAccent(a.id); render(); onChange(); },
          }, h('span', { class: 'swatch__dot', html: a.id === cur ? icon('check', 18) : '' }), h('span', { class: 'swatch__name' }, a.name)));
        }
      };
      render();
      return swatches;
    },
  });
}

export { fmtDate };
