import { expect, test } from '@playwright/test';

const MAILPIT_API = `${process.env.E2E_MAILPIT_URL || 'http://localhost:8025'}/api/v1`;
const MIN_SHOWTIME_LEAD_MS = 4.5 * 60 * 60 * 1000;

async function findShowtimeWithTwoAdjacentSeats(request) {
  const showtimesRes = await request.get('/api/v1/showtimes?pageSize=100');
  expect(showtimesRes.ok()).toBeTruthy();
  const showtimesBody = await showtimesRes.json();
  const minStartMs = Date.now() + MIN_SHOWTIME_LEAD_MS;

  const candidates = (showtimesBody.data ?? []).filter(
    (s) => s.status === 'on_sale' && Date.parse(s.startsAt) > minStartMs,
  );

  for (const showtime of candidates) {
    const seatsRes = await request.get(`/api/v1/showtimes/${showtime.id}/seats`);
    if (!seatsRes.ok()) continue;
    const seatsBody = await seatsRes.json();
    const seats = Array.isArray(seatsBody.data?.seats)
      ? seatsBody.data.seats
      : Array.isArray(seatsBody.data)
        ? seatsBody.data
        : [];

    const byRow = new Map();
    for (const seat of seats) {
      if (seat.status === 'available' && seat.type !== 'couple') {
        if (!byRow.has(seat.row)) byRow.set(seat.row, []);
        byRow.get(seat.row).push(seat);
      }
    }

    for (const rowSeats of byRow.values()) {
      rowSeats.sort((a, b) => a.number - b.number);
      for (let i = 0; i < rowSeats.length - 1; i += 1) {
        if (rowSeats[i + 1].number === rowSeats[i].number + 1) {
          return { showtime, seatPair: [rowSeats[i], rowSeats[i + 1]] };
        }
      }
    }
  }

  throw new Error('Không tìm thấy suất chiếu on_sale (> 4.5h) còn 2 ghế trống liền kề.');
}

async function waitForVerifyToken(request, email) {
  let token = null;
  await expect
    .poll(
      async () => {
        const listRes = await request.get(`${MAILPIT_API}/messages?limit=50`);
        if (!listRes.ok()) return null;
        const listBody = await listRes.json();
        const hit = (listBody.messages ?? []).find((msg) =>
          (msg.To ?? []).some((recipient) => recipient.Address === email),
        );
        if (!hit) return null;
        const detailRes = await request.get(`${MAILPIT_API}/message/${hit.ID}`);
        if (!detailRes.ok()) return null;
        const detail = await detailRes.json();
        const content = `${detail.Text ?? ''}\n${detail.HTML ?? ''}`;
        const match = content.match(/[?&]token=([A-Za-z0-9._~-]+)/);
        token = match ? match[1] : null;
        return token;
      },
      {
        message: `Đợi email xác thực gửi tới ${email} trong Mailpit`,
        timeout: 20_000,
      },
    )
    .toBeTruthy();

  return token;
}

