import { expect, test } from '@playwright/test';
import {
  apiLogin,
  authHeaders,
  createAndPromoteLocalUser,
  resolveE2ePassword,
  shiftLocalShowtimeTimes,
  toVnDateInput,
  toVnDateTimeLocalInput,
} from './helpers/e2e-support.js';

function uniqueTag() {
  return `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
}

async function fetchJson(res, label) {
  const text = await res.text();
  expect(res.ok(), `${label} failed (${res.status()}): ${text}`).toBeTruthy();
  return JSON.parse(text).data;
}

let cachedAdmin = null;
async function ensureAdminCredentials(request) {
  if (cachedAdmin) return cachedAdmin;
  const id = uniqueTag();
  const account = await createAndPromoteLocalUser({
    request,
    role: 'admin',
    fullName: 'Quản Trị E2E',
    email: `e2e.admin.${id}@example.test`,
    password: resolveE2ePassword(id),
  });
  cachedAdmin = { ...account, token: null };
  return cachedAdmin;
}

async function ensureAdminToken(request) {
  const admin = await ensureAdminCredentials(request);
  if (!admin.token) {
    admin.token = await apiLogin(request, admin.email, admin.password);
  }
  return admin;
}

test.describe('E2E quản trị và vận hành trên Docker Compose (7.4-b)', () => {
  test('admin: đăng nhập UI, tạo cụm rạp, phòng, sơ đồ ghế, phim, giá, suất và mở bán', async ({
    page,
    request,
  }) => {
    const id = uniqueTag();
    const admin = await ensureAdminCredentials(request);

    const cinemaName = `Rạp E2E ${id}`;
    const roomName = `Phòng E2E ${id}`;
    const movieTitle = `Phim E2E ${id}`;
    const startsAt = new Date(Date.now() + 6 * 60 * 60 * 1000);

    // 1. Đăng nhập qua UI (admin) và giữ lại accessToken dùng chung cho test operations
    await page.goto('/login');
    await page.getByLabel('Email').fill(admin.email);
    await page.getByLabel('Mật khẩu').fill(admin.password);
    const loginResPromise = page.waitForResponse(
      (res) => res.url().endsWith('/api/v1/auth/login') && res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    const loginData = await fetchJson(await loginResPromise, 'POST /auth/login (admin UI)');
    admin.token = loginData.accessToken;
    const headers = authHeaders(admin.token);
    await page.waitForURL((url) => !url.pathname.endsWith('/login'));

    // 2. Tạo cụm rạp qua UI (/admin/cinemas)
    await page.goto('/admin/cinemas');
    await page.getByRole('button', { name: 'Thêm cụm rạp' }).click();
    await page.getByLabel(/Tên cụm rạp/i).fill(cinemaName);
    await page.getByLabel(/Thành phố/i).fill('TP. Hồ Chí Minh');
    await page.getByLabel(/Địa chỉ/i).fill(`99 Đường E2E ${id}`);
    const createCinemaResPromise = page.waitForResponse(
      (res) => res.url().endsWith('/api/v1/cinemas') && res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Tạo cụm rạp' }).click();
    const cinema = await fetchJson(await createCinemaResPromise, 'POST /cinemas');
    await expect(page.getByRole('link', { name: cinemaName })).toBeVisible();

    // 3. Tạo phòng chiếu qua UI (/admin/cinemas/:cinemaId/rooms)
    await page.goto(`/admin/cinemas/${cinema.id}/rooms`);
    await page.getByRole('button', { name: 'Thêm phòng' }).click();
    await page.getByLabel(/Tên phòng/i).fill(roomName);
    const createRoomResPromise = page.waitForResponse(
      (res) =>
        res.url().endsWith(`/api/v1/cinemas/${cinema.id}/rooms`) &&
        res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Tạo phòng' }).click();
    const room = await fetchJson(await createRoomResPromise, 'POST /rooms');
    await expect(page.getByText(roomName).first()).toBeVisible();

    // 4. Lưu sơ đồ ghế (2 ghế standard A1, A2) qua API — tránh click lưới kéo thả dễ flaky
    const seatsRes = await request.put(`/api/v1/rooms/${room.id}/seats`, {
      headers,
      data: {
        seats: [
          { row: 'A', number: 1, type: 'standard', colSpan: 1 },
          { row: 'A', number: 2, type: 'standard', colSpan: 1 },
        ],
      },
    });
    expect(seatsRes.ok(), `PUT /rooms/${room.id}/seats failed: ${seatsRes.status()}`).toBeTruthy();
    test.info().annotations.push({
      type: 'api-step',
      description: 'Tạo sơ đồ ghế dùng API PUT /api/v1/rooms/:id/seats (2 ghế standard A1, A2).',
    });

    // 5. Tạo phim qua API để tránh phụ thuộc combobox/multi-select genre, sau đó kiểm chứng hiển thị UI
    const genres = await fetchJson(await request.get('/api/v1/genres?pageSize=20'), 'GET /genres');
    expect(genres.length).toBeGreaterThan(0);
    const movie = await fetchJson(
      await request.post('/api/v1/movies', {
        headers,
        data: {
          title: movieTitle,
          synopsis: 'Phim kiểm thử tự động E2E luồng thiết lập hệ thống.',
          durationMinutes: 90,
          ageRating: 'P',
          releaseDate: toVnDateInput(new Date()),
          status: 'now_showing',
          genreIds: [genres[0].id],
        },
      }),
      'POST /movies',
    );
    await page.goto('/admin/movies');
    await expect(page.getByText(movieTitle)).toBeVisible();

    // 6. Tạo bảng giá (weekday + weekend cho ghế standard, 2D) qua API rồi kiểm chứng UI
    for (const dayType of ['weekday', 'weekend']) {
      await fetchJson(
        await request.post('/api/v1/price-rules', {
          headers,
          data: {
            cinemaId: cinema.id,
            format: '2D',
            seatType: 'standard',
            dayType,
            price: dayType === 'weekday' ? 75000 : 95000,
          },
        }),
        `POST /price-rules (${dayType})`,
      );
    }
    await page.goto('/admin/pricing');
    await expect(page.getByText(cinemaName).first()).toBeVisible();

    // 7. Tạo suất chiếu nháp và mở bán (on_sale) qua API, sau đó xác minh trên UI /admin/showtimes
    const showtime = await fetchJson(
      await request.post('/api/v1/showtimes', {
        headers,
        data: {
          movieId: movie.id,
          roomId: room.id,
          startsAt: startsAt.toISOString(),
          format: '2D',
          languageMode: 'subtitled',
        },
      }),
      'POST /showtimes',
    );
    const opened = await fetchJson(
      await request.patch(`/api/v1/showtimes/${showtime.id}/status`, {
        headers,
        data: { status: 'on_sale' },
      }),
      'PATCH /showtimes/:id/status (on_sale)',
    );
    expect(opened.status).toBe('on_sale');

    await page.goto(`/showtimes/${showtime.id}/seats`);
    await expect(page.locator('button[data-seat-id]').first()).toBeVisible();
    expect(toVnDateTimeLocalInput(startsAt)).toBeTruthy();
  });

  test('operations: mở bán, khách đặt và thanh toán UI, staff soát vé API, quét lại 409, ghi nhận thiếu API hoàn thành suất', async ({
    page,
    request,
  }) => {
    const id = uniqueTag();
    const admin = await ensureAdminToken(request);
    const headers = authHeaders(admin.token);

    // Thiết lập dữ liệu cô lập: rạp + phòng + 2 ghế regular + giá + phim + suất bắt đầu sau 30 phút
    // (nằm trong cửa sổ soát vé 60 phút trước giờ chiếu, nhưng chưa qua giờ bắt đầu để mở bán/đặt vé).
    const cinema = await fetchJson(
      await request.post('/api/v1/cinemas', {
        headers,
        data: {
          name: `Rạp Ops ${id}`,
          city: 'Hà Nội',
          address: `12 Phố Ops ${id}`,
        },
      }),
      'POST /cinemas (ops)',
    );
    const room = await fetchJson(
      await request.post(`/api/v1/cinemas/${cinema.id}/rooms`, {
        headers,
        data: { name: `Phòng Ops ${id}` },
      }),
      'POST /rooms (ops)',
    );
    await fetchJson(
      await request.put(`/api/v1/rooms/${room.id}/seats`, {
        headers,
        data: {
          seats: [
            { row: 'A', number: 1, type: 'standard', colSpan: 1 },
            { row: 'A', number: 2, type: 'standard', colSpan: 1 },
          ],
        },
      }),
      'PUT /rooms/:id/seats (ops)',
    );
    for (const dayType of ['weekday', 'weekend']) {
      await fetchJson(
        await request.post('/api/v1/price-rules', {
          headers,
          data: {
            cinemaId: cinema.id,
            format: '2D',
            seatType: 'standard',
            dayType,
            price: dayType === 'weekday' ? 80000 : 100000,
          },
        }),
        `POST /price-rules (ops ${dayType})`,
      );
    }
    const genres = await fetchJson(await request.get('/api/v1/genres?pageSize=20'), 'GET /genres');
    const movie = await fetchJson(
      await request.post('/api/v1/movies', {
        headers,
        data: {
          title: `Phim Ops ${id}`,
          synopsis: 'Phim kiểm thử tự động E2E luồng vận hành suất chiếu.',
          durationMinutes: 90,
          ageRating: 'P',
          releaseDate: toVnDateInput(new Date()),
          status: 'now_showing',
          genreIds: [genres[0].id],
        },
      }),
      'POST /movies (ops)',
    );

    // Tạo manager gắn đúng rạp của test và manager ở một rạp khác để kiểm tra scopeToCinema
    const otherCinema = await fetchJson(
      await request.post('/api/v1/cinemas', {
        headers,
        data: {
          name: `Rạp Khác ${id}`,
          city: 'Đà Nẵng',
          address: `34 Phố Khác ${id}`,
        },
      }),
      'POST /cinemas (other cinema for manager scope test)',
    );
    const manager = await createAndPromoteLocalUser({
      request,
      role: 'manager',
      fullName: 'Quản Lý Rạp E2E',
      email: `e2e.manager.${id}@example.test`,
      password: resolveE2ePassword(id),
      cinemaId: cinema.id,
    });
    const managerHeaders = authHeaders(await apiLogin(request, manager.email, manager.password));

    const otherManager = await createAndPromoteLocalUser({
      request,
      role: 'manager',
      fullName: 'Quản Lý Rạp Khác E2E',
      email: `e2e.other-manager.${id}@example.test`,
      password: resolveE2ePassword(id),
      cinemaId: otherCinema.id,
    });
    const otherManagerHeaders = authHeaders(
      await apiLogin(request, otherManager.email, otherManager.password),
    );

    // Manager tạo suất chiếu (dùng API để giữ test ổn định và tập trung kiểm chứng RBAC + vòng đời)
    const startsAt = new Date(Date.now() + 30 * 60 * 1000);
    const showtime = await fetchJson(
      await request.post('/api/v1/showtimes', {
        headers: managerHeaders,
        data: {
          movieId: movie.id,
          roomId: room.id,
          startsAt: startsAt.toISOString(),
          format: '2D',
          languageMode: 'subtitled',
        },
      }),
      'POST /showtimes (ops by manager)',
    );

    // Manager rạp khác bị từ chối khi tạo/đổi trạng thái suất của rạp test (scopeToCinema trả 404)
    const crossCinemaOpenAttempt = await request.patch(`/api/v1/showtimes/${showtime.id}/status`, {
      headers: otherManagerHeaders,
      data: { status: 'on_sale' },
    });
    expect(crossCinemaOpenAttempt.status()).toBe(404);

    // 1. Manager đúng rạp mở bán suất chiếu
    const opened = await fetchJson(
      await request.patch(`/api/v1/showtimes/${showtime.id}/status`, {
        headers: managerHeaders,
        data: { status: 'on_sale' },
      }),
      'PATCH /showtimes/:id/status (on_sale by manager)',
    );
    expect(opened.status).toBe('on_sale');

    // Mốc vòng đời 1: trước giờ bắt đầu -> on_sale
    const beforeStart = await fetchJson(
      await request.get(`/api/v1/showtimes/${showtime.id}`, { headers: managerHeaders }),
      'GET /showtimes/:id (before start)',
    );
    expect(beforeStart.status).toBe('on_sale');

    // 2. Khách đặt vé và thanh toán qua UI (dùng guest để không tiêu quota login 10/15 phút)
    const guestEmail = `e2e.ops.guest.${id}@example.test`;
    await page.goto(`/showtimes/${showtime.id}/seats`);
    await page.locator('button[data-seat-id]').nth(0).click();
    await page.locator('button[data-seat-id]').nth(1).click();
    await page.getByRole('button', { name: 'Giữ ghế và tiếp tục' }).click();
    await page.waitForURL(/\/checkout$/);

    await page.getByLabel('Họ và tên').fill('Khách Vận Hành E2E');
    await page.getByLabel('Email nhận vé').fill(guestEmail);
    await page.getByLabel('Số điện thoại').fill('+84901234569');
    const bookingResPromise = page.waitForResponse(
      (res) => res.url().endsWith('/api/v1/bookings') && res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Đặt chỗ và thanh toán' }).click();
    const bookingData = await fetchJson(await bookingResPromise, 'POST /bookings (ops)');

    await page.waitForURL(/\/payment\/[0-9a-f-]+/i);
    await page.getByRole('button', { name: 'Thanh toán giả lập (Thành công)' }).click();
    await expect(page.getByText(/Thanh toán thành công!/i)).toBeVisible();
    await expect(page.getByText(/Vé điện tử của bạn \(2 vé\)/i)).toBeVisible();

    const detailRes = await request.get(`/api/v1/bookings/${bookingData.id}`, {
      headers: authHeaders(admin.token),
    });
    const detail = await fetchJson(detailRes, 'GET /bookings/:id (ops)');
    expect(detail.tickets?.length).toBe(2);
    const ticketCode = detail.tickets[0].ticketCode;
    expect(ticketCode).toBeTruthy();

    // 3. Tạo staff thuộc đúng cụm rạp và soát vé qua API
    // Lý do: trên `main`, UI `/admin/check-in` chưa được mount (PR #72 đang mở).
    const staff = await createAndPromoteLocalUser({
      request,
      role: 'staff',
      fullName: 'Nhân Viên E2E',
      email: `e2e.staff.${id}@example.test`,
      password: resolveE2ePassword(id),
      cinemaId: cinema.id,
    });
    const staffToken = await apiLogin(request, staff.email, staff.password);
    const staffHeaders = authHeaders(staffToken);

    const firstScan = await request.post('/api/v1/check-ins', {
      headers: staffHeaders,
      data: { ticketCode },
    });
    expect(firstScan.ok(), `Check-in lần 1 lỗi: ${firstScan.status()}`).toBeTruthy();

    // 4. Quét lại lần hai phải bị từ chối 409 TICKET_ALREADY_USED
    const secondScan = await request.post('/api/v1/check-ins', {
      headers: staffHeaders,
      data: { ticketCode },
    });
    expect(secondScan.status()).toBe(409);
    const secondBody = await secondScan.json();
    expect(secondBody.error?.code).toBe('TICKET_ALREADY_USED');

    test.info().annotations.push({
      type: 'missing-ui',
      description: 'Soát vé dùng API POST /api/v1/check-ins do main chưa mount UI /admin/check-in.',
    });

    // 5. Hoàn thành suất: main chưa có API thủ công cho `started`/`completed`
    // (services/api/src/modules/catalog/showtime.service.js:248 chỉ nhận `on_sale` và `cancelled`).
    const completeAttempt = await request.patch(`/api/v1/showtimes/${showtime.id}/status`, {
      headers: managerHeaders,
      data: { status: 'completed' },
    });
    expect(completeAttempt.status()).toBe(422);

    // 6. Vòng đời hiệu lực theo thời gian (KHÔNG sửa cột status; chỉ dịch chuyển starts_at/ends_at của suất test)
    // Mốc 2: sau giờ bắt đầu nhưng trước giờ kết thúc -> started
    const nowMs = Date.now();
    shiftLocalShowtimeTimes({
      showtimeId: showtime.id,
      startsAt: new Date(nowMs - 30 * 60 * 1000),
      endsAt: new Date(nowMs + 60 * 60 * 1000),
    });
    const duringShow = await fetchJson(
      await request.get(`/api/v1/showtimes/${showtime.id}`, { headers: managerHeaders }),
      'GET /showtimes/:id (during show)',
    );
    expect(duringShow.status).toBe('started');

    // Mốc 3: sau giờ kết thúc -> completed
    shiftLocalShowtimeTimes({
      showtimeId: showtime.id,
      startsAt: new Date(nowMs - 150 * 60 * 1000),
      endsAt: new Date(nowMs - 60 * 60 * 1000),
    });
    const afterEnd = await fetchJson(
      await request.get(`/api/v1/showtimes/${showtime.id}`, { headers: managerHeaders }),
      'GET /showtimes/:id (after end)',
    );
    expect(afterEnd.status).toBe('completed');

    test.info().annotations.push({
      type: 'missing-api',
      description:
        'PATCH /api/v1/showtimes/:id/status chỉ nhận on_sale/cancelled; started/completed được kiểm chứng bằng effectiveStatus qua 3 mốc thời gian (chỉ sửa starts_at/ends_at, không sửa cột status).',
    });
  });
});
