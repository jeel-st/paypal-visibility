// Ko-fi-Webhook: Ko-fi schickt bei jeder Zahlung einen POST (Formular) mit
// einem Feld "data", das JSON enthält, u. a.:
//   verification_token, message_id, timestamp, type ("Donation", "Subscription",
//   "Shop Order", "Commission"), from_name, message, amount ("5.00"), currency,
//   kofi_transaction_id, is_public
// Das Geld geht direkt auf das verknüpfte PayPal-Konto, die App zählt nur mit.

import crypto from 'node:crypto';

// Nur Trinkgelder/Spenden zählen für die Tischwette.
const COUNTED_TYPES = new Set(['Donation']);

// Liest den Webhook-Body (Formularfeld "data" oder direkt JSON).
export function readKofiBody(body) {
  if (body && typeof body.data === 'string') return JSON.parse(body.data);
  if (body && typeof body === 'object' && body.verification_token) return body;
  throw new Error('Kein Ko-fi-Payload gefunden');
}

export function tokenMatches(received, expected) {
  if (typeof received !== 'string' || !expected) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Ko-fi-Payload → Zahlung im Format der App, oder null, wenn sie nicht zählt.
export function toKofiPayment(data) {
  if (!COUNTED_TYPES.has(data.type)) return null;
  const amount = Number(String(data.amount ?? '').replace(',', '.'));
  if (!(amount > 0)) return null;
  const id = data.kofi_transaction_id || data.message_id;
  if (!id) return null;
  const time = Date.parse(data.timestamp);
  return {
    id: `kofi-${id}`,
    source: 'kofi',
    amount: Math.round(amount * 100) / 100,
    currency: String(data.currency || 'EUR').toUpperCase(),
    note: String(data.message || ''),
    payer: String(data.from_name || 'Gast'),
    time: Number.isFinite(time) ? time : Date.now(),
  };
}
