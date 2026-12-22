import { useCallback, useSyncExternalStore } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router/dom';
import { getAuthVersion, subscribeAuthChange } from '@/lib/auth';
import { queryClient as defaultQueryClient } from '@/lib/query-client';

export default function App({ router, queryClient = defaultQueryClient }) {
  const subscribe = useCallback(
    (onStoreChange) =>
      subscribeAuthChange(() => {
        queryClient.clear();
        onStoreChange();
      }),
    [queryClient],
  );

  const authVersion = useSyncExternalStore(subscribe, getAuthVersion);

  return (
    <QueryClientProvider key={authVersion} client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}
