import { useEffect, useState } from 'react';
import { initializeAuth } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { AuthRecoveryContext } from '@/features/auth/auth-recovery-context';
import { getAuthVersion, subscribeAuthChange } from '@/lib/auth';

export default function AuthBootstrap({ children }) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState({
    status: 'pending',
    hasSettled: false,
  });

  useEffect(
    () =>
      subscribeAuthChange(() => {
        setState({ status: 'ready', hasSettled: true });
      }),
    [],
  );

  useEffect(() => {
    let active = true;
    const version = getAuthVersion();

    initializeAuth().then(
      () => {
        if (active && getAuthVersion() === version) {
          setState({ status: 'ready', hasSettled: true });
        }
      },
      () => {
        if (active && getAuthVersion() === version) {
          setState({ status: 'error', hasSettled: true });
        }
      },
    );

    return () => {
      active = false;
    };
  }, [attempt]);

  function retry() {
    setState((current) => ({ ...current, status: 'pending' }));
    setAttempt((current) => current + 1);
  }

  if (!state.hasSettled) {
    return (
      <main className="flex min-h-dvh items-center justify-center px-4">
        <p role="status">Đang khôi phục phiên…</p>
      </main>
    );
  }

  return (
    <AuthRecoveryContext.Provider value={{ status: state.status, retry }}>
      {state.status === 'error' && (
        <section
          role="alert"
          className="border-b border-destructive/30 bg-destructive/10 px-4 py-3"
        >
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
            <p>Không thể khôi phục phiên đăng nhập. Vui lòng thử lại.</p>
            <Button type="button" variant="outline" onClick={retry}>
              Thử lại
            </Button>
          </div>
        </section>
      )}

      {state.status === 'pending' && (
        <p role="status" className="px-4 py-2 text-sm text-muted-foreground">
          Đang thử khôi phục phiên…
        </p>
      )}

      {children}
    </AuthRecoveryContext.Provider>
  );
}
