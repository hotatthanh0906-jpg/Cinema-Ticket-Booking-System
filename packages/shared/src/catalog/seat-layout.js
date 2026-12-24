// A seat starts at its one-based column. Check every occupied column, regardless of input order.
export function validateSeatLayout(seats) {
  const issues = [];
  const occupied = new Set();

  for (const [index, seat] of seats.entries()) {
    const expectedSpan = seat.type === 'couple' ? 2 : 1;
    let overlaps = false;
    for (let offset = 0; offset < expectedSpan; offset++) {
      const column = `${seat.row}:${seat.number + offset}`;
      if (occupied.has(column)) overlaps = true;
      occupied.add(column);
    }
    if (overlaps) {
      issues.push({
        path: [index, 'number'],
        message: 'Ghế chồng lên vị trí của ghế khác trong cùng hàng.',
      });
    }

    if (seat.colSpan !== expectedSpan) {
      issues.push({
        path: [index, 'colSpan'],
        message: `Loại ghế này phải chiếm ${expectedSpan} ô.`,
      });
    }
  }
  return issues;
}
