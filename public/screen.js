// Leinwand für den Beamer: Live-Rangliste per WebSocket.

const $ = (id) => document.getElementById(id);
const board = $('board');
const fmt = (n) => n.toLocaleString('de-DE', { maximumFractionDigits: n % 1 ? 2 : 0, minimumFractionDigits: n % 1 ? 2 : 0 });
const mult = (n) => n.toLocaleString('de-DE');
const hue = (id) => Math.round((id * 137.508 + 300) % 360); // Goldener Winkel → gut unterscheidbare Farben

let state = null;
let clockOffset = 0;
let revealing = false;
const rows = new Map();
const shown = { total: 0, points: new Map() };

// ---------- Verbindung ----------

function connect() {
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => $('offline').classList.add('hidden');
  ws.onmessage = (msg) => {
    const data = JSON.parse(msg.data);
    if (data.type === 'state') render(data.state);
    if (data.type === 'event') handleEvent(data.event);
  };
  ws.onclose = () => {
    $('offline').classList.remove('hidden');
    setTimeout(connect, 2000);
  };
}

// ---------- Darstellung ----------

function render(next) {
  const wasHidden = state && !state.revealed;
  state = next;
  clockOffset = next.serverTime - Date.now();

  $('hint').textContent = next.hint;
  $('count').textContent = next.paymentCount;
  countUp($('total'), shown.total, next.totalEuros, (v) => { shown.total = v; });

  renderHappyHour();
  $('underdog').classList.toggle('hidden', !next.underdog);
  if (next.underdog) $('ud-mult').textContent = mult(next.underdog.multiplier);

  if (next.standings) renderBoard(next.standings);
  renderSpotlight();

  if (!next.revealed) {
    showCurtain();
  } else if (wasHidden && !revealing) {
    drumrollReveal();
  }
}

function leaderOf(standings) {
  const [first, second] = standings || [];
  return first && first.points > 0 && second?.points !== first.points ? first : null;
}

function renderSpotlight() {
  const leader = state.revealed && !revealing ? leaderOf(state.standings) : null;
  const spot = $('spotlight');
  spot.classList.toggle('hidden', !leader);
  if (!leader) return;
  spot.querySelector('.spot-chip').textContent = leader.id;
  const name = spot.querySelector('.spot-name');
  if (name.textContent !== leader.name) {
    name.textContent = leader.name;
    spot.style.animation = 'none';
    void spot.offsetWidth;
    spot.style.animation = '';
  }
}

function renderBoard(standings) {
  const n = Math.max(standings.length, 1);
  const cols = n > 8 ? 2 : 1;
  const perCol = Math.ceil(n / cols);
  const colWidth = board.clientWidth / cols;
  const rowHeight = board.clientHeight / perCol;
  const fontSize = Math.min(rowHeight * 0.36, window.innerHeight * 0.042);
  const gutter = window.innerWidth * 0.006;
  const max = Math.max(...standings.map((s) => s.points), 1);
  const leader = leaderOf(standings);
  const underdogMin = state.underdog ? Math.min(...standings.map((s) => s.points)) : null;
  const anyDiff = standings.some((s) => s.points !== standings[0].points);

  for (const s of standings) {
    let row = rows.get(s.id);
    if (!row) {
      row = createRow(s);
      rows.set(s.id, row);
      board.appendChild(row.el);
    }
    const col = Math.floor((s.rank - 1) / perCol);
    const line = (s.rank - 1) % perCol;
    Object.assign(row.el.style, {
      width: `${colWidth}px`,
      height: `${rowHeight}px`,
      fontSize: `${fontSize}px`,
      paddingLeft: cols > 1 && col === 1 ? `${gutter}px` : '0',
      paddingRight: cols > 1 && col === 0 ? `${gutter}px` : '0',
      transform: `translate(${col * colWidth}px, ${line * rowHeight}px)`,
    });

    row.el.classList.remove('r1', 'r2', 'r3');
    if (leader && s.rank <= 3 && s.points > 0) row.el.classList.add(`r${s.rank}`);
    row.el.classList.toggle('empty', s.points === 0);

    row.rank.textContent = s.rank;
    row.name.textContent = s.name;
    row.bar.style.width = `${Math.max((s.points / max) * 100, s.points > 0 ? 3 : 0)}%`;

    const prev = shown.points.get(s.id) ?? 0;
    countUp(row.points, prev, s.points, (v) => shown.points.set(s.id, v));
    row.euros.textContent = `${fmt(s.euros)} €`;

    row.badges.replaceChildren();
    if (s.jokerPoints) row.badges.append(badge('joker', `🃏 ${s.jokerPoints > 0 ? '+' : ''}${fmt(s.jokerPoints)}`));
    if (s.boostPoints) row.badges.append(badge('boost', `⚡ +${fmt(s.boostPoints)}`));
    if (underdogMin != null && anyDiff && s.points === underdogMin) row.badges.append(badge('underdog', `🐢 ${mult(state.underdog.multiplier)}×`));
  }
}

