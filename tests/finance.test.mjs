import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyse, latePenalty, penaltyRoom, solveRate } from '../public/js/finance.js';
import { ROUNDS } from '../public/js/quiz.js';

const base = { principal: 1_000_000, n: 3, interval: 'month', payment: 390_000, rate: null, fee: 50_000, feeWhen: 'start', late: null };
const near = (a, b, tolerance = 0.01) => assert.ok(Math.abs(a - b) <= tolerance, `${a} is not close to ${b}`);

test('the example offer', () => {
  const r = analyse(base);
  assert.equal(r.received, 950_000);
  assert.equal(r.extra, 220_000);
  assert.equal(r.totalPaid, 1_220_000);
  near(r.extraPct, 22);
  // The defining property of the rate: discounted instalments add up to the cash received.
  const i = r.periodicPct / 100;
  near(390_000 / (1 + i) + 390_000 / (1 + i) ** 2 + 390_000 / (1 + i) ** 3, 950_000);
  near(r.yearlyPct, ((1 + i) ** 12 - 1) * 100, 1e-6);
});

test('rates with known answers', () => {
  near(solveRate(1000, 1100, 1), 0.1, 1e-9);
  near(solveRate(1000, 576.190476190476, 2), 0.1, 1e-9); // annuity at 10%
  assert.equal(solveRate(900, 300, 3), 0);
  assert.equal(solveRate(1000, 300, 3), null);
  // The textbook case: 1% flat per month over a year is really about 21.46% per year.
  near(analyse({ ...base, n: 12, payment: 1_120_000 / 12, fee: 0 }).simpleYearlyPct, 21.46);
});

test('very expensive short loans still get a number', () => {
  const r = analyse({ ...base, n: 1, interval: 7, payment: 1_400_000, fee: 300_000 });
  near(r.periodicPct, 100, 1e-6);
  assert.ok(Number.isFinite(r.yearlyPct));
});

test('zero percent without fees costs nothing', () => {
  const r = analyse({ ...base, payment: null, rate: { pct: 0, per: 'month' }, fee: 0 });
  assert.equal(r.extra, 0);
  near(r.yearlyPct, 0, 1e-6);
});

test('a fee on every instalment is part of the cost', () => {
  const r = analyse({ ...base, fee: 10_000, feeWhen: 'each' });
  assert.equal(r.received, 1_000_000);
  assert.equal(r.payment, 400_000);
  assert.equal(r.extra, 200_000);
});

test('flat rates per month and per day', () => {
  near(analyse({ ...base, payment: null, rate: { pct: 5, per: 'month' }, fee: 0 }).extra, 150_000);
  near(analyse({ ...base, payment: null, rate: { pct: 0.2, per: 'day' }, fee: 0 }).extra, 180_000);
});

test("OJK's own worked example: 0.007% per day over seven months", () => {
  const r = analyse({ ...base, principal: 150_000_000, n: 7, payment: 152_000_000 / 7, fee: 350_000 });
  assert.equal(r.tenorDays, 210);
  assert.equal(r.capPct, 0.2);
  near(r.extra, 2_350_000);
  assert.equal(r.dailyPct.toFixed(3), '0.007');
  assert.equal(r.withinCap, true);
});

test('the daily limit: exactly on it passes, above it does not', () => {
  const at = (pct) => analyse({ ...base, payment: null, rate: { pct, per: 'day' }, fee: 0 }).withinCap;
  assert.equal(at(0.3), true);
  assert.equal(at(0.31), false);
  assert.equal(analyse({ ...base, n: 6, payment: 200_000 }).capPct, 0.3);
  assert.equal(analyse({ ...base, n: 7, payment: 200_000 }).capPct, 0.2);
});

test('numbers that cannot be right are refused, not calculated', () => {
  assert.equal(analyse({ ...base, payment: 300_000 }).reason, 'underpays');
  assert.equal(analyse({ ...base, fee: 1_000_000 }).reason, 'feeTooBig');
  assert.deepEqual(analyse({ ...base, principal: null, payment: null }).missing, ['principal', 'payment']);
  assert.equal(analyse({ ...base, payment: 333_333, fee: 0 }).ok, true); // rounded down by the shop
});

test('late payments', () => {
  const r = analyse(base);
  near(latePenalty(r, { type: 'pct', value: 0.5, base: 'instalment' }, 10), 19_500);
  near(latePenalty(r, { type: 'pct', value: 0.3, base: 'loan' }, 10), 30_000);
  assert.equal(latePenalty(r, { type: 'fixed', value: 50_000 }, 10), 50_000);
  assert.equal(latePenalty(r, { type: 'fixed', value: 50_000 }, 0), 0);
  assert.equal(penaltyRoom(r), 780_000);
});

test('saving the instalment instead', () => {
  assert.deepEqual(analyse(base).save, { periods: 3, left: 170_000 });
});

test('every quiz round has one clear winner, on cost and on yearly rate', () => {
  for (const round of ROUNDS) {
    const results = round.offers.map(analyse);
    const best = (key) => results.map((r) => r[key]).indexOf(Math.min(...results.map((r) => r[key])));
    assert.equal(best('extra'), round.answer, `${round.id} extra`);
    assert.equal(best('yearlyPct'), round.answer, `${round.id} yearly`);
    assert.equal(new Set(results.map((r) => Math.round(r.extra))).size, 3, `${round.id} has a tie`);
  }
});
