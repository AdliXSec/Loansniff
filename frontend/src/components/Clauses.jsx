import { TEXT as t } from '../lib/texts.js';

const WHO = { model: t.byModel, rule: t.byRule, both: t.byBoth };

export default function Clauses({ found, showWho }) {
  return (
    <section>
      <h2 className="part">{t.trapsTitle(found.length)}</h2>
      {found.length === 0 && <p className="lead">{t.trapsNone}</p>}
      <ul className="clauses">
        {found.map(({ id, level, quotes, by }) => {
          const [title, why, question] = t.traps[id];
          return (
            <li key={id} className="card">
              <div className={`quotes ${level}`}>
                {quotes.map((quote) => <q key={quote}>{quote}</q>)}
              </div>
              <div className="about">
                <p className="tags"><span className={`tag ${level}`}>{level === 'danger' ? '✕' : '?'} {t[level]}</span>{showWho && <span className="tag">{WHO[by]}</span>}</p>
                <h3>{title}</h3>
                <p>{why}</p>
                <p className="ask"><b>{t.askLabel}</b>{question}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
