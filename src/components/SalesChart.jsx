import { useEffect, useRef, useState } from 'react';
import { useApp } from '../context.jsx';

const H = 220;
const TOP = 12;
const BOTTOM = 26;

// Tick steps of 1, 2 or 5 times a power of ten.
function ticksFor(max) {
  const rough = (max || 1) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((n) => n * power).find((s) => s >= rough);
  return Array.from({ length: Math.ceil((max || 1) / step) + 1 }, (_, i) => i * step);
}

// Past two months, single days are too thin to read, so show months.
function group(daily, locale) {
  const label = (day, options) => new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(new Date(day));
  if (daily.length <= 62) {
    return daily.map((d) => ({ ...d, short: label(d.day, { day: 'numeric', month: 'short' }), long: label(d.day, { dateStyle: 'full' }) }));
  }
  const months = new Map();
  for (const d of daily) {
    const key = d.day.slice(0, 7);
    const m = months.get(key) ?? { day: key, sales: 0, count: 0, short: label(d.day, { month: 'short' }), long: label(d.day, { month: 'long', year: 'numeric' }) };
    m.sales += d.sales;
    m.count += d.count;
    months.set(key, m);
  }
  return [...months.values()];
}

export default function SalesChart({ daily }) {
  const { settings, money } = useApp();
  const box = useRef(null);
  const [width, setWidth] = useState(600);
  const [hover, setHover] = useState(null);
  useEffect(() => {
    const observer = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  const data = group(daily, settings.locale);
  const ticks = ticksFor(Math.max(...data.map((d) => d.sales)));
  const top = ticks.at(-1);
  const axis = new Intl.NumberFormat(settings.locale, top >= 10_000 ? { notation: 'compact' } : { maximumFractionDigits: 2 });
  const left = 52;
  const slot = (width - left) / data.length;
  const bar = Math.max(1, Math.min(24, slot - 2));
  const y = (v) => TOP + (H - TOP - BOTTOM) * (1 - v / top);
  const every = Math.ceil(data.length / Math.max(1, Math.floor((width - left) / 64)));
  const point = data[hover];

  return (
    <figure className="chart" ref={box}>
      <svg width={width} height={H} role="img" aria-label="Sales over time. The table below has every figure.">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={left} x2={width} y1={y(t)} y2={y(t)} className={t ? 'gridline' : 'baseline'} />
            <text x={left - 8} y={y(t) + 4} textAnchor="end">{axis.format(t)}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = left + slot * i + (slot - bar) / 2;
          const h = y(0) - y(d.sales);
          const r = Math.min(4, bar / 2, h);
          return (
            <g key={d.day} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={left + slot * i} y={TOP} width={slot} height={H - TOP - BOTTOM} fill="transparent" />
              {h > 0 && <path className={hover === null || hover === i ? 'bar' : 'bar dim'} d={`M${x},${y(0)} v${-(h - r)} q0,${-r} ${r},${-r} h${bar - 2 * r} q${r},0 ${r},${r} v${h - r} z`} />}
              {i % every === 0 && <text x={left + slot * (i + 0.5)} y={H - 8} textAnchor="middle">{d.short}</text>}
            </g>
          );
        })}
      </svg>
      {point && (
        <div className="tooltip" style={{ left: Math.min(Math.max(left + slot * (hover + 0.5), 112), width - 112) }}>
          <b>{money(point.sales)}</b>
          <span>{point.long}</span>
          <span>{point.count} {point.count === 1 ? 'invoice' : 'invoices'}</span>
        </div>
      )}
      <details>
        <summary>Show as table</summary>
        <div className="scroll tall">
          <table className="ledger">
            <thead><tr><th>Period</th><th className="num">Invoices</th><th className="num">Sales</th></tr></thead>
            <tbody>{data.map((d) => <tr key={d.day}><td>{d.long}</td><td className="num">{d.count}</td><td className="num">{money(d.sales)}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
