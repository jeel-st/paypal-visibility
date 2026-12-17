# 💍 Die große Tischwette

Live-Rangliste für die Hochzeit: Gäste überweisen per PayPal und schreiben ihre
Tischnummer in den Verwendungszweck. Auf dem Beamer ist der Saal in 3D zu sehen:
Auf jedem Tisch steht eine Kerze, die mit jeder Überweisung wächst und beim ersten
Euro angezündet wird. Der führende Tisch bekommt eine goldene Kerze.

Alle Spielmechaniken sind **offen sichtbar**. Joker, Happy Hour und Underdog-Boost
erscheinen auf der Leinwand. Weichen die Punkte eines Tisches von den überwiesenen
Euro ab, stehen die echten Euro direkt darunter.

## Schnellstart (lokal, ohne PayPal)

```bash
npm install
cp .env.example .env   # ADMIN_TOKEN anpassen
npm start
```

- Leinwand: <http://localhost:3000/> (im Browser auf Vollbild mit F11), helle Variante: <http://localhost:3000/?theme=light>
- Admin: <http://localhost:3000/admin.html>

Testzahlungen kannst du im Admin unter „Testzahlung“ eingeben oder automatisch
erzeugen lassen (20 Zahlungen, alle 2 Sekunden eine):

```bash
npm run simulate -- 20 2
```

Mit `--kofi` kommen die Testzahlungen als Ko-fi-Webhooks an. So lässt sich die
Ko-fi-Anbindung lokal testen, auch ohne Ko-fi-Konto (`KOFI_VERIFICATION_TOKEN`
muss gesetzt sein, ein beliebiger Testwert reicht):

```bash
npm run simulate -- 20 2 --kofi
```

## Funktionen

| Admin-Aktion | Auf der Leinwand |
| --- | --- |
| **Joker** vergeben (auch negativ) | Ansage „Joker vom Brautpaar · +50 für Tisch 3“, Kamera fährt zum Tisch |
| **Happy Hour** (Minuten, Faktor) | Dezente Anzeige mit Countdown oben, Zahlungen zählen x-fach |
| **Underdog-Boost** | Dezente Anzeige oben, der letzte Platz zählt x-fach |
| Rangliste **verdecken / aufdecken** | Saal verschwimmt, beim Aufdecken 3-2-1, dann wachsen die Kerzen vom letzten bis zum ersten Platz |
| **Live beenden** | Tische verschwinden, Siegertreppchen fährt hoch (3 → 2 → 1) mit goldener Kerze und Goldregen, danach Abschluss-Übersicht mit Gesamtbetrag und allen Plätzen |
| **Barzahlung** eintragen (Tisch, Betrag, Name) | Zählt wie eine Spende, mit Animation am Tisch. Im Admin als „Bar“ markiert, mit Summe „davon bar“; bei Tippfehlern löschbar (Ko-fi-Zahlungen nicht) |
| Zahlung **zuordnen** | Zahlungen ohne erkennbare Tischnummer landen unter „Ohne Tischnummer“ |
| **Tische** benennen | z. B. `7: Die Trauzeugen` |

Außerdem automatisch: Bei jeder Zahlung breitet sich ein Lichtring auf dem Tisch
aus und Funken steigen auf. Bei einem Führungswechsel fährt die Kamera zum neuen
Spitzenreiter, mit Ansage. Unten rechts stehen die Top 3 als Text, gut lesbar
auch von weit hinten.

Nach „Live beenden“ zählen für die Wertung nur Zahlungen, die vorher überwiesen
wurden. Später überwiesenes Geld landet trotzdem in der Gesamtsumme. Mit „Live
fortsetzen“ geht es normal weiter.

Happy Hour und Underdog-Boost richten sich nach dem **Zeitpunkt der Überweisung**,
nicht nach dem Eingang beim Server. Verzögert abgerufene PayPal-Zahlungen werden
also fair gewertet.

### Tischnummer-Erkennung

Erkannt werden u. a. `Tisch 7`, `tisch7`, `T7`, `Tisch Nr. 7`, `Table #7`,
`Tisch sieben` oder einfach `7`. Beträge wie `50 €` werden ignoriert. Ist die Angabe
mehrdeutig oder fehlt sie, muss die Zahlung im Admin von Hand zugeordnet werden.

## Ko-fi anbinden (empfohlen)

Gäste zahlen über eure Ko-fi-Seite per PayPal oder Karte. Das Geld geht direkt auf
euer PayPal-Konto, Ko-fi meldet jede Zahlung sofort per Webhook an die App.

