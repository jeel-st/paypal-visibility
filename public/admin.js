// Admin-Steuerung. Lädt den vollen Zustand neu, sobald der Server etwas meldet.

const $ = (id) => document.getElementById(id);
const fmt = (n) => n.toLocaleString('de-DE', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
const SOURCE_LABELS = { paypal: 'PayPal', kofi: 'Ko-fi', cash: 'Bar' };
const DELETABLE = new Set(['cash', 'simulation']);
let token = '';
let data = null;

try { token = localStorage.getItem('adminToken') || ''; } catch {}

// Kleiner Element-Helfer; Texte immer per textContent (Verwendungszwecke kommen von Gästen).
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null) el.append(c instanceof Node ? c : String(c));
  return el;
}

async function api(method, url, body) {
  const res = await fetch(`/api/admin${url}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-admin-token': token },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (res.status === 401) { logout(); throw new Error(json.error); }
  if (!res.ok) throw new Error(json.error || `Fehler ${res.status}`);
  return json;
}

async function action(method, url, body, message) {
  try {
    data = await api(method, url, body);
    render();
    if (message) toast(message);
    return true;
  } catch (err) {
    toast(`⚠️ ${err.message}`);
    return false;
  }
}

function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.classList.remove('hidden');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.add('hidden'), 2500);
}

// ---------- Login ----------

async function login() {
  try {
    data = await api('GET', '/state');
    try { localStorage.setItem('adminToken', token); } catch {}
    $('login').classList.add('hidden');
    $('app').classList.remove('hidden');
    render();
    connect();
  } catch (err) {
    $('login-error').textContent = err.message || 'Login fehlgeschlagen';
  }
}

function logout() {
  try { localStorage.removeItem('adminToken'); } catch {}
  $('app').classList.add('hidden');
  $('login').classList.remove('hidden');
}

$('login-form').addEventListener('submit', (e) => {
  e.preventDefault();
  token = $('token').value;
  login();
});

let socket = null;
function connect() {
  if (socket) return;
  socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  socket.onmessage = async () => {
    try { data = await api('GET', '/state'); render(); } catch {}
  };
  socket.onclose = () => { socket = null; setTimeout(connect, 2000); };
}

// ---------- Darstellung ----------

function tableOptions(selected, { allowNone = false } = {}) {
  const opts = data.tables.map((t) => h('option', { value: t.id, selected: t.id === selected }, `${t.id} – ${t.name}`));
  if (allowNone) opts.unshift(h('option', { value: '', selected: selected == null }, '— kein Tisch —'));
  return opts;
}

function render() {
  const time = (t) => (t ? new Date(t).toLocaleTimeString('de-DE') : '–');
  const sources = [];
  if (data.kofi.enabled) sources.push(`💜 Ko-fi aktiv · letzte Meldung ${time(data.kofi.lastWebhook)}`);
  if (data.paypal.enabled) {
    sources.push(`💳 PayPal aktiv · letzter Abruf ${time(data.paypal.lastSync)}${data.paypal.lastError ? ` · ⚠️ ${data.paypal.lastError}` : ''}`);
  }
  if (!sources.length) sources.push('🧪 Simulationsmodus (weder Ko-fi noch PayPal eingerichtet)');
  $('status').textContent = `${data.finished ? '🏁 Live beendet · ' : ''}${sources.join(' · ')} · ${fmt(data.totalEuros)} € gesamt`;

  $('standings').replaceChildren(
    h('tr', {}, h('th', {}, '#'), h('th', {}, 'Tisch'), h('th', { class: 'num' }, '€'), h('th', { class: 'num' }, 'Punkte'), h('th', { class: 'num' }, 'Zahl.')),
    ...data.standings.map((s) => h('tr', {},
      h('td', {}, s.rank), h('td', {}, s.name), h('td', { class: 'num' }, fmt(s.euros)),
      h('td', { class: 'num' }, fmt(s.points)), h('td', { class: 'num' }, s.count))),
  );

  const reveal = $('reveal-btn');
  reveal.textContent = data.revealed ? '🤫 Rangliste verdecken' : '🥁 Mit Trommelwirbel aufdecken';
  reveal.onclick = () => action('POST', '/reveal', { revealed: !data.revealed });
  reveal.disabled = data.finished;

  const finish = $('finish-btn');
  finish.textContent = data.finished ? '▶ Live fortsetzen' : '🏁 Live beenden';
  finish.onclick = () => {
    if (data.finished) return action('POST', '/finish', { finished: false }, 'Live geht weiter');
    if (confirm('Live beenden und das Siegertreppchen zeigen?\n\nZahlungen, die danach überwiesen werden, zählen nicht mehr für die Wertung (landen aber natürlich trotzdem beim Brautpaar).')) {
      action('POST', '/finish', { finished: true }, 'Siegerehrung läuft 🏆');
    }
  };

  $('hh-stop').classList.toggle('hidden', !data.happyHour);
  $('ud-btn').textContent = data.underdog ? 'Underdog-Boost beenden' : 'Underdog-Boost starten';

  for (const select of document.querySelectorAll('.table-select')) {
    const current = Number(select.value) || data.tables[0]?.id;
    select.replaceChildren(...tableOptions(current));
  }

  $('jokers').replaceChildren(...data.jokers.map((j) => h('li', {},
    h('span', {}, `${data.tables.find((t) => t.id === j.tableId)?.name ?? j.tableId}: ${j.points > 0 ? '+' : ''}${fmt(j.points)} – ${j.label}`),
    h('button', { class: 'secondary', onclick: () => action('DELETE', `/jokers/${j.id}`, null, 'Joker entfernt') }, '✕'),
  )));

  const unknown = data.payments.filter((p) => p.tableId == null);
  $('unknown-count').textContent = unknown.length || '';
  $('unknown').replaceChildren(...paymentRows(unknown));
  $('payments').replaceChildren(...paymentRows(data.payments));
  const cash = data.payments.filter((p) => p.source === 'cash');
  const cashSum = Math.round(cash.reduce((sum, p) => sum + p.amount, 0) * 100) / 100;
  $('cash-total').textContent = cash.length ? `davon bar: ${fmt(cashSum)} €` : '';

  const textarea = $('tables-form').elements.tables;
  if (document.activeElement !== textarea) textarea.value = data.tables.map((t) => `${t.id}: ${t.name}`).join('\n');
}

function paymentRows(payments) {
  if (!payments.length) return [h('tr', {}, h('td', { class: 'muted' }, 'Keine Zahlungen'))];
  return [
    h('tr', {}, h('th', {}, 'Zeit'), h('th', {}, 'Von'), h('th', { class: 'num' }, 'Betrag'), h('th', {}, 'Nachricht'), h('th', {}, 'Tisch'), h('th', {})),
    ...payments.map((p) => h('tr', {},
      h('td', { class: 'time' }, new Date(p.time).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })),
      h('td', { class: 'from' }, p.payer, ' ', h('span', { class: 'tag' }, SOURCE_LABELS[p.source] ?? 'Test')),
      h('td', { class: 'num amount' }, `${fmt(p.amount)} ${p.currency === 'EUR' ? '€' : p.currency}`),
      h('td', { class: 'note' }, p.note || '—'),
      h('td', { class: 'table-cell' }, h('select', {
        onchange: (e) => action('POST', `/payments/${encodeURIComponent(p.id)}/assign`, { tableId: e.target.value }, 'Zugeordnet'),
      }, tableOptions(p.tableId, { allowNone: true })),
      p.manualTableId !== undefined && p.source !== 'cash' ? h('span', { class: 'tag' }, 'manuell') : null),
      h('td', { class: 'del' }, DELETABLE.has(p.source) ? h('button', {
        class: 'secondary', title: 'Löschen', 'aria-label': 'Zahlung löschen',
        onclick: () => {
          if (confirm(`${fmt(p.amount)} € von ${p.payer} löschen?`)) action('DELETE', `/payments/${encodeURIComponent(p.id)}`, null, 'Zahlung gelöscht');
        },
      }, '✕') : null),
    )),
  ];
}

// ---------- Formulare ----------

function onSubmit(id, handler) {
  $(id).addEventListener('submit', (e) => {
    e.preventDefault();
    handler(Object.fromEntries(new FormData(e.target)));
  });
}

onSubmit('hh-form', (f) => action('POST', '/happy-hour', { minutes: Number(f.minutes), multiplier: Number(f.multiplier) }, 'Happy Hour läuft!'));
$('hh-stop').addEventListener('click', () => action('POST', '/happy-hour/stop', null, 'Happy Hour beendet'));
onSubmit('ud-form', (f) => action('POST', '/underdog', { enabled: !data.underdog, multiplier: Number(f.multiplier) }));
onSubmit('joker-form', (f) => action('POST', '/jokers', { tableId: Number(f.tableId), points: Number(f.points), label: f.label }, 'Joker vergeben'));
onSubmit('cash-form', async (f) => {
  const table = data.tables.find((t) => t.id === Number(f.tableId))?.name ?? f.tableId;
  const ok = await action('POST', '/cash', { tableId: Number(f.tableId), amount: Number(f.amount), payer: f.payer }, `${fmt(Number(f.amount))} € bar für ${table} eingetragen`);
  if (ok) { $('cash-form').elements.amount.value = ''; $('cash-form').elements.payer.value = ''; }
});
onSubmit('sim-form', (f) => action('POST', '/simulate', { payer: f.payer, amount: Number(f.amount), note: f.note }, 'Testzahlung eingegangen'));

onSubmit('tables-form', (f) => {
  const tables = f.tables.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
    const m = line.match(/^(\d+)\s*[:\-–]\s*(.+)$/) || line.match(/^(\d+)$/);
    return m ? { id: Number(m[1]), name: (m[2] || `Tisch ${m[1]}`).trim() } : null;
  });
  if (tables.some((t) => !t)) return toast('⚠️ Jede Zeile braucht das Format „Nummer: Name“');
  action('POST', '/tables', { tables }, 'Tische gespeichert');
});

$('reset').addEventListener('click', () => {
  if (confirm('Wirklich alle Zahlungen, Joker und Events löschen? Das lässt sich nicht rückgängig machen.')) {
    action('POST', '/reset', null, 'Alles zurückgesetzt');
  }
});

if (token) login();
