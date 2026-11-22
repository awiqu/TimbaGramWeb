// node --import tsx scripts/gifts-smoke.mjs
// Playwright and Chromium are required. The API and Vite bind only to loopback.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createSession } from '../server/src/auth.ts';
import { buildApp } from '../server/src/app.ts';
import { config } from '../server/src/config.ts';
import { db } from '../server/src/db.ts';
import { seedLegacyGiftFixtures } from '../server/test/giftFixtures.ts';
import { attachSocket } from '../server/src/socket.ts';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'timba-gifts-ui-'));
const output = process.env.SMOKE_OUTPUT;
if (output) fs.mkdirSync(output, { recursive: true });
const base = 'http://127.0.0.1:5186';
const errors = [];
let app, io, vite, browser;

async function response(method, url, cookie, payload) {
  const res = await app.inject({ method, url, headers: { cookie }, payload });
  assert.equal(res.statusCode, 200, `${method} ${url}: ${res.body}`);
  return res;
}

async function user(suffix, balance) {
  const username = `gifts_${suffix}`;
  const res = await app.inject({
    method: 'POST', url: '/api/auth/register', remoteAddress: `10.37.0.${++user.count}`,
    payload: { username, firstName: suffix, password: 'fixture-password' },
  });
  assert.equal(res.statusCode, 200, res.body);
  const id = res.json().id;
  db.prepare('UPDATE users SET email = ?, email_verified_at = ? WHERE id = ?').run(`${username}@example.com`, Date.now(), id);
  db.prepare('UPDATE bank_accounts SET balance = ? WHERE user_id = ?').run(balance, id);
  const cookie = res.cookies.map(c => `${c.name}=${c.value}`).join('; ');
  return {
    id, username, cookies: res.cookies,
    request: async (method, url, payload) => (await response(method, url, cookie, payload)).json(),
  };
}
user.count = 0;

async function pageFor(account, width) {
  const context = await browser.newContext({ viewport: { width, height: width < 768 ? 844 : 950 } });
  await context.addInitScript(() => { localStorage.setItem('tg_install_hint_hidden', '1'); });
  await context.addCookies(account.cookies.map(({ name, value }) => ({ name, value, url: base })));
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  return page;
}

const button = (container, name) => container.getByRole('button', { name, exact: true });
const dialog = page => page.locator('.gift-dialog').last();
const giftCard = (page, title) => page.locator('.gift-message-card').filter({ hasText: title });
const openCard = (page, title) => button(giftCard(page, title), 'Открыть подарок').click();
const noOptions = async () => {};
async function escape(page) {
  const current = page.getByRole('dialog').last();
  const count = await page.getByRole('dialog').count();
  await page.keyboard.press('Escape');
  if (count === 1) await current.waitFor({ state: 'hidden' });
  else await page.waitForFunction(expected => document.querySelectorAll('[role="dialog"]').length === expected, count - 1);
}

async function openSettings(page, width, section = 'Подарки') {
  await page.goto(base);
  if (width < 768) await page.locator('.tab-bar button').filter({ hasText: 'Профиль' }).click();
  else await page.locator('.desktop-account-bar .icon-btn').click();
  if (section === 'Подарки') await page.getByRole('button', { name: /^Подарки(?: \d+)?$/ }).click();
  else  await button(page, section).click();
}

async function choose(page, cost, self = false, setup = noOptions) {
  await button(dialog(page), `Купить${self ? ' себе' : ''} · ${cost} ТК`).click();
  await setup(dialog(page));
  await button(dialog(page), 'Продолжить').click();
}

async function checkout(page, total) {
  await button(dialog(page), `Оплатить ${total} ТК`).click();
  await dialog(page).getByText('Покупка завершена', { exact: true }).waitFor();
  await button(dialog(page), 'Открыть карточку в чате').click();
}

