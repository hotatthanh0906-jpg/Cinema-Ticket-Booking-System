import { getPriceMap } from './pricing.service.js';
import { createShowtimeRepository } from './showtime.repository.js';
import { effectiveStatus } from './showtime-status.js';
import { getShowtimeTimes } from './showtime-times.js';

const OVERLAP_CONSTRAINT = 'showtimes_no_room_overlap';
const ROLES = new Set(['customer', 'staff', 'manager', 'admin']);
const LIST_FILTER_KEYS = ['movieId', 'cinemaId', 'date', 'format', 'timeFrom', 'timeTo'];

const iso = (value) => new Date(value).toISOString();

function pickListFilters(query) {
  const filters = {};
  for (const key of LIST_FILTER_KEYS) {
    if (query[key] !== undefined) filters[key] = query[key];
  }
  return filters;
}

function baseDto(row, now) {
  return {
    id: row.id,
    movieId: row.movieId,
    roomId: row.roomId,
    cinemaId: row.cinemaId,
    startsAt: iso(row.startsAt),
    endsAt: iso(row.endsAt),
    format: row.format,
    languageMode: row.languageMode,
    status: effectiveStatus(row, now),
  };
}

export function createShowtimeService(
  repository,
  AppError,
  { now: clock = () => new Date(), getPrices = getPriceMap } = {},
) {
  const notFound = () => new AppError('NOT_FOUND', 404, 'Không tìm thấy suất chiếu.');
  const roomNotFound = () => new AppError('NOT_FOUND', 404, 'Không tìm thấy phòng chiếu.');
  const forbidden = (message) => new AppError('FORBIDDEN', 403, message);
  const invalidState = (message) => new AppError('INVALID_STATE', 409, message);
  const invalidInput = (field, message) =>
    new AppError('VALIDATION_ERROR', 422, 'Dữ liệu không hợp lệ.', [{ field, message }]);
  const overlap = () =>
    new AppError('SHOWTIME_OVERLAP', 409, 'Phòng chiếu đã có suất khác trong khung giờ này.');

  // Fails closed: unknown roles and manager/staff without a matching cinema scope get nothing.
  function accessOf(actor) {
    if (actor === null || actor === undefined) return { all: false, scope: null }; // guest
    const { role } = actor;
    if (!ROLES.has(role)) throw forbidden('Vai trò không được phép truy cập suất chiếu.');
    if (role === 'manager' || role === 'staff') {
      const scope = actor.cinemaScope;
      const matches =
        typeof scope === 'string' &&
        scope !== '' &&
        String(actor.cinemaId ?? '').toLowerCase() === scope.toLowerCase();
      if (!matches) throw forbidden('Bạn không có quyền truy cập rạp này.');
      return { all: role === 'manager', scope };
    }
    if (role === 'admin') {
      return { all: true, scope: typeof actor.cinemaScope === 'string' ? actor.cinemaScope : null };
    }
    return { all: false, scope: null }; // customer
  }

  function writerOf(actor) {
    const access = accessOf(actor);
    if (!access.all || typeof actor.id !== 'string' || actor.id === '') {
      throw forbidden('Bạn không có quyền quản lý suất chiếu.');
    }
    return access;
  }

  // Seat types in the room decide which prices count; an empty room keeps the old minimum of all.
  function lowestPrice(prices, seatTypes) {
    const inRoom = (seatTypes ?? []).filter((type) => type in prices);
    const values = inRoom.length > 0 ? inRoom.map((type) => prices[type]) : Object.values(prices);
    return Math.min(...values);
  }

  // Missing prices only matter for a show that is on sale; other states show null.
  async function minPrice(repo, row, status) {
    try {
      const prices = await getPrices(
        { cinemaId: row.cinemaId, format: row.format, startsAt: new Date(row.startsAt) },
        { AppError, findPriceRules: (params) => repo.findPriceRules(params) },
      );
      return lowestPrice(prices, row.seatTypes);
    } catch (error) {
      if (error?.code === 'INVALID_STATE' && status !== 'on_sale') return null;
      throw error;
    }
  }

  // publicOnly checks visibility before any price lookup so drafts never leak.
  // prices is an already validated price map (opening a show), which avoids a second lookup.
  async function detail(repo, id, scope, { publicOnly = false, prices } = {}) {
    const row = await repo.findDetail(id, scope);
    if (!row) throw notFound();
    const dto = baseDto(row, clock());
    if (publicOnly && dto.status !== 'on_sale') throw notFound();
    return {
      ...dto,
      movie: { id: row.movieId, title: row.movieTitle },
      cinema: { id: row.cinemaId, name: row.cinemaName },
      room: { id: row.roomId, name: row.roomName },
      minPrice: prices ? lowestPrice(prices, row.seatTypes) : await minPrice(repo, row, dto.status),
    };
  }

  // The overlap error is mapped after rollback, and only for our own exclusion constraint.
  async function write(operation) {
    try {
      return await repository.transaction(operation);
    } catch (error) {
      if (error?.code === '23P01' && error.constraint === OVERLAP_CONSTRAINT) throw overlap();
      throw error;
    }
  }

  async function lockRoom(tx, roomId, scope) {
    // Missing, other-cinema and (for managers) moved-away rooms look the same.
    const room = await tx.lockRoom(roomId, scope);
    if (!room) throw roomNotFound();
    return room;
  }

  function requireActiveRoom(room) {
    if (room.status !== 'active') {
      throw invalidState('Phòng chiếu đang ngừng hoạt động.');
    }
  }

  // The room must already be locked. Locks the movie so its duration cannot change meanwhile.
  async function placeShowtime(tx, { movieId, roomId, startsAt, excludeId }) {
    const movie = await tx.lockMovie(movieId);
    if (!movie) throw invalidInput('movieId', 'Phim không tồn tại.');

    let times;
    try {
      times = getShowtimeTimes(startsAt, movie.durationMinutes);
    } catch (error) {
      if (error instanceof RangeError)
        throw invalidInput('startsAt', 'Thời gian suất chiếu không hợp lệ.');
      throw error;
    }
    const { blockedUntil } = times;
    // The shared schema bounds startsAt, but the end of a long movie can still leave 1..9999.
    if (times.endsAt.getUTCFullYear() > 9999) {
      throw invalidInput('startsAt', 'Thời gian suất chiếu không hợp lệ.');
    }
    if (await tx.hasOverlap({ roomId, startsAt, blockedUntil, excludeId })) throw overlap();
    return times;
  }

  async function lockShowtime(tx, id, scope) {
    const show = await tx.lockShowtime(id, scope);
    if (!show) throw notFound();
    return show;
  }

  return {
    async list(query, actor) {
      const access = accessOf(actor);
      const page = query.page ?? 1;
      const pageSize = query.pageSize ?? 20;
      const at = clock();
      const { rows, total } = await repository.list({
        page,
        pageSize,
        sort: query.sort ?? 'startsAt:asc',
        // Only manager/admin may ask for other statuses.
        status: access.all ? query.status : 'on_sale',
        ...pickListFilters(query),
        scope: access.scope,
        now: at,
      });
      return {
        data: rows.map((row) => baseDto(row, at)),
        meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
      };
    },

    async get(id, actor) {
      const access = accessOf(actor);
      return detail(repository, id, access.scope, { publicOnly: !access.all });
    },

    async create(body, actor) {
      const { scope } = writerOf(actor);
      return write(async (tx) => {
        // Lock order room -> movie; the room check comes first so scope is never leaked.
        const room = await lockRoom(tx, body.roomId, scope);
        requireActiveRoom(room);
        const startsAt = new Date(body.startsAt);
        const times = await placeShowtime(tx, { ...body, startsAt });
        const id = await tx.create({
          movieId: body.movieId,
          roomId: body.roomId,
          startsAt,
          endsAt: times.endsAt,
          blockedUntil: times.blockedUntil,
          format: body.format,
          languageMode: body.languageMode,
          status: 'draft',
          createdBy: actor.id,
        });
        return detail(tx, id, scope);
      });
    },

    async update(id, body, actor) {
      const { scope } = writerOf(actor);
      return write(async (tx) => {
        // room.repository locks room then showtimes, so we learn the room first, then lock in
        // the same order and re-check the snapshot to avoid a lock-order deadlock.
        const snapshot = await tx.findShowtime(id, scope);
        if (!snapshot) throw notFound();
        const roomId = body.roomId ?? snapshot.roomId;
        const room = await lockRoom(tx, roomId, scope);

        const current = await lockShowtime(tx, id, scope);
        if (current.roomId !== snapshot.roomId) {
          throw invalidState('Suất chiếu vừa được đổi phòng. Vui lòng thử lại.');
        }
        if (effectiveStatus(current, clock()) !== 'draft') {
          throw invalidState('Chỉ sửa được suất chiếu ở trạng thái nháp.');
        }
        requireActiveRoom(room);

        const next = {
          movieId: body.movieId ?? current.movieId,
          roomId,
          startsAt: new Date(body.startsAt ?? current.startsAt),
          format: body.format ?? current.format,
          languageMode: body.languageMode ?? current.languageMode,
        };
        const times = await placeShowtime(tx, { ...next, excludeId: id });
        await tx.update(id, { ...next, endsAt: times.endsAt, blockedUntil: times.blockedUntil });
        return detail(tx, id, scope);
      });
    },

    async changeStatus(id, status, actor) {
      const { scope } = writerOf(actor);
      if (status !== 'on_sale' && status !== 'cancelled') {
        throw invalidInput('status', 'Trạng thái không hợp lệ.');
      }
      return write(async (tx) => {
        if (status === 'on_sale') {
          // Lock room -> showtime (matching room.repository and update) and re-check roomId so
          // a concurrent room deactivation or room reassignment cannot slip past the active check.
          const snapshot = await tx.findShowtime(id, scope);
          if (!snapshot) throw notFound();
          const room = await lockRoom(tx, snapshot.roomId, scope);

          const show = await lockShowtime(tx, id, scope);
          if (show.roomId !== snapshot.roomId) {
            throw invalidState('Suất chiếu vừa được đổi phòng. Vui lòng thử lại.');
          }
          if (effectiveStatus(show, clock()) !== 'draft') {
            throw invalidState('Chỉ mở bán được suất chiếu ở trạng thái nháp.');
          }
          requireActiveRoom(room);
          // Throws INVALID_STATE when a seat type has no price rule. Reused for minPrice below.
          const prices = await getPrices(
            { cinemaId: show.cinemaId, format: show.format, startsAt: new Date(show.startsAt) },
            { AppError, findPriceRules: (params) => tx.findPriceRules(params) },
          );
          // Checked last, right before the write, so a slow price lookup cannot pass the cutoff.
          if (new Date(show.startsAt) <= clock()) {
            throw invalidState('Không thể mở bán suất chiếu đã qua giờ bắt đầu.');
          }
          await tx.update(id, { status });
          return detail(tx, id, scope, { prices });
        }

        const show = await lockShowtime(tx, id, scope);
        const current = effectiveStatus(show, clock());
        if (current !== 'draft' && current !== 'on_sale') {
          throw invalidState('Chỉ hủy được suất chiếu nháp hoặc đang mở bán.');
        }
        // Temporary rule: refunds are not implemented, so shows with sold tickets stay open.
        if (await tx.hasActiveTickets(id)) {
          throw invalidState('Không thể hủy suất chiếu đã có vé bán ra.');
        }
        // The ticket check is awaited, so the show may have started meanwhile. Check again.
        if (current === 'on_sale' && effectiveStatus(show, clock()) !== 'on_sale') {
          throw invalidState('Suất chiếu đã bắt đầu nên không thể hủy.');
        }
        // The SQL guard (clock_timestamp) covers the gap after this check; 0 rows means it closed.
        const changed = await tx.update(id, { status }, { cancelGuard: true });
        if (changed === 0) throw invalidState('Suất chiếu đã bắt đầu nên không thể hủy.');
        return detail(tx, id, scope);
      });
    },

    async remove(id, actor) {
      const { scope } = writerOf(actor);
      return write(async (tx) => {
        const show = await lockShowtime(tx, id, scope);
        if (effectiveStatus(show, clock()) !== 'draft') {
          throw invalidState('Chỉ xóa được suất chiếu ở trạng thái nháp.');
        }
        try {
          await tx.remove(id);
        } catch (error) {
          if (error?.code === '23503')
            throw invalidState('Không thể xóa suất chiếu đang được tham chiếu.');
          throw error;
        }
      });
    },
  };
}

