// Speichert ausschließlich den verschlüsselten Datensatz in IndexedDB.
let dbp;
const db = () => (dbp ??= new Promise((res, rej) => {
  const r = indexedDB.open('finanztool', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('tresor');
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
}).catch((e) => { dbp = undefined; throw e; }));

export class Conflict extends Error { constructor() { super('Die Daten wurden in einem anderen Fenster geändert. Bitte neu entsperren.'); } }

/** Angaben zum Fingerabdruck. Bleiben auf diesem Gerät und sind nie Teil eines Backups. */
export const loadBio = () => read('fingerabdruck');
export async function saveBio(value) {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction('tresor', 'readwrite'), s = tx.objectStore('tresor');
    if (value) s.put(value, 'fingerabdruck'); else s.delete('fingerabdruck');
    tx.oncomplete = () => res();
    tx.onabort = tx.onerror = () => rej(tx.error);
  });
}
export const load = () => read('aktuell');
async function read(key) {
  const d = await db();
  return new Promise((res, rej) => {
    const r = d.transaction('tresor').objectStore('tresor').get(key);
    r.onsuccess = () => res(r.result ?? null);
    r.onerror = () => rej(r.error);
  });
}
/** Schreibt nur, wenn seit dem Laden niemand anderes geschrieben hat. rev === null überschreibt bewusst. */
export async function save(envelope, rev) {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction('tresor', 'readwrite', { durability: 'strict' });
    const s = tx.objectStore('tresor');
    const next = crypto.randomUUID();
    let err;
    const g = s.get('aktuell');
    g.onsuccess = () => {
      if (rev !== null && g.result?.rev !== rev) { err = new Conflict(); tx.abort(); return; }
      s.put({ envelope, rev: next }, 'aktuell');
    };
    tx.oncomplete = () => res(next);
    tx.onabort = tx.onerror = () => rej(err ?? tx.error ?? new Error('Speichern fehlgeschlagen.'));
  });
}
export async function wipe() {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction('tresor', 'readwrite');
    tx.objectStore('tresor').clear();
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}
