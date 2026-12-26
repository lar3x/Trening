// Samodejna kopija na Google Drive. Aplikacija nima strežnika, zato datoteko sprejme
// majhna skripta (Google Apps Script), ki jo ima vsak v svojem Google računu. Njen naslov
// je skrivnost kot ključ: v store.getDriveUrl, nikoli v kodi in ne v varnostni kopiji.
import * as store from './store.js';

/** Skripta za script.google.com: vsako kopijo doda v mapo "Trening kopije". Nikoli nič ne prepiše. */
export const DRIVE_SCRIPT = `function doPost(e) {
  var name = String(e.parameter.name);
  if (!/^trening-kopija-\\d{4}-\\d{2}-\\d{2}\\.json$/.test(name)) return ContentService.createTextOutput('napaka');
  var folders = DriveApp.getFoldersByName('Trening kopije'), folder = null;
  while (!folder && folders.hasNext()) { var f = folders.next(); if (!f.isTrashed()) folder = f; }
  if (!folder) folder = DriveApp.createFolder('Trening kopije');
  folder.createFile(name, e.postData.contents, 'application/json');
  return ContentService.createTextOutput('shranjeno');
}
`;

export function isDriveUrl(url) { return /^https:\/\/script\.google\.com\/macros\/s\/[\w-]{20,}\/exec$/.test(url); }

const TIMEOUT_MS = 60000;

/** Pošlje kopijo. Vrne true šele, ko skripta potrdi, da je shranjena. */
export async function uploadBackup(url = store.getDriveUrl()) {
  if (!isDriveUrl(url) || navigator.onLine === false || store.unreadableData()) return false;
  const day = store.todayIso();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    // text/plain: brez predhodnega vprašanja (preflight), na katerega Apps Script ne odgovori.
    const res = await fetch(`${url}?name=${store.backupName()}`, {
      method: 'POST', body: store.exportJson(), signal: ctl.signal,
      headers: { 'content-type': 'text/plain;charset=utf-8' }, credentials: 'omit', referrerPolicy: 'no-referrer',
    });
    if (!res.ok || (await res.text()).trim() !== 'shranjeno') return false;
    store.markDriveDone(day);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

let running = false;
/** Vsak ponedeljek ob odprtju aplikacije; če je takrat ne odpreš ali ne uspe, ob naslednjem odprtju. */
export async function autoBackup() {
  if (running || !store.getDriveUrl() || !store.driveBackupDue() || !store.hasData()) return;
  running = true;
  try { await uploadBackup(); } finally { running = false; }
}
