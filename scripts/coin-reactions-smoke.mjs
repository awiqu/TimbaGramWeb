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

// Financial operations below are intercepted fixtures; no real balance is touched.
let total = 17, mine = 0, balance = 1000;
let operations = [], charges = new Map(), failOnce = false, hold = null;
const dto = () => ({total, mine, balance, canSend:true, contributors:2,
 top:[{user,amount:17},{user:me,amount:mine}].filter(row=>row.amount>0).sort((a,b)=>b.amount-a.amount)});
await page.route('**/api/messages/1/coin-reactions', async route => {
 if(route.request().method()==='GET') return route.fulfill({json:dto()});
 const operation = route.request().postDataJSON(); operations.push(operation);
 if(!charges.has(operation.requestId)) {
  charges.set(operation.requestId,operation.amount);total+=operation.amount;mine+=operation.amount;
  if(balance!==-1)balance-=operation.amount;
 }
 if(hold)await hold.promise;
 if(failOnce){failOnce=false;return route.abort('failed');}
 return route.fulfill({json:dto()});
});
await page.setViewportSize({width:390,height:900});
await page.goto(new URL('/c/1',process.env.SMOKE_URL || 'http://localhost:5173').href);
const chip=page.locator('#msg-1 .coin-reaction-chip');
await chip.waitFor();
await chip.click();
const modal=page.locator('.coin-reaction-modal');
await modal.waitFor();
await modal.getByRole('button',{name:'Отправить 1 ТК',exact:true}).waitFor();
assert.equal(operations.length,0,'first tap asks for consent before a financial operation');
assert.ok((await modal.innerText()).includes('Лидеры реакций'));
assert.ok((await modal.innerText()).includes('Анна'));
assert.equal(await modal.locator('.coin-reaction-presets button').first().evaluate(el=>getComputedStyle(el).justifyContent),'center','preset labels are centered');
await modal.locator('.coin-reaction-consent input').check();
await modal.getByRole('button',{name:'Отправить 1 ТК',exact:true}).click();
await modal.waitFor({state:'detached'});
assert.equal(charges.size,1);
await chip.click();
await page.waitForFunction(()=>document.querySelector('#msg-1 .coin-reaction-chip')?.textContent.includes('19'));
assert.equal(charges.size,2,'after consent one short click sends 1 TK');
assert.equal(await modal.count(),0);
// Long press opens the amount picker without charging or bubbling to the message menu.
let bounds=await chip.boundingBox();
await page.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2);
await page.mouse.down();await page.waitForTimeout(550);await page.mouse.up();
await modal.waitFor();
assert.equal(charges.size,2,'holding never sends');
assert.equal(await page.locator('.ctx-menu').count(),0);
await modal.locator('.coin-reaction-amount input').fill('5000');
assert.equal(await modal.locator('.modal-foot button').isDisabled(),true,'insufficient funds disables send');
await modal.locator('.coin-reaction-presets button').filter({hasText:/^50$/}).click();
hold={};hold.promise=new Promise(resolve=>{hold.release=resolve});
await modal.locator('.modal-foot button').evaluate(el=>{el.click();el.click()});
await page.waitForTimeout(100);
assert.equal(operations.length,3,'double submit creates a single payment');
await page.keyboard.press('Escape');await page.waitForTimeout(200);
assert.equal(await modal.isVisible(),true,'pending operation cannot dismiss');
hold.release();hold=null;
await modal.waitFor({state:'detached'});
// Lost response: retry uses the saved UUID even after a reload.
failOnce=true;
await chip.click();
await modal.waitFor();
await modal.getByText('Ответ не получен.',{exact:false}).waitFor();
const lost=operations.at(-1);
await page.reload();await chip.waitFor();await chip.click();await modal.waitFor();
await modal.getByRole('button',{name:'Проверить и повторить',exact:true}).click();
await modal.waitFor({state:'detached'});
assert.equal(operations.at(-1).requestId,lost.requestId,'lost response reuses UUID across page reload');
assert.equal(operations.at(-1).amount,lost.amount);
assert.equal(charges.size,4,'replayed request never charges twice');
// Infinite bank balance remains usable.
balance=-1;
await chip.focus();await page.keyboard.press('ArrowDown');await modal.waitFor();
await modal.getByText('Ваш баланс: ∞ ТК',{exact:true}).waitFor();
await modal.locator('.coin-reaction-amount input').fill('1000000');
assert.equal(await modal.locator('.modal-foot button').isDisabled(),false);
assert.equal(await modal.locator('.coin-reaction-slider').getAttribute('max'),'1000');
// Modal and buttons fit narrow phones and desktop, both themes.
for(const width of [320,390,768,1568]) {
 await page.setViewportSize({width,height:700});
 for(const theme of ['light','dark']){
  await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
  assert.ok(await modal.evaluate(el=>{const b=el.getBoundingClientRect();return b.left>=-1&&b.right<=innerWidth+1}),`modal fits ${width}px ${theme}`);
  assert.ok(await modal.locator('.coin-reaction-body').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 }
}
await page.keyboard.press('Escape');await modal.waitFor({state:'detached'});
// Pointer cancellation/movement clears long press and suppresses accidental payment.
await page.setViewportSize({width:390,height:900});
const prior=operations.length;
await chip.dispatchEvent('pointerdown',{pointerId:88,pointerType:'touch',button:0,clientX:20,clientY:20});
await chip.dispatchEvent('pointercancel',{pointerId:88,pointerType:'touch'});
await page.waitForTimeout(550);
assert.equal(await modal.count(),0,'cancelled pointer cannot open picker');
assert.equal(operations.length,prior);
// Real touch input does not trigger the parent message's own long-press menu.
const cdp = await page.context().newCDPSession(page);
bounds=await chip.boundingBox();
await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:bounds.x+bounds.width/2,y:bounds.y+bounds.height/2}]});
await page.waitForTimeout(550);
await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
await modal.waitFor();await page.waitForTimeout(350);
assert.equal(operations.length,prior,'touch hold never charges on release');
assert.equal(await page.locator('.ctx-menu').count(),0,'touch hold cannot open parent message menu');
await page.screenshot({path:process.env.SMOKE_OUTPUT || '/tmp/timbagram-coin-reactions.png'});
await page.keyboard.press('Escape');await modal.waitFor({state:'detached'});
// Personalized contribution survives broadcast/edit races.
await page.evaluate(async()=>{
 const storeUrl=performance.getEntriesByType('resource').find(r=>new URL(r.name).pathname==='/src/store/index.ts').name;
 const {mapMessage,applyCoinReactionsEvent,replaceMessage,useStore}=await import(storeUrl);
 mapMessage(1,m=>({...m,coinReactions:{total:100,contributors:2,mine:40,canSend:true}}));
 const event={chatId:1,messageId:1,coinReactions:{total:100,contributors:2},userId:1,userTotal:40,amount:1};
 applyCoinReactionsEvent(event);applyCoinReactionsEvent({...event,coinReactions:{total:99,contributors:2},userTotal:39});
 const state=useStore.getState();
 const original=state.messages[1].items.find(m=>m.id===1);
 replaceMessage({...original,coinReactions:{total:80,contributors:2}});
 const result=useStore.getState().messages[1].items.find(m=>m.id===1).coinReactions;
 if(result.total!==100||result.mine!==40||!result.canSend)throw new Error('Personalized reaction data regressed');
});
// A mounted reaction selector must also survive session reset while me becomes null.
await page.evaluate(async()=>{
 const resource=path=>performance.getEntriesByType('resource').find(r=>new URL(r.name).pathname===path).name;
 const store=await import(resource('/src/store/index.ts'));
 const {CoinReactionButton}=await import(resource('/src/components/CoinReactions.tsx'));
 const {default:React}=await import(resource('/node_modules/.vite/deps/react.js'));
 const {default:{createRoot}}=await import(resource('/node_modules/.vite/deps/react-dom_client.js'));
 const host=document.createElement('div');host.id='coin-null-me-check';document.body.append(host);
 const root=createRoot(host);
 const msg=store.useStore.getState().messages[1].items.find(m=>m.id===1);
 root.render(React.createElement(CoinReactionButton,{msg,canSend:true}));
 window.disposeCoinNullCheck=()=>{root.unmount();host.remove();};
});
await page.locator('#coin-null-me-check .coin-reaction-chip').waitFor();
await page.evaluate(async()=>{
 const url=performance.getEntriesByType('resource').find(r=>new URL(r.name).pathname==='/src/store/index.ts').name;
 (await import(url)).resetSession();
});
await page.locator('#coin-null-me-check .coin-reaction-chip').waitFor({state:'detached'});
await page.evaluate(()=>window.disposeCoinNullCheck());
assert.deepEqual(errors,[]);
console.log('PASS TK first consent/one click/hold, leaderboard, balance/infinite, duplicate guards, lost-response replay, cancellation, keyboard, themes, 320–1568px and session reset with null me');
await browser.close();