async function run(width, admin) {
  const suffix = width < 768 ? 'mob' : 'desktop';
  const [alice, bob, carol] = await Promise.all([
    user(`alice_${suffix}`, 0), user(`bob_${suffix}`, 1000), user(`carol_${suffix}`, 1000),
  ]);
  if (width < 768) await bob.request('PUT', '/api/me/prefs', { theme: 'light' });
  const aliceBob = await alice.request('POST', '/api/chats/private', { userId: bob.id });
  const carolBob = await carol.request('POST', '/api/chats/private', { userId: bob.id });
  const channel = await carol.request('POST', '/api/chats/channel', { title: `Канал ${suffix}`, memberIds: [alice.id] });
  if (width >= 768) await alice.request('POST', '/api/contacts', { userId: bob.id });
  const [buyer, recipient, owner] = await Promise.all([alice, bob, carol].map(actor => pageFor(actor, width)));
  try {
    await Promise.all([
      openSettings(buyer, width),
      recipient.goto(`${base}/c/${aliceBob.id}`),
      owner.goto(`${base}/c/${channel.id}`),
    ]);
    await button(dialog(buyer), 'Купить себе · 10 ТК').waitFor();
    assert.equal(await dialog(buyer).locator('.gift-grid').evaluate(grid => getComputedStyle(grid).gridTemplateColumns.split(' ').length), 3);
    if (output) await buyer.screenshot({ path: path.join(output, `catalog-${width}.png`), animations: 'disabled' });

    await choose(buyer, 10, true);
    await button(dialog(buyer), 'Оплатить 10 ТК').click();
    const topup = buyer.getByRole('dialog', { name: 'Пополнение' });
    await topup.waitFor();
    assert.equal(await topup.locator('input').inputValue(), '10');
    await topup.locator('input').fill('300');
    await button(topup, 'Далее').click();
    await button(topup, 'Проверить перевод').click();
    await topup.waitFor({ state: 'hidden' });
    const pending = await admin('GET', '/api/admin/bank/topups');
    const topupRequest = pending.find(row => row.user.id === alice.id);
    assert.ok(topupRequest);
    await admin('POST', `/api/admin/bank/topups/${topupRequest.id}/approve`);
    await checkout(buyer, 10);
    await giftCard(buyer, 'Тёплый огонёк').waitFor();
    const chatId = Number(new URL(buyer.url()).pathname.split('/').at(-1));
    assert.equal((await alice.request('GET', `/api/chats/${chatId}`)).peer.id, alice.id);

    await buyer.goto(`${base}/c/${aliceBob.id}`);
    await buyer.locator('.chat-head-main').click();
    const profileGift = button(buyer.locator('.gift-entry'), 'Подарить');
    await profileGift.waitFor();
    await buyer.locator('.gift-entry .muted-text').getByText('0', { exact: true }).waitFor();
    if (width < 768) await profileGift.click();
    else {
      await button(buyer.locator('.chat-head'), 'Подарить').click();
      await buyer.getByRole('dialog', { name: 'Мои подарки' }).getByText('У вас пока нет коллекционных подарков').waitFor();
      await button(dialog(buyer), 'Каталог').click();
    }
    await choose(buyer, 80, false, async sheet => {
      await sheet.getByLabel('Поздравление').fill('Личное пожелание');
      await sheet.getByLabel('Скрыть моё имя на витрине').check();
      await sheet.getByLabel('Предоплатить улучшение за 81 ТК').check();
    });
    await dialog(buyer).getByText('161 ТК', { exact: true }).waitFor();
    await checkout(buyer, 161);
    // The recipient had this chat open before payment. No reload while waiting for the card.
    if (width < 768) await recipient.locator('html[data-theme="light"]').waitFor();
    await giftCard(recipient, 'Лисий сон').getByText('80 ТК', { exact: true }).waitFor();
    await openCard(recipient, 'Лисий сон');
    await dialog(recipient).getByText('Личное пожелание', { exact: true }).waitFor();
    await button(dialog(recipient), 'Показать на витрине').click();
    await button(dialog(recipient), 'Закрепить').click();
    await button(dialog(recipient), 'Открепить').waitFor();
    await button(dialog(recipient), 'Улучшить').click();
    await dialog(recipient).getByText('Улучшение уже оплачено. Активировать?', { exact: true }).waitFor();
    await button(dialog(recipient), 'Подтвердить').click();
    await dialog(recipient).getByText('Модель', { exact: true }).waitFor();
    assert.notEqual(await button(dialog(recipient), 'Готово').evaluate(btn => getComputedStyle(btn).backgroundColor), 'rgba(0, 0, 0, 0)');
    await giftCard(buyer, /Лисий сон #/).getByText('Оценка по редкости').waitFor();
    assert.equal(await giftCard(buyer, /Лисий сон #/).getByText('Вы купили подарок за 161 ТК').count(), 0);
    if (output) await recipient.screenshot({ path: path.join(output, `collectible-${width}.png`) });

    const inbox = await bob.request('GET', `/api/chats/${aliceBob.id}/messages`);
    const gift = inbox.find(row => row.gift).gift.card.id;
    const publicPath = `/api/gifts/public/${gift}`;
    const shown = await alice.request('GET', publicPath);
    assert.equal(shown.owner.id, bob.id);
    assert.ok(!('greeting' in shown) && !('sender' in shown));
    const profilePage = await recipient.context().newPage();
    await openSettings(profilePage, width, 'Мой профиль');
    const profile = profilePage.getByRole('dialog', { name: 'Мой профиль' });
    const shelfGift = profile.locator('.profile-gifts').getByRole('button', { name: /Лисий сон/ });
    await shelfGift.waitFor();
    await shelfGift.getByRole('img', { name: 'Закреплён' }).waitFor();
    if (output) await profilePage.screenshot({ path: path.join(output, `profile-${width}.png`), animations: 'disabled' });
    await shelfGift.click();
    await dialog(profilePage).getByText('Модель', { exact: true }).waitFor();
    await escape(profilePage);
    await profile.waitFor();
    await button(dialog(recipient), 'Скрыть с витрины').click();
    await button(dialog(recipient), 'Показать на витрине').waitFor();
    await shelfGift.waitFor({ state: 'hidden' });
    await profilePage.close();
    const anonymous = await browser.newPage({ viewport: { width, height: 844 } });
    await anonymous.goto(`${base}/gift/${gift}`);
    await anonymous.getByRole('heading', { name: /Лисий сон #/ }).waitFor();
    await anonymous.getByText('Узор', { exact: true }).waitFor();
    assert.equal(await anonymous.getByText('Владелец', { exact: false }).count(), 0);
    assert.equal(await anonymous.getByText('Личное пожелание').count(), 0);
    await anonymous.close();

    await recipient.goto(`${base}/c/${carolBob.id}`);
    await button(recipient.locator('.chat-head'), 'Подарить').click();
    const myGifts = recipient.getByRole('dialog', { name: 'Мои подарки' });
    const transferable = myGifts.getByRole('button', { name: /Лисий сон/ });
    await transferable.click();
    await dialog(recipient).getByText(`Передать коллекционный подарок пользователю @${carol.username}?`).waitFor();
    await button(dialog(recipient), 'Назад').click();
    await transferable.click();
    await button(dialog(recipient), 'Подтвердить').click();
    await myGifts.getByText('У вас пока нет коллекционных подарков').waitFor();
    await escape(recipient);
    await giftCard(recipient, /Лисий сон #/).getByText('Подарок передан').waitFor();

    await owner.locator('.chat-head-main').click();
    await owner.locator('.gift-entry').getByRole('button', { name: /^Подарки \d+$/ }).click();
    await button(dialog(owner), 'Настройки витрины').click();
    await dialog(owner).getByLabel('Принимать подарки в канал').check();
    await button(dialog(owner), 'Сохранить').click();
    await button(dialog(owner), 'Настройки витрины').waitFor();
    await escape(owner);

    await buyer.goto(`${base}/c/${channel.id}`);
    await buyer.locator('.channel-gift-attachment').click();
    await button(dialog(buyer), 'Купить · 25 ТК').click();
    await checkout(buyer, 25);
    await openCard(buyer, 'Северная ягода');
    await dialog(buyer).getByText('Списано', { exact: false }).waitFor();
    await dialog(buyer).getByText('25 ТК', { exact: true }).waitFor();
    await escape(buyer);
    assert.ok((await carol.request('GET', '/api/notifications/bank')).some(row => row.text.includes(`Канал ${suffix}`)));

    await owner.goto(`${base}/c/${carolBob.id}`);
    await openCard(owner, /Лисий сон #/);
    await button(dialog(owner), 'Выставить на рынок').click();
    await dialog(owner).getByLabel('Цена', { exact: true }).fill('39');
    await button(dialog(owner), 'Подтвердить').click();
    await dialog(owner).getByText('На рынке за 39 ТК').waitFor();
    await escape(owner);
    await button(owner.locator('.chat-head'), 'Подарить').click();
    const listed = dialog(owner).getByRole('button', { name: /Лисий сон.*Продажа/ });
    await listed.waitFor();
    assert.equal(await listed.isDisabled(), true);
    await escape(owner);

    await openSettings(buyer, width);
    await button(dialog(buyer), 'Рынок').click();
    const market = dialog(buyer);
    await market.getByRole('combobox', { name: 'Выпуск', exact: true }).selectOption('fox');
    await market.getByLabel('Цена от, ТК').fill('40');
    await button(market, 'Применить').click();
    await market.getByText('Лоты не найдены', { exact: true }).waitFor();
    await button(market, 'Сбросить').click();
    await market.getByRole('combobox', { name: 'Выпуск', exact: true }).selectOption('fox');
    await market.getByLabel('Сортировка').selectOption('price');
    await button(market, 'Применить').click();
    await button(market, 'Купить · 39 ТК').getByText('Продажа', { exact: true }).waitFor();
    await choose(buyer, 39, false, async sheet => {
      if (width < 768) await sheet.getByRole('searchbox', { name: 'Имя или @юзернейм' }).fill(`@${bob.username.slice(0, -1)}`);
      await sheet.getByRole('button', { name: new RegExp(`@${bob.username}`) }).click();
      await sheet.getByText(`bob_${suffix} · @${bob.username}`, { exact: true }).waitFor();
    });
    await checkout(buyer, 39);
    const owned = await bob.request('GET', `/api/gifts/inventory/${gift}`);
    assert.equal(owned.owner.id, bob.id);
    assert.equal(owned.greeting, '');
    assert.equal((await carol.request('GET', '/api/bank')).balance, 1038);
    assert.equal((await alice.request('GET', '/api/bank')).balance, 65);
    assert.equal(await buyer.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    console.log(`Gift smoke passed at ${width}px`);
  } catch (error) {
    if (output) {
      for (const [i, page] of [buyer, recipient, owner].entries()) {
        await page.screenshot({ path: path.join(output, `failure-${width}-${i}.png`) }).catch(() => {});
      }
    }
    throw error;
  } finally {
    for (const page of [buyer, recipient, owner]) await page.context().close();
  }
}

async function attachments() {
  const [sender, recipient, third] = await Promise.all([
    user('attach_sender', 1200), user('attach_recipient', 200), user('attach_third', 200),
  ]);
  const group = await sender.request('POST', '/api/chats/group', { title: 'Проверка вложений', memberIds: [recipient.id, third.id] });
  const [phone, other] = await Promise.all([pageFor(sender, 390), pageFor(recipient, 1440)]);
  const url = `${base}/c/${group.id}`;
  const sheet = phone.locator('.attachment-sheet');
  const tab = name => button(sheet.locator('.attachment-tabs'), name);
  try {
    await Promise.all([phone.goto(url), other.goto(url)]);
    await button(phone, 'Прикрепить').click();
    assert.equal(await tab('Галерея').getAttribute('aria-pressed'), 'true');
    const file = path.resolve('client/public/gifts/lantern.webp');
    const picker = phone.waitForEvent('filechooser');
    await button(sheet, 'Выбрать фото и видео').click();
    await (await picker).setFiles(file);
    await sheet.locator('.attachment-previews img').waitFor();
    assert.equal(await button(sheet, 'lantern.webp').getAttribute('aria-pressed'), 'true');
    await button(sheet, 'Прикрепить · 1').click();
    await sheet.waitFor({ state: 'hidden' });
    await phone.locator('.att-remove').click();

    await button(phone, 'Прикрепить').click();
    await tab('Коины').click();
    assert.equal(await sheet.locator('.attachment-actions button').count(), 2);
    await tab('Подарок').click();
    await button(sheet, 'Коллекционные').click();
    await sheet.getByText('Лоты не найдены', { exact: true }).waitFor();
    await button(sheet, 'Все').click();
    await button(sheet, 'Купить · 80 ТК').click();
    const confirm = dialog(phone);
    await confirm.getByRole('checkbox', { name: /attach_recipient/ }).check();
    await confirm.getByRole('checkbox', { name: /attach_third/ }).check();
    await confirm.getByLabel('Поздравление').fill('Подарки группе');
    await confirm.getByLabel(/Улучшить сразу/).check();
    await button(confirm, 'Оплатить 322 ТК').click();
    await button(confirm, 'Готово').click();
    await sheet.waitFor({ state: 'hidden' });
    const received = giftCard(other, /Лисий сон #/);
    await received.waitFor();
    await received.getByText('Оценка по редкости').waitFor();
    assert.equal(await received.getByText('Подарки группе').count(), 1);
    const outgoing = giftCard(phone, /Лисий сон #/).first();
    await outgoing.waitFor();
    for (const card of [received, outgoing]) {
      const layout = await card.evaluate(el => {
        const row = el.closest('.msg-row').getBoundingClientRect();
        const content = el.getBoundingClientRect();
        const bubble = getComputedStyle(el.closest('.gift-bubble'));
        return {
          centering: Math.abs((row.left + row.right) / 2 - (content.left + content.right) / 2),
          background: bubble.backgroundColor, image: bubble.backgroundImage, height: content.height,
        };
      });
      assert.ok(layout.centering < 2, `Gift card centered within ${layout.centering}px`);
      assert.equal(layout.background, 'rgba(0, 0, 0, 0)');
      assert.equal(layout.image, 'none');
      assert.ok(layout.height < 420, `Collectible card height is ${layout.height}px`);
    }
    assert.equal(await phone.locator('.gift-message-caption').filter({ hasText: /за .* ТК/ }).count(), 0);

    await button(phone, 'Прикрепить').click();
    await tab('Опрос').click();
    const form = sheet.locator('.poll-inline');
    await form.getByLabel('Вопрос').fill('Два правильных варианта');
    for (const [index, answer] of ['Один', 'Два', 'Три'].entries()) await form.locator('.poll-edit-options input').nth(index).fill(answer);
    await form.getByRole('switch', { name: 'Несколько ответов' }).click();
    await form.getByRole('switch', { name: 'Режим викторины' }).click();
    await form.getByRole('switch', { name: 'Случайный порядок' }).click();
    await form.locator('.poll-radio').nth(0).click();
    await form.locator('.poll-radio').nth(2).click();
    await button(form, 'Создать').click();
    const poll = other.locator('.poll');
    await poll.getByText('Два правильных варианта').waitFor();
    const order = await poll.locator('.poll-option .poll-result-text').allTextContents();
    await other.reload();
    await poll.getByText('Два правильных варианта').waitFor();
    assert.deepEqual(await poll.locator('.poll-option .poll-result-text').allTextContents(), order);
    await button(poll, 'Один').click();
    await button(poll, 'Два').click();
    await button(poll, 'Голосовать').click();
    await poll.getByText('Верных ответов: 1 из 2').waitFor();
    assert.equal(await poll.locator('.poll-result.correct').count(), 2);
    assert.equal(await poll.locator('.poll-result.wrong').count(), 1);
    assert.equal(await poll.getByText('Изменить ответ').count(), 0);
    assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    console.log('Mobile attachments, group gifting, and quiz smoke passed');
  } finally {
    await phone.context().close();
    await other.context().close();
  }
}

async function availability(admin, manage) {
  const [buyer, receiver, other] = await Promise.all([
    user('stock_buyer', 1000), user('stock_receiver', 500), user('stock_other', 500),
  ]);
  const fixture = (await admin('GET', '/api/gifts/admin')).releases.find(item => item.release === 'fox');
  const buy = (actor, release, version, total) => actor.request('POST', '/api/gifts/operations', {
    requestId: randomUUID(), action: 'buy', release, version, total, recipient: { type: 'user', id: actor.id },
    greeting: '', prepay: false, anonymous: false,
  });
  for (const [release, title, supply, buyerLimit] of [
    ['test-sold', 'Выпуск закончился', 1, null], ['test-limit', 'Покупка по лимиту', 12, 1],
  ]) {
    await manage({ action: 'release', release, expectedVersion: null, terms: { ...fixture, title, supply, buyerLimit } });
    await manage({ action: 'publication', release, expectedVersion: 1, status: 'published', publishedAt: null });
    await buy(release === 'test-sold' ? other : buyer, release, 1, 80);
  }
  await receiver.request('POST', '/api/gifts/operations', {
    requestId: randomUUID(), action: 'preferences', owner: { type: 'user', id: receiver.id },
    preferences: { autoShow: false, ordinary: false, limited: false, collectible: true, channel: false },
  });
  const chat = await buyer.request('POST', '/api/chats/private', { userId: receiver.id });
  const previous = await buyer.request('POST', `/api/chats/${chat.id}/messages`, { text: 'Сообщение за прошлый день' });
  db.prepare('UPDATE messages SET created_at = ? WHERE id = ?').run(Date.now() - 86_400_000, previous.id);
  const phone = await pageFor(buyer, 320);
  await phone.emulateMedia({ reducedMotion: 'reduce' });
  await buyer.request('PUT', '/api/me/prefs', { theme: 'light' });
  try {
    await phone.goto(`${base}/c/${chat.id}`);
    await phone.locator('html[data-theme="light"]').waitFor();
    await button(phone.locator('.chat-head'), 'Подарить').click();
    await button(dialog(phone), 'Каталог').click();
    const browser = dialog(phone);
    for (const label of [/Выпуск закончился · Тираж распродан/, /Покупка по лимиту · Ваш лимит исчерпан/,
      /Тёплый огонёк · Получатель не принимает такие подарки/]) {
      const tile = browser.getByRole('button', { name: label });
      await tile.waitFor();
      assert.equal(await tile.isDisabled(), true);
    }
    await browser.getByLabel('Поиск подарков').fill('Несуществующий выпуск');
    await browser.getByText('По этим фильтрам подарков нет.').waitFor();
    await browser.getByLabel('Поиск подарков').clear();
    await button(browser, 'Смотреть коллекционные на рынке').click();
    await browser.getByText('Лоты не найдены', { exact: true }).waitFor();
    await escape(phone);

    await button(phone, 'Прикрепить').click();
    const sheet = phone.locator('.attachment-sheet');
    await button(sheet.locator('.attachment-tabs'), 'Подарок').click();
    await button(sheet, 'Купить · 161 ТК').click();
    const confirm = dialog(phone);
    const upgrade = confirm.getByLabel(/Улучшить сразу/);
    assert.equal(await upgrade.isChecked(), true);
    assert.equal(await upgrade.isDisabled(), true);
    await button(confirm, 'Оплатить 161 ТК').click();
    await button(confirm, 'Готово').click();
    const gift = giftCard(phone, /Лисий сон #/);
    await gift.waitFor();
    assert.equal(await gift.evaluate(el => getComputedStyle(el.closest('.gift-bubble')).backgroundColor), 'rgba(0, 0, 0, 0)');
    const days = phone.locator('.message-day');
    assert.equal(await days.count(), 2);
    assert.equal(await days.nth(0).locator('.day-sep').count(), 1);
    assert.equal(await days.nth(1).locator('.gift-message-card').count(), 1);
    assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    console.log('Stock reasons, market fallback, and upgrade-only checkout passed at 320px');
  } finally {
    await phone.context().close();
  }
}

async function adminUi(adminCookies, admin) {
  const page = await pageFor({ cookies: adminCookies }, 1440);
  try {
    await page.goto(base);
    await page.locator('.desktop-account-bar .icon-btn').click();
    await button(page, 'Админ-панель').click();
    await page.locator('.admin-tabs').getByRole('button', { name: /^Подарки/ }).click();
    const editor = page.locator('.gift-admin');
    const selectRelease = editor.getByLabel(/^Выпуск/);
    await selectRelease.selectOption('timba-cup');
    assert.equal(await selectRelease.locator('option[value^="timba-"]').count(), 6);
    const limited = editor.getByLabel('Лимитированный выпуск');
    await limited.uncheck();
    await limited.check();
    for (const kind of ['Модель', 'Фон', 'Узор']) {
      const traits = editor.locator('details').filter({ has: page.locator('summary', { hasText: kind }) });
      await traits.locator('summary').click();
      const images = traits.locator('img');
      assert.equal(await images.count(), 4);
      await traits.evaluate(section => Promise.all([...section.querySelectorAll('img')].map(image => image.decode())));
    }
    const savedDraft = page.waitForResponse(res => res.url().endsWith('/api/gifts/admin') && res.request().method() === 'POST');
    await button(editor.locator('section.gift-editor').nth(1), 'Сохранить').click();
    assert.equal((await savedDraft).status(), 200);
    assert.equal((await admin('GET', '/api/gifts/admin')).releases.find(item => item.release === 'timba-cup').status, 'draft');
    await selectRelease.selectOption('');
    await button(editor, 'Новый выпуск').click();
    await editor.getByLabel('Идентификатор выпуска').fill('browser-draft');
    await editor.getByLabel('Название', { exact: true }).fill('Новый подарок');
    await editor.getByLabel('Иллюстрация').setInputFiles(path.resolve('client/public/gifts/lantern.webp'));
    await editor.locator('.gift-admin-art img').waitFor();
    await button(editor.locator('.gift-editor').nth(1), 'Сохранить').click();
    await editor.getByLabel('Дата публикации по местному времени').fill('2031-01-02T12:00');
    const command = async (label, action) => {
      const pendingResponse = page.waitForResponse(res => {
        const request = res.request();
        return res.url().endsWith('/api/gifts/admin') && request.method() === 'POST' && request.postDataJSON().action === action;
      });
      await button(editor, label).click();
      const mutation = await pendingResponse;
      assert.equal(mutation.status(), 200, await mutation.text());
    };
    await command('Запланировать', 'publication');
    const scheduled = (await admin('GET', '/api/gifts/admin')).releases.find(item => item.release === 'browser-draft');
    assert.equal(scheduled.status, 'published');
    assert.ok(scheduled.publishedAt > Date.now());
    assert.match(scheduled.image, /^\/api\/gifts\/art\//);
    await command('Приостановить продажи', 'publication');
    const paused = (await admin('GET', '/api/gifts/admin')).releases.find(item => item.release === 'browser-draft');
    assert.equal(paused.status, 'paused');
    await editor.getByLabel('Доступ к сделкам').selectOption('test');
    await editor.getByLabel('ID участников через запятую').fill('100, 200');
    await Promise.all([
      page.waitForResponse(res => res.url().endsWith('/api/gifts/admin') && res.request().method() === 'GET'),
      button(editor.locator('.gift-editor').first(), 'Сохранить').click(),
    ]);
    assert.deepEqual((await admin('GET', '/api/gifts/admin')).rollout, { mode: 'test', testers: [100, 200] });
    const owner = await user('inventory_admin', 100);
    await page.locator('.admin-tabs').getByRole('button', { name: /^Пользователи/ }).click();
    await page.getByPlaceholder('Поиск пользователей').fill(owner.username);
    await page.locator('.admin-row').filter({ hasText: `@${owner.username}` }).click();
    await button(page.locator('.admin-user-modal'), 'Подарки').click();
    const inventory = page.getByRole('dialog', { name: `Подарки @${owner.username}` });
    await button(inventory, 'Выдать подарки').click();
    const grant = page.getByRole('dialog', { name: 'Выдать подарки' });
    await grant.getByLabel(/^Выпуск/).selectOption('fox');
    await grant.getByLabel('Количество').fill('2');
    await button(grant, 'Выдать подарки').click();
    await inventory.getByText('В инвентаре: 2').waitFor();
    await inventory.getByLabel('Выбрать весь инвентарь').check();
    await button(inventory, 'Применить').click();
    await button(page.getByRole('dialog', { name: 'Улучшить · 2' }), 'Подтвердить').click();
    await inventory.getByText(/Лисий сон #/).first().waitFor();
    await button(inventory, 'Изменить подарок').first().click();
    const item = page.getByRole('dialog', { name: 'Изменить подарок' });
    await item.getByLabel('Поздравление').fill('Подарок от команды');
    await item.getByLabel('Показать на витрине').check();
    await button(item, 'Сохранить').click();
    await item.waitFor({ state: 'hidden' });
    assert.equal((await admin('GET', `/api/admin/users/${owner.id}/gifts`)).items.filter(g => g.visible).length, 1);
    await inventory.getByLabel('Выбрать весь инвентарь').check();
    await inventory.getByLabel('Массовая операция', { exact: true }).selectOption('delete');
    await button(inventory, 'Применить').click();
    await button(page.getByRole('dialog', { name: 'Удалить · 2' }), 'Подтвердить').click();
    await inventory.getByText('В инвентаре: 0').waitFor();
    console.log('Gift admin smoke passed');
  } catch (error) {
    if (output) await page.screenshot({ path: path.join(output, 'failure-admin.png') }).catch(() => {});
    throw error;
  } finally {
    await page.context().close();
  }
}

try {
  config.dataDir = temp;
  config.adminPassword = 'isolated-gifts-admin';
  config.smtpPass = '';
  config.testData = false;
  app = await buildApp({ dbFile: path.join(temp, 'test.db') });
  seedLegacyGiftFixtures();
  io = attachSocket(app.server);
  const api = await app.listen({ port: 0, host: '127.0.0.1' });
  const { user_id } = db.prepare('SELECT user_id FROM site_admins WHERE is_owner = 1').get();
  const token = createSession(user_id, 'gifts smoke', '127.0.0.1');
  const adminCookie = `tg_session=${token}`;
  db.prepare('UPDATE users SET email = ?, email_verified_at = ? WHERE id = ?').run('admin@example.com', Date.now(), user_id);
  const admin = async (method, url, payload) => (await response(method, url, adminCookie, payload)).json();
  const manage = payload => admin('POST', '/api/gifts/admin', { requestId: randomUUID(), ...payload });
  await manage({ action: 'rollout', mode: 'all', testers: [] });
  for (const release of ['lantern', 'jam', 'fox']) {
    await manage({ action: 'publication', release, expectedVersion: release === 'fox' ? 2 : 1, status: 'published', publishedAt: null });
  }

  vite = spawn(process.execPath,
    [path.resolve('node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', '5186', '--strictPort'],
    { cwd: path.resolve('client'), env: { ...process.env, API_URL: api }, stdio: 'ignore' });
  for (let i = 0; ; i++) {
    try { if ((await fetch(base)).ok) break; } catch { /* Vite is starting */ }
    if (vite.exitCode !== null || i >= 100) throw new Error('Vite did not start on 5186');
    await delay(100);
  }
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] });
  await run(1440, admin);
  await run(390, admin);
  await attachments();
  await availability(admin, manage);
  await adminUi([{ name: 'tg_session', value: token }], admin);
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  vite?.kill();
  io?.close();
  await app?.close();
  fs.rmSync(temp, { recursive: true, force: true });
}
