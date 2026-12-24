import {chromium,webkit} from 'playwright';
import {mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';
assert.equal(process.env.QUIZ_TEST_LOCAL_ONLY,'1','Local test only');
const base='http://127.0.0.1:8765/';
const devices=[['tiny',320,640,20,0],['iphone-se',375,667,20,0],['iphone',390,844,59,34],['iphone-large',430,932,59,34],['android',360,800,24,24],['tablet',768,1024,24,20],['landscape',844,390,0,20]];
const engines=process.env.QUIZ_CHROMIUM_PATH?[['Chromium',chromium]]:[['Chromium',chromium],['WebKit',webkit]];
mkdirSync('premium-shots',{recursive:true});
function sleep(ms){return new Promise(r=>setTimeout(r,ms));}
async function measure(page,screen){return page.evaluate((screen)=>{
 const s=document.getElementById('screen-'+screen),root=document.documentElement,b=document.body,top=document.querySelector('.sunrise-topbar'),bottom=document.querySelector('.sunrise-bottombar');
 const rect=x=>{const r=x.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height}};
 const ids=screen==='menu'?['btn-play','btn-menu-account']:['ui-question-text','ui-answers','btn-skip-question','btn-exit-game'];
 const hidden=ids.filter(id=>!document.getElementById(id));
 return {rootHeight:root.scrollHeight,rootClient:root.clientHeight,bodyHeight:b.scrollHeight,bodyClient:b.clientHeight,rootWidth:root.scrollWidth,clientWidth:root.clientWidth,screenScrollHeight:s.scrollHeight,screenHeight:s.clientHeight,top:rect(top),bottom:rect(bottom),viewport:innerHeight,targets:Object.fromEntries(ids.filter(id=>!hidden.includes(id)).map(id=>[id,rect(document.getElementById(id))])),question:screen==='game'?{scroll:document.querySelector('.question-container').scrollHeight,client:document.querySelector('.question-container').clientHeight}:null,theme:root.dataset.theme,topBg:getComputedStyle(top).backgroundColor,bottomBg:getComputedStyle(bottom).backgroundColor,font:getComputedStyle(document.querySelector('.sunrise-brand strong')).fontFamily,bodyFont:getComputedStyle(b).fontFamily};
},screen);}
for(const [engine,browserType] of engines){
 const browser=await browserType.launch({headless:true,...(process.env.QUIZ_CHROMIUM_PATH?{executablePath:process.env.QUIZ_CHROMIUM_PATH,args:['--no-sandbox']}:{})});
 try{
 for(const [name,w,h,top,bottom] of devices)for(const mode of ['light','dark']){
  const context=await browser.newContext({viewport:{width:w,height:h},isMobile:true,hasTouch:true,deviceScaleFactor:1,serviceWorkers:'block'});const page=await context.newPage();
  await page.addInitScript(({mode,top,bottom})=>{localStorage.setItem('quiz_settings',JSON.stringify({theme:mode,sound:false,music:false}));document.addEventListener('DOMContentLoaded',()=>{document.documentElement.style.setProperty('--safe-area-inset-top',top+'px');document.documentElement.style.setProperty('--safe-area-inset-bottom',bottom+'px');});},{mode,top,bottom});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base,{waitUntil:'domcontentloaded'});await page.locator('#screen-menu.active').waitFor({timeout:15000});await page.evaluate(()=>document.fonts.ready);await sleep(550);
  assert(await page.evaluate(async()=>{await Promise.all([document.fonts.load('700 18px "Khaib Logo Serif"','ВОПРОСЫ ПРО ИСЛАМ'),document.fonts.load('500 16px "Quiz Golos"','Проверь свои знания')]);return document.fonts.check('700 18px "Khaib Logo Serif"','ВОПРОСЫ ПРО ИСЛАМ')&&document.fonts.check('500 16px "Quiz Golos"','Проверь свои знания');}),'Cyrillic font missing');
  let m=await measure(page,'menu');
  const prefix=`${engine}-${name}-${mode}`;
  assert(m.rootHeight<=m.rootClient+1 && m.bodyHeight<=m.bodyClient+1 && m.rootWidth<=m.clientWidth+1,`${prefix} root scrolls ${JSON.stringify(m)}`);assert(m.screenScrollHeight<=m.screenHeight+2,`${prefix} entire menu scrolls ${JSON.stringify(m)}`);assert(Math.abs(m.top.y)<=1 && Math.abs(m.bottom.bottom-h)<=1,`${prefix} chrome moved ${JSON.stringify(m)}`);assert(m.topBg===m.bottomBg,`${prefix} system areas mismatched`);assert(m.targets['btn-play'].y>=m.top.bottom-1&&m.targets['btn-menu-account'].bottom<=m.bottom.y+1,`${prefix} menu controls overlap chrome ${JSON.stringify(m)}`);
  assert(m.font.includes('Khaib Logo Serif')&&m.bodyFont.includes('Quiz Golos'),`${prefix} wrong typography`);
  const wordmark=await page.locator('#game-brand-title').evaluate(el=>{const r=el.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(el);const rr=range.getBoundingClientRect();const emblem=document.querySelector('.sunrise-emblem').getBoundingClientRect();return {text:el.textContent,right:rr.right,left:rr.left,logoRight:document.querySelector('.main-logo-img').getBoundingClientRect().right,emblemLeft:emblem.left,elementRight:r.right};});
  assert.equal(wordmark.text,'ВОПРОСЫ ПРО ИСЛАМ',prefix+' logo title');
  assert(wordmark.left>=wordmark.logoRight-1&&wordmark.right<=wordmark.emblemLeft+1&&wordmark.right<=wordmark.elementRight+2,`${prefix} wordmark overlaps ${JSON.stringify(wordmark)}`);
  const logo=await page.locator('.premium-hero-logo').evaluate(el=>({loaded:el.complete&&el.naturalWidth>0,top:el.getBoundingClientRect().top,bottom:el.getBoundingClientRect().bottom,right:el.getBoundingClientRect().right,width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height}));assert(logo.loaded&&logo.top>=m.top.bottom-1&&logo.bottom<=m.bottom.y+1&&logo.width<=w&&(w>h?logo.right<=m.targets['btn-play'].x+1:logo.bottom<=m.targets['btn-play'].y+1),`${prefix} original logo overflow ${JSON.stringify(logo)}`);
  await page.screenshot({path:`premium-shots/${prefix}-menu.png`});
  // Render a typical question with the real app's existing markup. No results written.
  await page.evaluate(()=>{document.querySelectorAll('.screen').forEach(s=>{s.classList.toggle('active',s.id==='screen-game');s.classList.toggle('hidden',s.id!=='screen-game');});document.body.dataset.screen='screen-game';document.getElementById('sunrise-main-nav').hidden=true;document.getElementById('sunrise-game-nav').hidden=false;document.getElementById('ui-question-text').textContent='Сколько столпов в исламе?';document.getElementById('ui-question-num').textContent='1';document.getElementById('ui-score').textContent='🌙 0';document.getElementById('ui-timer').textContent='24';document.getElementById('ui-progress').style.transform='scaleX(.4)';let grid=document.getElementById('ui-answers');grid.replaceChildren();['Три','Пять','Шесть','Семь'].forEach((value,i)=>{const b=document.createElement('button');b.type='button';b.className='answer-btn';const a=document.createElement('span');a.className='letter';a.textContent='АБВГ'[i];const v=document.createElement('span');v.className='text';v.textContent=value;b.append(a,v);grid.appendChild(b);});});await sleep(300);m=await measure(page,'game');assert(m.screenScrollHeight<=m.screenHeight+2,`${prefix} game root scrolls ${JSON.stringify(m)}`);assert(m.question.scroll<=m.question.client+2,`${prefix} typical question scrolls ${JSON.stringify(m)}`);assert(m.targets['ui-answers'].bottom<=m.bottom.y+1,`${prefix} answer hidden ${JSON.stringify(m)}`);assert(m.targets['btn-skip-question'].bottom<=h-bottom+1,`${prefix} skip overlaps iPhone gesture area`);assert.equal(errors.length,0,`${prefix} app errors ${errors}`);await page.screenshot({path:`premium-shots/${prefix}-game.png`});
  console.log('PASS',prefix);await context.close();
 }
 }finally{await browser.close();}
}
