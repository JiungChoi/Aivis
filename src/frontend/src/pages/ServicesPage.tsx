import { useCallback, useEffect, useRef, useState } from 'react';
import {
  controlPlaneService, ControlPlaneError, describeError,
  type AuthState, type ServiceAction, type ServiceSummary,
} from '../services/controlPlaneService';
import { toast } from '../stores/toastStore';
import LoginScreen from './services/LoginScreen';
import ServiceCard, { PENDING_LABEL } from './services/ServiceCard';
import ServiceDetailPanel from './services/ServiceDetailPanel';
import ConfirmSheet, { type ConfirmRequest } from './services/ConfirmSheet';
import NotifyOutboxPanel from './services/NotifyOutboxPanel';
import { IconLogout, IconRefresh, IconUnplug } from './services/icons';
import { averageAvailability, percent, relativeTime } from './services/format';
import './services/services.css';

// Control-plane tab (documents/control-plane-plan.md §3-4). Tokens only (@aivis/ui-tokens).
const POLL_MS = 10_000;

type Pending = keyof typeof PENDING_LABEL;
type PendingConfirm = ConfirmRequest & { run: (typed: string) => Promise<void> };

const ACTION_TEXT: Record<ServiceAction, string> = { start: '켜기', stop: '끄기', restart: '재시작' };

