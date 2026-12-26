import { createBookingRepository } from './booking.repository.js';

const DEFAULT_INTERVAL_MS = 60_000;

function describeError(error) {
  return {
    errorName: error instanceof Error ? error.name : 'UnknownError',
    errorCode: error?.code ?? null,
    errorStatus: error?.status ?? null,
  };
}

/**
 * Thực hiện một chu kỳ dọn dẹp hết hạn theo thứ tự:
 * 1. `bookings` `pending_payment` quá hạn -> `expired` (FOR UPDATE SKIP LOCKED theo `id ASC`).
 * 2. Xóa `seat_holds` quá hạn (FOR UPDATE SKIP LOCKED theo `id ASC`).
 * 3. Gọi `retryPendingRefunds()` nếu được truyền vào.
 *
 * Thứ tự `bookings` -> `seat_holds` khớp với `confirmPayment` để không đảo thứ tự khóa.
 * Lỗi ở một bước được log an toàn và không chặn các bước sau.
 */
export async function runBookingExpiryCycle({
  db,
  repository = createBookingRepository(),
  retryPendingRefunds = null,
  logger = null,
  now = () => new Date(),
}) {
  const currentTime = now();
  let expiredBookings = 0;
  let deletedHolds = 0;
  let refunds = null;
  let errors = 0;

  try {
    expiredBookings = await repository.expirePendingBookings(db, currentTime);
    if (expiredBookings > 0) {
      logger?.info?.({ expiredBookings }, 'Đã chuyển các đặt chỗ quá hạn sang expired');
    }
  } catch (error) {
    errors += 1;
    logger?.error?.(describeError(error), 'Không thể cập nhật đặt chỗ quá hạn');
  }

  try {
    deletedHolds = await repository.deleteExpiredSeatHolds(db, currentTime);
    if (deletedHolds > 0) {
      logger?.info?.({ deletedHolds }, 'Đã xóa các giữ ghế quá hạn');
    }
  } catch (error) {
    errors += 1;
    logger?.error?.(describeError(error), 'Không thể xóa giữ ghế quá hạn');
  }

  if (typeof retryPendingRefunds === 'function') {
    try {
      refunds = await retryPendingRefunds();
      if (refunds?.attempted > 0) {
        logger?.info?.(refunds, 'Đã chạy thử lại hoàn tiền chờ xử lý');
      }
    } catch (error) {
      errors += 1;
      logger?.error?.(describeError(error), 'Không thể chạy thử lại hoàn tiền chờ xử lý');
    }
  }

  return { expiredBookings, deletedHolds, refunds, errors };
}

/**
 * Khởi động job định kỳ (mặc định mỗi 60 giây).
 * Không chạy chồng các lần tick; lỗi một phần không làm dừng job; trả hàm `stop()` để dừng khi shutdown.
 * Chưa gắn vào `server.js`.
 */
export function startBookingExpiryJob({
  db,
  repository = createBookingRepository(),
  retryPendingRefunds = null,
  logger = null,
  intervalMs = DEFAULT_INTERVAL_MS,
  now = () => new Date(),
  runOnStart = true,
}) {
  let running = false;
  let stopped = false;

  async function tick() {
    if (running || stopped) {
      return;
    }
    running = true;
    try {
      await runBookingExpiryCycle({
        db,
        repository,
        retryPendingRefunds,
        logger,
        now,
      });
    } finally {
      running = false;
    }
  }

  if (runOnStart) {
    void tick();
  }

  const timer = setInterval(() => {
    void tick();
  }, intervalMs);
  timer.unref?.();

  return function stop() {
    stopped = true;
    clearInterval(timer);
  };
}
