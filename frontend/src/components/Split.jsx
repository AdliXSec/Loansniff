import { money as asMoney, percent } from '../lib/format.js';
import { TEXT as t } from '../lib/texts.js';
import Table from './Table.jsx';

export default function Split({ result: r, currency }) {
  const money = (value) => asMoney(value, currency);
  const share = (value) => percent((value / r.totalPaid) * 100);
  const parts = [['loan', t.pLoan, r.principal], ['interest', t.pInterest, r.interest], ['fees', t.pFees, r.fees]].filter((p) => p[2] > 1e-6);
  const whole = currency === 'USD' ? 100 : 100_000;
  return (
    <div className="card">
      <h3>{r.extra < 1e-6 ? t.splitFree : t.splitTitle(money(Math.round((r.extra / r.totalPaid) * whole)), money(whole))}</h3>
      <div className="segments" role="img" aria-label={parts.map(([, name, value]) => `${name}: ${money(value)}, ${share(value)}`).join('; ')}>
        {parts.map(([id, name, value]) => (
          <div key={id} className={id} style={{ flexGrow: value / r.totalPaid }} title={`${name}: ${money(value)} (${share(value)})`}>{value / r.totalPaid > 0.18 && share(value)}</div>
        ))}
      </div>
      <ul className="legend">{parts.map(([id, name]) => <li key={id}><i className={id} />{name}</li>)}</ul>
      <Table head={[t.part, t.amount, t.share]} rows={parts.map(([, name, value]) => [name, money(value), share(value)])} />
    </div>
  );
}
