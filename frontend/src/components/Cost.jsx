import { analyse } from '../lib/finance.js';
import { toOffer } from '../lib/form.js';
import { TEXT as t } from '../lib/texts.js';
import Late from './Late.jsx';
import Receipt from './Receipt.jsx';
import Split from './Split.jsx';

const Options = ({ list }) => list.map(([value, name]) => <option key={value} value={value}>{name}</option>);

export default function Cost({ form, late, onForm, onLate, danger }) {
  const result = analyse(toOffer(form));
  const { currency } = form;
  const field = (name) => ({ value: form[name], onChange: (event) => onForm({ ...form, [name]: event.target.value }) });
  return (
    <section>
      <h2 className="part">{t.costTitle}</h2>
      <p className="lead">{t.costLead}</p>
      <div className="cost">
        <form className="card" autoComplete="off" onSubmit={(event) => event.preventDefault()}>
          <h3>{t.formTitle}</h3>
          <p className="note">{t.formNote}</p>
          <div className="fields">
            <label>{t.fPrincipal}<input inputMode="decimal" {...field('principal')} /></label>
            <label>{t.fN}<input inputMode="numeric" {...field('n')} /></label>
            <label>{t.fKnow}<select {...field('know')}><Options list={[['payment', t.knowPayment], ['rate', t.knowRate]]} /></select></label>
            {form.know === 'payment'
              ? <label>{t.fPayment}<input inputMode="decimal" {...field('payment')} /></label>
              : (
                <div className="pair">
                  <label>{t.fRate}<input inputMode="decimal" {...field('rate')} /></label>
                  <select aria-label={t.fPer} {...field('per')}><Options list={[['month', t.perMonth], ['day', t.perDay]]} /></select>
                </div>
              )}
            <label>{t.fInterval}<select {...field('interval')}><Options list={[['month', t.iMonth], ['14', t.i14], ['7', t.i7], ['days', t.iDays]]} /></select></label>
            {form.interval === 'days' && <label>{t.fDays}<input inputMode="numeric" {...field('days')} /></label>}
            <label>{t.fFee}<input inputMode="decimal" {...field('fee')} /></label>
            <label>{t.fFeeWhen}<select {...field('feeWhen')}><Options list={[['start', t.feeStart], ['each', t.feeEach]]} /></select></label>
            <label>{t.fCurrency}<select {...field('currency')}><Options list={[['IDR', 'Rupiah (Rp)'], ['USD', 'US dollar ($)']]} /></select></label>
          </div>
        </form>
        <Receipt result={result} currency={currency} danger={danger} />
        {result.ok && <Split result={result} currency={currency} />}
      </div>
      {result.ok && <Late result={result} currency={currency} late={late} onLate={onLate} />}
    </section>
  );
}
