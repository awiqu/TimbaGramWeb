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
assert.deepEqual(errors,[]);
await browser.close();
console.log('PASS profile ordering, OTP, overlay keyboard/menu navigation, short-screen menus, long-press cleanup, uploads/retry, single send/failure recovery, schedule draft preservation, light/dark 320px');
