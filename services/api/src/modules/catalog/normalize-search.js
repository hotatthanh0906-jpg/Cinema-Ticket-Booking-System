// Use this for both movies.title_search and the incoming search query.
export function normalizeSearch(text) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/gu, '')
    .replace(/đ/gu, 'd') // Đ/đ does not decompose into a base letter and an accent.
    .trim()
    .replace(/\s+/gu, ' ');
}
