import { API_BASE } from '../config';

// Control plane (documents/control-plane-plan.md): /api/auth/* + /api/services/** proxied to Aivis-Agentd.
// Uses its own fetch (credentials: 'include') because these endpoints return raw agentd JSON, not the
// { success, data } envelope, and rely on the HttpOnly session cookie.

export type ServiceState = 'up' | 'down' | 'degraded' | 'unknown';
export type ServiceKind = 'launchd' | 'docker' | 'batch' | 'cli' | 'repo' | 'static';
export type ServiceAction = 'start' | 'stop' | 'restart';

/** agentd v0.2.0 operational issues (README "운영 이슈"). Unknown codes are shown raw. */
export type ServiceIssue = 'backup_stale' | 'tunnel_url_missing' | 'high_restarts' | (string & {});

export interface ServiceSummary {
  name: string;
  displayName: string;
  kind: ServiceKind;
  state: ServiceState;
  /** Why the state is not plain up (e.g. backup_stale). Absent on agentd < 0.2. */
  reason?: string | null;
  issues?: ServiceIssue[];
  pid: number | null;
  lastExit: string | null;
  version: string | null;
  port: number | null;
  publicUrl: string | null;
  openUrl: string | null;
  lastBackupAt: string | null;
  lastRunAt: string | null;
  avail24h: number | null;
  avail7d?: number | null;
  checkedAt: string | null;
}

export interface LabelStatus {
  label: string;
  role: string;
  loaded: boolean;
  state: string | null;
  pid: number | null;
  lastExit: string | null;
  runs?: number | null;
}

export interface ContainerStatus {
  name: string;
  service: string;
  state: string;
  status: string;
  health: string | null;
  tunnel: boolean;
}

export interface ServiceDetail extends ServiceSummary {
  detail: {
    health: { url: string; ok: boolean; code: number | null; ms: number | null; body: unknown; error: string | null } | null;
    labels: LabelStatus[] | null;
    containers: ContainerStatus[] | null;
    dockerError: string | null;
    logs: string[];
    jobs: string[];
    tunnel: string[];
  };
}

export interface LogTail {
  service: string;
  log: string;
  source: string;
  lines: string[];
}

export type AvailRange = '24h' | '7d';

export interface AvailPoint {
  t: number;
  ratio: number | null;
  state: ServiceState;
  up: number;
  degraded: number;
  down: number;
  unknown: number;
}

export interface AvailSeries {
  range: AvailRange;
  binMs: number;
  from: number;
  to: number;
  ratio: number | null;
  points: AvailPoint[];
}

/** Transition {from,to,reason} | notify {type:'notify',kind,id} | notify_suppressed {type,to}. */
export interface OpsEvent {
  ts: string;
  service: string;
  type?: 'notify' | 'notify_suppressed' | (string & {});
  from?: string;
  to?: string;
  reason?: string | null;
  kind?: 'alert' | 'recovery';
  id?: string;
}

export interface NotifyItem {
  id: string;
  ts: string;
  service: string;
  kind: 'alert' | 'recovery';
  from: string;
  to: string;
  since: number | string;
  reason: string | null;
  subject: string;
  body: string;
}

export interface AuthState {
  authenticated: boolean;
  configured: boolean;
}

/** HTTP error carrying the backend/agentd reason code (e.g. agentd_unreachable, confirm_required). */
export class ControlPlaneError extends Error {
  constructor(public status: number, public reason: string, message?: string) {
    super(message ?? reason);
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { credentials: 'include', ...init });
  } catch {
    throw new ControlPlaneError(0, 'backend_unreachable', '메인 백엔드에 연결할 수 없습니다');
  }
  let body: unknown = null;
  try { body = await res.json(); } catch { /* empty body */ }
  if (!res.ok) {
    const b = (body ?? {}) as { reason?: string; error?: string; message?: string };
    throw new ControlPlaneError(res.status, b.reason ?? b.error ?? `http_${res.status}`, b.message);
  }
  return body as T;
}

