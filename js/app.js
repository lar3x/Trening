// Zagon: barva, usmerjanje po #/poti, spodnja vrstica, service worker.
// Nov zaslon = nova datoteka v js/screens/ + ena vrstica v SCREENS.
import { applyAccent } from './theme.js';
import { icon } from './icons.js';
import { h, closeAllSheets, openSheet, confirmSheet, fmtDate } from './ui.js';
import * as store from './store.js';
import { exportBackup, saveFile } from './settings.js';
import { autoBackup } from './drive.js';
import { screen as training } from './screens/training.js';
import { screen as cardio } from './screens/cardio.js';
import { screen as nutrition } from './screens/nutrition.js';
import { screen as body } from './screens/body.js';
import { screen as progress } from './screens/progress.js';

const SCREENS = [training, cardio, nutrition, body, progress];

const screenEl = document.getElementById('screen');
const tabbar = document.getElementById('tabbar');
let cleanup = null;
let current = null;

function parse() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  const s = SCREENS.find((x) => x.id === parts[0]) || SCREENS[0];
  return { s, params: parts.slice(1), key: parts.join('/') };
}

let renderedDay = null;

function render({ keepScroll = false, scrollTo = null } = {}) {
  renderedDay = store.todayIso();
  const { s, params, key } = parse();
  const top = keepScroll ? screenEl.scrollTop : 0;
  if (cleanup) { cleanup(); cleanup = null; }
  screenEl.innerHTML = '';
  screenEl.dataset.screen = s.id;
  const ctx = { rerender: (opts = {}) => render({ keepScroll: true, ...opts }) };
  const result = s.render(screenEl, ctx, params);
  if (typeof result === 'function') cleanup = result;
  screenEl.scrollTop = top;
  if (scrollTo) { const el = screenEl.querySelector(scrollTo); if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
  if (current !== key) {
    current = key;
    for (const b of tabbar.children) {
      const on = b.dataset.id === s.id;
      b.classList.toggle('is-active', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    }
  }
}

function buildTabbar() {
  for (const s of SCREENS) {
    tabbar.append(h('a', {
      class: 'tab', href: `#/${s.id}`, dataset: { id: s.id }, 'aria-label': s.label,
      html: `${icon(s.icon, 26)}<span class="tab__label">${s.label}</span>`,
    }));
  }
}

applyAccent();
buildTabbar();
if (!location.hash) history.replaceState(null, '', '#/trening');
// Brez povečave z dvema prstoma: Safari meta user-scalable=no ne upošteva vedno, kretnje pa se dajo ustaviti.
for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
  document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
}
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });

// Android ob dolgem pritisku na povezavo pokaže svoj meni (kopiraj naslov …); v aplikaciji nima smisla.
document.addEventListener('contextmenu', (e) => { if (!e.target.closest('input, textarea')) e.preventDefault(); });

// Nastavitve (npr. višina) javijo spremembo, ki vpliva na prikaz.
window.addEventListener('app:rerender', () => render({ keepScroll: true }));
window.addEventListener('hashchange', (e) => {
  // Podzasloni (npr. statistika vaje) vedo, kam vodi "nazaj".
  document.body.dataset.prev = new URL(e.oldURL).hash;
  closeAllSheets();
  render();
});
render();

// Ob vrnitvi v aplikacijo na nov dan: vnos bi sicer šel na včerajšnjega. Isti dan se ne izriše
// znova, ker bi to pobrisalo izbrani datum in še neshranjen vnos.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || renderedDay === store.todayIso()) return;
  closeAllSheets();
  render({ keepScroll: true });
});

// Opomnik za varnostno kopijo: na 30 dni, ob zagonu, nikoli sredi treninga.
function backupReminder() {
  if (store.getDraft() || !store.backupReminderDue()) return;
  const last = store.lastBackupDay();
  openSheet({
    title: 'Čas za varnostno kopijo',
    onClose: () => { if (store.backupReminderDue()) store.snoozeBackupReminder(); },
    body: (close) => h('div', { class: 'stack' },
      h('p', { class: 'sheet__text' }, `Podatki so samo na tem telefonu. ${last ? `Zadnja kopija je bila ${fmtDate(last)}.` : 'Kopije še ni.'} Shrani jo na Drive, v Datoteke ali pošlji po e-pošti.`),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn btn--ghost', type: 'button', onclick: () => { store.snoozeBackupReminder(); close(); } }, 'Kasneje'),
        h('button', { class: 'btn btn--primary', type: 'button', onclick: async () => { if (await exportBackup()) close(); } }, 'Izvozi zdaj'))),
  });
}
setTimeout(() => { backupReminder(); autoBackup(); }, 800);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') autoBackup(); });

// Podatkov ni bilo mogoče prebrati: nič se ne shrani, dokler jih ne izvoziš ali zavržeš.
let unreadableOpen = false;
function warnUnreadable() {
  if (unreadableOpen) return;
  unreadableOpen = true;
  openSheet({
    title: 'Podatkov ni mogoče prebrati',
    sticky: true,
    onClose: () => { unreadableOpen = false; },
    body: (close) => h('div', { class: 'stack' },
      h('p', { class: 'sheet__text' }, 'Zapis na telefonu je poškodovan. Najprej ga shrani kot datoteko, potem v nastavitvah uvozi zadnjo kopijo. Dokler ne izbereš, se nič ne prepiše in nič novega ne shrani.'),
      h('button', { class: 'btn btn--primary btn--block', type: 'button', onclick: () => saveFile('trening-poskodovano.json', store.unreadableData()) }, 'Shrani datoteko'),
      h('button', { class: 'btn btn--danger-ghost btn--block', type: 'button', onclick: async () => {
        if (!(await confirmSheet({ title: 'Zavržem podatke?', message: 'Poškodovan zapis se izbriše. Tega ni mogoče razveljaviti.', confirmLabel: 'Zavrzi', danger: true }))) return;
        store.discardUnreadable(); close();
      } }, 'Zavrzi in začni na novo')),
  });
}
if (store.unreadableData()) warnUnreadable();

// Shranjevanje ni uspelo (poln pomnilnik, zasebni način): glasno, ne samo v konzolo.
let saveWarningOpen = false;
store.onSaveError(() => {
  if (store.unreadableData()) { warnUnreadable(); return; }
  if (saveWarningOpen) return;
  saveWarningOpen = true;
  openSheet({
    title: 'Shranjevanje ni uspelo',
    sticky: true,
    onClose: () => { saveWarningOpen = false; },
    body: (close) => h('div', { class: 'stack' },
      h('p', { class: 'sheet__text' }, 'Zadnja sprememba ni shranjena na telefon in se ob zaprtju aplikacije izgubi. Najverjetneje je pomnilnik brskalnika poln ali pa je odprta v zasebnem načinu. Takoj izvozi kopijo.'),
      h('button', { class: 'btn btn--primary btn--block', type: 'button', onclick: async () => { if (await exportBackup()) close(); } }, 'Izvozi kopijo')),
  });
});

// Brskalnik naj podatkov ne briše sam, ko mu zmanjka prostora ali aplikacije dolgo ne odpreš.
if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persisted().then((p) => p || navigator.storage.persist()).catch(() => {});
}

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
