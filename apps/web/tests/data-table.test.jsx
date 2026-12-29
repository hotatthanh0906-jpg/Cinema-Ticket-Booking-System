import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { DataTable, useDataTable } from '@/components/data-table/index.js';

const DEFAULT_OPTIONS = {
  sortKeys: ['title', 'createdAt', 'durationMinutes'],
  filterKeys: ['q', 'status', 'format'],
  defaultSort: 'createdAt:desc',
};

const SAMPLE_ROWS = [
  {
    id: 'movie-1',
    title: 'Đào, Phở và Piano',
    format: '2D',
    status: 'showing',
    price: 95000,
    createdAt: '2026-12-01T10:00:00Z',
  },
  {
    id: 'movie-2',
    title: 'Mai',
    format: 'IMAX',
    status: 'upcoming',
    price: 145000,
    createdAt: '2026-12-02T10:00:00Z',
  },
];

const SAMPLE_FILTERS = [
  {
    key: 'status',
    label: 'Trạng thái',
    options: [
      { value: 'showing', label: 'Đang chiếu' },
      { value: 'upcoming', label: 'Sắp chiếu' },
    ],
  },
  {
    key: 'format',
    label: 'Định dạng',
    options: [
      { value: '2D', label: '2D' },
      { value: 'IMAX', label: 'IMAX' },
    ],
  },
];

const PREVIOUS_PAGE_NAME = /trang trước|^trước$/i;
const NEXT_PAGE_NAME = /trang sau|trang tiếp|trang kế|tiếp theo|^sau$|^tiếp$/i;
const RETRY_BUTTON_NAME = /thử lại|tải lại/i;
const EMPTY_MESSAGE_PATTERN =
  /không có dữ liệu|chưa có dữ liệu|không tìm thấy|trống|không có kết quả|không có bản ghi/i;

function getSearchParams(location) {
  return new URLSearchParams(location.search);
}

function submitSearchWithEnter(input) {
  const notPrevented = fireEvent.keyDown(input, {
    key: 'Enter',
    code: 'Enter',
    charCode: 13,
  });
  const form = input.closest('form');

  if (notPrevented && form) {
    fireEvent.submit(form);
  }
}

function findPageSizeSelect() {
  const byLabel = screen.queryByRole('combobox', {
    name: /mỗi trang|số dòng|hiển thị|kích thước trang|page size/i,
  });

  if (byLabel) {
    return byLabel;
  }

  return (
    screen.queryAllByRole('combobox').find((element) => {
      const options = Array.from(element.querySelectorAll('option'));
      return options.length >= 2 && options.every((option) => /^\d+$/.test(option.value));
    }) ?? null
  );
}

function HookHarness({ options, onRender }) {
  const table = useDataTable(options);
  const location = useLocation();
  const navigate = useNavigate();

  onRender({ table, location, navigate });
  return null;
}

function renderUseDataTable(initialEntry = '/admin/movies', options = DEFAULT_OPTIONS) {
  const state = {
    table: null,
    location: null,
    navigate: null,
  };

  render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <HookHarness
        options={options}
        onRender={(next) => {
          state.table = next.table;
          state.location = next.location;
          state.navigate = next.navigate;
        }}
      />
    </MemoryRouter>,
  );

  return state;
}

function DataTableHarness({
  hookOptions = DEFAULT_OPTIONS,
  onState,
  title = 'Danh sách phim',
  columns,
  data = SAMPLE_ROWS,
  total = 55,
  meta: metaOverride,
  searchKey,
  searchPlaceholder = 'Tìm theo tên phim...',
  filters,
  loading = false,
  error = null,
  onRetry,
}) {
  const table = useDataTable(hookOptions);
  const location = useLocation();
  const navigate = useNavigate();

  onState({ table, location, navigate });

  const computedMeta = metaOverride ?? {
    page: table.query.page,
    pageSize: table.query.pageSize,
    total,
    totalPages: total === 0 ? 0 : Math.ceil(total / table.query.pageSize),
  };

  return (
    <DataTable
      title={title}
      columns={columns}
      data={data}
      meta={computedMeta}
      table={table}
      searchKey={searchKey}
      searchPlaceholder={searchPlaceholder}
      filters={filters}
      loading={loading}
      error={error}
      onRetry={onRetry}
    />
  );
}

