import { TEXT as t } from '../lib/texts.js';

function Part({ kind, content, href }) {
  if (kind === 'h') return <h2>{content}</h2>;
  if (kind === 'ul') return <ul>{content.map((x) => <li key={x}>{x}</li>)}</ul>;
  if (kind === 'a') return <p><a href={href} rel="noopener" target="_blank">{content}</a></p>;
  return <p>{content}</p>;
}

export default function Method() {
  return (
    <>
      <h1>How it <mark>works</mark></h1>
      <div className="card prose">{t.method.map(([kind, content, href]) => <Part key={String(content)} kind={kind} content={content} href={href} />)}</div>
    </>
  );
}
