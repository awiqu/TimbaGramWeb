// Fixture UI checks; run against Vite. No working user data or external services.
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 320, height: 640 } });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const oldPage = deferred(), secondPage = deferred(), oldStarted = deferred(), secondStarted = deferred();
let retries = 0;
const message = (id, text) => ({ id, text, chatId: 1, kind: 'text', senderId: 2, attachments: [], createdAt: Date.now() });
try {
  await page.route('**/search-regression', route => route.fulfill({ contentType: 'text/html', body: '<html><head><script type="module">import RefreshRuntime from "/@react-refresh"; RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => type => type; window.__vite_plugin_react_preamble_installed__ = true;</script><script type="module" src="/@vite/client"></script></head><body><div id="test"></div></body></html>' }));
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url()), q = url.searchParams.get('q');
    if (url.pathname.endsWith('/search')) {
      if (q === 'first' && url.searchParams.has('before')) {
        oldStarted.resolve(); await oldPage.promise;
        return route.fulfill({ json: { messages: [message(1, 'OLD PAGE')], hasMore: false } });
      }
      if (q === 'second') { secondStarted.resolve(); await secondPage.promise; }
      if (q === 'retry' && ++retries === 1) return route.fulfill({ status: 503, json: { error: 'unavailable', message: 'Temporarily unavailable' } });
      return route.fulfill({ json: q === 'first'
        ? { messages: [], hasMore: true, incomplete: true, nextBefore: 10 }
        : { messages: [message(2, q === 'second' ? 'NEW RESULT' : 'RETRIED RESULT')], hasMore: false } });
    }
    return route.fulfill({ json: { users: [] } });
  });
  await page.goto(`${process.env.SMOKE_URL || 'http://localhost:5173'}/search-regression`);
  await page.evaluate(async () => {
    const { default: React } = await import('/node_modules/.vite/deps/react.js');
    const { createRoot } = (await import('/node_modules/.vite/deps/react-dom_client.js')).default;
    const { default: ChatSearch } = await import('/src/components/ChatSearch.tsx');
    await import('/src/styles/global.css'); await import('/src/styles/redesign.css');
    function App() {
      const [, setQuery] = React.useState('');
      return React.createElement(ChatSearch, { chatId: 1, initialQuery: 'first', onClose: () => {}, onJump: () => {}, onQuery: setQuery, onDate: () => {} });
    }
    createRoot(document.getElementById('test')).render(React.createElement(App));
  });
  const more = page.getByRole('button', { name: 'Искать дальше', exact: true });
  await more.click(); await oldStarted.promise;
  const search = page.getByRole('textbox', { name: 'Поиск', exact: true });
  await search.fill('second'); await secondStarted.promise;
  oldPage.resolve();
  await page.waitForTimeout(100);
  assert.equal(await page.locator('.spinner').count(), 1, 'old pagination cannot clear the current loading state');
  assert.equal(await page.getByText('OLD PAGE', { exact: true }).count(), 0, 'old page cannot enter a new query');
  secondPage.resolve(); await page.getByText('NEW RESULT', { exact: true }).waitFor();
  await search.fill('retry');
  await page.getByRole('button', { name: 'Повторить поиск', exact: true }).click();
  await page.getByText('RETRIED RESULT', { exact: true }).waitFor();
  assert.equal(retries, 2, 'failed search can retry without changing the query');
  for (const theme of ['dark', 'light']) {
    await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `search fits 320px ${theme}`);
  }
  await page.getByRole('button', { name: 'Очистить', exact: true }).click();
  assert.equal(await search.inputValue(), '');
  assert.equal(await search.evaluate(el => el === document.activeElement), true, 'clear returns focus to search');
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ ok: true, checks: ['stale pagination', 'loading ownership', 'empty page continuation', 'retry', 'clear and focus', '320px light/dark'] }));
} finally {
  oldPage.resolve(); secondPage.resolve(); await browser.close();
}
