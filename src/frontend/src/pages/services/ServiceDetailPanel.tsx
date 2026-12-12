import { useCallback, useEffect, useRef, useState } from 'react';
import {
  controlPlaneService, describeError,
  type ServiceDetail, type ServiceSummary, type LogTail,
} from '../../services/controlPlaneService';
import { IconClose, IconRefresh } from './icons';
import { STATE_DOT, STATE_LABEL } from './format';
import { AvailSection, EventsSection } from './ServiceOpsSections';

const LOG_LINES = 200;

/** Right drawer: availability timeline, recent events, health raw, per-label launchctl state, containers, jobs, tunnel, log tail. */
export default function ServiceDetailPanel({ service, refreshKey, busy, onClose, onRunJob, onReissue }: {
  service: ServiceSummary;
  refreshKey: number;   // bumps on each 10s poll
  busy: boolean;
  onClose: () => void;
  onRunJob: (label: string) => void;
  onReissue: () => void;
}) {
  const [detail, setDetail] = useState<ServiceDetail | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [logName, setLogName] = useState<string | null>(null);
  const [log, setLog] = useState<LogTail | null>(null);
  const [logError, setLogError] = useState<string | null>(null);
  const [logLoading, setLogLoading] = useState(false);
  const logRef = useRef<HTMLPreElement>(null);

  // Keep the tail in view (newest line at the bottom).
  useEffect(() => { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; }, [log]);

  // Reset when switching service.
  useEffect(() => { setDetail(null); setLog(null); setLogName(null); setDetailError(null); }, [service.name]);

  useEffect(() => {
    let alive = true;
    controlPlaneService.detail(service.name)
      .then((d) => { if (alive) { setDetail(d); setDetailError(null); } })
      .catch((e) => { if (alive) setDetailError(describeError(e)); });
    return () => { alive = false; };
  }, [service.name, refreshKey]);

  // Default log = first allowed one.
  useEffect(() => {
    if (!logName && detail?.detail.logs.length) setLogName(detail.detail.logs[0]);
  }, [detail, logName]);

  const loadLog = useCallback(async () => {
    if (!logName) return;
    setLogLoading(true);
    try {
      setLog(await controlPlaneService.logs(service.name, logName, LOG_LINES));
      setLogError(null);
    } catch (e) {
      setLog(null);
      setLogError(describeError(e));
    } finally {
      setLogLoading(false);
    }
  }, [service.name, logName]);

  useEffect(() => { loadLog(); }, [loadLog, refreshKey]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const d = detail?.detail;
  const state = detail?.state ?? service.state;

  return (
    <aside className="svc-panel" aria-label={`${service.displayName} 상세`}>
      <div className="svc-panel-head">
        <span className={STATE_DOT[state]} title={STATE_LABEL[state]} />
        <h2 className="svc-panel-title">{service.displayName}</h2>
        <span className="ui-badge ui-badge-neutral">{STATE_LABEL[state]}</span>
        <button type="button" className="ui-btn ui-btn-ghost ui-btn-icon ui-btn-sm" aria-label="닫기" onClick={onClose}><IconClose /></button>
      </div>

      <div className="svc-panel-body">
        <AvailSection name={service.name} refreshKey={refreshKey} />
        <EventsSection name={service.name} refreshKey={refreshKey} />

        {detailError && !detail && <p className="ui-error" role="alert">{detailError}</p>}
        {!detail && !detailError && (
          <div className="svc-section">
            <span className="ui-skeleton" style={{ height: 80 }} />
            <span className="ui-skeleton" style={{ height: 120 }} />
          </div>
        )}

        {d && (
          <>
            <section className="svc-section">
              <h3 className="ui-section-title">Health</h3>
              {d.health ? (
                <>
                  <p className="svc-help">
                    <span className="svc-mono">{d.health.url}</span> · {d.health.code ?? '응답 없음'}
                    {d.health.ms !== null ? ` · ${d.health.ms}ms` : ''}
                  </p>
                  <pre className="svc-pre">{JSON.stringify(d.health.body ?? d.health.error, null, 2)}</pre>
                </>
              ) : <p className="svc-help">health 경로가 없는 서비스입니다.</p>}
            </section>

            {d.labels && d.labels.length > 0 && (
              <section className="svc-section">
                <h3 className="ui-section-title">launchd 라벨</h3>
                <div className="svc-table-wrap">
                  <table className="ui-table">
                    <thead><tr><th>라벨</th><th>역할</th><th>상태</th><th className="num">pid</th><th>종료</th></tr></thead>
                    <tbody>
                      {d.labels.map((l) => (
                        <tr key={l.label}>
                          <td className="svc-mono">{l.label}</td>
                          <td>{l.role}</td>
                          <td>{l.loaded ? (l.state ?? '-') : '미로드'}</td>
                          <td className="num">{l.pid ?? '-'}</td>
                          <td>{l.lastExit ?? '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {(d.containers || d.dockerError) && (
              <section className="svc-section">
                <h3 className="ui-section-title">컨테이너</h3>
                {d.dockerError && <p className="ui-error">{d.dockerError}</p>}
                {d.containers && (
                  <div className="svc-table-wrap">
                    <table className="ui-table">
                      <thead><tr><th>이름</th><th>상태</th><th>health</th></tr></thead>
                      <tbody>
                        {d.containers.map((c) => (
                          <tr key={c.name}>
                            <td className="svc-mono">{c.name}</td>
                            <td>{c.status}</td>
                            <td>{c.health ?? '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            {d.jobs.length > 0 && (
              <section className="svc-section">
                <h3 className="ui-section-title">배치 잡</h3>
                {d.jobs.map((label) => (
                  <div key={label} className="svc-section-head">
                    <span className="svc-mono">{label}</span>
                    <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" disabled={busy} onClick={() => onRunJob(label)}>지금 실행</button>
                  </div>
                ))}
              </section>
            )}

            {d.tunnel.length > 0 && (
              <section className="svc-tunnel">
                <h3 className="ui-section-title">터널</h3>
                <p className="svc-help">
                  끄기·재시작은 서버만 내리므로 공개 주소는 <strong>유지됩니다</strong>. 재발급하면 주소가 바뀌어 폰 홈 화면 아이콘이 무효가 됩니다.
                </p>
                <div><button type="button" className="ui-btn ui-btn-danger ui-btn-sm" disabled={busy} onClick={onReissue}>주소 재발급</button></div>
              </section>
            )}

            <section className="svc-section">
              <div className="svc-section-head">
                <h3 className="ui-section-title">로그 (마지막 {LOG_LINES}줄)</h3>
                <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={loadLog} disabled={!logName || logLoading}>
                  <IconRefresh />새로고침
                </button>
              </div>
              {d.logs.length === 0 ? <p className="svc-help">허용된 로그가 없습니다.</p> : (
                <>
                  <div className="svc-chips" role="group" aria-label="로그 선택">
                    {d.logs.map((n) => (
                      <button key={n} type="button" className="ui-chip" aria-pressed={n === logName} onClick={() => setLogName(n)}>{n}</button>
                    ))}
                  </div>
                  {logError
                    ? <p className="ui-error">{logError}</p>
                    : <pre ref={logRef} className="svc-pre svc-pre-logs" aria-busy={logLoading}>{log ? (log.lines.join('\n') || '(비어 있음)') : '불러오는 중…'}</pre>}
                </>
              )}
            </section>
          </>
        )}
      </div>
    </aside>
  );
}
