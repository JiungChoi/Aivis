import type { AvailSeries } from '../../services/controlPlaneService';
import { clockTime, percent } from './format';

/** Card mini meter: one horizontal bar per range. Tokens: chart-grid track, chart-seq-3 fill. */
export function AvailMeter({ label, value }: { label: string; value: number | null | undefined }) {
  const v = typeof value === 'number' ? Math.max(0, Math.min(1, value)) : null;
  return (
    <div className="svc-avail-row">
      <span className="svc-avail-label">{label}</span>
      <span className="svc-avail-track" role="meter" aria-label={`가용성 ${label}`}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={v === null ? undefined : Math.round(v * 1000) / 10}>
        {v !== null && <span className={`svc-avail-fill${v < 0.99 ? ' is-dip' : ''}`} style={{ width: `${v * 100}%` }} />}
      </span>
      <span className="svc-avail-value">{percent(v)}</span>
    </div>
  );
}

const H = 40;

/** Detail sparkline: one column per bin (24h = 5 min, 7d = 35 min). Empty bins draw a baseline tick. */
export function AvailSpark({ series }: { series: AvailSeries }) {
  const n = series.points.length;
  if (n === 0) return <p className="svc-help">아직 표본이 없습니다.</p>;
  return (
    <figure className="svc-spark">
      <svg viewBox={`0 0 ${n} ${H}`} preserveAspectRatio="none" role="img"
        aria-label={`가용성 ${series.range} 평균 ${percent(series.ratio)}`}>
        {series.points.map((p, i) => {
          if (p.ratio === null) return <rect key={p.t} className="svc-spark-empty" x={i} y={H - 2} width={0.86} height={2} />;
          const h = Math.max(2, p.ratio * H);
          const cls = p.ratio >= 0.999 ? 'svc-spark-ok' : 'svc-spark-dip';
          return (
            <rect key={p.t} className={cls} x={i} y={H - h} width={0.86} height={h}>
              <title>{`${clockTime(p.t)} · ${percent(p.ratio)} (정상 ${p.up} · 저하 ${p.degraded} · 중지 ${p.down})`}</title>
            </rect>
          );
        })}
      </svg>
      <figcaption className="svc-spark-axis">
        <span>{clockTime(series.from)}</span>
        <span>{clockTime(series.to)}</span>
      </figcaption>
    </figure>
  );
}
