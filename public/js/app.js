import { analyse, latePenalty, penaltyRoom } from './finance.js';
import { parseAmount, parseOffer, toNumber } from './parse.js';
import { ask, risks, verdict } from './check.js';
import { ROUNDS } from './quiz.js';
import { TEXT as t } from './texts.js';

const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';

/** Builds an element. Text always goes in as text, so nothing pasted can become markup. */
function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}
function s(tag, attrs, text) {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  return node;
}

// ---------------------------------------------------------------- number formats

let currency = 'IDR';
const number = (value, digits = 0) => value.toLocaleString('en-US', { maximumFractionDigits: digits });
const money = (value, unit = currency) =>
  (unit === 'USD' ? `$${value.toLocaleString('en-US', { minimumFractionDigits: value % 1 ? 2 : 0, maximumFractionDigits: 2 })}` : `Rp${number(Math.round(value))}`);
const percent = (value) => `${number(value, value < 1 ? 3 : value < 100 ? 1 : 0)}%`;
const yearly = (value) => (value > 100_000 ? t.over : percent(value));
const unitName = (interval, count) => (t.units[interval] ?? t.units.days)[count === 1 ? 0 : 1];

// ---------------------------------------------------------------- the offer

let late = null; // what the text or the visitor says about late fees; null means nothing is known
let result = null;

const readNumber = (id) => {
  const raw = $(id).value.trim();
  return /^\d+(?:[.,]\d+)*$/.test(raw) ? toNumber(raw) : null;
};
const readRate = (id) => {
  const raw = $(id).value.trim().replace('%', '').replace(',', '.');
  return /^\d+(\.\d+)?$/.test(raw) ? Number(raw) : null;
};

function formOffer() {
  const byRate = $('know').value === 'rate';
  const pct = readRate('rate');
  const every = $('interval').value;
  return {
    principal: parseAmount($('principal').value),
    n: readNumber('n'),
    interval: every === 'month' ? 'month' : every === 'days' ? readNumber('days') ?? 0 : Number(every),
    payment: byRate ? null : parseAmount($('payment').value),
    rate: byRate && pct !== null ? { pct, per: $('per').value } : null,
    fee: parseAmount($('fee').value) ?? 0,
    feeWhen: $('feeWhen').value,
  };
}

function fillForm(offer) {
  currency = offer.currency;
  const show = (value) => (value === null ? '' : number(value, 2));
  const listed = ['month', 14, 7].includes(offer.interval);
  $('currency').value = currency;
  $('principal').value = show(offer.principal);
  $('n').value = offer.n ?? '';
  $('know').value = !offer.payment && offer.rate ? 'rate' : 'payment';
  $('payment').value = show(offer.payment);
  $('rate').value = offer.rate ? number(offer.rate.pct, 4) : '';
  $('per').value = offer.rate?.per ?? 'month';
  $('interval').value = listed ? String(offer.interval) : 'days';
  $('days').value = offer.interval === 'month' ? 30 : offer.interval;
  $('fee').value = show(offer.fee);
  $('feeWhen').value = offer.feeWhen;
  late = offer.late;
  if (late) {
    $('lateKind').value = late.type === 'fixed' ? 'fixed' : late.base;
    $('lateValue').value = number(late.value, 4);
  }
}

function render() {
  $('paymentField').hidden = $('know').value === 'rate';
  $('rateField').hidden = $('know').value !== 'rate';
  $('daysField').hidden = $('interval').value !== 'days';
  result = analyse(formOffer());
  renderReceipt();
  renderVerdict();
  renderTraps();
  $('details').hidden = !result.ok;
  if (result.ok) {
    renderSplit();
    renderLate();
  }
}

