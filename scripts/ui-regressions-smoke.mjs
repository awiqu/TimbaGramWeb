const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
import assert from 'node:assert/strict';
// Requires Playwright and an installed Chromium. All API responses below are fixtures.
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined,headless:true,args:['--no-sandbox']});
const page = await browser.newPage();
await page.addInitScript(() => sessionStorage.setItem('tg_install_hint_hidden', '1'));
const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.stack)});
const user={id:2,username:'anna',firstName:'Анна',lastName:'Соколова',bio:'Дизайнер интерфейсов · Санкт-Петербург',avatarFileId:null,lastSeenAt:Date.now(),online:true,premium:false,badge:null,tags:[],awards:[]};
const me={...user,id:1,username:'kirill',firstName:'Кирилл',lastName:'Орлов',email:'test@example.test',prefs:{theme:'dark',colorTheme:'slate'},privacy:{},phone:'+7 999 245-18-90',isAdmin:false,isSuperAdmin:false,adminPermissions:null};
const messages=['Привет! Посмотри, как получилось обновить интерфейс.','Очень нравится новая палитра и аккуратные детали.','Отлично, так и сделаем! 😊','Давай тогда в 16:30? Созвонимся.'].map((text,i)=>({id:i+1,chatId:1,senderId:i%2?1:2,sender:i%2?me:user,kind:'text',text,attachments:[],reactions:[],commenters:[],createdAt:Date.now()-600000+i*60000,replyTo:null,forwardedFrom:null,poll:null}));
const chat={id:1,type:'private',title:'Анна Соколова',description:'',avatarFileId:null,peer:user,memberCount:2,onlineCount:1,lastMessage:messages.at(-1),unreadCount:0,lastReadId:4,othersReadId:4,pinned:[],unreadMentions:[],defaultPermissions:{sendMessages:true,sendMedia:true,sendPolls:true,sendStickers:true,addMembers:true},me:{isMember:true,canSend:true,canSendMedia:true,canSendPolls:true,role:'member',rights:{},permissions:{sendMessages:true,sendMedia:true,sendPolls:true,sendStickers:true},notificationsMuted:false},createdAt:Date.now(),lastActivityAt:Date.now()};
await page.route('**/api/**',async r=>{
 const path=new URL(r.request().url()).pathname;
 let body=[];
 if(path==='/api/app/labels')body={version:0,labels:{}};
 else if(path==='/api/app/status')body={appName:'TimbaGram',registrationOpen:true,groupCreation:true,channelCreation:true};
 else if(path==='/api/auth/me')body=me;
 else if(path==='/api/admin/stats')body={users:1,bannedUsers:0,groups:0,channels:0,privateChats:1,messages:4,files:0,filesBytes:0,online:1,sessions:1,newUsersWeek:1,messagesDay:4,messagesByDay:[],topSenders:[]};
 else if(path==='/api/me/prefs' && r.request().method()==='PUT'){me.prefs={...me.prefs,...r.request().postDataJSON()};body={};}
 else if(path==='/api/chats')body=[chat,...['Design Team','Максим Ветров','Проект «Атлас»','Мама','Саша Лебедева','Telegram Tips'].map((title,i)=>({...chat,id:i+2,title,peer:{...user,id:i+3,firstName:title,lastName:'',online:i%2===0}}))];
 else if(path==='/api/chats/1')body=chat;
 else if(path.includes('/messages'))body=messages;
 else if(path==='/api/users/2')body={...user,phone:'+7 921 555-14-22',isContact:true};
 else if(path.includes('/notifications'))body={items:[],unread:0};
 else if(path.includes('/logo'))return r.fulfill({status:204});
 await r.fulfill({json:body});
});
await page.goto(process.env.SMOKE_URL || 'http://localhost:5173');
await page.waitForSelector('.chat-row');
async function mount(mode) {
 await page.evaluate(async mode => {
  window.__testRoot?.unmount();
  const {default:React} = await import('/node_modules/.vite/deps/react.js');
  const {default:{createRoot}} = await import('/node_modules/.vite/deps/react-dom_client.js');
  const {Modal, ContextMenu, useLongPress} = await import('/src/components/ui.tsx');
  const {ProfilePreviewModal} = await import('/src/components/ProfilePreview.tsx');
  const {OtpCodeInput} = await import('/src/components/OtpCodeInput.tsx');
  const h=React.createElement;
  const host=document.createElement('div');document.body.append(host);
  const root=createRoot(host);window.__testRoot=root;
  window.__completed=[];window.__longPress=0;
  function App() {
   const [value,setValue]=React.useState('123456');
   const [outer,setOuter]=React.useState(false),[inner,setInner]=React.useState(false);
   const [press,setPress]=React.useState(true),[menu,setMenu]=React.useState(false);
   function Press() {const handlers=useLongPress(()=>window.__longPress++);return h('button',{...handlers,id:'long-press'},'Press');}
   if(mode==='profile') return h(ProfilePreviewModal,{onClose:()=>{}});
   if(mode==='otp') return h(OtpCodeInput,{value,onChange:setValue,onComplete:code=>window.__completed.push(code)});
   if(mode==='press') return h('div',null,press&&h(Press),h('button',{id:'remove',onClick:()=>setPress(false)},'Remove'));
   return h('div',null,h('button',{id:'launch',onClick:()=>setOuter(true)},'Open'),
    outer&&h(Modal,{title:'Outer',onClose:()=>setOuter(false)},
     h('button',{id:'nested',onClick:()=>setInner(true)},'Nested'),h('input',{id:'modal-input'}),
     h('button',{id:'menu',onClick:()=>setMenu(true)},'Menu')),
    inner&&h(Modal,{title:'Inner',onClose:()=>setInner(false)},h('input',{id:'inner-input'})),
    menu&&h(ContextMenu,{x:310,y:850,onClose:()=>setMenu(false),items:Array.from({length:30},(_,i)=>({label:'Action '+i,onClick:()=>{}}))}));
  }
  root.render(h(App));
 },mode);
}
await mount('otp');
const cells=page.locator('.otp-cell');
await cells.nth(2).focus();await page.keyboard.press('Backspace');
assert.deepEqual(await cells.evaluateAll(nodes=>nodes.map(n=>n.value)),['1','2','','4','5','6'],'deleting a middle digit preserves cell positions');
await cells.nth(2).fill('9');
assert.deepEqual(await page.evaluate(()=>window.__completed),['129456']);
await cells.nth(4).fill('987654');
assert.deepEqual(await cells.evaluateAll(nodes=>nodes.map(n=>n.value)),['9','8','7','6','5','4'],'full autofill replaces the entire code from any cell');
await mount('overlays');await page.locator('#launch').click();
await page.getByRole('dialog',{name:'Outer'}).waitFor();
await page.locator('#menu').focus();await page.keyboard.press('Tab');
assert.equal(await page.evaluate(()=>document.activeElement === document.querySelector('.modal-head button')),true,'Tab cycles inside dialog');
await page.keyboard.press('Shift+Tab');assert.equal(await page.evaluate(()=>document.activeElement.id),'menu');
await page.locator('#nested').click();await page.getByRole('dialog',{name:'Inner'}).waitFor();
await page.keyboard.press('Escape');await page.getByRole('dialog',{name:'Inner'}).waitFor({state:'detached'});
assert.equal(await page.getByRole('dialog',{name:'Outer'}).count(),1,'Escape only closes top dialog');
assert.equal(await page.evaluate(()=>document.activeElement.id),'nested','focus returns to opener');
// A viewer above a dialog keeps its keyboard controls and focus.
await page.evaluate(()=>{
 const viewer=document.createElement('div');viewer.className='viewer';
 const control=document.createElement('button');control.id='viewer-control';viewer.append(control);
 document.body.append(viewer);control.focus();
});
assert.equal(await page.evaluate(()=>document.activeElement.id),'viewer-control');
await page.keyboard.press('Escape');
assert.equal(await page.getByRole('dialog',{name:'Outer'}).count(),1,'viewer owns Escape above a dialog');
await page.evaluate(()=>document.querySelector('.viewer').remove());
await page.locator('#menu').click();await page.locator('.ctx-menu').waitFor();
await page.keyboard.press('End');
assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Action 29','End focuses last menu action');
await page.keyboard.press('ArrowDown');
assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Action 0','Down wraps to first menu action');
await page.keyboard.press('ArrowUp');
assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Action 29','Up wraps to last menu action');
await page.keyboard.press('Escape');await page.locator('.ctx-menu').waitFor({state:'detached'});
assert.equal(await page.getByRole('dialog',{name:'Outer'}).count(),1,'menu Escape leaves dialog open');
await page.keyboard.press('Escape');await page.locator('.modal').waitFor({state:'detached'});
assert.equal(await page.evaluate(()=>document.activeElement.id),'launch');
for(const width of [320,390,768,1568]) {
 await page.setViewportSize({width,height:480});
 await page.locator('#launch').click();await page.locator('#menu').click();
 await page.locator('.ctx-menu.ready').waitFor();
 await page.waitForTimeout(300);
 const rect=await page.locator('.ctx-menu').boundingBox();

 assert.ok(rect.x>=0&&rect.x+rect.width<=width&&rect.y>=0&&rect.y+rect.height<=480,`menu visible on ${width}px short viewport`);
 await page.screenshot({path:`/tmp/timba-ui-${width}.png`});
 await page.keyboard.press('Escape');await page.locator('.ctx-menu').waitFor({state:'detached'});
 await page.keyboard.press('Escape');await page.locator('.modal').waitFor({state:'detached'});
}
// A slow response for the previous privacy viewer must not replace the new one.
await page.route('**/api/search?*',r=>r.fulfill({json:{users:[user]}}));
await page.route('**/api/me/profile-preview*',async r=>{
 const selected=new URL(r.request().url()).searchParams.has('viewer');
 if(!selected) await new Promise(resolve=>setTimeout(resolve,700));
 await r.fulfill({json:{...user,firstName:selected?'Новый':'Старый',lastName:'Просмотр'}});
});
await mount('profile');
await page.locator('.profile-preview select option[value="2"]').waitFor({state:'attached'});
await page.locator('.profile-preview select').selectOption('2');
await page.waitForFunction(()=>document.querySelector('.profile-preview h2')?.textContent.includes('Новый'));
await page.waitForTimeout(800);
assert.ok((await page.locator('.profile-preview h2').innerText()).includes('Новый'),'old profile response is ignored');
await mount('press');await page.locator('#long-press').waitFor();
await page.locator('#long-press').evaluate(el=>el.dispatchEvent(new TouchEvent('touchstart',{bubbles:true,touches:[new Touch({identifier:1,target:el,clientX:10,clientY:10})]})));
await page.locator('#remove').click();await page.waitForTimeout(600);
assert.equal(await page.evaluate(()=>window.__longPress),0,'unmounted long press cannot open a stray menu');
// Real Composer with fixture uploads: React may batch the queue update, but each file must start once.
let uploads=0, uploadFailures=0, sends=0, releaseSend;
await page.route('**/api/files',async r=>{
 uploads++;
 if(uploadFailures){uploadFailures--;return r.fulfill({status:503,json:{error:'unavailable',message:'Пробная ошибка загрузки'}});}
 await r.fulfill({json:{id:`file-${uploads}`,kind:'file',name:'test.txt',mime:'text/plain',size:4}});
});
await page.route('**/api/chats/1/messages',async r=>{
 if(r.request().method()!=='POST')return r.fulfill({json:messages});
 sends++;
 await new Promise(resolve=>{releaseSend=resolve});
 await r.fulfill({status:503,json:{error:'unavailable',message:'Пробная ошибка отправки'}});
});
await page.setViewportSize({width:1568,height:900});
await page.goto(new URL('/c/1',process.env.SMOKE_URL || 'http://localhost:5173').href);
let composer=page.locator('.composer-shell').last();
await composer.waitFor();
await composer.locator('input[type=file]').last().setInputFiles([
 {name:'one.txt',mimeType:'text/plain',buffer:Buffer.from('one')},
 {name:'two.txt',mimeType:'text/plain',buffer:Buffer.from('two')},
]);
await composer.locator('.att-done').nth(1).waitFor();
assert.equal(uploads,2,'each selected attachment starts uploading exactly once');
await composer.locator('textarea').fill('Подпись');
await composer.locator('.send-btn').evaluate(el=>{el.click();el.click()});
await page.waitForFunction(()=>document.querySelectorAll('.att-strip .att').length===0);
await composer.locator('textarea').fill('Новая мысль');
assert.equal(sends,1,'a double click cannot send the same queue twice');
releaseSend();
await composer.locator('.att-done').nth(1).waitFor();
assert.equal(await composer.locator('textarea').inputValue(),'Подпись\n\nНовая мысль','failed send preserves both original and newly typed text');
await composer.locator('.att-remove').first().click();
await composer.locator('.att-remove').first().click();
uploadFailures=1;
await composer.locator('input[type=file]').last().setInputFiles({name:'retry.txt',mimeType:'text/plain',buffer:Buffer.from('retry')});
await composer.locator('.att-retry').waitFor();
assert.ok(await composer.locator('.send-btn').isDisabled(),'a failed attachment cannot be silently dropped while sending its caption');
await composer.locator('.att-retry').click();
await composer.locator('.att-done').waitFor();
assert.equal(uploads,4,'retry starts exactly one new upload');
let scheduled=0, releaseSchedule;
await page.route('**/api/chats/1/scheduled',async r=>{
 scheduled++;
 await new Promise(resolve=>{releaseSchedule=resolve});
 await r.fulfill({json:{}});
});
await composer.locator('textarea').fill('Запланированное сообщение');
await composer.locator('.send-btn').click({button:'right'});
await page.getByRole('menuitem',{name:'Отправить позже',exact:true}).click();
await page.getByRole('button',{name:'Запланировать',exact:true}).click();
await composer.locator('.att').waitFor({state:'detached'});
await composer.locator('textarea').fill('Следующий черновик');
assert.equal(scheduled,1);
releaseSchedule();
await composer.locator('.send-btn:not(:disabled)').waitFor();
assert.equal(await composer.locator('textarea').inputValue(),'Следующий черновик','scheduled send keeps newer text typed during request');
for(const theme of ['light','dark']) {
 await page.setViewportSize({width:320,height:640});
 await page.evaluate(async theme=>(await import('/src/lib/theme.ts')).applyPrefs({theme,colorTheme:'slate'}),theme);
 await page.waitForTimeout(450);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`no horizontal overflow on narrow ${theme} screen`);
 await page.screenshot({path:`/tmp/timba-composer-${theme}-320.png`});
}

