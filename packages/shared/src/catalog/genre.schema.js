import { z } from 'zod';

export const genreIdSchema = z.uuid({ error: 'Mã thể loại phải là UUID hợp lệ.' }).toLowerCase();

export const createGenreSchema = z.strictObject(
  {
    name: z
      .string({ error: 'Cần nhập tên thể loại.' })
      .trim()
      .min(1, 'Tên thể loại không được để trống.'),
  },
  { error: 'Dữ liệu thể loại không hợp lệ.' },
);

// The only editable field is name, so an empty PATCH is invalid too.
export const updateGenreSchema = createGenreSchema;
export const genreSchema = createGenreSchema.extend({ id: genreIdSchema });