function renderReceipt() {
  const box = $('receipt');
  const title = h('h2', {}, t.receipt);
  if (!result.ok) {
    const untouched = result.reason === 'missing' && result.missing.length >= 3;
    const why = untouched ? t.emptyReceipt
      : result.reason === 'missing' ? t.missing(result.missing.map((m) => t.missingNames[m]))
        : result.reason === 'underpays' ? t.underpays(money(result.short)) : t.feeTooBig;
    box.replaceChildren(title, h('p', {}, why));
    return;
  }
  const r = result;
  const row = (label, value, className = '') => h('div', { className }, h('dt', {}, label), h('dd', {}, value));
  const free = r.extra < 1e-6;
  const facts = [];
  const fact = (kind, text) => facts.push(h('li', { className: kind }, text));
  // A price within the limit must not look like approval of an offer with serious warning signs.
  const danger = checked.message === 'scam' || risks($('text').value, checked).some((risk) => risk.level === 'danger');
  if (danger) fact('bad', t.dangerFirst);
  if (!free && r.interval === 'month') fact('', t.monthly(percent(r.flatMonthlyPct), percent(r.periodicPct)));
  if (!free && currency === 'IDR') fact(r.withinCap ? (danger ? '' : 'good') : 'bad', (r.withinCap ? t.capOk : t.capBad)(percent(r.dailyPct), percent(r.capPct)));
  if (!free && r.n > 1) {
    const unit = unitName(r.interval, r.save.periods);
    fact('', r.save.periods <= r.n ? t.save(r.save.periods, unit, money(r.extra)) : t.saveLonger(r.save.periods, unit));
  }
  if (!free) fact('', t.yearNote);
  box.replaceChildren(...[
    title,
    h('dl', { className: 'rows' },
      row(t.rLoan, money(r.principal)),
      r.startFee > 0 && row(t.rFee, `−${money(r.startFee)}`),
      r.startFee > 0 && row(t.rReceived, money(r.received)),
      row(t.rInst(r.n, money(r.payment)), money(r.instalments)),
      row(t.rInterest, money(r.interest)),
      row(t.rFees, money(r.fees)),
      row(t.rExtra, money(r.extra), 'sum')),
    h('div', { className: 'big' },
      h('p', {}, t.realYear), h('strong', {}, free ? '0%' : yearly(r.yearlyPct)), h('p', {}, free ? t.free : t.extraPct(percent(r.extraPct)))),
    facts.length > 0 && h('ul', { className: 'facts' }, ...facts),
  ].filter(Boolean));
}

function table(head, rows) {
  return h('details', {}, h('summary', {}, t.asTable), h('div', { className: 'scroll' }, h('table', {},
    h('thead', {}, h('tr', {}, ...head.map((x) => h('th', { scope: 'col' }, x)))),
    h('tbody', {}, ...rows.map((cells) => h('tr', {}, ...cells.map((x) => h('td', {}, x))))))));
}

function renderSplit() {
  const r = result;
  const parts = [['loan', t.pLoan, r.principal], ['interest', t.pInterest, r.interest], ['fees', t.pFees, r.fees]].filter((p) => p[2] > 1e-6);
  const share = (v) => percent((v / r.totalPaid) * 100);
  const whole = currency === 'USD' ? 100 : 100_000;
  const bar = h('div', { className: 'segments', role: 'img', 'aria-label': parts.map((p) => `${p[1]}: ${money(p[2])}, ${share(p[2])}`).join('; ') },
    ...parts.map(([id, name, value]) => {
      const block = h('div', { className: id, title: `${name}: ${money(value)} (${share(value)})` }, value / r.totalPaid > 0.18 ? share(value) : '');
      block.style.flex = `${value} 1 0`;
      return block;
    }));
  $('split').replaceChildren(
    h('h2', {}, r.extra < 1e-6 ? t.splitFree : t.splitTitle(money(Math.round((r.extra / r.totalPaid) * whole)), money(whole))),
    bar,
    h('ul', { className: 'legend' }, ...parts.map(([id, name]) => h('li', {}, h('i', { className: id }), name))),
    table([t.part, t.amount, t.share], parts.map(([, name, value]) => [name, money(value), share(value)])));
}

// ---------------------------------------------------------------- late payments

function currentLate() {
  const kind = $('lateKind').value;
  const value = kind === 'fixed' ? parseAmount($('lateValue').value) : readRate('lateValue');
  if (value === null) return null;
  return kind === 'fixed' ? { type: 'fixed', value } : { type: 'pct', value, base: kind };
}

function renderLate() {
  const r = result;
  const legal = currency === 'IDR';
  if (!late) {
    $('lateKind').value = legal ? 'loan' : 'fixed';
    $('lateValue').value = legal ? number(r.capPct, 1) : '';
  }
  const rule = currentLate();
  const days = Number($('lateDays').value);
  $('daysLabel').textContent = t.daysLate(days);
  if (!rule) {
    $('lateOut').replaceChildren(h('p', {}, t.lateAsk));
    $('lateChart').replaceChildren();
    return;
  }
  const fee = latePenalty(r, rule, days);
  const out = [h('p', { className: 'result' }, t.lateResult(money(fee), t.daysLate(days), percent((fee / r.payment) * 100)))];
  if (!late) out.push(h('p', { className: 'note' }, t.lateGuess(percent(r.capPct))));
  if (legal) {
    if (rule.type === 'pct' && (latePenalty(r, rule, 1) / r.principal) * 100 > r.capPct + 1e-9) out.push(h('p', {}, t.lateOver(percent(r.capPct))));
    out.push(h('p', { className: 'note' }, t.lateRoom(money(penaltyRoom(r)))));
  }
  $('lateOut').replaceChildren(...out);
  if (rule.type === 'fixed') $('lateChart').replaceChildren(); // one amount, whatever the day: nothing to plot
  else lateChart(rule, days, legal ? penaltyRoom(r) : null);
}

