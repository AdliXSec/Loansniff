import { TEXT as t } from '../lib/texts.js';

export default function Table({ head, rows }) {
  return (
    <details>
      <summary>{t.asTable}</summary>
      <div className="scroll">
        <table>
          <thead><tr>{head.map((x) => <th key={x} scope="col">{x}</th>)}</tr></thead>
          <tbody>{rows.map((cells) => <tr key={cells[0]}>{cells.map((x, i) => <td key={head[i]}>{x}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </details>
  );
}
