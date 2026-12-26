// Zaslon PREHRANA: kaj sem pojedla po obrokih, koliko kalorij še ostane do dnevnega cilja.
// #/prehrana = danes, #/prehrana/2026-11-30 = pretekli dan.
import * as store from '../store.js';
import {
  h, pageHeader, iconButton, iconEl, openSheet, actionSheet, confirmSheet, toast, undoToast,
  fmt, parseNum, fmtDateLong, fmtDayShort, weekdayShort,
} from '../ui.js';
import { openSettings, openAiKey } from '../settings.js';
import { OFF_SOURCE, normalizeBarcode, isStoreCode, lookupProduct, searchProducts, looksWrong } from '../off.js';
import { startScanner, cameraSupported } from '../scanner.js';
import { shrinkPhoto, estimateMeal, readLabel } from '../meal-ai.js';
import { openWeeklyAverages } from '../averages.js';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Število za polje za vnos: brez ločila tisočic, z decimalno vejico. */
const inputNum = (v) => String(Math.round(v * 100) / 100).replace('.', ',');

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
    body.append(h('button', { class: 'btn btn--soft btn--quiet btn--block home-archive', type: 'button', onclick: openWeeklyAverages },
      iconEl('chart', 18), 'Tedenska povprečja'));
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
    h('button', { class: 'month-head__btn', type: 'button', 'aria-label': 'Naslednji dan', disabled: day >= today, onclick: () => goDay(store.shiftDay(day, 1)) }, iconEl('chevron', 18)));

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
    return e.unitGrams ? `${fmt(e.qty, 2)} ${label} · ${fmt(e.qty * e.unitGrams, 0)} g` : `${fmt(e.qty, 2)} ${label}`;
  }
  return `${fmt(e.qty, 1)} g`;
}

function mealCard(ctx, day, meal, entries) {
  const kcal = entries.reduce((s, e) => s + store.entryTotals(e).kcal, 0);
  const add = () => openPicker(ctx, day, meal.id);
  const card = h('section', { class: 'card meal-card' },
    h('div', { class: 'meal-card__head' },
      h('button', { class: 'meal-card__name', type: 'button', 'aria-label': `Preimenuj ${meal.name}`, onclick: () => renameMeal(ctx, day, meal, entries) },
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

/** Ime obroka: polje in predlogi (dotik predloga takoj shrani). Tu se obrok tudi shrani med moje ali izbriše. */
function renameMeal(ctx, day, meal, entries) {
  const count = entries.length;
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
        count ? h('button', {
          class: 'btn btn--ghost btn--block', type: 'button',
          onclick: () => { close(); openSavedMeal({ ctx, day, items: entries, onSaved: (m) => toast(`${m.name} je med mojimi obroki`) }); },
        }, iconEl('layers', 18), 'Shrani med moje obroke') : null,
        h('button', { class: 'btn btn--danger-ghost btn--block', type: 'button', onclick: remove }, iconEl('trash', 18), 'Izbriši obrok'));
    },
  });
}

// ---------- izbira živila ----------

function perText(food) {
  const per = food.base === 'unit' ? `1 ${food.unit ? food.unit.label : 'kos'}` : '100 g';
  return `${per} · ${fmt(Math.round(food.kcal), 0)} kcal · B ${fmt(food.protein, 1)} g${food.brand ? ` · ${food.brand}` : ''}`;
}

/**
 * Izbira hrane za obrok. Z onPick(item) živila ne gredo v dnevnik, ampak nazaj klicatelju
 * (sestavljanje mojega obroka); item je store.foodItem.
 */