const cursor = 1030;
const historyStart = Date.now() - 200 * 60_000;
const history = Array.from({ length: 200 }, (_, i) => ({
  ...messages[0], id: 1001 + i, text: `Сообщение ${1001 + i}`, createdAt: historyStart + i * 60_000,
})).filter(message => message.id !== cursor);
Object.assign(chat, { lastReadId: cursor, lastMessage: history.at(-1), unreadCount: 170 });
let failHistory = true;
let finishNewer;
const historyQueries = [];
const receipts = [];
await page.route('**/api/chats/1/messages?*', async route => {
  const query = new URL(route.request().url()).searchParams;
  const limit = Number(query.get('limit'));
  historyQueries.push(query);
  if (failHistory) {
    failHistory = false;
    return route.fulfill({ status: 503, json: { error: 'unavailable' } });
  }
  const around = Number(query.get('around'));
  const after = Number(query.get('after'));
  const before = Number(query.get('before'));
  let items = history;
  if (around) {
    const half = Math.floor(limit / 2);
    items = [...history.filter(m => m.id <= around).slice(-(half + 1)), ...history.filter(m => m.id > around).slice(0, half)];
  } else if (after) {
    await new Promise(resolve => { finishNewer = resolve; });
    items = history.filter(m => m.id > after).slice(0, limit);
  } else {
    items = (before ? history.filter(m => m.id < before) : history).slice(-limit);
  }
  return route.fulfill({ json: items });
});
await page.route('**/api/chats/1/read', async route => {
  receipts.push(route.request().postDataJSON().messageId);
  await route.fulfill({ json: {} });
});
const chatUrl = new URL('/c/1', process.env.SMOKE_URL || 'http://localhost:5173').href;
await page.setViewportSize({ width: 390, height: 720 });
await page.goto(chatUrl);
await page.getByText('Не удалось загрузить переписку').waitFor();
await page.getByRole('button', { name: 'Повторить', exact: true }).click();
const separator = page.locator('.messages .unread-sep');
const latest = page.getByRole('button', { name: 'К последним сообщениям' });
await separator.waitFor();
assert.equal(historyQueries[1].get('around'), String(cursor), 'opening uses the read cursor, including when that row is gone');
assert.equal(await separator.evaluate(node => node.nextElementSibling.id), 'msg-1031');
const divider = await separator.boundingBox();
const feed = await page.locator('.messages').boundingBox();
assert.ok(divider.y >= feed.y && divider.y + divider.height < feed.y + feed.height, 'the first unread divider is in view');
assert.equal(await page.locator('#msg-1200').count(), 0, 'opening does not jump to the last page');

