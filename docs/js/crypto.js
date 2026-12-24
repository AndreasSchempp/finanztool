// Verschlüsselung mit den eingebauten Browser-Funktionen (Web Crypto), keine Fremdbibliothek.
// Passwort -> PBKDF2-SHA256 -> AES-256-GCM. Der Kopf der Datei ist mit authentifiziert.
const FORMAT = 'finanztool-tresor';
export const ITERATIONS = 600_000;
const enc = new TextEncoder();
const b64 = (u8) => { let s = ''; for (const b of u8) s += String.fromCharCode(b); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export class WrongPassword extends Error { constructor() { super('Passwort falsch oder Datei beschädigt.'); } }

async function derive(password, salt, iter) {
  const raw = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const aad = (h) => enc.encode(JSON.stringify([h.format, h.v, h.kdf, h.iter, h.salt]));

/** Neuer Schlüssel mit neuem Zufalls-Salt. Der Schlüssel ist nicht exportierbar. */
export async function newSession(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { key: await derive(password, salt, ITERATIONS), salt: b64(salt), iter: ITERATIONS };
}
export async function seal(session, data) {
  const h = { format: FORMAT, v: 1, kdf: 'PBKDF2-SHA256', iter: session.iter, salt: session.salt };
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(h) }, session.key, enc.encode(JSON.stringify(data)));
  return { ...h, iv: b64(iv), ct: b64(new Uint8Array(ct)) };
}
export function checkEnvelope(e) {
  const ok = e && e.format === FORMAT && e.v === 1 && e.kdf === 'PBKDF2-SHA256' &&
    Number.isInteger(e.iter) && e.iter >= ITERATIONS && e.iter <= 10_000_000 &&
    [e.salt, e.iv, e.ct].every((x) => typeof x === 'string');
  if (!ok) throw new Error('Das ist keine gültige Backup-Datei dieser App.');
  return e;
}
export async function unseal(session, e) {
  let plain;
  try { plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(e.iv), additionalData: aad(e) }, session.key, unb64(e.ct)); }
  catch { throw new WrongPassword(); }
  return JSON.parse(new TextDecoder().decode(plain));
}
export async function open(password, envelope) {
  const e = checkEnvelope(envelope);
  let salt;
  try { salt = unb64(e.salt); } catch { throw new WrongPassword(); }
  const session = { key: await derive(password, salt, e.iter), salt: e.salt, iter: e.iter };
  return { session, data: await unseal(session, e) };
}