function openPicker(ctx, day, mealId, { onPick = null } = {}) {
  const meal = onPick ? { name: 'Dodaj živilo' } : store.getMeal(day, mealId);
  if (!meal) return;
  const hasRecent = store.recentFoods(1).length > 0;
  let tab = hasRecent ? 'recent' : 'all';
  let added = 0, addedKcal = 0;

  const closing = new AbortController();
  openSheet({
    title: meal.name,
    tall: true,
    onClose: () => closing.abort(),
    body: () => {
      const status = h('p', { class: 'picker-status', hidden: true });
      const input = h('input', {
        class: 'field', type: 'search', placeholder: 'Išči hrano', autocomplete: 'off',
        enterkeyhint: 'search', 'aria-label': 'Išči hrano',
      });
      const scanBtn = h('button', {
        class: 'btn btn--soft', type: 'button', 'aria-label': 'Skeniraj črtno kodo',
        onclick: () => openScan({ onFood: (food) => { renderList(); pick(food); } }),
      }, iconEl('barcode', 20), 'Črtna koda');
      // Brez capture: telefon ponudi kamero ali sliko iz galerije.
      const photoInput = h('input', { type: 'file', accept: 'image/*', hidden: true });
      photoInput.addEventListener('change', () => {
        const file = photoInput.files && photoInput.files[0];
        photoInput.value = '';
        if (file) openPhoto({ file, day, meal: mealId, onDone: (e) => { renderList(); onAdded(e); } });
      });
      const photoBtn = h('button', {
        class: 'btn btn--soft', type: 'button',
        onclick: () => { if (store.getAiKey()) photoInput.click(); else openAiKey(); },
      }, iconEl('camera', 20), 'Slikaj obrok');
      const tabs = h('div', { class: 'segmented' });
      const list = h('div', { class: 'picker-list food-list' });

      const onAdded = (e) => {
        added++; addedKcal += store.entryTotals(e).kcal;
        status.hidden = false;
        status.textContent = `Dodano: ${added} · ${fmt(Math.round(addedKcal), 0)} kcal`;
        if (!onPick) ctx.rerender();
      };
      const pick = (food) => openAmount({ food, day, meal: mealId, onPick, onDone: onAdded });
      const undoAdded = (entries) => {
        for (const e of entries) { store.removeFoodEntry(e.id); added--; addedKcal -= store.entryTotals(e).kcal; }
        status.textContent = `Dodano: ${added} · ${fmt(Math.round(addedKcal), 0)} kcal`;
        ctx.rerender();
      };

      const row = (food, { last = null, more = null, onclick = () => pick(food) } = {}) => {
        // Količina od zadnjič, vrednosti živila zdaj: toliko jih + tudi doda.
        if (last) last = { ...last, per: store.foodPer(food, last.unit) || last.per };
        const sub = last
          ? `zadnjič ${qtyText(last)} · ${fmt(Math.round(store.entryTotals(last).kcal), 0)} kcal`
          : perText(food);
        const wrap = h('div', { class: 'food-pick' },
          h('button', {
            class: 'food-pick__main', type: 'button',
            onclick,
          },
          h('span', { class: 'food-row__name' }, food.name, food.builtin ? null : h('span', { class: 'badge' }, 'moje')),
          h('span', { class: 'food-row__sub' }, sub)));
        if (last) {
          wrap.append(h('button', {
            class: 'add-round', type: 'button', 'aria-label': `Dodaj ${food.name}, ${qtyText(last)}`,
            onclick: () => {
              if (onPick) { const item = store.foodItem(food, last.qty, last.unit); if (item.per) { onPick(item); onAdded(item); } else pick(food); return; }
              const e = store.addFoodEntry({ date: day, meal: mealId, foodId: food.id, qty: last.qty, unit: last.unit });
              if (!e) { pick(food); return; }
              onAdded(e);
              undoToast(`${food.name}, ${qtyText(e)}`, () => undoAdded([e]));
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
          onSaved: (food) => { renderList(); pick(food); },
        }),
      }, iconEl('plus', 18), 'Ustvari svojo hrano');

      // Moj obrok: + doda vse naenkrat, dotik imena prej pokaže količine.
      const addSaved = (m, items) => {
        const entries = store.addFoodItems(day, mealId, items);
        if (!entries.length) { toast('Ni bilo mogoče dodati'); return; }
        for (const e of entries) onAdded(e);
        undoToast(`Dodano: ${m.name}`, () => undoAdded(entries));
      };
      const savedRow = (m) => {
        const kcal = m.items.reduce((s, x) => s + store.entryTotals(x).kcal, 0);
        return h('div', { class: 'food-pick' },
          h('button', {
            class: 'food-pick__main', type: 'button',
            onclick: () => openSavedMeal({ ctx, day, saved: m, onAdd: (items) => addSaved(m, items) }),
          },
          h('span', { class: 'food-row__name' }, m.name, h('span', { class: 'badge' }, 'obrok')),
          h('span', { class: 'food-row__sub' }, `${fmt(Math.round(kcal), 0)} kcal · ${m.items.map((x) => x.name).join(', ')}`)),
          h('button', { class: 'add-round', type: 'button', 'aria-label': `Dodaj ${m.name}`, onclick: () => addSaved(m, m.items) }, iconEl('plus', 20)),
          iconButton('more', `Več: ${m.name}`, () => actionSheet(m.name, [
            { label: 'Uredi', icon: 'note', hint: 'ime, živila, količine', onSelect: () => openSavedMeal({ ctx, day, saved: m, onSaved: renderList }) },
            { label: 'Izbriši', icon: 'trash', danger: true, hint: 'dnevnik ostane', onSelect: () => {
              const snap = store.snapshot();
              store.removeSavedMeal(m.id); renderList();
              undoToast('Obrok izbrisan', () => { store.restore(snap); renderList(); ctx.rerender(); });
            } },
          ]), 'food-pick__more'));
      };
      const savedMeals = (q = '') => (onPick ? [] : store.listSavedMeals().filter((m) => store.normalizeName(m.name).includes(store.normalizeName(q))));

      // Izdelki vseh proizvajalcev: samo na zahtevo (Open Food Facts iskanja med tipkanjem ne dovoli).
      const online = h('div', { class: 'food-list' });
      let onlineFor = null;
      const searchOnline = async (q) => {
        onlineFor = q;
        online.replaceChildren(h('p', { class: 'picker-hint', role: 'status' }, 'Iščem izdelke …'));
        let nodes;
        try {
          const found = await searchProducts(q, { signal: closing.signal });
          nodes = found.length
            ? [h('h3', { class: 'settings-title' }, 'Izdelki'), ...found.map((p) => row({ ...p, base: 'g100', builtin: true }, {
                onclick: () => {
                  const mine = store.foodByBarcode(p.barcode);
                  if (mine) pick(mine);
                  else openFoodForm({ product: { ...p, found: true }, onSaved: (food) => { renderList(); pick(food); } });
                },
              }))]
            : [h('p', { class: 'picker-hint' }, `Izdelka "${q}" v Open Food Facts ni. Poskusi z manj besedami ali znamko.`)];
        } catch (e) {
          nodes = [h('p', { class: 'picker-hint' }, SEARCH_TEXT[e.code] || SEARCH_TEXT.server), onlineBtn(q)];
        }
        if (onlineFor === q) online.replaceChildren(...nodes);
      };
      const onlineBtn = (q) => h('button', { class: 'btn btn--soft btn--block', type: 'button', style: { marginTop: '12px' }, onclick: () => searchOnline(q) },
        iconEl('search', 18), 'Išči izdelke na spletu');

      const renderList = () => {
        list.innerHTML = '';
        const q = input.value.trim();
        tabs.hidden = !!q;
        if (q) {
          const found = store.searchFoods(q), meals = savedMeals(q);
          if (!found.length && !meals.length) list.append(h('p', { class: 'picker-hint' }, `Na telefonu za "${q}" ni zadetkov.`));
          for (const m of meals) list.append(savedRow(m));
          for (const f of found) list.append(row(f));
          if (onlineFor !== q) { onlineFor = null; online.replaceChildren(onlineBtn(q)); }
          list.append(online);
        } else if (tab === 'recent') {
          const rec = store.recentFoods();
          if (!rec.length) list.append(h('p', { class: 'picker-hint' }, 'Tu se bo pokazala hrana, ki jo vpišeš. Z enim dotikom na + jo dodaš z isto količino kot zadnjič.'));
          for (const r of rec) list.append(row(r.food, { last: r.last }));
        } else if (tab === 'mine') {
          const meals = savedMeals();
          if (!onPick) {
            list.append(h('h3', { class: 'settings-title' }, 'Moji obroki'));
            for (const m of meals) list.append(savedRow(m));
            list.append(h('button', {
              class: 'btn btn--dashed btn--block', type: 'button', style: { margin: '12px 0 20px' },
              onclick: () => openSavedMeal({ ctx, day, onSaved: renderList }),
            }, iconEl('plus', 18), 'Ustvari svoj obrok'), h('h3', { class: 'settings-title' }, 'Moja hrana'));
          }
          const mine = store.listCustomFoods();
          if (!mine.length) list.append(h('p', { class: 'picker-hint' }, 'Tu bodo živila, ki jih ustvariš sama, npr. izdelki iz trgovine s podatki z embalaže.'));
          for (const f of mine) {
            list.append(row(f, { more: iconButton('more', `Več: ${f.name}`, () => actionSheet(f.name, [
              { label: 'Uredi', icon: 'note', onSelect: () => openFoodForm({ food: f, onSaved: () => { renderList(); ctx.rerender(); } }) },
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
      input.addEventListener('keydown', (e) => {
        const q = input.value.trim();
        if (e.key === 'Enter' && q) { input.blur(); if (onlineFor !== q) searchOnline(q); }
      });
      renderTabs();
      renderList();
      return h('div', { class: 'picker' }, status, input, onPick ? scanBtn : h('div', { class: 'btn-row' }, photoBtn, scanBtn), photoInput, tabs, list);
    },
  });
}

// ---------- količina ----------

/**
 * Okno za količino. Nov vnos: { food, day, meal, onDone(entry) }.
 * Popravek: { entry, day, meal, onDone() } (živilo je lahko že izbrisano).
 * Z onPick(item) gre količina klicatelju namesto v dnevnik.
 */
function openAmount({ food = null, entry = null, day, meal, onDone, onPick = null }) {
  food = food || (entry && store.getFood(entry.foodId));
  const last = food ? store.lastFoodEntry(food.id) : null;
  const units = food ? store.foodUnits(food) : [];
  if (entry && !units.includes(entry.unit)) units.push(entry.unit); // enota, ki je živilo nima več
  const unitLabel = (food && food.unit && food.unit.label) || (entry && entry.unitLabel) || 'kos';
  const unitGrams = (food && food.unit && food.unit.grams) || (entry && entry.unitGrams) || null;

  let unit, qty;
  if (entry) { unit = entry.unit; qty = entry.qty; }
  else if (last && units.includes(last.unit)) { unit = last.unit; qty = last.qty; }
  else { unit = food.base === 'unit' ? 'unit' : 'g'; qty = unit === 'g' ? 100 : 1; }
  let mealId = meal;

  const perFor = (u) => (food && store.foodPer(food, u)) || (entry && u === entry.unit ? entry.per : null);
  const name = food ? food.name : entry.name;

  openSheet({
    title: name,
    body: (close) => {
      const input = h('input', { class: 'amount__input tabular', type: 'text', inputmode: 'decimal', autocomplete: 'off', 'aria-label': 'Količina' });
      const unitEl = h('span', { class: 'amount__unit' });
      const unitSeg = h('div', { class: 'segmented' });
      const quick = h('div', { class: 'chips' });
      const tiles = h('div', { class: 'nut-tiles' });
      const dayMeals = onPick ? [] : store.mealsOn(day);
      const mealSeg = h('div', { class: 'chips chips--scroll', hidden: dayMeals.length < 2 });
      const submit = h('button', { class: 'btn btn--primary btn--block', type: 'button' });

      const read = () => parseNum(input.value);
      const setQty = (v) => { qty = Math.round(v * 100) / 100; input.value = inputNum(qty); update(); };

      const update = () => {
        const q = read();
        unitEl.textContent = unit === 'g' ? 'g' : unitLabel;
        const per = perFor(unit);
        const tot = per && q > 0 ? { kcal: per.kcal * q, protein: per.protein * q, carbs: per.carbs * q, fat: per.fat * q } : null;
        paintTiles(tiles, tot, 1);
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
        if (unit === 'g') setQty(Math.max(5, (dir > 0 ? Math.floor(q / 10) + 1 : Math.ceil(q / 10) - 1) * 10));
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
        const e = onPick ? store.foodItem(food, q, unit) : store.addFoodEntry({ date: day, meal: mealId, foodId: food.id, qty: q, unit });
        if (!e) { toast('Ni bilo mogoče dodati'); return; }
        close();
        if (onPick) onPick(e);
        toast(`Dodano: ${food.name}, ${qtyText(e)}`);
        onDone && onDone(e);
      });

      const per100 = food
        ? `na ${food.base === 'unit' ? `1 ${unitLabel}` : '100 g'}: ${fmt(Math.round(food.kcal), 0)} kcal · B ${fmt(food.protein, 1)} g · OH ${fmt(food.carbs, 1)} g · M ${fmt(food.fat, 1)} g`
        : entry.foodId ? 'Živila ni več na seznamu; vrednosti so iz vnosa.' : 'Ocena s slike.';

      const lastRef = last && !entry && units.includes(last.unit)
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

/** Ploščice kcal, B, OH, M; tot null pokaže črtice. */
function paintTiles(el, tot, digits = 0) {
  const tile = (key, label, unit, hi) => h('div', { class: `nut-tile${hi ? ' is-hi' : ''}` },
    h('strong', { class: 'tabular' }, tot ? fmt(key === 'kcal' ? Math.round(tot.kcal) : tot[key], key === 'kcal' ? 0 : digits) : '—', tot && unit ? h('small', null, unit) : null),
    h('span', null, label));
  el.replaceChildren(tile('kcal', 'kcal', '', true), tile('protein', 'beljak.', 'g'), tile('carbs', 'OH', 'g'), tile('fat', 'maščobe', 'g'));
}

/**
 * Seznam živil s popravljivimi količinami in skupnim seštevkom (moj obrok, ocena s slike).
 * items so kot store.foodItem. Vrne { el, tiles, items(), total(), add(item) }.
 */
function itemEditor(initial, onChange) {
  let items = initial.map((x) => ({ ...x }));
  const tiles = h('div', { class: 'nut-tiles' });
  const el = h('div', null);
  const valid = () => items.filter((x) => x.qty > 0);
  const total = () => {
    const t = { grams: 0, kcal: 0, protein: 0, carbs: 0, fat: 0 };
    for (const x of valid()) {
      const v = store.entryTotals(x);
      for (const k of Object.keys(v)) t[k] += v[k];
      t.grams += x.unit === 'g' ? x.qty : x.qty * (x.unitGrams || 0);
    }
    return t;
  };
  const update = () => { paintTiles(tiles, total()); onChange(valid()); };
  const render = () => {
    el.replaceChildren(...items.map((x) => {
      const sub = h('span', { class: 'food-row__sub tabular' });
      const unit = x.unit === 'unit' ? `${x.unitLabel || 'kos'}${x.unitGrams ? ` (${fmt(x.unitGrams, 0)} g)` : ''} · ` : '';
      const paint = () => { sub.textContent = `${unit}${fmt(Math.round(store.entryTotals(x).kcal), 0)} kcal`; };
      const qty = h('input', { class: 'field field--num', type: 'text', inputmode: 'decimal', autocomplete: 'off', value: inputNum(x.qty), 'aria-label': `${x.name}, količina` });
      qty.addEventListener('input', () => { x.qty = Math.max(0, parseNum(qty.value) || 0); paint(); update(); });
      paint();
      return h('div', { class: 'item-row' },
        h('span', { class: 'food-row__main' }, h('span', { class: 'food-row__name' }, x.name), sub),
        h('span', { class: 'form-field__wrap' }, qty, h('span', { class: 'form-field__unit' }, x.unit === 'g' ? 'g' : '×')),
        iconButton('close', `Odstrani ${x.name}`, () => { items = items.filter((y) => y !== x); render(); }));
    }));
    update();
  };
  render();
  return { el, tiles, total, items: valid, add: (x) => { items.push({ ...x }); render(); } };
}

// ---------- moji obroki ----------

/**
 * Moj obrok. Z onAdd(items) se doda v dnevnik; tu popravljene količine veljajo samo za ta dan.
 * Sicer ga ustvari ali uredi (saved) in po shranjevanju pokliče onSaved(obrok).
 */
function openSavedMeal({ ctx, day, saved = null, items = [], onAdd = null, onSaved = null }) {
  openSheet({
    title: onAdd ? saved.name : saved ? 'Uredi obrok' : 'Nov obrok',
    tall: true,
    body: (close) => {
      const name = h('input', { class: 'field', type: 'text', autocomplete: 'off', placeholder: 'npr. Jajca zajtrk', value: saved ? saved.name : '', enterkeyhint: 'done' });
      const done = h('button', { class: 'btn btn--primary btn--block', type: 'button' }, onAdd ? 'Dodaj' : 'Shrani');
      const list = itemEditor(saved ? saved.items : items, (valid) => { done.disabled = !valid.length; });
      done.addEventListener('click', () => {
        if (onAdd) { close(); onAdd(list.items()); return; }
        if (!name.value.trim()) { toast('Vpiši ime'); name.focus(); return; }
        const m = store.saveSavedMeal({ id: saved && saved.id, name: name.value, items: list.items() });
        if (!m) { toast('Ni bilo mogoče shraniti'); return; }
        close();
        onSaved(m);
      });
      return h('div', { class: 'stack' },
        onAdd ? null : h('label', { class: 'form-field' }, h('span', { class: 'form-field__label' }, 'Ime'), name),
        list.tiles, list.el,
        h('button', { class: 'btn btn--dashed btn--block', type: 'button', onclick: () => openPicker(ctx, day, null, { onPick: list.add }) }, iconEl('plus', 18), 'Dodaj živilo'),
        done);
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

const SEARCH_TEXT = {
  offline: 'Ni povezave z Open Food Facts. Preveri internet.',
  timeout: 'Open Food Facts ne odgovarja. Poskusi znova.',
  server: 'Open Food Facts ima težave. Poskusi znova.',
  limit: 'Preveč iskanj naenkrat. Počakaj minuto.',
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

// ---------- ocena s slike ----------

const PHOTO_TEXT = {
  photo: 'Te slike ni mogoče odpreti. Poskusi z drugo.',
  offline: 'Povezava se je prekinila. Preveri internet in poskusi znova.',
  timeout: 'Ocena traja predolgo. Poskusi znova.',
  key: 'Ključ ni veljaven. Vpiši drugega.',
  credit: 'Na računu za API ni dobroimetja ali je dosežena omejitev porabe.',
  limit: 'Preveč ocen naenkrat ali dosežena omejitev porabe. Počakaj minuto.',
  server: 'Storitev ima težave. Poskusi znova.',
  model: 'Tega modela ni. Preveri ime v js/meal-ai.js.',
  request: 'Ocena ni uspela. Poskusi z drugo sliko.',
  refusal: 'Te slike ni mogoče oceniti. Poskusi z drugo.',
  nofood: 'Na sliki ni videti hrane. Poskusi z drugo sliko ali dodaj opis.',
};

/**
 * Slika obroka: neobvezen opis, ocena, popravek (grami ali beseda), dodaj. V dnevnik gre
 * en vnos (1 porcija); slika in ocena se drugje ne shranita.
 */
function openPhoto({ file, day, meal, onDone }) {
  const abort = new AbortController();
  openSheet({
    title: 'Slikaj obrok',
    tall: true,
    onClose: () => abort.abort(),
    body: (close) => {
      const img = h('img', { class: 'photo-view', alt: 'Slika obroka', hidden: true });
      const info = h('p', { class: 'hint scan-info', role: 'status', 'aria-live': 'polite' });
      const hint = h('input', { class: 'field', type: 'text', autocomplete: 'off', maxlength: 300, placeholder: 'npr. 200 g surovega piščanca, žlica olja', enterkeyhint: 'done' });
      const go = h('button', { class: 'btn btn--primary btn--block', type: 'button', disabled: true }, 'Oceni');
      const keyBtn = h('button', { class: 'btn btn--ghost btn--block', type: 'button', hidden: true, onclick: () => openAiKey(() => { keyBtn.hidden = true; info.textContent = ''; }) }, 'Vpiši ključ');
      const box = h('div', { class: 'stack' });
      let photo = null;

      const failed = (e) => {
        if (abort.signal.aborted) return;
        info.textContent = PHOTO_TEXT[e.code] || PHOTO_TEXT.server;
        keyBtn.hidden = e.code !== 'key';
      };

      const run = async () => {
        if (!photo || go.disabled) return;
        go.disabled = true; hint.disabled = true; keyBtn.hidden = true;
        hint.blur();
        info.textContent = 'Ocenjujem obrok …';
        try {
          const result = await estimateMeal({ photo, hint: hint.value, key: store.getAiKey(), signal: abort.signal });
          if (!abort.signal.aborted) showResult(result);
        } catch (e) {
          failed(e);
          go.disabled = false; hint.disabled = false;
          go.textContent = 'Poskusi znova';
        }
      };
      go.addEventListener('click', run);
      hint.addEventListener('keydown', (e) => { if (e.key === 'Enter') run(); });

      const toItems = (result) => result.items.map((i) => ({
        foodId: '', name: i.name, qty: i.grams, unit: 'g',
        per: { kcal: i.kcal / i.grams, protein: i.protein / i.grams, carbs: i.carbs / i.grams, fat: i.fat / i.grams },
      }));

      const showResult = (result) => {
        const name = h('input', { class: 'field', type: 'text', autocomplete: 'off', value: result.name });
        const add = h('button', { class: 'btn btn--primary btn--block', type: 'button' }, 'Dodaj');
        const list = itemEditor(toItems(result), (valid) => { add.disabled = !valid.length; });
        add.addEventListener('click', () => {
          const n = name.value.trim();
          if (!n) { toast('Vpiši ime'); name.focus(); return; }
          const t = list.total();
          const r = (v) => Math.round(v * 10) / 10;
          // Enkraten vnos: ocena ne gre med živila.
          const [e] = store.addFoodItems(day, meal, [{
            foodId: '', name: n, qty: 1, unit: 'unit', unitLabel: 'porcija', unitGrams: r(t.grams),
            per: { kcal: r(t.kcal), protein: r(t.protein), carbs: r(t.carbs), fat: r(t.fat) },
          }]);
          if (!e) { toast('Ni bilo mogoče dodati'); return; }
          close();
          toast(`Dodano: ${n}`);
          onDone(e);
        });

        // Popravek z besedo: nova ocena iste slike, ki upošteva že popravljene grame.
        const fix = h('input', { class: 'field', type: 'text', autocomplete: 'off', maxlength: 300, placeholder: 'npr. to je kuskus, ne riž', 'aria-label': 'Popravek ocene', enterkeyhint: 'done' });
        const fixBtn = h('button', { class: 'btn btn--ghost', type: 'button' }, 'Popravi');
        const refine = async () => {
          if (!fix.value.trim() || fixBtn.disabled) { fix.focus(); return; }
          fix.blur();
          fixBtn.disabled = true; add.disabled = true; list.el.inert = true;
          info.textContent = 'Popravljam oceno …';
          try {
            const next = await estimateMeal({ photo, hint: hint.value, correction: fix.value, previous: list.items(), key: store.getAiKey(), signal: abort.signal });
            if (abort.signal.aborted) return;
            info.textContent = '';
            showResult({ ...next, name: name.value.trim() && name.value !== result.name ? name.value : next.name, usd: next.usd == null || result.usd == null ? null : next.usd + result.usd });
          } catch (e) {
            failed(e);
            fixBtn.disabled = false; add.disabled = !list.items().length; list.el.inert = false;
          }
        };
        fixBtn.addEventListener('click', refine);
        fix.addEventListener('keydown', (e) => { if (e.key === 'Enter') refine(); });

        info.textContent = '';
        box.replaceChildren(img, list.tiles,
          h('p', { class: 'hint' }, `Ocena, ne meritev. ${result.note}`),
          list.el,
          h('div', { class: 'form-field' }, h('span', { class: 'form-field__label' }, 'Kaj ni prav?'), h('span', { class: 'scan-manual' }, fix, fixBtn)),
          info, keyBtn,
          h('label', { class: 'form-field' }, h('span', { class: 'form-field__label' }, 'Ime'), name),
          add,
          result.usd == null ? '' : h('p', { class: 'fineprint' }, `${result.provider === 'gemini' ? 'Cena te ocene (brezplačni paket: 0)' : 'Cena te ocene'}: ${fmt(result.usd * 100, 1)} centa (USD)`));
        box.parentElement.scrollTop = 0;
      };

      shrinkPhoto(file).then((p) => {
        photo = p; img.src = p; img.hidden = false; go.disabled = false;
      }, failed);

      box.append(img,
        h('label', { class: 'form-field' }, h('span', { class: 'form-field__label' }, 'Opis (neobvezno, ocena je natančnejša)'), hint),
        info, go, keyBtn);
      return box;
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
  let needAll = !!product;
  const closing = new AbortController();
  openSheet({
    onClose: () => closing.abort(),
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
        // Pri izdelku s kodo in deklaraciji mora biti vpisano vse; 0 je v redu, prazno ne.
        if (needAll) {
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

      // Deklaracija: model prepiše vrednosti v polja, uporabnik jih preveri in shrani.
      const labelInput = h('input', { type: 'file', accept: 'image/*', hidden: true });
      const labelText = h('p', { class: 'hint scan-info', role: 'status', 'aria-live': 'polite' });
      const labelBtn = h('button', {
        class: 'btn btn--soft btn--block', type: 'button',
        onclick: () => { if (store.getAiKey()) labelInput.click(); else openAiKey(); },
      }, iconEl('camera', 20), 'Slikaj deklaracijo');
      labelInput.addEventListener('change', async () => {
        const file = labelInput.files && labelInput.files[0];
        labelInput.value = '';
        if (!file || labelBtn.disabled) return;
        labelBtn.disabled = true;
        labelText.textContent = 'Berem deklaracijo …';
        try {
          const r = await readLabel({ file, key: store.getAiKey(), signal: closing.signal });
          if (closing.signal.aborted) return;
          const newBase = r.base !== base; // vrednosti na 100 g ne smejo ostati ob vrednostih na kos
          base = r.base; renderSeg(); needAll = true;
          if (!nameInput.value.trim()) nameInput.value = r.name;
          if (brandInput && !brandInput.value.trim()) brandInput.value = r.brand;
          for (const [f, v] of [[kcal, r.kcal], [protein, r.protein], [carbs, r.carbs], [fat, r.fat], [grams, r.servingGrams]]) {
            if (v == null) { if (newBase) f.input.value = ''; continue; }
            f.input.value = inputNum(v);
            f.input.dispatchEvent(new Event('input'));
          }
          labelText.textContent = [r.protein, r.carbs, r.fat].includes(null) ? 'Vsega ni bilo mogoče prebrati. Dopolni prazna polja.' : looksWrong(r) && base === 'g100' ? 'Vrednosti so videti napačne. Preveri jih.' : 'Prebrano. Primerjaj z embalažo.';
        } catch (e) {
          if (closing.signal.aborted) return;
          if (e.code === 'key') openAiKey();
          labelText.textContent = e.code === 'nofood' ? 'Tabele s hranilnimi vrednostmi ni videti. Slikaj jo od blizu.' : PHOTO_TEXT[e.code] || PHOTO_TEXT.server;
        } finally {
          labelBtn.disabled = false;
        }
      });

      if (!init) setTimeout(() => (nameInput.value ? kcal.input : nameInput).focus(), 300);
      return h('div', { class: 'stack' },
        h('p', { class: 'sheet__text' }, product ? productNotice(product) : 'Prepiši s hrbtne strani embalaže.'),
        food ? null : [labelBtn, labelInput, labelText],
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