const post = <T>(path: string, headers: Record<string, string> = {}, body?: unknown) =>
  call<T>(path, {
    method: 'POST',
    headers: body === undefined ? headers : { ...headers, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const enc = encodeURIComponent;

export const controlPlaneService = {
  me: () => call<AuthState>('/api/auth/me'),
  login: (password: string) => post<{ ok: boolean }>('/api/auth/login', {}, { password }),
  logout: () => post<{ ok: boolean }>('/api/auth/logout'),

  list: () => call<ServiceSummary[]>('/api/services'),
  detail: (name: string) => call<ServiceDetail>(`/api/services/${enc(name)}`),
  logs: (name: string, logName: string, lines = 200) =>
    call<LogTail>(`/api/services/${enc(name)}/logs/${enc(logName)}?lines=${lines}`),

  /** stop/restart need confirmName === name (sent as X-Confirm). */
  control: (name: string, action: ServiceAction, confirmName?: string) =>
    post<unknown>(`/api/services/${enc(name)}/${action}`, confirmName ? { 'X-Confirm': confirmName } : {}),
  runJob: (name: string, label: string) => post<unknown>(`/api/services/${enc(name)}/jobs/${enc(label)}/run`),
  reissueTunnel: (name: string, confirmName: string) =>
    post<unknown>(`/api/services/${enc(name)}/tunnel/reissue`, { 'X-Confirm': confirmName }),
  reload: () => post<unknown>('/api/services/reload'),

  // D4 (agentd v0.2.0): availability series, transition events, notify outbox.
  avail: (name: string, range: AvailRange) => call<AvailSeries>(`/api/services/${enc(name)}/avail?range=${range}`),
  events: (opts: { limit?: number; service?: string } = {}) => {
    const q = new URLSearchParams();
    if (opts.limit) q.set('limit', String(opts.limit));
    if (opts.service) q.set('service', opts.service);
    const qs = q.toString();
    return call<{ items: OpsEvent[]; limit: number }>(`/api/ops/events${qs ? `?${qs}` : ''}`);
  },
  outbox: () => call<{ items: NotifyItem[]; count: number }>('/api/ops/notify/outbox'),
  ack: (ids: string[]) => post<{ acked: number; remaining: number }>('/api/ops/notify/ack', {}, { ids }),
};

/**
 * D4 endpoints on a backend/agentd that predates them: 404 (route missing) or 401 (no session API yet)
 * mean "redeploy needed" rather than a real failure — shown as a quiet hint, not an error.
 */
export const needsRedeploy = (e: unknown) =>
  e instanceof ControlPlaneError && (e.status === 404 || e.status === 401);

export const REDEPLOY_HINT = '백엔드 재배포 필요 — 메인 backend(D4)·Aivis-Agentd v0.2.0 이상에서 표시됩니다.';

export function describeOpsError(e: unknown): string {
  return needsRedeploy(e) ? REDEPLOY_HINT : describeError(e);
}

/** Korean message for a reason code. */
export function describeError(e: unknown): string {
  if (!(e instanceof ControlPlaneError)) return '알 수 없는 오류가 발생했습니다';
  switch (e.reason) {
    case 'agentd_unreachable': return '호스트 에이전트(aivis-agentd)에 연결할 수 없습니다';
    case 'agentd_timeout': return '호스트 에이전트 응답이 늦습니다. 잠시 후 다시 확인하세요';
    case 'agent_token_missing': return '백엔드에 AGENT_TOKEN 이 설정되지 않았습니다';
    case 'unauthorized': return '로그인이 만료되었습니다';
    case 'confirm_required': return '확인 이름이 일치하지 않습니다';
    case 'busy': return '다른 동작이 진행 중입니다';
    case 'notify_disabled': return '호스트 에이전트에서 알림 기능이 꺼져 있습니다';
    case 'events_disabled': return '호스트 에이전트에서 이벤트 기록이 꺼져 있습니다';
    case 'bad_ids': return '확인할 알림 목록이 올바르지 않습니다';
    case 'backend_unreachable': return e.message;
    default: return e.message && e.message !== e.reason ? e.message : `요청 실패 (${e.reason})`;
  }
}
