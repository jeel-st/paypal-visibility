# 💍 Die große Tischwette

Live-Rangliste für die Hochzeit: Gäste überweisen per PayPal und schreiben ihre
Tischnummer in den Verwendungszweck. Auf dem Beamer sieht man in Echtzeit, welcher
Tisch vorne liegt, mit Animationen, Konfetti und Führungswechsel-Ansagen.

Alle Spielmechaniken sind **offen sichtbar**. Joker, Happy Hour und Underdog-Boost
erscheinen auf der Leinwand, und jede Zeile zeigt neben den Punkten auch die
tatsächlich überwiesenen Euro.

## Schnellstart (lokal, ohne PayPal)

```bash
npm install
cp .env.example .env   # ADMIN_TOKEN anpassen
npm start
```

- Leinwand: <http://localhost:3000/> (im Browser auf Vollbild mit F11)
- Admin: <http://localhost:3000/admin.html>

Testzahlungen kannst du im Admin unter „Testzahlung“ eingeben oder automatisch
erzeugen lassen (20 Zahlungen, alle 2 Sekunden eine):

```bash
npm run simulate -- 20 2
```

## Funktionen

| Admin-Aktion | Auf der Leinwand |
| --- | --- |
| **Joker** vergeben (auch negativ) | Ansage „🃏 Joker! +50 Punkte für Tisch 3 – Grund“, Badge am Balken |
| **Happy Hour** (Minuten, Faktor) | Pulsierendes Banner mit Countdown, Zahlungen zählen x-fach |
| **Underdog-Boost** | Hinweis-Pille, der letzte Platz zählt x-fach |
| Rangliste **verdecken / aufdecken** | Vorhang, beim Aufdecken 3-2-1-Trommelwirbel, Konfetti, Ansage des Führenden |
| Zahlung **zuordnen** | Zahlungen ohne erkennbare Tischnummer landen unter „Ohne Tischnummer“ |
| **Tische** benennen | z. B. `7: Die Trauzeugen` |

Außerdem automatisch: Balken-Animation bei jeder Zahlung, Krone für den
Führenden und Konfetti mit Ansage bei jedem Führungswechsel.

Happy Hour und Underdog-Boost richten sich nach dem **Zeitpunkt der Überweisung**,
nicht nach dem Eingang beim Server. Verzögert abgerufene PayPal-Zahlungen werden
also fair gewertet.

### Tischnummer-Erkennung

Erkannt werden u. a. `Tisch 7`, `tisch7`, `T7`, `Tisch Nr. 7`, `Table #7`,
`Tisch sieben` oder einfach `7`. Beträge wie `50 €` werden ignoriert. Ist die Angabe
mehrdeutig oder fehlt sie, muss die Zahlung im Admin von Hand zugeordnet werden.

## PayPal anbinden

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
- `src/paypal.js`: Abruf über die PayPal Transaction Search API
- `data/state.json`: Persistenter Zustand, übersteht Neustarts
- `public/`: Leinwand (`index.html`) und Admin (`admin.html`) ohne Build-Schritt

```bash
npm test
```