function renderDataTable({
  initialEntry = '/admin/movies',
  hookOptions = DEFAULT_OPTIONS,
  columns = [
    { key: 'title', label: 'Tên phim', sortable: true },
    { key: 'format', label: 'Định dạng' },
    { key: 'createdAt', label: 'Ngày tạo', sortable: true },
  ],
  ...tableProps
} = {}) {
  const state = {
    table: null,
    location: null,
    navigate: null,
  };

  const view = render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <DataTableHarness
        hookOptions={hookOptions}
        columns={columns}
        onState={(next) => {
          state.table = next.table;
          state.location = next.location;
          state.navigate = next.navigate;
        }}
        {...tableProps}
      />
    </MemoryRouter>,
  );

  return { ...view, state };
}

describe('useDataTable: đọc giá trị mặc định và tham số URL hợp lệ', () => {
  it('trả giá trị mặc định khi URL không có query', () => {
    const state = renderUseDataTable('/admin/movies');

    expect(state.table.query).toEqual({
      page: 1,
      pageSize: 20,
      sort: 'createdAt:desc',
    });
  });

  it('không đặt sort khi không truyền defaultSort và URL không có sort', () => {
    const state = renderUseDataTable('/admin/movies', {
      sortKeys: ['title'],
      filterKeys: ['q'],
    });

    expect(state.table.query.page).toBe(1);
    expect(state.table.query.pageSize).toBe(20);
    expect(state.table.query.sort).toBeUndefined();
    expect(Object.hasOwn(state.table.query, 'q')).toBe(false);
  });

  it('đọc đúng phân trang, sắp xếp và bộ lọc không rỗng từ URL', () => {
    const state = renderUseDataTable(
      '/admin/movies?page=3&pageSize=50&sort=title:asc&q=%C4%90%C3%A0o&status=showing',
    );

    expect(state.table.query).toEqual({
      page: 3,
      pageSize: 50,
      sort: 'title:asc',
      q: 'Đào',
      status: 'showing',
    });
    expect(typeof state.table.query.page).toBe('number');
    expect(typeof state.table.query.pageSize).toBe('number');
  });

  it('bỏ qua các bộ lọc rỗng hoặc chỉ chứa khoảng trắng khỏi query', () => {
    const state = renderUseDataTable('/admin/movies?q=&status=%20%20%20&format=IMAX');

    expect(state.table.query).toEqual({
      page: 1,
      pageSize: 20,
      sort: 'createdAt:desc',
      format: 'IMAX',
    });
    expect(Object.hasOwn(state.table.query, 'q')).toBe(false);
    expect(Object.hasOwn(state.table.query, 'status')).toBe(false);
  });
});

