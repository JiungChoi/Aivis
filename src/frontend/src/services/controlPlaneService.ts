import { API_BASE } from '../config';

// Control plane (documents/control-plane-plan.md): /api/auth/* + /api/services/** proxied to Aivis-Agentd.
// Uses its own fetch (credentials: 'include') because these endpoints return raw agentd JSON, not the
// { success, data } envelope, and rely on the HttpOnly session cookie.

export type ServiceState = 'up' | 'down' | 'degraded' | 'unknown';
export type ServiceKind = 'launchd' | 'docker' | 'batch' | 'cli' | 'repo' | 'static';
export type ServiceAction = 'start' | 'stop' | 'restart';

export interface ServiceSummary {
  name: string;
  displayName: string;
  kind: ServiceKind;
  state: ServiceState;
  pid: number | null;
  lastExit: string | null;
  version: string | null;
  port: number | null;
  publicUrl: string | null;
  openUrl: string | null;
  lastBackupAt: string | null;
  lastRunAt: string | null;
  avail24h: number | null;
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
};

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
    case 'backend_unreachable': return e.message;
    default: return e.message && e.message !== e.reason ? e.message : `요청 실패 (${e.reason})`;
  }
}
