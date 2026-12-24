/**
 * Reads one page and the total number of matches in ONE SQL statement.
 *
 * Two separate SELECTs (count, then page) can see different data under READ COMMITTED when
 * a row changes in between, so `total` would disagree with `rows`. Here the count subquery
 * is LEFT JOINed to the page subquery, so both are evaluated against the same snapshot.
 * The count side always yields exactly one row, so `total` survives an empty page.
 *
 * @param {import('knex').Knex} db Plain Knex instance or a transaction.
 * @param {object} options
 * @param {import('knex').Knex.QueryBuilder} options.filtered Query with every filter applied.
 * @param {import('knex').Knex.QueryBuilder} options.pageQuery Selected, ordered, limited page.
 * @param {Array<[string, 'asc'|'desc', ('first'|'last')?]>} options.order Allowlisted ordering
 *   on columns projected by `pageQuery` (SQL does not keep subquery order after a join).
 * @returns {Promise<{ rows: object[], total: number }>}
 */
export async function selectPageWithTotal(db, { filtered, pageQuery, order }) {
  const counted = filtered.clone().clearSelect().clearOrder().count({ total: '*' });
  const query = db
    .from(counted.as('c'))
    .leftJoin(pageQuery.as('p'), (join) => join.on(db.raw('true')))
    .select('c.total', 'p.*');
  for (const [column, direction, nulls] of order) query.orderBy(column, direction, nulls);

  const result = await query;
  const total = Number(result[0].total);
  // An empty page still returns one row, whose page columns are all NULL (id is never NULL).
  const rows = result
    .filter((row) => row.id !== null)
    .map((row) => {
      const copy = { ...row };
      delete copy.total; // internal field, not part of the DTO
      return copy;
    });
  return { rows, total };
}
