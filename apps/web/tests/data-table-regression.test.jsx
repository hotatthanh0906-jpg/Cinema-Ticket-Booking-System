import { useEffect, useRef, useState } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { DataTable, useDataTable } from '@/components/data-table/index.js';

const MOVIE_FILTERS = [
  {
    key: 'status',
    label: 'Trạng thái',
    options: [
      { value: 'showing', label: 'Đang chiếu' },
      { value: 'upcoming', label: 'Sắp chiếu' },
    ],
  },
  {
    key: 'ageRating',
    label: 'Phân loại tuổi',
    options: [
      { value: '', label: 'Tất cả độ tuổi' },
      { value: 13, label: 'T13' },
      { value: 18, label: 'T18' },
    ],
  },
];

const DEFAULT_COLUMNS = [
  { key: 'title', label: 'Tên phim', sortable: true },
  { key: 'status', label: 'Trạng thái' },
  { key: 'createdAt', label: 'Ngày tạo', sortable: true },
];

const SAMPLE_ROWS = [
  {
    id: 'movie-1',
    title: 'Đào, Phở và Piano',
    status: 'showing',
    createdAt: '2026-12-01T10:00:00Z',
  },
  {
    id: 'movie-2',
    title: 'Mai',
    status: 'upcoming',
    createdAt: '2026-12-02T10:00:00Z',
  },
];

function getSearchParams(location) {
  return new URLSearchParams(location.search);
}

function LocationObserver({ onChange }) {
  const location = useLocation();
  const navigate = useNavigate();

  onChange({ location, navigate });
  return null;
}

function MovieTableHarness({
  hookOptions,
  columns = DEFAULT_COLUMNS,
  filters = MOVIE_FILTERS,
  searchKey = 'q',
  searchPlaceholder = 'Tìm theo tên phim...',
  title = 'Danh sách phim',
  onRequest,
  resolveResponse,
  onState,
}) {
  const table = useDataTable(hookOptions);
  const [retryCount, setRetryCount] = useState(0);
  const [response, setResponse] = useState({
    loading: true,
    error: null,
    data: [],
    meta: undefined,
  });

  const queryRef = useRef(table.query);
  queryRef.current = table.query;

  const onRequestRef = useRef(onRequest);
  onRequestRef.current = onRequest;

  const resolveResponseRef = useRef(resolveResponse);
  resolveResponseRef.current = resolveResponse;

  const queryKey = JSON.stringify(table.query);

  useEffect(() => {
    const currentQuery = { ...queryRef.current };
    onRequestRef.current?.(currentQuery);

    const next = resolveResponseRef.current(currentQuery, retryCount);
    setResponse({
      loading: Boolean(next.loading),
      error: next.error ?? null,
      data: next.data ?? [],
      meta: next.meta,
    });
  }, [queryKey, retryCount]);

  onState({
    table,
    setResponse: (next) =>
      setResponse({
        loading: Boolean(next.loading),
        error: next.error ?? null,
        data: next.data ?? [],
        meta: next.meta,
      }),
  });

  return (
    <DataTable
      title={title}
      columns={columns}
      data={response.data}
      meta={response.meta}
      table={table}
      searchKey={searchKey}
      searchPlaceholder={searchPlaceholder}
      filters={filters}
      loading={response.loading}
      error={response.error}
      onRetry={() => setRetryCount((count) => count + 1)}
    />
  );
}

function renderMovieTable({
  initialEntries = ['/admin/movies'],
  initialIndex = initialEntries.length - 1,
  hookOptions = {
    sortKeys: ['title', 'createdAt'],
    filterKeys: ['q', 'cinemaId', 'status', 'ageRating'],
    defaultSort: 'createdAt:desc',
    filters: MOVIE_FILTERS,
  },
  columns = DEFAULT_COLUMNS,
  filters = MOVIE_FILTERS,
  searchKey = 'q',
  searchPlaceholder = 'Tìm theo tên phim...',
  title = 'Danh sách phim',
  onRequest = vi.fn(),
  resolveResponse = (query) => ({
    loading: false,
    error: null,
    data: SAMPLE_ROWS,
    meta: {
      page: query.page,
      pageSize: query.pageSize,
      total: 55,
      totalPages: Math.ceil(55 / query.pageSize),
    },
  }),
} = {}) {
  const state = {
    table: null,
    location: null,
    navigate: null,
    setResponse: null,
  };

  const view = render(
    <MemoryRouter initialEntries={initialEntries} initialIndex={initialIndex}>
      <LocationObserver
        onChange={({ location, navigate }) => {
          state.location = location;
          state.navigate = navigate;
        }}
      />
      <Routes>
        <Route path="/admin/dashboard" element={<div>Trang tổng quan</div>} />
        <Route
          path="/admin/movies"
          element={
            <MovieTableHarness
              hookOptions={hookOptions}
              columns={columns}
              filters={filters}
              searchKey={searchKey}
              searchPlaceholder={searchPlaceholder}
              title={title}
              onRequest={onRequest}
              resolveResponse={resolveResponse}
              onState={({ table, setResponse }) => {
                state.table = table;
                state.setResponse = setResponse;
              }}
            />
          }
        />
      </Routes>
    </MemoryRouter>,
  );

  return { ...view, state, onRequest };
}

