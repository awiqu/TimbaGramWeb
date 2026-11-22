const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
import assert from 'node:assert/strict';
// Requires Playwright and an installed Chromium. All API responses below are fixtures.
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined,headless:true,args:['--no-sandbox']});
const page = await browser.newPage();
await page.addInitScript(() => sessionStorage.setItem('tg_install_hint_hidden', '1'));
const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.stack)});
const user={id:2,username:'anna',firstName:'Анна',lastName:'Соколова',bio:'Дизайнер интерфейсов · Санкт-Петербург',avatarFileId:null,lastSeenAt:Date.now(),online:true,premium:false,badge:null,tags:[],awards:[]};
const me={...user,id:1,username:'kirill',firstName:'Кирилл',lastName:'Орлов',email:'test@example.test',prefs:{theme:'dark',colorTheme:'slate'},privacy:{},phone:'+7 999 245-18-90',isAdmin:false,isSuperAdmin:false,adminPermissions:null};
let total = 0, mine = 0, balance = 1000;
let operations = [], charges = new Map(), failOnce = false, throttleOnce = false, failLoadOnce = false, hold = null;
let unavailableReason;
let otherLeaders = [];
const summary = () => ({total, mine, canSend:true, contributors:total ? 1 : 0});
const messages=['Новая публикация канала','На этой неделе','Смотрите подборку 😊','Следующая встреча в 16:30'].map((text,i)=>({id:i+1,chatId:1,threadId:null,commentCount:i===0?1:0,views:2,senderId:null,sender:null,kind:'text',text,attachments:[],reactions:[],commenters:[],createdAt:Date.now()-600000+i*60000,replyTo:null,forwardedFrom:null,poll:null,coinReactions:{total:0,mine:0,contributors:0,canSend:true}}));
const firstPost = () => ({...messages[0],coinReactions:summary()});
const chat={id:1,type:'channel',title:'Публикации',description:'',avatarFileId:null,peer:null,memberCount:2,onlineCount:1,lastMessage:messages.at(-1),unreadCount:0,lastReadId:4,othersReadId:4,pinned:[],unreadMentions:[],commentsEnabled:true,reactionsEnabled:true,defaultPermissions:{sendMessages:true,sendMedia:true,sendPolls:true,sendStickers:true,addMembers:true},me:{isMember:true,canSend:false,canSendMedia:false,canSendPolls:false,role:'member',rights:{},permissions:{sendMessages:true,sendMedia:true,sendPolls:true,sendStickers:true},notificationsMuted:false},createdAt:Date.now(),lastActivityAt:Date.now()};
const privateChat = {...chat,id:2,type:'private',title:'Анна Соколова',peer:user};
const group = {...chat,id:3,type:'group',title:'Обсуждение'};
const legacyMessage = (chatId, threadId, id) => ({...messages[0],id,chatId,threadId,commentCount:null,sender:user,senderId:user.id,coinReactions:{total:17,mine:0,contributors:1,canSend:true}});
await page.route('**/api/**',async r=>{
 const path=new URL(r.request().url()).pathname;
 let body=[];
 if(path==='/api/app/labels')body={version:0,labels:{}};
 else if(path==='/api/app/status')body={appName:'TimbaGram',registrationOpen:true,groupCreation:true,channelCreation:true};
 else if(path==='/api/auth/me')body=me;
 else if(path==='/api/me/prefs' && r.request().method()==='PUT'){me.prefs={...me.prefs,...r.request().postDataJSON()};body={};}
 else if(path==='/api/chats')body=[chat,privateChat,group];
 else if(path==='/api/chats/1')body=chat;
 else if(path==='/api/chats/2')body=privateChat;
 else if(path==='/api/chats/3')body=group;
 else if(path==='/api/bank')body={balance:1000};
 else if(path==='/api/messages/1')body=firstPost();
 else if(path==='/api/chats/1/messages')body=[firstPost(),...messages.slice(1)];
 else if(path==='/api/chats/2/messages')body=[legacyMessage(2,null,20)];
 else if(path==='/api/chats/3/messages')body=[legacyMessage(3,null,30)];
 else if(path==='/api/chats/1/threads/1')body=[legacyMessage(1,1,99)];
 else if(path==='/api/users/2')body={...user,phone:'+7 921 555-14-22',isContact:true};
 else if(path.includes('/notifications'))body={items:[],unread:0};
 else if(path.includes('/logo'))return r.fulfill({status:204});
 await r.fulfill({json:body});
});

