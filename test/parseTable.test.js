import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTable } from '../src/parseTable.js';

const TABLES = Array.from({ length: 15 }, (_, i) => i + 1);

test('erkennt gängige Schreibweisen', () => {
  const cases = {
    'Tisch 7': 7,
    'tisch7': 7,
    'TISCH Nr. 7': 7,
    'Tisch-Nr 7': 7,
    'Tischnummer 7': 7,
    'T7': 7,
    't 12': 12,
    'Table #3': 3,
    'Tisch: 4 – alles Liebe!': 4,
    '7': 7,
    ' #9 ': 9,
    'Für euch ❤️ Tisch #11': 11,
    'Tisch sieben': 7,
    'tisch zwölf': 12,
  };
  for (const [note, expected] of Object.entries(cases)) {
    assert.equal(parseTable(note, TABLES), expected, note);
  }
});

test('Beträge im Text sind keine Tischnummer', () => {
  assert.equal(parseTable('50€ von Tisch 3', TABLES), 3);
  assert.equal(parseTable('Hier 50 Euro, wir sind 5', TABLES), 5);
  assert.equal(parseTable('100 EUR', TABLES), null);
});

test('gibt null zurück, wenn nichts Eindeutiges da ist', () => {
  assert.equal(parseTable('', TABLES), null);
  assert.equal(parseTable(undefined, TABLES), null);
  assert.equal(parseTable('Alles Gute euch beiden!', TABLES), null);
  assert.equal(parseTable('Tisch 3 und Tisch 4', TABLES), null);
  assert.equal(parseTable('Wir sind 3 von 8', TABLES), null);
});

test('unbekannte Tischnummern werden nicht akzeptiert', () => {
  assert.equal(parseTable('Tisch 42', TABLES), null);
  assert.equal(parseTable('Tisch 0', TABLES), null);
});

test('Wörter mit t am Anfang lösen keinen Treffer aus', () => {
  assert.equal(parseTable('toll 2026 hochzeit', TABLES), null);
  assert.equal(parseTable('tolle Party', TABLES), null);
});
