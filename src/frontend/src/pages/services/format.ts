import type { ServiceKind, ServiceState, ServiceSummary } from '../../services/controlPlaneService';

export const STATE_LABEL: Record<ServiceState, string> = {
  up: '실행 중', degraded: '성능 저하', down: '중지', unknown: '상태 없음',
};

export const STATE_DOT: Record<ServiceState, string> = {
  up: 'ui-dot ui-dot-ok ui-dot-live', degraded: 'ui-dot ui-dot-warn', down: 'ui-dot ui-dot-danger', unknown: 'ui-dot',
};

export const KIND_LABEL: Record<ServiceKind, string> = {
  launchd: 'launchd', docker: 'docker', batch: '배치', cli: 'CLI', repo: '레포', static: '정적',
};

/** Only launchd/docker services have start/stop/restart in agentd. */
export const isControllable = (s: ServiceSummary) => s.kind === 'launchd' || s.kind === 'docker';

const BACKUP_STALE_MS = 48 * 3600_000;
export const isBackupStale = (iso: string | null, now = Date.now()) =>
  iso !== null && now - new Date(iso).getTime() > BACKUP_STALE_MS;

export function relativeTime(iso: string | number | null, now = Date.now()): string {
  if (iso === null) return '-';
  const t = typeof iso === 'number' ? iso : new Date(iso).getTime();
  if (Number.isNaN(t)) return '-';
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 10) return '방금';
  if (s < 60) return `${s}초 전`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}분 전`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}시간 전`;
  return `${Math.round(h / 24)}일 전`;
}

export const percent = (v: number | null) => (v === null ? '-' : `${(v * 100).toFixed(v >= 0.9995 ? 0 : 1)}%`);

/** Mean of avail24h over services that report it (unknown/cli excluded). */
export function averageAvailability(list: ServiceSummary[]): number | null {
  const xs = list.map((s) => s.avail24h).filter((v): v is number => typeof v === 'number');
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

export const hostOf = (url: string) => {
  try { return new URL(url).host; } catch { return url; }
};

// ── D4 (agentd v0.2.0) ─────────────────────────────────────
export const ISSUE_LABEL: Record<string, string> = {
  backup_stale: '백업 지연',
  tunnel_url_missing: '터널 주소 없음',
  high_restarts: '재시작 잦음',
};
export const issueLabel = (code: string) => ISSUE_LABEL[code] ?? code;

/** Human text for agentd `reason`; unknown codes fall back to the raw code. */
const REASON_LABEL: Record<string, string> = {
  backup_stale: '백업이 36시간 넘게 없습니다',
};
export const reasonLabel = (code: string) => REASON_LABEL[code] ?? code;

const stateText = (s: string | undefined) => (s && s in STATE_LABEL ? STATE_LABEL[s as ServiceState] : s ?? '-');

/** One-line Korean summary of an /api/ops/events item. */
export function describeEvent(e: { type?: string; from?: string; to?: string; kind?: string; reason?: string | null }): string {
  if (e.type === 'notify') return e.kind === 'recovery' ? '복구 알림 생성' : '장애 알림 생성';
  if (e.type === 'notify_suppressed') return `알림 억제 (30분 내 중복, ${stateText(e.to)})`;
  const base = `${stateText(e.from)} → ${stateText(e.to)}`;
  return e.reason ? `${base} · ${reasonLabel(e.reason)}` : base;
}

/** Tone for an event row dot. */
export function eventTone(e: { type?: string; to?: string; kind?: string }): 'ok' | 'warn' | 'danger' | 'neutral' {
  if (e.type === 'notify_suppressed') return 'neutral';
  const to = e.type === 'notify' ? (e.kind === 'recovery' ? 'up' : 'down') : e.to;
  return to === 'up' ? 'ok' : to === 'degraded' ? 'warn' : to === 'down' ? 'danger' : 'neutral';
}

export function clockTime(iso: string | number): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
}
