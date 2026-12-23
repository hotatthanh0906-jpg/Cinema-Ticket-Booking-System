const STORAGE_KEY = 'cinema.auth.sync';

function isValidState(state) {
  return (
    typeof state?.sessionId === 'string' &&
    state.sessionId.trim() !== '' &&
    (state.refreshId === null ||
      (typeof state.refreshId === 'string' && state.refreshId.trim() !== ''))
  );
}

export function readAuthSyncState() {
  const raw = localStorage.getItem(STORAGE_KEY);

  if (raw === null) {
    return null;
  }

  let state;

  try {
    state = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!isValidState(state)) {
    return null;
  }

  return {
    sessionId: state.sessionId,
    refreshId: state.refreshId,
  };
}

export function writeAuthSyncState(state) {
  if (!isValidState(state)) {
    throw new TypeError('Trạng thái đồng bộ phiên không hợp lệ.');
  }

  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      sessionId: state.sessionId,
      refreshId: state.refreshId,
    }),
  );
}