await page.locator('.composer textarea').fill(Array(8).fill('Строка длинного черновика').join('\n'));
for (const [width, theme] of [[390, 'dark'], [1568, 'light']]) {
  await page.setViewportSize({ width, height: 720 });
  await page.evaluate(async theme => (await import('/src/lib/theme.ts')).applyPrefs({ theme, colorTheme: 'slate' }), theme);
  const button = await latest.boundingBox();
  const footer = await page.locator('.chat-foot').boundingBox();
  assert.ok(button.y + button.height < footer.y, `latest button is above expanded composer at ${width}px`);
}
const scrollToPageEnd = async id => {
  const request = page.waitForRequest(request => new URL(request.url()).searchParams.get('after') === String(id));
  await page.locator('.messages').evaluate(node => { node.scrollTop = 0; });
  await request;
};
await scrollToPageEnd(1055);
const anchorBefore = await page.locator('#msg-1055').boundingBox();
finishNewer();
await page.locator('#msg-1105').waitFor({ state: 'attached' });
const anchorAfter = await page.locator('#msg-1055').boundingBox();
assert.ok(Math.abs(anchorAfter.y - anchorBefore.y) < 3, 'paging forward keeps the previously visible messages in place');
await scrollToPageEnd(1105);
await latest.click();
assert.ok(await latest.isDisabled(), 'the latest jump waits for paging already in flight');
assert.deepEqual(receipts, [], 'reaching the end of a detached page does not mark the chat read');
const readResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/chats/1/read');
finishNewer();
await page.locator('#msg-1200').waitFor();
await latest.waitFor({ state: 'hidden' });
await readResponse;
assert.deepEqual(receipts, [1200]);
assert.equal(await separator.count(), 0, 'the divider does not move to a later unread message');
await page.locator('.composer textarea').fill('');

