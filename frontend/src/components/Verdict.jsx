import { verdict } from '../lib/check.js';
import { TEXT as t } from '../lib/texts.js';
import Dog from './Dog.jsx';

const List = ({ items }) => <ul>{items.map((x) => <li key={x}>{x}</li>)}</ul>;

export default function Verdict({ text, checked, found }) {
  const box = (mood, title, body) => (
    <div className={`card verdict ${mood}`} aria-live="polite" aria-busy={checked.state === 'busy'}>
      <Dog mood={mood} />
      <div className="says"><h2>{title}</h2>{body}</div>
    </div>
  );
  if (checked.state === 'busy') return box('busy', t.busyTitle, <><div className="bar" /><p>{t.busyText}</p></>);
  if (checked.state === 'idle' || !text.trim()) return box('idle', t.idleTitle, <><p>{t.idleText}</p><List items={t.idleList} /></>);

  const kind = verdict(found, checked);
  const failed = checked.state === 'failed';
  const some = checked.checked < checked.total && <p>{t.partly(checked.checked, checked.total)}</p>;
  if (kind === 'none') {
    if (failed) return box('idle', t.failedTitle, <><p>{t.failed[checked.why]}</p><p>{t.failedNone}</p></>);
    return box('none', t.noneTitle, (
      <>
        <p>{t.noneText}</p>
        {found.length > 0 && <p>{t.noneBut(found.length)}</p>}
        {some}
        <h3>{t.beforeTitle}</h3>
        <List items={t.beforeList} />
        <p className="note">{t.modelNote}</p>
      </>
    ));
  }
  const signs = found.filter((risk) => risk.level === 'danger').map((risk) => t.traps[risk.id][0]);
  return box(kind, kind === 'scam' ? t.scamTitle : t.dangerTitle, (
    <>
      <p>{kind === 'scam' ? t.scamText : failed ? t.dangerOnly : t.dangerText}</p>
      {signs.length > 0 && <List items={signs} />}
      {some}
      <h3>{t.doTitle}</h3>
      <List items={t.doList} />
      <p className="note">{t.reportText} <a href="https://iasc.ojk.go.id" rel="noopener" target="_blank">iasc.ojk.go.id</a></p>
      <p className="note">{failed ? t.failed[checked.why] : t.modelNote}</p>
    </>
  ));
}
