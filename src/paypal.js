// Holt eingehende Zahlungen über die PayPal Transaction Search API.
// Doku: https://developer.paypal.com/docs/api/transaction-search/v1/
//
// Achtung: PayPal listet Transaktionen dort laut Doku mit bis zu ~3 Stunden
// Verzögerung. Für die Feier also unbedingt vorher mit echten Testüberweisungen
// ausprobieren, wie schnell das bei eurem Konto tatsächlich ist.

const MAX_RANGE_MS = 31 * 24 * 3600_000;

export function startPaypalPoller({ clientId, clientSecret, apiBase, startDate, intervalMs, onPayments, onStatus }) {
  let token = null;
  let tokenExpires = 0;

  async function getToken() {
    if (token && Date.now() < tokenExpires - 60_000) return token;
    const res = await fetch(`${apiBase}/v1/oauth2/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    });
    if (!res.ok) throw new Error(`OAuth fehlgeschlagen: ${res.status} ${await res.text()}`);
    const data = await res.json();
    token = data.access_token;
    tokenExpires = Date.now() + data.expires_in * 1000;
    return token;
  }

  async function fetchPage(start, end, page) {
    const params = new URLSearchParams({
      start_date: start.toISOString(),
      end_date: end.toISOString(),
      fields: 'transaction_info,payer_info',
      page_size: '500',
      page: String(page),
    });
    const res = await fetch(`${apiBase}/v1/reporting/transactions?${params}`, {
      headers: { Authorization: `Bearer ${await getToken()}` },
    });
    if (!res.ok) throw new Error(`Transaction Search fehlgeschlagen: ${res.status} ${await res.text()}`);
    return res.json();
  }

  async function poll() {
    const end = new Date();
    const start = new Date(Math.max(startDate.getTime(), end.getTime() - MAX_RANGE_MS));
    const payments = [];
    let page = 1;
    let totalPages = 1;
    do {
      const data = await fetchPage(start, end, page);
      totalPages = data.total_pages || 1;
      for (const detail of data.transaction_details || []) {
        const payment = toPayment(detail);
        if (payment) payments.push(payment);
      }
      page += 1;
    } while (page <= totalPages);
    onPayments(payments);
  }

  async function loop() {
    try {
      await poll();
      onStatus({ lastSync: Date.now(), lastError: null });
    } catch (err) {
      console.error('PayPal-Abfrage:', err.message);
      onStatus({ lastError: err.message });
    }
    setTimeout(loop, intervalMs);
  }

  console.log(`💳 PayPal-Abfrage aktiv (${apiBase}), alle ${intervalMs / 1000}s ab ${startDate.toISOString()}`);
  loop();
}

// Nur erfolgreiche Zahlungseingänge (positiver Betrag) zählen.
export function toPayment(detail) {
  const info = detail.transaction_info || {};
  const amount = Number(info.transaction_amount?.value);
  if (!(amount > 0) || info.transaction_status !== 'S') return null;
  const name = detail.payer_info?.payer_name;
  return {
    id: `pp-${info.transaction_id}`,
    source: 'paypal',
    amount,
    currency: info.transaction_amount.currency_code,
    note: info.transaction_note || info.transaction_subject || '',
    payer: name?.given_name || name?.alternate_full_name || 'Gast',
    time: new Date(info.transaction_initiation_date).getTime(),
  };
}
