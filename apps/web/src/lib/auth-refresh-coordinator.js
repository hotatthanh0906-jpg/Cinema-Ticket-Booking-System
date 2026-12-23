import { ApiError } from '@/lib/api-error';
import { withAuthLock } from '@/lib/auth-lock';
import { createRefreshExchange } from '@/lib/auth-refresh-exchange';
import { readAuthSyncState, writeAuthSyncState } from '@/lib/auth-sync-state';

function unwrapResult(result) {
  if (result.ok) {
    return result.accessToken;
  }

  throw new ApiError(result.error);
}

export function createRefreshCoordinator({
  lock = withAuthLock,
  readState = readAuthSyncState,
  writeState = writeAuthSyncState,
  exchange = createRefreshExchange({ readState }),
  createId = () => crypto.randomUUID(),
} = {}) {
  let closed = false;

  function assertOpen() {
    if (closed) {
      throw new DOMException('Bộ điều phối phiên đã đóng.', 'AbortError');
    }
  }

  function assertSession(sessionId) {
    assertOpen();

    if ((readState()?.sessionId ?? null) !== sessionId) {
      throw new DOMException('Phiên đăng nhập đã thay đổi.', 'AbortError');
    }
  }

  return {
    getSessionId() {
      assertOpen();
      return readState()?.sessionId ?? null;
    },

    assertSession,

    async runSessionOperation(operation, onSuccess = () => {}) {
      assertOpen();

      const before = readState();

      return lock(async () => {
        assertOpen();

        const sessionId = readState()?.sessionId ?? null;

        if (before && before.sessionId !== sessionId) {
          throw new DOMException('Phiên đăng nhập đã thay đổi.', 'AbortError');
        }

        const response = await operation();

        assertOpen();

        if ((readState()?.sessionId ?? null) !== sessionId) {
          throw new DOMException('Phiên đăng nhập đã thay đổi.', 'AbortError');
        }

        if (!response.ok) {
          return { response, sessionId };
        }

        const nextState = {
          sessionId: createId(),
          refreshId: null,
        };

        writeState(nextState);
        exchange.reset();
        // Apply the local session before releasing the cross-tab cookie lock.
        onSuccess(response, nextState.sessionId);

        return {
          response,
          sessionId: nextState.sessionId,
        };
      });
    },
    async refresh(refreshNetwork, onToken = () => {}) {
      assertOpen();

      const before = readState();

      return lock(async () => {
        assertOpen();

        let state = readState();

        if (!state) {
          state = {
            sessionId: createId(),
            refreshId: null,
          };

          writeState(state);
        }

        if (before && before.sessionId !== state.sessionId) {
          throw new DOMException('Phiên đăng nhập đã thay đổi.', 'AbortError');
        }

        if (state.refreshId !== null && state.refreshId !== before?.refreshId) {
          const shared = await exchange.requestResult(state);

          assertOpen();
          assertSession(state.sessionId);

          if (shared) {
            const token = unwrapResult(shared);
            onToken(token, state.sessionId);
            return token;
          }
        }

        let outcome;

        try {
          const token = await refreshNetwork();

          if (typeof token !== 'string' || token.trim() === '') {
            throw new ApiError({
              message: 'Phản hồi làm mới phiên không hợp lệ.',
            });
          }

          outcome = {
            ok: true,
            accessToken: token,
          };
        } catch (error) {
          if (error?.name === 'AbortError') {
            throw error;
          }

          const safeError =
            error instanceof ApiError
              ? error
              : new ApiError({
                  message: 'Không thể làm mới phiên. Vui lòng thử lại.',
                });

          outcome = {
            ok: false,
            error: safeError,
          };
        }

        assertOpen();
        assertSession(state.sessionId);

        const nextState = {
          sessionId: state.sessionId,
          refreshId: createId(),
        };

        writeState(nextState);

        const result = {
          ...nextState,
          ...outcome,
        };

        exchange.publishResult(result);

        const token = unwrapResult(result);
        onToken(token, state.sessionId);
        return token;
      });
    },

    reset() {
      assertOpen();
      exchange.reset();
    },

    close() {
      if (closed) {
        return;
      }

      closed = true;
      exchange.close();
    },
  };
}
