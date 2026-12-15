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
 else if(path==='/api/chats/1/search')body={messages:[],hasMore:false,nextBefore:null,incomplete:false};
 else if(path.includes('/messages'))body=messages;
 else if(path==='/api/users/2')body={...user,phone:'+7 921 555-14-22',isContact:true};
 else if(path.startsWith('/api/gifts/entry/user/')){
  const owner=path.endsWith(`/${me.id}`)?me:user;
  body={owner:{type:'user',id:owner.id,name:`${owner.firstName} ${owner.lastName}`,username:owner.username},mine:owner.id===me.id,canSend:false,accepts:[],hasVisible:false,count:0};
 }
 else if(path.includes('/notifications'))body={items:[],unread:0};
 else if(path.includes('/logo'))return r.fulfill({status:204});
 await r.fulfill({json:body});
});
await page.emulateMedia({reducedMotion:'reduce'});
for (const [width,theme] of [[320,'light'],[390,'dark']]) {
 me.prefs.theme=theme;
 await page.setViewportSize({width,height:720});
 await page.goto(process.env.SMOKE_URL || 'http://localhost:5173');
 await page.waitForSelector('.chat-row');
 assert.equal(await page.locator('html').getAttribute('data-theme'),theme);
 await page.evaluate(()=>document.documentElement.style.setProperty('--safe-bottom','20px'));
 await page.evaluate(()=>document.documentElement.style.setProperty('--safe-top','47px'));
 const header = await page.locator('.chats-header').boundingBox();
 assert.ok(header.y >= 47 && header.height < 115, 'compact header clears the notch');
 const nav=page.locator('.tab-bar');
 const appearance=()=>nav.evaluate(async el=>{
  // Let the reduced-motion transitions settle before reading the layout and colors.
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const {x,y,width,height}=el.getBoundingClientRect();
  const {backgroundColor,borderRadius,paddingBottom}=getComputedStyle(el);
  const active=getComputedStyle(el.querySelector('button.on'));
  return {x,y,width,height,backgroundColor,borderRadius,paddingBottom,activeBackground:active.backgroundColor,activeColor:active.color};
 });
 const chats=await appearance();
 assert.ok(chats.x >= 10 && Math.abs(2 * chats.x + chats.width - width) < 1, 'island floats between equal side margins');
 assert.equal(chats.y + chats.height, 700, '20px safe area stays below the island');
 assert.ok(parseFloat(chats.borderRadius) >= chats.height / 2, 'island has rounded ends');
 assert.ok(await nav.evaluate(el => getComputedStyle(el).backdropFilter.includes('blur(')), 'navigation blurs scrolling content');
 const list = page.locator('.chat-list');
 await list.evaluate(el => { el.scrollTop = el.scrollHeight; });
 const last = await list.locator('.chat-row').last().boundingBox();
 assert.ok(last.y + last.height <= chats.y, 'last chat can scroll above the island');
 await list.locator('.chat-row').last().click({button:'right'});
 const menu = page.locator('.ctx-menu.ready');
 await menu.waitFor();
 assert.ok(await menu.evaluate(el => getComputedStyle(el).backdropFilter.includes('blur(')), 'context menu uses glass');
 assert.ok(await page.locator('#root').evaluate(el => getComputedStyle(el).filter.includes('blur(')), 'defocus the list behind the menu');
 const bounds = await menu.boundingBox();
 assert.ok(bounds.y + bounds.height <= chats.y - 7, 'context menu clears the navigation island');
 await page.keyboard.press('Escape');
 await menu.waitFor({state:'detached'});
 // Even reduced motion uses a short CSS transition. Wait for the settled frame.
 await page.waitForFunction(() => getComputedStyle(document.getElementById('root')).filter === 'none', null, {timeout: 1000});
 for (const label of ['Профиль','Контакты','Звонки','Чаты']) {
  const tab=nav.getByRole('button',{name:label,exact:true});
  await tab.press('Enter');
  await nav.locator('button.on').getByText(label,{exact:true}).waitFor();
  assert.deepEqual(await appearance(),chats,`${label} shares chat navigation styling at ${width}px in ${theme} mode`);
  assert.equal(await nav.locator('[aria-current="page"]').count(),1);
  assert.equal(await tab.getAttribute('aria-current'),'page');
  const indicator = await nav.locator('.tab-track > span').boundingBox();
  const current = await tab.boundingBox();
  assert.ok(Math.abs(indicator.x - current.x) < 1 && Math.abs(indicator.width - current.width) < 1,
    'indicator follows the active tab');
  assert.equal(await tab.evaluate(el=>el===document.activeElement),true,'view change keeps keyboard focus');
 }
 assert.equal(await page.getByRole('navigation',{name:'Основные разделы'}).count(),1);
}
await page.emulateMedia({reducedMotion:'no-preference'});
console.log('PASS consistent mobile navigation, safe area and keyboard focus in both themes');
for (const width of [1568,1024,768,390,320]) {
 await page.setViewportSize({width,height:900});
 await page.goto(process.env.SMOKE_URL || 'http://localhost:5173');
 await page.waitForSelector('.chat-row');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`overflow ${width}`);
 if(width>=768){
 await page.getByRole('button',{name:'Главное меню',exact:true}).click();
 await page.waitForSelector('.navigation-panel');
 await page.keyboard.press('Escape');
 assert.equal(await page.locator('.navigation-panel').count(),0);
 }
 await page.locator('.chat-row').first().click(); await page.waitForSelector('.composer');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`chat overflow ${width}`);
 if (width < 768) {
   const field = page.locator('.composer textarea');
   await field.fill('Строка\n'.repeat(12));
   // Simulate Safari panning the page when the keyboard opens.
   await page.evaluate(() => {
     document.documentElement.style.setProperty('--safe-top', '47px');
     document.documentElement.style.setProperty('--safe-bottom', '24px');
     Object.defineProperty(visualViewport, 'height', {value: 390, configurable: true});
     Object.defineProperty(visualViewport, 'offsetTop', {value: 65, configurable: true});
     visualViewport.dispatchEvent(new Event('resize'));
     visualViewport.dispatchEvent(new Event('scroll'));
   });
   const head = await page.locator('.chat-view > .chat-head').boundingBox();
   const composer = await page.locator('.composer-wrap').boundingBox();
   assert.ok(head.y >= 65 + 47 && composer.y > head.y + head.height, 'keyboard leaves header and messages visible');
   assert.ok(composer.y + composer.height <= 65 + 390 - 24, 'composer clears keyboard and bottom inset');
   await page.evaluate(() => {
     delete visualViewport.height;
     delete visualViewport.offsetTop;
     visualViewport.dispatchEvent(new Event('resize'));
   });
   await page.locator('.chat-head .back-btn').click();
   await page.locator('.tab-bar').waitFor();
   assert.equal(await page.evaluate(()=>document.activeElement.matches('input, textarea')), false);
   const search = page.locator('.chats-header input');
   await search.focus();
   await page.locator('.tab-bar').waitFor({state:'hidden'});
   await search.press('Escape');
   await page.locator('.tab-bar').waitFor();
 }
 console.log(`PASS layout and chat ${width}px`);
}
await page.setViewportSize({width:1568,height:980});
await page.evaluate(async()=>{const {ui}=await import('/src/store/index.ts');ui.setSidebar('profile')});
await page.waitForSelector('.settings-content .form-pad');
for (const width of [1568,390,320]) {
 await page.goto(process.env.SMOKE_URL || 'http://localhost:5173');
 await page.waitForSelector('.chat-row');
 await page.setViewportSize({width,height:900});
 for (const view of ['settings','profile','appearance','notifications','privacy','about']) {
  await page.evaluate(async(view)=>{const {ui}=await import('/src/store/index.ts');ui.setSidebar(view)},view);
  await page.waitForSelector('.sidebar .side-body', {state:'visible'});
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`${view} overflow ${width}`);
 }
 console.log(`PASS settings sections ${width}px`);
}
// Desktop account navigation has one persistent home and a stable section frame.
await page.goto(process.env.SMOKE_URL || 'http://localhost:5173');
await page.waitForSelector('.chat-row');
for (const width of [1024,1280,1568]) {
 await page.setViewportSize({width,height:1000});
 await page.evaluate(async()=>{
  const {ui,useStore}=await import('/src/store/index.ts');
  useStore.setState({me:{...useStore.getState().me,isAdmin:true,isSuperAdmin:true,premiumUntil:Date.now()+86400000}});
  ui.setSidebar('settings');
 });
 await page.waitForSelector('.settings-content');
 assert.equal(await page.locator('.desktop-sidebar .profile-hero').count(),0, 'no duplicate profile card above settings');
 assert.equal(await page.locator('.desktop-account').count(),1);
 assert.equal(await page.locator('.desktop-sidebar .side-title').innerText(),'Настройки');
 const frame=await page.locator('.layout').boundingBox();
 const sidebar=await page.locator('.desktop-sidebar').boundingBox();
 for (const view of ['games','casino','appearance','settings']) {
  await page.evaluate(async view => {(await import('/src/store/index.ts')).ui.setSidebar(view)},view);
  if (view === 'games') await page.waitForSelector('.games-grid');
  await page.waitForTimeout(300);
  const next=await page.locator('.desktop-sidebar').boundingBox();
  assert.ok(Math.abs(next.x-sidebar.x)<1 && Math.abs(next.width-sidebar.width)<1,`stable sidebar for ${view} at ${width}`);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 }
 await page.evaluate(async()=>{(await import('/src/store/index.ts')).ui.openAdmin()});
 await page.waitForSelector('.admin');
 const admin=await page.locator('.admin').boundingBox();
 assert.ok(Math.abs(admin.x-frame.x)<2 && Math.abs(admin.width-frame.width)<2,`admin frame aligned at ${width}`);
 await page.evaluate(async()=>{(await import('/src/store/index.ts')).ui.setAdminOpen(false)});
 await page.waitForSelector('.admin',{state:'detached'});
 const restored=await page.locator('.desktop-sidebar').boundingBox();
 assert.ok(Math.abs(restored.x-sidebar.x)<1);
 await page.getByRole('button',{name:'Главное меню',exact:true}).click();
 assert.equal(await page.locator('.navigation-panel .navigation-account').count(),0);
 assert.equal(await page.locator('.navigation-panel').getByText('Профиль',{exact:true}).count(),0);
 assert.equal(await page.locator('.navigation-panel').getByText('Настройки',{exact:true}).count(),0);
 await page.keyboard.press('Escape');
 await page.locator('.desktop-account').click();
 await page.waitForSelector('.profile-form');
 assert.equal(await page.locator('.profile-view-btn').count(),1, 'profile preview remains available in the editor');
 await page.locator('.desktop-account').click({button:'right'});
 await page.waitForSelector('.ctx-menu');
 await page.keyboard.press('Escape');
 await page.waitForSelector('.ctx-menu',{state:'detached'});
 console.log(`PASS single account entry and stable settings/games/admin frame ${width}px`);
}
await page.setViewportSize({width:1568,height:900});
await page.goto(new URL('/c/1', process.env.SMOKE_URL || 'http://localhost:5173').href);
await page.waitForSelector('.composer');
await page.evaluate(async()=>{const {ui}=await import('/src/store/index.ts');ui.setSidebar('chats');ui.openInfo({kind:'chat'});});
await page.waitForSelector('.info-panel .profile-hero');
await page.evaluate(async()=>{const {updatePrefs}=await import('/src/store/index.ts');updatePrefs({theme:'light'});});
assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
await page.evaluate(async()=>{(await import('/src/store/index.ts')).updatePrefs({theme:'dark'});});
// Regression coverage for mobile controls and shared back gestures.
await page.setViewportSize({width:390,height:844});
await page.goto(process.env.SMOKE_URL || 'http://localhost:5173');
await page.waitForSelector('.tab-bar');
const inset = await page.locator('.tab-bar button.on').evaluate(el => {
 const button=el.getBoundingClientRect(), icon=el.querySelector('.tab-icon').getBoundingClientRect();
 return icon.top-button.top;
});
assert.ok(inset>=9, 'tab icon has comfortable top padding');
const setView = async view => {
 await page.evaluate(async view => {const {ui}=await import('/src/store/index.ts');ui.setSidebar(view)}, view);
 await page.waitForTimeout(100);
};
const viewIs = async expected => {
 await page.waitForFunction(async expected => (await import('/src/store/index.ts')).useStore.getState().sidebar===expected, expected);
};
// Dispatch touch events through Chromium, not mouse drags.
const cdp=await page.context().newCDPSession(page);
async function swipe(x,y,dx,dy=0) {
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
 for(let i=1;i<=6;i++) {
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+dx*i/6,y:y+dy*i/6}]});
 }
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await page.waitForTimeout(500);
}
await setView('settings');
const bar = await page.locator('.tab-bar').boundingBox();
await swipe(60,bar.y+bar.height/2,160);
await viewIs('settings'); // swiping on navigation leaves the current tab open
await setView('appearance');
const glassModes = page.getByRole('group', {name:'Прозрачность панелей'});
await glassModes.getByText('Плотный').click();
assert.equal(await page.locator('.settings-section-head').evaluate(el=>getComputedStyle(el).backdropFilter),'none');
await glassModes.getByText('Стекло').click();
assert.ok(await page.locator('.settings-section-head').evaluate(el=>getComputedStyle(el).backdropFilter.includes('blur(')));
const colors=page.getByRole('switch',{name:'Разноцветные иконки'});
await colors.click();
await page.waitForFunction(()=>document.documentElement.dataset.colorfulIcons==='true');
assert.equal(await colors.getAttribute('aria-checked'),'true');
assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('tg_prefs')).colorfulIcons),true);
await page.reload();
await page.waitForSelector('.chat-row');
assert.equal(await page.locator('html').getAttribute('data-colorful-icons'),'true');
await setView('appearance');
assert.equal(await glassModes.getByText('Стекло').getAttribute('aria-pressed'),'true');
await glassModes.getByText('Авто').click();
await colors.click();
assert.equal(await page.locator('html').getAttribute('data-colorful-icons'),'false');
await swipe(60,130,160);
await viewIs('settings');
await swipe(60,130,160);
await viewIs('chats');
for(const view of ['contacts','calls','profile','notifications','privacy','about','newGroup','newChannel']) {
 await setView(view);
 await swipe(60,65,160);
 await viewIs(['contacts','calls','newGroup','newChannel'].includes(view)?'chats':'settings');
}
await setView('appearance');
await swipe(60,130,30);
await viewIs('appearance'); // short drags cancel
await swipe(60,350,10,-150);
await viewIs('appearance'); // vertical scrolling is not navigation
await setView('profile');
const field = page.locator('.profile-form input').first();
const box = await field.boundingBox();
await swipe(box.x+20,box.y+20,140);
await viewIs('profile'); // text editing is not navigation
// A screen change during the exit animation must cancel the old back callback.
await setView('appearance');
await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:60,y:130}]});
await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:230,y:130}]});
await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
await setView('privacy');
await page.waitForTimeout(400);
await viewIs('privacy');
// Both the real info panel and a shared modal must dismiss on phones.
await page.goto(new URL('/c/1', process.env.SMOKE_URL || 'http://localhost:5173').href);
await page.waitForSelector('.composer');
await page.locator('button.chat-head-main').press('Enter');
await page.waitForSelector('.info-panel');
await swipe(60,300,170);
await page.waitForSelector('.info-panel',{state:'detached'});
await page.locator('.chat-head button').filter({has:page.locator('svg.lucide-search')}).click();
await page.waitForSelector('.search-head');
await swipe(60,300,170);
await page.waitForSelector('.search-head',{state:'detached'});
assert.ok(page.url().includes('/c/1'), 'search swipe closes search, not the chat');
await page.evaluate(async()=>{
 const {useStore,ui}=await import('/src/store/index.ts');
 useStore.setState({me:{...useStore.getState().me,isAdmin:true,isSuperAdmin:true}});
 ui.setAdminOpen(true);
});
await page.waitForSelector('.admin.home');
await swipe(60,65,170);
await page.waitForSelector('.admin-overlay',{state:'detached'});
await page.evaluate(async()=>{
 const {default:React}=await import('/node_modules/.vite/deps/react.js');
 const {default:{createRoot}}=await import('/node_modules/.vite/deps/react-dom_client.js');
 const {Modal}=await import('/src/components/ui.tsx');
 const host=document.createElement('div');document.body.append(host);
 const root=createRoot(host);
 root.render(React.createElement(Modal,{title:'Проверка жеста',onClose:()=>{root.unmount();host.remove()}},React.createElement('p',null,'Свайп вправо закрывает окно')));
});
await page.waitForSelector('.modal');
await page.waitForTimeout(550);
const modal = await page.locator('.modal-body').boundingBox();
await swipe(modal.x+30,modal.y+15,160);
await page.waitForSelector('.modal',{state:'detached'});
// Login compound fields must not draw a second outline around the inner input.
await page.route('**/api/auth/me',r=>r.fulfill({status:401,json:{error:'unauthorized'}}));
await page.goto(process.env.SMOKE_URL || 'http://localhost:5173');
await page.waitForSelector('.auth-card');
const login=page.locator('.auth-card .input-prefix input').first();
await login.focus();
const focus = await login.evaluate(el=>({outline:getComputedStyle(el).outlineStyle,parentShadow:getComputedStyle(el.parentElement).boxShadow,shadow:getComputedStyle(el).boxShadow}));
assert.equal(focus.outline,'none');
assert.equal(focus.shadow,'none');
assert.notEqual(focus.parentShadow,'none');
console.log('PASS mobile padding, single input ring, persisted icon colors, swipes and cancellation');
console.log('Runtime errors:',errors);
assert.deepEqual(errors,[]);
await browser.close();
