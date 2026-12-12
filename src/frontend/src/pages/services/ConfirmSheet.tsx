import { useEffect, useRef, useState } from 'react';

export interface ConfirmRequest {
  name: string;          // service slug — the user must type this exactly (sent as X-Confirm)
  displayName: string;
  actionLabel: string;   // e.g. '끄기'
  consequence: string;   // what will happen
  warning?: string;      // extra, e.g. home-screen icon invalidation
}

/** Two-step destructive confirm: 1) read consequence → 2) type the service name. */
export default function ConfirmSheet({ request, onCancel, onConfirm }: {
  request: ConfirmRequest;
  onCancel: () => void;
  onConfirm: (typedName: string) => void;
}) {
  const [step, setStep] = useState<1 | 2>(1);
  const [typed, setTyped] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const matches = typed === request.name;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  useEffect(() => { if (step === 2) inputRef.current?.focus(); }, [step]);

  return (
    <>
      <div className="ui-scrim" onClick={onCancel} />
      <div className="ui-sheet" role="dialog" aria-modal="true" aria-labelledby="svc-confirm-title">
        <div className="ui-sheet-handle" />
        <h2 id="svc-confirm-title" className="ui-sheet-title">{request.displayName} {request.actionLabel}</h2>
        <div className="svc-sheet-body">
          <div className="svc-steps">{step} / 2 단계</div>
          {step === 1 ? (
            <>
              <p className="svc-help">{request.consequence}</p>
              {request.warning && <p className="ui-error">{request.warning}</p>}
              <div className="svc-sheet-actions">
                <button type="button" className="ui-btn ui-btn-ghost" onClick={onCancel}>취소</button>
                <button type="button" className="ui-btn ui-btn-secondary" onClick={() => setStep(2)} autoFocus>계속</button>
              </div>
            </>
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); if (matches) onConfirm(typed); }}>
              <label className="ui-label" htmlFor="svc-confirm-name">
                확인하려면 서비스 이름 <span className="svc-code">{request.name}</span> 을 입력하세요
              </label>
              <input
                id="svc-confirm-name"
                ref={inputRef}
                className="ui-field"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
              />
              <div className="svc-sheet-actions" style={{ marginTop: 'var(--sp-4)' }}>
                <button type="button" className="ui-btn ui-btn-ghost" onClick={() => setStep(1)}>이전</button>
                <button type="submit" className="ui-btn ui-btn-danger" disabled={!matches}>{request.actionLabel}</button>
              </div>
            </form>
          )}
        </div>
      </div>
    </>
  );
}