describe('useDataTable: chống tham số không hợp lệ và độc hại', () => {
  it.each([
    '0',
    '-3',
    'abc',
    '1.5',
    '2abc',
    'NaN',
    'Infinity',
    '<script>alert(1)</script>',
    '999999999999999999999',
  ])('đưa page=%s không hợp lệ về trang 1', (rawPage) => {
    const state = renderUseDataTable(`/admin/movies?page=${encodeURIComponent(rawPage)}`);

    expect(state.table.query.page).toBe(1);
  });

  it.each(['0', '-10', 'abc', '10.5', '20abc', 'NaN', 'Infinity'])(
    'đưa pageSize=%s không hợp lệ về mặc định 20',
    (rawPageSize) => {
      const state = renderUseDataTable(`/admin/movies?pageSize=${encodeURIComponent(rawPageSize)}`);

      expect(state.table.query.pageSize).toBe(20);
    },
  );

  it.each(['101', '9999', '999999999999999999999'])(
    'chặn pageSize=%s vượt quá giới hạn tối đa 100',
    (rawPageSize) => {
      const state = renderUseDataTable(`/admin/movies?pageSize=${encodeURIComponent(rawPageSize)}`);

      expect(Number.isInteger(state.table.query.pageSize)).toBe(true);
      expect(state.table.query.pageSize).toBeGreaterThanOrEqual(1);
      expect(state.table.query.pageSize).toBeLessThanOrEqual(100);
      expect([20, 100]).toContain(state.table.query.pageSize);
    },
  );

  it.each([
    'password_hash:asc',
    'title;DROP TABLE movies--:asc',
    'title:up',
    'title:ASC',
    'title',
    'title:asc:extra',
    ':asc',
    '__proto__:asc',
    'constructor:desc',
  ])('từ chối sort=%s không hợp lệ hoặc ngoài danh sách cho phép', (rawSort) => {
    const state = renderUseDataTable(`/admin/movies?sort=${encodeURIComponent(rawSort)}`);

    expect(state.table.query.sort).toBe('createdAt:desc');
  });

  it('bỏ qua các khóa bộ lọc chưa khai báo và không để ô nhiễm prototype', () => {
    const state = renderUseDataTable(
      '/admin/movies?__proto__=polluted&constructor=evil&prototype=bad&role=admin&cinemaId=cinema-99&status=showing',
    );

    expect(state.table.query).toEqual({
      page: 1,
      pageSize: 20,
      sort: 'createdAt:desc',
      status: 'showing',
    });
    expect(Object.hasOwn(state.table.query, 'role')).toBe(false);
    expect(Object.hasOwn(state.table.query, 'cinemaId')).toBe(false);
    expect(Object.hasOwn(state.table.query, 'constructor')).toBe(false);
    expect(Object.hasOwn(state.table.query, 'prototype')).toBe(false);
    expect({}.polluted).toBeUndefined();
  });

  it('bỏ qua hoặc chuẩn hóa khi gọi setter với giá trị không hợp lệ', () => {
    const state = renderUseDataTable(
      '/admin/movies?page=2&pageSize=20&sort=title:asc&status=showing',
    );

    act(() => {
      state.table.setSort('unknownField:asc');
    });
    expect(['title:asc', 'createdAt:desc']).toContain(state.table.query.sort);
    expect(getSearchParams(state.location).get('sort')).not.toBe('unknownField:asc');

    act(() => {
      state.table.setSort('title:invalid');
    });
    expect(['title:asc', 'createdAt:desc']).toContain(state.table.query.sort);
    expect(getSearchParams(state.location).get('sort')).not.toBe('title:invalid');

    act(() => {
      state.table.setFilter('undeclaredKey', 'secret');
      state.table.setFilter('__proto__', 'polluted');
    });
    expect(Object.hasOwn(state.table.query, 'undeclaredKey')).toBe(false);
    expect(getSearchParams(state.location).get('undeclaredKey')).toBeNull();
    expect({}.polluted).toBeUndefined();

    act(() => {
      state.table.setPage(0);
    });
    expect(Number.isInteger(state.table.query.page)).toBe(true);
    expect(state.table.query.page).toBeGreaterThanOrEqual(1);

    act(() => {
      state.table.setPageSize(500);
    });
    expect(Number.isInteger(state.table.query.pageSize)).toBe(true);
    expect(state.table.query.pageSize).toBeGreaterThanOrEqual(1);
    expect(state.table.query.pageSize).toBeLessThanOrEqual(100);
  });
});

