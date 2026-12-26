import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer } from 'vite';

// Isolated browser profile and mock HTTP server: no real account, database or .env.
const webRoot = fileURLToPath(new URL('../../', import.meta.url));
const executable = [
  process.env.CHROME_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
].find((candidate) => candidate && existsSync(candidate));
assert.ok(executable, 'Set CHROME_PATH to an installed Chromium/Edge executable.');

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function until(check, label, timeout = 10_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check()) return;
    await delay(25);
  }
  throw new Error(`Timed out: ${label}`);
}

class DevTools {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 0;
    this.pending = new Map();
    socket.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data);
      const task = this.pending.get(message.id);
      if (!task) return;
      this.pending.delete(message.id);
      clearTimeout(task.timer);
      if (message.error) task.reject(new Error(message.error.message));
      else task.resolve(message.result);
    });
  }

  send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++this.nextId;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`DevTools timeout: ${method}`));
      }, 25_000);
      this.pending.set(id, { resolve, reject, timer });
      this.socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }

  async evaluate(sessionId, expression) {
    const result = await this.send(
      'Runtime.evaluate',
      {
        expression: `(async () => { ${expression} })()`,
        awaitPromise: true,
        returnByValue: true,
      },
      sessionId,
    );
    if (result.exceptionDetails) {
      throw new Error(
        result.exceptionDetails.exception?.description ?? 'Browser evaluation failed.',
      );
    }
    return result.result.value;
  }
}

const state = {
  user: null,
  refreshCalls: 0,
  profileCalls: 0,
  sequence: 0,
  refreshGate: null,
  profileGate: null,
  expireNextProfile: false,
};
const token = () => `test-only-${state.user}-${state.sequence}`;
const server = await createServer({
  root: webRoot,
  configFile: path.join(webRoot, 'vite.config.js'),
  envFile: false,
  server: { host: '127.0.0.1', port: 0, strictPort: true },
  plugins: [
    {
      name: 'auth-session-smoke-mocks',
      configureServer(vite) {
        vite.middlewares.use((request, response, next) => {
          if (!request.url.startsWith('/api/v1/')) return next();
          async function handle() {
            response.setHeader('Content-Type', 'application/json');
            response.setHeader('Cache-Control', 'no-store');
            const fail = (code) => {
              response.statusCode = 401;
              response.end(
                JSON.stringify({ error: { code, message: 'Phiên không hợp lệ.', details: [] } }),
              );
            };
            if (request.url === '/api/v1/auth/refresh') {
              state.refreshCalls++;
              if (state.refreshGate) await state.refreshGate.promise;
              if (!state.user) return fail('UNAUTHENTICATED');
              state.sequence++;
              response.setHeader(
                'Set-Cookie',
                `refresh_token=test-only-cookie-${state.sequence}; HttpOnly; Secure; SameSite=Strict; Path=/api/v1/auth`,
              );
              response.end(JSON.stringify({ data: { accessToken: token() } }));
            } else if (request.url === '/api/v1/auth/login') {
              state.user = 'user-b';
              state.sequence++;
              response.setHeader(
                'Set-Cookie',
                `refresh_token=test-only-cookie-${state.sequence}; HttpOnly; Secure; SameSite=Strict; Path=/api/v1/auth`,
              );
              response.end(
                JSON.stringify({ data: { accessToken: token(), user: { fullName: 'User B' } } }),
              );
            } else if (request.url === '/api/v1/auth/logout') {
              state.user = null;
              response.setHeader(
                'Set-Cookie',
                'refresh_token=; Max-Age=0; HttpOnly; Secure; SameSite=Strict; Path=/api/v1/auth',
              );
              response.statusCode = 204;
              response.end();
            } else if (request.url === '/api/v1/users/me') {
              state.profileCalls++;
              if (state.expireNextProfile) {
                state.expireNextProfile = false;
                return fail('TOKEN_EXPIRED');
              }
              const user = state.user;
              if (state.profileGate) await state.profileGate.promise;
              if (!user) return fail('UNAUTHENTICATED');
              response.end(JSON.stringify({ data: { fullName: user } }));
            } else {
              response.statusCode = 404;
              response.end(
                JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Không tìm thấy.' } }),
              );
            }
          }
          handle().catch(() => {
            if (!response.writableEnded) {
              response.statusCode = 500;
              response.end();
            }
          });
        });
      },
    },
  ],
});

