import { TEXT as t } from '../lib/texts.js';

export default function Paste({ text, busy, onText, onCheck, onExample }) {
  return (
    <div className="card paste">
      <label htmlFor="text">{t.pasteLabel}</label>
      <textarea id="text" rows="8" maxLength="6000" spellCheck="false" aria-describedby="privacy" value={text} onChange={(event) => onText(event.target.value)} />
      <button type="button" className="btn wide" disabled={!text.trim() || busy} onClick={onCheck}>{t.checkText}</button>
      <p id="privacy" className="note">{t.privacy}</p>
      <p className="try">{t.tryOne}</p>
      <div className="chips">
        {t.examples.map(([name], i) => <button key={name} type="button" onClick={() => onExample(i)}>{name}</button>)}
      </div>
    </div>
  );
}
