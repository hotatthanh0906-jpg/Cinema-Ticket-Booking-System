import { useId } from 'react';
import { Armchair, Check, Crown, Eraser, Grid2x2, Heart, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { MAX_GRID_COLS, MAX_GRID_ROWS, MIN_GRID_COLS, MIN_GRID_ROWS } from './seat-editor-model.js';

const TOOL_ITEMS = [
  {
    id: 'standard',
    label: 'Thường',
    hint: '1 ô',
    icon: Armchair,
    swatchClass: '',
    countKey: 'standard',
  },
  {
    id: 'vip',
    label: 'VIP',
    hint: '1 ô',
    icon: Crown,
    swatchClass: 'seat-editor__tool-swatch--vip',
    countKey: 'vip',
  },
  {
    id: 'couple',
    label: 'Đôi',
    hint: '2 ô',
    icon: Heart,
    swatchClass: 'seat-editor__tool-swatch--couple',
    countKey: 'couple',
  },
  {
    id: 'aisle',
    label: 'Lối đi',
    hint: 'Xóa ghế',
    icon: Eraser,
    swatchClass: 'seat-editor__tool-swatch--aisle',
    countKey: null,
  },
];

export function SeatEditorToolbar({
  activeTool,
  onSelectTool,
  counts,
  rowsInput,
  colsInput,
  onRowsInputChange,
  onColsInputChange,
  gridError,
  hasExistingSeats,
  disabled = false,
  onApplyGrid,
  onRecreateGrid,
}) {
  const rowsId = useId();
  const colsId = useId();

  function handleGridSubmit(event) {
    event.preventDefault();
    onApplyGrid();
  }

  return (
    <section
      aria-label="Công cụ và kích thước sơ đồ ghế"
      className="grid gap-4 rounded-2xl border border-border bg-card p-4 shadow-xs lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start"
    >
      <div className="min-w-0 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            Công cụ vẽ ghế
          </span>
          <span
            data-testid="seat-total-count"
            className="inline-flex items-center rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs font-semibold text-foreground"
          >
            Tổng: {counts.total} ghế
          </span>
        </div>

        <div
          role="group"
          aria-label="Chọn loại ghế để vẽ"
          className="grid grid-cols-2 gap-2 sm:grid-cols-4"
        >
          {TOOL_ITEMS.map((tool) => {
            const Icon = tool.icon;
            const isSelected = activeTool === tool.id;
            const countValue = tool.countKey ? counts[tool.countKey] : null;

            return (
              <button
                key={tool.id}
                type="button"
                aria-pressed={isSelected}
                data-tool={tool.id}
                disabled={disabled}
                onClick={() => onSelectTool(tool.id)}
                className={cn(
                  'group relative flex min-h-12 items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-all outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50',
                  isSelected
                    ? 'border-primary bg-primary/12 text-foreground shadow-xs ring-2 ring-primary/30 dark:bg-primary/15'
                    : 'border-border bg-background/60 text-foreground hover:border-foreground/30 hover:bg-muted/70',
                )}
              >
                <span
                  className={cn('seat-editor__tool-swatch', tool.swatchClass)}
                  aria-hidden="true"
                >
                  <Icon className="size-3.5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-sm font-semibold leading-tight">
                    <span>{tool.label}</span>
                    {isSelected ? (
                      <Check className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                    ) : null}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {countValue !== null ? `${countValue} ghế · ${tool.hint}` : tool.hint}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <form
        onSubmit={handleGridSubmit}
        noValidate
        aria-label="Thiết lập kích thước lưới ghế"
        className="space-y-2 border-t border-border pt-3 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-4"
      >
        <span className="block text-xs font-semibold tracking-wider text-muted-foreground uppercase">
          Kích thước lưới
        </span>

        <div className="flex flex-wrap items-end gap-2">
          <div className="flex flex-col gap-1">
            <label htmlFor={rowsId} className="text-xs font-medium text-muted-foreground">
              Số hàng ({MIN_GRID_ROWS}–{MAX_GRID_ROWS})
            </label>
            <input
              id={rowsId}
              type="number"
              inputMode="numeric"
              min={MIN_GRID_ROWS}
              max={MAX_GRID_ROWS}
              value={rowsInput}
              disabled={disabled}
              onChange={(event) => onRowsInputChange(event.target.value)}
              className="h-9 w-20 rounded-lg border border-input bg-background px-2.5 text-sm font-medium text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor={colsId} className="text-xs font-medium text-muted-foreground">
              Số cột ({MIN_GRID_COLS}–{MAX_GRID_COLS})
            </label>
            <input
              id={colsId}
              type="number"
              inputMode="numeric"
              min={MIN_GRID_COLS}
              max={MAX_GRID_COLS}
              value={colsInput}
              disabled={disabled}
              onChange={(event) => onColsInputChange(event.target.value)}
              className="h-9 w-20 rounded-lg border border-input bg-background px-2.5 text-sm font-medium text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
            />
          </div>

          <Button type="submit" variant="secondary" size="lg" disabled={disabled}>
            <Grid2x2 className="size-4" aria-hidden="true" />
            {hasExistingSeats ? 'Áp dụng lưới' : 'Tạo lưới'}
          </Button>

          {hasExistingSeats ? (
            <Button
              type="button"
              variant="outline"
              size="lg"
              disabled={disabled}
              onClick={onRecreateGrid}
              title="Tạo lại toàn bộ lưới ghế thường mới theo kích thước đã nhập"
            >
              <RefreshCw className="size-4" aria-hidden="true" />
              Tạo mới
            </Button>
          ) : null}
        </div>

        {gridError ? (
          <p role="alert" className="text-xs font-medium text-destructive">
            {gridError}
          </p>
        ) : null}
      </form>
    </section>
  );
}
