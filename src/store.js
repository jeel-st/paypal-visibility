// Einfacher Zustandsspeicher mit JSON-Datei, damit nach einem Neustart
// (Laptop-Akku, WLAN-Wackler) nichts verloren geht.

import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_STATE = {
  tables: [],
  payments: [],
  jokers: [],
  happyHours: [],
  underdogPeriods: [],
  revealed: true,
  finishedAt: null, // gesetzt = Live beendet, Wertung eingefroren
  paypal: { lastSync: null, lastError: null },
  kofi: { lastWebhook: null, lastType: null },
};

export function createStore(file, { tableCount }) {
  let state = load(file);
  if (state.tables.length === 0) {
    state.tables = Array.from({ length: tableCount }, (_, i) => ({ id: i + 1, name: `Tisch ${i + 1}` }));
    save();
  }

  function load(f) {
    try {
      return { ...structuredClone(DEFAULT_STATE), ...JSON.parse(fs.readFileSync(f, 'utf8')) };
    } catch (err) {
      if (err.code !== 'ENOENT') console.error(`Konnte ${f} nicht lesen, starte leer:`, err.message);
      return structuredClone(DEFAULT_STATE);
    }
  }

  function save() {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
    fs.renameSync(tmp, file);
  }

  return {
    get: () => state,
    update(mutator) {
      const result = mutator(state);
      save();
      return result;
    },
    reset() {
      state = { ...structuredClone(DEFAULT_STATE), tables: state.tables };
      save();
    },
  };
}
