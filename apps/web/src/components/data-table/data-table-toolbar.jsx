import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, RotateCcw, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const SELECT_CLASSES =
  'h-9 w-full appearance-none rounded-lg border border-input bg-background py-1.5 pr-8 pl-3 text-sm text-foreground transition-colors hover:border-ring/60 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-card focus-visible:outline-none';

export function DataTableToolbar({
  searchKey,
  searchPlaceholder = 'Tìm kiếm…',
  filters = [],
  sortableColumns = [],
  table,
}) {
  const baseId = useId();
  const searchInputRef = useRef(null);

  const normalizedSearchKey = typeof searchKey === 'string' ? searchKey.trim() : '';
  const hasSearch = normalizedSearchKey !== '';
  const safeFilters = Array.isArray(filters) ? filters : [];
  const safeSortableColumns = Array.isArray(sortableColumns) ? sortableColumns : [];
  const hasFilters = safeFilters.length > 0;
  const hasMobileSort = safeSortableColumns.length > 0;

  const appliedSearch = hasSearch ? (table.query?.[normalizedSearchKey] ?? '') : '';
  const [searchDraft, setSearchDraft] = useState(appliedSearch);

  useEffect(() => {
    setSearchDraft(appliedSearch);
  }, [appliedSearch]);

  if (!hasSearch && !hasFilters && !hasMobileSort) {
    return null;
  }

  const validMobileSortValues = new Set(
    safeSortableColumns.flatMap((col) => [`${col.key}:asc`, `${col.key}:desc`]),
  );
  const currentSort = table.query?.sort ?? '';
  const mobileSortValue = validMobileSortValues.has(currentSort) ? currentSort : '';

  function handleSearchSubmit(event) {
    event.preventDefault();

    if (!hasSearch) {
      return;
    }

    table.setFilter(normalizedSearchKey, searchDraft);
  }

  function handleSearchClear() {
    setSearchDraft('');

    if (hasSearch && appliedSearch !== '') {
      table.setFilter(normalizedSearchKey, '');
    }

    searchInputRef.current?.focus();
  }

  function handleReset() {
    setSearchDraft('');
    table.reset();
  }

  const onlyMobileSort = !hasSearch && !hasFilters && hasMobileSort;
  const searchInputId = `${baseId}-search`;
  const mobileSortId = `${baseId}-mobile-sort`;

  return (
    <div
      className={cn(
        'flex flex-col gap-3 border-b border-border bg-muted/20 p-4 md:flex-row md:flex-wrap md:items-center md:justify-between',
        onlyMobileSort && 'md:hidden',
      )}
    >
      {hasSearch ? (
        <form
          role="search"
          onSubmit={handleSearchSubmit}
          className="relative flex w-full items-center md:max-w-sm md:flex-1"
        >
          <label htmlFor={searchInputId} className="sr-only">
            {searchPlaceholder}
          </label>
          <input
            id={searchInputId}
            ref={searchInputRef}
            type="search"
            value={searchDraft}
            onChange={(event) => setSearchDraft(event.target.value)}
            placeholder={searchPlaceholder}
            className="h-9 w-full rounded-lg border border-input bg-background py-1.5 pr-16 pl-3.5 text-sm text-foreground placeholder:text-muted-foreground transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-card focus-visible:outline-none [&::-webkit-search-cancel-button]:appearance-none"
          />
          <div className="absolute inset-y-0 right-1 flex items-center gap-0.5">
            {searchDraft !== '' || appliedSearch !== '' ? (
              <button
                type="button"
                onClick={handleSearchClear}
                aria-label="Xóa tìm kiếm"
                title="Xóa tìm kiếm"
                className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            ) : null}
            <button
              type="submit"
              aria-label="Tìm kiếm"
              title="Tìm kiếm"
              className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <Search className="size-4" aria-hidden="true" />
            </button>
          </div>
        </form>
      ) : null}

      <div className="flex flex-wrap items-center gap-2.5 md:ml-auto">
        {safeFilters.map((filter) => {
          const selectId = `${baseId}-filter-${filter.key}`;
          const options = Array.isArray(filter.options) ? filter.options : [];
          const rawValue = table.query?.[filter.key] ?? '';
          const hasMatch = options.some((option) => String(option.value) === rawValue);
          const selectedValue = hasMatch ? rawValue : '';

          return (
            <div key={filter.key} className="relative min-w-[9.5rem] flex-1 sm:flex-none">
              <label htmlFor={selectId} className="sr-only">
                {filter.label}
              </label>
              <select
                id={selectId}
                aria-label={filter.label}
                value={selectedValue}
                onChange={(event) => table.setFilter(filter.key, event.target.value)}
                className={cn(SELECT_CLASSES, 'sm:w-auto sm:min-w-[10.5rem]')}
              >
                <option value="" className="bg-popover text-popover-foreground">
                  {filter.label}
                </option>
                {options.map((option) => (
                  <option
                    key={String(option.value)}
                    value={String(option.value)}
                    className="bg-popover text-popover-foreground"
                  >
                    {option.label}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
            </div>
          );
        })}

        {hasMobileSort ? (
          <div className="relative min-w-[10.5rem] flex-1 md:hidden">
            <label htmlFor={mobileSortId} className="sr-only">
              Sắp xếp
            </label>
            <select
              id={mobileSortId}
              aria-label="Sắp xếp"
              value={mobileSortValue}
              onChange={(event) => table.setSort(event.target.value)}
              className={SELECT_CLASSES}
            >
              <option value="" className="bg-popover text-popover-foreground">
                Sắp xếp
              </option>
              {safeSortableColumns.flatMap((col) => [
                <option
                  key={`${col.key}:asc`}
                  value={`${col.key}:asc`}
                  className="bg-popover text-popover-foreground"
                >
                  {col.label} (Tăng dần)
                </option>,
                <option
                  key={`${col.key}:desc`}
                  value={`${col.key}:desc`}
                  className="bg-popover text-popover-foreground"
                >
                  {col.label} (Giảm dần)
                </option>,
              ])}
            </select>
            <ChevronDown
              className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
          </div>
        ) : null}

        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={handleReset}
          aria-label="Đặt lại bộ lọc"
          title="Đặt lại bộ lọc"
          className="size-9 shrink-0 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-card"
        >
          <RotateCcw className="size-4" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
