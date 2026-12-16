import crypto from 'node:crypto';

// Schickt zufällige Testzahlungen an den laufenden Server.
// Aufruf: npm run simulate -- [anzahl] [sekunden-zwischen-zahlungen] [--kofi]
// Mit --kofi kommen die Zahlungen als echte Ko-fi-Webhooks an (braucht KOFI_VERIFICATION_TOKEN).

const PORT = process.env.PORT || 3000;
const TOKEN = process.env.ADMIN_TOKEN || 'hochzeit';
const TABLES = Number(process.env.TABLE_COUNT || 12);
const args = process.argv.slice(2);
const viaKofi = args.includes('--kofi');
const [count = 20, delaySeconds = 2] = args.filter((a) => !a.startsWith('--')).map(Number);

const NAMES = ['Anna', 'Ben', 'Clara', 'David', 'Emma', 'Felix', 'Greta', 'Hannes', 'Ida', 'Jonas', 'Oma Erika', 'Onkel Karl'];
const AMOUNTS = [10, 20, 20, 25, 30, 50, 50, 50, 75, 100, 150];
const NOTE_FORMATS = [
  (n) => `Tisch ${n}`,
  (n) => `tisch${n}`,
  (n) => `T${n}`,
  (n) => `Tisch Nr. ${n} – alles Liebe!`,
  (n) => `${n}`,
  (n) => `Für euch ❤️ Tisch #${n}`,
  () => 'Alles Gute euch beiden!', // ohne Tisch → landet bei "Unbekannt"
];

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// Baut einen Webhook so, wie Ko-fi ihn schickt: Formularfeld "data" mit JSON.
function sendKofi({ amount, note, payer }) {
  const data = {
    verification_token: process.env.KOFI_VERIFICATION_TOKEN || '',
    message_id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    type: 'Donation',
    is_public: true,
    from_name: payer,
    message: note,
    amount: amount.toFixed(2),
    url: 'https://ko-fi.com/Home/CoffeeShop?txid=test',
    currency: 'EUR',
    is_subscription_payment: false,
    is_first_subscription_payment: false,
    kofi_transaction_id: crypto.randomUUID(),
  };
  return fetch(`http://localhost:${PORT}/webhooks/kofi`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ data: JSON.stringify(data) }),
  });
}

for (let i = 0; i < count; i++) {
  const table = 1 + Math.floor(Math.random() * TABLES);
  const body = { amount: pick(AMOUNTS), note: pick(NOTE_FORMATS)(table), payer: pick(NAMES) };
  const res = viaKofi ? await sendKofi(body) : await fetch(`http://localhost:${PORT}/api/admin/simulate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-admin-token': TOKEN },
    body: JSON.stringify(body),
  });
  console.log(res.ok ? `✔ ${body.payer}: ${body.amount} € – "${body.note}"` : `✘ ${res.status} ${await res.text()}`);
  if (i < count - 1) await new Promise((r) => setTimeout(r, delaySeconds * 1000));
}
