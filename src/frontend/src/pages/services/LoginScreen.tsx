import { useState, type FormEvent } from 'react';
import { controlPlaneService, ControlPlaneError, describeError } from '../../services/controlPlaneService';

/** Password login for the control plane (APP_PASSWORD on the backend). */
export default function LoginScreen({ configured, onSuccess }: { configured: boolean; onSuccess: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError(null);
    try {
      await controlPlaneService.login(password);
      setPassword('');
      onSuccess();
    } catch (err) {
      if (err instanceof ControlPlaneError && err.reason === 'invalid_password') setError('비밀번호가 맞지 않습니다');
      else if (err instanceof ControlPlaneError && err.reason === 'too_many_attempts') setError('시도가 너무 많습니다. 5분 뒤 다시 시도하세요');
      else setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="svc-login">
      <div className="ui-card svc-login-card">
        <div>
          <h1 className="svc-title">서비스 관제</h1>
          <p className="svc-subtitle">하위 앱을 켜고 끄려면 메인 비밀번호로 로그인하세요.</p>
        </div>
        {configured ? (
          <form className="svc-login-form" onSubmit={submit}>
            <div>
              <label className="ui-label" htmlFor="svc-password">비밀번호</label>
              <input
                id="svc-password"
                className="ui-field"
                type="password"
                autoComplete="current-password"
                autoFocus
                value={password}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? 'svc-password-error' : undefined}
                onChange={(e) => setPassword(e.target.value)}
              />
              {error && <div id="svc-password-error" className="ui-error" role="alert">{error}</div>}
            </div>
            <button type="submit" className="ui-btn ui-btn-primary ui-btn-block" disabled={!password || busy}>
              {busy ? '확인 중…' : '로그인'}
            </button>
          </form>
        ) : (
          <p className="svc-help">
            로그인이 설정되지 않았습니다. <strong>src/.env</strong> 에 <span className="svc-code">APP_PASSWORD</span> 를 넣고
            backend 를 다시 배포하세요.
          </p>
        )}
      </div>
    </div>
  );
}
