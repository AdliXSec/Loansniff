import { useEffect, useRef, useState } from 'react';
import Clauses from './components/Clauses.jsx';
import Cost from './components/Cost.jsx';
import Doodles from './components/Doodles.jsx';
import Method from './components/Method.jsx';
import Paste from './components/Paste.jsx';
import Quiz from './components/Quiz.jsx';
import Verdict from './components/Verdict.jsx';
import { ask, risks } from './lib/check.js';
import { toForm, toLateForm } from './lib/form.js';
import { parseOffer } from './lib/parse.js';
import { TEXT as t } from './lib/texts.js';

const API = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '');
const VIEWS = [['offer', t.navOffer], ['quiz', t.navQuiz], ['method', t.navMethod]];
const IDLE = { state: 'idle' };

const wantedView = () => {
  const wanted = location.hash.slice(1);
  return VIEWS.some(([id]) => id === wanted) ? wanted : 'offer';
};

export default function App() {
  const [view, setView] = useState(wantedView);
  const [text, setText] = useState(t.examples[0][1]);
  const [checked, setChecked] = useState(IDLE); // what the model said about the text that is on the page now
  const [form, setForm] = useState(() => toForm(parseOffer(text)));
  const [late, setLate] = useState(() => toLateForm(parseOffer(text).late));
  const latest = useRef(0);
  const answer = useRef(null);

  useEffect(() => {
    const show = () => {
      setView(wantedView());
      scrollTo(0, 0);
    };
    addEventListener('hashchange', show);
    return () => removeEventListener('hashchange', show);
  }, []);

  function fill(offer) {
    setForm(toForm(offer));
    setLate(toLateForm(offer.late));
  }
  function changeText(next) {
    latest.current++; // an answer about the old text is no longer wanted
    setText(next);
    setChecked(IDLE);
    fill(parseOffer(next));
  }
  async function check(value) {
    if (!value.trim()) return;
    const mine = ++latest.current;
    setChecked({ state: 'busy' });
    const result = await ask(value, { api: API });
    if (mine === latest.current) setChecked(result);
  }
  useEffect(() => { check(text); }, []); // the first example shows at once what the page does

  function loadExample(i) {
    changeText(t.examples[i][1]);
    check(t.examples[i][1]);
  }
  function checkNow() {
    check(text);
    // On a phone the answer is below the text.
    if (answer.current.getBoundingClientRect().top > innerHeight * 0.7) answer.current.scrollIntoView({ block: 'start' });
  }
  function openOffer(offer) {
    changeText('');
    fill(offer);
    location.hash = '#offer';
  }

  const found = risks(text, checked);
  return (
    <>
      <Doodles />
      <header className="top">
        <a className="brand" href="#offer"><img src="/icon.svg" alt="" width="36" height="36" />LoanSniff</a>
        <nav aria-label="Main">
          {VIEWS.map(([id, name]) => <a key={id} href={`#${id}`} aria-current={view === id ? 'page' : undefined}>{name}</a>)}
        </nav>
      </header>

      <main>
        <div hidden={view !== 'offer'}>
          <section className="hero">
            <div className="intro">
              <h1>Real loan offer or <mark>scam?</mark></h1>
              <p className="lead">{t.lead}</p>
            </div>
            <Paste text={text} busy={checked.state === 'busy'} onText={changeText} onCheck={checkNow} onExample={loadExample} />
            <div className="stack" ref={answer}><Verdict text={text} checked={checked} found={found} /></div>
          </section>
          {text.trim() && <Clauses found={found} showWho={checked.state === 'done'} />}
          <Cost form={form} late={late} onForm={setForm} onLate={setLate}
            danger={checked.message === 'scam' || found.some((risk) => risk.level === 'danger')} />
        </div>
        <div hidden={view !== 'quiz'}><Quiz onOpen={openOffer} /></div>
        <div hidden={view !== 'method'}><Method /></div>
      </main>
      <footer>{t.footer}</footer>
    </>
  );
}
