// Entsperren per Fingerabdruck: Ein Passkey (WebAuthn) liefert über die PRF-Erweiterung nach erfolgreicher
// Prüfung ein Geheimnis. Nur damit lässt sich der verpackte Datenschlüssel öffnen. Kein Server beteiligt.
const rnd = (n) => crypto.getRandomValues(new Uint8Array(n));
const unsupported = () => new Error('Dieses Gerät oder dieser Browser unterstützt das Entsperren per Fingerabdruck leider nicht. Dein Passwort funktioniert weiter.');
const readable = (e) => (e?.name === 'NotAllowedError' ? new Error('Fingerabdruck abgebrochen oder nicht erkannt.') : e?.name === 'NotSupportedError' ? unsupported() : e);

export async function available() {
  try { return !!(await globalThis.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable()); } catch { return false; }
}
/** Fragt den Fingerabdruck ab und gibt das 32-Byte-Geheimnis zurück. */
export async function secret(id, salt) {
  try {
    const c = await navigator.credentials.get({ publicKey: { challenge: rnd(32), allowCredentials: [{ type: 'public-key', id }], userVerification: 'required', timeout: 60_000, extensions: { prf: { eval: { first: salt } } } } });
    const s = c.getClientExtensionResults().prf?.results?.first;
    if (!s) throw unsupported();
    return new Uint8Array(s);
  } catch (e) { throw readable(e); }
}
export async function register() {
  const salt = rnd(32);
  let c;
  try {
    c = await navigator.credentials.create({ publicKey: {
      challenge: rnd(32), rp: { name: 'Finanztool' }, user: { id: rnd(16), name: 'Finanztool', displayName: 'Finanztool' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'required', userVerification: 'required' },
      timeout: 60_000, extensions: { prf: { eval: { first: salt } } } } });
  } catch (e) { throw readable(e); }
  const id = new Uint8Array(c.rawId), prf = c.getClientExtensionResults().prf;
  try {
    if (!prf?.enabled) throw unsupported();
    return { id, salt, secret: prf.results?.first ? new Uint8Array(prf.results.first) : await secret(id, salt) };
  } catch (e) { forget(id); throw e; }
}
/** Bittet den Passwortmanager, den nicht mehr gebrauchten Passkey zu entfernen (wo unterstützt). */
export function forget(id) {
  const s = btoa(String.fromCharCode(...id)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  try { globalThis.PublicKeyCredential?.signalUnknownCredential?.({ rpId: location.hostname, credentialId: s })?.catch(() => {}); } catch { /* freiwillig */ }
}
