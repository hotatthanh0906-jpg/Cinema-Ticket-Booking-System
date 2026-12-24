const CINEMA_FIELDS = ['id', 'name', 'address', 'city', 'phone'];

export function createCinemaRepository(db) {
  return {
    async list({ page, pageSize, sort = 'name:asc' }) {
      const [field, direction] = sort.split(':');
      const column = field === 'city' ? 'city' : 'name';
      const offset = (page - 1) * pageSize;
      const count = await db('cinemas').count({ total: '*' }).first();
      const total = Number(count.total);
      if (offset >= total) return { rows: [], total };

      // Cities can repeat, so a stable second key keeps page boundaries deterministic.
      const rows = await db('cinemas')
        .select(CINEMA_FIELDS)
        .orderBy(column, direction === 'desc' ? 'desc' : 'asc')
        .orderBy('id')
        .limit(pageSize)
        .offset(offset);
      return { rows, total };
    },

    findById(id) {
      return db('cinemas')
        .where({ id })
        .first(...CINEMA_FIELDS);
    },

    async create(values) {
      const [cinema] = await db('cinemas').insert(values).returning(CINEMA_FIELDS);
      return cinema;
    },

    async update(id, changes) {
      const [cinema] = await db('cinemas')
        .where({ id })
        .update({ ...changes, updatedAt: db.fn.now() })
        .returning(CINEMA_FIELDS);
      return cinema;
    },

    remove(id) {
      return db('cinemas').where({ id }).del();
    },
  };
}