test.describe('E2E đặt vé trên Docker Compose (7.4)', () => {
  test('guest: chọn suất, ghế, combo, thanh toán, thấy vé QR, tra cứu và hủy', async ({
    page,
    request,
  }) => {
    const { showtime, seatPair } = await findShowtimeWithTwoAdjacentSeats(request);
    const guestEmail = `e2e.guest.${Date.now()}@example.test`;

    // 1. Chọn ghế
    await page.goto(`/showtimes/${showtime.id}/seats`);
    for (const seat of seatPair) {
      await page.locator(`button[data-seat-id="${seat.id}"]`).click();
    }
    await page.getByRole('button', { name: 'Giữ ghế và tiếp tục' }).click();
    await page.waitForURL(/\/checkout$/);

    // 2. Chọn combo + nhập thông tin liên hệ (+84)
    const increaseComboBtn = page.getByRole('button', { name: /^Tăng / }).first();
    await expect(increaseComboBtn).toBeVisible();
    await increaseComboBtn.click();

    await page.getByLabel('Họ và tên').fill('Khách E2E');
    await page.getByLabel('Email nhận vé').fill(guestEmail);
    await page.getByLabel('Số điện thoại').fill('+84901234567');
    const bookingResponsePromise = page.waitForResponse(
      (res) => res.url().endsWith('/api/v1/bookings') && res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Đặt chỗ và thanh toán' }).click();
    const bookingResponse = await bookingResponsePromise;
    expect(bookingResponse.ok()).toBeTruthy();
    const bookingCode = (await bookingResponse.json()).data.code;

    // 3. Thanh toán giả lập và xem vé QR
    await page.waitForURL(/\/payment\/[0-9a-f-]+/i);

    await page.getByRole('button', { name: 'Thanh toán giả lập (Thành công)' }).click();
    await expect(page.getByText(/Thanh toán thành công!/i)).toBeVisible();
    await expect(page.getByText(/Vé điện tử của bạn \(2 vé\)/i)).toBeVisible();

    // 4. Tra cứu vé bằng mã + email
    await page.getByRole('link', { name: 'Tra cứu vé bằng mã' }).click();
    await page.waitForURL(/\/lookup$/);

    await page.getByLabel(/Mã đặt chỗ/i).fill(bookingCode);
    await page.getByLabel(/Email/i).fill(guestEmail);
    await page.getByRole('button', { name: 'Tra cứu vé' }).click();
    await expect(page.getByText(bookingCode)).toBeVisible();
    await expect(page.getByText(/Mã vé điện tử \(2 vé\)/i)).toBeVisible();

    // 5. Hủy vé
    await page.getByRole('button', { name: 'Hủy vé' }).click();
    await page.getByRole('button', { name: 'Xác nhận hủy' }).click();
    await expect(page.getByText('Đã hủy', { exact: true })).toBeVisible();
  });

  test('customer: đăng ký, xác thực qua Mailpit, đăng nhập, đặt vé và thấy trong lịch sử', async ({
    page,
    request,
  }) => {
    const uniqueId = `${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const email = `e2e.customer.${uniqueId}@example.test`;
    const password = `E2ePass!${uniqueId}`;

    // 1. Đăng ký tài khoản
    await page.goto('/register');
    await page.getByLabel('Họ và tên').fill('Khách Hàng E2E');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Mật khẩu').fill(password);
    await page.getByRole('button', { name: 'Đăng ký' }).click();
    await expect(page.getByText(/Đăng ký thành công/i)).toBeVisible();

    // 2. Xác thực email từ Mailpit
    const token = await waitForVerifyToken(request, email);
    await page.goto(`/verify-email?token=${encodeURIComponent(token)}`);
    await page.getByRole('button', { name: 'Xác thực email' }).click();
    await expect(page.getByText(/xác thực thành công|đã được xác thực/i)).toBeVisible();

    // 3. Đăng nhập
    await page.goto('/login');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Mật khẩu').fill(password);
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await page.waitForURL((url) => !url.pathname.endsWith('/login'));

    // 4. Đặt vé
    const { showtime, seatPair } = await findShowtimeWithTwoAdjacentSeats(request);
    await page.goto(`/showtimes/${showtime.id}/seats`);
    for (const seat of seatPair) {
      await page.locator(`button[data-seat-id="${seat.id}"]`).click();
    }
    await page.getByRole('button', { name: 'Giữ ghế và tiếp tục' }).click();
    await page.waitForURL(/\/checkout$/);

    await page.getByLabel('Họ và tên').fill('Khách Hàng E2E');
    await page.getByLabel('Email nhận vé').fill(email);
    await page.getByLabel('Số điện thoại').fill('0901234568');
    await page.getByRole('button', { name: 'Đặt chỗ và thanh toán' }).click();

    await page.waitForURL(/\/payment\/[0-9a-f-]+/i);
    await page.getByRole('button', { name: 'Thanh toán giả lập (Thành công)' }).click();
    await expect(page.getByText(/Thanh toán thành công!/i)).toBeVisible();
    await expect(page.getByText(/Vé điện tử của bạn \(2 vé\)/i)).toBeVisible();

    // 5. Xem trong lịch sử đặt chỗ của mình
    await page.goto('/me/bookings');
    await expect(page.getByRole('heading', { name: 'Lịch sử đặt vé' })).toBeVisible();
    await expect(page.getByText('Đã xác nhận')).toBeVisible();
  });
});
