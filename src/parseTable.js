// Liest die Tischnummer aus dem PayPal-Verwendungszweck.
// Gibt die Tisch-ID zurück oder null, wenn nichts Eindeutiges gefunden wurde.

const NUMBER_WORDS = {
  eins: 1, ein: 1, eine: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, fuenf: 5,
  sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwölf: 12,
  zwoelf: 12, dreizehn: 13, vierzehn: 14, fünfzehn: 15, fuenfzehn: 15,
  sechzehn: 16, siebzehn: 17, achtzehn: 18, neunzehn: 19, zwanzig: 20,
};

const KEYWORD = String.raw`(?:tisch|table|tab|tisch-?nr|t)`;
const SEPARATOR = String.raw`\s*(?:nr\.?|nummer|no\.?)?\s*[#:.\-]?\s*`;

export function parseTable(note, validIds) {
  if (!note) return null;
  const text = String(note).toLowerCase().trim();
  const valid = new Set(validIds);
  const accept = (n) => (valid.has(n) ? n : null);

  // 1. "Tisch 7", "Tisch Nr. 7", "T7", "Table #7", "Tisch-7"
  const keywordDigits = [...text.matchAll(new RegExp(String.raw`\b${KEYWORD}${SEPARATOR}(\d{1,3})\b`, 'g'))]
    .map((m) => Number(m[1]));
  const uniqueKeyword = [...new Set(keywordDigits)];
  if (uniqueKeyword.length === 1) return accept(uniqueKeyword[0]);
  if (uniqueKeyword.length > 1) return null;

  // 2. "Tisch sieben"
  const wordMatch = text.match(new RegExp(String.raw`\b${KEYWORD}${SEPARATOR}([a-zäöü]+)\b`));
  if (wordMatch && NUMBER_WORDS[wordMatch[1]]) return accept(NUMBER_WORDS[wordMatch[1]]);

  // 3. Nur eine Zahl im ganzen Text, z. B. "7" oder "Alles Gute! 7"
  //    Beträge wie "50€" oder "50 euro" zählen nicht als Tischnummer.
  const withoutAmounts = text.replace(/\d+(?:[.,]\d+)?\s*(?:€|eur\b|euro\b)/g, ' ');
  const numbers = [...new Set((withoutAmounts.match(/\b\d{1,3}\b/g) || []).map(Number))];
  if (numbers.length === 1) return accept(numbers[0]);

  return null;
}
