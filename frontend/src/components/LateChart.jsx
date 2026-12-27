import { useEffect, useRef, useState } from 'react';
import { TEXT as t } from '../lib/texts.js';
import Table from './Table.jsx';

const HEIGHT = 230;
const UP = 14;
const DOWN = 30;
const RIGHT = 18;

function niceStep(max) {
  const power = 10 ** Math.floor(Math.log10(max / 3));
  return [1, 2, 5, 10].map((m) => m * power).find((step) => max / step <= 4) ?? 10 * power;
}

/** The width of an element, kept up to date. It is 0 while the element is hidden. */
function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const watcher = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    watcher.observe(ref.current);
    return () => watcher.disconnect();
  }, []);
  return [ref, width];
}

export default function LateChart({ feeAt, days, room, money }) {
  const [box, measured] = useWidth();
  const [hover, setHover] = useState(null);
  const width = Math.max(240, measured);
  const top = feeAt(90) || 1;
  const step = niceStep(top);
  const maxY = Math.ceil(top / step) * step;
  const left = 14 + money(maxY).length * 7.5;
  const x = (d) => left + (d / 90) * (width - left - RIGHT);
  const y = (v) => HEIGHT - DOWN - (v / maxY) * (HEIGHT - UP - DOWN);
  const line = `M${x(0)} ${y(0)}L${x(90)} ${y(feeAt(90))}`;
  const lines = Array.from({ length: Math.round(maxY / step) + 1 }, (_, i) => i * step);
  const shown = hover ?? days;
  const follow = (event) => {
    const px = event.clientX - event.currentTarget.getBoundingClientRect().left;
    setHover(Math.min(90, Math.max(0, Math.round(((px - left) / (width - left - RIGHT)) * 90))));
  };
  return (
    <div className="chart">
      <p className="note">{t.lateChart}</p>
      <div className="plot" ref={box}>
        {measured > 0 && (
          <svg width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} role="img" aria-label={`${t.lateChart}. ${t.daysLate(90)}: ${money(feeAt(90))}`}
            onPointerMove={follow} onPointerLeave={() => setHover(null)}>
            {lines.map((v) => (
              <g key={v}>
                <line className="gridline" x1={left} x2={width - RIGHT} y1={y(v)} y2={y(v)} />
                <text x={left - 8} y={y(v) + 4} textAnchor="end">{money(v)}</text>
              </g>
            ))}
            {[0, 30, 60, 90].map((d) => <text key={d} x={x(d)} y={HEIGHT - 8} textAnchor="middle">{d}</text>)}
            <path className="area" d={`${line}V${y(0)}Z`} />
            {room !== null && room <= maxY && (
              <>
                <line className="limit" x1={left} x2={width - RIGHT} y1={y(room)} y2={y(room)} />
                <text x={left + 6} y={y(room) + (y(room) < 32 ? 16 : -6)}>{t.lateLimit(money(room))}</text>
              </>
            )}
            <path className="line" d={line} />
            {hover !== null && <line className="cross" x1={x(shown)} x2={x(shown)} y1={UP} y2={HEIGHT - DOWN} />}
            <circle className="dot" cx={x(shown)} cy={y(feeAt(shown))} r="6" />
          </svg>
        )}
        {hover !== null && (
          <div className="tip" style={hover > 45 ? { right: width - x(hover) + 12 } : { left: x(hover) + 12 }}><b>{money(feeAt(hover))}</b>{t.daysLate(hover)}</div>
        )}
      </div>
      <Table head={[t.day, t.penalty]} rows={[1, 7, 14, 30, 60, 90].map((d) => [String(d), money(feeAt(d))])} />
    </div>
  );
}
