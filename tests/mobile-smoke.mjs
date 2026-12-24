import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = process.env.QUIZ_URL || 'https://game.khaib.ru/';
const devices = [
  ['android-small',320,640],
  ['iphone-se',375,667],
  ['iphone-14',390,844],
  ['android-large',432,960],
  ['tablet',768,1024],
  ['landscape',844,390]
];
mkdirSync('mobile-layout-shots',{recursive:true});
const browser = await chromium.launch({headless:true,...(process.env.QUIZ_CHROMIUM_PATH ? {executablePath:process.env.QUIZ_CHROMIUM_PATH,args:['--no-sandbox']} : {})});
let failed = false;
try {
  for (const [name,width,height] of devices) {
    const page = await browser.newPage({viewport:{width,height},deviceScaleFactor:1,hasTouch:true,isMobile:true});
    try {
      await page.addInitScript(() => { localStorage.setItem('quiz_settings',JSON.stringify({theme:'dark'})); });
      await page.goto(base,{waitUntil:'domcontentloaded',timeout:45000});
      try {
        await page.locator('#screen-menu.active').waitFor({timeout:20000});
      } catch {
        // Temporary network or script-loading errors must be retried once.
        await page.reload({waitUntil:'domcontentloaded',timeout:45000});
        await page.locator('#screen-menu.active').waitFor({timeout:20000});
      }
      await page.waitForTimeout(550);
      await verifyScreen(page,name,'menu');
      await page.screenshot({path:`mobile-layout-shots/${name}-menu.png`});
      await page.locator('#btn-settings').click();
      await page.locator('#screen-settings.active').waitFor({timeout:10000});
      await verifyScreen(page,name,'settings');
      await page.screenshot({path:`mobile-layout-shots/${name}-settings.png`});
      await page.locator('#setting-theme').locator('xpath=..').click();
      await page.waitForTimeout(700);
      const palette = await page.evaluate(() => ({
        theme: document.documentElement.dataset.theme,
        background: getComputedStyle(document.documentElement).getPropertyValue('--bg-dark').trim()
      }));
      if (palette.theme !== 'light' || !palette.background.includes('#f4ead6'))
        throw new Error('Light palette was not applied');
      await verifyScreen(page,name,'settings-light');
      await page.screenshot({path:`mobile-layout-shots/${name}-settings-light.png`});
      // Render a representative long question locally; no player is registered or scored.
      await page.evaluate(() => {
        document.querySelectorAll('.screen').forEach(s => {
          s.classList.toggle('active', s.id === 'screen-game');
          s.classList.toggle('hidden', s.id !== 'screen-game');
        });
        document.body.dataset.screen='screen-game';
        document.getElementById('sunrise-main-nav').hidden=true;
        document.getElementById('sunrise-game-nav').hidden=false;
        document.getElementById('ui-question-text').textContent =
          'Проверочный длинный вопрос: как должен отображаться текст на небольшом смартфоне, когда он занимает несколько строк и не помещается по высоте экрана?';
        const grid=document.getElementById('ui-answers');
        grid.replaceChildren();
        for(let i=0;i<4;i++){
          const b=document.createElement('button');
          b.type='button'; b.className='answer-btn';
          b.textContent=String.fromCharCode(65+i)+'. Вариант ответа с достаточно длинным описанием для проверки переноса текста на телефоне';
          grid.appendChild(b);
        }
      });
      await page.waitForTimeout(700);
      await verifyScreen(page,name,'game');
      await page.screenshot({path:`mobile-layout-shots/${name}-game.png`});
      const colors = await page.evaluate(() => {
        const button=document.querySelector('#ui-answers .answer-btn');
        return {color:getComputedStyle(button).color,background:getComputedStyle(button).backgroundImage};
      });
      if (!(await page.locator('#ui-answers .answer-btn').first().evaluate(el=>getComputedStyle(el).backgroundColor)).includes('rgb(255, 249, 237)'))
        throw new Error('Light answer background was not applied');
      const buttons=page.locator('#ui-answers .answer-btn');
      await buttons.last().scrollIntoViewIfNeeded();
      const visible=await buttons.last().isVisible();
      if(!visible)throw new Error('Last answer cannot be reached');
      console.log(`PASS ${name} (${width}x${height})`);
    } catch(e){
      console.error(`FAIL ${name}: ${e.message}`);
      failed=true;
    } finally {await page.close();}
  }
} finally {await browser.close();}
if(failed)process.exitCode=1;

async function verifyScreen(page,name,screen){
  const result=await page.evaluate(()=>{
    const active=document.querySelector('.screen.active');
    const width=document.documentElement.clientWidth;
    const bad=[...active.querySelectorAll('button,input,a')].filter(el=>{
      const style=getComputedStyle(el),rect=el.getBoundingClientRect();
      return style.display!=='none' && style.visibility!=='hidden'
        && rect.width>0 && (rect.left < -3 || rect.right > innerWidth+3);
    }).map(el=>el.id||el.className||el.tagName);
    return {docScroll:document.documentElement.scrollWidth,activeScroll:active.scrollWidth,
      activeClient:active.clientWidth,width,bad};
  });
  if(result.docScroll>result.width+3 || result.activeScroll>result.activeClient+4 || result.bad.length){
    throw new Error(`${screen} overflow: ${JSON.stringify(result)}`);
  }
}