function createRow(s) {
  const el = document.createElement('div');
  el.className = 'row';
  el.style.setProperty('--hue', hue(s.id));
  el.innerHTML = `
    <div class="card glass">
      <div class="rank"></div>
      <div class="chip"></div>
      <div class="body">
        <div class="name"></div>
        <div class="track"><div class="bar"></div></div>
      </div>
      <div class="score">
        <div><span class="points"></span><span class="points-unit">Pkt</span></div>
        <div class="meta"><span class="badges"></span><span class="euros"></span></div>
      </div>
    </div>`;
  const q = (sel) => el.querySelector(sel);
  q('.chip').textContent = s.id;
  return {
    el, card: q('.card'), rank: q('.rank'), name: q('.name'), bar: q('.bar'),
    points: q('.points'), euros: q('.euros'), badges: q('.badges'),
  };
}

function badge(kind, text) {
  const b = document.createElement('span');
  b.className = `badge ${kind}`;
  b.textContent = text;
  return b;
}

// Zahlen hochzählen statt springen
const counters = new WeakMap();
function countUp(el, from, to, onStep) {
  cancelAnimationFrame(counters.get(el));
  if (from === to) { el.textContent = fmt(to); onStep(to); return; }
  const duration = 1200;
  let start = null;
  const step = (now) => {
    start ??= now; // Zeitstempel des ersten Frames, sonst kann t negativ werden
    const t = Math.min((now - start) / duration, 1);
    const eased = 1 - (1 - t) ** 3;
    const value = t === 1 ? to : Math.round(from + (to - from) * eased);
    el.textContent = fmt(value);
    onStep(value);
    if (t < 1) counters.set(el, requestAnimationFrame(step));
  };
  counters.set(el, requestAnimationFrame(step));
}

// ---------- Happy Hour ----------

let hhInterval = null;
function renderHappyHour() {
  clearInterval(hhInterval);
  const hh = state.happyHour;
  $('happy-hour').classList.toggle('hidden', !hh);
  if (!hh) return;
  $('hh-mult').textContent = mult(hh.multiplier);
  const tick = () => {
    const left = Math.max(0, hh.end - (Date.now() + clockOffset));
    const m = Math.floor(left / 60000);
    const sec = Math.floor((left % 60000) / 1000);
    $('hh-countdown').textContent = `${m}:${String(sec).padStart(2, '0')}`;
    $('hh-progress').style.width = `${(left / (hh.end - hh.start)) * 100}%`;
    if (left === 0) clearInterval(hhInterval);
  };
  tick();
  hhInterval = setInterval(tick, 250);
}

// ---------- Ereignisse ----------

function tableName(id) {
  return state?.standings?.find((s) => s.id === id)?.name ?? `Tisch ${id}`;
}

function handleEvent(event) {
  switch (event.kind) {
    case 'payment':
      bumpRow(event.tableId);
      addTick(event.tableId, `${tableName(event.tableId)} legt nach`);
      break;
    case 'leadChange':
      if (revealing) break;
      announce('👑 Neue Führung', tableName(event.tableId), 'übernimmt die Spitze!');
      confetti(180);
      break;
    case 'joker':
      bumpRow(event.tableId);
      announce('🃏 Brautpaar-Joker', `${event.points > 0 ? '+' : ''}${fmt(event.points)}`, `für ${tableName(event.tableId)} · ${event.label}`);
      confetti(80);
      break;
    case 'happyHour':
      announce('⚡ Happy Hour', `${mult(event.multiplier)}×`, 'Jeder Euro zählt jetzt mehrfach!');
      confetti(120);
      break;
    case 'happyHourEnd':
      addTick(null, 'Happy Hour vorbei');
      break;
    case 'underdogOn':
      announce('🐢 Underdog-Boost', `${mult(event.multiplier)}×`, 'für den letzten Platz!');
      break;
    case 'reset':
      rows.forEach((r) => r.el.remove());
      rows.clear();
      shown.points.clear();
      shown.total = 0;
      $('ticker').replaceChildren();
      break;
  }
}

function bumpRow(id) {
  const row = rows.get(id);
  if (!row) return;
  row.el.classList.remove('bump');
  void row.el.offsetWidth; // Animation neu starten
  row.el.classList.add('bump');
  const plus = document.createElement('div');
  plus.className = 'plus';
  plus.textContent = '+ 💸';
  row.card.appendChild(plus);
  setTimeout(() => plus.remove(), 1700);
}

