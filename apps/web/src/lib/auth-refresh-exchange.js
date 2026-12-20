import { createAuthChannel } from '@/lib/auth-channel';
import { readAuthSyncState } from '@/lib/auth-sync-state';

function matchesState(result, state) {
  return Boolean(
    state &&
      state.refreshId !== null &&
      result?.sessionId === state.sessionId &&
      result?.refreshId === state.refreshId,
  );
}

function isRefreshResult(result) {
  if (result?.ok === true) {
    return (
      typeof result.accessToken === 'string' &&
      result.accessToken.trim() !== ''
    );
  }

  const error = result?.error;

  return (
    result?.ok === false &&
    Number.isInteger(error?.status) &&
    error.status >= 0 &&
    error.status <= 599 &&
    (error.code === null || typeof error.code === 'string') &&
    typeof error.message === 'string' &&
    Array.isArray(error.details) &&
    error.details.every(
      (detail) =>
        typeof detail?.field === 'string' &&
        typeof detail?.message === 'string',
    ) &&
    (error.requestId === null || typeof error.requestId === 'string')
  );
}

function copyResult(result) {
  const { sessionId, refreshId, ok } = result;

  if (ok) {
    return { sessionId, refreshId, ok, accessToken: result.accessToken };
  }

  const { status, code, message, details, requestId } = result.error;

  return {
    sessionId,
    refreshId,
    ok,
    error: {
      status,
      code,
      message,
      details: details.map(({ field, message }) => ({ field, message })),
      requestId,
    },
  };
}

export function createRefreshExchange({
  channelFactory = createAuthChannel,
  readState = readAuthSyncState,
  timeoutMs = 300,
} = {}) {
  let cachedResult = null;
  let closed = false;

  const waiting = new Set();

  function currentState() {
    try {
      return readState();
    } catch {
      return null;
    }
  }

  function handleMessage(message) {
    if (closed || !message || typeof message !== 'object') {
      return;
    }

    const state = currentState();

    if (message.type === 'refresh-result-request') {
      if (matchesState(message, state) && matchesState(cachedResult, state)) {
        channel.publish({
          type: 'refresh-result',
          result: copyResult(cachedResult),
        });
      }

      return;
    }

    if (
      message.type !== 'refresh-result' ||
      !matchesState(message.result, state) ||
      !isRefreshResult(message.result)
    ) {
      return;
    }

    cachedResult = copyResult(message.result);

    for (const entry of [...waiting]) {
      if (matchesState(cachedResult, entry.state)) {
        entry.finish(copyResult(cachedResult));
      }
    }
  }

  const channel = channelFactory(handleMessage);

  function reset() {
    cachedResult = null;

    for (const entry of [...waiting]) {
      entry.finish(null);
    }
  }

  return {
    supported: channel.supported,

    publishResult(result) {
      if (
        closed ||
        !matchesState(result, currentState()) ||
        !isRefreshResult(result)
      ) {
        return;
      }

      cachedResult = copyResult(result);

      channel.publish({
        type: 'refresh-result',
        result: copyResult(cachedResult),
      });
    },

    requestResult(state) {
      if (closed || !matchesState(state, currentState())) {
        return Promise.resolve(null);
      }

      if (matchesState(cachedResult, state)) {
        return Promise.resolve(copyResult(cachedResult));
      }

      if (!channel.supported) {
        return Promise.resolve(null);
      }

      return new Promise((resolve) => {
        const entry = {
          state: {
            sessionId: state.sessionId,
            refreshId: state.refreshId,
          },
          finish: null,
        };

        let timer;

        entry.finish = (result) => {
          clearTimeout(timer);
          waiting.delete(entry);
          resolve(result);
        };

        waiting.add(entry);
        timer = setTimeout(() => entry.finish(null), timeoutMs);

        channel.publish({
          type: 'refresh-result-request',
          ...entry.state,
        });
      });
    },

    reset,

    close() {
      if (closed) {
        return;
      }

      closed = true;
      reset();
      channel.close();
    },
  };
}