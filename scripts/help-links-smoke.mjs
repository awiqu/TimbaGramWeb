import assert from 'node:assert/strict';

// Run against the built documentation (npm run preview -w docs -- --port 5181).
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, headless: true, args: ['--no-sandbox'] });
const base = process.env.DOCS_SMOKE_URL || 'http://localhost:5181/site/';
const errors = [];

async function makePage(options = {}, init) {
  const context = await browser.newContext(options);
  await context.route('https://example.test/**', route => route.fulfill({ contentType: 'text/html', body: '<title>External destination</title>' }));
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base);
  await page.waitForFunction(() => window.__VITEPRESS__ === true);
  await page.locator('.help-links').waitFor();
  return page;
}

async function externalLink(page, href = 'https://example.test/help') {
  await page.waitForFunction(() => window.__VITEPRESS__ === true);
  await page.evaluate(href => {
    const link = document.createElement('a');
    link.id = 'external-test-link';
    link.href = href;
    link.textContent = 'External test link';
    document.querySelector('.help-links').append(link);
  }, href);
  await page.locator('#external-test-link').click();
}

try {
  const desktop = await makePage();
  await desktop.getByRole('link', { name: 'Первые шаги' }).click();
  await desktop.waitForURL('**/site/guide/getting-started.html');
  await desktop.locator('.VPDoc h1').waitFor();
  assert.match(await desktop.locator('.VPDoc h1').innerText(), /Быстрый старт/);
  await desktop.goto(base);
  const popupPromise = desktop.waitForEvent('popup');
  await externalLink(desktop);
  const popup = await popupPromise;
  await popup.waitForURL('https://example.test/help');
  assert.equal(await popup.evaluate(() => window.opener), null, 'external destination has no access to the opener');
  assert.equal(new URL(desktop.url()).pathname, '/site/', 'desktop keeps the documentation open');

  for (const throws of [false, true]) {
    const blocked = await makePage({}, throws
      ? () => { window.open = () => { throw new Error('Blocked popup'); }; }
      : () => { window.open = () => null; });
    await externalLink(blocked);
    await blocked.waitForURL('https://example.test/help');
  }

  const telegram = await makePage({ userAgent: 'Mozilla/5.0 Telegram WebView', viewport: { width: 390, height: 844 } });
  let documentNavigation = false;
  telegram.on('request', request => {
    if (request.isNavigationRequest() && request.url().endsWith('/guide/getting-started.html')) documentNavigation = true;
  });
  await telegram.getByRole('link', { name: 'Первые шаги' }).click();
  await telegram.locator('.VPDoc h1').waitFor();
  assert.equal(documentNavigation, true, 'Telegram uses a real document navigation for the guide');
  await telegram.goBack();
  await telegram.locator('.help-links').waitFor();
  await externalLink(telegram);
  await telegram.waitForURL('https://example.test/help');

  const miniApp = await makePage({}, () => {
    window.__openedLinks = [];
    window.Telegram = { WebApp: {
      initData: 'test-mini-app',
      openLink: url => window.__openedLinks.push(['web', url]),
      openTelegramLink: url => window.__openedLinks.push(['telegram', url]),
    } };
  });
  await externalLink(miniApp);
  await miniApp.locator('#external-test-link').evaluate(link => link.remove());
  await externalLink(miniApp, 'https://t.me/example');
  assert.deepEqual(await miniApp.evaluate(() => window.__openedLinks), [
    ['web', 'https://example.test/help'], ['telegram', 'https://t.me/example'],
  ], 'Mini Apps use Telegram native link methods');
  await miniApp.evaluate(() => { window.Telegram.WebApp.openLink = () => { throw new Error('Unsupported native method'); }; });
  await miniApp.locator('#external-test-link').evaluate(link => link.remove());
  await externalLink(miniApp);
  await miniApp.waitForURL('https://example.test/help');
  assert.deepEqual(errors, [], 'documentation has no unhandled browser errors');
  console.log('Help links smoke passed: first steps, mobile Telegram navigation, external links, native methods, blocked and throwing popups.');
} finally {
  await browser.close();
}
