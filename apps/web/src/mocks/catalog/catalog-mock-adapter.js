import { ApiError } from '@/lib/api-error';
import {
  CINEMAS,
  GENRES,
  MOVIES,
  ROOMS,
  createCatalogShowtimes,
} from '@/mocks/catalog/catalog-fixtures.js';
import {
  DEFAULT_MOVIE_PAGE,
  DEFAULT_MOVIE_PAGE_SIZE,
  filterMovies,
  getMovieSuggestions,
  normalizeSearch,
  normalizeUuid,
} from '@/features/catalog/movie-filters.js';
import {
  filterPublicShowtimes,
  validateShowtimeFilters,
} from '@/features/catalog/showtime-filters.js';

const MOCK_SYNOPSES = Object.freeze({
  'Mùa Hè Trên Phố Cổ':
    'Trở về căn nhà cũ giữa lòng phố cổ vào kỳ nghỉ hè, Minh tìm lại ký ức tuổi thơ cùng những bức thư chưa gửi của gia đình qua ba thế hệ.',
  'Biên Giới Sao Hỏa':
    'Giữa cơn bão bụi sao Hỏa, phi hành gia trẻ băng qua vùng đất đỏ để giải cứu trạm nghiên cứu.',
  'Nhà Có Chín Cái Bóng':
    'Một gia đình dọn về ngôi biệt thự ven đồi và nhận ra những chiếc bóng trong hành lang không khớp với số người đang sống dưới mái nhà.',
  'Tiệm Bánh Của Mây':
    'Cô bé Mây cùng chú mèo béo mở tiệm bánh nhỏ trên tầng mây, mang từng ổ bánh ấm nóng giúp cư dân bầu trời hóa giải nỗi buồn.',
  'Đại Náo Phố Ăn Vặt':
    'Hai đầu bếp đường phố vốn là kỳ phùng địch thủ buộc phải bắt tay giải cứu khu chợ đêm trước âm mưu thâu tóm đầy bất ngờ.',
  'Con Đường Cuối Tháng Chạp':
    'Trên chuyến xe đường dài trở về quê đón Tết, bốn hành khách xa lạ dần mở lòng về những lựa chọn đã thay đổi cuộc đời họ.',
  'Hải Đăng Không Ngủ':
    'Người gác hải đăng mới đến hòn đảo sương mù phát hiện cuốn nhật ký cũ ghi lại những con tàu biến mất vào đúng nửa đêm.',
  'Bản Nhạc Dưới Mưa':
    'Giữa những buổi chiều mưa Sài Gòn, một nhạc công dương cầm và cô thợ sửa đàn cùng nhau hoàn thiện bản giao hưởng dang dở.',
  'Robot Nhỏ Và Vườn Sao':
    'Chú robot làm vườn bị bỏ quên trên hành tinh xanh học cách nuôi dưỡng hạt giống ánh sáng cuối cùng để thắp lại bầu trời đêm.',
  'Đêm Trước Bình Minh':
    'Chỉ còn sáu giờ trước phiên tòa quyết định, điều tra viên kỳ cựu phải bảo vệ nhân chứng duy nhất giữa vòng vây truy đuổi nghẹt thở.',
  'Chuyến Tàu Cuối Hạ':
    'Hai người bạn thân gặp lại trên chuyến tàu ven biển cuối mùa hè, khép lại lời hứa tuổi đôi mươi bằng một hành trình đáng nhớ.',
  'Cú Nhảy Mùa Đông':
    'Đội trượt tuyết nghiệp dư của thị trấn nhỏ quyết tâm chinh phục giải đấu lớn bằng sự hài hước và tình đồng đội bền chặt.',
});

const MOCK_MOVIES = Object.freeze(
  MOVIES.map((movie) =>
    Object.freeze({
      ...movie,
      synopsis: movie.synopsis ?? MOCK_SYNOPSES[movie.title] ?? null,
    }),
  ),
);

const MOCK_MOVIE_BY_ID = new Map(MOCK_MOVIES.map((movie) => [movie.id.toLowerCase(), movie]));

function parsePage(value, fallback = 1) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : fallback;
}

function parsePageSize(value, fallback = 20) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 100 ? parsed : fallback;
}

