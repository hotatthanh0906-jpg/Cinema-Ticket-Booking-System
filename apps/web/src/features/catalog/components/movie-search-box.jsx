import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Search, X } from 'lucide-react';
import MoviePoster from '@/features/catalog/components/movie-poster.jsx';
import { useMovieSuggestions } from '@/features/catalog/catalog-queries.js';
import { SUGGESTION_MIN_LENGTH, normalizeSearch } from '@/features/catalog/movie-filters.js';

const DEBOUNCE_MS = 300;

export default function MovieSearchBox({ value = '', onDebouncedChange, onSubmitSearch }) {
  const navigate = useNavigate();
  const inputId = useId();
  const listboxId = useId();
  const containerRef = useRef(null);
  const timerRef = useRef(null);

  const [inputValue, setInputValue] = useState(value);
  const [debouncedInput, setDebouncedInput] = useState(value);
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);

  const valueRef = useRef(value);
  const lastCommittedRef = useRef(value);
  const onDebouncedChangeRef = useRef(onDebouncedChange);
  valueRef.current = value;
  onDebouncedChangeRef.current = onDebouncedChange;

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  // Sync local input when URL search param changes externally (e.g. Back/Forward or Reset).
  useEffect(() => {
    if (value !== lastCommittedRef.current) {
      lastCommittedRef.current = value;
      clearTimer();
      setInputValue(value);
      setDebouncedInput(value);
      setHighlightedIndex(-1);
    }
  }, [value, clearTimer]);

  useEffect(() => {
    function handlePointerDown(event) {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
        setHighlightedIndex(-1);
      }
    }
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, []);

  const canSuggest = Array.from(normalizeSearch(debouncedInput)).length >= SUGGESTION_MIN_LENGTH;
  const suggestionsQuery = useMovieSuggestions(debouncedInput, {
    enabled: isOpen && canSuggest,
  });
  const suggestions = suggestionsQuery.data ?? [];
  const showDropdown = isOpen && canSuggest && inputValue.trim() === debouncedInput;

  function scheduleDebounce(nextRawValue) {
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      const trimmed = nextRawValue.trim();
      setDebouncedInput(trimmed);
      if (trimmed !== valueRef.current) {
        lastCommittedRef.current = trimmed;
        onDebouncedChangeRef.current?.(trimmed);
      }
    }, DEBOUNCE_MS);
  }

  function selectSuggestion(item) {
    clearTimer();
    setIsOpen(false);
    setHighlightedIndex(-1);
    navigate(`/movies/${item.id}`);
  }

  function handleClear() {
    clearTimer();
    setInputValue('');
    setDebouncedInput('');
    setIsOpen(false);
    setHighlightedIndex(-1);
    if (valueRef.current !== '') {
      lastCommittedRef.current = '';
      onSubmitSearch?.('');
    }
  }

  function handleChange(event) {
    const nextValue = event.target.value;
    setInputValue(nextValue);
    setIsOpen(true);
    setHighlightedIndex(-1);
    scheduleDebounce(nextValue);
  }

  function handleKeyDown(event) {
    if (event.key === 'Tab') {
      setIsOpen(false);
      setHighlightedIndex(-1);
      return;
    }
    if (event.key === 'Escape') {
      if (isOpen) {
        event.preventDefault();
        setIsOpen(false);
        setHighlightedIndex(-1);
      }
      return;
    }

    if (event.key === 'ArrowDown') {
      if (!showDropdown || suggestions.length === 0) return;
      event.preventDefault();
      setHighlightedIndex((prev) => (prev + 1) % suggestions.length);
      return;
    }

    if (event.key === 'ArrowUp') {
      if (!showDropdown || suggestions.length === 0) return;
      event.preventDefault();
      setHighlightedIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      if (showDropdown && highlightedIndex >= 0 && suggestions[highlightedIndex]) {
        selectSuggestion(suggestions[highlightedIndex]);
        return;
      }
      clearTimer();
      const trimmed = inputValue.trim();
      setDebouncedInput(trimmed);
      setIsOpen(false);
      setHighlightedIndex(-1);
      if (trimmed !== valueRef.current) {
        lastCommittedRef.current = trimmed;
        onSubmitSearch?.(trimmed);
      }
    }
  }

  const activeDescendantId =
    showDropdown && highlightedIndex >= 0 && suggestions[highlightedIndex]
      ? `${listboxId}-option-${highlightedIndex}`
      : undefined;

  return (
    <div ref={containerRef} className="relative w-full">
      <label htmlFor={inputId} className="mb-1.5 block text-xs font-medium text-muted-foreground">
        Tìm kiếm phim
      </label>

      <div className="relative">
        <Search
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />

        <input
          id={inputId}
          type="text"
          inputMode="search"
          autoComplete="off"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showDropdown}
          aria-controls={listboxId}
          aria-activedescendant={activeDescendantId}
          placeholder="Nhập tên phim (hỗ trợ không dấu)…"
          value={inputValue}
          onFocus={() => setIsOpen(true)}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          className="h-10 w-full rounded-lg border border-input bg-background py-2 pr-9 pl-9 text-sm text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
        />

        {inputValue ? (
          <button
            type="button"
            onClick={handleClear}
            aria-label="Xóa từ khóa tìm kiếm"
            className="absolute top-1/2 right-2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {showDropdown ? (
        <div
          id={listboxId}
          role="listbox"
          aria-label="Gợi ý tìm kiếm phim"
          className="absolute right-0 left-0 z-30 mt-1.5 max-h-80 overflow-y-auto rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg"
        >
          {suggestionsQuery.isPending ? (
            <p className="px-3 py-2 text-xs text-muted-foreground" role="status">
              Đang tìm gợi ý…
            </p>
          ) : suggestionsQuery.isError ? (
            <p className="px-3 py-2 text-xs text-destructive" role="alert">
              Không thể tải gợi ý tìm kiếm.
            </p>
          ) : suggestions.length === 0 ? (
            <p className="px-3 py-2 text-xs text-muted-foreground">Không tìm thấy gợi ý phù hợp.</p>
          ) : (
            suggestions.map((item, index) => {
              const isHighlighted = index === highlightedIndex;
              return (
                <div
                  key={item.id}
                  id={`${listboxId}-option-${index}`}
                  role="option"
                  aria-selected={isHighlighted}
                  onMouseEnter={() => setHighlightedIndex(index)}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    selectSuggestion(item);
                  }}
                  className={`flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-sm transition-colors ${
                    isHighlighted
                      ? 'bg-accent text-accent-foreground'
                      : 'hover:bg-accent/70 hover:text-accent-foreground'
                  }`}
                >
                  <MoviePoster
                    title={item.title}
                    posterUrl={item.posterUrl}
                    className="w-8 shrink-0 rounded"
                    decorative
                  />
                  <span className="line-clamp-1 font-medium">{item.title}</span>
                </div>
              );
            })
          )}
        </div>
      ) : null}
    </div>
  );
}
