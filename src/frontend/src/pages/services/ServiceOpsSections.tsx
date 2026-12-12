import { useEffect, useState } from 'react';
import {
  controlPlaneService, describeOpsError, needsRedeploy,
  type AvailRange, type AvailSeries, type OpsEvent,
} from '../../services/controlPlaneService';
import { AvailSpark } from './AvailBar';
import { clockTime, describeEvent, eventTone, percent, relativeTime } from './format';

const RANGES: { key: AvailRange; label: string }[] = [{ key: '24h', label: '24시간' }, { key: '7d', label: '7일' }];
const EVENT_LIMIT = 20;
// Series bins are 5/35 min — refetching every 10s poll is wasteful; every 6th tick (~1 min) is enough.
const AVAIL_EVERY = 6;

/** Availability timeline with 24h/7d toggle (agentd /v1/services/:name/avail). */
export function AvailSection({ name, refreshKey }: { name: string; refreshKey: number }) {
  const [range, setRange] = useState<AvailRange>('24h');
  const [series, setSeries] = useState<AvailSeries | null>(null);
  const [error, setError] = useState<{ text: string; quiet: boolean } | null>(null);
  const tick = Math.floor(refreshKey / AVAIL_EVERY);

  useEffect(() => { setSeries(null); setError(null); }, [name, range]);

  useEffect(() => {
    let alive = true;
    controlPlaneService.avail(name, range)
      .then((s) => { if (alive) { setSeries(s); setError(null); } })
      .catch((e) => { if (alive) setError({ text: describeOpsError(e), quiet: needsRedeploy(e) }); });
    return () => { alive = false; };
  }, [name, range, tick]);

  return (
    <section className="svc-section">
      <div className="svc-section-head">
        <h3 className="ui-section-title">가용성{series ? ` · ${percent(series.ratio)}` : ''}</h3>
        <div className="svc-chips" role="group" aria-label="가용성 범위">
          {RANGES.map((r) => (
            <button key={r.key} type="button" className="ui-chip" aria-pressed={r.key === range} onClick={() => setRange(r.key)}>{r.label}</button>
          ))}
        </div>
      </div>
      {error && !series
        ? <p className={error.quiet ? 'svc-help' : 'ui-error'} role={error.quiet ? undefined : 'alert'}>{error.text}</p>
        : series ? <AvailSpark series={series} /> : <span className="ui-skeleton" style={{ height: 56 }} />}
    </section>
  );
}

/** Recent transitions / notify events for one service (agentd /v1/events). */
export function EventsSection({ name, refreshKey }: { name: string; refreshKey: number }) {
  const [items, setItems] = useState<OpsEvent[] | null>(null);
  const [error, setError] = useState<{ text: string; quiet: boolean } | null>(null);

  useEffect(() => { setItems(null); setError(null); }, [name]);

  useEffect(() => {
    let alive = true;
    controlPlaneService.events({ service: name, limit: EVENT_LIMIT })
      .then((r) => { if (alive) { setItems(r.items); setError(null); } })
      .catch((e) => { if (alive) setError({ text: describeOpsError(e), quiet: needsRedeploy(e) }); });
    return () => { alive = false; };
  }, [name, refreshKey]);

  return (
    <section className="svc-section">
      <h3 className="ui-section-title">최근 이벤트</h3>
      {error && !items ? (
        <p className={error.quiet ? 'svc-help' : 'ui-error'} role={error.quiet ? undefined : 'alert'}>{error.text}</p>
      ) : !items ? (
        <span className="ui-skeleton" style={{ height: 72 }} />
      ) : items.length === 0 ? (
        <p className="svc-help">상태 변화가 기록되지 않았습니다.</p>
      ) : (
        <ol className="svc-events">
          {items.map((e, i) => {
            const tone = eventTone(e);
            return (
              <li key={`${e.ts}-${i}`} className="svc-event">
                <span className={tone === 'neutral' ? 'ui-dot' : `ui-dot ui-dot-${tone}`} />
                <span className="svc-event-text">{describeEvent(e)}</span>
                <time className="svc-event-time" dateTime={e.ts} title={clockTime(e.ts)}>{relativeTime(e.ts)}</time>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
