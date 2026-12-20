const STORAGE_KEY = 'cinema.guestToken';

export function getGuestToken() {
  return sessionStorage.getItem(STORAGE_KEY);
}

export function setGuestToken(token) {
  if (typeof token !== 'string' || token.trim() === '') {
    throw new TypeError('Guest token phải là chuỗi không rỗng.');
  }

  sessionStorage.setItem(STORAGE_KEY, token);
}

export function clearGuestToken() {
  sessionStorage.removeItem(STORAGE_KEY);
}