function paginate(items, page, pageSize) {
  const total = items.length;
  const start = (page - 1) * pageSize;
  return {
    data: items.slice(start, start + pageSize),
    meta: {
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
}

export async function handleMockCatalogRequest(path, options = {}) {
  options.signal?.throwIfAborted();

  const now = options.now instanceof Date ? options.now : new Date(options.now ?? Date.now());
  const nowMs = now.getTime();
  const url = new URL(path, 'https://lumia.local');
  const pathname = url.pathname;
  const params = url.searchParams;

  if (pathname === '/genres') {
    const page = parsePage(params.get('page'), 1);
    const pageSize = parsePageSize(params.get('pageSize'), 20);
    const sorted = [...GENRES].sort((a, b) => a.name.localeCompare(b.name, 'vi'));
    return paginate(sorted, page, pageSize);
  }

  if (pathname === '/cinemas') {
    const page = parsePage(params.get('page'), 1);
    const pageSize = parsePageSize(params.get('pageSize'), 20);
    const sort = params.get('sort') || 'name:asc';
    const [field, dir] = sort.split(':');
    const factor = dir === 'desc' ? -1 : 1;
    const sorted = [...CINEMAS].sort((a, b) => {
      const primary =
        field === 'city' ? a.city.localeCompare(b.city, 'vi') : a.name.localeCompare(b.name, 'vi');
      return primary !== 0 ? primary * factor : a.id.localeCompare(b.id);
    });
    return paginate(sorted, page, pageSize);
  }

  if (pathname === '/movies') {
    return filterMovies(MOCK_MOVIES, {
      q: params.get('q') ?? undefined,
      genreId: params.get('genreId') ?? undefined,
      status: params.get('status') ?? undefined,
      sort: params.get('sort') ?? undefined,
      page: parsePage(params.get('page'), DEFAULT_MOVIE_PAGE),
      pageSize: parsePageSize(params.get('pageSize'), DEFAULT_MOVIE_PAGE_SIZE),
    });
  }

  const movieMatch = /^\/movies\/([^/]+)$/.exec(pathname);
  if (movieMatch) {
    const rawId = decodeURIComponent(movieMatch[1]);
    const normalizedId = normalizeUuid(rawId);
    if (!normalizedId) {
      throw new ApiError({
        status: 422,
        code: 'VALIDATION_ERROR',
        message: 'Mã phim không hợp lệ.',
        details: [{ field: 'id', message: 'Mã định danh phải là UUID hợp lệ.' }],
      });
    }
    const movie = MOCK_MOVIE_BY_ID.get(normalizedId);
    if (!movie) {
      throw new ApiError({
        status: 404,
        code: 'NOT_FOUND',
        message: 'Không tìm thấy phim.',
      });
    }
    return { data: movie };
  }

  if (pathname === '/search/suggestions') {
    const q = params.get('q') ?? '';
    if (Array.from(normalizeSearch(q)).length < 2) {
      throw new ApiError({
        status: 422,
        code: 'VALIDATION_ERROR',
        message: 'Từ khóa tìm kiếm phải có ít nhất 2 ký tự.',
        details: [{ field: 'q', message: 'Từ khóa tìm kiếm phải có ít nhất 2 ký tự.' }],
      });
    }
    return { data: getMovieSuggestions(MOCK_MOVIES, q) };
  }

  if (pathname === '/showtimes') {
    const rawFilters = {
      movieId: params.get('movieId'),
      cinemaId: params.get('cinemaId'),
      date: params.get('date'),
      format: params.get('format'),
      timeFrom: params.get('timeFrom'),
      timeTo: params.get('timeTo'),
    };
    const validation = validateShowtimeFilters(rawFilters);
    if (!validation.valid) {
      throw new ApiError({
        status: 422,
        code: 'VALIDATION_ERROR',
        message: 'Bộ lọc suất chiếu không hợp lệ.',
        details: validation.errors,
      });
    }

    const allShows = createCatalogShowtimes(now);
    const filtered = filterPublicShowtimes(allShows, rawFilters, { rooms: ROOMS }).filter(
      (show) => Date.parse(show.startsAt) > nowMs,
    );
    const sort = params.get('sort') || 'startsAt:asc';
    const ordered = sort === 'startsAt:desc' ? [...filtered].reverse() : filtered;
    const page = parsePage(params.get('page'), 1);
    const pageSize = parsePageSize(params.get('pageSize'), 20);
    return paginate(ordered, page, pageSize);
  }

  throw new ApiError({
    status: 404,
    code: 'NOT_FOUND',
    message: 'Không tìm thấy tài nguyên danh mục.',
  });
}
