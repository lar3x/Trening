// Tedenska povprečja (ponedeljek–nedelja) za tedenski pregled: teža, kalorije, beljakovine.
import * as store from './store.js';
import { h, openSheet, fmt, fmtDayShort } from './ui.js';

const SHOWN = 8;

export function openWeeklyAverages() {
  openSheet({
    title: 'Tedenska povprečja',
    tall: true,
    body: () => {
      const weeks = store.weeklyAverages();
      if (!weeks.length) return h('p', { class: 'sheet__text' }, 'Povprečja se pokažejo po prvem tehtanju ali prvem celem dnevu prehrane.');
      const thisWeek = store.weekStart(store.todayIso());
      const list = h('div', { class: 'stack' });
      const stat = (value, unit, label) => h('div', { class: 'cal-stat' },
        h('b', { class: 'tabular' }, value, value === '—' ? null : h('small', null, ` ${unit}`)), h('span', null, label));
      const render = (n) => {
        list.replaceChildren(...weeks.slice(0, n).map((w, i) => {
          // Razlika v teži samo do tedna tik pred tem.
          const prev = weeks[i + 1] && weeks[i + 1].from === store.shiftDay(w.from, -7) ? weeks[i + 1] : null;
          const diff = prev && prev.kg != null && w.kg != null ? w.kg - prev.kg : null;
          const change = diff == null ? '' : Math.abs(diff) < 0.05 ? ' · enako' : ` · ${diff > 0 ? '+' : '−'}${fmt(Math.abs(diff), 1)}`;
          return h('section', null,
            h('h3', { class: 'settings-title' }, w.from === thisWeek ? 'Ta teden' : `${fmtDayShort(w.from)} – ${fmtDayShort(w.to)}`),
            h('div', { class: 'cal-stats' },
              stat(fmt(w.kg, 1), 'kg', `teža${change}`),
              stat(w.kcal == null ? '—' : fmt(Math.round(w.kcal), 0), 'kcal', w.foodDays ? `na dan · ${w.foodDays} d` : 'na dan'),
              stat(w.protein == null ? '—' : fmt(Math.round(w.protein), 0), 'g', 'beljakovine')));
        }));
        if (weeks.length > n) list.append(h('button', { class: 'list-more', type: 'button', onclick: () => render(weeks.length) }, `Pokaži vse (${weeks.length})`));
      };
      render(SHOWN);
      return h('div', { class: 'stack' },
        h('p', { class: 'hint' }, 'Ponedeljek–nedelja. Hrana šteje samo dneve z vnosi, današnji dan še ne.'), list);
    },
  });
}
