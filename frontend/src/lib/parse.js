// Reads an offer written in Indonesian or English. It only picks up what is written; the visitor
// checks the numbers in the form before trusting the result.

const UNITS = { juta: 1e6, jt: 1e6, million: 1e6, m: 1e6, ribu: 1e3, rb: 1e3, thousand: 1e3, k: 1e3 };
const NUMBER = String.raw`\d+(?:[.,]\d+)*`;
const AMOUNT = String.raw`(rp|idr|usd|us\$|\$)?\.?\s*(${NUMBER})\s*(juta|jt|million|ribu|rb|thousand|k|m)?(?![\w%])`;

/** "1.000.000", "1,000,000", "1,5" and "1.5" all mean what the writer meant. */
export function toNumber(raw) {
  const text = String(raw).trim();
  if (/^\d{1,3}([.,])\d{3}(\1\d{3})*$/.test(text)) return Number(text.replace(/[.,]/g, ''));
  const last = Math.max(text.lastIndexOf('.'), text.lastIndexOf(','));
  if (last < 0) return Number(text);
  return Number(`${text.slice(0, last).replace(/[.,]/g, '')}.${text.slice(last + 1)}`);
}

const percent = (raw) => Number(raw.replace(',', '.'));

/** One amount typed in a form field: "1jt", "390 ribu", "Rp50.000". Null when it is not an amount. */
export function parseAmount(raw) {
  const m = new RegExp(`^\\s*${AMOUNT}\\s*$`, 'i').exec(String(raw));
  return m ? toNumber(m[2]) * (UNITS[(m[3] || '').toLowerCase()] || 1) : null;
}

const KEYWORDS = [
  ['late', /denda|telat|terlambat|keterlambatan|penalt[iy]|late(?: (?:fees?|charges?|payments?))?|overdue/g],
  ['fee', /admin(?:istrasi)?|biaya|provisi|potongan|dipotong|fees?\b|charge/g],
  ['rate', /bunga|interest|margin/g],
  ['received', /diterima|terima bersih|you (?:get|receive)|received|disbursed/g],
  ['down', /\bdp\b|uang muka|down ?payment/g],
  ['repay', /kembali(?:kan)?|balikin|pengembalian|bayar|lunas|repay(?:ment)?|pay back|payback/g],
  ['pay', /cicil(?:an)?|angsur(?:an)?|instal?lments?|payments?/g],
  ['principal', /pinjam(?:an)?|limit|harga|cair|pokok|plafon|loan|borrow|price|credit of|get\b|dapat/g],
];

const MONTH = String.raw`(?:bulan|bln|months?|mo)\b`;
const WEEK = String.raw`(?:minggu|weeks?|wk)\b`;
const DAY = String.raw`(?:hari|days?)\b`;
const PER = String.raw`(?:\/|per|se|a|an|each|every|tiap|setiap)\s*`;