describe('useDataTable: cập nhật URL, đặt lại trang 1, reset và lịch sử trình duyệt', () => {
  it('giữ nguyên các query param không liên quan qua mọi thao tác', () => {
    const state = renderUseDataTable(
      '/admin/movies?tab=overview&cinemaId=cinema-1&page=2&status=showing',
    );

    expect(Object.hasOwn(state.table.query, 'tab')).toBe(false);
    expect(Object.hasOwn(state.table.query, 'cinemaId')).toBe(false);

    act(() => {
      state.table.setPage(3);
    });
    expect(getSearchParams(state.location).get('tab')).toBe('overview');
    expect(getSearchParams(state.location).get('cinemaId')).toBe('cinema-1');
    expect(getSearchParams(state.location).get('page')).toBe('3');

    act(() => {
      state.table.setFilter('q', 'Mai');
    });
    expect(getSearchParams(state.location).get('tab')).toBe('overview');
    expect(getSearchParams(state.location).get('cinemaId')).toBe('cinema-1');
    expect(getSearchParams(state.location).get('q')).toBe('Mai');

    act(() => {
      state.table.setSort('title:desc');
    });
    expect(getSearchParams(state.location).get('tab')).toBe('overview');
    expect(getSearchParams(state.location).get('cinemaId')).toBe('cinema-1');
    expect(getSearchParams(state.location).get('sort')).toBe('title:desc');

    act(() => {
      state.table.setPageSize(50);
    });
    expect(getSearchParams(state.location).get('tab')).toBe('overview');
    expect(getSearchParams(state.location).get('cinemaId')).toBe('cinema-1');
    expect(getSearchParams(state.location).get('pageSize')).toBe('50');

    act(() => {
      state.table.reset();
    });
    const finalParams = getSearchParams(state.location);
    expect(finalParams.get('tab')).toBe('overview');
    expect(finalParams.get('cinemaId')).toBe('cinema-1');
    expect(finalParams.get('q')).toBeNull();
    expect(finalParams.get('status')).toBeNull();
  });

  it('đưa page về 1 khi đổi bộ lọc, kích thước trang hoặc sắp xếp', () => {
    const state = renderUseDataTable(
      '/admin/movies?page=4&pageSize=20&sort=createdAt:desc&status=showing',
    );

    act(() => {
      state.table.setFilter('status', 'upcoming');
    });
    expect(state.table.query.page).toBe(1);
    expect(state.table.query.status).toBe('upcoming');
    expect([null, '1']).toContain(getSearchParams(state.location).get('page'));

    act(() => {
      state.table.setPage(3);
    });
    expect(state.table.query.page).toBe(3);

    act(() => {
      state.table.setFilter('status', '');
    });
    expect(state.table.query.page).toBe(1);
    expect(Object.hasOwn(state.table.query, 'status')).toBe(false);
    expect(getSearchParams(state.location).get('status')).toBeNull();

    act(() => {
      state.table.setPage(3);
    });
    expect(state.table.query.page).toBe(3);

    act(() => {
      state.table.setPageSize(50);
    });
    expect(state.table.query.page).toBe(1);
    expect(state.table.query.pageSize).toBe(50);
    expect(getSearchParams(state.location).get('pageSize')).toBe('50');

    act(() => {
      state.table.setPage(3);
    });
    expect(state.table.query.page).toBe(3);

    act(() => {
      state.table.setSort('title:asc');
    });
    expect(state.table.query.page).toBe(1);
    expect(state.table.query.sort).toBe('title:asc');
    expect(getSearchParams(state.location).get('sort')).toBe('title:asc');
  });

  it('reset khôi phục phân trang, sắp xếp mặc định và xóa toàn bộ bộ lọc đã khai báo', () => {
    const state = renderUseDataTable(
      '/admin/movies?tab=info&page=5&pageSize=50&sort=title:asc&q=Mai&status=showing&format=3D',
    );

    act(() => {
      state.table.reset();
    });

    expect(state.table.query).toEqual({
      page: 1,
      pageSize: 20,
      sort: 'createdAt:desc',
    });

    const params = getSearchParams(state.location);
    expect(params.get('tab')).toBe('info');
    expect(params.get('q')).toBeNull();
    expect(params.get('status')).toBeNull();
    expect(params.get('format')).toBeNull();
    expect([null, '1']).toContain(params.get('page'));
    expect([null, '20']).toContain(params.get('pageSize'));
    expect([null, 'createdAt:desc']).toContain(params.get('sort'));
  });

  it('đồng bộ lại trạng thái khi người dùng điều hướng quay lại và đi tiếp (back/forward)', () => {
    const state = renderUseDataTable('/admin/movies');

    act(() => {
      state.table.setFilter('status', 'showing');
    });
    expect(state.table.query).toMatchObject({ page: 1, status: 'showing' });

    act(() => {
      state.table.setPage(2);
    });
    expect(state.table.query).toMatchObject({ page: 2, status: 'showing' });

    act(() => {
      state.table.setSort('title:asc');
    });
    expect(state.table.query).toMatchObject({
      page: 1,
      status: 'showing',
      sort: 'title:asc',
    });

    act(() => {
      state.navigate(-1);
    });
    expect(state.table.query).toEqual({
      page: 2,
      pageSize: 20,
      sort: 'createdAt:desc',
      status: 'showing',
    });

    act(() => {
      state.navigate(-1);
    });
    expect(state.table.query).toEqual({
      page: 1,
      pageSize: 20,
      sort: 'createdAt:desc',
      status: 'showing',
    });

    act(() => {
      state.navigate(-1);
    });
    expect(state.table.query).toEqual({
      page: 1,
      pageSize: 20,
      sort: 'createdAt:desc',
    });

    act(() => {
      state.navigate(1);
    });
    expect(state.table.query).toEqual({
      page: 1,
      pageSize: 20,
      sort: 'createdAt:desc',
      status: 'showing',
    });

    act(() => {
      state.navigate(1);
    });
    expect(state.table.query).toEqual({
      page: 2,
      pageSize: 20,
      sort: 'createdAt:desc',
      status: 'showing',
    });

    act(() => {
      state.navigate(1);
    });
    expect(state.table.query).toEqual({
      page: 1,
      pageSize: 20,
      sort: 'title:asc',
      status: 'showing',
    });
  });
});

