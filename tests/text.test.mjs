import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseAmount, parseOffer, toNumber } from '../public/js/parse.js';
import { findTraps } from '../public/js/traps.js';

const pick = (text, ...keys) => { const o = parseOffer(text); return keys.map((k) => o[k]); };

test('numbers the Indonesian and the English way', () => {
  for (const [raw, value] of [['1.000.000', 1e6], ['1,000,000', 1e6], ['1,5', 1.5], ['1.5', 1.5], ['390.000', 390000], ['1.250,50', 1250.5], ['1,250.50', 1250.5]]) {
    assert.equal(toNumber(raw), value, raw);
  }
  for (const [raw, value] of [['1jt', 1e6], ['1,5 juta', 1.5e6], ['Rp390 ribu', 390000], ['Rp 50.000', 50000], ['$90', 90], ['abc', null], ['', null]]) {
    assert.equal(parseAmount(raw), value, raw);
  }
});

test('offers people really write', () => {
  const cases = [
    ['Rp1 juta, cicil 3x Rp390 ribu, admin Rp50 ribu', [1e6, 3, 390000, 50000]],
    ['Pinjaman 1jt cicilan 3x390rb admin 50rb', [1e6, 3, 390000, 50000]],
    ['HP harga Rp 2.400.000. Cicilan Rp 450.000 per bulan selama 6 bulan. Biaya admin 5%', [2.4e6, 6, 450000, 120000]],
    ['Borrow $300, 4 payments of $90 every two weeks, $15 fee', [300, 4, 90, 15]],
    ['Laptop Rp6.000.000, 12 x Rp575.000, tanpa biaya admin', [6e6, 12, 575000, 0]],
  ];
  for (const [text, expected] of cases) assert.deepEqual(pick(text, 'principal', 'n', 'payment', 'fee'), expected, text);
  assert.equal(parseOffer(cases[3][0]).interval, 14);
  assert.equal(parseOffer(cases[3][0]).currency, 'USD');
});

test('one repayment at the end', () => {
  assert.deepEqual(pick('Pinjam Rp1.000.000, potongan admin Rp150.000, kembalikan Rp1.200.000 dalam 30 hari', 'principal', 'n', 'payment', 'fee', 'interval'),
    [1e6, 1, 1.2e6, 150000, 30]);
});

test('advertised rates', () => {
  assert.deepEqual(pick('Limit Rp3 juta, bunga 2,95% per bulan, tenor 6 bulan', 'principal', 'n', 'payment', 'rate'),
    [3e6, 6, null, { pct: 2.95, per: 'month' }]);
  assert.deepEqual(parseOffer('Pinjaman 1 juta bunga cuma 0,3% per hari selama 60 hari').rate, { pct: 0.3, per: 'day' });
});

test('late fees are not mistaken for the admin fee', () => {
  const o = parseOffer('Pinjaman 1 juta, 3x 390 ribu, biaya admin 50 ribu. Denda keterlambatan 0,5% per hari');
  assert.deepEqual([o.fee, o.late], [50000, { type: 'pct', value: 0.5, base: 'instalment' }]);
  assert.deepEqual(parseOffer('Loan $300, 3x $110, late fee $25').late, { type: 'fixed', value: 25, base: 'instalment' });
});

test('a fee on every instalment', () => {
  assert.deepEqual(pick('Harga 1 juta, 3x 350 ribu, admin 10 ribu per cicilan', 'fee', 'feeWhen'), [10000, 'each']);
});

test('messier texts', () => {
  const cases = [
    ['pinjam 500rb balikin 650rb 14 hari', [500000, 1, 650000, 0, 14]],
    ['Total pinjaman Rp 3.000.000, diterima Rp 2.700.000, angsuran Rp 600.000 x 6', [3e6, 6, 600000, 300000, 'month']],
    ['Harga normal Rp 4.500.000 DP 500rb cicilan 12 bulan x Rp 399.000', [4e6, 12, 399000, 0, 'month']],
    ['Price $600, down payment $100, 5 payments of $110', [500, 5, 110, 0, 'month']],
    ['Pay in 3 interest-free payments of $50. Price $150', [150, 3, 50, 0, 'month']],
    ['Pinjaman Rp 1.500.000\nTenor: 3 bulan\nAngsuran per bulan: Rp 575.000\nBiaya admin: Rp 75.000', [1.5e6, 3, 575000, 75000, 'month']],
  ];
  for (const [text, expected] of cases) assert.deepEqual(pick(text, 'principal', 'n', 'payment', 'fee', 'interval'), expected, text);
});

test('a yearly rate is not taken for a monthly one', () => {
  for (const text of ['Pinjaman 10 juta bunga 24% per tahun, 12 bulan', 'Loan $500, interest 24% per year, 12 months', 'Loan $500, interest 24% p.a., 12 months']) {
    assert.deepEqual(parseOffer(text).rate, { pct: 2, per: 'month' }, text);
  }
});

test('text without an offer gives nothing, quickly', () => {
  assert.deepEqual(pick('halo apa kabar', 'principal', 'n', 'payment'), [null, null, null]);
  const start = performance.now();
  parseOffer('1.'.repeat(5000));
  findTraps('akses '.repeat(2000));
  assert.ok(performance.now() - start < 1000);
});

test('clauses worth a second look', () => {
  const ids = (text) => findTraps(text).map((t) => t.id);
  assert.deepEqual(ids('Aplikasi dapat mengakses kontak dan galeri Anda.'), ['contacts']);
  assert.deepEqual(ids('Transfer biaya jaminan Rp200.000 sebelum dana cair'), ['payFirst']);
  assert.deepEqual(ids('We may contact your family and employer if you pay late.'), ['shaming']);
  assert.deepEqual(ids('Bunga dapat berubah sewaktu-waktu tanpa pemberitahuan.'), ['change']);
  assert.deepEqual(ids('Denda keterlambatan 0,5% per hari'), ['dailyPenalty']);
  assert.deepEqual(ids('Cicilan 0% untuk semua produk'), ['zero']);
  assert.deepEqual(ids('Pinjaman diperpanjang otomatis'), ['rollover']);
  assert.deepEqual(ids('Pasti cair, tanpa BI checking!'), ['guaranteed']);
});

test('harmless sentences are left alone', () => {
  for (const text of ['Kami tidak mengakses kontak Anda.', 'We never access your contacts.', 'Bunga 10% per tahun, tanpa biaya admin.',
    'Hubungi layanan pelanggan kami di jam kerja.', 'Bayar cicilan tepat waktu setiap bulan.']) {
    assert.deepEqual(findTraps(text), [], text);
  }
});

test('the serious ones come first and quotes keep their capitals', () => {
  const found = findTraps('Promo terbatas! Kami MENGAKSES Kontak Anda.');
  assert.deepEqual(found.map((t) => t.id), ['contacts', 'rush']);
  assert.equal(found[0].quote, 'MENGAKSES Kontak');
});
