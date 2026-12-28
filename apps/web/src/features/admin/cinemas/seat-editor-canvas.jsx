import { useId, useMemo, useRef } from 'react';
import { Grid2x2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { buildColumnSlots, buildRowCells } from './seat-editor-model.js';

const SEAT_TYPE_LABEL = {
  standard: 'Ghế thường',
  vip: 'Ghế VIP',
  couple: 'Ghế đôi',
};

function getCellAriaLabel(rowLabel, cell) {
  if (cell.kind === 'aisle') {
    return `Hàng ${rowLabel}, cột ${cell.colNumber}, Lối đi trống`;
  }
  const typeLabel = SEAT_TYPE_LABEL[cell.seat.type] ?? cell.seat.type;
  if (cell.colSpan === 2) {
    return `Hàng ${rowLabel}, cột ${cell.colNumber} đến ${cell.colNumber + 1}, ${typeLabel}`;
  }
  return `Hàng ${rowLabel}, cột ${cell.colNumber}, ${typeLabel}`;
}

function getTemplateColumns(slots) {
  return slots.map((slot) => (slot.kind === 'gap' ? '1.75rem' : 'var(--se-cell)')).join(' ');
}

export function SeatEditorCanvas({
  rows,
  seats,
  gridCols,
  disabled = false,
  onPaintCell,
  onQuickCreateGrid,
}) {
  const gridRef = useRef(null);
  const gradientId = useId();

  const { slots } = useMemo(() => buildColumnSlots(seats, gridCols), [seats, gridCols]);

  const seatsByRow = useMemo(() => {
    const map = new Map();
    for (const rowLabel of rows) {
      map.set(rowLabel, []);
    }
    for (const seat of seats) {
      if (!map.has(seat.row)) {
        map.set(seat.row, []);
      }
      map.get(seat.row).push(seat);
    }
    return map;
  }, [rows, seats]);

  const templateColumns = useMemo(() => getTemplateColumns(slots), [slots]);

  function focusAdjacentCell(event, rowIndex, colNumber) {
    const key = event.key;
    if (
      key !== 'ArrowLeft' &&
      key !== 'ArrowRight' &&
      key !== 'ArrowUp' &&
      key !== 'ArrowDown' &&
      key !== 'Home' &&
      key !== 'End'
    ) {
      return;
    }

    const container = gridRef.current;
    if (!container) return;

    const getRowButtons = (targetRowIdx) =>
      Array.from(container.querySelectorAll(`button[data-row-index="${targetRowIdx}"]`));

    const currentButtons = getRowButtons(rowIndex);
    const currentIndex = currentButtons.indexOf(event.currentTarget);
    if (currentIndex < 0) return;

    let nextButton = null;

    if (key === 'ArrowLeft' && currentIndex > 0) {
      nextButton = currentButtons[currentIndex - 1];
    } else if (key === 'ArrowRight' && currentIndex < currentButtons.length - 1) {
      nextButton = currentButtons[currentIndex + 1];
    } else if (key === 'Home') {
      nextButton = currentButtons[0] ?? null;
    } else if (key === 'End') {
      nextButton = currentButtons[currentButtons.length - 1] ?? null;
    } else if (key === 'ArrowUp' || key === 'ArrowDown') {
      const targetRowIdx = key === 'ArrowUp' ? rowIndex - 1 : rowIndex + 1;
      const neighborButtons = getRowButtons(targetRowIdx);
      if (neighborButtons.length > 0) {
        let best = neighborButtons[0];
        let bestDist = Infinity;
        for (const candidate of neighborButtons) {
          const candidateCol = Number(candidate.dataset.colStart);
          const dist = Math.abs(candidateCol - colNumber);
          if (dist < bestDist) {
            bestDist = dist;
            best = candidate;
          }
        }
        nextButton = best;
      }
    }

    if (nextButton) {
      event.preventDefault();
      nextButton.focus();
    }
  }

  if (rows.length === 0 || slots.length === 0) {
    return (
      <section
        aria-label="Khu vực sơ đồ ghế"
        className="seat-editor__stage-card flex flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-border px-6 py-14 text-center"
      >
        <div className="flex size-12 items-center justify-center rounded-xl border border-border bg-card text-primary shadow-xs">
          <Grid2x2 className="size-6" aria-hidden="true" />
        </div>
        <div className="max-w-md space-y-1.5">
          <h3 className="text-lg font-bold text-foreground">Phòng chiếu chưa có sơ đồ ghế</h3>
          <p className="text-sm text-muted-foreground">
            Nhập số hàng và số cột ở thanh công cụ phía trên, hoặc khởi tạo nhanh lưới mẫu để bắt
            đầu chỉnh sửa ghế thường, VIP, ghế đôi và lối đi.
          </p>
        </div>
        {onQuickCreateGrid ? (
          <Button type="button" onClick={onQuickCreateGrid} disabled={disabled}>
            <Grid2x2 className="size-4" aria-hidden="true" />
            Tạo lưới mẫu 8 × 10
          </Button>
        ) : null}
      </section>
    );
  }

  return (
    <section
      aria-label="Sơ đồ ghế phòng chiếu"
      className="seat-editor__stage-card rounded-2xl border border-border p-3 shadow-xs sm:p-5"
    >
      <div className="seat-editor__canvas-scroll" data-testid="seat-editor-scroll">
        <div className="seat-editor__stage" ref={gridRef}>
          <div className="seat-editor__screen" aria-label="Màn chiếu">
            <svg
              className="seat-editor__screen-arc"
              viewBox="0 0 600 48"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--se-screen-stroke)" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="var(--se-screen-stroke)" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path fill={`url(#${gradientId})`} d="M 18 28 Q 300 -2 582 28 L 560 48 L 40 48 Z" />
              <path className="seat-editor__screen-beam" d="M 18 28 Q 300 -2 582 28" />
            </svg>
            <span className="seat-editor__screen-label">Màn chiếu</span>
          </div>

          <div className="seat-editor__grid-block" role="group" aria-label="Lưới ghế chỉnh sửa">
            <div className="seat-editor__col-header" aria-hidden="true">
              <span className="seat-editor__row-label">Hàng</span>
              <div
                className="seat-editor__row-grid"
                style={{ gridTemplateColumns: templateColumns }}
              >
                {slots.map((slot) =>
                  slot.kind === 'gap' ? (
                    <span
                      key={`col-gap-${slot.from}-${slot.to}`}
                      className="seat-editor__col-num"
                      title={`Bỏ qua cột ${slot.from}–${slot.to}`}
                    >
                      …
                    </span>
                  ) : (
                    <span key={`col-${slot.number}`} className="seat-editor__col-num">
                      {slot.number}
                    </span>
                  ),
                )}
              </div>
            </div>

            {rows.map((rowLabel, rowIndex) => {
              const cells = buildRowCells(seatsByRow.get(rowLabel) ?? [], slots, rowLabel);
              return (
                <div
                  key={rowLabel}
                  className="seat-editor__row"
                  data-row-label={rowLabel}
                  role="group"
                  aria-label={`Hàng ${rowLabel}`}
                >
                  <span className="seat-editor__row-label">{rowLabel}</span>
                  <div
                    className="seat-editor__row-grid"
                    style={{ gridTemplateColumns: templateColumns }}
                  >
                    {cells.map((cell) => {
                      if (cell.kind === 'gap') {
                        return (
                          <span
                            key={cell.key}
                            className="seat-editor__gap-slot"
                            aria-hidden="true"
                            title={`Khoảng cột ${cell.from}–${cell.to}`}
                          >
                            …
                          </span>
                        );
                      }

                      const isAisle = cell.kind === 'aisle';
                      const seatType = isAisle ? 'aisle' : cell.seat.type;
                      const isCouple = seatType === 'couple';
                      const isVip = seatType === 'vip';
                      const seatDisplayNumber =
                        cell.colSpan === 2
                          ? `${cell.colNumber}–${cell.colNumber + 1}`
                          : String(cell.colNumber);

                      return (
                        <button
                          key={cell.key}
                          type="button"
                          className={cn(
                            'seat-editor__cell',
                            isAisle ? 'seat-editor__cell--aisle' : 'seat-editor__cell--seat',
                            isVip && 'seat-editor__cell--vip',
                            isCouple && 'seat-editor__cell--couple',
                          )}
                          style={cell.colSpan === 2 ? { gridColumn: 'span 2' } : undefined}
                          data-row={rowLabel}
                          data-row-index={rowIndex}
                          data-col={cell.colNumber}
                          data-col-start={cell.colNumber}
                          data-col-span={cell.colSpan}
                          data-seat-type={seatType}
                          aria-label={getCellAriaLabel(rowLabel, cell)}
                          disabled={disabled}
                          onClick={() => onPaintCell(rowLabel, cell.colNumber)}
                          onKeyDown={(event) => focusAdjacentCell(event, rowIndex, cell.colNumber)}
                        >
                          {isAisle ? (
                            <span aria-hidden="true">·</span>
                          ) : (
                            <span>{seatDisplayNumber}</span>
                          )}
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

      <p className="mt-2 text-center text-xs text-muted-foreground">
        Chạm hoặc nhấn vào từng ô để áp dụng công cụ đang chọn. Hỗ trợ phím mũi tên và Enter/Space
        để thao tác bằng bàn phím.
      </p>
    </section>
  );
}