function niceStep(max) {
  const power = 10 ** Math.floor(Math.log10(max / 3));
  return [1, 2, 5, 10].map((m) => m * power).find((step) => max / step <= 4) ?? 10 * power;
}

function lateChart(rule, days, room) {
  const box = $('lateChart');
  const width = Math.max(260, box.clientWidth);
  const height = 220;
  const at = (d) => latePenalty(result, rule, d);
  const top = at(90) || 1;
  const step = niceStep(top);
  const maxY = Math.ceil(top / step) * step;
  const left = 12 + money(maxY).length * 7;
  const [right, up, down] = [18, 14, 30];
  const x = (d) => left + (d / 90) * (width - left - right);
  const y = (v) => height - down - (v / maxY) * (height - up - down);
  const svg = s('svg', { viewBox: `0 0 ${width} ${height}`, height, role: 'img', 'aria-label': `${t.lateChart}. ${t.daysLate(90)}: ${money(at(90))}` });
  for (let v = 0; v <= maxY + step / 2; v += step) {
    svg.append(s('line', { x1: left, x2: width - right, y1: y(v), y2: y(v), stroke: '#dde1e0' }));
    svg.append(s('text', { x: left - 8, y: y(v) + 4, 'text-anchor': 'end' }, money(v)));
  }
  for (const d of [0, 30, 60, 90]) svg.append(s('text', { x: x(d), y: height - 8, 'text-anchor': 'middle' }, String(d)));
  svg.append(s('path', { d: `M${x(0)} ${y(0)}L${x(90)} ${y(at(90))}V${y(0)}Z`, fill: '#f47230', opacity: 0.1 }));
  if (room !== null && room <= maxY) {
    svg.append(s('line', { x1: left, x2: width - right, y1: y(room), y2: y(room), stroke: '#565d63', 'stroke-width': 1.5, 'stroke-dasharray': '6 4' }));
    svg.append(s('text', { x: left + 6, y: y(room) + (y(room) < 32 ? 16 : -6) }, t.lateLimit(money(room))));
  }
  svg.append(s('path', { d: `M${x(0)} ${y(0)}L${x(90)} ${y(at(90))}`, stroke: '#f47230', 'stroke-width': 2, fill: 'none', 'stroke-linecap': 'round' }));
  const cross = s('line', { y1: up, y2: height - down, stroke: '#15181c', opacity: 0 });
  const dot = s('circle', { r: 5, fill: '#f47230', stroke: '#fff', 'stroke-width': 2 });
  const place = (d) => {
    dot.setAttribute('cx', x(d));
    dot.setAttribute('cy', y(at(d)));
    cross.setAttribute('x1', x(d));
    cross.setAttribute('x2', x(d));
  };
  place(days);
  svg.append(cross, dot);
  const tip = h('div', { className: 'tip', hidden: true });
  svg.addEventListener('pointermove', (event) => {
    const px = event.clientX - svg.getBoundingClientRect().left;
    const d = Math.min(90, Math.max(0, Math.round(((px - left) / (width - left - right)) * 90)));
    place(d);
    cross.setAttribute('opacity', 0.35);
    tip.hidden = false;
    tip.replaceChildren(h('b', {}, money(at(d))), t.daysLate(d));
    tip.style.left = `${Math.max(0, d > 60 ? x(d) - tip.offsetWidth - 12 : x(d) + 12)}px`;
  });
  svg.addEventListener('pointerleave', () => {
    place(Number($('lateDays').value));
    cross.setAttribute('opacity', 0);
    tip.hidden = true;
  });
  box.replaceChildren(h('p', { className: 'note' }, t.lateChart), svg, tip,
    table([t.day, t.penalty], [1, 7, 14, 30, 60, 90].map((d) => [String(d), money(at(d))])));
}

// ---------------------------------------------------------------- clauses

const IDLE = { state: 'idle' };
let checked = IDLE; // what the model said about the text that is on the page now