describe('DataTable: cấu trúc bảng, khả năng truy cập và ô tùy biến', () => {
  it('hiển thị caption truy cập từ title và render cả ô mặc định lẫn ô tùy biến', () => {
    const onEdit = vi.fn();

    renderDataTable({
      title: 'Danh sách phim',
      columns: [
        { key: 'title', label: 'Tên phim', sortable: true },
        { key: 'format', label: 'Định dạng' },
        {
          key: 'price',
          label: 'Giá vé',
          render: (row) => `${String(row.price).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} ₫`,
        },
        {
          key: 'actions',
          label: 'Thao tác',
          render: (row) => (
            <button type="button" onClick={() => onEdit(row)}>
              {`Sửa ${row.title}`}
            </button>
          ),
        },
      ],
    });

    const table = screen.getByRole('table', { name: 'Danh sách phim' });
    expect(screen.queryByRole('heading', { name: 'Danh sách phim' })).toBeNull();

    expect(within(table).getByRole('columnheader', { name: /Tên phim/i })).toBeInTheDocument();
    const formatHeader = within(table).getByRole('columnheader', { name: /Định dạng/i });
    expect(within(formatHeader).queryByRole('button')).toBeNull();

    expect(within(table).getByText('Đào, Phở và Piano')).toBeInTheDocument();
    expect(within(table).getByText('IMAX')).toBeInTheDocument();
    expect(within(table).getByText('95.000 ₫')).toBeInTheDocument();
    expect(within(table).getByText('145.000 ₫')).toBeInTheDocument();

    fireEvent.click(within(table).getByRole('button', { name: 'Sửa Mai' }));
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onEdit).toHaveBeenCalledWith(SAMPLE_ROWS[1]);
  });
});

