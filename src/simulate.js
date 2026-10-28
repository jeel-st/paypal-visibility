// Schickt zufällige Testzahlungen an den laufenden Server.
// Aufruf: npm run simulate -- [anzahl] [sekunden-zwischen-zahlungen]

const PORT = process.env.PORT || 3000;
const TOKEN = process.env.ADMIN_TOKEN || 'hochzeit';
const TABLES = Number(process.env.TABLE_COUNT || 12);
const count = Number(process.argv[2] || 20);
const delaySeconds = Number(process.argv[3] || 2);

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

for (let i = 0; i < count; i++) {
  const table = 1 + Math.floor(Math.random() * TABLES);
  const body = { amount: pick(AMOUNTS), note: pick(NOTE_FORMATS)(table), payer: pick(NAMES) };
  const res = await fetch(`http://localhost:${PORT}/api/admin/simulate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-admin-token': TOKEN },
    body: JSON.stringify(body),
  });
  console.log(res.ok ? `✔ ${body.payer}: ${body.amount} € – "${body.note}"` : `✘ ${res.status} ${await res.text()}`);
  if (i < count - 1) await new Promise((r) => setTimeout(r, delaySeconds * 1000));
}
