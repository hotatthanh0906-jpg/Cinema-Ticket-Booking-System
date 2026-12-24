// Trang chia sẻ phim: HTML tĩnh, không JavaScript. Mọi dữ liệu động đều được escape.
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);
// eslint-disable-next-line no-control-regex
const UNSAFE_URL_CHARS = /[\u0000-\u0020\u007f-\u009f\\]/;

// Bắt buộc dạng http(s)://host. new URL tự sửa các chuỗi sai như https:example.com hoặc https:///foo nên phải kiểm tra trước.
function parseHttpUrl(raw, base) {
  if (typeof raw !== 'string' || UNSAFE_URL_CHARS.test(raw)) return null;
  const absolute = /^https?:\/\/([^/?#]*)/i.exec(raw);
  if (
    raw.startsWith('/')
      ? raw.startsWith('//')
      : !absolute || !absolute[1] || absolute[1].includes('@')
  ) {
    return null;
  }
  try {
    const url = new URL(raw, base);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
      ? url
      : null;
  } catch {
    return null;
  }
}

// Chỉ tin origin http(s) được cấu hình, không bao giờ lấy từ header của request.
function trustedOrigin(webBaseUrl) {
  const url = parseHttpUrl(typeof webBaseUrl === 'string' ? webBaseUrl.trim() : webBaseUrl);
  if (!url)
    throw new Error('WEB_BASE_URL phải có dạng http(s)://host, không chứa thông tin đăng nhập');
  return url.origin;
}

// Chấp nhận URL tuyệt đối http(s) hoặc đường dẫn gốc cùng origin; còn lại bỏ ảnh.
function safePosterUrl(value, origin) {
  const url = parseHttpUrl(typeof value === 'string' ? value.trim() : value, origin);
  return url ? url.href : null;
}

// Chỉ dùng cho URL đã qua safePosterUrl. Mã hóa " và \ cùng ký tự điều khiển để không thoát khỏi url("...") trong CSS.
const cssUrl = (href) =>
  href.replace(
    // eslint-disable-next-line no-control-regex
    /["\\\u0000-\u001f\u007f]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`,
  );

// Ngày DATE giữ nguyên dạng chuỗi, không qua Date nên không lệch múi giờ.
function formatDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof value === 'string' ? value : '');
  return match ? `${match[3]}/${match[2]}/${match[1]}` : null;
}

// Cắt theo ký tự Unicode để không tạo surrogate đơn lẻ (emoji).
function truncate(text, max) {
  const chars = Array.from(text);
  return chars.length > max
    ? `${chars
        .slice(0, max - 1)
        .join('')
        .trimEnd()}…`
    : text;
}

const FILM_ICON = `<svg class="icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><rect x="3" y="4" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>`;

const STYLES = `
:root{--paper:#f6f0e4;--ink:#1f1b16;--muted:#6a6257;--rule:#d8cdb8;--teal:#1f5c5c;--teal-dark:#174646}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;background:var(--paper);color:var(--ink);font:1rem/1.65 "Segoe UI",system-ui,-apple-system,sans-serif;overflow-wrap:anywhere}
.page{max-width:60rem;margin:0 auto;padding:1.25rem 1.25rem 3rem}
.masthead{display:flex;align-items:center;gap:.6rem;padding-bottom:.9rem;border-bottom:1px solid var(--ink);color:var(--teal);font-size:.72rem;font-weight:600;letter-spacing:.22em;text-transform:uppercase}
.masthead::after{content:"";flex:1;border-bottom:1px solid var(--rule);align-self:flex-end}
.program{display:grid;grid-template-columns:minmax(0,17rem) minmax(0,1fr);gap:2.5rem;margin-top:2rem;align-items:start}
.poster{aspect-ratio:2/3;width:100%;margin:0;background:#e9dfcb;box-shadow:0 1px 2px rgba(31,27,22,.18),0 10px 24px -12px rgba(31,27,22,.4);overflow:hidden}
.art{position:relative;height:100%}
.cover{position:absolute;inset:0;background-position:center;background-size:cover;background-repeat:no-repeat}
.fallback{display:flex;flex-direction:column;justify-content:space-between;height:100%;padding:1.25rem;border:6px double var(--teal);color:var(--teal);text-align:center}
.fallback strong{font:700 1.5rem/1.2 Cambria,"Times New Roman",serif;color:var(--ink);overflow:hidden}
.fallback .icon{width:2rem;height:2rem;margin:0 auto}
h1{margin:0 0 .75rem;font:700 clamp(1.9rem,5vw,3rem)/1.12 Cambria,"Times New Roman",serif;letter-spacing:-.01em}
.original{margin:0 0 1rem;color:var(--muted);font:italic 1.1rem Cambria,"Times New Roman",serif}
.meta{display:flex;flex-wrap:wrap;gap:.35rem 1.25rem;margin:1rem 0;padding:.8rem 0;border-block:1px solid var(--rule);list-style:none;color:var(--muted);font-size:.92rem}
.meta li{display:flex;gap:.4rem}
.meta b{color:var(--ink);font-weight:600}
.genres{display:flex;flex-wrap:wrap;gap:.5rem;margin:0 0 1.25rem;padding:0;list-style:none}
.genres li{padding:.15rem .7rem;border:1px solid var(--teal);border-radius:99px;color:var(--teal);font-size:.82rem}
h2{margin:0 0 .4rem;color:var(--teal);font-size:.72rem;letter-spacing:.2em;text-transform:uppercase}
.synopsis{margin:0 0 2rem;max-width:42rem;white-space:pre-line}
.cta{display:flex;align-items:center;justify-content:space-between;gap:1rem;width:100%;padding:1rem 1.4rem;background:var(--teal);color:#fff;font-weight:600;text-decoration:none;border-radius:2px;transition:background .15s}
.cta:hover{background:var(--teal-dark)}
a:focus-visible{outline:3px solid var(--ink);outline-offset:3px}
.notice{max-width:32rem;margin:15vh auto 0;text-align:center}
.notice h1{font-size:2rem}.notice p{color:var(--muted)}
.notice code{display:inline-block;padding:.1rem .5rem;background:#e9dfcb;font-size:.9rem}
@media(max-width:44rem){.program{grid-template-columns:1fr;gap:1.25rem;margin-top:1.25rem}.poster{max-width:12rem;margin:0 auto}.meta{margin:.75rem 0;padding:.6rem 0}.synopsis{margin-bottom:1.25rem}}
@media(max-width:24rem){.page{padding:1rem 1rem 2rem}.cta{padding:.9rem 1rem}}`;

function layout({ title, description, head = '', body }) {
  return `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
${head}<style>${STYLES}</style>
</head>
<body>
<div class="page">
<div class="masthead">${FILM_ICON}<span>Chương trình phim</span></div>
${body}
</div>
</body>
</html>
`;
}

export function renderMovieShare(movie, webBaseUrl) {
  const origin = trustedOrigin(webBaseUrl);
  const id = encodeURIComponent(movie.id);
  const shareUrl = `${origin}/share/movies/${id}`;
  const detailUrl = `${origin}/movies/${id}`;
  const title = String(movie.title ?? '').trim() || 'Phim chưa có tên';
  const synopsis = String(movie.synopsis ?? '').trim();
  const description = truncate(synopsis.replace(/\s+/g, ' ') || `Thông tin phim ${title}.`, 160);
  const poster = safePosterUrl(movie.posterUrl, origin);
  const originalTitle = String(movie.originalTitle ?? '').trim();
  const duration = Number(movie.durationMinutes);
  const ageRating = String(movie.ageRating ?? '').trim();
  const releaseDate = formatDate(movie.releaseDate);
  const genres = (Array.isArray(movie.genres) ? movie.genres : []).filter((g) => g?.name);

  const facts = [
    Number.isInteger(duration) && duration > 0 && ['Thời lượng', `${duration} phút`],
    ageRating && ['Phân loại', ageRating],
    releaseDate && ['Khởi chiếu', releaseDate],
  ].filter(Boolean);

  const head = [
    `<link rel="canonical" href="${escapeHtml(shareUrl)}">`,
    `<meta property="og:title" content="${escapeHtml(title)}">`,
    `<meta property="og:description" content="${escapeHtml(description)}">`,
    '<meta property="og:type" content="video.movie">',
    `<meta property="og:url" content="${escapeHtml(shareUrl)}">`,
    ...(poster
      ? [
          `<meta property="og:image" content="${escapeHtml(poster)}">`,
          `<meta property="og:image:alt" content="${escapeHtml(`Áp phích phim ${title}`)}">`,
        ]
      : []),
  ].join('\n');

  // Đặt lớp ảnh nền CSS phủ lên nền dự phòng tĩnh để khi URL 404 hoặc lỗi tải không hiện biểu tượng ảnh hỏng.
  const artwork = poster
    ? `<div class="art" role="img" aria-label="${escapeHtml(`Áp phích phim ${title}`)}"><div class="fallback" aria-hidden="true">${FILM_ICON}<strong>${escapeHtml(truncate(title, 80))}</strong><span></span></div><span class="cover" style="${escapeHtml(`background-image:url("${cssUrl(poster)}")`)}"></span></div>`
    : `<div class="fallback" role="img" aria-label="${escapeHtml(`Phim ${title} chưa có áp phích`)}">${FILM_ICON}<strong>${escapeHtml(truncate(title, 80))}</strong><span>Chưa có áp phích</span></div>`;

  const body = `<main class="program">
<figure class="poster">${artwork}</figure>
<article>
<h1>${escapeHtml(title)}</h1>
${originalTitle && originalTitle !== title ? `<p class="original">${escapeHtml(originalTitle)}</p>` : ''}
${facts.length ? `<ul class="meta">${facts.map(([k, v]) => `<li>${k}: <b>${escapeHtml(v)}</b></li>`).join('')}</ul>` : ''}
${genres.length ? `<ul class="genres" aria-label="Thể loại">${genres.map((g) => `<li>${escapeHtml(g.name)}</li>`).join('')}</ul>` : ''}
<h2>Nội dung</h2>
<p class="synopsis">${escapeHtml(synopsis || 'Nội dung phim đang được cập nhật.')}</p>
<a class="cta" href="${escapeHtml(detailUrl)}"><span>Xem chi tiết và lịch chiếu</span><span aria-hidden="true">→</span></a>
</article>
</main>`;

  return layout({ title: `${title} | Chương trình phim`, description, head: `${head}\n`, body });
}

const ERRORS = {
  404: ['Không tìm thấy phim', 'Phim này không tồn tại hoặc đã được gỡ khỏi chương trình.'],
  422: ['Liên kết không hợp lệ', 'Đường dẫn chia sẻ không đúng. Vui lòng kiểm tra lại liên kết.'],
  500: ['Đã xảy ra lỗi', 'Hệ thống tạm thời không thể hiển thị trang này. Vui lòng thử lại sau.'],
};

export function renderShareError(status, requestId) {
  const code = ERRORS[status] ? status : 500;
  const [heading, message] = ERRORS[code];
  const reference =
    code === 500 && requestId ? `<p>Mã yêu cầu: <code>${escapeHtml(requestId)}</code></p>` : '';
  return layout({
    title: `${heading} | Chương trình phim`,
    description: message,
    head: '<meta name="robots" content="noindex">\n',
    body: `<main class="notice"><h1>${heading}</h1><p>${message}</p>${reference}</main>`,
  });
}