await page.goto(`${chatUrl}/m/1015`);
await page.locator('#msg-1015.flash').waitFor({ state: 'attached' });
assert.equal(await separator.count(), 0, 'a direct message link takes precedence over unread placement');
assert.deepEqual(receipts, [1200]);

const listChats = [
  { id: 2, title: 'Прочитанный чат', pinnedAt: 1 },
  { id: 3, title: 'Без звука', unreadCount: 2, me: { ...chat.me, notificationsMuted: true } },
  { id: 4, title: 'Отмечен вручную', markedUnread: true },
  { id: 5, title: 'Новый в архиве', unreadCount: 1, archived: true },
  { id: 6, title: 'Прочитан в архиве', archived: true },
  { id: 7, title: 'С упоминанием', unreadMentions: [1210] },
].map((item) => ({
  ...chat, unreadCount: 0, ...item,
  peer: { ...user, id: item.id + 10, username: `peer_${item.id}` },
}));
await page.route('**/api/chats', route => route.fulfill({ json: listChats }));
const folderFilters = { private: false, groups: false, channels: false, excludeRead: false, excludeMuted: false, excludeArchived: true };
await page.route('**/api/folders', route => route.fulfill({ json: [
  { id: 1, title: 'Рабочие', filters: folderFilters, includeIds: [2, 3], excludeIds: [] },
  { id: 2, title: 'Личные', filters: folderFilters, includeIds: [2], excludeIds: [] },
] }));
await page.route('**/api/chats/4/unread', async route => {
  const marked = listChats.find(item => item.id === 4);
  marked.markedUnread = route.request().postDataJSON().unread;
  await route.fulfill({ json: marked });
});
await page.route('**/api/search?*', route => route.fulfill({ json: { users: [], groups: [] } }));
await page.route('**/api/search/messages?*', route => route.fulfill({ json: { messages: [], hasMore: false } }));
await page.setViewportSize({ width: 320, height: 640 });
await page.goto(new URL('/', chatUrl).href);
const chatList = page.locator('.chat-list');
const row = id => chatList.locator(`.chat-swipe[data-chat="${id}"]`);
const rowIds = () => chatList.locator('.chat-swipe[data-chat]').evaluateAll(rows => rows.map(node => Number(node.dataset.chat)).sort());
const tabSearch = page.locator('.sidebar .tab-search');
const filter = tabSearch.getByRole('button', { name: 'Непрочитанные', exact: true });
await row(2).waitFor();
await page.getByRole('button', { name: 'Новый чат', exact: true }).focus();
await page.keyboard.press('Tab');
assert.equal(await filter.evaluate(node => document.activeElement === node), true, 'the unread filter is in the tab order');
await page.keyboard.press('Space');
assert.equal(await filter.getAttribute('aria-pressed'), 'true');
assert.deepEqual(await rowIds(), [3, 4, 7], 'muted chats, manual unread marks and mentions remain visible');

