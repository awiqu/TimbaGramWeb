import { chromium } from 'playwright';
import assert from 'node:assert/strict';
// Requires Playwright and an installed Chromium. All API responses below are fixtures.
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined,headless:true,args:['--no-sandbox']});
const page = await browser.newPage();
const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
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
 else if(path==='/api/chats')body=[chat,...['Design Team','Максим Ветров','Проект «Атлас»','Мама','Саша Лебедева','Telegram Tips'].map((title,i)=>({...chat,id:i+2,title,peer:{...user,id:i+3,firstName:title,lastName:'',online:i%2===0}}))];
 else if(path==='/api/chats/1')body=chat;
 else if(path.includes('/messages'))body=messages;
 else if(path==='/api/users/2')body={...user,phone:'+7 921 555-14-22',isContact:true};
 else if(path.includes('/notifications'))body={items:[],unread:0};
 else if(path.includes('/logo'))return r.fulfill({status:204});
 await r.fulfill({json:body});
});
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
await page.setViewportSize({width:1568,height:900});
await page.goto(new URL('/c/1', process.env.SMOKE_URL || 'http://localhost:5173').href);
await page.waitForSelector('.composer');
await page.evaluate(async()=>{const {ui}=await import('/src/store/index.ts');ui.setSidebar('chats');ui.openInfo({kind:'chat'});});
await page.waitForSelector('.info-panel .profile-hero');
await page.evaluate(async()=>{const {updatePrefs}=await import('/src/store/index.ts');updatePrefs({theme:'light'});});
assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
console.log('Runtime errors:',errors);
assert.deepEqual(errors,[]);
await browser.close();
