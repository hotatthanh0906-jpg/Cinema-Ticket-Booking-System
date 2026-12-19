import knex from 'knex';
import knexfile from '../knexfile.js';

const env = process.env.NODE_ENV || 'development';
export const db = knex(knexfile[env] || knexfile.development);

export async function checkDbHealth() {
  await db.raw('SELECT 1 AS ok');
}