const tabs = page.locator('.folder-tabs');
await tabs.getByRole('button', { name: /^Рабочие/ }).click();
assert.deepEqual(await rowIds(), [3], 'filter applies within the current folder');
await tabs.getByRole('button', { name: /^Личные/ }).click();
await chatList.getByRole('status').getByText('Непрочитанных чатов нет').waitFor();
await tabs.getByRole('button', { name: /^Все чаты/ }).click();
await row(4).locator('.chat-row').click({ button: 'right' });
const markedRead = page.waitForResponse(response => new URL(response.url()).pathname === '/api/chats/4/unread');
await page.getByRole('menuitem', { name: 'Пометить прочитанным', exact: true }).click();
assert.equal((await markedRead).request().postDataJSON().unread, false);
await row(4).waitFor({ state: 'detached' });

await chatList.locator('.archive-row').click();
assert.deepEqual(await rowIds(), [5]);
assert.equal(await filter.getAttribute('aria-pressed'), 'true', 'the filter stays on in the archive');
for (const [width, theme] of [[320, 'dark'], [1568, 'light']]) {
  await page.setViewportSize({ width, height: 720 });
  await page.evaluate(async theme => (await import('/src/lib/theme.ts')).applyPrefs({ theme, colorTheme: 'slate' }), theme);
  const button = await filter.boundingBox();
  const search = await tabSearch.locator('.search-box').boundingBox();
  assert.ok(button.x + button.width <= search.x && search.x + search.width <= width, `archive toolbar fits at ${width}px`);
}
await filter.click();
assert.deepEqual(await rowIds(), [5, 6]);
await filter.click();
await tabSearch.getByRole('button', { name: 'Назад', exact: true }).click();
await tabSearch.getByPlaceholder('Поиск').fill('Прочитанный чат');
await row(2).waitFor();
await tabSearch.getByRole('button', { name: 'Отмена', exact: true }).click();
assert.equal(await filter.getAttribute('aria-pressed'), 'true');
assert.deepEqual(await rowIds(), [3, 7], 'clearing search restores the unread filter');

