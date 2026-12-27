// In every round all offers have the same loan and the same schedule, so "cheapest" has one answer.
// The tests check that the marked answer has both the lowest extra cost and the lowest yearly rate.
const month = (principal, n, rest) => ({ principal, n, interval: 'month', payment: null, rate: null, fee: 0, feeWhen: 'start', late: null, currency: 'IDR', ...rest });
const rate = (pct, per = 'month') => ({ pct, per });

export const ROUNDS = [
  { id: 'zero', answer: 1, offers: [
    month(1_000_000, 3, { rate: rate(0), fee: 150_000 }),
    month(1_000_000, 3, { rate: rate(3) }),
    month(1_000_000, 3, { rate: rate(2), fee: 20_000, feeWhen: 'each' }),
  ] },
  { id: 'daily', answer: 0, offers: [
    month(1_000_000, 3, { rate: rate(5) }),
    month(1_000_000, 3, { rate: rate(0.2, 'day') }),
    month(1_000_000, 3, { payment: 390_000 }),
  ] },
  { id: 'each', answer: 2, offers: [
    month(2_400_000, 6, { rate: rate(2) }),
    month(2_400_000, 6, { rate: rate(1.5), fee: 25_000, feeWhen: 'each' }),
    month(2_400_000, 6, { rate: rate(0), fee: 180_000 }),
  ] },
  { id: 'weekly', answer: 0, offers: [
    { ...month(600_000, 4, { payment: 159_000 }), interval: 7 },
    { ...month(600_000, 4, { payment: 155_000, fee: 30_000 }), interval: 7 },
    { ...month(600_000, 4, { payment: 165_000 }), interval: 7 },
  ] },
  { id: 'short', answer: 1, offers: [
    month(2_000_000, 1, { rate: rate(0.3, 'day') }),
    month(2_000_000, 1, { rate: rate(3), fee: 100_000 }),
    month(2_000_000, 1, { payment: 2_200_000 }),
  ] },
];
