const GENRE_FIELDS = ['id', 'name'];

export function createGenreRepository(db) {
  return {
    async list({ page, pageSize }) {
      const count = await db('genres').count({ total: '*' }).first();
      const total = Number(count.total);
      const offset = (page - 1) * pageSize;
      if (offset >= total) return { rows: [], total };

      const rows = await db('genres')
        .select(GENRE_FIELDS)
        .orderBy('name')
        .orderBy('id')
        .limit(pageSize)
        .offset(offset);
      return { rows, total };
    },

    async create({ name }) {
      const [genre] = await db('genres').insert({ name }).returning(GENRE_FIELDS);
      return genre;
    },

    async update(id, { name }) {
      const [genre] = await db('genres')
        .where({ id })
        .update({ name, updatedAt: db.fn.now() })
        .returning(GENRE_FIELDS);
      return genre;
    },

    remove(id) {
      return db('genres').where({ id }).del();
    },
  };
}