describe('DataTable: tương tác sắp xếp, phân trang, lọc và tìm kiếm', () => {
  it('đổi chiều sắp xếp khi bấm tiêu đề cột sortable và đặt lại về trang 1', () => {
    const { state } = renderDataTable({
      initialEntry: '/admin/movies?page=2&sort=createdAt:desc',
    });

    const table = screen.getByRole('table', { name: 'Danh sách phim' });
    const titleHeader = within(table).getByRole('columnheader', { name: /Tên phim/i });
    const titleSortButton = within(titleHeader).getByRole('button');
    const createdAtHeader = within(table).getByRole('columnheader', { name: /Ngày tạo/i });
    const createdAtSortButton = within(createdAtHeader).getByRole('button');
    const formatHeader = within(table).getByRole('columnheader', { name: /Định dạng/i });

    fireEvent.click(createdAtSortButton);
    expect(state.table.query.sort).toBe('createdAt:asc');
    expect(state.table.query.page).toBe(1);
    expect(getSearchParams(state.location).get('sort')).toBe('createdAt:asc');

    fireEvent.click(titleSortButton);
    expect(state.table.query.sort).toBe('title:asc');
    expect(getSearchParams(state.location).get('sort')).toBe('title:asc');

    fireEvent.click(titleSortButton);
    expect(state.table.query.sort).toBe('title:desc');
    expect(getSearchParams(state.location).get('sort')).toBe('title:desc');

    fireEvent.click(formatHeader);
    expect(state.table.query.sort).toBe('title:desc');
  });

  it('chuyển trang trước/sau, vô hiệu nút ở trang biên và đổi kích thước trang', () => {
    const { state } = renderDataTable({
      initialEntry: '/admin/movies?page=1',
      total: 55,
    });

    const prevButton = screen.getByRole('button', { name: PREVIOUS_PAGE_NAME });
    const nextButton = screen.getByRole('button', { name: NEXT_PAGE_NAME });

    expect(prevButton).toBeDisabled();
    expect(nextButton).toBeEnabled();

    fireEvent.click(nextButton);
    expect(state.table.query.page).toBe(2);
    expect(getSearchParams(state.location).get('page')).toBe('2');
    expect(prevButton).toBeEnabled();
    expect(nextButton).toBeEnabled();

    fireEvent.click(nextButton);
    expect(state.table.query.page).toBe(3);
    expect(getSearchParams(state.location).get('page')).toBe('3');
    expect(nextButton).toBeDisabled();
    expect(prevButton).toBeEnabled();

    fireEvent.click(prevButton);
    expect(state.table.query.page).toBe(2);
    expect(getSearchParams(state.location).get('page')).toBe('2');

    const pageSizeSelect = findPageSizeSelect();
    expect(pageSizeSelect).not.toBeNull();

    const availableSizes = Array.from(pageSizeSelect.querySelectorAll('option')).map(
      (option) => option.value,
    );
    const nextPageSize = availableSizes.includes('50')
      ? '50'
      : availableSizes.find((value) => value !== String(state.table.query.pageSize));

    expect(nextPageSize).toBeDefined();

    fireEvent.change(pageSizeSelect, { target: { value: nextPageSize } });
    expect(state.table.query.pageSize).toBe(Number(nextPageSize));
    expect(state.table.query.page).toBe(1);
    expect(getSearchParams(state.location).get('pageSize')).toBe(nextPageSize);
  });

  it('lọc bằng select có nhãn mặc định, đặt lại trang 1 và cho phép bỏ lọc', () => {
    const { state } = renderDataTable({
      initialEntry: '/admin/movies?page=3',
      filters: SAMPLE_FILTERS,
    });

    const statusSelect = screen.getByRole('combobox', { name: /Trạng thái/i });
    const formatSelect = screen.getByRole('combobox', { name: /Định dạng/i });

    expect(statusSelect).toHaveValue('');
    const defaultStatusOption = statusSelect.querySelector('option[value=""]');
    expect(defaultStatusOption).not.toBeNull();
    expect(defaultStatusOption.textContent.trim().length).toBeGreaterThan(0);

    fireEvent.change(statusSelect, { target: { value: 'showing' } });
    expect(state.table.query.status).toBe('showing');
    expect(state.table.query.page).toBe(1);
    expect(getSearchParams(state.location).get('status')).toBe('showing');

    fireEvent.change(formatSelect, { target: { value: 'IMAX' } });
    expect(state.table.query.status).toBe('showing');
    expect(state.table.query.format).toBe('IMAX');
    expect(getSearchParams(state.location).get('format')).toBe('IMAX');

    fireEvent.change(statusSelect, { target: { value: '' } });
    expect(Object.hasOwn(state.table.query, 'status')).toBe(false);
    expect(getSearchParams(state.location).get('status')).toBeNull();
    expect(state.table.query.format).toBe('IMAX');
  });

  it('chỉ hiển thị ô tìm kiếm khi có searchKey và gửi từ khóa khi nhấn Enter', () => {
    const withoutSearch = renderDataTable({
      initialEntry: '/admin/movies',
    });

    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    withoutSearch.unmount();

    const { state } = renderDataTable({
      initialEntry: '/admin/movies?page=3',
      searchKey: 'q',
      searchPlaceholder: 'Tìm theo tên phim...',
    });

    const searchInput = screen.getByPlaceholderText('Tìm theo tên phim...');
    expect(searchInput).toBeInstanceOf(HTMLInputElement);

    fireEvent.change(searchInput, { target: { value: 'Đào, Phở và Piano' } });
    expect(state.table.query.q).toBeUndefined();
    expect(getSearchParams(state.location).get('q')).toBeNull();

    submitSearchWithEnter(searchInput);
    expect(state.table.query.q).toBe('Đào, Phở và Piano');
    expect(state.table.query.page).toBe(1);
    expect(getSearchParams(state.location).get('q')).toBe('Đào, Phở và Piano');

    fireEvent.change(searchInput, { target: { value: '   ' } });
    submitSearchWithEnter(searchInput);
    expect(Object.hasOwn(state.table.query, 'q')).toBe(false);
    expect(getSearchParams(state.location).get('q')).toBeNull();
  });

  it('đồng bộ searchKey tùy chỉnh hai chiều với URL', () => {
    const { state } = renderDataTable({
      initialEntry: '/admin/movies?keyword=Mai',
      hookOptions: {
        sortKeys: ['title'],
        filterKeys: ['keyword'],
      },
      searchKey: 'keyword',
      searchPlaceholder: 'Nhập từ khóa...',
    });

    const searchInput = screen.getByPlaceholderText('Nhập từ khóa...');
    expect(searchInput).toHaveValue('Mai');

    fireEvent.change(searchInput, { target: { value: 'Lật Mặt' } });
    submitSearchWithEnter(searchInput);

    expect(state.table.query.keyword).toBe('Lật Mặt');
    expect(getSearchParams(state.location).get('keyword')).toBe('Lật Mặt');
  });
});

