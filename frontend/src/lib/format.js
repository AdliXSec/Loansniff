import { TEXT as t } from './texts.js';

export const number = (value, digits = 0) => value.toLocaleString('en-US', { maximumFractionDigits: digits });
export const money = (value, currency) =>
  (currency === 'USD' ? `$${value.toLocaleString('en-US', { minimumFractionDigits: value % 1 ? 2 : 0, maximumFractionDigits: 2 })}` : `Rp${number(Math.round(value))}`);
export const percent = (value) => `${number(value, value < 1 ? 3 : value < 100 ? 1 : 0)}%`;
export const yearly = (value) => (value > 100_000 ? t.over : percent(value));
export const unitName = (interval, count) => (t.units[interval] ?? t.units.days)[count === 1 ? 0 : 1];
