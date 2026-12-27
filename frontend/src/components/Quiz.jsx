import { useEffect, useRef, useState } from 'react';
import { analyse } from '../lib/finance.js';
import { money as asMoney, percent, unitName, yearly } from '../lib/format.js';
import { ROUNDS } from '../lib/quiz.js';
import { TEXT as t } from '../lib/texts.js';

const money = (value) => asMoney(value, 'IDR');
const shout = (o) => (o.payment ? t.shoutPay(o.n, money(o.payment)) : t.shoutRate(percent(o.rate.pct), o.rate.per));
const fine = (o) => (!o.fee ? t.fineNone : (o.feeWhen === 'each' ? t.fineEach : t.fineStart)(money(o.fee)));

function Offer({ offer, best, picked, done, onPick }) {
  const r = analyse(offer);
  return (
    <button type="button" className={`card pick${picked ? ' chosen' : ''}`} disabled={done} onClick={onPick}>
      <span className="shout">{shout(offer)}</span>
      <span className="fine">{fine(offer)}</span>
      {done && <span className="truth">{t.truthExtra} <b>{money(r.extra)}</b><br />{t.truthYear} <b>{yearly(r.yearlyPct)}</b></span>}
      {done && (best || picked) && <span className="tags">{best && <span className="tag good">✓ {t.cheapest}</span>}{picked && <span className="tag">{t.yourPick}</span>}</span>}
    </button>
  );
}

export default function Quiz({ onOpen }) {
  const [round, setRound] = useState(0);
  const [picks, setPicks] = useState([]); // the chosen offer of every round so far
  const head = useRef(null);
  const moved = useRef(false);
  useEffect(() => {
    if (moved.current) head.current?.focus(); // so that the keyboard and a screen reader continue at the new part
  }, [round, picks.length]);

  const go = (nextRound, nextPicks) => {
    moved.current = true;
    setRound(nextRound);
    setPicks(nextPicks);
  };
  const score = picks.filter((pick, i) => pick === ROUNDS[i].answer).length;
  const title = <><h1>Which loan is the <mark>cheapest?</mark></h1><p className="lead">{t.quizLead}</p></>;

  if (round === ROUNDS.length) {
    return (
      <>
        {title}
        <div className="card lesson">
          <h2 tabIndex={-1} ref={head}>{t.score(score, ROUNDS.length)}</h2>
          <p>{score >= 4 ? t.scoreGood : t.scoreMid}</p>
          <div className="actions"><a className="btn" href="#offer">{t.check}</a><button type="button" className="btn plain" onClick={() => go(0, [])}>{t.again}</button></div>
        </div>
      </>
    );
  }
  const { id, answer, offers } = ROUNDS[round];
  const done = picks.length > round;
  const [first] = offers;
  return (
    <>
      {title}
      <div className="progress" ref={done ? undefined : head} tabIndex={-1}>
        <b>{t.round(round + 1, ROUNDS.length)}</b>
        <span aria-hidden="true">{ROUNDS.map((r, i) => <i key={r.id} className={i < picks.length ? (picks[i] === r.answer ? 'hit' : 'miss') : ''} />)}</span>
      </div>
      <p className="lead">{t.roundLoan(money(first.principal), first.n, unitName(first.interval, first.n))}</p>
      <div className="offers">
        {offers.map((offer, i) => <Offer key={`${id}${i}`} offer={offer} best={i === answer} picked={picks[round] === i} done={done} onPick={() => go(round, [...picks, i])} />)}
      </div>
      {done && (
        <div className="card lesson">
          <h2 tabIndex={-1} ref={head}>{picks[round] === answer ? t.right : t.wrong}</h2>
          <p>{t.lessons[id]}</p>
          <div className="actions">
            <button type="button" className="btn" onClick={() => go(round + 1, picks)}>{round + 1 < ROUNDS.length ? t.next : t.finish}</button>
            <button type="button" className="btn plain" onClick={() => onOpen(offers[answer])}>{t.openIt}</button>
          </div>
        </div>
      )}
    </>
  );
}