const profile = await mkdtemp(path.join(tmpdir(), 'cinema-auth-browser-'));
let browser;
let tools;
const passed = [];

try {
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = spawn(
    executable,
    [
      '--headless=new',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      'about:blank',
    ],
    { windowsHide: true, stdio: 'ignore' },
  );
  let launchError;
  browser.on('error', (error) => {
    launchError = error;
  });
  let debug;
  await until(async () => {
    if (launchError) throw launchError;
    try {
      debug = (await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).trim().split('\n');
      return true;
    } catch {
      return false;
    }
  }, 'browser startup');
  const socket = new WebSocket(`ws://127.0.0.1:${debug[0]}${debug[1]}`);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  tools = new DevTools(socket);
  const { browserContextId } = await tools.send('Target.createBrowserContext');

  async function openTab() {
    const { targetId } = await tools.send('Target.createTarget', {
      url: 'about:blank',
      browserContextId,
    });
    const { sessionId } = await tools.send('Target.attachToTarget', { targetId, flatten: true });
    await tools.send('Page.enable', {}, sessionId);
    await tools.send('Page.navigate', { url: origin }, sessionId);
    await until(
      () => tools.evaluate(sessionId, "return document.readyState === 'complete';"),
      'page load',
    );
    await tools.evaluate(
      sessionId,
      `
      window.sessionTest = {
        api: await import('/src/lib/api.js'), auth: await import('/src/lib/auth.js'),
        query: await import('/src/lib/query-client.js'), sync: await import('/src/lib/auth-sync-runtime.js'),
      };
      await sessionTest.api.initializeAuth();
      return true;
    `,
    );
    return sessionId;
  }

  const first = await openTab();
  const second = await openTab();

  const screenshots = path.resolve(webRoot, '../../test-results');
  await mkdir(screenshots, { recursive: true });
  await tools.send('Page.bringToFront', {}, first);
  for (const width of [360, 768, 1280]) {
    await tools.send(
      'Emulation.setDeviceMetricsOverride',
      {
        width,
        height: 800,
        deviceScaleFactor: 1,
        mobile: false,
      },
      first,
    );
    const ui = await tools.evaluate(
      first,
      `
      await document.fonts.ready;
      const heading = document.querySelector('h1');
      const menu = document.querySelector('nav a');
      const logo = document.querySelector('a[aria-label="Lumia — Trang chủ"] img');
      await logo.decode();
      return {
        dark: document.documentElement.classList.contains('dark'),
        background: getComputedStyle(document.body).backgroundColor,
        foreground: getComputedStyle(document.body).color,
        secondary: getComputedStyle(document.querySelector('main p')).color,
        heading: getComputedStyle(heading).fontFamily,
        menu: getComputedStyle(menu).fontFamily,
        numeric: getComputedStyle(document.body).fontVariantNumeric,
        fontsLoaded: document.fonts.check('700 24px "Exo 2"', 'Phim đang chiếu') && document.fonts.check('400 16px "Inter"', 'Nội dung tiếng Việt'),
        logoLoaded: logo.naturalWidth > 0,
        overflow: document.documentElement.scrollWidth > innerWidth,
      };
    `,
    );
    assert.equal(ui.dark, true);
    assert.equal(ui.background, 'rgb(11, 11, 11)');
    assert.equal(ui.foreground, 'rgb(229, 231, 235)');
    assert.equal(ui.secondary, 'rgb(156, 163, 175)');
    assert.ok(ui.heading.includes('Exo 2'));
    assert.ok(ui.menu.includes('Inter'));
    assert.equal(ui.numeric, 'tabular-nums');
    assert.equal(ui.fontsLoaded, true);
    assert.equal(ui.logoLoaded, true);
    assert.equal(ui.overflow, false);
    const screenshot = await tools.send(
      'Page.captureScreenshot',
      { format: 'png', captureBeyondViewport: false },
      first,
    );
    await writeFile(
      path.join(screenshots, `web-dark-${width}.png`),
      Buffer.from(screenshot.data, 'base64'),
    );
  }
  passed.push('Dark palette, local fonts, logo and numeric alignment at 360/768/1280px');

  assert.equal(
    await tools.evaluate(
      first,
      `
    const trigger = document.querySelector('button[aria-label="Chọn giao diện"]');
    trigger.focus();
    return trigger.textContent === '' && trigger.getAttribute('aria-haspopup') === 'menu';
  `,
    ),
    true,
  );
  async function pressThemeKey(key, code) {
    await tools.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code }, first);
    await tools.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code }, first);
  }
  await pressThemeKey('ArrowDown', 'ArrowDown');
  await until(
    () =>
      tools.evaluate(
        first,
        `return document.activeElement?.getAttribute('role') === 'menuitemradio';`,
      ),
    'theme menu keyboard focus',
  );
  await pressThemeKey('Enter', 'Enter');
  await until(
    () =>
      tools.evaluate(
        first,
        `
    return !document.documentElement.classList.contains('dark') &&
      document.querySelector('img[alt="Lumia"]').src.includes('lumia_logo_light.png');
  `,
      ),
    'light theme and logo',
  );
  await delay(200);
  for (const width of [360, 768, 1280]) {
    await tools.send(
      'Emulation.setDeviceMetricsOverride',
      { width, height: 800, deviceScaleFactor: 1, mobile: false },
      first,
    );
    assert.equal(
      await tools.evaluate(first, 'return document.documentElement.scrollWidth <= innerWidth;'),
      true,
    );
    const shot = await tools.send(
      'Page.captureScreenshot',
      { format: 'png', captureBeyondViewport: false },
      first,
    );
    await writeFile(
      path.join(screenshots, `web-light-${width}.png`),
      Buffer.from(shot.data, 'base64'),
    );
  }
  await tools.evaluate(
    first,
    `document.querySelector('button[aria-label="Chọn giao diện"]').focus(); return true;`,
  );
  await pressThemeKey('ArrowDown', 'ArrowDown');
  await until(
    () =>
      tools.evaluate(
        first,
        `return document.activeElement?.getAttribute('role') === 'menuitemradio';`,
      ),
    'reopen theme menu',
  );
  await pressThemeKey('ArrowDown', 'ArrowDown');
  await until(
    () => tools.evaluate(first, `return document.activeElement?.textContent.trim() === 'Tối';`),
    'dark option keyboard focus',
  );
  const themeMenuShot = await tools.send(
    'Page.captureScreenshot',
    { format: 'png', captureBeyondViewport: false },
    first,
  );
  await writeFile(
    path.join(screenshots, 'web-theme-menu.png'),
    Buffer.from(themeMenuShot.data, 'base64'),
  );
  await pressThemeKey('Enter', 'Enter');
  await until(
    () =>
      tools.evaluate(
        first,
        `
    return document.documentElement.classList.contains('dark') &&
      document.querySelector('img[alt="Lumia"]').src.includes('lumia_logo_dark.png');
  `,
      ),
    'dark theme and logo',
  );
  passed.push(
    'Icon-only theme dropdown supports keyboard choice and switches both logo assets at 360/768/1280px',
  );

  await tools.evaluate(
    first,
    'await import("/src/app/router.jsx"); history.pushState(null, "", "/movies"); window.dispatchEvent(new PopStateEvent("popstate")); return true;',
  );
  await until(
    () => tools.evaluate(first, 'return document.querySelector("h1")?.textContent === "Phim";'),
    'movie route',
  );
  await tools.evaluate(
    first,
    `document.querySelector('a[aria-label="Lumia — Trang chủ"]').click(); return true;`,
  );
  await until(
    () =>
      tools.evaluate(
        first,
        'return location.pathname === "/" && document.querySelector("h1")?.textContent === "Phim đang chiếu";',
      ),
    'logo navigation',
  );
  passed.push('Logo opens the home page in the real browser');

  await tools.evaluate(
    first,
    'history.pushState(null, "", "/admin"); window.dispatchEvent(new PopStateEvent("popstate")); return true;',
  );
  await until(
    () =>
      tools.evaluate(first, 'return document.querySelector("h1")?.textContent === "Tổng quan";'),
    'admin route',
  );
  for (const width of [360, 768, 1280]) {
    await tools.send('Page.bringToFront', {}, first);
    await tools.send(
      'Emulation.setDeviceMetricsOverride',
      { width, height: 800, deviceScaleFactor: 1, mobile: false },
      first,
    );
    assert.equal(
      await tools.evaluate(
        first,
        `
      await document.fonts.ready;
      return document.documentElement.scrollWidth <= innerWidth &&
        document.querySelector('a[aria-label="Lumia — Trang chủ"]').getAttribute('href') === '/';
    `,
      ),
      true,
    );
    const screenshot = await tools.send(
      'Page.captureScreenshot',
      { format: 'png', captureBeyondViewport: false },
      first,
    );
    await writeFile(
      path.join(screenshots, `web-dark-admin-${width}.png`),
      Buffer.from(screenshot.data, 'base64'),
    );
  }
  await tools.evaluate(
    first,
    `document.querySelector('a[aria-label="Lumia — Trang chủ"]').click(); return true;`,
  );
  await until(
    () => tools.evaluate(first, 'return location.pathname === "/";'),
    'admin logo returns home',
  );
  passed.push('Admin layout fits 360/768/1280px and its logo returns to the home page');

  state.user = 'user-a';
  state.refreshCalls = 0;
  state.refreshGate = deferred();
  const a = tools.evaluate(first, 'return sessionTest.api.refreshAccessToken();');
  await until(() => state.refreshCalls === 1, 'first refresh');
  const b = tools.evaluate(second, 'return sessionTest.api.refreshAccessToken();');
  await until(
    () => tools.evaluate(second, 'return (await navigator.locks.query()).pending.length > 0;'),
    'second tab waiting on shared lock',
  );
  state.refreshGate.resolve();
  state.refreshGate = null;
  const refreshed = await Promise.all([a, b]);
  assert.equal(refreshed[0], refreshed[1]);
  assert.equal(state.refreshCalls, 1);
  passed.push('Two real tabs share one refresh request');

  const { cookies } = await tools.send('Storage.getCookies', { browserContextId });
  const refreshCookie = cookies.find((cookie) => cookie.name === 'refresh_token');
  assert.ok(refreshCookie, 'Mock refresh cookie is present in the browser cookie jar');
  assert.equal(refreshCookie.httpOnly, true);
  assert.equal(refreshCookie.secure, true);
  assert.equal(refreshCookie.sameSite, 'Strict');
  assert.equal(refreshCookie.path, '/api/v1/auth');
  assert.equal(
    await tools.evaluate(first, "return document.cookie.includes('refresh_token');"),
    false,
  );
  passed.push('Refresh cookie has HttpOnly, Secure, SameSite=Strict and the auth path');

  for (const tab of [first, second]) {
    await tools.evaluate(
      tab,
      "sessionTest.query.queryClient.setQueryData(['users', 'me'], { data: { fullName: 'Old user' } }); return true;",
    );
  }
  await tools.evaluate(
    first,
    "await sessionTest.api.apiFetch('/auth/login', { method: 'POST', json: { email: 'test-only@example.com', password: 'test-only-password-123' } }); return true;",
  );
  await until(
    () => tools.evaluate(second, 'return sessionTest.auth.getAccessToken() === null;'),
    'remote login invalidates old token',
  );
  for (const tab of [first, second]) {
    assert.equal(
      await tools.evaluate(
        tab,
        "return sessionTest.query.queryClient.getQueryData(['users', 'me']) === undefined;",
      ),
      true,
    );
  }
  assert.ok(
    (await tools.evaluate(first, 'return sessionTest.auth.getAccessToken();')).includes('user-b'),
  );
  passed.push('Login switches actor and clears old caches in both tabs');

  await tools.evaluate(second, 'await sessionTest.api.refreshAccessToken(); return true;');
  state.expireNextProfile = true;
  state.refreshCalls = 0;
  state.profileCalls = 0;
  const retried = await tools.evaluate(second, "return sessionTest.api.apiFetch('/users/me');");
  assert.equal(retried.data.fullName, 'user-b');
  assert.equal(state.refreshCalls, 1);
  assert.equal(state.profileCalls, 2);
  passed.push('Expired access token refreshes and retries the original request once');

  state.profileGate = deferred();
  state.profileCalls = 0;
  const oldProfile = tools.evaluate(
    second,
    "try { await sessionTest.api.apiFetch('/users/me'); return 'unexpected-success'; } catch (error) { return error.name; }",
  );
  await until(() => state.profileCalls === 1, 'profile request in flight');
  await tools.evaluate(
    first,
    "await sessionTest.api.apiFetch('/auth/logout', { method: 'POST' }); return true;",
  );
  state.profileGate.resolve();
  state.profileGate = null;
  assert.equal(await oldProfile, 'AbortError');
  await until(
    () => tools.evaluate(second, 'return sessionTest.auth.getAccessToken() === null;'),
    'remote logout',
  );
  assert.equal(await tools.evaluate(first, 'return sessionTest.auth.getAccessToken();'), null);
  passed.push('Logout discards in-flight data from the old session');

  for (const tab of [first, second]) {
    assert.equal(
      await tools.evaluate(
        tab,
        `
      const values = [...Object.values(localStorage), ...Object.values(sessionStorage)];
      return !values.some((value) => value.includes('test-only-'));
    `,
      ),
      true,
    );
    assert.equal(
      await tools.evaluate(
        tab,
        `
      const cookies = await window.cookieStore?.getAll?.() ?? [];
      return !document.cookie.includes('refresh_token') && !cookies.some((cookie) => cookie.name === 'refresh_token');
    `,
      ),
      true,
    );
  }
  passed.push('Access tokens stay out of Web Storage and logout removes the refresh cookie');

  for (const tab of [first, second]) {
    assert.equal(
      await tools.evaluate(
        tab,
        'sessionTest.sync.disposeAuthSyncRuntime(); sessionTest.sync.disposeAuthSyncRuntime(); return true;',
      ),
      true,
    );
  }
  passed.push('Runtime disposal is safe in both tabs');

  const unsupported = await openTab();
  state.refreshCalls = 0;
  state.user = 'user-b';
  assert.equal(
    await tools.evaluate(
      unsupported,
      `
    sessionTest.sync.disposeAuthSyncRuntime();
    Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
    if (sessionTest.sync.getAuthSyncRuntime() !== null) return false;
    const tokens = await Promise.all([sessionTest.api.refreshAccessToken(), sessionTest.api.refreshAccessToken()]);
    return tokens[0] === tokens[1];
  `,
    ),
    true,
  );
  assert.equal(state.refreshCalls, 1);
  passed.push('Browser without Web Locks still coalesces refreshes within its tab');

  const blocked = await openTab();
  assert.equal(
    await tools.evaluate(
      blocked,
      `
    sessionTest.sync.disposeAuthSyncRuntime();
    Object.defineProperty(window, 'localStorage', { configurable: true, get() {
      throw new DOMException('test-only-storage-detail', 'SecurityError');
    } });
    try { await sessionTest.api.apiFetch('/users/me'); return false; }
    catch (error) { return error.name === 'ApiError' && !error.message.includes('test-only-storage-detail'); }
  `,
    ),
    true,
  );
  passed.push('Blocked storage returns a controlled error without leaking browser details');

  process.stdout.write(`${JSON.stringify({ browser: 'Chromium/Edge', passed }, null, 2)}\n`);
  await tools.send('Target.disposeBrowserContext', { browserContextId });
} finally {
  state.refreshGate?.resolve();
  state.profileGate?.resolve();
  if (tools) {
    await tools.send('Browser.close').catch(() => {});
    tools.socket.close();
  }
  if (browser && browser.exitCode === null) {
    await Promise.race([new Promise((resolve) => browser.once('exit', resolve)), delay(2_000)]);
    if (browser.exitCode === null) browser.kill();
  }
  await server.close();
  // Only remove the temporary profile created by this script.
  assert.equal(path.dirname(path.resolve(profile)), path.resolve(tmpdir()));
  assert.ok(path.basename(profile).startsWith('cinema-auth-browser-'));
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
}