1. Auf <https://ko-fi.com> ein Konto anlegen und PayPal als Zahlungsweg verknüpfen.
2. **Tarif auf „Free“ umstellen.** Neue Konten starten mit „Standard“, das kostet 5 %
   auch auf Trinkgelder. Bei „Free“ nimmt Ko-fi auf Trinkgelder nichts, PayPal-Gebühren
   fallen trotzdem an.
3. Den Preis pro „Kaffee“ auf 1 € setzen, dann kann jeder einen beliebigen Betrag geben.
4. Die App muss aus dem Internet erreichbar sein. Für die Hochzeit läuft sie auf dem Server
   (siehe „Auf dem Server“ unten). Zum lokalen Ausprobieren mit echtem Ko-fi geht auch ein
   Cloudflare-Tunnel; dann ist aber auch die Admin-Seite erreichbar, also ein starkes `ADMIN_TOKEN` setzen:
   ```bash
   cloudflared tunnel --url http://localhost:3000
   ```
5. In Ko-fi unter **Settings → API → Webhooks** als URL `https://tischwette.joel-starkov.com/webhooks/kofi`
   eintragen (bzw. die Tunnel-Adresse) und das **Verification Token** übernehmen: auf dem Server
   als `tischwette_kofi_token` in Terraform, lokal als `KOFI_VERIFICATION_TOKEN` in `.env`.
6. In den Ko-fi-Webhook-Einstellungen eine Testzahlung senden.
   Sie sollte im Admin unter „Alle Zahlungen“ mit dem Tag „Ko-fi“ auftauchen. Ohne
   Tischnummer landet sie unter „Ohne Tischnummer“.

Gezählt werden nur Spenden (`Donation`) in EUR. Die Gäste schreiben ihre Tischnummer
in die Nachricht. Auch als privat markierte Nachrichten kommen im Webhook an, prüft
das aber einmal mit einer echten Testzahlung.

Da Ko-fi-Zahlungen auch auf dem PayPal-Konto landen, bleibt die PayPal-Abfrage aus,
sobald Ko-fi eingerichtet ist. Sonst würde jede Zahlung doppelt zählen.

## Auf dem Server

Die App läuft auf dem Hetzner-Server des Portfolios unter `tischwette.joel-starkov.com`
(Cloudflare → Caddy → Node, Port 3100). Eingerichtet wird das per Terraform im Repo
`personalWebsite/infrastructure`, siehe dort im README den Abschnitt „Tischwette“.
Eine neue Version bringt `ssh root@<IP> deploy-tischwette` auf den Server, der Spielstand bleibt dabei erhalten.

Damit entfällt der Tunnel: Ko-fi schickt die Webhooks direkt an
`https://tischwette.joel-starkov.com/webhooks/kofi`, auch wenn das WLAN im Saal mal ausfällt.

## PayPal direkt anbinden (Alternative)

1. Unter <https://developer.paypal.com/dashboard/applications> eine REST-App anlegen.
2. Bei der App die Berechtigung **Transaction Search** aktivieren.
3. Client-ID und Secret in `.env` eintragen, `PAYPAL_START_DATE` auf den Beginn der Feier setzen.
4. Zum Testen zuerst die Sandbox (`PAYPAL_API_BASE=https://api-m.sandbox.paypal.com`), für die Feier `https://api-m.paypal.com`.

Wichtig vorab:

- Die Transaction Search API gibt es in der Regel nur für **PayPal-Geschäftskonten**.
- PayPal nennt in der Doku eine **Verzögerung von bis zu 3 Stunden**, bis Transaktionen
  in der API auftauchen. Bitte vor der Hochzeit mit echten Überweisungen testen, wie
  schnell das bei eurem Konto ist.
- Gezählt werden nur erfolgreiche Eingänge in **EUR**.

## Technik

- `src/server.js`: Express + WebSocket, alle Admin-Endpunkte unter `/api/admin` (Header `x-admin-token`)
- `src/scoring.js`: Berechnung der Rangliste (chronologisches Abspielen aller Zahlungen und Joker)
- `src/parseTable.js`: Tischnummer aus dem Verwendungszweck
- `src/kofi.js`: Ko-fi-Webhook auslesen und prüfen (`POST /webhooks/kofi`)
- `src/paypal.js`: Abruf über die PayPal Transaction Search API
- `data/state.json`: Persistenter Zustand, übersteht Neustarts
- `public/`: Leinwand (`index.html`, Three.js) und Admin (`admin.html`) ohne Build-Schritt.
  Three.js kommt aus `node_modules` und wird unter `/vendor/three` ausgeliefert, damit es
  auch ohne Internet im Saal läuft. Ohne WebGL zeigt die Leinwand eine einfache Liste.

```bash
npm test
```
