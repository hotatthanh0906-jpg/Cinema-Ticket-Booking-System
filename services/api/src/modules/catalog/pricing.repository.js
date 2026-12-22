import { db } from '../../db.js';

export function findPriceRules({ cinemaId, format, dayType }) {
  return db('price_rules')
    .select({ cinemaId: 'cinema_id', seatType: 'seat_type' }, 'price')
    .where({ format, day_type: dayType })
    .andWhere((scope) => scope.where('cinema_id', cinemaId).orWhereNull('cinema_id'));
}
