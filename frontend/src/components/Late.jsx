import { useState } from 'react';
import { latePenalty, penaltyRoom } from '../lib/finance.js';
import { toLate } from '../lib/form.js';
import { money as asMoney, number, percent } from '../lib/format.js';
import { TEXT as t } from '../lib/texts.js';
import LateChart from './LateChart.jsx';

export default function Late({ result, currency, late, onLate }) {
  const [days, setDays] = useState(14);
  const money = (value) => asMoney(value, currency);
  const legal = currency === 'IDR';
  const fields = late ?? (legal ? { kind: 'loan', value: number(result.capPct, 1) } : { kind: 'fixed', value: '' });
  const rule = toLate(fields);
  const field = (name) => ({ value: fields[name], onChange: (event) => onLate({ ...fields, [name]: event.target.value }) });
  const fee = rule && latePenalty(result, rule, days);
  const cap = percent(result.capPct);
  const aboveCap = legal && rule?.type === 'pct' && (latePenalty(result, rule, 1) / result.principal) * 100 > result.capPct + 1e-9;
  return (
    <div className="card">
      <h3>{t.lateTitle}</h3>
      <div className="latebar">
        <label>{t.lateKind}
          <select {...field('kind')}><option value="instalment">{t.lateInst}</option><option value="loan">{t.lateLoan}</option><option value="fixed">{t.lateFixed}</option></select>
        </label>
        <label>{t.lateValue}<input inputMode="decimal" {...field('value')} /></label>
        <label>{t.daysLate(days)}<input type="range" min="0" max="90" value={days} onChange={(event) => setDays(Number(event.target.value))} /></label>
      </div>
      {!rule ? <p>{t.lateAsk}</p> : (
        <>
          <div aria-live="polite">
            <p className="result">{t.lateResult(money(fee), t.daysLate(days), percent((fee / result.payment) * 100))}</p>
            {!late && <p className="note">{t.lateGuess(cap)}</p>}
            {aboveCap && <p>{t.lateOver(cap)}</p>}
            {legal && <p className="note">{t.lateRoom(money(penaltyRoom(result)))}</p>}
          </div>
          {/* One fixed amount is the same on every day, so there is nothing to plot. */}
          {rule.type === 'pct' && <LateChart feeAt={(d) => latePenalty(result, rule, d)} days={days} room={legal ? penaltyRoom(result) : null} money={money} />}
        </>
      )}
    </div>
  );
}
