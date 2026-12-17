import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer } from 'ws';
import { createStore } from './store.js';
import { computeStandings, resolvedTableId } from './scoring.js';
import { parseTable } from './parseTable.js';
import { startPaypalPoller } from './paypal.js';
import { readKofiBody, tokenMatches, toKofiPayment } from './kofi.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = Number(process.env.PORT || 3000);
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || 'hochzeit';
const DISPLAY_HINT = process.env.DISPLAY_HINT || 'Verwendungszweck: „Tisch 7“';

if (!process.env.ADMIN_TOKEN) {
  console.warn('⚠️  ADMIN_TOKEN nicht gesetzt – Standardpasswort "hochzeit" aktiv.');
}

const KOFI_TOKEN = process.env.KOFI_VERIFICATION_TOKEN || '';
const paypalConfigured = Boolean(process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_CLIENT_SECRET);
// Ko-fi-Zahlungen landen ebenfalls auf dem PayPal-Konto. Liefen beide Quellen,
// würde jede Zahlung doppelt zählen – deshalb hat Ko-fi Vorrang.
const paypalEnabled = paypalConfigured && !KOFI_TOKEN;
if (paypalConfigured && KOFI_TOKEN) {
  console.warn('⚠️  Ko-fi und PayPal sind beide eingerichtet – PayPal-Abfrage bleibt aus, sonst zählen Zahlungen doppelt.');
}

const store = createStore(process.env.DATA_FILE || path.join(ROOT, 'data', 'state.json'), {
  tableCount: Number(process.env.TABLE_COUNT || 12),
});

// ---------- Zustand für Leinwand und Admin ----------

function tableIds() {
  return store.get().tables.map((t) => t.id);
}

// Nach „Live beenden“ zählen nur Zahlungen, die vorher überwiesen wurden.
// Verspätet eintreffende Zahlungen von davor werden also noch fair gewertet.
function standingsFor(s) {
  return computeStandings(s, { until: s.finishedAt ?? Infinity });
}

function publicState() {
  const s = store.get();
  const now = Date.now();
  const finished = s.finishedAt != null;
  const standings = standingsFor(s);
  const happyHour = (!finished && s.happyHours.find((h) => h.start <= now && now < h.end)) || null;
  const underdog = (!finished && s.underdogPeriods.find((u) => u.end == null)) || null;
  const counted = s.payments.filter((p) => p.currency === 'EUR' && resolvedTableId(p) != null);

  return {
    hint: DISPLAY_HINT,
    revealed: s.revealed,
    finished,
    totalEuros: Math.round(counted.reduce((sum, p) => sum + p.amount, 0) * 100) / 100,
    paymentCount: counted.length,
    // Verdeckt = keine Rangliste rausschicken, damit niemand per Dev-Tools spickt.
    standings: s.revealed || finished ? standings : null,
    tables: s.tables,
    happyHour: happyHour && { start: happyHour.start, end: happyHour.end, multiplier: happyHour.multiplier },
    underdog: underdog && { multiplier: underdog.multiplier },
    serverTime: now,
  };
}

function adminState() {
  const s = store.get();
  return {
    ...publicState(),
    standings: standingsFor(s),
    tables: s.tables,
    payments: [...s.payments].sort((a, b) => b.time - a.time).map((p) => ({ ...p, tableId: resolvedTableId(p) })),
    jokers: s.jokers,
    paypal: { enabled: paypalEnabled, ...s.paypal },
    kofi: { enabled: Boolean(KOFI_TOKEN), ...s.kofi },
  };
}

// ---------- WebSocket ----------

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

function broadcast(message) {
  const data = JSON.stringify(message);
  for (const client of wss.clients) {
    if (client.readyState === client.OPEN) client.send(data);
  }
}

let lastLeader = leaderId();
function leaderId() {
  const [first, second] = standingsFor(store.get());
  if (!first || first.points === 0 || (second && second.points === first.points)) return null;
  return first.id;
}

