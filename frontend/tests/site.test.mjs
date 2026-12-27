import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { analyse } from '../src/lib/finance.js';
import { toForm, toLate, toLateForm, toOffer } from '../src/lib/form.js';
import { TEXT } from '../src/lib/texts.js';
import { parseOffer } from '../src/lib/parse.js';
import { ROUNDS } from '../src/lib/quiz.js';
import { findTraps, TRAPS } from '../src/lib/traps.js';

test('every risk and every quiz round has its texts', () => {
  assert.deepEqual(Object.keys(TEXT.traps).sort(), TRAPS.map((x) => x.id).sort());
  assert.deepEqual(Object.keys(TEXT.lessons).sort(), ROUNDS.map((x) => x.id).sort());
});

test('every text the page asks for exists, and every text is used', () => {
  const files = ['App.jsx', 'lib/format.js', ...readdirSync(new URL('../src/components/', import.meta.url)).map((name) => `components/${name}`)];
  const code = files.map((name) => readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8')).join('\n');
  const asked = new Set([...code.matchAll(/\bt\.(\w+)/g)].map(([, key]) => key));
  for (const key of asked) assert.ok(key in TEXT, key);
  const byLevel = ['danger', 'warn']; // t[level]
  assert.deepEqual(Object.keys(TEXT).filter((key) => !asked.has(key) && !byLevel.includes(key)), []);
});

test('the form keeps every number of an offer', () => {
  for (const offer of [...TEXT.examples.map(([, text]) => parseOffer(text)), ...ROUNDS.flatMap((round) => round.offers)]) {
    const { principal, n, interval, payment, rate, fee, feeWhen } = offer;
    assert.deepEqual(toOffer(toForm(offer)), { principal, n, interval, payment, rate: payment ? null : rate, fee: fee ?? 0, feeWhen });
    if (offer.late) assert.equal(toLate(toLateForm(offer.late)).value, offer.late.value);
  }
  assert.equal(toOffer({ ...toForm(parseOffer('')), n: 'x' }).n, null);
  assert.equal(toLate({ kind: 'loan', value: '' }), null);
});

// The page is in English, but it also has to read offers in Indonesian: the same examples again.
const INDONESIAN = [
  'Pinjaman kilat Rp5.000.000, 5x Rp1.100.000. Pasti cair, tanpa BI checking! Chat via WhatsApp. Transfer jaminan Rp200.000 sebelum dana cair. Aplikasi akan mengakses kontak Anda dan kami dapat menghubungi keluarga jika terlambat.',
  'Perjanjian pinjaman. Pemberi pinjaman memberikan pinjaman Rp3.000.000 kepada peminjam. Pinjaman dibayar dalam 6 cicilan Rp590.000 setiap bulan. Pembayaran dilakukan lewat aplikasi atau kantor cabang. Semua biaya dijelaskan sebelum tanda tangan. Untuk mempercepat layanan, aplikasi membaca daftar kontak dan foto di HP peminjam. Salinan perjanjian dikirim lewat email. Denda keterlambatan 0,3% per hari. Pemberi pinjaman dapat mengubah syarat ini sewaktu-waktu tanpa pemberitahuan. Jika peminjam tidak menjawab, kami memberi tahu keluarga dan atasan. Pertanyaan dapat disampaikan di aplikasi pukul 08.00 sampai 17.00.',
  'HP baru hari ini! Harga Rp1.000.000, cicil 3x Rp390.000, biaya admin Rp50.000. Denda keterlambatan 0,5% per hari.',
  'Pinjam Rp1.000.000, biaya admin Rp150.000 dipotong dari pinjaman. Kembalikan Rp1.200.000 dalam 30 hari. Pinjaman diperpanjang otomatis jika belum lunas.',
  'Cicilan 0%! Laptop harga Rp6.000.000, 6x Rp1.000.000. Biaya admin 7%. Hari ini saja!',
  'Limit pinjaman Rp3.000.000, bunga cuma 0,2% per hari, tenor 6 bulan. Biaya admin 3%.',
];

test('every example can be calculated and shows what it should', () => {
  const read = (texts) => texts.map((text) => {
    const offer = parseOffer(text);
    return { r: analyse(offer), late: offer.late, traps: findTraps(text).map((x) => x.id) };
  });
  const [en, id] = [read(TEXT.examples.map(([, text]) => text)), read(INDONESIAN)];
  for (const x of [...en, ...id]) assert.ok(x.r.ok, JSON.stringify(x.r));
  for (let i = 0; i < 5; i++) {
    assert.equal(en[i].r.extra, id[i].r.extra, `example ${i}`);
    assert.deepEqual(en[i].late, id[i].late);
    assert.deepEqual(en[i].traps, id[i].traps, `example ${i}`);
  }
  assert.equal(en[0].traps.filter((x) => ['contacts', 'payFirst', 'shaming', 'guaranteed'].includes(x)).length, 4);
  assert.equal(en[1].r.extra, 540_000);
  assert.deepEqual(en[1].traps, ['contacts', 'shaming', 'change', 'dailyPenalty']);
  assert.equal(en[2].r.extra, 220_000);
  assert.equal(en[3].r.extra, 350_000);
  assert.equal(en[3].r.withinCap, false);
  assert.equal(Math.round(en[4].r.extra), 420_000);
  assert.equal(en[5].r.extra, 30);
  assert.deepEqual(en[5].late, { type: 'fixed', value: 15, base: 'instalment' });
  assert.equal(Math.round(id[5].r.extra), 1_170_000); // 0.2% x 180 days on 3 million, plus 3%
});

test('the claim on the method page: 3% flat over a year is about 5% a month', () => {
  const r = analyse({ principal: 1_000_000, n: 12, interval: 'month', payment: null, rate: { pct: 3, per: 'month' }, fee: 0 });
  assert.ok(Math.abs(r.periodicPct - 5) < 0.2, String(r.periodicPct));
});
