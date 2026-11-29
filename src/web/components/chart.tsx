import { useMemo, useRef, useState } from 'preact/hooks';
import { euro, shortDay, date } from '../format';
import { addDays, localDay } from '../../shared/time';

export interface ChartSeries { key: string; label: string; color: string; dash?: string; values: (number | null)[] }

/** Liniendiagramm mit Datenlücken (fehlende Werte werden nicht als 0 gezeichnet). */
export function PriceChart({ days, series, lowValue }: { days: string[]; series: ChartSeries[]; lowValue: number | null }) {
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const W = 760; const H = 280; const L = 64; const R = 14; const T = 14; const B = 32;
  const all = series.flatMap((s) => s.values).filter((v): v is number => v !== null);
  const { min, max } = useMemo(() => {
    if (!all.length) return { min: 0, max: 1 };
    const mn = Math.min(...all); const mx = Math.max(...all);
    const pad = Math.max(100, (mx - mn) * 0.12);
    return { min: Math.max(0, mn - pad), max: mx + pad };
  }, [all.join(',')]);
  const x = (i: number) => L + (days.length <= 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (days.length - 1));
  const y = (v: number) => T + (1 - (v - min) / (max - min || 1)) * (H - T - B);
  const ticks = 4;
  const labelEvery = Math.max(1, Math.ceil(days.length / 8));

  function path(values: (number | null)[]): string {
    let d = ''; let pen = false;
    values.forEach((v, i) => {
      if (v === null) { pen = false; return; }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  }

  function onMove(e: PointerEvent) {
    const svg = ref.current; if (!svg || days.length === 0) return;
    const rect = svg.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const i = Math.round(((px - L) / (W - L - R)) * (days.length - 1));
    setHover(Math.max(0, Math.min(days.length - 1, i)));
  }

  if (!all.length) return <div class="empty-state">Noch keine bestätigten Preise für diesen Zeitraum. Die Preishistorie beginnt mit der ersten erfolgreichen Prüfung.</div>;
  return (
    <div style="position:relative">
      <svg ref={ref} class="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Preisentwicklung" onPointerMove={onMove as any} onPointerDown={onMove as any} onPointerLeave={() => setHover(null)}>
        {Array.from({ length: ticks + 1 }, (_, k) => {
          const v = min + ((max - min) * k) / ticks;
          return <g><line class="grid" x1={L} x2={W - R} y1={y(v)} y2={y(v)} /><text x={L - 6} y={y(v) + 4} text-anchor="end">{euro(Math.round(v)).replace(/,\d\d\s?€/, ' €')}</text></g>;
        })}
        {days.map((d, i) => (i % labelEvery === 0 || i === days.length - 1 ? <text x={x(i)} y={H - 10} text-anchor="middle">{shortDay(d)}</text> : null))}
        {series.map((s) => <path d={path(s.values)} fill="none" stroke={s.color} stroke-width={s.key === 'best' ? 2.6 : 1.8} stroke-dasharray={s.dash} stroke-linejoin="round" stroke-linecap="round" />)}
        {series.map((s) => s.values.map((v, i) => {
          if (v === null) return null;
          const isolated = (i === 0 || s.values[i - 1] === null) && (i === s.values.length - 1 || s.values[i + 1] === null);
          return isolated ? <circle cx={x(i)} cy={y(v)} r="3" fill={s.color} /> : null;
        }))}
        {lowValue !== null && series.filter((s) => s.key === 'best').flatMap((s) => s.values.map((v, i) => (v === lowValue ? (
          <g><circle cx={x(i)} cy={y(v)} r="6" fill="none" stroke="rgb(21,128,61)" stroke-width="2" /><text x={x(i)} y={y(v) - 10} text-anchor="middle" style="fill:rgb(21,128,61);font-weight:600">▼ Tiefstpreis</text></g>
        ) : null)))}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="var(--text-3)" stroke-dasharray="3 3" />}
        {hover !== null && series.map((s) => (s.values[hover] !== null ? <circle cx={x(hover)} cy={y(s.values[hover]!)} r="4" fill={s.color} stroke="var(--surface)" stroke-width="2" /> : null))}
      </svg>
      {hover !== null && (
        <div class="card" style={{ position: 'absolute', top: '4px', left: hover > days.length / 2 ? '70px' : 'auto', right: hover > days.length / 2 ? 'auto' : '16px', padding: '8px 12px', fontSize: '0.82rem', pointerEvents: 'none' }}>
          <strong>{date(days[hover])}</strong>
          {series.map((s) => <div class="row" style="gap:6px"><span style={{ width: '10px', height: '3px', background: s.color, display: 'inline-block' }} />{s.label}: <span class="num">{s.values[hover] === null ? 'kein Wert' : euro(s.values[hover])}</span></div>)}
        </div>
      )}
    </div>
  );
}

export function dayRange(firstDay: string | null, range: number | 'alle'): string[] {
  const today = localDay(new Date());
  const start = range === 'alle' ? (firstDay ?? today) : addDays(today, -(range - 1));
  const out: string[] = [];
  for (let d = start; d <= today; d = addDays(d, 1)) out.push(d);
  return out;
}