// Nach jeder Änderung: neuen Stand senden, Führungswechsel erkennen.
function changed(events = []) {
  const leader = leaderId();
  const s = store.get();
  if (leader !== lastLeader && leader != null && s.revealed && s.finishedAt == null) {
    events.push({ kind: 'leadChange', tableId: leader });
  }
  lastLeader = leader;
  broadcast({ type: 'state', state: publicState() });
  for (const event of events) broadcast({ type: 'event', event });
}

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'state', state: publicState() }));
});

// ---------- Zahlungen aufnehmen (Ko-fi, PayPal, Bar, Simulation) ----------

// Nur von Hand eingetragene Zahlungen dürfen gelöscht werden. Ko-fi und PayPal sind echtes Geld
// auf dem Konto; die lassen sich höchstens auf „kein Tisch“ setzen.
const DELETABLE_SOURCES = new Set(['cash', 'simulation']);

function addPayments(incoming) {
  const events = [];
  store.update((s) => {
    const known = new Set(s.payments.map((p) => p.id));
    for (const p of incoming) {
      if (known.has(p.id)) continue;
      const payment = { ...p, parsedTableId: parseTable(p.note, tableIds()) };
      s.payments.push(payment);
      known.add(p.id);
      const tableId = resolvedTableId(payment);
      if (tableId != null && payment.currency === 'EUR') events.push({ kind: 'payment', tableId });
    }
  });
  if (events.length) changed(events);
  else broadcast({ type: 'state', state: publicState() });
}

// ---------- HTTP ----------

app.use(express.json());
app.use(express.static(path.join(ROOT, 'public')));
// Three.js lokal ausliefern, damit die Leinwand auch ohne Internet im Saal läuft
app.use('/vendor/three', express.static(path.join(ROOT, 'node_modules', 'three')));

app.get('/api/state', (_req, res) => res.json(publicState()));

// Ko-fi meldet hier jede Zahlung (Webhook-URL in den Ko-fi-Einstellungen eintragen).
// Antwortet immer schnell mit 200, wenn das Token stimmt, damit Ko-fi nicht erneut sendet.
app.post('/webhooks/kofi', express.urlencoded({ extended: false }), (req, res) => {
  if (!KOFI_TOKEN) return res.status(503).send('Ko-fi ist nicht eingerichtet (KOFI_VERIFICATION_TOKEN fehlt)');
  let data;
  try {
    data = readKofiBody(req.body);
  } catch {
    return res.status(400).send('Ungültiger Ko-fi-Payload');
  }
  if (!tokenMatches(data.verification_token, KOFI_TOKEN)) return res.status(401).send('Falsches Verification Token');

  store.update((s) => { s.kofi = { lastWebhook: Date.now(), lastType: data.type ?? null }; });
  const payment = toKofiPayment(data);
  if (payment) addPayments([payment]);
  else console.log(`ℹ️  Ko-fi-Webhook ignoriert (Typ: ${data.type})`);
  res.sendStatus(200);
});

const admin = express.Router();
admin.use((req, res, next) => {
  const token = req.get('x-admin-token') || '';
  const ok = token.length === ADMIN_TOKEN.length
    && crypto.timingSafeEqual(Buffer.from(token), Buffer.from(ADMIN_TOKEN));
  if (!ok) return res.status(401).json({ error: 'Falsches Admin-Passwort' });
  next();
});

admin.get('/state', (_req, res) => res.json(adminState()));

admin.post('/simulate', (req, res) => {
  const amount = Number(req.body.amount);
  if (!(amount > 0)) return res.status(400).json({ error: 'Betrag muss > 0 sein' });
  addPayments([{
    id: `sim-${crypto.randomUUID()}`,
    source: 'simulation',
    amount: Math.round(amount * 100) / 100,
    currency: 'EUR',
    note: String(req.body.note || ''),
    payer: String(req.body.payer || 'Testgast'),
    time: Date.now(),
  }]);
  res.json(adminState());
});

