// Prepares a text for the model, and puts what the model and the fixed patterns found into one result.
import { findTraps, TRAPS } from './traps.js';

// The same rules as backend/ml/clean.py, which the model was trained with.
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const LINK = /https?:\/\/\S+|www\.\S+|\b[a-z0-9][a-z0-9.-]*\.(?:com|net|org|id|co|ly|me|xyz|site|info|link|app|top|example|uk|us|ru|cc|online|shop|vip|ga|tk|gl|io)\b(?:\/\S*)?/gi;
const PHONE = /(?<![\d.,])(?:\+|\(|0|62)[\d\s().-]{7,}\d/g;
// Account, card and identity numbers: ten digits or more in one row, or groups of four.
const LONG = /(?<![\d.,])(?:\d{4}[ -]){2,4}\d{1,4}(?!\d)|(?<![\d.,])\d{10,}(?!\d)/g;

/** Replaces links, e-mail addresses and long numbers, so that they stay on the visitor's device. */
export function hide(text) {
  return text
    .replace(EMAIL, '[email]')
    .replace(LINK, '[link]')
    .replace(PHONE, (m) => (m.replace(/\D/g, '').length >= 9 ? '[phone]' : m))
    .replace(LONG, '[number]');
}

const MAX_PARTS = 150;

/** Cuts a text into sentences. Joined together they are exactly the text again. */
export function sentences(text) {
  const out = [];
  for (const [piece] of text.matchAll(/[^\n]*?(?:[.!?;]+["”’)]*[ \t]+|\n+|$)/g)) {
    if (!piece) continue;
    // "2." or "Hai Kak," alone says nothing: it goes with the sentence after it, or at the end with the one before.
    const last = out.at(-1);
    if (last !== undefined && (words(last) < 3 || out.length === MAX_PARTS)) out[out.length - 1] += piece;
    else out.push(piece);
  }
  if (out.length > 1 && words(out.at(-1)) < 3) {
    const end = out.pop();
    out[out.length - 1] += end;
  }
  return out;
}
const words = (text) => text.match(/[\p{L}\d]*\p{L}{2,}/gu)?.length ?? 0;

/** Sends a text to the model. `api` is the address of the backend. Gives { state: 'done', ... } or { state: 'failed', why }. */
export async function ask(text, { send = fetch, api = '' } = {}) {
  const parts = sentences(text);
  try {
    const answer = await send(`${api}/api/check`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ parts: parts.map(hide) }) });
    const data = await answer.json();
    if (!answer.ok) return { state: 'failed', why: ['busy', 'too many'].includes(data.error) ? 'busy' : 'off' };
    return { state: 'done', message: data.message.kind, clauses: data.clauses.map((c) => ({ id: c.kind, quote: parts[c.part].trim() })), checked: data.checked, total: parts.length };
  } catch {
    return { state: 'failed', why: 'off' };
  }
}

const LEVEL = Object.fromEntries(TRAPS.map((trap) => [trap.id, trap.level]));

/** One entry per kind of risk: [{ id, level, quotes, by }], the serious ones first. `by` is 'model', 'rule' or 'both'. */
export function risks(text, checked) {
  const found = new Map();
  if (checked?.state === 'done') {
    for (const { id, quote } of checked.clauses) {
      if (!found.has(id)) found.set(id, { id, level: LEVEL[id], quotes: [], by: 'model' });
      if (!found.get(id).quotes.includes(quote)) found.get(id).quotes.push(quote);
    }
  }
  for (const { id, level, quote } of findTraps(text)) {
    const known = found.get(id);
    if (known) known.by = 'both';
    else found.set(id, { id, level, quotes: [quote], by: 'rule' });
  }
  return [...found.values()].sort((a, b) => (a.level === b.level ? 0 : a.level === 'danger' ? -1 : 1));
}

/** What the page says first: 'scam', 'danger' (serious signs) or 'none' (none found, which is not the same as safe). */
export function verdict(found, checked) {
  if (checked.message === 'scam') return 'scam';
  return found.some((risk) => risk.level === 'danger') ? 'danger' : 'none';
}
