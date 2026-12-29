import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { expect } from '@playwright/test';

export const BASE_URL = process.env.E2E_BASE_URL || 'http://localhost:8080';
export const MAILPIT_API = `${process.env.E2E_MAILPIT_URL || 'http://localhost:8025'}/api/v1`;
export const POSTGRES_CONTAINER = process.env.E2E_POSTGRES_CONTAINER || 'cinema_postgres';
export const POSTGRES_USER = process.env.POSTGRES_USER || 'cinema_admin';
export const POSTGRES_DB = process.env.POSTGRES_DB || 'cinema_core';

export function isLocalBaseUrl(rawUrl = BASE_URL) {
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '::1'
    );
  } catch {
    return false;
  }
}

export function resolveE2ePassword(uniqueId) {
  return (
    process.env.E2E_DEMO_PASSWORD ||
    `E2e!${uniqueId}-${crypto.randomBytes(8).toString('base64url')}`
  );
}

/**
 * Tạo user qua API register rồi kích hoạt / gán role trực tiếp trên Postgres local
 * (tạm thời khi repo chưa có seed `services/api/seeds/02_users.js`).
 * Từ chối chạy nếu E2E_BASE_URL không phải localhost/127.0.0.1.
 */
export async function createAndPromoteLocalUser({
  request,
  role,
  fullName,
  email,
  password,
  cinemaId = null,
}) {
  if (!isLocalBaseUrl()) {
    throw new Error(
      `Từ chối tạo/nâng quyền user trực tiếp trong DB khi E2E_BASE_URL không phải local: ${BASE_URL}`,
    );
  }

  const regRes = await request.post('/api/v1/auth/register', {
    data: { fullName, email, password },
  });
  expect(regRes.ok(), `Register ${role} failed: ${regRes.status()}`).toBeTruthy();

  const safeRole = String(role).replace(/[^a-z_]/g, '');
  if (!['customer', 'staff', 'manager', 'admin'].includes(safeRole)) {
    throw new Error(`Role không hợp lệ: ${role}`);
  }

  const safeEmail = email.replaceAll("'", "''");
  const cinemaSql = cinemaId ? `'${String(cinemaId).replace(/[^0-9a-fA-F-]/g, '')}'` : 'NULL';
  const sql = `UPDATE users SET role = '${safeRole}', status = 'active', email_verified_at = NOW(), cinema_id = ${cinemaSql} WHERE email = '${safeEmail}';`;

  execFileSync(
    'docker',
    [
      'exec',
      '-i',
      POSTGRES_CONTAINER,
      'psql',
      '-U',
      POSTGRES_USER,
      '-d',
      POSTGRES_DB,
      '-v',
      'ON_ERROR_STOP=1',
    ],
    { input: `${sql}\n`, stdio: ['pipe', 'pipe', 'pipe'] },
  );

  return { email, password, role: safeRole, cinemaId };
}

export async function apiLogin(request, email, password) {
  const res = await request.post('/api/v1/auth/login', {
    data: { email, password },
  });
  expect(res.ok(), `Login failed (${res.status()}) for ${email}`).toBeTruthy();
  const body = await res.json();
  return body.data.accessToken;
}

export function authHeaders(token) {
  return { Authorization: `Bearer ${token}` };
}

/**
 * Định dạng Date thành giá trị `datetime-local` theo múi giờ Asia/Ho_Chi_Minh (UTC+7).
 */
export function toVnDateTimeLocalInput(date) {
  const vnMs = date.getTime() + 7 * 60 * 60 * 1000;
  const shifted = new Date(vnMs);
  return shifted.toISOString().slice(0, 16);
}

/**
 * Dịch chuyển mốc thời gian (`starts_at`, `ends_at`, `blocked_until`) của MỘT suất chiếu
 * do test E2E tự tạo trên Postgres local để kiểm chứng vòng đời `effectiveStatus`
 * (`on_sale` -> `started` -> `completed`). KHÔNG sửa cột `status`.
 * Từ chối chạy nếu E2E_BASE_URL không phải localhost/127.0.0.1/::1.
 */
export function shiftLocalShowtimeTimes({ showtimeId, startsAt, endsAt }) {
  if (!isLocalBaseUrl()) {
    throw new Error(`Từ chối sửa mốc thời gian DB khi E2E_BASE_URL không phải local: ${BASE_URL}`);
  }

  const safeId = String(showtimeId);
  if (!/^[0-9a-fA-F-]{36}$/.test(safeId)) {
    throw new Error(`showtimeId không hợp lệ: ${showtimeId}`);
  }

  const startsIso = new Date(startsAt).toISOString();
  const endsIso = new Date(endsAt).toISOString();
  const blockedIso = new Date(new Date(endsAt).getTime() + 15 * 60 * 1000).toISOString();
  const sql = `UPDATE showtimes SET starts_at = '${startsIso}', ends_at = '${endsIso}', blocked_until = '${blockedIso}' WHERE id = '${safeId}';`;

  execFileSync(
    'docker',
    [
      'exec',
      '-i',
      POSTGRES_CONTAINER,
      'psql',
      '-U',
      POSTGRES_USER,
      '-d',
      POSTGRES_DB,
      '-v',
      'ON_ERROR_STOP=1',
    ],
    { input: `${sql}\n`, stdio: ['pipe', 'pipe', 'pipe'] },
  );
}

/**
 * Định dạng Date thành chuỗi `YYYY-MM-DD` theo múi giờ Asia/Ho_Chi_Minh.
 */
export function toVnDateInput(date) {
  return toVnDateTimeLocalInput(date).slice(0, 10);
}
