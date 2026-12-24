import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const root='http://127.0.0.1:8765/';
const browser=await chromium.launch({headless:true,...(process.env.QUIZ_CHROMIUM_PATH?{executablePath:process.env.QUIZ_CHROMIUM_PATH,args:['--no-sandbox']}:{})});
let failed=false;
try{
    // Test the bundled, local startup screen without touching the live game.
    const startup=await browser.newContext({viewport:{width:390,height:844},isMobile:true});
    const splash=await startup.newPage();
    const iconPattern='https://game.khaib.ru/assets/images/favicon-32x32.png**';
    await splash.route(iconPattern,route=>route.abort('failed'));
    await splash.goto(pathToFileURL(resolve('mobile/www/index.html')).href);
    await splash.waitForFunction(()=>document.getElementById('status').textContent.includes('Не удалось'),{timeout:15000});
    await splash.evaluate(()=>document.fonts.ready);
    const branded=await splash.evaluate(()=>document.querySelector('h1')?.textContent==='ВОПРОСЫ ПРО ИСЛАМ'&&getComputedStyle(document.querySelector('h1')).fontFamily.includes('Khaib Logo Serif')&&document.fonts.check('700 18px "Khaib Logo Serif"','ВОПРОСЫ ПРО ИСЛАМ')&&document.body.textContent.includes('Версия приложения: 1.4.4'));
    if(!branded)throw new Error('Bundled connection screen brand or version is stale');
    const retry=await splash.locator('#retry').isVisible();
    if(!retry)throw new Error('Offline screen does not offer retry');
    await splash.unroute(iconPattern);
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4////fwAJ+wP9fF1YxQAAAABJRU5ErkJggg==','base64');
    await splash.route(iconPattern,route=>route.fulfill({status:200,body:png,contentType:'image/png'}));
    await splash.route('https://game.khaib.ru/',route=>route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><h1 id="remote-ok">Connected</h1>'}));
    await splash.locator('#retry').click();
    await splash.locator('#remote-ok').waitFor({timeout:15000});
    console.log('PASS bundled Android startup: offline notice then online navigation');
    await startup.close();
    // Test in-flight reply loss with a real local PHP server and browser cookies.
    const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const page=await ctx.newPage();
    await page.goto(root,{waitUntil:'domcontentloaded'});
    await page.locator('#screen-menu.active').waitFor({timeout:15000});
    await page.locator('#btn-play').click();
    await page.locator('#screen-login.active').waitFor({timeout:15000});
    await page.locator('#btn-play-guest').click();
    await page.locator('#screen-game.active').waitFor({timeout:15000});
    let accepted=0;
    await page.route('**/api.php?action=answer',async route=>{
        accepted++;
        const response=await route.fetch();
        if(response.status()!==200)throw new Error('Answer not accepted before interruption');
        await ctx.setOffline(true);
        await route.abort('failed');
    });
    await page.locator('#ui-answers button').first().click();
    await page.locator('#game-network').waitFor({timeout:18000});
    await ctx.setOffline(false);
    await page.waitForFunction(()=>document.getElementById('ui-question-num')?.textContent==='2',null,{timeout:30000});
    if(accepted!==1)throw new Error('Answer was replayed, cheating/double counting risk');
    const noticeHidden=await page.locator('#game-network').isHidden();
    if(!noticeHidden)throw new Error('Network banner not dismissed after successful reconnect');
    console.log('PASS simulated VPN drop after server accepted answer; browser recovered cursor');
    await ctx.close();
    // A previously visited web/PWA client should still show the menu if VPN is down.
    const offlineContext=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const offlinePage=await offlineContext.newPage();
    await offlinePage.goto(root,{waitUntil:'domcontentloaded'});
    await offlinePage.locator('#screen-menu.active').waitFor({timeout:15000});
    await offlinePage.evaluate(async()=>{
      await Promise.race([
        navigator.serviceWorker.ready,
        new Promise((_,reject)=>setTimeout(()=>reject(new Error('PWA worker did not activate')),12000))
      ]);
    });
    await offlinePage.waitForFunction(()=>navigator.serviceWorker.controller!==null,null,{timeout:10000});
    await offlineContext.setOffline(true);
    await offlinePage.reload({waitUntil:'domcontentloaded',timeout:20000});
    await offlinePage.locator('#screen-menu.active').waitFor({timeout:15000});
    console.log('PASS offline PWA shell: menu renders after VPN disconnect');
    await offlineContext.close();
}catch(error){console.error('FAIL VPN recovery:',error);failed=true;}finally{await browser.close();}
if(failed)process.exitCode=1;
