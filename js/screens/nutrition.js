// Zaslon PREHRANA: kaj sem pojedla po obrokih, koliko kalorij še ostane do dnevnega cilja.
// #/prehrana = danes, #/prehrana/2026-11-30 = pretekli dan.
import * as store from '../store.js';
import {
  h, pageHeader, iconButton, iconEl, openSheet, actionSheet, confirmSheet, toast, undoToast,
  fmt, parseNum, fmtDateLong, fmtDayShort, weekdayShort,
} from '../ui.js';
import { openSettings } from '../settings.js';
import { OFF_SOURCE, normalizeBarcode, isStoreCode, lookupProduct, looksWrong } from '../off.js';
import { startScanner, cameraSupported } from '../scanner.js';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Število za polje za vnos: brez ločila tisočic, z decimalno vejico. */
const inputNum = (v) => String(Math.round(v * 10) / 10).replace('.', ',');

export const screen = {
  id: 'prehrana',
  icon: 'food',
  label: 'Prehrana',
  render(root, ctx, params) {
    const today = store.todayIso();
    const day = params[0] && DAY_RE.test(params[0]) && params[0] < today ? params[0] : today;
    root.append(pageHeader({
      title: 'Prehrana',
      eyebrow: fmtDateLong(day),
      right: [iconButton('gear', 'Nastavitve', openSettings)],
    }));
    const body = h('div', { class: 'content' });
    body.append(dayCard(day));
    const entries = store.foodEntriesOn(day);
    // Privzeto Zajtrk, Kosilo, Večerja, Prigrizki; "Dodaj obrok" doda še enega, ime se preimenuje s ✎.
    for (const meal of store.mealsOn(day)) body.append(mealCard(ctx, day, meal, entries.filter((e) => e.meal === meal.id)));
    body.append(h('button', {
      class: 'btn btn--dashed btn--block meal-add', type: 'button',
      onclick: () => { const m = store.addMeal(day); ctx.rerender(); if (m) openPicker(ctx, day, m.id); },
    }, iconEl('plus', 18), 'Dodaj obrok'));
    root.append(body);
  },
};

// ---------- povzetek dneva ----------

function dayLabel(day) {
  const today = store.todayIso();
  if (day === today) return 'Danes';
  if (day === store.shiftDay(today, -1)) return 'Včeraj';
  return `${weekdayShort(day)}, ${fmtDayShort(day)}`;
}

function goDay(day) {
  location.replace(day === store.todayIso() ? '#/prehrana' : `#/prehrana/${day}`);
}

function dayCard(day) {
  const today = store.todayIso();
  const t = store.foodTotals(day);
  const g = store.nutritionGoals();
  const eaten = Math.round(t.kcal);

  const nav = h('div', { class: 'day-nav' },
    h('button', { class: 'month-head__btn', type: 'button', 'aria-label': 'Prejšnji dan', onclick: () => goDay(store.shiftDay(day, -1)) }, iconEl('back', 18)),
    h('b', null, dayLabel(day)),
    h('button', { class: 'month-head__btn', type: 'button', 'aria-label': 'Naslednji dan', disabled: day >= today, onclick: () => goDay(store.shiftDay(day, 1)) }, iconEl('forward', 18)));

  let top;
  if (g.kcal) {
    const left = Math.round(g.kcal - t.kcal);
    top = h('div', { class: 'kcal-row' },
      ring(t.kcal / g.kcal, left >= 0 ? fmt(left, 0) : fmt(-left, 0), left >= 0 ? 'kcal ostane' : 'kcal čez cilj', left < 0),
      h('div', { class: 'kcal-kv' },
        h('div', null, h('span', null, 'Pojedeno'), h('strong', { class: 'tabular' }, fmt(eaten, 0), h('small', null, 'kcal'))),
        h('div', null, h('span', null, 'Cilj'), h('strong', { class: 'tabular' }, fmt(g.kcal, 0), h('small', null, 'kcal')))));
  } else {
    top = h('div', { class: 'kcal-nogoal' },
      h('div', null, h('span', null, 'Pojedeno'), h('strong', { class: 'tabular' }, fmt(eaten, 0), h('small', null, 'kcal'))),
      h('button', { class: 'btn btn--soft', type: 'button', onclick: openSettings }, 'Nastavi dnevni cilj'));
  }

  const macro = (label, value, goal) => h('div', { class: 'macro' },
    h('span', null, label),
    h('strong', { class: 'tabular' }, fmt(Math.round(value), 0), h('small', null, goal ? ` / ${fmt(goal, 0)} g` : ' g')),
    goal ? h('div', { class: 'macro__bar' }, h('i', { style: { width: `${Math.min(100, (value / goal) * 100)}%` } })) : null);

  return h('section', { class: 'card card--glow nut-card' },
    nav, top,
    h('div', { class: 'macros' },
      macro('Beljakovine', t.protein, g.protein),
      macro('Oglj. hidrati', t.carbs, g.carbs),
      macro('Maščobe', t.fat, g.fat)));
}

