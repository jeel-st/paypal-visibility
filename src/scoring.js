// Berechnet die Rangliste. Alles ist offen sichtbar: Jeder Bonus und jeder
// Multiplikator wird auf der Leinwand mit angezeigt.
//
// Zahlungen und Joker werden chronologisch abgespielt, damit Happy Hour und
// Underdog-Boost sich nach dem Zeitpunkt der Überweisung richten (PayPal
// liefert Zahlungen teils verzögert).

export function resolvedTableId(payment) {
  return payment.manualTableId !== undefined ? payment.manualTableId : payment.parsedTableId;
}

function activeWindow(windows, time) {
  return windows.find((w) => w.start <= time && (w.end == null || time < w.end)) || null;
}

// until: nur Zahlungen und Joker bis zu diesem Zeitpunkt werten (Live beendet).
export function computeStandings(state, { until = Infinity } = {}) {
  const rows = new Map(
    state.tables.map((t) => [t.id, {
      id: t.id, name: t.name, euros: 0, points: 0, jokerPoints: 0, boostPoints: 0, count: 0,
    }]),
  );

  const timeline = [
    ...state.payments
      .filter((p) => p.currency === 'EUR' && rows.has(resolvedTableId(p)) && p.time <= until)
      .map((p) => ({ kind: 'payment', time: p.time, item: p })),
    ...state.jokers
      .filter((j) => rows.has(j.tableId) && j.time <= until)
      .map((j) => ({ kind: 'joker', time: j.time, item: j })),
  ].sort((a, b) => a.time - b.time);

  for (const entry of timeline) {
    if (entry.kind === 'joker') {
      const row = rows.get(entry.item.tableId);
      row.points += entry.item.points;
      row.jokerPoints += entry.item.points;
      continue;
    }

    const p = entry.item;
    const row = rows.get(resolvedTableId(p));
    let multiplier = 1;

    const happyHour = activeWindow(state.happyHours, p.time);
    if (happyHour) multiplier *= happyHour.multiplier;

    const underdog = activeWindow(state.underdogPeriods, p.time);
    if (underdog && isUnderdog(rows, row.id)) multiplier *= underdog.multiplier;

    const points = p.amount * multiplier;
    row.euros += p.amount;
    row.points += points;
    row.boostPoints += points - p.amount;
    row.count += 1;
  }

  const sorted = [...rows.values()].sort((a, b) => b.points - a.points || a.id - b.id);
  return sorted.map((r, i) => ({
    ...r,
    euros: round(r.euros),
    points: round(r.points),
    boostPoints: round(r.boostPoints),
    rank: i + 1,
  }));
}

// Underdog = Tisch(e) mit den wenigsten Punkten, solange nicht alle gleichauf sind.
export function isUnderdog(rows, tableId) {
  const points = [...rows.values()].map((r) => r.points);
  const min = Math.min(...points);
  const max = Math.max(...points);
  return min < max && rows.get(tableId).points === min;
}

function round(n) {
  return Math.round(n * 100) / 100;
}
