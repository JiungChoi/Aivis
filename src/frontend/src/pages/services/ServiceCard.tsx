import type { ServiceAction, ServiceSummary } from '../../services/controlPlaneService';
import { IconExternal, IconLogs } from './icons';
import { STATE_DOT, STATE_LABEL, KIND_LABEL, isControllable, isBackupStale, relativeTime, hostOf, issueLabel, reasonLabel } from './format';
import { AvailMeter } from './AvailBar';

export const PENDING_LABEL: Record<ServiceAction | 'job' | 'reissue', string> = {
  start: '켜는 중…', stop: '끄는 중…', restart: '재시작 중…', job: '실행 중…', reissue: '재발급 중…',
};

export default function ServiceCard({ service: s, selected, pending, onAction, onOpenDetail }: {
  service: ServiceSummary;
  selected: boolean;
  pending: keyof typeof PENDING_LABEL | undefined;
  onAction: (s: ServiceSummary, action: ServiceAction) => void;
  onOpenDetail: (s: ServiceSummary) => void;
}) {
  const controllable = isControllable(s);
  const running = s.state === 'up' || s.state === 'degraded';
  const issues = s.issues ?? [];
  // agentd v0.2 judges backup_stale (36h); older agentd → client-side 48h fallback.
  const stale = issues.includes('backup_stale') || isBackupStale(s.lastBackupAt);
  const showReason = !!s.reason && s.state !== 'up';

  return (
    <article className={`ui-card svc-card${selected ? ' is-selected' : ''}`} aria-label={s.displayName}>
      <div className="svc-card-head">
        <span className={STATE_DOT[s.state]} title={STATE_LABEL[s.state]} />
        <button type="button" className="svc-card-name" onClick={() => onOpenDetail(s)}>{s.displayName}</button>
        {pending
          ? <span className="ui-badge ui-badge-accent">{PENDING_LABEL[pending]}</span>
          : <span className="ui-badge ui-badge-neutral">{KIND_LABEL[s.kind] ?? s.kind}</span>}
      </div>

      {(issues.length > 0 || showReason) && (
        <div className="svc-issues">
          {issues.map((code) => <span key={code} className="ui-badge ui-badge-warn" title={code}>{issueLabel(code)}</span>)}
          {showReason && <span className="svc-reason" title={s.reason!}>{reasonLabel(s.reason!)}</span>}
        </div>
      )}

      <dl className="svc-meta">
        <dt>상태</dt><dd>{STATE_LABEL[s.state]}{s.pid ? ` · pid ${s.pid}` : ''}</dd>
        <dt>버전</dt><dd>{s.version ?? '-'}</dd>
        <dt>포트</dt><dd>{s.port ?? '-'}</dd>
        <dt>공개 주소</dt>
        <dd>
          {s.publicUrl
            ? <a className="svc-link" href={s.publicUrl} target="_blank" rel="noreferrer" title={s.publicUrl}>{hostOf(s.publicUrl)}</a>
            : <span className="is-muted">없음</span>}
        </dd>
        <dt>마지막 백업</dt>
        <dd className={stale ? 'is-warn' : s.lastBackupAt ? undefined : 'is-muted'} title={s.lastBackupAt ?? undefined}>
          {s.lastBackupAt ? relativeTime(s.lastBackupAt) : '없음'}{stale ? ' · 지연' : ''}
        </dd>
        {s.lastRunAt && (<><dt>마지막 실행</dt><dd>{relativeTime(s.lastRunAt)}</dd></>)}
      </dl>

      <div className="svc-avail" aria-label="가용성">
        <AvailMeter label="24h" value={s.avail24h} />
        <AvailMeter label="7d" value={s.avail7d} />
      </div>

      <div className="svc-actions">
        {controllable && (running ? (
          <>
            <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" disabled={!!pending} onClick={() => onAction(s, 'stop')}>끄기</button>
            <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" disabled={!!pending} onClick={() => onAction(s, 'restart')}>재시작</button>
          </>
        ) : (
          <button type="button" className="ui-btn ui-btn-primary ui-btn-sm" disabled={!!pending} onClick={() => onAction(s, 'start')}>켜기</button>
        ))}
        <span className="svc-spacer" />
        {s.openUrl && (
          <a className="ui-btn ui-btn-ghost ui-btn-sm ui-btn-icon" href={s.openUrl} target="_blank" rel="noreferrer"
            aria-label={`${s.displayName} 열기`} title="열기"><IconExternal /></a>
        )}
        <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm ui-btn-icon" onClick={() => onOpenDetail(s)}
          aria-label={`${s.displayName} 상세·로그`} title="상세·로그"><IconLogs /></button>
      </div>
    </article>
  );
}