async function runCheck() {
  const text = $('text').value;
  if (!text.trim()) return;
  const mine = { state: 'busy' };
  checked = mine;
  renderVerdict();
  const answer = await ask(text);
  if (checked !== mine) return; // the text has changed in the meantime
  checked = answer;
  renderReceipt();
  renderVerdict();
  renderTraps();
}

function renderVerdict() {
  const box = $('verdict');
  const text = $('text').value;
  const show = (kind, title, ...rest) => {
    box.className = `verdict ${kind}`;
    box.replaceChildren(h('h2', {}, title), ...rest.filter(Boolean));
  };
  const list = (items) => h('ul', {}, ...items.map((x) => h('li', {}, x)));
  $('check').disabled = !text.trim() || checked.state === 'busy';
  box.setAttribute('aria-busy', String(checked.state === 'busy'));
  if (checked.state === 'busy') return show('', t.busyTitle, h('div', { className: 'busy' }), h('p', {}, t.busyText));
  if (checked.state === 'idle' || !text.trim()) return show('', t.idleTitle, h('p', {}, t.idleText), list(t.idleList));

  const found = risks(text, checked);
  const kind = verdict(found, checked);
  const limits = h('p', { className: 'note' }, checked.state === 'done' ? t.modelNote : t.failed[checked.why]);
  const some = checked.checked < checked.total && h('p', {}, t.partly(checked.checked, checked.total));
  const signs = found.filter((risk) => risk.level === 'danger').map((risk) => t.traps[risk.id][0]);
  if (kind === 'none') {
    if (checked.state === 'failed') return show('', t.failedTitle, h('p', {}, t.failed[checked.why]), h('p', {}, t.failedNone));
    return show('', t.noneTitle, h('p', {}, t.noneText), found.length > 0 && h('p', {}, t.noneBut(found.length)), some,
      h('h3', {}, t.beforeTitle), list(t.beforeList), limits);
  }
  return show(kind, kind === 'scam' ? t.scamTitle : t.dangerTitle, h('p', {}, kind === 'scam' ? t.scamText : checked.state === 'done' ? t.dangerText : t.dangerOnly), signs.length > 0 && list(signs), some,
    h('h3', {}, t.doTitle), list(t.doList),
    h('p', { className: 'note' }, t.reportText, ' ', h('a', { href: 'https://iasc.ojk.go.id', rel: 'noopener', target: '_blank' }, 'iasc.ojk.go.id')), limits);
}

function renderTraps() {
  const text = $('text').value;
  $('traps').hidden = !text.trim();
  const found = risks(text, checked);
  const by = { model: t.byModel, rule: t.byRule, both: t.byBoth };
  $('traps').replaceChildren(h('h2', {}, t.trapsTitle(found.length)), found.length
    ? h('ul', { className: 'traplist' }, ...found.map(({ id, level, quotes, by: who }) => {
      const [title, why, question] = t.traps[id];
      return h('li', {}, h('span', { className: `level ${level}` }, `${level === 'danger' ? '✕' : '?'} ${t[level]}`, checked.state === 'done' && h('small', {}, by[who])),
        h('div', {}, h('h3', {}, title), ...quotes.map((quote) => h('p', {}, h('mark', {}, quote))), h('p', {}, why), h('p', {}, h('b', {}, t.askLabel), question)));
    }))
    : h('p', {}, t.trapsNone));
}

// ---------------------------------------------------------------- quiz

const quiz = { round: 0, score: 0, picked: null };

const shout = (o) => (o.payment ? t.shoutPay(o.n, money(o.payment, 'IDR')) : t.shoutRate(percent(o.rate.pct), o.rate.per));
const fine = (o) => (!o.fee ? t.fineNone : (o.feeWhen === 'each' ? t.fineEach : t.fineStart)(money(o.fee, 'IDR')));