// Financial operations below are intercepted fixtures; no real balance is touched.
const dto = () => ({...summary(),canSend:!unavailableReason,unavailableReason,balance,
 top:[...otherLeaders,...(mine ? [{user:me,amount:mine}] : [])].sort((a,b)=>b.amount-a.amount)});
await page.route('**/api/messages/1/coin-reactions', async route => {
 if(route.request().method()==='GET') {
  if(failLoadOnce){failLoadOnce=false;return route.fulfill({status:503,json:{error:'unavailable',message:'Реакции временно недоступны'}});}
  return route.fulfill({json:dto()});
 }
 const operation = route.request().postDataJSON(); operations.push(operation);
 if(throttleOnce){throttleOnce=false;return route.fulfill({status:429,json:{error:'rate_limited',message:'Слишком много запросов'}});}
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
assert.equal((await chip.innerText()).trim(),'0 ТК');
assert.match(await chip.getAttribute('aria-label'),/Выбрать сумму/);
for (const theme of ['light','dark']) {
 await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
 const background=await chip.evaluate(el=>getComputedStyle(el).backgroundColor);
 assert.match(background,/^rgb\((\d+), \1, \1\)$/u,`the empty chip is neutral gray in ${theme}`);
}
await chip.click();
const modal=page.locator('.coin-reaction-modal');
await modal.waitFor();
await modal.getByRole('button',{name:'Отправить 1 ТК',exact:true}).waitFor();
assert.equal(operations.length,0,'first tap asks for consent before a financial operation');
assert.ok((await modal.innerText()).includes('Лидеры реакций'));
assert.ok((await modal.innerText()).includes('Поддержите канал первым'));
assert.equal(await modal.locator('.coin-reaction-presets button').first().evaluate(el=>getComputedStyle(el).justifyContent),'center','preset labels are centered');
await modal.locator('.coin-reaction-consent input').check();
await modal.getByRole('button',{name:'Отправить 1 ТК',exact:true}).click();
await modal.waitFor({state:'detached'});
assert.equal(charges.size,1);
assert.equal(await chip.evaluate(el=>el.classList.contains('is-empty')),false);
await chip.click();
await page.waitForFunction(()=>document.querySelector('#msg-1 .coin-reaction-chip')?.textContent.includes('2'));
assert.equal(charges.size,2,'after consent one short click sends 1 TK');
assert.equal(await modal.count(),0);
// Long press opens the amount picker without charging or bubbling to the message menu.
let bounds=await chip.boundingBox();
await page.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2);
await page.mouse.down();await page.waitForTimeout(550);await page.mouse.up();
await modal.waitFor();
await modal.getByText('Кирилл Орлов',{exact:true}).waitFor();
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
throttleOnce=true;
await modal.getByRole('button',{name:'Проверить и повторить',exact:true}).click();
await modal.getByText('Слишком много запросов',{exact:true}).waitFor();
await modal.getByRole('button',{name:'Проверить и повторить',exact:true}).click();
await modal.waitFor({state:'detached'});
assert.equal(operations.at(-1).requestId,lost.requestId,'lost response reuses UUID across page reload');
assert.equal(operations.at(-1).amount,lost.amount);
assert.equal(charges.size,4,'replayed request never charges twice');
// Infinite bank balance remains usable.
balance=-1;
otherLeaders = [577, 374, 166].map((amount,i)=>({user:{...user,id:2+i,firstName:['Анна','Алексей','Дмитрий'][i],lastName:''},amount}));
await chip.focus();await page.keyboard.press('ArrowDown');await modal.waitFor();
await modal.getByText('Ваш баланс: ∞ ТК',{exact:true}).waitFor();
await modal.evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished)));
const amountInput=modal.locator('.coin-reaction-amount input');
const slider=modal.getByRole('slider');
const thumb=modal.locator('.coin-reaction-thumb');
const badge=modal.locator('.coin-reaction-amount');
const sparks=modal.locator('.coin-reaction-sparks i').first();
await slider.focus();await slider.press('ArrowRight');
assert.equal(await amountInput.inputValue(),'2','keyboard can choose small amounts one coin at a time');
assert.equal(await slider.getAttribute('aria-valuetext'),'2 ТК');
await slider.press('Home');
const firstThumb=await thumb.boundingBox(), firstBadge=await badge.boundingBox(), track=await slider.boundingBox();
await page.mouse.move(firstThumb.x+firstThumb.width/2,firstThumb.y+firstThumb.height/2);
await page.mouse.down();
await page.mouse.move(track.x+track.width*.7,track.y+track.height/2,{steps:10});
assert.equal(await sparks.evaluate(el=>getComputedStyle(el).animationName),'coin-reaction-spark-drag');
assert.ok(Number(await amountInput.inputValue())>100,'drag changes the amount');
assert.ok((await thumb.boundingBox()).x>firstThumb.x+70,'thumb follows the drag');
assert.ok((await badge.boundingBox()).x>firstBadge.x+70,'amount badge follows the drag');
await page.mouse.up();
await slider.press('End');
assert.equal(await amountInput.inputValue(),'10000','slider reaches 10,000 TK');
assert.equal(await modal.locator('.coin-reaction-leaderboard li').count(),3);
await modal.getByText('С этой суммой вы выйдете на первое место',{exact:true}).waitFor();
const more=modal.getByText('Другие участники',{exact:true});
await more.click();
await modal.getByText('Кирилл Орлов',{exact:true}).waitFor();
await more.click();
await page.emulateMedia({reducedMotion:'reduce'});
await slider.focus();
assert.equal(await sparks.evaluate(el=>getComputedStyle(el).animationName),'none');
await page.emulateMedia({reducedMotion:'no-preference'});
await amountInput.fill('1000000');
assert.equal(await modal.locator('.modal-foot button').isDisabled(),false);
// Modal and buttons fit narrow phones and desktop, both themes.
for(const width of [320,390,768,1568]) {
 await page.setViewportSize({width,height:700});
 await modal.evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished)));
 for(const theme of ['light','dark']){
  await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
  assert.ok(await modal.evaluate(el=>{const b=el.getBoundingClientRect();return b.left>=-1&&b.right<=innerWidth+1}),`modal fits ${width}px ${theme}`);
  assert.ok(await modal.locator('.coin-reaction-body').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  const cardBox=await modal.locator('.coin-reaction-picker').boundingBox(), badgeBox=await badge.boundingBox();
  assert.ok(badgeBox.x>=cardBox.x && badgeBox.x+badgeBox.width<=cardBox.x+cardBox.width,'amount stays inside the card at maximum');
 }
}
await page.keyboard.press('Escape');await modal.waitFor({state:'detached'});
failLoadOnce=true;
await chip.focus();await page.keyboard.press('ArrowDown');await modal.waitFor();
const loadError=modal.getByText('Реакции временно недоступны',{exact:true});
await loadError.waitFor();
await modal.getByRole('button',{name:'Повторить загрузку',exact:true}).click();
await modal.getByRole('button',{name:'Отправить 1 ТК',exact:true}).waitFor();
assert.equal(await loadError.count(),0,'successful reload clears the stale error');
await page.keyboard.press('Escape');await modal.waitFor({state:'detached'});
// Pointer cancellation/movement clears long press and suppresses accidental payment.
await page.setViewportSize({width:390,height:900});
const prior=operations.length;
await chip.dispatchEvent('pointerdown',{pointerId:88,pointerType:'touch',isPrimary:true,button:0,clientX:20,clientY:20});
await chip.dispatchEvent('pointercancel',{pointerId:88,pointerType:'touch',isPrimary:true});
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
await modal.evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished)));
const touchThumb=await thumb.boundingBox(), touchTrack=await slider.boundingBox();
const touchY=touchTrack.y+touchTrack.height/2;
await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:touchThumb.x+touchThumb.width/2,y:touchY}]});
for(const position of [.2,.35,.5]){
 await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:touchTrack.x+touchTrack.width*position,y:touchY}]});
}
await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
assert.ok(Number(await amountInput.inputValue())>100,'touch drag changes the amount without closing the sheet');
assert.equal(operations.length,prior,'adjusting the slider never sends a payment');
await amountInput.fill('640');
await page.locator('.coin-reaction-balance').click();
await page.getByText('ТК-реакция отправлена',{exact:true}).waitFor({state:'hidden'});
await page.screenshot({path:process.env.SMOKE_OUTPUT || '/tmp/timbagram-coin-reactions.png'});
otherLeaders=[];
await page.keyboard.press('Escape');await modal.waitFor({state:'detached'});
// A denied payment explains the restriction and keeps the leaderboard accessible.
unavailableReason='own_channel';
await chip.focus();await page.keyboard.press('ArrowDown');await modal.waitFor();
await modal.getByText('ТК получает владелец канала. В своём канале можно ставить обычные реакции.',{exact:true}).waitFor();
await modal.getByText('Лидеры реакций',{exact:true}).waitFor();
assert.equal(await modal.locator('.coin-reaction-amount').count(),0);
assert.equal(operations.length,prior);
await page.keyboard.press('Escape');await modal.waitFor({state:'detached'});
unavailableReason=undefined;
// Personalized contribution survives broadcast/edit races.
await page.evaluate(async()=>{
 const storeUrl=performance.getEntriesByType('resource').find(r=>new URL(r.name).pathname==='/src/store/index.ts').name;
 const {mapMessage,applyCoinReactionsEvent,replaceMessage,loadMessages,useStore}=await import(storeUrl);
 mapMessage(1,m=>({...m,coinReactions:{total:100,contributors:2,mine:80,canSend:true}}));
 const event={chatId:1,messageId:1,coinReactions:{total:100,contributors:2},userId:1,userTotal:80,amount:1};
 applyCoinReactionsEvent(event);applyCoinReactionsEvent({...event,coinReactions:{total:99,contributors:2},userTotal:79});
 const state=useStore.getState();
 const original=state.messages[1].items.find(m=>m.id===1);
 replaceMessage({...original,coinReactions:{total:80,contributors:2}});
 const refresh=loadMessages(1);
 applyCoinReactionsEvent(event);
 await refresh;
 const result=useStore.getState().messages[1].items.find(m=>m.id===1).coinReactions;
 if(result.total!==100||result.mine!==80||!result.canSend)throw new Error(`Personalized reaction data regressed: ${JSON.stringify(result)}`);
});
// Turning off reactions immediately makes an existing total read-only, even with quick sending enabled.
await page.evaluate(async()=>{
 const url=performance.getEntriesByType('resource').find(r=>new URL(r.name).pathname==='/src/store/index.ts').name;
 (await import(url)).patchChat(1,{reactionsEnabled:false});
});
await page.locator('#msg-1').getByRole('button',{name:/Посмотреть лидеров/}).waitFor();
await chip.click();await modal.getByText('Лидеры реакций',{exact:true}).waitFor();
assert.equal(await modal.locator('.coin-reaction-amount').count(),0);
assert.equal(operations.length,prior);
await page.keyboard.press('Escape');await modal.waitFor({state:'detached'});
// The header post opened directly from a comment link is outside the loaded channel feed.
const base=process.env.SMOKE_URL || 'http://localhost:5173';
for (const [path,id] of [['/c/2',20],['/c/3',30],['/c/1/t/1',99]]) {
 await page.goto(new URL(path,base).href);
 const row=page.locator(`#msg-${id}`);
 await row.waitFor();
 assert.equal(await row.locator('.coin-reaction-chip').count(),0,`legacy paid reactions are hidden on ${path}`);
}
await chip.waitFor();
const previousTotal=total;
await chip.click();
await page.waitForFunction(total=>document.querySelector('#msg-1 .coin-reaction-chip')?.textContent.trim()===`${total} ТК`,previousTotal+1);
await page.goto(new URL('/c/1',base).href);
await chip.waitFor();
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
 root.render(React.createElement(CoinReactionButton,{msg,reactionsEnabled:true}));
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
console.log('PASS channel-only TK reactions, consent, animated slider, reduced motion, ranked cards, balance, duplicate guards, lost-response replay, load retry, touch, keyboard, layout and thread header updates');
await browser.close();
