import { useCallback, useEffect, useState } from 'react';
import {
  controlPlaneService, describeError, describeOpsError, needsRedeploy, type NotifyItem,
} from '../../services/controlPlaneService';
import { toast } from '../../stores/toastStore';
import { clockTime, relativeTime } from './format';

/**
 * Undelivered agentd notices (/api/ops/notify/outbox). The orchestrator normally relays these to KakaoTalk
 * and acks them; '확인' here acks by hand (removes from the outbox — it will not be relayed afterwards).
 */
export default function NotifyOutboxPanel({ refreshKey, nameOf }: {
  refreshKey: number;
  nameOf: (service: string) => string;
}) {
  const [items, setItems] = useState<NotifyItem[] | null>(null);
  const [error, setError] = useState<{ text: string; quiet: boolean } | null>(null);
  const [acking, setAcking] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    try {
      const r = await controlPlaneService.outbox();
      setItems(r.items);
      setError(null);
    } catch (e) {
      setError({ text: describeOpsError(e), quiet: needsRedeploy(e) });
    }
  }, []);

  useEffect(() => { load(); }, [load, refreshKey]);

  async function ack(ids: string[]) {
    setAcking((s) => new Set([...s, ...ids]));
    try {
      const r = await controlPlaneService.ack(ids);
      setItems((xs) => xs?.filter((x) => !ids.includes(x.id)) ?? xs);
      toast.success(`알림 ${r.acked}건 확인 · 남은 알림 ${r.remaining}건`);
    } catch (e) {
      toast.error(needsRedeploy(e) ? describeOpsError(e) : describeError(e));
    } finally {
      setAcking((s) => { const n = new Set(s); ids.forEach((id) => n.delete(id)); return n; });
      load();
    }
  }

  // Older backend/agentd: keep the tab clean — a one-line hint instead of an empty card.
  if (error?.quiet && !items) return <p className="svc-help">알림 대기함: {error.text}</p>;

  const count = items?.length ?? 0;
  return (
    <section className="ui-card svc-outbox" aria-label="알림 대기함">
      <div className="svc-section-head">
        <h2 className="ui-section-title">알림 대기함{items ? ` · ${count}건` : ''}</h2>
        {count > 1 && (
          <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" disabled={acking.size > 0}
            onClick={() => ack(items!.map((x) => x.id))}>모두 확인</button>
        )}
      </div>
      {error && !items ? (
        <p className="ui-error" role="alert">{error.text}</p>
      ) : !items ? (
        <span className="ui-skeleton" style={{ height: 56 }} />
      ) : count === 0 ? (
        <p className="svc-help">전달 대기 중인 알림이 없습니다.</p>
      ) : (
        <ul className="svc-outbox-list">
          {items.map((n) => (
            <li key={n.id} className="svc-outbox-item">
              <span className={n.kind === 'recovery' ? 'ui-badge ui-badge-ok' : 'ui-badge ui-badge-danger'}>
                {n.kind === 'recovery' ? '복구' : '장애'}
              </span>
              <div className="svc-outbox-text">
                <div className="svc-outbox-subject">{n.subject || nameOf(n.service)}</div>
                {n.body && <div className="svc-outbox-body">{n.body}</div>}
                <time className="svc-event-time" dateTime={n.ts} title={clockTime(n.ts)}>{nameOf(n.service)} · {relativeTime(n.ts)}</time>
              </div>
              <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" disabled={acking.has(n.id)}
                onClick={() => ack([n.id])}>{acking.has(n.id) ? '확인 중…' : '확인'}</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