// Barzahlung: Tisch kommt direkt aus der Auswahl im Admin, nicht aus einer Nachricht.
admin.post('/cash', (req, res) => {
  const amount = Number(req.body.amount);
  const tableId = Number(req.body.tableId);
  if (!(amount > 0) || amount > 100000) return res.status(400).json({ error: 'Bitte einen gültigen Betrag eingeben' });
  if (!tableIds().includes(tableId)) return res.status(400).json({ error: 'Unbekannter Tisch' });
  addPayments([{
    id: `cash-${crypto.randomUUID()}`,
    source: 'cash',
    amount: Math.round(amount * 100) / 100,
    currency: 'EUR',
    note: '',
    payer: String(req.body.payer || '').trim().slice(0, 80) || 'Barzahlung',
    time: Date.now(),
    manualTableId: tableId,
  }]);
  res.json(adminState());
});

admin.delete('/payments/:id', (req, res) => {
  const payment = store.get().payments.find((p) => p.id === req.params.id);
  if (!payment) return res.status(404).json({ error: 'Zahlung nicht gefunden' });
  if (!DELETABLE_SOURCES.has(payment.source)) {
    return res.status(403).json({ error: 'Nur Bar- und Testzahlungen lassen sich löschen' });
  }
  store.update((s) => { s.payments = s.payments.filter((p) => p.id !== payment.id); });
  changed();
  res.json(adminState());
});

admin.post('/payments/:id/assign', (req, res) => {
  const tableId = req.body.tableId == null || req.body.tableId === '' ? null : Number(req.body.tableId);
  if (tableId != null && !tableIds().includes(tableId)) return res.status(400).json({ error: 'Unbekannter Tisch' });
  const found = store.update((s) => {
    const p = s.payments.find((x) => x.id === req.params.id);
    if (p) p.manualTableId = tableId;
    return p;
  });
  if (!found) return res.status(404).json({ error: 'Zahlung nicht gefunden' });
  changed(tableId != null ? [{ kind: 'payment', tableId }] : []);
  res.json(adminState());
});

admin.post('/jokers', (req, res) => {
  const tableId = Number(req.body.tableId);
  const points = Number(req.body.points);
  if (!tableIds().includes(tableId)) return res.status(400).json({ error: 'Unbekannter Tisch' });
  if (!Number.isFinite(points) || points === 0) return res.status(400).json({ error: 'Punkte fehlen' });
  const joker = {
    id: crypto.randomUUID(),
    tableId,
    points,
    label: String(req.body.label || 'Brautpaar-Joker'),
    time: Date.now(),
  };
  store.update((s) => s.jokers.push(joker));
  changed([{ kind: 'joker', tableId, points, label: joker.label }]);
  res.json(adminState());
});

admin.delete('/jokers/:id', (req, res) => {
  store.update((s) => { s.jokers = s.jokers.filter((j) => j.id !== req.params.id); });
  changed();
  res.json(adminState());
});

let happyHourTimer = null;
function scheduleHappyHourEnd() {
  clearTimeout(happyHourTimer);
  const now = Date.now();
  const running = store.get().happyHours.find((h) => h.start <= now && now < h.end);
  if (running) happyHourTimer = setTimeout(() => changed([{ kind: 'happyHourEnd' }]), running.end - now + 100);
}
scheduleHappyHourEnd(); // falls der Server während einer Happy Hour neu startet

admin.post('/happy-hour', (req, res) => {
  const minutes = Number(req.body.minutes || 10);
  const multiplier = Number(req.body.multiplier || 2);
  if (!(minutes > 0 && multiplier > 1)) return res.status(400).json({ error: 'Ungültige Werte' });
  const now = Date.now();
  const hh = { id: crypto.randomUUID(), start: now, end: now + minutes * 60_000, multiplier };
  store.update((s) => {
    for (const h of s.happyHours) if (h.end > now) h.end = now; // laufende beenden
    s.happyHours.push(hh);
  });
  scheduleHappyHourEnd();
  changed([{ kind: 'happyHour', multiplier, end: hh.end }]);
  res.json(adminState());
});

