import { useId } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  DEFAULT_PAGE,
  DEFAULT_PAGE_SIZE,
  PAGE_SIZE_OPTIONS,
  formatCount,
  getPaginationItems,
} from './table-query.js';

export function DataTableFooter({ meta, table, loading = false, error = false, rowCount = 0 }) {
  const pageSizeId = useId();
  const isUnavailable = Boolean(loading) || Boolean(error);

  const pageSize = table.query?.pageSize ?? meta?.pageSize ?? DEFAULT_PAGE_SIZE;
  const effectivePageSize =
    Number.isSafeInteger(meta?.pageSize) && meta.pageSize >= 1 ? meta.pageSize : pageSize;
  const currentPage =
    Number.isSafeInteger(meta?.page) && meta.page >= 1
      ? meta.page
      : (table.query?.page ?? DEFAULT_PAGE);
  const total = Number.isSafeInteger(meta?.total) && meta.total >= 0 ? meta.total : rowCount;
  const totalPages =
    Number.isSafeInteger(meta?.totalPages) && meta.totalPages >= 0
      ? meta.totalPages
      : total > 0
        ? Math.ceil(total / effectivePageSize)
        : 0;

  const pageItems = getPaginationItems(currentPage, totalPages);
  const sizeOptions = PAGE_SIZE_OPTIONS.includes(pageSize)
    ? PAGE_SIZE_OPTIONS
    : [...PAGE_SIZE_OPTIONS, pageSize].sort((left, right) => left - right);

  const canGoPrev = !isUnavailable && currentPage > 1;
  const canGoNext = !isUnavailable && totalPages > 0 && currentPage < totalPages;

  let rangeText = 'Hiển thị 0 kết quả';

  if (total > 0) {
    const start = (currentPage - 1) * effectivePageSize + 1;

    if (start > total) {
      rangeText = `Hiển thị 0 trên ${formatCount(total)} kết quả`;
    } else {
      const end = Math.min(currentPage * effectivePageSize, total);
      rangeText = `Hiển thị ${formatCount(start)}–${formatCount(end)} trên ${formatCount(total)} kết quả`;
    }
  }

  function handlePrev() {
    if (!canGoPrev) {
      return;
    }

    const previousPage = totalPages > 0 ? Math.min(currentPage - 1, totalPages) : currentPage - 1;
    table.setPage(Math.max(previousPage, 1));
  }

  function handleNext() {
    if (!canGoNext) {
      return;
    }

    table.setPage(currentPage + 1);
  }

  function handlePageClick(pageNumber) {
    if (isUnavailable || pageNumber === currentPage) {
      return;
    }

    table.setPage(pageNumber);
  }

  function handlePageSizeChange(event) {
    if (isUnavailable) {
      return;
    }

    table.setPageSize(Number(event.target.value));
  }

  return (
    <div className="flex flex-col gap-3 border-t border-border bg-muted/15 px-4 py-3 text-xs sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
      <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-start">
        {!isUnavailable ? <p className="text-muted-foreground">{rangeText}</p> : null}

        <div className="relative inline-flex items-center">
          <label htmlFor={pageSizeId} className="sr-only">
            Số dòng mỗi trang
          </label>
          <select
            id={pageSizeId}
            aria-label="Số dòng mỗi trang"
            value={String(pageSize)}
            disabled={isUnavailable}
            onChange={handlePageSizeChange}
            className="h-8 appearance-none rounded-lg border border-input bg-background py-1 pr-7 pl-2.5 text-xs font-medium text-foreground transition-colors hover:border-ring/60 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-card focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50"
          >
            {sizeOptions.map((size) => (
              <option
                key={size}
                value={String(size)}
                className="bg-popover text-popover-foreground"
              >
                {size} / trang
              </option>
            ))}
          </select>
          <ChevronDown
            className="pointer-events-none absolute top-1/2 right-2 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
        </div>
      </div>

      <nav aria-label="Phân trang" className="flex flex-wrap items-center justify-end gap-1">
        <button
          type="button"
          onClick={handlePrev}
          disabled={!canGoPrev}
          aria-label="Trang trước"
          className="inline-flex size-8 items-center justify-center rounded-lg border border-border bg-background text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-card focus-visible:outline-none disabled:pointer-events-none disabled:opacity-45"
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
        </button>

        {pageItems.map((item) => {
          if (typeof item === 'string') {
            return (
              <span
                key={item}
                aria-hidden="true"
                className="inline-flex size-8 items-center justify-center text-muted-foreground"
              >
                …
              </span>
            );
          }

          const isActive = item === currentPage;

          return (
            <button
              key={item}
              type="button"
              onClick={() => handlePageClick(item)}
              disabled={isUnavailable}
              aria-label={`Trang ${item}`}
              aria-current={isActive ? 'page' : undefined}
              className={
                isActive
                  ? 'inline-flex h-8 min-w-8 items-center justify-center rounded-lg border border-[#f5c518] bg-[#f5c518] px-2 text-xs font-semibold text-black transition-colors hover:bg-[#e5b814] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50'
                  : 'inline-flex h-8 min-w-8 items-center justify-center rounded-lg border border-transparent px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-card focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50'
              }
            >
              {item}
            </button>
          );
        })}

        <button
          type="button"
          onClick={handleNext}
          disabled={!canGoNext}
          aria-label="Trang sau"
          className="inline-flex size-8 items-center justify-center rounded-lg border border-border bg-background text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-card focus-visible:outline-none disabled:pointer-events-none disabled:opacity-45"
        >
          <ChevronRight className="size-4" aria-hidden="true" />
        </button>
      </nav>
    </div>
  );
}
