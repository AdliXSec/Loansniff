// The form holds what the visitor sees and types, always as text. These functions translate to and from an offer.
import { number } from './format.js';
import { parseAmount, toNumber } from './parse.js';

export const readCount = (raw) => (/^\d+(?:[.,]\d+)*$/.test(raw.trim()) ? toNumber(raw.trim()) : null);
export function readRate(raw) {
  const text = raw.trim().replace('%', '').replace(',', '.');
  return /^\d+(\.\d+)?$/.test(text) ? Number(text) : null;
}

export function toForm(offer) {
  const show = (value) => (value === null ? '' : number(value, 2));
  return {
    currency: offer.currency,
    principal: show(offer.principal),
    n: String(offer.n ?? ''),
    know: !offer.payment && offer.rate ? 'rate' : 'payment',
    payment: show(offer.payment),
    rate: offer.rate ? number(offer.rate.pct, 4) : '',
    per: offer.rate?.per ?? 'month',
    interval: ['month', 14, 7].includes(offer.interval) ? String(offer.interval) : 'days',
    days: String(offer.interval === 'month' ? 30 : offer.interval),
    fee: show(offer.fee),
    feeWhen: offer.feeWhen,
  };
}

export function toOffer(form) {
  const byRate = form.know === 'rate';
  const pct = readRate(form.rate);
  return {
    principal: parseAmount(form.principal),
    n: readCount(form.n),
    interval: form.interval === 'month' ? 'month' : form.interval === 'days' ? readCount(form.days) ?? 0 : Number(form.interval),
    payment: byRate ? null : parseAmount(form.payment),
    rate: byRate && pct !== null ? { pct, per: form.per } : null,
    fee: parseAmount(form.fee) ?? 0,
    feeWhen: form.feeWhen,
  };
}

/** What a text says about late fees, as the two fields of the form. null means that nothing is known. */
export const toLateForm = (late) => late && { kind: late.type === 'fixed' ? 'fixed' : late.base, value: number(late.value, 4) };

export function toLate({ kind, value }) {
  const amount = kind === 'fixed' ? parseAmount(value) : readRate(value);
  if (amount === null) return null;
  return kind === 'fixed' ? { type: 'fixed', value: amount } : { type: 'pct', value: amount, base: kind };
}
