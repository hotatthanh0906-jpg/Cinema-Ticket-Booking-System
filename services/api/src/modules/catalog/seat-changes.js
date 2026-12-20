// A seat's identity is its (row, number) within the room, not its array index.
const position = (seat) => `${seat.row}:${seat.number}`;

export function planSeatChanges(current, requested) {
  const remaining = new Map(current.map((seat) => [position(seat), seat]));
  const upserts = [];
  const changedIds = [];
  for (const seat of requested) {
    const key = position(seat);
    const existing = remaining.get(key);
    if (existing) {
      remaining.delete(key);
      if (existing.type === seat.type && existing.colSpan === seat.colSpan) continue;
      changedIds.push(existing.id);
    }
    upserts.push(seat);
  }
  const removedIds = Array.from(remaining.values(), (seat) => seat.id);
  return { upserts, changedIds, removedIds };
}
