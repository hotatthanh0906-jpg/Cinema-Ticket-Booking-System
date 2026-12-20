import { describe, expect, it } from 'vitest';
import { normalizeSearch } from '../../src/modules/catalog/normalize-search.js';

describe('normalizeSearch', () => {
  it.each([
    ['Mùa Hè Trên Phố Cổ', 'mua he tren pho co'],
    ['ĐẠI NÁO PHỐ ĂN VẶT', 'dai nao pho an vat'],
    ['Đường đua', 'duong dua'],
    ['ă â ê ô ơ ư Đ', 'a a e o o u d'],
    ['Á à Ả ã ạ', 'a a a a a'],
    ['Tie\u0323\u0302m Ba\u0301nh', 'tiem banh'],
    ['  Biên\tGiới \n Sao   Hỏa  ', 'bien gioi sao hoa'],
    ['Robot 2: Trái Đất & Mặt Trăng!', 'robot 2: trai dat & mat trang!'],
    ['phim 3d', 'phim 3d'],
    ['', ''],
    ['   \t\n', ''],
  ])('normalizes %j to %j', (input, expected) => {
    expect(normalizeSearch(input)).toBe(expected);
  });

  it('matches an unaccented query against a decomposed Vietnamese title', () => {
    const title = normalizeSearch('Con Đường Cuối Tháng Chạp'.normalize('NFD'));
    expect(title).toContain(normalizeSearch('DUONG cuoi'));
  });
});
