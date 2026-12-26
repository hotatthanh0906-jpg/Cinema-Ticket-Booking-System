import { useEffect, useRef } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Inbox,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { DataTableFooter } from './data-table-footer.jsx';
import { DataTableToolbar } from './data-table-toolbar.jsx';
import { DEFAULT_PAGE, resolveErrorMessage, splitSort } from './table-query.js';

function renderSortIcon(isActive, direction) {
  if (!isActive) {
    return <ArrowUpDown className="size-3.5 text-muted-foreground/70" aria-hidden="true" />;
  }

  if (direction === 'asc') {
    return <ArrowUp className="size-3.5 text-foreground" aria-hidden="true" />;
  }

  return <ArrowDown className="size-3.5 text-foreground" aria-hidden="true" />;
}

function renderCellContent(column, row) {
  if (typeof column.render === 'function') {
    return column.render(row);
  }

  const rawValue = row?.[column.key];

  if (rawValue === null || rawValue === undefined || rawValue === '') {
    return '—';
  }

  if (typeof rawValue === 'boolean') {
    return rawValue ? 'Có' : 'Không';
  }

  return rawValue;
}

export function DataTable({
  title,
  columns = [],
  data = [],
  meta,
  table,
  searchKey,
  searchPlaceholder = 'Tìm kiếm…',
  filters = [],
  loading = false,
  error = null,
  onRetry,
}) {
  const lastRedirectRef = useRef(null);
  const hasError = Boolean(error);
  const queryPage = table?.query?.page;
  const metaPage = meta?.page;
  const metaTotalPages = meta?.totalPages;
  const setPage = table?.setPage;

  useEffect(() => {
    if (
      loading ||
      hasError ||
      typeof setPage !== 'function' ||
      !Number.isSafeInteger(queryPage) ||
      queryPage < 1 ||
      !Number.isSafeInteger(metaPage) ||
      metaPage !== queryPage ||
      !Number.isSafeInteger(metaTotalPages) ||
      metaTotalPages < 0
    ) {
      lastRedirectRef.current = null;
      return;
    }

    const lastValidPage = metaTotalPages === 0 ? DEFAULT_PAGE : metaTotalPages;

    if (queryPage <= lastValidPage) {
      lastRedirectRef.current = null;
      return;
    }

    const redirectKey = `${queryPage}:${lastValidPage}`;

    if (lastRedirectRef.current === redirectKey) {
      return;
    }

    lastRedirectRef.current = redirectKey;
    setPage(lastValidPage, { replace: true });
  }, [loading, hasError, queryPage, metaPage, metaTotalPages, setPage]);

  const safeColumns = Array.isArray(columns) ? columns : [];
  const rows = Array.isArray(data) ? data : [];
  const safeFilters = Array.isArray(filters) ? filters : [];
  const colSpan = Math.max(safeColumns.length, 1);
  const sortableColumns = safeColumns.filter((column) => column.sortable === true);

  const normalizedSearchKey = typeof searchKey === 'string' ? searchKey.trim() : '';
  const { field: activeSortField, direction: activeSortDirection } = splitSort(table.query?.sort);
  const hasActiveFilters =
    Boolean(normalizedSearchKey && table.query?.[normalizedSearchKey]) ||
    safeFilters.some((filter) => Boolean(table.query?.[filter.key]));

  function handleHeaderSort(columnKey) {
    const nextDirection =
      activeSortField === columnKey && activeSortDirection === 'asc' ? 'desc' : 'asc';
    table.setSort(`${columnKey}:${nextDirection}`);
  }

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-xs">
      <DataTableToolbar
        searchKey={searchKey}
        searchPlaceholder={searchPlaceholder}
        filters={safeFilters}
        sortableColumns={sortableColumns}
        table={table}
      />

      <div className="w-full overflow-x-auto">
        <table className="block w-full border-collapse text-left text-sm md:table">
          {title ? <caption className="sr-only">{title}</caption> : null}

          <thead className="hidden border-b border-border bg-muted/35 md:table-header-group">
            <tr>
              {safeColumns.map((column) => {
                const isSortable = column.sortable === true;
                const isActiveSort = isSortable && activeSortField === column.key;
                const ariaSort = !isSortable
                  ? undefined
                  : isActiveSort
                    ? activeSortDirection === 'asc'
                      ? 'ascending'
                      : 'descending'
                    : 'none';

                return (
                  <th
                    key={column.key}
                    scope="col"
                    aria-sort={ariaSort}
                    className="px-4 py-3 text-xs font-semibold tracking-wider whitespace-nowrap uppercase text-muted-foreground"
                  >
                    {isSortable ? (
                      <button
                        type="button"
                        onClick={() => handleHeaderSort(column.key)}
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-md py-0.5 text-left text-xs font-semibold tracking-wider uppercase transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-card focus-visible:outline-none',
                          isActiveSort ? 'text-foreground' : 'text-muted-foreground',
                        )}
                      >
                        <span>{column.label}</span>
                        {renderSortIcon(isActiveSort, activeSortDirection)}
                      </button>
                    ) : (
                      column.label
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody className="block divide-y divide-border/70 md:table-row-group">
            {loading ? (
              <tr className="block md:table-row">
                <td colSpan={colSpan} className="block px-4 py-8 md:table-cell">
                  <div
                    role="status"
                    aria-live="polite"
                    className="flex flex-col items-center justify-center gap-4"
                  >
                    <div className="inline-flex items-center gap-2 text-sm text-muted-foreground">
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                      <span>Đang tải dữ liệu…</span>
                    </div>
                    <div aria-hidden="true" className="w-full max-w-2xl space-y-2.5">
                      <div className="h-3.5 w-full animate-pulse rounded-md bg-muted" />
                      <div className="h-3.5 w-5/6 animate-pulse rounded-md bg-muted/80" />
                      <div className="h-3.5 w-2/3 animate-pulse rounded-md bg-muted/60" />
                    </div>
                  </div>
                </td>
              </tr>
            ) : error ? (
              <tr className="block md:table-row">
                <td colSpan={colSpan} className="block px-4 py-10 md:table-cell">
                  <div
                    role="alert"
                    className="flex flex-col items-center justify-center gap-3 text-center"
                  >
                    <AlertCircle className="size-6 text-destructive" aria-hidden="true" />
                    <p className="max-w-md text-sm text-foreground">{resolveErrorMessage(error)}</p>
                    {typeof onRetry === 'function' ? (
                      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                        <RefreshCw className="size-3.5" aria-hidden="true" />
                        Thử lại
                      </Button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr className="block md:table-row">
                <td colSpan={colSpan} className="block px-4 py-12 md:table-cell">
                  <div className="flex flex-col items-center justify-center gap-1.5 text-center">
                    <Inbox className="size-6 text-muted-foreground" aria-hidden="true" />
                    <p className="text-sm font-medium text-foreground">
                      {hasActiveFilters ? 'Không tìm thấy dữ liệu phù hợp.' : 'Chưa có dữ liệu.'}
                    </p>
                    {hasActiveFilters ? (
                      <p className="text-xs text-muted-foreground">
                        Thử thay đổi từ khóa tìm kiếm hoặc bộ lọc.
                      </p>
                    ) : null}
                  </div>
                </td>
              </tr>
            ) : (
              rows.map((row, rowIndex) => (
                <tr
                  key={row.id ?? rowIndex}
                  className="block space-y-2 px-4 py-3.5 transition-colors hover:bg-muted/30 md:table-row md:space-y-0 md:p-0"
                >
                  {safeColumns.map((column, colIndex) => {
                    const content = renderCellContent(column, row);

                    if (colIndex === 0) {
                      return (
                        <td
                          key={column.key}
                          className="block pb-1 text-sm font-semibold text-foreground md:table-cell md:px-4 md:py-3 md:align-middle md:font-medium"
                        >
                          <div className="min-w-0 break-words">{content}</div>
                        </td>
                      );
                    }

                    return (
                      <td
                        key={column.key}
                        data-label={column.label || undefined}
                        className={cn(
                          'flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm text-foreground md:table-cell md:px-4 md:py-3 md:align-middle',
                          column.label &&
                            'before:shrink-0 before:text-xs before:font-medium before:tracking-wider before:uppercase before:text-muted-foreground before:content-[attr(data-label)] md:before:hidden md:before:content-none',
                        )}
                      >
                        <div className="min-w-0 break-words text-right md:text-left">{content}</div>
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <DataTableFooter
        meta={meta}
        table={table}
        loading={loading}
        error={hasError}
        rowCount={rows.length}
      />
    </section>
  );
}
