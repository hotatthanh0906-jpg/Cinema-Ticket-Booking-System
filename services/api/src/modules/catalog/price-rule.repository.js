const FIELDS = ['id', 'cinema_id', 'format', 'seat_type', 'day_type', 'price'];
const SORT_COLUMNS = {
  price: 'price',
  format: 'format',
  seatType: 'seat_type',
  dayType: 'day_type',
};
const DEFAULT_ORDER = ['format', 'seat_type', 'day_type'];
// Friday (5) to Sunday (7) in Vietnam time is a weekend, matching getPriceMap.
const IS_WEEKEND_SQL = "EXTRACT(ISODOW FROM s.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh') >= 5";

// Runs inside the guarded transaction, so every query sees the rule change already applied.
// Shows a price change can affect: future, same format and Vietnam day type, in the old scope.
function affectedShows(trx, old, statuses) {
  const shows = trx('showtimes as s')
    .join('rooms as r', 'r.id', 's.room_id')
    .whereIn('s.status', statuses)
    // clock_timestamp() is the real time; now() would be frozen at transaction start.
    .whereRaw('s.starts_at > clock_timestamp()')
    .andWhere('s.format', old.format)
    .whereRaw(`(${IS_WEEKEND_SQL}) = ?`, [old.dayType === 'weekend']);
  // A local rule only affects its cinema; a default rule affects every cinema without an override.
  if (old.cinemaId) shows.andWhere('r.cinema_id', old.cinemaId);
  return shows;
}

function guardedTransaction(trx) {
  return {
    async update(id, changes) {
      const [rule] = await trx('price_rules')
        .where({ id })
        .update({ ...changes, updatedAt: trx.fn.now() })
        .returning(FIELDS);
      return rule;
    },

    remove(id) {
      return trx('price_rules').where({ id }).del();
    },

    // True when a future on_sale showtime that used the old key lost that seat price.
    async hasUncovered(old) {
      // Row locks first, in id order: an opener (2.4 locks the show FOR UPDATE, then reads prices)
      // either holds its row, so NOWAIT fails fast with 55P03, or waits for our commit and reads
      // the new prices. Draft rows are locked too because they are the ones about to open. Only
      // rows of the old scope are locked, so unrelated cinemas are never blocked.
      await affectedShows(trx, old, ['on_sale', 'draft'])
        .select('s.id')
        .orderBy('s.id')
        .forUpdate('s')
        .noWait();

      const covering = trx('price_rules as p')
        .select(trx.raw('1'))
        .whereColumn('p.format', 's.format')
        .andWhere('p.seat_type', old.seatType)
        .andWhere('p.day_type', old.dayType)
        .andWhere('p.price', '>', 0)
        .andWhere((scope) =>
          scope.whereNull('p.cinema_id').orWhereColumn('p.cinema_id', 'r.cinema_id'),
        );

      // A separate statement: under READ COMMITTED it takes its snapshot after the locks are held,
      // so it sees rule changes committed by a concurrent removal that held the same rows.
      const uncovered = await affectedShows(trx, old, ['on_sale'])
        .whereNotExists(covering)
        .first('s.id');
      return Boolean(uncovered);
    },
  };
}

export function createPriceRuleRepository(db) {
  return {
    async list({ page, pageSize, sort }, scope) {
      const rules = db('price_rules');
      // Managers see their cinema's rules plus the shared defaults; admins (null) see all.
      if (scope !== null) {
        rules.andWhere((query) => query.where('cinema_id', scope).orWhereNull('cinema_id'));
      }
      const count = await rules.clone().count({ total: '*' }).first();
      const total = Number(count.total);
      const offset = (page - 1) * pageSize;
      if (offset >= total) return { rows: [], total };

      const [field, direction] = (sort ?? '').split(':');
      const query = rules.select(FIELDS);
      if (SORT_COLUMNS[field]) {
        query.orderBy(SORT_COLUMNS[field], direction === 'desc' ? 'desc' : 'asc');
      } else {
        for (const column of DEFAULT_ORDER) query.orderBy(column);
      }
      const rows = await query.orderBy('id').limit(pageSize).offset(offset);
      return { rows, total };
    },

    async create(values) {
      const [rule] = await db('price_rules').insert(values).returning(FIELDS);
      return rule;
    },

    // Price-only edits cannot remove coverage, so they need neither a transaction nor locks.
    async update(id, changes) {
      const [rule] = await db('price_rules')
        .where({ id })
        .update({ ...changes, updatedAt: db.fn.now() })
        .returning(FIELDS);
      return rule;
    },

    // Only the target rule row is locked here. Show rows are locked lazily by hasUncovered, and only
    // when the key really moves or the rule is deleted, so a missing id, a price-only change or a
    // same-key rewrite never touches showtimes. There are no table locks.
    withGuard(id, operation) {
      return db.transaction(async (trx) => {
        const rule = await trx('price_rules')
          .where({ id })
          .forUpdate()
          .first(...FIELDS);
        if (!rule) return null;
        return operation(rule, guardedTransaction(trx));
      });
    },
  };
}
