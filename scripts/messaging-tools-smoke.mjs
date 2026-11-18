// Real local backend + SQLite + browser. Only email delivery and the external AI provider are mocked.
// npm run build -w client; node --import tsx scripts/messaging-tools-smoke.mjs
// Requires Playwright (or PLAYWRIGHT_MODULE pointing to it) and Chromium.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer, request as httpRequest } from 'node:http';
import https from 'node:https';
import { mock } from 'node:test';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { config } from '../server/src/config.ts';
import { buildApp } from '../server/src/app.ts';
import { db } from '../server/src/db.ts';
import { attachSocket } from '../server/src/socket.ts';
import { setMailSenderForTest } from '../server/src/mailer.ts';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'timba-tools-ui-'));
const out = process.env.SMOKE_OUTPUT || path.join(temp, 'screenshots'); fs.mkdirSync(out, { recursive: true });
let browser, app, vite, io;
const errors = [], mails = [];
let calls = 0;
const ai = createServer(async (req,res) => {
  let body=''; for await(const chunk of req) body+=chunk;
  if (req.url === '/api/v2/oauth') {
    assert.equal(req.headers.authorization, 'Basic smoke-key');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ access_token: 'smoke-token', expires_at: Date.now() + 600_000 }));
    return;
  }
  assert.equal(req.url, '/api/v1/chat/completions');
  assert.equal(req.headers.authorization, 'Bearer smoke-token');
  assert.equal(JSON.parse(body).model, 'GigaChat');
  assert.equal(JSON.parse(body).stream, true);
  calls++;
  res.writeHead(200, { 'Content-Type':'text/event-stream' });
  for(const content of ['Добрый день! ', 'Предлагаю встретиться ', 'в субботу ', 'и обсудить проект.']) { res.write(`data: ${JSON.stringify({ choices:[{delta:{content}}] })}\n\n`); await delay(150); }
  res.end('data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
});
try {
  await new Promise(resolve => ai.listen(0,'127.0.0.1',resolve));
  config.dataDir=temp; config.smtpPass=''; config.adminPassword='smoke-admin'; config.testData=false;
  config.gigachatKey='smoke-key';
  const provider = `http://127.0.0.1:${ai.address().port}`;
  mock.method(https, 'request', (url, options, callback) =>
    httpRequest(new URL(new URL(url).pathname, provider), { ...options, agent: undefined }, callback));
  app=await buildApp({dbFile:':memory:'}); io=attachSocket(app.server);
  await app.listen({port:0,host:'127.0.0.1'}); const api=`http://127.0.0.1:${app.server.address().port}`;
  const reg=await app.inject({method:'POST',url:'/api/auth/register',payload:{username:'smoke_tools',firstName:'Проверка',password:'secret123'}});
  assert.equal(reg.statusCode,200); const id=reg.json().id;
  db.prepare('UPDATE users SET premium_until=?,email=?,email_verified_at=? WHERE id=?').run(Date.now()+86400_000,'smoke@example.com',Date.now(),id);
  const cookie=reg.cookies.map(c=>`${c.name}=${c.value}`).join('; ');
  const request=async(method,url,payload) => { const r=await app.inject({method,url,payload,headers:{cookie}}); assert.equal(r.statusCode,200,r.body); return r.json(); };
  const saved=await request('POST','/api/chats/private',{userId:id});
  const channel=await request('POST','/api/chats/channel',{title:'Поиск по обсуждениям'});
  const post=await request('POST',`/api/chats/${channel.id}/messages`,{text:'Пост'});
  const comment=await request('POST',`/api/chats/${channel.id}/messages`,{text:'Редкая находка в комментариях',threadId:post.id});
  const message=await request('POST',`/api/chats/${saved.id}/messages`,{text:'Сохранённый документ для проекта\nВстреча с командой в субботу.\nНужно подготовить документы заранее.\nПроверить бюджет и сроки.'});
  vite=spawn(process.execPath,[path.resolve('node_modules/vite/bin/vite.js'),'--host','127.0.0.1','--port','5179','--strictPort'],{cwd:path.resolve('client'),env:{...process.env,API_URL:api},stdio:'ignore'});
  // Vite executable lives at the workspace root.
  vite.on('error',e=>errors.push(e.message));
  const base='http://127.0.0.1:5179';
  for(let i=0;i<100;i++) { try { if((await fetch(base)).ok) break; } catch {} if(i===99) throw new Error('Vite did not start'); await delay(100); }
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
  const context=await browser.newContext({viewport:{width:1440,height:1000}});
  await context.addCookies(reg.cookies.map(c=>({name:c.name,value:c.value,url:base})));
  const page=await context.newPage(); page.on('pageerror',e=>errors.push(e.message));
  db.prepare('UPDATE users SET email=NULL,email_verified_at=NULL WHERE id=?').run(id);
  setMailSenderForTest(async m=>mails.push(m));
  await page.goto(`${base}/c/${saved.id}`);
  await page.locator('.email-gate-card').getByRole('button',{name:'Отложить',exact:true}).click();
  assert.equal(await page.locator('.email-gate-backdrop').count(),0,'regular user can defer');
  await page.reload();
  await page.locator('.email-gate-card input[type=email]').fill('smoke@example.com');
  await page.getByRole('button',{name:'Получить код подтверждения',exact:true}).click();
  await page.getByText('Введите код из письма',{exact:true}).waitFor();
  await page.locator('.email-gate-card').getByRole('button',{name:'Отложить',exact:true}).click();
  assert.equal(await page.locator('.email-gate-backdrop').count(),0,'regular user can defer code confirmation');
  db.prepare('UPDATE users SET email=?,email_verified_at=? WHERE id=?').run('smoke@example.com',Date.now(),id);
  await page.reload(); await page.locator('.composer textarea').waitFor();
  const store=async(view)=>page.evaluate(async v=>{ const {ui}=await import('/src/store/index.ts'); ui.setSidebar(v); },view);
  const input=page.locator('.composer textarea');
  await input.fill('Раз\nДва\nТри'); await delay(100); assert.equal(await page.locator('.ai-trigger').count(),0);
  await input.fill('Привет!\nВ пятницу занят.\nДавай встретимся\nв субботу и обсудим проект.');
  await page.getByRole('button',{name:'ИИ-редактор',exact:true}).click();
  await delay(700); assert.equal(calls,0,'opening editor does not generate');
  const processButton=page.getByRole('button',{name:'Обработать',exact:true});
  const center=await processButton.boundingBox(), original=await page.locator('.ai-original').boundingBox();
  assert.ok(Math.abs(center.x+center.width/2-original.x-original.width/2)<2,'process button is centered');
  await processButton.click();
  await page.waitForFunction(()=>document.querySelector('.ai-actions button:last-child')?.disabled === false);
  assert.equal(calls,1,'explicit click generates');
  await page.locator('.ai-tabs').getByRole('button',{name:'Стиль',exact:true}).click();
  await page.getByRole('button',{name:'Деловой',exact:true}).click();
  await delay(700); assert.equal(calls,1,'mode switch does not generate');
  assert.equal(await page.getByRole('button',{name:'Применить',exact:true}).isDisabled(),true);
  await processButton.click();
  await page.waitForFunction(()=>document.querySelector('.ai-actions button:last-child')?.disabled === false);
  assert.equal(calls,2);
  await page.getByRole('button',{name:'Дружелюбный',exact:true}).click();
  await delay(700); assert.equal(calls,2,'style switch does not generate');
  await page.locator('.ai-tabs').getByRole('button',{name:'Перевести',exact:true}).click();
  await page.locator('.ai-editor select').selectOption('de');
  await delay(700); assert.equal(calls,2,'language switch does not generate');
  await page.locator('.ai-tabs').getByRole('button',{name:'Стиль',exact:true}).click();
  await processButton.click();
  await page.getByRole('button',{name:'Применить',exact:true}).waitFor();
  await page.waitForFunction(()=>!document.querySelector('.ai-actions button:last-child').disabled);
  assert.equal(await page.locator('.ai-styles button').count(),4);
  assert.equal(calls,3); assert.match(await page.locator('.ai-result textarea').inputValue(),/Добрый день/);
  await page.locator('.ai-result textarea').fill('Добрый день! Уточнённый вариант.');
  await page.getByRole('button',{name:'Копировать результат',exact:true}).click();
  await page.locator('.ai-actions').getByRole('button',{name:'Скопировано',exact:true}).waitFor();
  await page.screenshot({path:path.join(out,'ai-desktop.png')});
  await page.setViewportSize({width:390,height:844});
  await page.waitForFunction(() => { const b=document.querySelector('.ai-editor .modal-foot button:last-child')?.getBoundingClientRect(); return b && b.bottom<=innerHeight; });
  assert.equal(await page.locator('.ai-styles').evaluate(el=>el.scrollWidth>el.clientWidth),false,'all four styles fit');
  const applyBox=await page.getByRole('button',{name:'Применить',exact:true}).boundingBox(); assert.ok(applyBox && applyBox.y+applyBox.height<=844,'mobile apply stays visible'); await page.screenshot({path:path.join(out,'ai-mobile.png')});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.setViewportSize({width:1440,height:1000});
  await page.getByRole('button',{name:'Применить',exact:true}).click();
  await page.locator('.ai-editor').waitFor({state:'detached'});
  assert.equal(await input.inputValue(),'Добрый день! Уточнённый вариант.');
  await delay(1600); const drafts=await request('GET','/api/me/drafts'); assert.match(drafts[0].text,/Добрый день/);
  const other=await browser.newContext({viewport:{width:390,height:844}}); await other.addCookies(reg.cookies.map(c=>({name:c.name,value:c.value,url:base})));
  const second=await other.newPage(); second.on('pageerror',e=>errors.push(e.message)); await second.goto(`${base}/c/${saved.id}`);
  await second.locator('.composer textarea').waitFor(); await second.waitForFunction(()=>document.querySelector('.composer textarea')?.value.includes('Добрый день'));
  await input.fill('Синхронизация между устройствами');
  await second.waitForFunction(()=>document.querySelector('.composer textarea')?.value==='Синхронизация между устройствами');
  await other.close();
  await page.locator(`#msg-${message.id}`).getByRole('button',{name:'Сократить сообщение',exact:true}).click();
  await page.locator(`#msg-${message.id}`).getByRole('button',{name:'Копировать результат',exact:true}).waitFor();
  await page.locator(`#msg-${message.id}`).getByRole('button',{name:'Копировать результат',exact:true}).click();
  await page.locator(`#msg-${message.id}`).getByRole('button',{name:'Скопировано',exact:true}).waitFor();
  await page.locator(`#msg-${message.id}`).getByRole('button',{name:'Вернуть оригинал',exact:true}).click();
  assert.match(await page.locator(`#msg-${message.id}`).innerText(),/Проверить бюджет/);
  await page.locator(`#msg-${message.id} .bubble`).click({button:'right'});
  await page.getByText('Теги и заметка',{exact:true}).last().click();
  await page.getByLabel('Теги через запятую').fill('Работа, Документы'); await page.getByLabel('Личная заметка').fill('Взять на встречу');
  await page.setViewportSize({width:390,height:844}); await page.screenshot({path:path.join(out,'saved-tags-mobile.png'),animations:'disabled'});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.getByRole('button',{name:'Сохранить',exact:true}).click();
  await page.setViewportSize({width:1440,height:1000}); await page.locator('.saved-tags').getByRole('button',{name:'Работа',exact:true}).waitFor();
  await page.locator('.saved-tags').getByRole('button',{name:'Работа',exact:true}).click(); await page.locator('.chat-search-results').getByText('Сохранённый документ для проекта').waitFor();
  await page.goto(`${base}/c/${channel.id}`); await page.locator('.composer textarea').waitFor();
  await page.locator('.chat-head').getByRole('button',{name:'Поиск',exact:true}).click();
  await page.locator('.chat-search-panel .search-box input').fill('Редкая находка');
  await page.locator('.chat-search-results').getByText('Редкая находка в комментариях',{exact:true}).click();
  await page.waitForURL(`**/c/${channel.id}/t/${post.id}`); await page.locator(`#msg-${comment.id}`).waitFor();
  await page.goto(base); await page.locator('.sidebar').waitFor();
  await store('premium'); await page.locator('.prem-title').waitFor();
  for(const width of [320,390,1440]) {
    await page.setViewportSize({width,height:1000}); await delay(200);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`overflow ${width}`);
    await page.screenshot({path:path.join(out,`premium-${width}.png`),fullPage:true});
  }
  await page.evaluate(async()=>{ const {updatePrefs}=await import('/src/store/index.ts'); updatePrefs({theme:'light'}); }); await delay(200); await page.screenshot({path:path.join(out,'premium-light.png')});
  await page.evaluate(async()=>{ const {updatePrefs}=await import('/src/store/index.ts'); updatePrefs({theme:'dark'}); });
  await page.locator('.prem-feature').first().click(); await page.locator('.premium-detail').waitFor(); await delay(300); await page.screenshot({path:path.join(out,'premium-demo.png')}); await page.keyboard.press('Escape');
  await page.setViewportSize({width:390,height:844}); await store('privacy'); await page.getByText('Двухэтапная проверка',{exact:true}).waitFor();
  setMailSenderForTest(async m=>mails.push(m));
  await page.locator('.two-factor').getByRole('button',{name:'Получить код',exact:true}).click(); await page.locator('.two-factor input').first().waitFor();
  // The email code input consists of six boxes; paste distributes the code.
  const code=/\b(\d{6})\b/.exec(mails.at(-1).subject)[1];
  const boxes=page.locator('.two-factor input');
  if(await boxes.count()===1) await boxes.fill(code); else for(let i=0;i<6;i++) await boxes.nth(i).fill(code[i]);
  await page.locator('.two-factor').getByRole('button',{name:'Включить',exact:true}).click(); await delay(300);
  assert.equal(db.prepare('SELECT email_2fa FROM users WHERE id=?').get(id).email_2fa,1);
  const fresh=await browser.newContext(); await fresh.addInitScript(() => sessionStorage.setItem('tg_install_hint_hidden','1')); const login=await fresh.newPage(); await login.goto(base); await login.locator('input[autocomplete="username"]').fill('smoke_tools'); await login.locator('input[autocomplete="current-password"]').fill('secret123'); await login.getByRole('button',{name:'Войти',exact:true}).click();
  await login.getByText('Двухэтапная проверка',{exact:true}).waitFor(); assert.equal((await fresh.cookies()).some(c=>c.name==='tg_session'),false);
  await fresh.close(); assert.deepEqual(errors,[]); console.log(JSON.stringify({ok:true,screenshots:out,checks:['regular user email deferral on both steps','AI explicit processing only, streamed preview, editable result, copy and apply','summary completion/copy/restore','3 vs 4 lines','two-device drafts','saved tags and notes','Premium 320/390/1440','Premium demo','email 2FA settings and login challenge']}));
} catch (e) {
  for (const c of browser?.contexts() ?? []) for (const p of c.pages()) await p.screenshot({ path:path.join(out,'failure.png'),fullPage:true }).catch(()=>{});
  throw e;
} finally {
  await browser?.close(); vite?.kill(); io?.close(); await app?.close(); ai.closeAllConnections(); await new Promise(resolve=>ai.close(resolve));
  mock.restoreAll(); setMailSenderForTest(null); if(!process.env.SMOKE_OUTPUT) fs.rmSync(temp,{recursive:true,force:true});
}