function addTick(tableId, text) {
  const t = document.createElement('span');
  t.className = 'tick';
  if (tableId != null) t.style.setProperty('--c1', `oklch(.72 .16 ${hue(tableId)})`);
  const dot = document.createElement('span');
  dot.className = 'tick-dot';
  t.append(dot, text);
  const ticker = $('ticker');
  ticker.prepend(t);
  while (ticker.children.length > 4) ticker.lastChild.remove();
}

const announceQueue = [];
function announce(kicker, big, small) {
  announceQueue.push({ kicker, big, small });
  if (announceQueue.length === 1) showNextAnnouncement();
}

function showNextAnnouncement() {
  const next = announceQueue[0];
  if (!next) return;
  const box = $('announce');
  const card = document.createElement('div');
  card.className = 'announce-card';
  card.innerHTML = '<div class="announce-kicker"></div><div class="announce-big"></div><div class="announce-small"></div>';
  card.querySelector('.announce-kicker').textContent = next.kicker;
  card.querySelector('.announce-big').textContent = next.big;
  card.querySelector('.announce-small').textContent = next.small;
  box.replaceChildren(card);
  box.classList.remove('hidden');
  box.style.animation = 'none';
  void box.offsetWidth;
  box.style.animation = '';
  setTimeout(() => {
    box.classList.add('hidden');
    announceQueue.shift();
    showNextAnnouncement();
  }, 3300);
}

// ---------- Vorhang & Trommelwirbel ----------

function showCurtain() {
  const c = $('curtain');
  c.classList.remove('hidden', 'opening', 'drumroll');
  c.querySelector('.curtain-icon').textContent = '?';
  c.querySelector('.curtain-title').textContent = 'Zwischenstand verdeckt';
  c.querySelector('.curtain-sub').textContent = 'Gleich wird enthüllt, welcher Tisch vorne liegt …';
}

function drumrollReveal() {
  revealing = true;
  renderSpotlight();
  const c = $('curtain');
  const icon = c.querySelector('.curtain-icon');
  c.classList.add('drumroll');
  c.querySelector('.curtain-title').textContent = 'Trommelwirbel';
  c.querySelector('.curtain-sub').textContent = '🥁 🥁 🥁';
  let n = 3;
  icon.textContent = n;
  const timer = setInterval(() => {
    n -= 1;
    if (n > 0) { icon.textContent = n; return; }
    clearInterval(timer);
    icon.textContent = '🎉';
    c.classList.remove('drumroll');
    c.classList.add('opening');
    confetti(260);
    setTimeout(() => {
      c.classList.add('hidden');
      c.classList.remove('opening');
      revealing = false;
      renderSpotlight();
      const leader = leaderOf(state.standings);
      if (leader) announce('👑 Aktuell vorne', leader.name, `mit ${fmt(leader.points)} Punkten`);
    }, 1100);
  }, 1000);
}

// ---------- Konfetti ----------

const canvas = $('confetti');
const ctx = canvas.getContext('2d');
const particles = [];
const COLORS = ['#f2cf7a', '#fff1c4', '#ff8fb1', '#9b7bff', '#ffffff', '#ffb35c'];
let confettiRunning = false;

function resizeCanvas() {
  canvas.width = window.innerWidth * devicePixelRatio;
  canvas.height = window.innerHeight * devicePixelRatio;
}

function confetti(count) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const w = canvas.width;
  for (let i = 0; i < count; i++) {
    const fromLeft = i % 2 === 0;
    particles.push({
      x: fromLeft ? -20 : w + 20,
      y: canvas.height * (0.55 + Math.random() * 0.3),
      vx: (fromLeft ? 1 : -1) * (8 + Math.random() * 16) * devicePixelRatio,
      vy: (-Math.random() * 20 - 10) * devicePixelRatio,
      size: (6 + Math.random() * 8) * devicePixelRatio,
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.3,
      wobble: Math.random() * Math.PI * 2,
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      life: 0,
    });
  }
  if (!confettiRunning) { confettiRunning = true; requestAnimationFrame(drawConfetti); }
}

function drawConfetti() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.vy += 0.45 * devicePixelRatio;
    p.vx *= 0.985;
    p.vy *= 0.99;
    p.wobble += 0.12;
    p.x += p.vx;
    p.y += p.vy;
    p.rot += p.vr;
    p.life += 1;
    if (p.y > canvas.height + 50 || p.life > 420) { particles.splice(i, 1); continue; }
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.scale(1, Math.cos(p.wobble)); // Flattern
    ctx.fillStyle = p.color;
    ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
    ctx.restore();
  }
  if (particles.length) requestAnimationFrame(drawConfetti);
  else { confettiRunning = false; ctx.clearRect(0, 0, canvas.width, canvas.height); }
}

window.addEventListener('resize', () => {
  resizeCanvas();
  if (state?.standings) renderBoard(state.standings);
});

resizeCanvas();
connect();