const quick = page.locator('.chat-quick');
await quick.getByText('Упоминания').click();
assert.deepEqual(await rowIds(), [7]);
await quick.getByText('Закреплённые').click();
assert.deepEqual(await rowIds(), [2]);
const input = tabSearch.getByPlaceholder('Поиск');
await input.click();
await page.locator('.sidebar .search-filter-panel summary').click();
const period = page.locator('.sidebar .search-periods').getByText('7 дней');
const dated = page.waitForRequest(request => request.url().includes('/search/messages?') && request.url().includes('since='));
await period.click();
const dates = new URL((await dated).url()).searchParams;
assert.ok(Number(dates.get('until')) > Number(dates.get('since')));
await tabSearch.getByText('Отмена').click();
assert.deepEqual(await rowIds(), [2], 'cancel clears dates and restores pinned selection');
await input.fill('Прочитанный');
await tabSearch.getByRole('button', { name: 'Очистить' }).click();
assert.ok(await input.evaluate(el => document.activeElement === el));
await input.press('Escape');
await quick.waitFor();
const toggle = tabSearch.locator('.quick-toggle');
await toggle.click();
assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
assert.equal(await quick.count(), 0);
assert.deepEqual(await rowIds(), [2], 'compact mode retains the selected filter');
assert.ok(await tabs.isVisible(), 'compact mode keeps user folders available');
await page.reload();
await toggle.waitFor();
assert.equal(await toggle.getAttribute('aria-expanded'), 'false', 'compact preference survives reload');
await toggle.click();
await quick.waitFor();
await page.keyboard.press('Control+Shift+f');
assert.ok(await input.evaluate(el => document.activeElement === el));
await input.fill('Прочитанный чат');
await input.press('ArrowDown');
assert.ok(await row(2).locator('.chat-row').evaluate(el => document.activeElement === el));
await page.keyboard.press('ArrowUp');
assert.ok(await input.evaluate(el => document.activeElement === el));
await input.press('Escape');

assert.deepEqual(errors,[]);
await browser.close();
console.log('PASS profile ordering, OTP, overlay keyboard/menu navigation, short-screen menus, long-press cleanup, uploads/retry, single send/failure recovery, schedule draft preservation, narrow themes, unread history, latest jump and unread chat filter');