// Fallback only for checkouts where utils/app-error.js (slice 1) is not merged yet.
class CatalogError extends Error {
  constructor(code, status, message, details = []) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

const APP_ERROR_URL = new URL('../../utils/app-error.js', import.meta.url).href;

async function loadAppError() {
  try {
    return (await import('../../utils/app-error.js')).AppError;
  } catch (error) {
    // Only "app-error.js itself is missing" may be replaced; Node puts that file URL in error.url.
    if (error?.code === 'ERR_MODULE_NOT_FOUND' && error.url === APP_ERROR_URL) return CatalogError;
    throw error;
  }
}

async function loadSaleDependencies() {
  const [{ db }, AppError] = await Promise.all([import('../../db.js'), loadAppError()]);
  return { repository: createShowtimeRepository(db), AppError };
}

let defaultDependencies;

// Test seam: pass { repository, AppError } to avoid loading db.js. Repository needs findDetail().
export async function getShowtimeForSale(showtimeId, dependencies) {
  if (!dependencies) {
    defaultDependencies ??= loadSaleDependencies().catch((error) => {
      defaultDependencies = undefined; // do not cache a failed load
      throw error;
    });
  }
  const { repository, AppError } = dependencies ?? (await defaultDependencies);

  const row = await repository.findDetail(showtimeId, null);
  if (!row) throw new AppError('NOT_FOUND', 404, 'Không tìm thấy suất chiếu.');
  const show = baseDto(row, new Date());
  if (show.status !== 'on_sale') {
    throw new AppError('INVALID_STATE', 409, 'Suất chiếu hiện không mở bán.');
  }
  return { ...show, room: { id: row.roomId, name: row.roomName } };
}
