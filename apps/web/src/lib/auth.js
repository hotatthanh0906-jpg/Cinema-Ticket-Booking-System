let accessToken = null;
let authVersion = 0;

const authListeners = new Set();
const accessTokenListeners = new Set();

export function subscribeAccessTokenChange(listener) {
  if (typeof listener !== 'function') throw new TypeError('Listener phải là một hàm.');
  accessTokenListeners.add(listener);
  return () => accessTokenListeners.delete(listener);
}

function notifyAccessTokenChange() {
  for (const listener of [...accessTokenListeners]) listener();
}

function notifyAuthChange() {
  for (const listener of [...authListeners]) {
    listener();
  }
}

export function getAccessToken() {
  return accessToken;
}

export function getAuthVersion() {
  return authVersion;
}

export function subscribeAuthChange(listener) {
  if (typeof listener !== 'function') {
    throw new TypeError('Listener phải là một hàm.');
  }

  authListeners.add(listener);

  return () => {
    authListeners.delete(listener);
  };
}

export function setAccessToken(token, { newSession = true } = {}) {
  if (typeof token !== 'string' || token.trim() === '') {
    throw new TypeError('Access token phải là chuỗi không rỗng.');
  }

  accessToken = token;

  if (newSession) {
    authVersion += 1;
    notifyAuthChange();
  }
  notifyAccessTokenChange();
}

export function clearAccessToken() {
  accessToken = null;
  authVersion += 1;
  notifyAuthChange();
  notifyAccessTokenChange();
}
