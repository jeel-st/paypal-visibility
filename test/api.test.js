// Startet den echten Server in einem eigenen Prozess mit leerer Datendatei
// und prüft Barzahlungen und das Löschen über die Admin-API.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 4100 + Math.floor(Math.random() * 800);
const BASE = `http://127.0.0.1:${PORT}`;
const TOKEN = 'test-admin-token';
const KOFI = 'test-kofi-token';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tischwette-'));
let server;

before(async () => {
  server = spawn(process.execPath, ['src/server.js'], {
    env: {
      ...process.env, PORT: String(PORT), HOST: '127.0.0.1', ADMIN_TOKEN: TOKEN,
      KOFI_VERIFICATION_TOKEN: KOFI, DATA_FILE: path.join(dir, 'state.json'),
      PAYPAL_CLIENT_ID: '', PAYPAL_CLIENT_SECRET: '',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve, reject) => {
    server.stdout.on('data', (chunk) => { if (String(chunk).includes('Leinwand')) resolve(); });
    server.on('exit', (code) => reject(new Error(`Server beendet (${code})`)));
  });
});

after(() => {
  server.kill();
  fs.rmSync(dir, { recursive: true, force: true });
});

async function adminApi(method, url, body) {
  const res = await fetch(`${BASE}/api/admin${url}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-admin-token': TOKEN },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
}

const standing = (state, id) => state.standings.find((s) => s.id === id);

test('Barzahlung zählt für den gewählten Tisch', async () => {
  const { status, body } = await adminApi('POST', '/cash', { tableId: 4, amount: 50, payer: 'Oma Erika' });
  assert.equal(status, 200);
  const cash = body.payments.find((p) => p.source === 'cash');
  assert.equal(cash.payer, 'Oma Erika');
  assert.equal(cash.tableId, 4);
  assert.equal(standing(body, 4).euros, 50);
});

test('Barzahlung ohne gültigen Tisch oder Betrag wird abgelehnt', async () => {
  assert.equal((await adminApi('POST', '/cash', { tableId: 999, amount: 20 })).status, 400);
  assert.equal((await adminApi('POST', '/cash', { tableId: 1, amount: 0 })).status, 400);
  assert.equal((await adminApi('POST', '/cash', { tableId: 1, amount: 'abc' })).status, 400);
});

test('Barzahlung lässt sich löschen, Ko-fi-Zahlung nicht', async () => {
  const { body: before } = await adminApi('POST', '/cash', { tableId: 2, amount: 500, payer: 'Tippfehler' });
  const typo = before.payments.find((p) => p.payer === 'Tippfehler');
  const { status, body: after } = await adminApi('DELETE', `/payments/${typo.id}`);
  assert.equal(status, 200);
  assert.equal(after.payments.some((p) => p.id === typo.id), false);
  assert.equal(standing(after, 2).euros, 0);

  const kofi = {
    verification_token: KOFI, type: 'Donation', amount: '20.00', currency: 'EUR',
    message: 'Tisch 3', from_name: 'Ben', kofi_transaction_id: 'tx-api-test', timestamp: new Date().toISOString(),
  };
  const res = await fetch(`${BASE}/webhooks/kofi`, { method: 'POST', body: new URLSearchParams({ data: JSON.stringify(kofi) }) });
  assert.equal(res.status, 200);
  assert.equal((await adminApi('DELETE', '/payments/kofi-tx-api-test')).status, 403);
  assert.equal((await adminApi('DELETE', '/payments/gibt-es-nicht')).status, 404);
});

test('Barzahlung braucht das Admin-Passwort', async () => {
  const res = await fetch(`${BASE}/api/admin/cash`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tableId: 1, amount: 10 }),
  });
  assert.equal(res.status, 401);
});
