import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getPriceMap as lookupPrices } from '../../src/modules/catalog/pricing.service.js';

// Stand in for the shared error class until the accounts module is available.
class TestAppError extends Error {
  constructor(code, status, message) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const findPriceRules = vi.fn();
const getPriceMap = (show) => lookupPrices(show, { findPriceRules, AppError: TestAppError });

const SHOW = {
  cinemaId: '9dd292b7-58da-4e67-85c8-04489482ab79',
  format: '2D',
  startsAt: '2026-12-17T10:00:00Z',
};
const DEFAULT_PRICES = { standard: 80000, vip: 100000, couple: 190000 };

function rulesFor(prices, cinemaId = null) {
  return Object.entries(prices).map(([seatType, price]) => ({ cinemaId, seatType, price }));
}

beforeEach(() => {
  findPriceRules.mockReset();
  findPriceRules.mockResolvedValue(rulesFor(DEFAULT_PRICES));
});

describe('getPriceMap', () => {
  it.each([
    ['2026-12-17T16:59:59Z', 'weekday'], // Thursday 23:59:59 in Vietnam
    ['2026-12-17T17:00:00Z', 'weekend'], // Friday 00:00:00
    ['2026-12-19T12:30:00+07:00', 'weekend'],
    ['2026-12-20T16:59:59Z', 'weekend'], // Sunday 23:59:59
    ['2026-12-20T17:00:00Z', 'weekday'], // Monday 00:00:00
    [new Date('2026-12-22T10:00:00Z'), 'weekday'],
    ['2026-12-23T20:00:00+07:00', 'weekday'],
  ])('looks up %s as %s in Vietnam', async (startsAt, dayType) => {
    await getPriceMap({ ...SHOW, startsAt });
    expect(findPriceRules).toHaveBeenCalledExactlyOnceWith({
      cinemaId: SHOW.cinemaId,
      format: SHOW.format,
      dayType,
    });
  });

  it.each([
    ['2D', DEFAULT_PRICES],
    ['3D', { standard: 100000, vip: 120000, couple: 230000 }],
    ['IMAX', { standard: 120000, vip: 140000, couple: 270000 }],
  ])('requests the correct format and returns the full %s price map', async (format, expected) => {
    findPriceRules.mockResolvedValue(rulesFor(expected));
    await expect(getPriceMap({ ...SHOW, format })).resolves.toEqual(expected);
    expect(findPriceRules).toHaveBeenCalledWith({
      cinemaId: SHOW.cinemaId,
      format,
      dayType: 'weekday',
    });
  });

  it.each(['first', 'last'])('uses the cinema override when it comes %s', async (order) => {
    const defaults = rulesFor(DEFAULT_PRICES);
    const local = rulesFor({ standard: 75000 }, SHOW.cinemaId);
    findPriceRules.mockResolvedValue(
      order === 'first' ? [...local, ...defaults] : [...defaults, ...local],
    );
    await expect(getPriceMap(SHOW)).resolves.toEqual({ ...DEFAULT_PRICES, standard: 75000 });
  });

  it.each([
    ['uppercase', SHOW.cinemaId.toUpperCase()],
    ['mixed-case', '9Dd292B7-58da-4E67-85c8-04489482ab79'],
  ])('keeps local and default prices when the input UUID is %s', async (_, cinemaId) => {
    findPriceRules.mockResolvedValue([
      ...rulesFor(DEFAULT_PRICES),
      ...rulesFor({ standard: 75000 }, SHOW.cinemaId),
    ]);

    await expect(getPriceMap({ ...SHOW, cinemaId })).resolves.toEqual({
      standard: 75000,
      vip: 100000,
      couple: 190000,
    });
    expect(findPriceRules).toHaveBeenCalledWith({
      cinemaId: SHOW.cinemaId,
      format: '2D',
      dayType: 'weekday',
    });
  });

  it('matches a cinema-specific price even when the returned UUID is uppercase', async () => {
    findPriceRules.mockResolvedValue([
      ...rulesFor({ standard: 80000, vip: 100000 }),
      ...rulesFor({ couple: 185000 }, SHOW.cinemaId.toUpperCase()),
    ]);
    await expect(getPriceMap(SHOW)).resolves.toEqual({ ...DEFAULT_PRICES, couple: 185000 });
  });

  it('accepts a complete cinema-specific map without defaults', async () => {
    const local = { standard: 85000, vip: 110000, couple: 200000 };
    findPriceRules.mockResolvedValue(rulesFor(local, SHOW.cinemaId));
    await expect(getPriceMap(SHOW)).resolves.toEqual(local);
  });

  it('ignores prices belonging to a different cinema', async () => {
    findPriceRules.mockResolvedValue([
      ...rulesFor({ vip: 50000 }, '334abb32-f074-4966-914a-7c3879654a29'),
      ...rulesFor(DEFAULT_PRICES),
    ]);
    await expect(getPriceMap(SHOW)).resolves.toEqual(DEFAULT_PRICES);
  });

  it.each(['standard', 'vip', 'couple'])(
    'blocks sales if the %s price is missing',
    async (missing) => {
      findPriceRules.mockResolvedValue(
        rulesFor(DEFAULT_PRICES).filter((row) => row.seatType !== missing),
      );
      await expect(getPriceMap(SHOW)).rejects.toMatchObject({ code: 'INVALID_STATE', status: 409 });
    },
  );

  it.each([0, -1, 80.5, null])('rejects an invalid VND price of %s', async (standard) => {
    findPriceRules.mockResolvedValue(rulesFor({ ...DEFAULT_PRICES, standard }));
    await expect(getPriceMap(SHOW)).rejects.toMatchObject({ code: 'INVALID_STATE', status: 409 });
  });

  it('rejects an ambiguous local timestamp before querying the database', async () => {
    await expect(getPriceMap({ ...SHOW, startsAt: '2026-12-17T17:00:00' })).rejects.toThrow(
      RangeError,
    );
    expect(findPriceRules).not.toHaveBeenCalled();
  });
});
