import { passwordSchema } from '@cinema/shared/auth';
import { hashPassword } from '../src/utils/password.js';

const DEMO_USERS = [
  { email: 'admin@cinema.test', fullName: 'Quản trị viên', role: 'admin' },
  {
    email: 'manager.hcm@cinema.test',
    fullName: 'Quản lý TP.HCM',
    role: 'manager',
    cinemaName: 'Cinema Quận 1',
  },
  {
    email: 'staff.hcm@cinema.test',
    fullName: 'Nhân viên TP.HCM',
    role: 'staff',
    cinemaName: 'Cinema Quận 1',
  },
  {
    email: 'manager.hn@cinema.test',
    fullName: 'Quản lý Hà Nội',
    role: 'manager',
    cinemaName: 'Cinema Cầu Giấy',
  },
  {
    email: 'staff.hn@cinema.test',
    fullName: 'Nhân viên Hà Nội',
    role: 'staff',
    cinemaName: 'Cinema Cầu Giấy',
  },
  { email: 'an@example.test', fullName: 'Nguyễn Văn An', role: 'customer' },
  { email: 'binh@example.test', fullName: 'Trần Văn Bình', role: 'customer' },
];

export async function seed(knex) {
  const password = passwordSchema.safeParse(process.env.SEED_DEMO_PASSWORD);
  if (!password.success) {
    // Report the setting name only; configuration errors must not expose its value.
    throw new Error('SEED_DEMO_PASSWORD phải hợp lệ theo quy tắc mật khẩu đăng ký.');
  }

  await knex.transaction(async (trx) => {
    const existing = await trx('users')
      .select('email')
      .whereIn(
        'email',
        DEMO_USERS.map(({ email }) => email),
      );
    // PostgreSQL citext matches existing emails regardless of their letter case.
    const existingEmails = new Set(existing.map(({ email }) => email.toLowerCase()));
    const missing = DEMO_USERS.filter(({ email }) => !existingEmails.has(email));
    if (missing.length === 0) return;

    const cinemaNames = [...new Set(missing.map(({ cinemaName }) => cinemaName).filter(Boolean))];
    const cinemas = await trx('cinemas').select('id', 'name').whereIn('name', cinemaNames);
    const cinemaIds = new Map(cinemas.map(({ id, name }) => [name, id]));
    if (cinemaNames.some((name) => !cinemaIds.has(name))) {
      throw new Error('Thiếu cụm rạp mẫu. Chạy seed 01_catalog.js trước 02_users.js.');
    }

    const passwordHash = await hashPassword(password.data);
    const emailVerifiedAt = new Date();
    await trx('users')
      .insert(
        missing.map(({ email, fullName, role, cinemaName }) => ({
          email,
          fullName,
          role,
          cinemaId: cinemaName ? cinemaIds.get(cinemaName) : null,
          passwordHash,
          status: 'active',
          emailVerifiedAt,
        })),
      )
      // A concurrent seed may have inserted the same email since the SELECT.
      // Never merge: existing passwords, profiles, locks and timestamps stay intact.
      .onConflict('email')
      .ignore();
  });
}
