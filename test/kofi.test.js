import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readKofiBody, tokenMatches, toKofiPayment } from '../src/kofi.js';

const donation = {
  verification_token: 'geheim',
  message_id: 'msg-1',
  timestamp: '2026-12-20T19:30:00Z',
  type: 'Donation',
  is_public: false,
  from_name: 'Oma Erika',
  message: 'Tisch 4 – alles Liebe!',
  amount: '50.00',
  currency: 'EUR',
  kofi_transaction_id: 'tx-123',
};

test('liest das Formularfeld "data" und direktes JSON', () => {
  assert.deepEqual(readKofiBody({ data: JSON.stringify(donation) }), donation);
  assert.deepEqual(readKofiBody(donation), donation);
  assert.throws(() => readKofiBody({}));
  assert.throws(() => readKofiBody({ data: 'kein json' }));
});

test('prüft das Verification Token', () => {
  assert.equal(tokenMatches('geheim', 'geheim'), true);
  assert.equal(tokenMatches('falsch', 'geheim'), false);
  assert.equal(tokenMatches('geheim', ''), false);
  assert.equal(tokenMatches(undefined, 'geheim'), false);
});

test('macht aus einer Spende eine Zahlung', () => {
  assert.deepEqual(toKofiPayment(donation), {
    id: 'kofi-tx-123',
    source: 'kofi',
    amount: 50,
    currency: 'EUR',
    note: 'Tisch 4 – alles Liebe!',
    payer: 'Oma Erika',
    time: Date.parse('2026-12-20T19:30:00Z'),
  });
});

test('ignoriert Shop, Abos und kaputte Beträge', () => {
  assert.equal(toKofiPayment({ ...donation, type: 'Shop Order' }), null);
  assert.equal(toKofiPayment({ ...donation, type: 'Subscription' }), null);
  assert.equal(toKofiPayment({ ...donation, amount: '0.00' }), null);
  assert.equal(toKofiPayment({ ...donation, amount: 'abc' }), null);
});

test('nutzt message_id ohne Transaktions-ID und die aktuelle Zeit ohne Zeitstempel', () => {
  const p = toKofiPayment({ ...donation, kofi_transaction_id: undefined, timestamp: undefined });
  assert.equal(p.id, 'kofi-msg-1');
  assert.ok(Math.abs(p.time - Date.now()) < 5000);
});
