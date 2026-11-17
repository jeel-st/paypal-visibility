import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeStandings } from '../src/scoring.js';
import { toPayment } from '../src/paypal.js';

function baseState(overrides = {}) {
  return {
    tables: [{ id: 1, name: 'Tisch 1' }, { id: 2, name: 'Tisch 2' }, { id: 3, name: 'Tisch 3' }],
    payments: [],
    jokers: [],
    happyHours: [],
    underdogPeriods: [],
    ...overrides,
  };
}

const pay = (id, tableId, amount, time, extra = {}) => ({ id, parsedTableId: tableId, amount, currency: 'EUR', time, ...extra });
const byId = (standings) => Object.fromEntries(standings.map((s) => [s.id, s]));

test('summiert Zahlungen pro Tisch und sortiert', () => {
  const s = computeStandings(baseState({
    payments: [pay('a', 1, 20, 1), pay('b', 2, 50, 2), pay('c', 1, 10, 3)],
  }));
  assert.deepEqual(s.map((r) => [r.id, r.euros, r.points, r.rank]), [[2, 50, 50, 1], [1, 30, 30, 2], [3, 0, 0, 3]]);
});

test('manuelle Zuordnung schlägt die erkannte Tischnummer', () => {
  const s = byId(computeStandings(baseState({
    payments: [pay('a', null, 20, 1, { manualTableId: 3 }), pay('b', 1, 10, 2, { manualTableId: null })],
  })));
  assert.equal(s[3].euros, 20);
  assert.equal(s[1].euros, 0);
});

test('Fremdwährungen und unbekannte Tische zählen nicht', () => {
  const s = byId(computeStandings(baseState({
    payments: [pay('a', 1, 20, 1, { currency: 'USD' }), pay('b', 9, 20, 2)],
  })));
  assert.equal(s[1].points, 0);
});

test('Happy Hour zählt nach Zahlungszeitpunkt', () => {
  const s = byId(computeStandings(baseState({
    happyHours: [{ start: 100, end: 200, multiplier: 2 }],
    payments: [pay('a', 1, 10, 50), pay('b', 1, 10, 150), pay('c', 1, 10, 200)],
  })));
  assert.equal(s[1].euros, 30);
  assert.equal(s[1].points, 40);
  assert.equal(s[1].boostPoints, 10);
});

test('Joker zählt als sichtbare Bonuspunkte', () => {
  const s = byId(computeStandings(baseState({
    payments: [pay('a', 2, 30, 1)],
    jokers: [{ tableId: 1, points: 50, time: 2 }],
  })));
  assert.equal(s[1].points, 50);
  assert.equal(s[1].jokerPoints, 50);
  assert.equal(s[1].euros, 0);
  assert.equal(s[1].rank, 1);
});

test('Underdog-Boost greift nur für den letzten Platz', () => {
  const s = byId(computeStandings(baseState({
    underdogPeriods: [{ start: 0, end: null, multiplier: 1.5 }],
    payments: [
      pay('a', 1, 10, 1), // alle gleichauf → kein Boost
      pay('b', 2, 20, 2), // Tisch 2 und 3 teilen den letzten Platz → Boost
      pay('c', 3, 10, 3), // Tisch 3 allein letzter → Boost
    ],
  })));
  assert.equal(s[1].points, 10);
  assert.equal(s[2].points, 30);
  assert.equal(s[3].points, 15);
});

test('toPayment liest PayPal-Transaktionen und ignoriert Ausgänge', () => {
  const incoming = toPayment({
    transaction_info: {
      transaction_id: 'ABC',
      transaction_status: 'S',
      transaction_amount: { currency_code: 'EUR', value: '50.00' },
      transaction_note: 'Tisch 4',
      transaction_initiation_date: '2026-10-28T20:00:00+0000',
    },
    payer_info: { payer_name: { given_name: 'Anna' } },
  });
  assert.equal(incoming.id, 'pp-ABC');
  assert.equal(incoming.amount, 50);
  assert.equal(incoming.note, 'Tisch 4');
  assert.equal(incoming.payer, 'Anna');
  assert.equal(incoming.time, Date.parse('2026-10-28T20:00:00Z'));

  assert.equal(toPayment({ transaction_info: { transaction_status: 'S', transaction_amount: { value: '-20.00' } } }), null);
  assert.equal(toPayment({ transaction_info: { transaction_status: 'P', transaction_amount: { value: '20.00' } } }), null);
});

test('until friert die Wertung zum Live-Ende ein', () => {
  const state = baseState({
    payments: [pay('a', 1, 20, 100), pay('b', 2, 50, 300)],
    jokers: [{ tableId: 3, points: 30, time: 250 }],
  });
  const frozen = byId(computeStandings(state, { until: 200 }));
  assert.equal(frozen[1].points, 20);
  assert.equal(frozen[2].points, 0);
  assert.equal(frozen[3].points, 0);
  assert.equal(byId(computeStandings(state))[2].points, 50);
});
