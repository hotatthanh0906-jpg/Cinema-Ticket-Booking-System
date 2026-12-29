import { z } from 'zod';
import {
  createShowtimeSchema,
  languageModeSchema,
  showtimeFormatSchema,
  showtimeStatusPatchSchema,
  showtimeStatusSchema,
  updateShowtimeSchema,
} from '../../../../../../packages/shared/src/catalog/showtime.schema.js';
import {
  isValidCalendarDate,
  isValidTimeHm,
  isoToVietnamDatetimeLocal,
  vietnamDatetimeLocalToIso,
} from './showtime-time.js';

export {
  createShowtimeSchema,
  languageModeSchema,
  showtimeFormatSchema,
  showtimeStatusPatchSchema,
  showtimeStatusSchema,
  updateShowtimeSchema,
};

export const SHOWTIME_SORT_KEYS = Object.freeze(['startsAt']);
export const SHOWTIME_FILTER_KEYS = Object.freeze([
  'movieId',
  'cinemaId',
  'date',
  'format',
  'timeFrom',
  'timeTo',
  'status',
]);

export const SHOWTIME_FORMAT_OPTIONS = Object.freeze([
  { value: '2D', label: '2D' },
  { value: '3D', label: '3D' },
  { value: 'IMAX', label: 'IMAX' },
]);

export const LANGUAGE_MODE_OPTIONS = Object.freeze([
  { value: 'subtitled', label: 'Phụ đề' },
  { value: 'dubbed', label: 'Lồng tiếng' },
]);

export const SHOWTIME_STATUS_META = Object.freeze({
  draft: {
    value: 'draft',
    label: 'Nháp',
    description: 'Chưa hiển thị cho khách, có thể chỉnh sửa, mở bán hoặc xóa.',
  },
  on_sale: {
    value: 'on_sale',
    label: 'Đang mở bán',
    description: 'Đang mở bán vé công khai, chỉ có thể hủy khi chưa có vé bán.',
  },
  started: {
    value: 'started',
    label: 'Đang chiếu',
    description: 'Suất chiếu đã bắt đầu, tự động khóa thao tác chỉnh sửa.',
  },
  completed: {
    value: 'completed',
    label: 'Đã kết thúc',
    description: 'Suất chiếu đã hoàn thành.',
  },
  cancelled: {
    value: 'cancelled',
    label: 'Đã hủy',
    description: 'Suất chiếu đã bị hủy và không thể khôi phục.',
  },
});

export const SHOWTIME_STATUS_TABS = Object.freeze([
  { value: '', label: 'Tất cả' },
  { value: 'draft', label: 'Nháp' },
  { value: 'on_sale', label: 'Đang mở bán' },
  { value: 'started', label: 'Đang chiếu' },
  { value: 'completed', label: 'Đã kết thúc' },
  { value: 'cancelled', label: 'Đã hủy' },
]);

const FORMAT_SET = new Set(SHOWTIME_FORMAT_OPTIONS.map((item) => item.value));
const STATUS_SET = new Set(Object.keys(SHOWTIME_STATUS_META));
const uuidValidator = z.uuid().toLowerCase();

export function normalizeUuidValue(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = uuidValidator.safeParse(trimmed);
  return parsed.success ? parsed.data : null;
}

export function isInactiveRoom(room) {
  return Boolean(room) && room.status !== 'active';
}

export function formatRoomOptionLabel(room) {
  const name =
    typeof room?.name === 'string' && room.name.trim() !== '' ? room.name.trim() : 'Phòng chiếu';
  return isInactiveRoom(room) ? `${name} (Ngừng hoạt động)` : name;
}

export function findRoomById(rooms, roomId) {
  if (typeof roomId !== 'string' || !roomId.trim() || !Array.isArray(rooms)) return null;
  const normalized = roomId.trim().toLowerCase();
  return (
    rooms.find(
      (room) => typeof room?.id === 'string' && room.id.trim().toLowerCase() === normalized,
    ) ?? null
  );
}

export function resolveShowtimeAccess(user) {
  const role = typeof user?.role === 'string' ? user.role.trim() : null;

  if (role === 'admin') {
    return {
      role: 'admin',
      isAdmin: true,
      isManager: false,
      lockedCinemaId: null,
      canManage: true,
      error: null,
    };
  }

  if (role === 'manager') {
    const lockedCinemaId = normalizeUuidValue(user?.cinemaId);
    if (!lockedCinemaId) {
      return {
        role: 'manager',
        isAdmin: false,
        isManager: true,
        lockedCinemaId: null,
        canManage: false,
        error: 'Tài khoản quản lý chưa được gán cụm rạp hợp lệ. Vui lòng liên hệ quản trị viên.',
      };
    }
    return {
      role: 'manager',
      isAdmin: false,
      isManager: true,
      lockedCinemaId,
      canManage: true,
      error: null,
    };
  }

  return {
    role,
    isAdmin: false,
    isManager: false,
    lockedCinemaId: null,
    canManage: false,
    error: 'Bạn không có quyền quản lý suất chiếu.',
  };
}

export function getAllowedShowtimeActions(status) {
  if (status === 'draft') {
    return { canEdit: true, canOpenSale: true, canCancel: true, canDelete: true };
  }
  if (status === 'on_sale') {
    return { canEdit: false, canOpenSale: false, canCancel: true, canDelete: false };
  }
  return { canEdit: false, canOpenSale: false, canCancel: false, canDelete: false };
}

