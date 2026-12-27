// All the money maths. Plain formulas, no AI, no network, so every number can be tested.
//
// An offer:
//   principal   loan or price in the agreement
//   n           number of instalments
//   interval    'month' or a number of days between instalments
//   payment     one instalment, or null when the offer only gives a rate
//   rate        { pct, per: 'month' | 'day' } advertised flat rate, used when payment is null
//   fee         admin fee amount, and feeWhen: 'start' (paid or cut at the start) | 'each' (with every instalment)
//   late        { type: 'pct' | 'fixed', value, base: 'instalment' | 'loan' } or null when not stated

/** OJK counts a month as 30 days in its own worked examples. */
export const intervalDays = (interval) => (interval === 'month' ? 30 : interval);
export const periodsPerYear = (interval) => (interval === 'month' ? 12 : 365 / interval);

/** Instalment under a flat rate: interest is charged on the full loan for the whole term. */
export function flatPayment(principal, n, interval, rate) {
  const units = rate.per === 'day' ? n * intervalDays(interval) : (n * intervalDays(interval)) / 30;
  return (principal * (1 + (rate.pct / 100) * units)) / n;
}

/**
 * The rate per period at which the instalments are worth exactly the cash received (the IRR).
 * Bisection: the present value only ever falls as the rate rises, so there is one answer.
 */
export function solveRate(received, payment, n) {
  const total = payment * n;
  if (!(received > 0) || !(payment > 0) || total < received - 1e-9) return null;
  if (Math.abs(total - received) < 1e-9) return 0;
  const worth = (r) => {
    let sum = 0;
    for (let i = 1; i <= n; i++) sum += payment / (1 + r) ** i;
    return sum;
  };
  let low = 0;
  let high = 1;
  while (worth(high) > received) high *= 2;
  for (let i = 0; i < 200; i++) {
    const mid = (low + high) / 2;
    if (worth(mid) > received) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

/** Limits for consumer loans on licensed Indonesian lending platforms: SEOJK 19/SEOJK.06/2025, part XIV. */
export const dailyCapPct = (tenorDays) => (tenorDays <= 180 ? 0.3 : 0.2);

export function analyse(offer) {
  const { principal, n, interval, feeWhen = 'start' } = offer;
  const fee = offer.fee || 0;
  const missing = [];
  if (!(principal > 0)) missing.push('principal');
  if (!(Number.isInteger(n) && n >= 1 && n <= 120)) missing.push('n');
  if (!(interval === 'month' || (interval >= 1 && interval <= 366))) missing.push('interval');
  if (!(offer.payment > 0) && !(offer.rate && offer.rate.pct >= 0)) missing.push('payment');
  if (missing.length) return { ok: false, reason: 'missing', missing };

  const base = offer.payment > 0 ? offer.payment : flatPayment(principal, n, interval, offer.rate);
  const startFee = feeWhen === 'start' ? fee : 0;
  const payment = base + (feeWhen === 'each' ? fee : 0);
  const received = principal - startFee;
  if (received <= 0) return { ok: false, reason: 'feeTooBig' };

  const instalments = payment * n;
  // Instalments that do not even return the loan mean that a number is wrong or missing.
  if (base * n < principal - n) return { ok: false, reason: 'underpays', short: principal - base * n };

  const interest = Math.max(0, base * n - principal);
  const fees = feeWhen === 'each' ? fee * n : startFee;
  const extra = interest + fees;
  const periodic = solveRate(received, payment, n) ?? 0;
  const perYear = periodsPerYear(interval);
  const tenorDays = n * intervalDays(interval);
  const dailyPct = (extra / (principal * tenorDays)) * 100;
  const capPct = dailyCapPct(tenorDays);
  return {
    ok: true,
    principal, n, interval, payment, received, interest, fees, startFee, extra, instalments, tenorDays,
    totalPaid: principal + extra,
    extraPct: (extra / principal) * 100,
    periodicPct: periodic * 100,
    // What the ad would call the monthly rate: interest only, on the full loan.
    flatMonthlyPct: (interest / principal / (tenorDays / 30)) * 100,
    yearlyPct: ((1 + periodic) ** perYear - 1) * 100,
    simpleYearlyPct: periodic * perYear * 100,
    dailyPct,
    capPct,
    // The small tolerance keeps an offer that sits exactly on the limit from failing on a rounding error.
    withinCap: dailyPct <= capPct + 1e-9 && extra <= principal + 1e-9,
    save: { periods: Math.ceil(principal / payment - 1e-9), left: instalments - principal },
  };
}

/** Penalty when one instalment is paid `days` late, exactly as the terms state it. */
export function latePenalty(result, late, days) {
  if (!late || !(days > 0)) return 0;
  if (late.type === 'fixed') return late.value;
  return (late.base === 'loan' ? result.principal : result.payment) * (late.value / 100) * days;
}

/** What a licensed platform may still add as penalty: all charges together stop at 100% of the loan. */
export const penaltyRoom = (result) => Math.max(0, result.principal - result.extra);
