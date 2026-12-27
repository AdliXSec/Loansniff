import { money as asMoney, percent, unitName, yearly } from '../lib/format.js';
import { TEXT as t } from '../lib/texts.js';

const Row = ({ label, value, className }) => <div className={className}><dt>{label}</dt><dd>{value}</dd></div>;

export default function Receipt({ result: r, currency, danger }) {
  const money = (value) => asMoney(value, currency);
  if (!r.ok) {
    const untouched = r.reason === 'missing' && r.missing.length >= 3;
    return (
      <div className="receipt" aria-live="polite">
        <h3>{t.receipt}</h3>
        <p>{untouched ? t.emptyReceipt
          : r.reason === 'missing' ? t.missing(r.missing.map((m) => t.missingNames[m]))
            : r.reason === 'underpays' ? t.underpays(money(r.short)) : t.feeTooBig}</p>
      </div>
    );
  }
  const free = r.extra < 1e-6;
  const unit = unitName(r.interval, r.save?.periods);
  return (
    <div className="receipt" aria-live="polite">
      <h3>{t.receipt}</h3>
      <dl>
        <Row label={t.rLoan} value={money(r.principal)} />
        {r.startFee > 0 && <Row label={t.rFee} value={`−${money(r.startFee)}`} />}
        {r.startFee > 0 && <Row label={t.rReceived} value={money(r.received)} />}
        <Row label={t.rInst(r.n, money(r.payment))} value={money(r.instalments)} />
        <Row label={t.rInterest} value={money(r.interest)} />
        <Row label={t.rFees} value={money(r.fees)} />
        <Row label={t.rExtra} value={money(r.extra)} className="sum" />
      </dl>
      <div className="tiles">
        <p><strong>{free ? '0%' : yearly(r.yearlyPct)}</strong>{t.realYear}</p>
        <p><strong>{free ? '0%' : percent(r.extraPct)}</strong>{t.onTop}</p>
      </div>
      <ul className="facts">
        {/* A price within the limit must not look like approval of an offer with serious warning signs. */}
        {danger && <li className="bad">{t.dangerFirst}</li>}
        {free && <li>{t.free}</li>}
        {!free && r.interval === 'month' && <li>{t.monthly(percent(r.flatMonthlyPct), percent(r.periodicPct))}</li>}
        {!free && currency === 'IDR' && <li className={r.withinCap ? '' : 'bad'}>{(r.withinCap ? t.capOk : t.capBad)(percent(r.dailyPct), percent(r.capPct))}</li>}
        {!free && r.n > 1 && <li>{r.save.periods <= r.n ? t.save(r.save.periods, unit, money(r.extra)) : t.saveLonger(r.save.periods, unit)}</li>}
        {!free && <li>{t.yearNote}</li>}
      </ul>
    </div>
  );
}