describe('DataTable: trạng thái đang tải, rỗng và lỗi có thử lại', () => {
  it('hiển thị trạng thái đang tải mà không báo lỗi hay rỗng giả', () => {
    const { container } = renderDataTable({
      data: [],
      loading: true,
      meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
    });

    const hasLoadingIndicator = Boolean(
      container.querySelector('[aria-busy="true"]') ||
      screen.queryByRole('status') ||
      screen.queryByRole('progressbar') ||
      screen.queryByText(/đang tải/i) ||
      container.querySelector('[data-slot="skeleton"], .animate-pulse'),
    );

    expect(hasLoadingIndicator).toBe(true);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(EMPTY_MESSAGE_PATTERN)).toBeNull();
  });

  it('hiển thị trạng thái rỗng khi không có dữ liệu', () => {
    renderDataTable({
      data: [],
      loading: false,
      error: null,
      meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
    });

    expect(screen.getByText(EMPTY_MESSAGE_PATTERN)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();

    expect(screen.getByRole('button', { name: PREVIOUS_PAGE_NAME })).toBeDisabled();
    expect(screen.getByRole('button', { name: NEXT_PAGE_NAME })).toBeDisabled();
  });

  it('hiển thị thông báo lỗi và gọi onRetry khi người dùng bấm thử lại', () => {
    const onRetry = vi.fn();

    const view = renderDataTable({
      data: [],
      loading: false,
      error: new Error('Không thể tải danh sách phim.'),
      onRetry,
      meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
    });

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toMatch(/Không thể tải danh sách phim\.|không thể tải|lỗi/i);

    const retryButton = screen.getByRole('button', { name: RETRY_BUTTON_NAME });
    fireEvent.click(retryButton);
    expect(onRetry).toHaveBeenCalledTimes(1);

    view.unmount();

    renderDataTable({
      data: [],
      loading: false,
      error: new Error('Không thể tải danh sách phim.'),
      onRetry: undefined,
      meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
    });

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: RETRY_BUTTON_NAME })).toBeNull();
  });
});
