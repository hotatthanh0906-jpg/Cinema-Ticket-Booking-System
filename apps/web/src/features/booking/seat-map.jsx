import './seat-map.css';

const TYPE_LABELS = {
  standard: 'thường',
  vip: 'VIP',
  couple: 'đôi',
};

const STATUS_LABELS = {
  available: 'còn trống',
  selected: 'đã chọn',
  held: 'đang được giữ',
  heldByMe: 'đang giữ bởi bạn',
  sold: 'đã bán',
};

const UNAVAILABLE_STATUSES = new Set(['held', 'sold']);

const vndFormatter = new Intl.NumberFormat('vi-VN', {
  style: 'currency',
  currency: 'VND',
});

// TODO: Thay thế bằng lib/format.js (formatVnd) của mảng 1 khi có trên main.
function formatVnd(amount) {
  return vndFormatter.format(amount);
}

function getSeatAriaLabel(seat, displayStatus) {
  const typeLabel = TYPE_LABELS[seat.type] ?? seat.type;
  const statusLabel = STATUS_LABELS[displayStatus] ?? displayStatus;
  return `Ghế ${seat.row}${seat.number}, ${typeLabel}, ${statusLabel}, ${formatVnd(seat.price)}`;
}

/**
 * Hợp đồng lựa chọn: ghế trong `selectedSeatIds` mà đã `held` hoặc `sold` sẽ không tính
 * là đã chọn và bị loại khỏi mảng ở lần gọi `onSelectionChange` kế tiếp; component cha cần
 * đối chiếu lại lựa chọn khi dữ liệu ghế được làm mới (polling).
 */
export function SeatMap({
  rows = [],
  seats = [],
  selectedSeatIds = [],
  onSelectionChange,
  maxSeats = 8,
  onLimitReached,
}) {
  const seatById = new Map();
  const seatsByRow = new Map();
  let totalCols = 1;

  for (const seat of seats) {
    seatById.set(seat.id, seat);
    const colSpan = seat.colSpan ?? 1;
    const endCol = seat.number + colSpan - 1;
    if (endCol > totalCols) {
      totalCols = endCol;
    }

    if (!seatsByRow.has(seat.row)) {
      seatsByRow.set(seat.row, []);
    }
    seatsByRow.get(seat.row).push(seat);
  }

  // Chỉ tính các ghế còn chọn được (available hoặc heldByMe) là đang được chọn
  const activeSelectedIds = selectedSeatIds.filter((id) => {
    const seat = seatById.get(id);
    return seat && !UNAVAILABLE_STATUSES.has(seat.status);
  });
  const activeSelectedSet = new Set(activeSelectedIds);

  function handleSeatClick(seat) {
    if (UNAVAILABLE_STATUSES.has(seat.status)) {
      return;
    }

    if (activeSelectedSet.has(seat.id)) {
      const nextIds = activeSelectedIds.filter((id) => id !== seat.id);
      onSelectionChange?.(nextIds);
      return;
    }

    if (activeSelectedIds.length >= maxSeats) {
      onLimitReached?.(maxSeats);
      return;
    }

    onSelectionChange?.([...activeSelectedIds, seat.id]);
  }

  return (
    <section className="seat-map" aria-label="Sơ đồ ghế phòng chiếu">
      <div className="seat-map__scroll">
        <div className="seat-map__stage">
          <div className="seat-map__screen">Màn hình</div>

          <div className="seat-map__rows">
            {rows.map((rowLabel) => {
              const rowSeats = [...(seatsByRow.get(rowLabel) ?? [])].sort(
                (a, b) => a.number - b.number,
              );

              return (
                <div key={rowLabel} className="seat-map__row">
                  <span className="seat-map__row-label">{rowLabel}</span>
                  <div
                    className="seat-map__grid"
                    style={{ gridTemplateColumns: `repeat(${totalCols}, var(--seat-size))` }}
                  >
                    {rowSeats.map((seat) => {
                      const colSpan = seat.colSpan ?? 1;
                      const isUnavailable = UNAVAILABLE_STATUSES.has(seat.status);
                      const isSelected = !isUnavailable && activeSelectedSet.has(seat.id);
                      const displayStatus = isSelected ? 'selected' : seat.status;

                      return (
                        <button
                          key={seat.id}
                          type="button"
                          className="seat-map__seat"
                          style={{ gridColumn: `${seat.number} / span ${colSpan}` }}
                          data-seat-id={seat.id}
                          data-col-start={seat.number}
                          data-col-span={colSpan}
                          data-type={seat.type}
                          data-status={displayStatus}
                          aria-pressed={isSelected}
                          aria-label={getSeatAriaLabel(seat, displayStatus)}
                          disabled={isUnavailable}
                          onClick={() => handleSeatClick(seat)}
                        >
                          <span>{`${seat.row}${seat.number}`}</span>
                          {seat.status === 'sold' && <span aria-hidden="true">×</span>}
                          {seat.status === 'held' && <span aria-hidden="true">•</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="seat-map__legend" role="group" aria-label="Chú thích sơ đồ ghế">
        <span className="seat-map__legend-item">
          <span className="seat-map__legend-swatch" aria-hidden="true" />
          <span>Còn trống</span>
        </span>
        <span className="seat-map__legend-item">
          <span
            className="seat-map__legend-swatch seat-map__legend-swatch--selected"
            aria-hidden="true"
          >
            ✓
          </span>
          <span>Đã chọn</span>
        </span>
        <span className="seat-map__legend-item">
          <span
            className="seat-map__legend-swatch seat-map__legend-swatch--held"
            aria-hidden="true"
          >
            •
          </span>
          <span>Đang giữ</span>
        </span>
        <span className="seat-map__legend-item">
          <span
            className="seat-map__legend-swatch seat-map__legend-swatch--held-by-me"
            aria-hidden="true"
          />
          <span>Đang giữ bởi bạn</span>
        </span>
        <span className="seat-map__legend-item">
          <span
            className="seat-map__legend-swatch seat-map__legend-swatch--sold"
            aria-hidden="true"
          >
            ×
          </span>
          <span>Đã bán</span>
        </span>
        <span className="seat-map__legend-item">
          <span className="seat-map__legend-swatch" aria-hidden="true" />
          <span>Ghế thường</span>
        </span>
        <span className="seat-map__legend-item">
          <span
            className="seat-map__legend-swatch seat-map__legend-swatch--vip"
            aria-hidden="true"
          />
          <span>Ghế VIP</span>
        </span>
        <span className="seat-map__legend-item">
          <span
            className="seat-map__legend-swatch seat-map__legend-swatch--couple"
            aria-hidden="true"
          />
          <span>Ghế đôi</span>
        </span>
      </div>
    </section>
  );
}