function renderQuiz(focus = false) {
  const box = $('quiz');
  const go = (label, onclick, plain) => h('button', { type: 'button', className: plain ? 'btn plain' : 'btn', onclick }, label);
  if (quiz.round >= ROUNDS.length) {
    const head = h('h2', { tabIndex: -1 }, t.score(quiz.score, ROUNDS.length));
    const again = () => {
      Object.assign(quiz, { round: 0, score: 0, picked: null });
      renderQuiz(true);
    };
    box.replaceChildren(h('div', { className: 'card' }, head, h('p', {}, quiz.score >= 4 ? t.scoreGood : t.scoreMid),
      h('div', { className: 'actions' }, go(t.check, () => { location.hash = '#offer'; }), go(t.again, again, true))));
    if (focus) head.focus();
    return;
  }
  const round = ROUNDS[quiz.round];
  const done = quiz.picked !== null;
  const first = round.offers[0];
  const head = h('p', { className: 'progress', tabIndex: -1 }, t.round(quiz.round + 1, ROUNDS.length));
  const cards = round.offers.map((offer, i) => {
    const r = analyse(offer);
    const pick = () => {
      quiz.picked = i;
      if (i === round.answer) quiz.score++;
      renderQuiz(true);
    };
    const tags = done ? [i === round.answer && `✓ ${t.cheapest}`, i === quiz.picked && t.yourPick].filter(Boolean) : [];
    return h('button', { type: 'button', disabled: done, className: `flyer pick${quiz.picked === i ? ' chosen' : ''}`, onclick: pick },
      h('span', { className: 'shout' }, shout(offer)),
      h('span', { className: 'fine' }, fine(offer)),
      done && h('span', { className: 'truth' }, `${t.truthExtra} ${money(r.extra, 'IDR')}`, h('br'), `${t.truthYear} ${yearly(r.yearlyPct)}`),
      tags.length > 0 && h('span', { className: 'tag' }, tags.join(' · ')));
  });
  const verdict = done && h('h2', { tabIndex: -1 }, quiz.picked === round.answer ? t.right : t.wrong);
  const next = () => {
    quiz.round++;
    quiz.picked = null;
    renderQuiz(true);
  };
  const open = () => {
    $('text').value = '';
    checked = IDLE;
    fillForm(round.offers[round.answer]);
    render();
    location.hash = '#offer';
  };
  box.replaceChildren(head, h('p', {}, t.roundLoan(money(first.principal, 'IDR'), first.n, unitName(first.interval, first.n))), h('div', { className: 'offers' }, ...cards),
    done ? h('div', { className: 'card lesson' }, verdict, h('p', {}, t.lessons[round.id]), h('div', { className: 'actions' },
      go(quiz.round + 1 < ROUNDS.length ? t.next : t.finish, next), go(t.openIt, open, true))) : '');
  if (focus) (verdict || head).focus();
}

// ---------------------------------------------------------------- page

function renderMethod() {
  $('method').replaceChildren(...t.method.map(([kind, text, href]) => {
    if (kind === 'h') return h('h2', {}, text);
    if (kind === 'ul') return h('ul', {}, ...text.map((x) => h('li', {}, x)));
    if (kind === 'a') return h('p', {}, h('a', { href, rel: 'noopener', target: '_blank' }, text));
    return h('p', {}, text);
  }));
}

function showView() {
  const wanted = location.hash.slice(1);
  const view = ['offer', 'quiz', 'method'].includes(wanted) ? wanted : 'offer';
  for (const id of ['offer', 'quiz', 'method']) $(`view-${id}`).hidden = id !== view;
  for (const a of document.querySelectorAll('nav a')) {
    if (a.hash === `#${view}`) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  scrollTo(0, 0);
  if (view === 'offer' && result?.ok) renderLate(); // the chart needs the real width of the page
}

function loadExample(i) {
  $('text').value = t.examples[i][1];
  checked = IDLE;
  fillForm(parseOffer($('text').value));
  render();
  runCheck();
}

$('text').addEventListener('input', () => {
  checked = IDLE;
  fillForm(parseOffer($('text').value));
  render();
});
$('check').addEventListener('click', () => {
  runCheck();
  // On a phone the answer is below the text.
  if ($('verdict').getBoundingClientRect().top > innerHeight * 0.7) $('verdict').scrollIntoView({ block: 'start' });
});
$('form').addEventListener('input', (event) => {
  if (event.target.id === 'currency') currency = event.target.value;
  render();
});
$('form').addEventListener('submit', (event) => event.preventDefault());
for (const id of ['lateKind', 'lateValue']) {
  $(id).addEventListener('input', () => {
    late = { typed: true };
    renderLate();
  });
}
$('lateDays').addEventListener('input', renderLate);
addEventListener('hashchange', showView);
let seenWidth = innerWidth;
addEventListener('resize', () => {
  if (innerWidth === seenWidth) return;
  seenWidth = innerWidth;
  if (result?.ok) renderLate();
});

for (const node of document.querySelectorAll('[data-t]')) node.textContent = t[node.dataset.t];
for (const node of document.querySelectorAll('[data-t-label]')) node.setAttribute('aria-label', t[node.dataset.tLabel]);
$('examples').replaceChildren(...t.examples.map(([name], i) => h('button', { type: 'button', onclick: () => loadExample(i) }, name)));
renderQuiz();
renderMethod();
loadExample(0);
showView();
