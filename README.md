# Finanztool (Stufe 1)

Private Offline-App für Vermögen und Verbindlichkeiten. Ohne Server, Konto, Tracking oder Fremdbibliotheken.

- `vorschau.html`: einzelne Datei zum Ausprobieren, zeigt nur die Demo und speichert nichts
- `docs/`: die eigentliche, installierbare Web-App
- `test/`, `tools/`: Tests und Bau der Vorschau

## Starten
- Am Laptop: `npm start`, dann http://localhost:8080 öffnen
- Auf dem Handy: https://andreasschempp.github.io/finanztool/ in Chrome öffnen, Menü > „App installieren“

GitHub Pages liefert den Ordner `docs/` des Zweigs `main` aus (Settings > Pages). **Keine Backups oder Exporte in dieses öffentliche Repository legen.**

Browserdaten gehören zur Internetadresse. Zieht die App um, vorher ein Backup erstellen und an der neuen Adresse wiederherstellen.

## Sicherheit
- AES-256-GCM, Schlüssel aus dem Passwort per PBKDF2-SHA256 (600.000 Runden), neuer Zufallswert bei jedem Speichern
- Gespeichert wird nur der verschlüsselte Datensatz (IndexedDB). Klartext gibt es nur im Arbeitsspeicher, solange die App entsperrt ist
- Die Content Security Policy blockiert Verbindungen des App-Codes (`connect-src 'none'`). Nur der Browser selbst holt App-Updates von der eigenen Adresse
- Nicht geschützt: kompromittiertes Gerät, schädliche Browser-Erweiterungen, übernommenes GitHub-Konto, andere Seiten unter derselben github.io-Adresse, vergessenes Passwort
- Fingerabdruck (freiwillig): Ein Passkey gibt per WebAuthn-PRF ein Geheimnis frei, das den Datenschlüssel entpackt. Der verpackte Schlüssel bleibt auf dem Gerät. Auch die Displaysperre (PIN, Muster) kann den Passkey freigeben
- CSV- und JSON-Export sind unverschlüsselt

## Entwickeln
`npm test` (Rechnen, Verschlüsselung), `npm run vorschau`, danach `npm run e2e` (Browser, braucht Playwright).
Bei jeder Änderung an `docs/` die `VERSION` in `docs/sw.js` erhöhen, sonst erhalten installierte Geräte kein Update.
