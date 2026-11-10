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
 else if(path==='/api/me/prefs' && r.request().method()==='PUT'){me.prefs={...me.prefs,...r.request().postDataJSON()};body={};}
 else if(path==='/api/chats')body=[chat,...['Design Team','Максим Ветров','Проект «Атлас»','Мама','Саша Лебедева','Telegram Tips'].map((title,i)=>({...chat,id:i+2,title,peer:{...user,id:i+3,firstName:title,lastName:'',online:i%2===0}}))];
 else if(path==='/api/chats/1')body=chat;
 else if(path==='/api/bank')body={balance:1000};
 else if(path.includes('/messages'))body=messages;
 else if(path==='/api/users/2')body={...user,phone:'+7 921 555-14-22',isContact:true};
 else if(path.includes('/notifications'))body={items:[],unread:0};
 else if(path.includes('/logo'))return r.fulfill({status:204});
 await r.fulfill({json:body});
});

messages.push({...messages[1],id:5,kind:'sticker',text:'',sticker:{id:'tg:happy',fileId:null,emoji:'😊',packId:null}});
for (const width of [320,390,768,1568]) {
 await page.setViewportSize({width,height:900});
 await page.goto(new URL('/c/1',process.env.SMOKE_URL || 'http://localhost:5173').href);
 await page.waitForSelector('.sticker-msg .msg-time');
 await page.waitForTimeout(650);
 const fits=await page.locator('.sticker-msg').evaluate(el=>{
  const bubble=el.getBoundingClientRect(), time=el.querySelector('.msg-time').getBoundingClientRect();
  return time.bottom<=bubble.bottom+.5 && time.right<=bubble.right+.5 && time.top>=bubble.top && time.height>=20;
 });
 assert.ok(fits,`sticker metadata stays inside bubble at ${width}px`);
}
await page.setViewportSize({width:390,height:900});
await page.evaluate(async()=>{(await import('/src/store/index.ts')).ui.openInfo({kind:'chat'})});
await page.waitForSelector('.info-panel');
assert.equal(await page.locator('.info-panel').getByText('Перевести ТК',{exact:true}).count(),0);
await page.evaluate(async()=>{(await import('/src/store/index.ts')).ui.closeInfo()});
let transfers=[];
let release;
const gate=new Promise(resolve=>{release=resolve});
await page.route('**/api/chats/1/send-coins',async r=>{
 transfers.push(r.request().postDataJSON());
 await gate;
 await r.fulfill({json:{...messages[1],id:99,kind:'transfer',text:transfers[0].comment,transfer:{amount:transfers[0].amount,from:me,to:user}}});
});
await page.evaluate(async()=>{
 const {useStore}=await import('/src/store/index.ts');
 useStore.setState({bank:{balance:1000}});
 const {default:React}=await import('/node_modules/.vite/deps/react.js');
 const {default:{createRoot}}=await import('/node_modules/.vite/deps/react-dom_client.js');
 const {CoinsModal}=await import('/src/components/Cards.tsx');
 const host=document.createElement('div');document.body.append(host);
 const root=createRoot(host);
 root.render(React.createElement(CoinsModal,{chat:useStore.getState().chats[1],onClose:()=>{root.unmount();host.remove()},onSent:()=>{}}));
});
await page.waitForSelector('.topup-modal');
await page.locator('.topup-modal input').first().fill('25');
await page.locator('.topup-modal input').nth(1).fill('Спасибо!');
await page.getByRole('button',{name:'Продолжить',exact:true}).click();
await page.waitForSelector('.coins-confirm-modal');
assert.equal(transfers.length,0,'review never sends a request');
assert.ok((await page.locator('.coins-confirm-modal').innerText()).includes('@anna'));
await page.locator('.coins-confirm-modal').getByRole('button',{name:'Назад',exact:true}).click();
assert.equal(await page.locator('.topup-modal input').first().inputValue(),'25');
assert.equal(transfers.length,0,'back cancels confirmation without a transfer');
await page.getByRole('button',{name:'Продолжить',exact:true}).click();
await page.keyboard.press('Escape');
await page.waitForSelector('.topup-modal',{state:'visible'});
await page.getByRole('button',{name:'Продолжить',exact:true}).click();
await page.locator('.coins-confirm-modal .btn.primary').evaluate(el=>{el.click();el.click()});
await page.waitForTimeout(200);
assert.equal(transfers.length,1,'double click cannot send twice');
await page.keyboard.press('Escape');
await page.waitForTimeout(250);
assert.equal(await page.locator('.coins-confirm-modal').isVisible(),true,'pending transfer cannot dismiss into a hidden state');
assert.deepEqual(transfers[0],{toUserId:2,amount:25,comment:'Спасибо!'});
release();
await page.waitForSelector('.coins-confirm-modal',{state:'detached'});
await page.waitForSelector('.card-transfer');
assert.deepEqual(errors,[]);
console.log('PASS sticker metadata 320–1568px, removed profile action, transfer review/back/single-send and chat card');
await browser.close();