function ring(fraction, value, label, over) {
  const r = 58, c = 2 * Math.PI * r;
  const f = Math.max(0, Math.min(1, fraction || 0));
  const wrap = h('div', { class: `kcal-ring${over ? ' is-over' : ''}` });
  wrap.innerHTML = `<svg viewBox="0 0 136 136" aria-hidden="true">
    <defs><linearGradient id="kcalRing" x1="0" y1="0" x2="1" y2="1"><stop offset="0" class="kcal-ring__a"/><stop offset="1" class="kcal-ring__b"/></linearGradient></defs>
    <circle cx="68" cy="68" r="${r}" class="kcal-ring__track"/>
    ${f > 0 ? `<circle cx="68" cy="68" r="${r}" class="kcal-ring__fill" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - f)).toFixed(1)}" transform="rotate(-90 68 68)"/>` : ''}
  </svg>`;
  wrap.append(h('div', { class: 'kcal-ring__c' }, h('strong', { class: 'tabular' }, value), h('span', null, label)));
  return wrap;
}

// ---------- obroki ----------

function qtyText(e) {
  if (e.unit === 'unit') {
    const label = e.unitLabel || 'kos';
    return e.unitGrams ? `${fmt(e.qty, 1)} ${label} · ${fmt(e.qty * e.unitGrams, 0)} g` : `${fmt(e.qty, 1)} ${label}`;
  }
  return `${fmt(e.qty, 0)} g`;
}

function mealCard(ctx, day, meal, entries) {
  const kcal = entries.reduce((s, e) => s + store.entryTotals(e).kcal, 0);
  const add = () => openPicker(ctx, day, meal.id);
  const card = h('section', { class: 'card meal-card' },
    h('div', { class: 'meal-card__head' },
      h('button', { class: 'meal-card__name', type: 'button', 'aria-label': `Preimenuj ${meal.name}`, onclick: () => renameMeal(ctx, day, meal, entries.length) },
        h('h2', null, meal.name), iconEl('note', 15)),
      entries.length
        ? h('span', { class: 'meal-card__right' },
          h('span', { class: 'tabular' }, `${fmt(Math.round(kcal), 0)} kcal`),
          h('button', { class: 'add-round', type: 'button', 'aria-label': `Dodaj hrano v ${meal.name}`, onclick: add }, iconEl('plus', 20)))
        : null));
  for (const e of entries) {
    const x = store.entryTotals(e);
    card.append(h('button', {
      class: 'food-row', type: 'button',
      onclick: () => openAmount({ entry: e, day, meal: e.meal, onDone: () => ctx.rerender() }),
    },
    h('span', { class: 'food-row__main' },
      h('span', { class: 'food-row__name' }, e.name),
      h('span', { class: 'food-row__sub' }, `${qtyText(e)}${x.protein >= 1 ? ` · B ${fmt(Math.round(x.protein), 0)} g` : ''}`)),
    h('span', { class: 'food-row__kcal tabular' }, fmt(Math.round(x.kcal), 0))));
  }
  if (!entries.length) {
    card.append(h('button', { class: 'btn btn--dashed btn--block meal-card__add', type: 'button', onclick: add }, iconEl('plus', 18), 'Dodaj hrano'));
  }
  return card;
}

/** Ime obroka: polje in predlogi (dotik predloga takoj shrani). Tu se obrok tudi izbriše. */
function renameMeal(ctx, day, meal, count) {
  openSheet({
    title: 'Ime obroka',
    body: (close) => {
      const input = h('input', { class: 'field', type: 'text', value: meal.name, autocomplete: 'off', 'aria-label': 'Ime obroka', enterkeyhint: 'done' });
      const save = (name) => {
        if (!String(name).trim()) { toast('Vpiši ime'); return; }
        store.renameMeal(day, meal.id, name);
        close(); ctx.rerender();
      };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(input.value); });
      const sugg = store.mealNameSuggestions().filter((n) => store.normalizeName(n) !== store.normalizeName(meal.name));
      const remove = async () => {
        if (count && !(await confirmSheet({
          title: `Izbrišem "${meal.name}"?`,
          message: `Izbrisana bo tudi hrana v njem (${count}). Takoj zatem lahko še razveljaviš.`,
          confirmLabel: 'Izbriši', danger: true,
        }))) return;
        const snap = store.snapshot();
        store.removeMeal(day, meal.id);
        close(); ctx.rerender();
        undoToast('Obrok izbrisan', () => { store.restore(snap); ctx.rerender(); });
      };
      return h('div', { class: 'stack' },
        input,
        sugg.length ? h('div', { class: 'chips' }, sugg.map((n) => h('button', { class: 'chip', type: 'button', onclick: () => save(n) }, n))) : null,
        h('button', { class: 'btn btn--primary btn--block', type: 'button', onclick: () => save(input.value) }, 'Shrani'),
        h('button', { class: 'btn btn--danger-ghost btn--block', type: 'button', onclick: remove }, iconEl('trash', 18), 'Izbriši obrok'));
    },
  });
}

// ---------- izbira živila ----------

function perText(food) {
  const per = food.base === 'unit' ? `1 ${food.unit ? food.unit.label : 'kos'}` : '100 g';
  return `${per} · ${fmt(Math.round(food.kcal), 0)} kcal · B ${fmt(food.protein, 1)} g${food.brand ? ` · ${food.brand}` : ''}`;
}

function openPicker(ctx, day, mealId) {
  const meal = store.getMeal(day, mealId);
  if (!meal) return;
  const hasRecent = store.recentFoods(1).length > 0;
  let tab = hasRecent ? 'recent' : 'all';
  let added = 0, addedKcal = 0;

  openSheet({
    title: meal.name,
    tall: true,
    body: (closePicker) => {
      const status = h('p', { class: 'picker-status', hidden: true });
      const input = h('input', {
        class: 'field', type: 'search', placeholder: 'Išči hrano', autocomplete: 'off',
        enterkeyhint: 'search', 'aria-label': 'Išči hrano',
      });
      const scanBtn = h('button', {
        class: 'btn btn--soft btn--block', type: 'button',
        onclick: () => openScan({ onFood: (food) => { renderList(); openAmount({ food, day, meal: mealId, onDone: onAdded }); } }),
      }, iconEl('barcode', 20), 'Skeniraj črtno kodo');
      const tabs = h('div', { class: 'segmented' });
      const list = h('div', { class: 'picker-list food-list' });

      const onAdded = (e) => {
        added++; addedKcal += store.entryTotals(e).kcal;
        status.hidden = false;
        status.textContent = `Dodano: ${added} · ${fmt(Math.round(addedKcal), 0)} kcal`;
        ctx.rerender();
      };

      const row = (food, { last = null, more = null } = {}) => {
        const sub = last
          ? `zadnjič ${qtyText(last)} · ${fmt(Math.round(store.entryTotals(last).kcal), 0)} kcal`
          : perText(food);
        const wrap = h('div', { class: 'food-pick' },
          h('button', {
            class: 'food-pick__main', type: 'button',
            onclick: () => openAmount({ food, day, meal: mealId, onDone: onAdded }),
          },
          h('span', { class: 'food-row__name' }, food.name, food.builtin ? null : h('span', { class: 'badge badge--quiet' }, 'moje')),
          h('span', { class: 'food-row__sub' }, sub)));
        if (last) {
          wrap.append(h('button', {
            class: 'add-round', type: 'button', 'aria-label': `Dodaj ${food.name}, ${qtyText(last)}`,
            onclick: () => {
              const e = store.addFoodEntry({ date: day, meal: mealId, foodId: food.id, qty: last.qty, unit: last.unit });
              if (!e) { openAmount({ food, day, meal: mealId, onDone: onAdded }); return; }
              onAdded(e);
              undoToast(`${food.name}, ${qtyText(e)}`, () => { store.removeFoodEntry(e.id); added--; addedKcal -= store.entryTotals(e).kcal; status.textContent = `Dodano: ${added} · ${fmt(Math.round(addedKcal), 0)} kcal`; ctx.rerender(); });
            },
          }, iconEl('plus', 20)));
        }
        if (more) wrap.append(more);
        return wrap;
      };

      const createBtn = () => h('button', {
        class: 'btn btn--dashed btn--block', type: 'button', style: { marginTop: '12px' },
        onclick: () => openFoodForm({
          name: input.value.trim(),
          onSaved: (food) => { renderList(); openAmount({ food, day, meal: mealId, onDone: onAdded }); },
        }),
      }, iconEl('plus', 18), 'Ustvari svojo hrano');

      const renderList = () => {
        list.innerHTML = '';
        const q = input.value.trim();
        tabs.hidden = !!q;
        if (q) {
          const found = store.searchFoods(q);
          if (!found.length) list.append(h('p', { class: 'picker-hint' }, `Za "${q}" ni zadetkov. Skeniraj črtno kodo ali ustvari svojo hrano s podatki z embalaže.`));
          for (const f of found) list.append(row(f));
        } else if (tab === 'recent') {
          const rec = store.recentFoods();
          if (!rec.length) list.append(h('p', { class: 'picker-hint' }, 'Tu se bo pokazala hrana, ki jo vpišeš. Z enim dotikom na + jo dodaš z isto količino kot zadnjič.'));
          for (const r of rec) list.append(row(r.food, { last: r.last }));
        } else if (tab === 'mine') {
          const mine = store.listCustomFoods();
          if (!mine.length) list.append(h('p', { class: 'picker-hint' }, 'Tu bodo živila, ki jih ustvariš sama, npr. izdelki iz trgovine s podatki z embalaže.'));
          for (const f of mine) {
            list.append(row(f, { more: iconButton('more', `Več: ${f.name}`, () => actionSheet(f.name, [
              { label: 'Uredi', icon: 'note', onSelect: () => openFoodForm({ food: f, onSaved: renderList }) },
              { label: 'Izbriši', icon: 'trash', danger: true, onSelect: async () => {
                if (await confirmSheet({ title: 'Izbrišem živilo?', message: `${f.name} izgine s seznama. Že vpisani obroki ostanejo, kot so.`, confirmLabel: 'Izbriši', danger: true })) {
                  const snap = store.snapshot();
                  store.removeFood(f.id); renderList();
                  undoToast('Živilo izbrisano', () => { store.restore(snap); renderList(); ctx.rerender(); });
                }
              } },
            ]), 'food-pick__more') }));
          }
        } else {
          for (const f of store.searchFoods('', 1000)) list.append(row(f));
        }
        list.append(createBtn());
      };

      const renderTabs = () => {
        tabs.innerHTML = '';
        for (const [id, label] of [['recent', 'Zadnje'], ['mine', 'Moje'], ['all', 'Vse']]) {
          tabs.append(h('button', {
            class: `segmented__btn${tab === id ? ' is-on' : ''}`, type: 'button', 'aria-pressed': String(tab === id),
            onclick: () => { tab = id; renderTabs(); renderList(); list.scrollTop = 0; },
          }, label));
        }
      };

      input.addEventListener('input', () => { renderList(); list.scrollTop = 0; });
      renderTabs();
      renderList();
      return h('div', { class: 'picker' }, status, input, scanBtn, tabs, list);
    },
  });
}

// ---------- količina ----------

/**
 * Okno za količino. Nov vnos: { food, day, meal, onDone(entry) }.
 * Popravek: { entry, day, meal, onDone() } (živilo je lahko že izbrisano).
 */
function openAmount({ food = null, entry = null, day, meal, onDone }) {
  food = food || (entry && store.getFood(entry.foodId));
  const last = food ? store.lastFoodEntry(food.id) : null;
  const units = food ? store.foodUnits(food) : [entry.unit];
  const unitLabel = (food && food.unit && food.unit.label) || (entry && entry.unitLabel) || 'kos';
  const unitGrams = (food && food.unit && food.unit.grams) || (entry && entry.unitGrams) || null;

  let unit, qty;
  if (entry) { unit = entry.unit; qty = entry.qty; }
  else if (last && units.includes(last.unit)) { unit = last.unit; qty = last.qty; }
  else { unit = food.base === 'unit' ? 'unit' : 'g'; qty = unit === 'g' ? 100 : 1; }
  let mealId = meal;

  const perFor = (u) => (food ? store.foodPer(food, u) : (u === entry.unit ? entry.per : null));
  const name = food ? food.name : entry.name;

  openSheet({
    title: name,
    body: (close) => {
      const input = h('input', { class: 'amount__input tabular', type: 'text', inputmode: 'decimal', autocomplete: 'off', 'aria-label': 'Količina' });
      const unitEl = h('span', { class: 'amount__unit' });
      const unitSeg = h('div', { class: 'segmented' });
      const quick = h('div', { class: 'chips' });
      const tiles = h('div', { class: 'nut-tiles' });
      const dayMeals = store.mealsOn(day);
      const mealSeg = h('div', { class: 'chips chips--scroll', hidden: dayMeals.length < 2 });
      const submit = h('button', { class: 'btn btn--primary btn--block', type: 'button' });

      const read = () => parseNum(input.value);
      const setQty = (v) => { qty = Math.round(v * 10) / 10; input.value = inputNum(qty); update(); };

      const update = () => {
        const q = read();
        unitEl.textContent = unit === 'g' ? 'g' : unitLabel;
        const per = perFor(unit);
        const tot = per && q > 0 ? { kcal: per.kcal * q, protein: per.protein * q, carbs: per.carbs * q, fat: per.fat * q } : null;
        const tile = (val, label, unitTxt, hi) => h('div', { class: `nut-tile${hi ? ' is-hi' : ''}` },
          h('strong', { class: 'tabular' }, tot ? val : '—', tot && unitTxt ? h('small', null, unitTxt) : null), h('span', null, label));
        tiles.replaceChildren(
          tile(tot && fmt(Math.round(tot.kcal), 0), 'kcal', '', true),
          tile(tot && fmt(tot.protein, 1), 'beljak.', 'g'),
          tile(tot && fmt(tot.carbs, 1), 'OH', 'g'),
          tile(tot && fmt(tot.fat, 1), 'maščobe', 'g'));
        for (const b of quick.children) b.classList.toggle('is-on', b.dataset.unit === unit && Number(b.dataset.qty) === q);
        submit.textContent = entry ? 'Shrani' : 'Dodaj';
        submit.disabled = !tot;
      };

      const renderQuick = () => {
        quick.innerHTML = '';
        const chip = (u, q, label) => h('button', {
          class: 'chip', type: 'button', dataset: { unit: u, qty: String(q) },
          onclick: () => { if (u !== unit) { unit = u; renderUnitSeg(); } setQty(q); },
        }, label);
        if (unit === 'g') for (const q of [50, 100, 150, 200]) quick.append(chip('g', q, `${q} g`));
        else for (const q of [0.5, 1, 2, 3]) quick.append(chip('unit', q, `${fmt(q, 1)} ${unitLabel}`));
        if (unit === 'g' && units.includes('unit')) quick.append(chip('unit', 1, `1 ${unitLabel}${unitGrams ? ` · ${fmt(unitGrams, 0)} g` : ''}`));
      };

      const renderUnitSeg = () => {
        unitSeg.innerHTML = '';
        unitSeg.hidden = units.length < 2;
        for (const u of units) {
          unitSeg.append(h('button', {
            class: `segmented__btn${u === unit ? ' is-on' : ''}`, type: 'button',
            onclick: () => {
              if (u === unit) return;
              // Ista količina hrane v drugi enoti.
              const q = read();
              unit = u;
              renderUnitSeg();
              if (q > 0 && unitGrams) setQty(u === 'g' ? q * unitGrams : Math.max(0.5, Math.round((q / unitGrams) * 2) / 2));
              else setQty(u === 'g' ? 100 : 1);
            },
          }, u === 'g' ? 'grami' : `${unitLabel}${unitGrams ? ` (${fmt(unitGrams, 0)} g)` : ''}`));
        }
        renderQuick();
      };

      const step = (dir) => {
        const q = read() || 0;
        if (unit === 'g') setQty(Math.max(5, Math.round(q / 10) * 10 + dir * 10));
        else setQty(Math.max(0.5, q < 1 || (q === 1 && dir < 0) ? q + dir * 0.5 : q + dir));
      };

      // Kateri obrok: samo, če jih ima dan več (premik vnosa v drug obrok).
      for (const m of dayMeals) {
        mealSeg.append(h('button', {
          class: `chip${m.id === mealId ? ' is-on' : ''}`, type: 'button', dataset: { id: m.id },
          onclick: () => { mealId = m.id; for (const b of mealSeg.children) b.classList.toggle('is-on', b.dataset.id === mealId); update(); },
        }, m.name));
      }

      input.addEventListener('input', update);
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit.click(); });

      submit.addEventListener('click', () => {
        const q = read();
        if (!(q > 0)) { toast('Vpiši količino'); return; }
        if (entry) {
          if (!store.updateFoodEntry(entry.id, { qty: q, unit, meal: mealId })) { toast('Te enote za to živilo ni več'); return; }
          close(); onDone && onDone();
          return;
        }
        const e = store.addFoodEntry({ date: day, meal: mealId, foodId: food.id, qty: q, unit });
        if (!e) { toast('Ni bilo mogoče dodati'); return; }
        close();
        toast(`Dodano: ${food.name}, ${qtyText(e)}`);
        onDone && onDone(e);
      });

      const per100 = food
        ? `na ${food.base === 'unit' ? `1 ${unitLabel}` : '100 g'}: ${fmt(Math.round(food.kcal), 0)} kcal · B ${fmt(food.protein, 1)} g · OH ${fmt(food.carbs, 1)} g · M ${fmt(food.fat, 1)} g`
        : 'Živila ni več na seznamu; vrednosti so iz vnosa.';

      const lastRef = last && !entry
        ? h('button', {
            class: 'last-ref', type: 'button',
            onclick: () => { if (last.unit !== unit) { unit = last.unit; renderUnitSeg(); } setQty(last.qty); },
          }, h('span', null, `zadnjič, ${last.date === store.todayIso() ? 'danes' : fmtDayShort(last.date)}`), h('b', { class: 'tabular' }, qtyText(last)))
        : null;

      renderUnitSeg();
      setQty(qty);

      const del = entry
        ? h('button', {
            class: 'btn btn--danger-ghost btn--block', type: 'button',
            onclick: () => {
              const snap = store.snapshot();
              store.removeFoodEntry(entry.id);
              close(); onDone && onDone();
              undoToast('Vnos izbrisan', () => { store.restore(snap); onDone && onDone(); });
            },
          }, iconEl('trash', 18), 'Izbriši vnos')
        : null;

      return h('div', { class: 'stack amount' },
        h('p', { class: 'amount__per' }, per100),
        unitSeg,
        h('div', { class: 'amount__row' },
          h('button', { class: 'icon-btn amount__step', type: 'button', 'aria-label': 'Manj', onclick: () => step(-1) }, iconEl('minus', 22)),
          h('label', { class: 'amount__field' }, input, unitEl),
          h('button', { class: 'icon-btn amount__step', type: 'button', 'aria-label': 'Več', onclick: () => step(1) }, iconEl('plus', 22))),
        quick, lastRef, tiles, mealSeg, submit, del);
    },
  });
}

// ---------- črtna koda ----------

const CAMERA_TEXT = {
  denied: 'Kamera ni dovoljena. Dovoli jo v nastavitvah telefona ali vpiši kodo spodaj.',
  nocamera: 'Kamere ni bilo mogoče najti. Vpiši kodo spodaj.',
  failed: 'Skeniranje tu ne dela. Vpiši kodo spodaj.',
};
const LOOKUP_TEXT = {
  offline: 'Ni povezave z Open Food Facts. Preveri internet ali vpiši vrednosti z embalaže.',
  timeout: 'Open Food Facts ne odgovarja. Poskusi znova ali vpiši vrednosti z embalaže.',
  server: 'Open Food Facts ima težave. Poskusi znova ali vpiši vrednosti z embalaže.',
  limit: 'Preveč iskanj naenkrat. Počakaj minuto ali vpiši vrednosti z embalaže.',
};

/**
 * Okno s kamero in poljem za ročni vpis kode. Že shranjen izdelek se najde brez
 * interneta, sicer se vpraša Open Food Facts. onFood(food) dobi shranjeno živilo.
 */
function openScan({ onFood }) {
  let scanner = null;
  let closed = false;
  const abort = new AbortController();
  const stopCamera = () => { if (scanner) scanner.stop(); scanner = null; };
  let onVisibility = null;

  openSheet({
    title: 'Črtna koda',
    onClose: () => {
      closed = true;
      stopCamera(); abort.abort();
      document.removeEventListener('visibilitychange', onVisibility);
    },
    body: (close) => {
      const video = h('video', { playsinline: true, muted: true, autoplay: true, 'aria-label': 'Slika kamere' });
      video.muted = true; // iOS brez tega ne predvaja sam
      const view = h('div', { class: 'scan-view' }, video, h('span', { class: 'scan-view__frame' }));
      const info = h('p', { class: 'hint scan-info', role: 'status', 'aria-live': 'polite' });
      const actions = h('div', { class: 'btn-row', hidden: true });
      const input = h('input', {
        class: 'field tabular', type: 'text', inputmode: 'numeric', autocomplete: 'off', maxlength: 20,
        placeholder: 'npr. 3838800040578', 'aria-label': 'Številka pod črtno kodo', enterkeyhint: 'search',
      });
      const submit = h('button', { class: 'btn btn--primary', type: 'button', onclick: () => manual() }, 'Poišči');
      let busy = false;

      const startCamera = () => {
        if (closed || scanner || busy) return;
        if (!cameraSupported()) { view.hidden = true; info.textContent = CAMERA_TEXT.failed; return; }
        view.hidden = false;
        info.textContent = 'Zaganjam kamero …';
        scanner = startScanner(video, {
          onCode: (code) => { scanner = null; if (navigator.vibrate) navigator.vibrate(40); lookup(code); },
          onState: (s) => {
            if (s === 'live') { info.textContent = 'Kodo drži v okvirju, 15–20 cm od kamere.'; return; }
            scanner = null; view.hidden = true; info.textContent = CAMERA_TEXT[s];
          },
        });
      };

      const openForm = (code, product, unknown = false) => {
        close();
        openFoodForm({ product: { ...(product || {}), barcode: code, found: !!product, unknown }, onSaved: onFood });
      };

      const lookup = async (code) => {
        if (busy || closed) return;
        const mine = store.foodByBarcode(code);
        if (mine) { close(); onFood(mine); return; }
        busy = true;
        stopCamera();
        view.hidden = true; actions.hidden = true; submit.disabled = true;
        input.value = code;
        info.textContent = 'Iščem izdelek …';
        try {
          const product = await lookupProduct(code, { signal: abort.signal });
          if (!closed) openForm(code, product, !product);
        } catch (e) {
          if (closed) return;
          busy = false; submit.disabled = false;
          info.textContent = LOOKUP_TEXT[e.code] || LOOKUP_TEXT.server;
          actions.hidden = false;
          actions.replaceChildren(
            h('button', { class: 'btn btn--ghost', type: 'button', onclick: () => openForm(code, null) }, 'Vpiši vrednosti'),
            h('button', { class: 'btn btn--ghost', type: 'button', onclick: () => lookup(code) }, 'Poskusi znova'));
        }
      };

      const manual = () => {
        if (!input.value.trim()) { toast('Vpiši kodo'); input.focus(); return; }
        const code = normalizeBarcode(input.value);
        if (!code) { toast('Koda ni pravilna, preveri številke'); input.focus(); return; }
        lookup(code);
      };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') manual(); });

      // V ozadju se kamera ugasne (iOS jo sicer zamrzne), ob vrnitvi se spet prižge.
      onVisibility = () => {
        if (document.hidden) stopCamera();
        else if (!view.hidden) startCamera();
      };
      document.addEventListener('visibilitychange', onVisibility);
      startCamera();

      return h('div', { class: 'stack' }, view, info, actions,
        h('label', { class: 'form-field' }, h('span', { class: 'form-field__label' }, 'Ali vpiši številko pod kodo'),
          h('span', { class: 'scan-manual' }, input, submit)));
    },
  });
}

// ---------- lastna hrana ----------

/** Kaj je treba pri skeniranem izdelku preveriti, preden se shrani. */
function productNotice(p) {
  if (!p.found) return `${p.unknown ? 'Tega izdelka v Open Food Facts ni. ' : ''}Prepiši podatke z embalaže. Naslednjič ga bo koda našla med tvojimi živili.`;
  const missing = [['ime', p.name], ['kalorije', p.kcal], ['beljakovine', p.protein], ['ogljikovi hidrati', p.carbs], ['maščobe', p.fat]]
    .filter(([, v]) => v == null || v === '').map(([label]) => label);
  const out = [];
  if (missing.length) out.push(`V bazi manjka: ${missing.join(', ')}. Dopolni z embalaže.`);
  if (looksWrong(p)) out.push('Vrednosti so videti napačne. Primerjaj jih z embalažo.');
  if (isStoreCode(p.barcode)) out.push('To je interna koda trgovine, zato je izdelek lahko napačen. Preveri ime.');
  if (!out.length) out.push('Primerjaj z embalažo in po potrebi popravi.');
  if (p.liquid) out.push('Pijača: 1 ml se šteje kot 1 g.');
  return out.join(' ');
}

/**
 * Obrazec za lastno živilo. food = urejanje, product = skeniran izdelek
 * ({ barcode, found, name, brand, kcal … }, manjkajoče vrednosti so null).
 */
function openFoodForm({ food = null, name = '', product = null, onSaved }) {
  const init = food || product;
  const barcode = init && init.barcode;
  const fromOff = food ? food.source === 'off' : !!(product && product.found);
  const unitLabel = food ? (food.unit && food.unit.label) || 'kos' : product && product.servingGrams ? 'porcija' : 'kos';
  let base = food ? food.base : 'g100';
  openSheet({
    title: food ? 'Uredi hrano' : product ? (product.found ? 'Preveri izdelek' : 'Nov izdelek') : 'Svoja hrana',
    tall: true,
    body: (close) => {
      const nameInput = h('input', { class: 'field', type: 'text', placeholder: 'npr. Proteinska ploščica', autocomplete: 'off', value: init ? init.name || '' : name });
      const brandInput = barcode ? h('input', { class: 'field', type: 'text', placeholder: 'neobvezno', autocomplete: 'off', value: init.brand || '' }) : null;
      const gramsLabel = `1 ${unitLabel} tehta`;
      const num = (label, unit, value) => {
        const input = h('input', { class: 'field field--num', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0' });
        if (value != null) input.value = inputNum(value);
        // Česar v bazi ni, je označeno, da se ne zamenja z ničlo.
        else if (product && label !== gramsLabel) {
          input.placeholder = '—'; input.classList.add('is-missing');
          input.addEventListener('input', () => input.classList.toggle('is-missing', !input.value.trim()));
        }
        return { input, el: h('label', { class: 'form-field' }, h('span', { class: 'form-field__label' }, label),
          h('span', { class: 'form-field__wrap' }, input, h('span', { class: 'form-field__unit' }, unit))) };
      };
      const kcal = num('Kalorije', 'kcal', init && init.kcal);
      const protein = num('Beljakovine', 'g', init && init.protein);
      const carbs = num('Oglj. hidrati', 'g', init && init.carbs);
      const fat = num('Maščobe', 'g', init && init.fat);
      const grams = num(gramsLabel, 'g', food ? food.unit && food.unit.grams : product && product.servingGrams);
      const gramsHint = h('p', { class: 'hint' });
      const seg = h('div', { class: 'segmented' });

      const renderSeg = () => {
        seg.innerHTML = '';
        for (const [id, label] of [['g100', '100 g'], ['unit', '1 kos / porcijo']]) {
          seg.append(h('button', {
            class: `segmented__btn${base === id ? ' is-on' : ''}`, type: 'button',
            onclick: () => { base = id; renderSeg(); },
          }, label));
        }
        gramsHint.textContent = base === 'g100'
          ? `Neobvezno. Če ga vpišeš, lahko dodajaš "1 ${unitLabel}" namesto gramov.`
          : 'Neobvezno. Če ga vpišeš, lahko dodajaš tudi v gramih.';
      };
      renderSeg();

      const save = () => {
        const n = nameInput.value.trim();
        if (!n) { toast('Vpiši ime'); nameInput.focus(); return; }
        const k = parseNum(kcal.input.value);
        if (k == null || k < 0) { toast('Vpiši kalorije'); kcal.input.focus(); return; }
        // Pri izdelku s kodo mora biti vpisano vse; 0 je v redu, prazno ne.
        if (product) {
          for (const [f, label] of [[protein, 'beljakovine'], [carbs, 'ogljikove hidrate'], [fat, 'maščobe']]) {
            if (parseNum(f.input.value) == null) { toast(`Vpiši ${label} (0, če jih ni)`); f.input.focus(); return; }
          }
        }
        const g = parseNum(grams.input.value);
        const input = {
          name: n, base, kcal: k,
          protein: parseNum(protein.input.value) || 0,
          carbs: parseNum(carbs.input.value) || 0,
          fat: parseNum(fat.input.value) || 0,
          unit: g > 0 || base === 'unit' ? { label: unitLabel, grams: g > 0 ? g : null } : null,
        };
        if (barcode) Object.assign(input, { barcode, brand: brandInput.value, source: fromOff ? 'off' : null });
        if (food) {
          store.updateFood(food.id, input);
          close();
          toast('Shranjeno');
          onSaved && onSaved(store.getFood(food.id));
        } else {
          const f = store.createFood(input);
          close();
          onSaved && onSaved(f);
        }
      };

      if (!init) setTimeout(() => (nameInput.value ? kcal.input : nameInput).focus(), 300);
      return h('div', { class: 'stack' },
        h('p', { class: 'sheet__text' }, product ? productNotice(product) : 'Prepiši s hrbtne strani embalaže.'),
        h('label', { class: 'form-field' }, h('span', { class: 'form-field__label' }, 'Ime'), nameInput),
        brandInput ? h('label', { class: 'form-field' }, h('span', { class: 'form-field__label' }, 'Znamka'), brandInput) : null,
        h('div', { class: 'form-field' }, h('span', { class: 'form-field__label' }, 'Vrednosti so na'), seg),
        h('div', { class: 'form-grid' }, kcal.el, protein.el, carbs.el, fat.el),
        h('div', { class: 'stack stack--tight' }, grams.el, gramsHint),
        h('button', { class: 'btn btn--primary btn--block', type: 'button', onclick: save }, food ? 'Shrani' : 'Shrani in naprej'),
        barcode ? h('p', { class: 'fineprint' }, `Črtna koda ${barcode}`, fromOff ? [h('br'), `Podatki: ${OFF_SOURCE}`] : null) : null);
    },
  });
}