admin.post('/happy-hour/stop', (_req, res) => {
  const now = Date.now();
  store.update((s) => { for (const h of s.happyHours) if (h.end > now) h.end = now; });
  clearTimeout(happyHourTimer);
  changed([{ kind: 'happyHourEnd' }]);
  res.json(adminState());
});

admin.post('/underdog', (req, res) => {
  const enabled = Boolean(req.body.enabled);
  const multiplier = Number(req.body.multiplier || 1.5);
  if (enabled && !(multiplier > 1)) return res.status(400).json({ error: 'Multiplikator muss > 1 sein' });
  const now = Date.now();
  store.update((s) => {
    for (const u of s.underdogPeriods) if (u.end == null) u.end = now;
    if (enabled) s.underdogPeriods.push({ id: crypto.randomUUID(), start: now, end: null, multiplier });
  });
  changed([{ kind: enabled ? 'underdogOn' : 'underdogOff', multiplier }]);
  res.json(adminState());
});

admin.post('/reveal', (req, res) => {
  const revealed = Boolean(req.body.revealed);
  store.update((s) => { s.revealed = revealed; });
  lastLeader = leaderId(); // kein Konfetti-Doppel beim Aufdecken
  broadcast({ type: 'state', state: publicState() });
  broadcast({ type: 'event', event: { kind: revealed ? 'reveal' : 'hide' } });
  res.json(adminState());
});

admin.post('/finish', (req, res) => {
  const finished = Boolean(req.body.finished);
  store.update((s) => {
    s.finishedAt = finished ? Date.now() : null;
    if (finished) s.revealed = true; // Siegertreppchen zeigt immer den echten Stand
  });
  lastLeader = leaderId();
  broadcast({ type: 'state', state: publicState() });
  broadcast({ type: 'event', event: { kind: finished ? 'finish' : 'resume' } });
  res.json(adminState());
});

admin.post('/tables', (req, res) => {
  const tables = Array.isArray(req.body.tables) ? req.body.tables : null;
  if (!tables || tables.some((t) => !Number.isInteger(t.id) || !t.name)) {
    return res.status(400).json({ error: 'Format: [{ id, name }]' });
  }
  store.update((s) => {
    s.tables = tables.map((t) => ({ id: t.id, name: String(t.name).slice(0, 40) }));
    // Tischnummern neu auslesen, falls Tische dazugekommen sind
    for (const p of s.payments) p.parsedTableId = parseTable(p.note, s.tables.map((t) => t.id));
  });
  changed();
  res.json(adminState());
});

admin.post('/reset', (_req, res) => {
  store.reset();
  lastLeader = null;
  changed([{ kind: 'reset' }]);
  res.json(adminState());
});

app.use('/api/admin', admin);

// ---------- Start ----------

if (paypalEnabled) {
  startPaypalPoller({
    clientId: process.env.PAYPAL_CLIENT_ID,
    clientSecret: process.env.PAYPAL_CLIENT_SECRET,
    apiBase: process.env.PAYPAL_API_BASE || 'https://api-m.sandbox.paypal.com',
    startDate: process.env.PAYPAL_START_DATE ? new Date(process.env.PAYPAL_START_DATE) : new Date(Date.now() - 24 * 3600_000),
    intervalMs: Number(process.env.PAYPAL_POLL_SECONDS || 60) * 1000,
    onPayments: addPayments,
    onStatus: (status) => store.update((s) => { s.paypal = { ...s.paypal, ...status }; }),
  });
} else if (!KOFI_TOKEN) {
  console.log('ℹ️  Weder Ko-fi noch PayPal eingerichtet – Simulationsmodus (Testzahlungen über /admin.html oder npm run simulate).');
}
if (KOFI_TOKEN) console.log(`💜 Ko-fi-Webhook aktiv: POST /webhooks/kofi`);

// HOST=127.0.0.1 auf dem Server: nur Caddy davor erreicht die App, nicht das ganze Netz.
server.listen(PORT, process.env.HOST || undefined, () => {
  console.log(`🎉 Leinwand: http://localhost:${PORT}/`);
  console.log(`🔧 Admin:    http://localhost:${PORT}/admin.html`);
});