function expectPaginationControlsDisabled() {
  expect(screen.queryByText(/Hiển thị.*kết quả/i)).toBeNull();
  expect(screen.getByRole('combobox', { name: 'Số dòng mỗi trang' })).toBeDisabled();

  const paginationNav = screen.getByRole('navigation', { name: 'Phân trang' });
  expect(within(paginationNav).getByRole('button', { name: 'Trang trước' })).toBeDisabled();
  expect(within(paginationNav).getByRole('button', { name: 'Trang sau' })).toBeDisabled();

  const paginationButtons = within(paginationNav).getAllByRole('button');
  expect(paginationButtons.length).toBeGreaterThanOrEqual(2);
  for (const button of paginationButtons) {
    expect(button).toBeDisabled();
  }
}

describe('useDataTable + DataTable: lọc giá trị hợp lệ trước khi gọi API', () => {
  it('loại bỏ giá trị bộ lọc không nằm trong options trước khi gửi request, vẫn giữ filterKeys tự do và q', () => {
    const { state, onRequest } = renderMovieTable({
      initialEntries: ['/admin/movies?status=hacked&ageRating=99&q=Mai&cinemaId=cinema-1'],
    });

    const expectedQuery = {
      page: 1,
      pageSize: 20,
      sort: 'createdAt:desc',
      q: 'Mai',
      cinemaId: 'cinema-1',
    };

    expect(state.table.query).toEqual(expectedQuery);
    expect(Object.hasOwn(state.table.query, 'status')).toBe(false);
    expect(Object.hasOwn(state.table.query, 'ageRating')).toBe(false);

    expect(onRequest).toHaveBeenCalledTimes(1);
    expect(onRequest).toHaveBeenLastCalledWith(expectedQuery);

    expect(screen.getByRole('combobox', { name: 'Trạng thái' })).toHaveValue('');
    expect(screen.getByRole('combobox', { name: 'Phân loại tuổi' })).toHaveValue('');
    expect(screen.getByRole('searchbox', { name: 'Tìm theo tên phim...' })).toHaveValue('Mai');
  });

  it('tự nhận khóa từ filters, chuẩn hóa giá trị chuỗi, bỏ qua setFilter không hợp lệ và reset đầy đủ', () => {
    const { state, onRequest } = renderMovieTable({
      initialEntries: ['/admin/movies?status=showing&ageRating=18&cinemaId=cinema-2'],
      hookOptions: {
        sortKeys: ['title', 'createdAt'],
        filterKeys: ['q', 'cinemaId', 'status'],
        defaultSort: 'createdAt:desc',
        filters: MOVIE_FILTERS,
      },
    });

    expect(state.table.query).toEqual({
      page: 1,
      pageSize: 20,
      sort: 'createdAt:desc',
      cinemaId: 'cinema-2',
      status: 'showing',
      ageRating: '18',
    });
    expect(onRequest).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('combobox', { name: 'Trạng thái' })).toHaveValue('showing');
    expect(screen.getByRole('combobox', { name: 'Phân loại tuổi' })).toHaveValue('18');

    act(() => {
      state.table.setFilter('status', 'invalid');
      state.table.setFilter('ageRating', 99);
    });

    expect(state.table.query.status).toBe('showing');
    expect(state.table.query.ageRating).toBe('18');
    expect(getSearchParams(state.location).get('status')).toBe('showing');
    expect(getSearchParams(state.location).get('ageRating')).toBe('18');
    expect(onRequest).toHaveBeenCalledTimes(1);

    act(() => {
      state.table.setFilter('ageRating', 13);
    });

    expect(state.table.query.ageRating).toBe('13');
    expect(getSearchParams(state.location).get('ageRating')).toBe('13');
    expect(onRequest).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'showing', ageRating: '13', cinemaId: 'cinema-2' }),
    );

    act(() => {
      state.table.setFilter('ageRating', '');
      state.table.setFilter('cinemaId', 'cinema-9');
    });

    expect(Object.hasOwn(state.table.query, 'ageRating')).toBe(false);
    expect(getSearchParams(state.location).get('ageRating')).toBeNull();
    expect(state.table.query.cinemaId).toBe('cinema-9');

    const searchInput = screen.getByRole('searchbox', { name: 'Tìm theo tên phim...' });
    fireEvent.change(searchInput, { target: { value: 'Đào' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tìm kiếm' }));

    expect(state.table.query.q).toBe('Đào');
    expect(onRequest).toHaveBeenLastCalledWith(
      expect.objectContaining({ q: 'Đào', status: 'showing', cinemaId: 'cinema-9' }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Đặt lại bộ lọc' }));

    expect(state.table.query).toEqual({
      page: 1,
      pageSize: 20,
      sort: 'createdAt:desc',
    });
    const resetParams = getSearchParams(state.location);
    expect(resetParams.get('status')).toBeNull();
    expect(resetParams.get('ageRating')).toBeNull();
    expect(resetParams.get('cinemaId')).toBeNull();
    expect(resetParams.get('q')).toBeNull();
  });
});

describe('useDataTable + DataTable: giữ nguyên URL hash và tham số không liên quan', () => {
  it('giữ nguyên hash và query param không liên quan qua mọi thao tác điều khiển bảng', () => {
    const { state } = renderMovieTable({
      initialEntries: ['/admin/movies?tab=overview&cinemaId=cinema-1&page=1#movie-section'],
      hookOptions: {
        sortKeys: ['title', 'createdAt'],
        filterKeys: ['q'],
        defaultSort: 'createdAt:desc',
        filters: MOVIE_FILTERS,
      },
    });

    const expectPreserved = () => {
      const params = getSearchParams(state.location);
      expect(state.location.hash).toBe('#movie-section');
      expect(params.get('tab')).toBe('overview');
      expect(params.get('cinemaId')).toBe('cinema-1');
    };

    fireEvent.change(screen.getByRole('combobox', { name: 'Trạng thái' }), {
      target: { value: 'showing' },
    });
    expectPreserved();
    expect(getSearchParams(state.location).get('status')).toBe('showing');

    const searchInput = screen.getByRole('searchbox', { name: 'Tìm theo tên phim...' });
    fireEvent.change(searchInput, { target: { value: 'Mai' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tìm kiếm' }));
    expectPreserved();
    expect(getSearchParams(state.location).get('q')).toBe('Mai');

    fireEvent.click(screen.getByRole('button', { name: 'Xóa tìm kiếm' }));
    expectPreserved();
    expect(getSearchParams(state.location).get('q')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Trang sau' }));
    expectPreserved();
    expect(getSearchParams(state.location).get('page')).toBe('2');

    fireEvent.click(screen.getByRole('button', { name: 'Trang trước' }));
    expectPreserved();

    fireEvent.change(screen.getByRole('combobox', { name: 'Số dòng mỗi trang' }), {
      target: { value: '50' },
    });
    expectPreserved();
    expect(getSearchParams(state.location).get('pageSize')).toBe('50');

    const table = screen.getByRole('table', { name: 'Danh sách phim' });
    const titleHeader = within(table).getByRole('columnheader', { name: /Tên phim/i });
    fireEvent.click(within(titleHeader).getByRole('button'));
    expectPreserved();
    expect(getSearchParams(state.location).get('sort')).toBe('title:asc');

    act(() => {
      state.table.setSort('');
    });
    expectPreserved();
    expect(getSearchParams(state.location).get('sort')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Đặt lại bộ lọc' }));
    expectPreserved();
    expect(getSearchParams(state.location).get('status')).toBeNull();
    expect(getSearchParams(state.location).get('pageSize')).toBeNull();
  });
});

describe('DataTable: tự điều chỉnh trang vượt biên bằng replace và tránh chuyển hướng sai', () => {
  it('tự chuyển về trang cuối hợp lệ bằng replace, giữ hash/tham số và quay lại không bị lặp', () => {
    const { state, onRequest } = renderMovieTable({
      initialEntries: [
        '/admin/dashboard',
        '/admin/movies?tab=list&page=5&status=showing#table-top',
      ],
      resolveResponse: (query) => ({
        loading: false,
        error: null,
        data: query.page <= 3 ? [SAMPLE_ROWS[0]] : [],
        meta: {
          page: query.page,
          pageSize: query.pageSize,
          total: 45,
          totalPages: 3,
        },
      }),
    });

    expect(state.table.query.page).toBe(3);
    expect(state.location.hash).toBe('#table-top');

    const params = getSearchParams(state.location);
    expect(params.get('page')).toBe('3');
    expect(params.get('tab')).toBe('list');
    expect(params.get('status')).toBe('showing');

    expect(onRequest).toHaveBeenCalledTimes(2);
    expect(onRequest).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ page: 5, status: 'showing' }),
    );
    expect(onRequest).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ page: 3, status: 'showing' }),
    );

    act(() => {
      state.navigate(-1);
    });

    expect(state.location.pathname).toBe('/admin/dashboard');
    expect(screen.getByText('Trang tổng quan')).toBeInTheDocument();
  });

  it('tự chuyển về trang 1 bằng replace khi totalPages bằng 0 và không gây vòng lặp', () => {
    const { state, onRequest } = renderMovieTable({
      initialEntries: ['/admin/dashboard', '/admin/movies?tab=list&page=4#empty-top'],
      resolveResponse: (query) => ({
        loading: false,
        error: null,
        data: [],
        meta: {
          page: query.page,
          pageSize: query.pageSize,
          total: 0,
          totalPages: 0,
        },
      }),
    });

    expect(state.table.query.page).toBe(1);
    expect([null, '1']).toContain(getSearchParams(state.location).get('page'));
    expect(getSearchParams(state.location).get('tab')).toBe('list');
    expect(state.location.hash).toBe('#empty-top');

    expect(onRequest).toHaveBeenCalledTimes(2);
    expect(onRequest).toHaveBeenNthCalledWith(1, expect.objectContaining({ page: 4 }));
    expect(onRequest).toHaveBeenNthCalledWith(2, expect.objectContaining({ page: 1 }));

    expect(screen.getByRole('button', { name: 'Trang trước' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Trang sau' })).toBeDisabled();

    act(() => {
      state.navigate(-1);
    });

    expect(state.location.pathname).toBe('/admin/dashboard');
    expect(screen.getByText('Trang tổng quan')).toBeInTheDocument();
  });

  it('không tự chuyển trang khi đang tải hoặc khi có lỗi và cho phép thử lại đúng trang hiện tại', () => {
    const loadingView = renderMovieTable({
      initialEntries: ['/admin/movies?page=5'],
      resolveResponse: () => ({
        loading: true,
        error: null,
        data: [],
        meta: { page: 5, pageSize: 20, total: 10, totalPages: 1 },
      }),
    });

    expect(loadingView.state.table.query.page).toBe(5);
    expect(getSearchParams(loadingView.state.location).get('page')).toBe('5');
    expect(loadingView.onRequest).toHaveBeenCalledTimes(1);
    loadingView.unmount();

    const { state, onRequest } = renderMovieTable({
      initialEntries: ['/admin/movies?page=5'],
      resolveResponse: (query, attempt) => {
        if (attempt === 0) {
          return {
            loading: false,
            error: new Error('Mất kết nối máy chủ.'),
            data: [],
            meta: { page: query.page, pageSize: query.pageSize, total: 0, totalPages: 0 },
          };
        }

        return {
          loading: false,
          error: null,
          data: [SAMPLE_ROWS[0]],
          meta: { page: query.page, pageSize: query.pageSize, total: 100, totalPages: 5 },
        };
      },
    });

    expect(screen.getByRole('alert')).toHaveTextContent('Mất kết nối máy chủ.');
    expect(state.table.query.page).toBe(5);
    expect(getSearchParams(state.location).get('page')).toBe('5');
    expect(onRequest).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));

    expect(onRequest).toHaveBeenCalledTimes(2);
    expect(onRequest).toHaveBeenNthCalledWith(2, expect.objectContaining({ page: 5 }));
    expect(state.table.query.page).toBe(5);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Đào, Phở và Piano')).toBeInTheDocument();
  });

  it('không tự chuyển trang khi meta bị cũ và chỉ chuyển hướng khi nhận meta tươi', () => {
    const { state, onRequest } = renderMovieTable({
      initialEntries: ['/admin/dashboard', '/admin/movies?page=5'],
      resolveResponse: (query) => {
        if (query.page === 5) {
          return {
            loading: false,
            error: null,
            data: SAMPLE_ROWS,
            meta: { page: 1, pageSize: 20, total: 15, totalPages: 1 },
          };
        }

        return {
          loading: false,
          error: null,
          data: [SAMPLE_ROWS[1]],
          meta: { page: query.page, pageSize: query.pageSize, total: 35, totalPages: 2 },
        };
      },
    });

    expect(state.table.query.page).toBe(5);
    expect(getSearchParams(state.location).get('page')).toBe('5');
    expect(onRequest).toHaveBeenCalledTimes(1);

    act(() => {
      state.setResponse({
        loading: false,
        error: null,
        data: [],
        meta: { page: 5, pageSize: 20, total: 35, totalPages: 2 },
      });
    });

    expect(state.table.query.page).toBe(2);
    expect(getSearchParams(state.location).get('page')).toBe('2');
    expect(onRequest).toHaveBeenCalledTimes(2);
    expect(onRequest).toHaveBeenNthCalledWith(2, expect.objectContaining({ page: 2 }));

    act(() => {
      state.navigate(-1);
    });

    expect(state.location.pathname).toBe('/admin/dashboard');
    expect(screen.getByText('Trang tổng quan')).toBeInTheDocument();
  });
});

describe('DataTable: hiển thị ô boolean mặc định và giữ nguyên render tùy biến', () => {
  it('hiển thị Có/Không cho cột boolean mặc định và giữ nguyên render tùy biến', () => {
    const rows = [
      {
        id: 'movie-1',
        title: 'Đào, Phở và Piano',
        isActive: true,
        isFeatured: true,
        note: null,
        ticketCount: 0,
      },
      {
        id: 'movie-2',
        title: 'Mai',
        isActive: false,
        isFeatured: false,
        note: '',
        ticketCount: 12,
      },
    ];

    renderMovieTable({
      columns: [
        { key: 'title', label: 'Tên phim' },
        { key: 'isActive', label: 'Đang hoạt động' },
        {
          key: 'isFeatured',
          label: 'Nổi bật',
          render: (row) => (row.isFeatured ? 'Phim nổi bật' : 'Phim thường'),
        },
        { key: 'note', label: 'Ghi chú' },
        { key: 'ticketCount', label: 'Số vé' },
      ],
      filters: [],
      searchKey: undefined,
      resolveResponse: (query) => ({
        loading: false,
        error: null,
        data: rows,
        meta: { page: query.page, pageSize: query.pageSize, total: 2, totalPages: 1 },
      }),
    });

    const table = screen.getByRole('table', { name: 'Danh sách phim' });
    const tableRows = within(table).getAllByRole('row');
    expect(tableRows).toHaveLength(3);

    const firstRowCells = within(tableRows[1]).getAllByRole('cell');
    expect(firstRowCells.map((cell) => cell.textContent)).toEqual([
      'Đào, Phở và Piano',
      'Có',
      'Phim nổi bật',
      '—',
      '0',
    ]);

    const secondRowCells = within(tableRows[2]).getAllByRole('cell');
    expect(secondRowCells.map((cell) => cell.textContent)).toEqual([
      'Mai',
      'Không',
      'Phim thường',
      '—',
      '12',
    ]);
  });
});

describe('DataTable: ẩn khoảng kết quả và vô hiệu hóa phân trang khi đang tải hoặc lỗi', () => {
  it('ẩn khoảng kết quả và vô hiệu hóa toàn bộ phân trang gồm kích thước trang khi đang tải', () => {
    renderMovieTable({
      initialEntries: ['/admin/movies?page=2'],
      resolveResponse: () => ({
        loading: true,
        error: null,
        data: [],
        meta: { page: 2, pageSize: 20, total: 55, totalPages: 3 },
      }),
    });

    expect(screen.getByRole('status')).toBeInTheDocument();
    expectPaginationControlsDisabled();
  });

  it('ẩn khoảng kết quả và vô hiệu hóa phân trang khi lỗi, bật lại sau khi thử lại thành công', () => {
    renderMovieTable({
      initialEntries: ['/admin/movies?page=2'],
      resolveResponse: (query, attempt) => {
        if (attempt === 0) {
          return {
            loading: false,
            error: new Error('Không thể tải danh sách phim.'),
            data: [],
            meta: { page: 2, pageSize: 20, total: 55, totalPages: 3 },
          };
        }

        return {
          loading: false,
          error: null,
          data: SAMPLE_ROWS,
          meta: { page: query.page, pageSize: query.pageSize, total: 55, totalPages: 3 },
        };
      },
    });

    expect(screen.getByRole('alert')).toHaveTextContent('Không thể tải danh sách phim.');
    expectPaginationControlsDisabled();

    const retryButton = screen.getByRole('button', { name: 'Thử lại' });
    expect(retryButton).toBeEnabled();
    fireEvent.click(retryButton);

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText(/Hiển thị 21[–-]40 trên 55 kết quả/)).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Số dòng mỗi trang' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Trang trước' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Trang sau' })).toBeEnabled();
  });
});