export function sanitizeShowtimeListQuery(rawQuery = {}, access = null) {
  const page = Number.isSafeInteger(rawQuery.page) && rawQuery.page >= 1 ? rawQuery.page : 1;
  const pageSize =
    Number.isSafeInteger(rawQuery.pageSize) && rawQuery.pageSize >= 1 && rawQuery.pageSize <= 100
      ? rawQuery.pageSize
      : 20;
  const sort = rawQuery.sort === 'startsAt:desc' ? 'startsAt:desc' : 'startsAt:asc';

  const params = { page, pageSize, sort };

  const movieId = normalizeUuidValue(rawQuery.movieId);
  if (movieId) params.movieId = movieId;

  if (access?.isManager) {
    if (access.lockedCinemaId) {
      params.cinemaId = access.lockedCinemaId;
    }
  } else {
    const cinemaId = normalizeUuidValue(rawQuery.cinemaId);
    if (cinemaId) params.cinemaId = cinemaId;
  }

  const rawDate = typeof rawQuery.date === 'string' ? rawQuery.date.trim() : '';
  if (rawDate && isValidCalendarDate(rawDate)) {
    params.date = rawDate;
  }

  const rawFormat = typeof rawQuery.format === 'string' ? rawQuery.format.trim() : '';
  if (rawFormat && FORMAT_SET.has(rawFormat)) {
    params.format = rawFormat;
  }

  const rawStatus = typeof rawQuery.status === 'string' ? rawQuery.status.trim() : '';
  if (rawStatus && STATUS_SET.has(rawStatus)) {
    params.status = rawStatus;
  }

  const rawTimeFrom = typeof rawQuery.timeFrom === 'string' ? rawQuery.timeFrom.trim() : '';
  const rawTimeTo = typeof rawQuery.timeTo === 'string' ? rawQuery.timeTo.trim() : '';
  const validTimeFrom = rawTimeFrom && isValidTimeHm(rawTimeFrom) ? rawTimeFrom : '';
  const validTimeTo = rawTimeTo && isValidTimeHm(rawTimeTo) ? rawTimeTo : '';

  let timeRangeError = null;
  if (validTimeFrom && validTimeTo && validTimeFrom > validTimeTo) {
    timeRangeError = 'Giờ kết thúc phải lớn hơn hoặc bằng giờ bắt đầu.';
  } else {
    if (validTimeFrom) params.timeFrom = validTimeFrom;
    if (validTimeTo) params.timeTo = validTimeTo;
  }

  return { params, timeRangeError };
}

function requiredUuidField(label) {
  return z
    .string({ error: `Vui lòng chọn ${label}.` })
    .trim()
    .min(1, `Vui lòng chọn ${label}.`)
    .pipe(z.uuid({ error: `${label} không hợp lệ.` }).toLowerCase());
}

export const showtimeFormSchema = z.strictObject({
  cinemaId: requiredUuidField('cụm rạp'),
  movieId: requiredUuidField('phim'),
  roomId: requiredUuidField('phòng chiếu'),
  startsAtLocal: z
    .string({ error: 'Vui lòng chọn thời gian bắt đầu.' })
    .trim()
    .min(1, 'Vui lòng chọn thời gian bắt đầu.')
    .refine(
      (value) => vietnamDatetimeLocalToIso(value) !== null,
      'Thời gian bắt đầu phải đúng định dạng ngày giờ hợp lệ (giờ Việt Nam).',
    ),
  format: showtimeFormatSchema,
  languageMode: languageModeSchema,
});

export function buildCreateShowtimePayload(values) {
  const startsAt = vietnamDatetimeLocalToIso(values.startsAtLocal);
  return createShowtimeSchema.parse({
    movieId: values.movieId,
    roomId: values.roomId,
    startsAt,
    format: values.format,
    languageMode: values.languageMode,
  });
}

export function buildUpdateShowtimePayload(values, initialShowtime) {
  const startsAt = vietnamDatetimeLocalToIso(values.startsAtLocal);
  const next = {
    movieId: normalizeUuidValue(values.movieId) ?? values.movieId,
    roomId: normalizeUuidValue(values.roomId) ?? values.roomId,
    startsAt,
    format: values.format,
    languageMode: values.languageMode,
  };

  if (!initialShowtime) {
    return updateShowtimeSchema.parse(next);
  }

  const diff = {};
  if (next.movieId !== normalizeUuidValue(initialShowtime.movieId)) {
    diff.movieId = next.movieId;
  }
  if (next.roomId !== normalizeUuidValue(initialShowtime.roomId)) {
    diff.roomId = next.roomId;
  }

  const nextStartsAtMinute = next.startsAt ? isoToVietnamDatetimeLocal(next.startsAt) : '';
  const initialStartsAtMinute = isoToVietnamDatetimeLocal(initialShowtime.startsAt);
  if (
    !nextStartsAtMinute ||
    !initialStartsAtMinute ||
    nextStartsAtMinute !== initialStartsAtMinute
  ) {
    diff.startsAt = next.startsAt;
  }

  if (next.format !== initialShowtime.format) {
    diff.format = next.format;
  }
  if (next.languageMode !== initialShowtime.languageMode) {
    diff.languageMode = next.languageMode;
  }

  if (Object.keys(diff).length === 0) {
    return null;
  }

  return updateShowtimeSchema.parse(diff);
}

export function buildShowtimeStatusPayload(status) {
  return showtimeStatusPatchSchema.parse({ status });
}