export default function ServicesPage() {
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [services, setServices] = useState<ServiceSummary[] | null>(null);
  const [listError, setListError] = useState<ControlPlaneError | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [pending, setPending] = useState<Record<string, Pending>>({});
  const [confirm, setConfirm] = useState<PendingConfirm | null>(null);
  const [, setNow] = useState(0); // re-render "n초 전"
  const loadingRef = useRef(false);

  const checkAuth = useCallback(async () => {
    try {
      setAuth(await controlPlaneService.me());
      setAuthError(null);
    } catch (e) {
      // 404 or a CORS-blocked credentialed fetch (status 0) both mean an older backend build.
      setAuthError(e instanceof ControlPlaneError && (e.status === 404 || e.status === 0)
        ? '백엔드가 꺼져 있거나 관제 API(/api/auth) 이전 버전입니다. backend 재배포 후 다시 시도하세요.'
        : describeError(e));
    }
  }, []);

  useEffect(() => { checkAuth(); }, [checkAuth]);

  const load = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {
      const list = await controlPlaneService.list();
      setServices(list);
      setListError(null);
      setLastCheckedAt(Date.now());
    } catch (e) {
      const err = e instanceof ControlPlaneError ? e : new ControlPlaneError(0, 'unknown');
      if (err.status === 401) { setAuth((a) => (a ? { ...a, authenticated: false } : a)); return; }
      setListError(err);
    } finally {
      loadingRef.current = false;
      setRefreshKey((k) => k + 1);
    }
  }, []);

  // 10s poll while logged in and the tab is visible.
  useEffect(() => {
    if (!auth?.authenticated) return;
    load();
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') load();
      setNow((n) => n + 1);
    }, POLL_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', onVisible); };
  }, [auth?.authenticated, load]);

  const withPending = useCallback(async (name: string, kind: Pending, fn: () => Promise<unknown>, okMessage: string) => {
    setPending((p) => ({ ...p, [name]: kind }));
    try {
      const res = (await fn()) as { ok?: boolean } | null;
      if (res && res.ok === false) toast.error(`${okMessage} — 명령은 보냈지만 15초 안에 상태가 바뀌지 않았습니다`);
      else toast.success(okMessage);
    } catch (e) {
      if (e instanceof ControlPlaneError && e.status === 401) setAuth((a) => (a ? { ...a, authenticated: false } : a));
      toast.error(describeError(e));
    } finally {
      setPending((p) => { const rest = { ...p }; delete rest[name]; return rest; });
      load();
    }
  }, [load]);

  const onAction = useCallback((s: ServiceSummary, action: ServiceAction) => {
    const label = `${s.displayName} ${ACTION_TEXT[action]}`;
    if (action === 'start') {
      withPending(s.name, 'start', () => controlPlaneService.control(s.name, 'start'), `${label} 완료`);
      return;
    }
    const consequence = action === 'stop'
      ? (s.kind === 'docker'
        ? '서비스 컨테이너를 정지합니다(연결된 감시 잡도 함께 내립니다). 터널 주소는 유지됩니다.'
        : '서버 라벨만 내립니다. 공개 주소(터널)는 유지되지만 켜기 전까지 외부 접속은 실패합니다.')
      : '서버를 다시 띄웁니다. 수 초간 접속이 끊기며 공개 주소는 유지됩니다.';
    setConfirm({
      name: s.name, displayName: s.displayName, actionLabel: ACTION_TEXT[action], consequence,
      warning: s.name === 'develop-manager' && action === 'stop' ? '개발 매니저를 끄면 자율 개발 루프도 멈춥니다.' : undefined,
      run: (typed) => withPending(s.name, action, () => controlPlaneService.control(s.name, action, typed), `${label} 완료`),
    });
  }, [withPending]);

  const selectedService = services?.find((s) => s.name === selected) ?? null;

  const onReissue = useCallback(() => {
    if (!selectedService) return;
    const s = selectedService;
    setConfirm({
      name: s.name, displayName: s.displayName, actionLabel: '주소 재발급',
      consequence: '터널을 다시 띄워 새 공개 주소를 받습니다. 새 주소는 메일로도 안내됩니다.',
      warning: '기존 주소와 폰 홈 화면 아이콘은 더 이상 동작하지 않습니다.',
      run: (typed) => withPending(s.name, 'reissue', () => controlPlaneService.reissueTunnel(s.name, typed), `${s.displayName} 주소 재발급 완료`),
    });
  }, [selectedService, withPending]);

  async function logout() {
    try { await controlPlaneService.logout(); } catch { /* cookie may already be gone */ }
    setServices(null);
    setSelected(null);
    setAuth((a) => (a ? { ...a, authenticated: false } : a));
  }

  // ── Auth gate ─────────────────────────────────────────────
  if (!auth) {
    return (
      <div className="svc-page">
        <div className="svc-inner">
          {authError ? (
            <div className="ui-card ui-empty" role="alert">
              <span className="ui-empty-icon"><IconUnplug /></span>
              <div className="ui-empty-title">메인 백엔드에 연결할 수 없습니다</div>
              <div className="ui-empty-desc">{authError}</div>
              <button type="button" className="ui-btn ui-btn-secondary" onClick={checkAuth}>다시 시도</button>
            </div>
          ) : <span className="ui-skeleton" style={{ height: 120 }} />}
        </div>
      </div>
    );
  }
  if (!auth.authenticated) {
    return (
      <div className="svc-page">
        <LoginScreen configured={auth.configured} onSuccess={() => { setServices(null); checkAuth(); }} />
      </div>
    );
  }

  // ── Summary ──────────────────────────────────────────────
  const total = services?.length ?? 0;
  const up = services?.filter((s) => s.state === 'up').length ?? 0;
  const degraded = services?.filter((s) => s.state === 'degraded').length ?? 0;
  const down = services?.filter((s) => s.state === 'down').length ?? 0;
  const avail = services ? averageAvailability(services) : null;
  const agentDown = listError?.reason === 'agentd_unreachable' || listError?.reason === 'agent_token_missing';

  return (
    <div className="svc-page">
      <div className="svc-inner">
        <header className="svc-header">
          <div>
            <h1 className="svc-title">서비스</h1>
            <p className="svc-subtitle">하위 앱 상태 · 10초마다 자동 갱신</p>
          </div>
          <div className="svc-header-actions">
            <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={load}><IconRefresh />새로고침</button>
            <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={logout}><IconLogout />로그아웃</button>
          </div>
        </header>

        {listError && !services ? (
          <div className="ui-card ui-empty" role="alert">
            <span className="ui-empty-icon"><IconUnplug /></span>
            <div className="ui-empty-title">{agentDown ? '호스트 에이전트가 연결되지 않았습니다' : '서비스 목록을 불러오지 못했습니다'}</div>
            <div className="ui-empty-desc">
              {listError.reason === 'agentd_unreachable'
                ? 'Aivis-Agentd 가 꺼져 있습니다. 해당 레포에서 scripts/install-launchd.sh 로 설치하거나 launchctl kickstart 로 다시 켜세요.'
                : describeError(listError)}
            </div>
            <button type="button" className="ui-btn ui-btn-secondary" onClick={load}>다시 시도</button>
          </div>
        ) : !services ? (
          <>
            <div className="svc-hero-row">
              <span className="ui-skeleton" style={{ height: 132 }} />
              <span className="ui-skeleton" style={{ height: 132 }} />
            </div>
            <div className="svc-grid">
              {Array.from({ length: 6 }, (_, i) => <span key={i} className="ui-skeleton" style={{ height: 260 }} />)}
            </div>
          </>
        ) : services.length === 0 ? (
          <div className="ui-card ui-empty">
            <div className="ui-empty-title">등록된 서비스가 없습니다</div>
            <div className="ui-empty-desc">각 Aivis-* 레포 루트에 aivis-service.json 을 두면 자동으로 나타납니다.</div>
            <button type="button" className="ui-btn ui-btn-secondary"
              onClick={() => withPending('__reload', 'job', () => controlPlaneService.reload(), '매니페스트를 다시 읽었습니다')}>
              다시 스캔
            </button>
          </div>
        ) : (
          <>
            <div className="svc-hero-row">
              <section className="ui-hero" aria-label="실행 요약">
                <div className="ui-hero-label">실행 중</div>
                <div className="ui-hero-value">{up}<span className="ui-hero-unit">/ {total}</span></div>
                <div className="ui-hero-meta">
                  24시간 가용성 평균 {percent(avail)} · {relativeTime(lastCheckedAt)} 확인
                  {listError && <span className="ui-hero-delta is-down"> · 갱신 실패: {describeError(listError)}</span>}
                </div>
              </section>
              <div className="svc-kpis">
                <div className="ui-card ui-card-compact"><div className="ui-kpi"><div className="ui-kpi-label">정상</div><div className="ui-kpi-value">{up}</div></div></div>
                <div className={`ui-card ui-card-compact${degraded ? ' svc-kpi-warn' : ''}`}><div className="ui-kpi"><div className="ui-kpi-label">성능 저하</div><div className="ui-kpi-value">{degraded}</div></div></div>
                <div className={`ui-card ui-card-compact${down ? ' svc-kpi-down' : ''}`}><div className="ui-kpi"><div className="ui-kpi-label">중지</div><div className="ui-kpi-value">{down}</div></div></div>
              </div>
            </div>

            <div className="svc-grid">
              {services.map((s) => (
                <ServiceCard
                  key={s.name}
                  service={s}
                  selected={s.name === selected}
                  pending={pending[s.name]}
                  onAction={onAction}
                  onOpenDetail={(x) => setSelected(x.name)}
                />
              ))}
            </div>

            <NotifyOutboxPanel
              refreshKey={refreshKey}
              nameOf={(n) => services.find((s) => s.name === n)?.displayName ?? n}
            />
          </>
        )}
      </div>

      {selectedService && (
        <ServiceDetailPanel
          service={selectedService}
          refreshKey={refreshKey}
          busy={!!pending[selectedService.name]}
          onClose={() => setSelected(null)}
          onRunJob={(label) => withPending(selectedService.name, 'job',
            () => controlPlaneService.runJob(selectedService.name, label), `${label} 실행 요청 완료`)}
          onReissue={onReissue}
        />
      )}

      {confirm && (
        <ConfirmSheet
          request={confirm}
          onCancel={() => setConfirm(null)}
          onConfirm={(typed) => { const c = confirm; setConfirm(null); c.run(typed); }}
        />
      )}
    </div>
  );
}
