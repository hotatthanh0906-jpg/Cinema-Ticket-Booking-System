import { describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api-error';
import { isInvalidStateConflictError } from '@/features/admin/showtimes/showtime-admin-api.js';
import {
  SHOWTIME_CLEANUP_MINUTES,
  computeBlockedUntilIso,
  computeProjectedSchedule,
  getVietnamTodayDate,
  isSameVietnamDate,
  isValidCalendarDate,
  isValidTimeHm,
  isoToVietnamDatetimeLocal,
  vietnamDatetimeLocalToIso,
} from '@/features/admin/showtimes/showtime-time.js';
import {
  buildCreateShowtimePayload,
  buildShowtimeStatusPayload,
  buildUpdateShowtimePayload,
  getAllowedShowtimeActions,
  resolveShowtimeAccess,
  sanitizeShowtimeListQuery,
  showtimeFormSchema,
} from '@/features/admin/showtimes/showtime-validation.js';
import { formatShowtimeDescription } from '@/features/admin/showtimes/showtimes-page.jsx';

const MOVIE_ID = '11111111-1111-4111-8111-111111111111';
const ROOM_ID = '22222222-2222-4222-8222-222222222222';
const CINEMA_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CINEMA_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

describe('showtime-time (múi giờ Việt Nam độc lập với trình duyệt)', () => {
  it('chuyển đổi ISO UTC hoặc offset khác sang datetime-local giờ Việt Nam (kể cả qua nửa đêm/năm mới)', () => {
    expect(isoToVietnamDatetimeLocal('2026-12-27T12:30:00.000Z')).toBe('2026-12-27T19:30');
    expect(isoToVietnamDatetimeLocal('2026-12-31T18:45:00Z')).toBe('2027-01-01T01:45');
    expect(isoToVietnamDatetimeLocal('2026-12-27T07:30:00-05:00')).toBe('2026-12-27T19:30');
    expect(isoToVietnamDatetimeLocal('2026-12-27T21:30:00+09:00')).toBe('2026-12-27T19:30');
    expect(isoToVietnamDatetimeLocal('not-a-date')).toBe('');
    expect(isoToVietnamDatetimeLocal('')).toBe('');
  });

  it('chuyển datetime-local sang ISO 8601 có offset +07:00 và từ chối ngày lịch không hợp lệ', () => {
    const iso = vietnamDatetimeLocalToIso('2026-12-27T19:30');
    expect(iso).toBe('2026-12-27T19:30:00+07:00');
    expect(new Date(iso).toISOString()).toBe('2026-12-27T12:30:00.000Z');

    // Leap year valid vs invalid calendar dates.
    expect(vietnamDatetimeLocalToIso('2028-02-29T08:00')).toBe('2028-02-29T08:00:00+07:00');
    expect(vietnamDatetimeLocalToIso('2026-02-29T08:00')).toBeNull();
    expect(vietnamDatetimeLocalToIso('2026-04-31T10:00')).toBeNull();
    expect(vietnamDatetimeLocalToIso('0000-01-01T00:00')).toBeNull();
    expect(vietnamDatetimeLocalToIso('2026-12-27 19:30')).toBeNull();
  });

  it('tính dự kiến giờ kết thúc và giờ dọn phòng +15 phút (cả suất thường và suất qua nửa đêm)', () => {
    expect(SHOWTIME_CLEANUP_MINUTES).toBe(15);

    const evening = computeProjectedSchedule('2026-12-27T19:30', 125);
    expect(evening).toMatchObject({
      startsAtIso: '2026-12-27T19:30:00+07:00',
      startDate: '27/12/2026',
      startTime: '19:30',
      endDate: '27/12/2026',
      endTime: '21:35',
      blockedUntilDate: '27/12/2026',
      blockedUntilTime: '21:50',
      endCrossesDay: false,
      blockedCrossesDay: false,
    });

    const lateNight = computeProjectedSchedule('2026-12-27T23:00', 100);
    expect(lateNight).toMatchObject({
      startTime: '23:00',
      endDate: '28/12/2026',
      endTime: '00:40',
      blockedUntilDate: '28/12/2026',
      blockedUntilTime: '00:55',
      endCrossesDay: true,
      blockedCrossesDay: true,
    });

    const endsBeforeMidnightBlocksAfter = computeProjectedSchedule('2026-12-27T22:50', 60);
    expect(endsBeforeMidnightBlocksAfter).toMatchObject({
      endTime: '23:50',
      blockedUntilTime: '00:05',
      endCrossesDay: false,
      blockedCrossesDay: true,
    });

    expect(computeProjectedSchedule('2026-12-27T19:30', 0)).toBeNull();
    expect(computeProjectedSchedule('invalid', 120)).toBeNull();
  });

  it('kiểm tra các hàm hỗ trợ ngày giờ Việt Nam', () => {
    expect(computeBlockedUntilIso('2026-12-27T14:30:00.000Z')).toBe('2026-12-27T14:45:00.000Z');
    expect(computeBlockedUntilIso('invalid')).toBeNull();

    // 2026-12-27T17:30:00Z is 2026-12-28T00:30 in Vietnam!
    expect(getVietnamTodayDate(new Date('2026-12-27T17:30:00.000Z'))).toBe('2026-12-28');
    expect(isSameVietnamDate('2026-12-27T16:30:00Z', '2026-12-27T17:30:00Z')).toBe(false);
    expect(isSameVietnamDate('2026-12-27T12:00:00Z', '2026-12-27T15:30:00Z')).toBe(true);

    expect(isValidCalendarDate('2026-12-27')).toBe(true);
    expect(isValidCalendarDate('2026-02-30')).toBe(false);
    expect(isValidTimeHm('00:00')).toBe(true);
    expect(isValidTimeHm('23:59')).toBe(true);
    expect(isValidTimeHm('24:00')).toBe(false);
  });
});

describe('showtime-validation (phân quyền, trạng thái, bộ lọc, schema Zod)', () => {
  it('xác định đúng phạm vi quyền cho admin, manager (có/thiếu cinemaId) và vai trò khác', () => {
    expect(resolveShowtimeAccess({ role: 'admin', cinemaId: null })).toEqual({
      role: 'admin',
      isAdmin: true,
      isManager: false,
      lockedCinemaId: null,
      canManage: true,
      error: null,
    });

    expect(resolveShowtimeAccess({ role: 'manager', cinemaId: CINEMA_A.toUpperCase() })).toEqual({
      role: 'manager',
      isAdmin: false,
      isManager: true,
      lockedCinemaId: CINEMA_A,
      canManage: true,
      error: null,
    });

    const managerNoCinema = resolveShowtimeAccess({ role: 'manager', cinemaId: null });
    expect(managerNoCinema.canManage).toBe(false);
    expect(managerNoCinema.isManager).toBe(true);
    expect(managerNoCinema.error).toContain('cụm rạp');

    expect(resolveShowtimeAccess({ role: 'staff', cinemaId: CINEMA_A }).canManage).toBe(false);
    expect(resolveShowtimeAccess({ role: 'customer', cinemaId: null }).canManage).toBe(false);
    expect(resolveShowtimeAccess(null).canManage).toBe(false);
  });

  it('chỉ cho phép thao tác hợp lệ theo từng trạng thái suất chiếu', () => {
    expect(getAllowedShowtimeActions('draft')).toEqual({
      canEdit: true,
      canOpenSale: true,
      canCancel: true,
      canDelete: true,
    });
    expect(getAllowedShowtimeActions('on_sale')).toEqual({
      canEdit: false,
      canOpenSale: false,
      canCancel: true,
      canDelete: false,
    });
    for (const locked of ['started', 'completed', 'cancelled']) {
      expect(getAllowedShowtimeActions(locked)).toEqual({
        canEdit: false,
        canOpenSale: false,
        canCancel: false,
        canDelete: false,
      });
    }
  });

  it('khóa cinemaId của manager và lọc bỏ tham số URL không hợp lệ, bắt lỗi timeFrom > timeTo', () => {
    const managerAccess = resolveShowtimeAccess({ role: 'manager', cinemaId: CINEMA_A });
    const managerResult = sanitizeShowtimeListQuery(
      {
        page: 2,
        pageSize: 50,
        sort: 'startsAt:desc',
        cinemaId: CINEMA_B, // Spoofed other cinema in URL must be overridden!
        movieId: 'not-a-uuid',
        date: '2026-02-31',
        format: '4DX',
        status: 'invalid',
        timeFrom: '19:00',
        timeTo: '10:00',
      },
      managerAccess,
    );

    expect(managerResult.params).toEqual({
      page: 2,
      pageSize: 50,
      sort: 'startsAt:desc',
      cinemaId: CINEMA_A,
    });
    expect(managerResult.timeRangeError).toBe('Giờ kết thúc phải lớn hơn hoặc bằng giờ bắt đầu.');

    const adminAccess = resolveShowtimeAccess({ role: 'admin', cinemaId: null });
    const adminResult = sanitizeShowtimeListQuery(
      {
        page: 1,
        pageSize: 20,
        sort: 'movieId:asc', // Unsupported sort falls back to startsAt:asc
        cinemaId: CINEMA_B,
        movieId: MOVIE_ID,
        date: '2026-12-27',
        format: 'IMAX',
        status: 'on_sale',
        timeFrom: '09:00',
        timeTo: '22:30',
      },
      adminAccess,
    );

    expect(adminResult.timeRangeError).toBeNull();
    expect(adminResult.params).toEqual({
      page: 1,
      pageSize: 20,
      sort: 'startsAt:asc',
      cinemaId: CINEMA_B,
      movieId: MOVIE_ID,
      date: '2026-12-27',
      format: 'IMAX',
      status: 'on_sale',
      timeFrom: '09:00',
      timeTo: '22:30',
    });
  });

  it('tạo payload POST/PATCH/status chuẩn theo shared Zod schema và phát hiện no-op PATCH', () => {
    const parsedForm = showtimeFormSchema.parse({
      cinemaId: CINEMA_A,
      movieId: MOVIE_ID,
      roomId: ROOM_ID,
      startsAtLocal: '2026-12-27T19:30',
      format: 'IMAX',
      languageMode: 'subtitled',
    });

    const createPayload = buildCreateShowtimePayload(parsedForm);
    expect(createPayload).toEqual({
      movieId: MOVIE_ID,
      roomId: ROOM_ID,
      startsAt: '2026-12-27T19:30:00+07:00',
      format: 'IMAX',
      languageMode: 'subtitled',
    });
    expect(Object.hasOwn(createPayload, 'cinemaId')).toBe(false);

    const existingShowtime = {
      id: '33333333-3333-4333-8333-333333333333',
      movieId: MOVIE_ID,
      roomId: ROOM_ID,
      cinemaId: CINEMA_A,
      startsAt: '2026-12-27T12:30:00.000Z', // Equivalent instant to 19:30+07:00
      format: 'IMAX',
      languageMode: 'subtitled',
    };

    expect(buildUpdateShowtimePayload(parsedForm, existingShowtime)).toBeNull();
    expect(
      buildUpdateShowtimePayload({ ...parsedForm, languageMode: 'dubbed' }, existingShowtime),
    ).toEqual({ languageMode: 'dubbed' });

    expect(buildShowtimeStatusPayload('on_sale')).toEqual({ status: 'on_sale' });
    expect(buildShowtimeStatusPayload('cancelled')).toEqual({ status: 'cancelled' });
    expect(() => buildShowtimeStatusPayload('started')).toThrow();
  });

  it('so sánh startsAt theo phút giờ Việt Nam khi sửa: bỏ qua giây/mili-giây gốc nếu phút không đổi và giữ nguyên +07:00 khi chọn phút mới', () => {
    const baseValues = showtimeFormSchema.parse({
      cinemaId: CINEMA_A,
      movieId: MOVIE_ID,
      roomId: ROOM_ID,
      startsAtLocal: '2026-12-27T19:30',
      format: 'IMAX',
      languageMode: 'subtitled',
    });

    const showtimeWithNonzeroSubminuteUtc = {
      id: '33333333-3333-4333-8333-333333333334',
      movieId: MOVIE_ID,
      roomId: ROOM_ID,
      cinemaId: CINEMA_A,
      startsAt: '2026-12-27T12:30:45.678Z', // 19:30:45.678+07:00 -> displayed minute 2026-12-27T19:30
      format: 'IMAX',
      languageMode: 'subtitled',
    };

    // Unchanged displayed minute and no other edits -> no-op null (no PATCH).
    expect(buildUpdateShowtimePayload(baseValues, showtimeWithNonzeroSubminuteUtc)).toBeNull();

    // Unchanged displayed minute with another field edited -> PATCH omits startsAt.
    const formatOnlyPatch = buildUpdateShowtimePayload(
      { ...baseValues, format: '3D' },
      showtimeWithNonzeroSubminuteUtc,
    );
    expect(formatOnlyPatch).toEqual({ format: '3D' });
    expect(Object.hasOwn(formatOnlyPatch, 'startsAt')).toBe(false);

    // Same check with explicit +07:00 nonzero seconds and crossing UTC midnight (00:15 VN).
    const showtimeWithOffsetSeconds = {
      ...showtimeWithNonzeroSubminuteUtc,
      startsAt: '2026-12-27T17:15:59.999Z', // 2026-12-28T00:15:59.999+07:00
    };
    expect(
      buildUpdateShowtimePayload(
        { ...baseValues, startsAtLocal: '2026-12-28T00:15' },
        showtimeWithOffsetSeconds,
      ),
    ).toBeNull();
    expect(
      buildUpdateShowtimePayload(
        { ...baseValues, startsAtLocal: '2026-12-28T00:15', languageMode: 'dubbed' },
        showtimeWithOffsetSeconds,
      ),
    ).toEqual({ languageMode: 'dubbed' });

    // Explicitly selecting a new minute sends +07:00 ISO.
    expect(
      buildUpdateShowtimePayload(
        { ...baseValues, startsAtLocal: '2026-12-27T19:31' },
        showtimeWithNonzeroSubminuteUtc,
      ),
    ).toEqual({ startsAt: '2026-12-27T19:31:00+07:00' });

    expect(
      buildUpdateShowtimePayload(
        { ...baseValues, startsAtLocal: '2026-12-28T00:16', format: '2D' },
        showtimeWithOffsetSeconds,
      ),
    ).toEqual({
      startsAt: '2026-12-28T00:16:00+07:00',
      format: '2D',
    });
  });

  it('formatShowtimeDescription gồm đủ phim, ngày giờ, rạp, phòng, định dạng và fallback ID phân biệt khi thiếu danh mục', () => {
    const roomB = '22222222-2222-4222-8222-222222222223';
    const showtimeA = {
      id: '55555555-5555-4555-8555-555555555551',
      movieId: MOVIE_ID,
      cinemaId: CINEMA_A,
      roomId: ROOM_ID,
      startsAt: '2026-12-27T12:30:00.000Z',
      format: 'IMAX',
    };
    const showtimeB = {
      ...showtimeA,
      id: '55555555-5555-4555-8555-555555555552',
      roomId: roomB,
    };

    const movieById = new Map([[MOVIE_ID, { id: MOVIE_ID, title: 'Biên Giới Sao Hỏa' }]]);
    const cinemaById = new Map([[CINEMA_A, { id: CINEMA_A, name: 'Lumia Quận 1' }]]);
    const roomById = new Map([
      [ROOM_ID, { id: ROOM_ID, name: 'Phòng 1' }],
      [roomB, { id: roomB, name: 'Phòng 2' }],
    ]);

    expect(formatShowtimeDescription(showtimeA, { movieById, cinemaById, roomById })).toBe(
      'Biên Giới Sao Hỏa (19:30 · 27/12/2026 · Lumia Quận 1 · Phòng 1 · IMAX)',
    );
    expect(formatShowtimeDescription(showtimeB, { movieById, cinemaById, roomById })).toBe(
      'Biên Giới Sao Hỏa (19:30 · 27/12/2026 · Lumia Quận 1 · Phòng 2 · IMAX)',
    );

    // Fallback when lookups are inaccessible distinguishes full IDs even when prefixes match.
    const fallbackA = formatShowtimeDescription(showtimeA);
    const fallbackB = formatShowtimeDescription(showtimeB);
    expect(fallbackA).toBe(
      `Phim ${MOVIE_ID} (19:30 · 27/12/2026 · Cụm rạp ${CINEMA_A} · Phòng ${ROOM_ID} · IMAX)`,
    );
    expect(fallbackB).toBe(
      `Phim ${MOVIE_ID} (19:30 · 27/12/2026 · Cụm rạp ${CINEMA_A} · Phòng ${roomB} · IMAX)`,
    );
    expect(fallbackA).not.toBe(fallbackB);
    expect(formatShowtimeDescription(null)).toBe('');
  });

  it('chỉ nhận diện ApiError 409 INVALID_STATE mà không khớp chuỗi thông báo', () => {
    expect(
      isInvalidStateConflictError(
        new ApiError({ status: 409, code: 'INVALID_STATE', message: 'Any message' }),
      ),
    ).toBe(true);
    expect(
      isInvalidStateConflictError(
        new ApiError({ status: 409, code: 'SHOWTIME_OVERLAP', message: 'Phòng ngừng hoạt động' }),
      ),
    ).toBe(false);
    expect(
      isInvalidStateConflictError(
        new ApiError({ status: 422, code: 'INVALID_STATE', message: 'Invalid state' }),
      ),
    ).toBe(false);
    expect(isInvalidStateConflictError(new Error('INVALID_STATE'))).toBe(false);
    expect(isInvalidStateConflictError({ status: 409, code: 'INVALID_STATE' })).toBe(false);
  });
});
