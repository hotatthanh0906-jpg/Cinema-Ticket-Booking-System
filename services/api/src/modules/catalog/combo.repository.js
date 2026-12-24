const FIELDS = ['id', 'name', 'description', 'price', 'image_url', 'is_active'];
const SORT_COLUMNS = { name: 'name', price: 'price' };

export function createComboRepository(db) {
  return {
    async list({ page, pageSize, sort = 'name:asc' }) {
      // The public menu never shows disabled combos.
      const combos = db('combos').where('is_active', true);
      const count = await combos.clone().count({ total: '*' }).first();
      const total = Number(count.total);
      const offset = (page - 1) * pageSize;
      if (offset >= total) return { rows: [], total };

      const [field, direction] = sort.split(':');
      const rows = await combos
        .select(FIELDS)
        .orderBy(SORT_COLUMNS[field] ?? 'name', direction === 'desc' ? 'desc' : 'asc')
        .orderBy('id')
        .limit(pageSize)
        .offset(offset);
      return { rows, total };
    },

    async create(values) {
      const [combo] = await db('combos').insert(values).returning(FIELDS);
      return combo;
    },

    async update(id, changes) {
      const [combo] = await db('combos')
        .where({ id })
        .update({ ...changes, updatedAt: db.fn.now() })
        .returning(FIELDS);
      return combo;
    },

    remove(id) {
      return db('combos').where({ id }).del();
    },
  };
}
