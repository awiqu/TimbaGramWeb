// Fixture UI test: no Docker daemon, GitHub dispatch or production actions.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createServer } from 'node:http';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const publicDir = path.resolve('panel/public');
const server = createServer(async(req,res)=>{
 const file = path.join(publicDir, req.url==='/'?'index.html':req.url.slice(1));
 try { const data = await fs.readFile(file); res.setHeader('content-type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html'); res.end(data); }
 catch {res.writeHead(404);res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try {
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 const page=await browser.newPage();const errors=[],actions=[];
 page.on('pageerror',e=>errors.push(e.message));
 const sha='a'.repeat(40);
 const container={exists:true,running:true,status:'running',name:'timbagram',sha:'b'.repeat(40),image:'timbagram:latest',url:'https://example.test',uptimeSec:200,health:{ok:true,ms:4}};
 const state={panel:{version:'test',now:Date.now(),githubReady:true,dockerOk:true,sourceOk:true,ciReady:true,images:Array.from({length:10},(_,i)=>String(i).repeat(40)),accounts:[]},prod:container,dev:{...container,name:'timbagram-dev'},git:{main:{sha,author:'Автор',message:'Изменение',url:'https://example.test/commit',date:new Date().toISOString()},fetchedAt:Date.now()},notifications:[],deployments:[],jobs:[],runs:[],devices:[]};
 await page.route('**/api/**',async route=>{
  const url=new URL(route.request().url());
  if(url.pathname==='/api/events') return route.fulfill({contentType:'text/event-stream',body:': connected\n\n'});
  if(url.pathname==='/api/action') {
   assert.equal(route.request().headers()['x-panel-action'],'1');
   const action=route.request().postDataJSON();actions.push(action);
   if(action.action==='images.cleanup') state.panel.images=state.panel.images.slice(0,4);
   return route.fulfill({json:{ok:true}});
  }
  return route.fulfill({json:url.pathname==='/api/state'?state:{ok:true}});
 });
 const base=`http://127.0.0.1:${server.address().port}`;
 for(const width of [320,390,1440]) {
  await page.setViewportSize({width,height:900});await page.goto(base);
  const deploy=page.getByRole('button',{name:'Сразу в прод',exact:true}).first();await deploy.click();
  await page.getByRole('dialog').waitFor();
  assert.ok((await page.getByRole('dialog').innerText()).includes(sha.slice(0,7)));
  await page.getByRole('button',{name:'В прод',exact:true}).click();
  await page.waitForFunction(()=>!document.querySelector('.overlay'));
  await page.waitForTimeout(100);
  assert.equal(actions.at(-1).action,'deploy.start');assert.equal(actions.at(-1).sha,sha);
  assert.ok(!actions.some(a=>a.action==='dev.build'),'direct deploy does not build the test server');
  await page.goto(`${base}/#/deploys`);
  await page.getByRole('button',{name:'Удалить старые образы',exact:true}).click();
  assert.ok((await page.getByRole('dialog').innerText()).includes('отката'));
  await page.getByRole('button',{name:'Удалить старые',exact:true}).click();
  await page.waitForTimeout(150);assert.equal(actions.at(-1).action,'images.cleanup');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`panel overflow ${width}`);
  await page.screenshot({path:`/tmp/timba-panel-${width}.png`,fullPage:true});
 }
 state.jobs=[{id:'busy',status:'running',target:'panel',title:'Очистка старых образов',lines:[]}];
 await page.reload();
 assert.equal(await page.getByRole('button',{name:'Удалить старые образы',exact:true}).isDisabled(),true);
 assert.equal(await page.getByRole('button',{name:'Сразу в прод',exact:true}).isDisabled(),true);
 state.jobs=[];state.panel.githubReady=false;
 await page.reload();assert.equal(await page.getByRole('button',{name:'Сразу в прод',exact:true}).isDisabled(),true);
 assert.deepEqual(errors,[]);
 console.log('PASS panel direct deploy SHA/confirmation, cleanup/refresh, busy states, 320/390/1440px');
} finally { await browser?.close(); await new Promise(resolve=>server.close(resolve)); }