export function parseOffer(input) {
  const text = String(input).slice(0, 6000).toLowerCase().replace(/[\u00a0\t]/g, ' ').replace(/×/g, 'x').replace(/\bp\.a\.?/g, 'per year');
  const offer = {
    principal: null, n: null, interval: 'month', payment: null, rate: null, fee: 0, feeWhen: 'start', late: null,
    currency: /\$|\busd\b/.test(text) && !/\brp|\bidr\b/.test(text) ? 'USD' : 'IDR',
  };
  const plain = [];
  const repays = [];
  let feePct = null;
  let received = null;
  let down = 0;

  // Commas and full stops end a clause only when they are not inside a number.
  for (const clause of text.split(/[,.](?!\d)|[;\n]|\+/)) {
    const all = KEYWORDS.flatMap(([kind, re]) => [...clause.matchAll(re)].map((m) => ({ kind, at: m.index, end: m.index + m[0].length })));
    // "late fee" and "down payment" are one thing each, not also a fee or an instalment.
    const marks = all.filter((m) => m.kind === 'late' || m.kind === 'down' || !all.some((l) => (l.kind === 'late' || l.kind === 'down') && m.at >= l.at && m.at < l.end));
    const kindAt = (index) => {
      const before = marks.filter((m) => m.at < index).sort((a, b) => b.at - a.at)[0];
      return before?.kind ?? marks.filter((m) => m.at > index).sort((a, b) => a.at - b.at)[0]?.kind ?? null;
    };
    const perDay = (rest) => new RegExp(`^\\s*(?:\\/|per|se|a|each|every|tiap|setiap)?\\s*(?:hari|day|daily)`).test(rest);
    const each = new RegExp(`${PER}(?:cicilan|angsuran|instal?lment|payment|bulan|bln|month|minggu|week)`).test(clause);

    for (const m of clause.matchAll(new RegExp(`(${NUMBER})\\s*%`, 'g'))) {
      const value = percent(m[1]);
      const rest = clause.slice(m.index + m[0].length);
      const kind = kindAt(m.index);
      if (kind === 'late') offer.late = { type: 'pct', value, base: /pokok|pinjaman|loan|principal/.test(rest) ? 'loan' : 'instalment' };
      else if (kind === 'fee') { feePct = value; if (each) offer.feeWhen = 'each'; }
      else if (kind === 'rate' || value === 0) {
        const yearly = /^\s*(?:flat\s*)?(?:(?:\/|per|se|a|each)\s*(?:tahun|thn|year|annum))/.test(rest);
        offer.rate ??= { pct: yearly ? value / 12 : value, per: perDay(rest) ? 'day' : 'month' };
      }
    }

    // "3x Rp390 ribu", "3 kali cicilan 390rb", "4 payments of $90"
    const times = new RegExp(`(\\d{1,3})\\s*(?:x|kali|cicilan|angsuran|(?:[a-z-]+ ){0,2}(?:instal?lments?|payments?))\\s*(?:cicilan|angsuran|of|@|sebesar|masing-masing|\\s)*${AMOUNT}`).exec(clause);
    let used = null;
    if (times && times[3]) {
      offer.n = Number(times[1]);
      offer.payment = toNumber(times[3]) * (UNITS[times[4]] || 1);
      used = [times.index, times.index + times[0].length];
    }

    for (const m of clause.matchAll(new RegExp(`(?<![\\w.,])${AMOUNT}`, 'g'))) {
      if (used && m.index >= used[0] && m.index < used[1]) continue;
      const rest = clause.slice(m.index + m[0].length);
      const value = toNumber(m[2]) * (UNITS[m[3]] || 1);
      const isCount = !m[1] && !m[3] && (value < 1000 || new RegExp(`^\\s*(?:x|kali|${MONTH}|${WEEK}|${DAY})`).test(rest));
      if (isCount || !(value > 0)) continue;
      const kind = kindAt(m.index);
      const back = /^\s*(?:x|kali)\s*(\d{1,3})\b/.exec(rest);
      if (back) { offer.payment = value; offer.n = Number(back[1]); }
      else if (kind === 'late') offer.late ??= { type: 'fixed', value, base: 'instalment' };
      else if (kind === 'received') received ??= value;
      else if (kind === 'down') down = value;
      else if (kind === 'fee') { offer.fee += value; if (each) offer.feeWhen = 'each'; }
      else if (new RegExp(`^\\s*${PER}(?:${MONTH}|${WEEK})`).test(rest) || kind === 'pay') offer.payment ??= value;
      else if (kind === 'repay') repays.push(value);
      else plain.push({ value, named: kind === 'principal' });
    }
  }

  offer.principal = (plain.find((p) => p.named) ?? plain[0])?.value ?? null;
  if (down && offer.principal > down) offer.principal -= down;
  // A gap between the loan and the money received is a fee, whatever the ad calls it.
  if (received && !offer.fee && feePct === null && received < offer.principal) offer.fee = offer.principal - received;
  if (feePct !== null && offer.principal) offer.fee += (offer.principal * feePct) / 100;

  const weeks = /\b(?:2|two|dua)[\s-]*(?:minggu|weeks?)\b|biweekly|fortnight/.test(text) && offer.n;
  if (weeks) offer.interval = 14;
  else if (new RegExp(`${PER}${WEEK}|mingguan|weekly`).test(text)) offer.interval = 7;

  const span = (unit) => new RegExp(`(\\d{1,3})[\\s-]*${unit}`).exec(text);
  if (!offer.n) {
    const months = span(MONTH) ?? /(\d{1,3})\s*(?:x|kali)\b/.exec(text);
    const inWeeks = span(WEEK);
    const days = span(DAY);
    if (repays.length && !offer.payment) {
      // One repayment at the end: "kembali Rp1,2 juta setelah 30 hari".
      offer.n = 1;
      offer.payment = repays[0];
      offer.interval = days ? Number(days[1]) : inWeeks ? Number(inWeeks[1]) * 7 : months ? Number(months[1]) * 30 : 30;
    } else if (offer.interval === 7 && inWeeks) offer.n = Number(inWeeks[1]);
    else if (months) offer.n = Number(months[1]);
    else if (days) { offer.n = 1; offer.interval = Number(days[1]); }
  }
  return offer;
}
