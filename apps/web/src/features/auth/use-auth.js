import { useContext, useEffect, useRef, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  getAccessToken,
  getAuthVersion,
  subscribeAuthChange,
  subscribeAccessTokenChange,
} from '@/lib/auth';
import { accountApi } from '@/features/account/account-api';
import { AuthRecoveryContext } from './auth-recovery-context';

export function useAuth() {
  const version = useSyncExternalStore(subscribeAuthChange, getAuthVersion);
  const recovery = useContext(AuthRecoveryContext);
  const token = useSyncExternalStore(subscribeAccessTokenChange, getAccessToken);
  const isAuthenticated = token !== null;
  const profile = useQuery({
    queryKey: ['account', 'me', version],
    queryFn: ({ signal }) => accountApi.getMe({ signal }),
    enabled: isAuthenticated && recovery.status === 'ready',
    staleTime: 30_000,
    retry: false,
  });
  const previousToken = useRef(token);
  const refetchProfile = profile.refetch;
  useEffect(() => {
    if (previousToken.current === token) return;
    previousToken.current = token;
    // A silent refresh may come from another tab. Refresh the DTO without
    // changing the session version or clearing unrelated queries. Observers join
    // the same request rather than canceling and restarting each other's fetch.
    if (token && recovery.status === 'ready') void refetchProfile({ cancelRefetch: false });
  }, [token, refetchProfile, recovery.status]);
  return {
    version,
    isAuthenticated,
    user: isAuthenticated ? profile.data : null,
    isPending: recovery.status === 'pending' || (isAuthenticated && profile.isPending),
    recoveryError: recovery.status === 'error',
    retryRecovery: recovery.retry,
    error: isAuthenticated ? profile.error : null,
    refetch: profile.refetch,
  };
}
