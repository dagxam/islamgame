import { chromium, webkit } from 'playwright';
const BASE='http://127.0.0.1:8765/';
const IOS='Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const ANDROID='Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
async function ready(page){
  await page.goto(BASE,{waitUntil:'domcontentloaded',timeout:20000});
  await page.locator('#screen-menu.active').waitFor({timeout:12000});
}
for (const [name,engine,ua] of [['iPhone Safari',webkit,IOS],['Android Chromium',chromium,ANDROID]]) {
  const browser=await engine.launch({headless:true});
  try {
    const context=await browser.newContext({
      userAgent:ua,viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'
    });
    const page=await context.newPage();
    await ready(page);
    await page.locator('#install-offer').waitFor({state:'visible',timeout:10000});
    // Prompt must be automatic immediately after game menu appears.
    if(await page.locator('#screen-login.active').isVisible())
      throw Error('Installer interrupted game login');

    const guide=page.locator('#install-offer-guide');
    const action=page.locator('#install-offer-action');
    if(name==='iPhone Safari'){
      if(!await guide.isVisible()) throw Error('iPhone install steps were hidden');
      const steps=await guide.textContent();
      if(!steps.includes('Поделиться') || !steps.includes('На экран Домой') || !steps.includes('Добавить'))
        throw Error('Incomplete iOS instructions: '+steps);
      if(await page.locator('#install-offer-later').isVisible())
        throw Error('iOS has two redundant dismiss buttons');
      console.log('PASS Safari automatically shows Share > Add to Home Screen instructions');
    }else{
      if((await action.textContent()).trim()!=='Понятно')
        throw Error('Android without install event should show steps immediately');
      if(!await guide.isVisible() || !(await guide.textContent()).includes('Установить приложение'))
        throw Error('Android browser-menu fallback not shown automatically');
      console.log('PASS Android automatically shows fallback steps without beforeinstallprompt');
    }
    await page.locator('#install-offer-close').click();
    if(await page.locator('#install-offer').isVisible())throw Error('Dismiss did not close offer');
    await page.reload({waitUntil:'domcontentloaded'});
    await page.locator('#screen-menu.active').waitFor();
    await page.waitForTimeout(3500);
    if(await page.locator('#install-offer').isVisible())
      throw Error('Dismissed offer reappears on every visit');
    console.log('PASS '+name+' dismissal persists and keeps the menu usable');
    await page.locator('#btn-settings').click();
    await page.locator('#screen-settings.active').waitFor();
    if(!await page.locator('#install-app-block').isVisible())
      throw Error('Settings installation entry is missing');
    await page.locator('#btn-install-app').click();
    if(!await page.locator('#install-offer').isVisible())
      throw Error('Manual install instructions unavailable after dismissal');
    console.log('PASS '+name+' retains manual installation from settings');
    await context.close();
    if(name==='Android Chromium') {
      const context2=await browser.newContext({
        userAgent:ua,viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'
      });
      const native=await context2.newPage();
      await ready(native);
      await native.evaluate(()=>{
        window.__nativeInstallInvocations=0;
        const event=new Event('beforeinstallprompt',{cancelable:true});
        Object.defineProperty(event,'prompt',{value:()=>{
          window.__nativeInstallInvocations++;
        }});
        Object.defineProperty(event,'userChoice',{value:Promise.resolve({outcome:'accepted'})});
        window.dispatchEvent(event);
      });
      await native.locator('#install-offer').waitFor({state:'visible',timeout:10000});
      if((await native.locator('#install-offer-action').textContent()).trim()!=='Установить игру')
        throw Error('Native Android install button is not offered');
      await native.locator('#install-offer-action').click();
      await native.waitForFunction(()=>window.__nativeInstallInvocations===1);
      await native.locator('#install-offer').waitFor({state:'hidden'});
      if(await native.locator('#install-app-block').isVisible())
        throw Error('Install button remained after acceptance');
      console.log('PASS native Android install event is invoked by a user click only');
      await context2.close();
    } else {
      const context2=await browser.newContext({
        userAgent:ua,viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'
      });
      await context2.addInitScript(()=>{
        Object.defineProperty(navigator,'standalone',{value:true,configurable:true});
      });
      const installed=await context2.newPage();
      await ready(installed);
      await installed.waitForTimeout(3500);
      if(await installed.locator('#install-offer').isVisible())
        throw Error('Already-installed iPhone app shows install banner');
      await installed.locator('#btn-settings').click();
      await installed.locator('#screen-settings.active').waitFor();
      if(await installed.locator('#install-app-block').isVisible())
        throw Error('iOS standalone still has install button');
      console.log('PASS already installed iPhone Home Screen app never prompts');
      await context2.close();
    }
  } finally {await browser.close();}
}
// WebView and in-app Android browsers must not silently suppress the invitation.
{
  const browser = await chromium.launch({headless:true});
  const context = await browser.newContext({
    userAgent:'Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36',
    viewport:{width:360,height:780},isMobile:true,hasTouch:true,serviceWorkers:'block'
  });
  const page = await context.newPage();
  await ready(page);
  await page.locator('#install-offer').waitFor({state:'visible',timeout:5000});
  const guide = await page.locator('#install-offer-guide').textContent();
  if(!guide.includes('Открыть в браузере') || !guide.includes('Chrome'))
    throw Error('Embedded Android browser missing open-externally guidance');
  console.log('PASS Android embedded browser displays external-browser install help');
  await context.close();await browser.close();
}
// Dismissal is per browsing tab, not for a full week: new visits show the invitation.
{
  const browser = await webkit.launch({headless:true});
  const context = await browser.newContext({
    userAgent:IOS,viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'
  });
  const a = await context.newPage();
  await ready(a);
  await a.locator('#install-offer').waitFor({state:'visible',timeout:5000});
  await a.locator('#install-offer-close').click();
  await a.reload({waitUntil:'domcontentloaded'});
  await a.locator('#screen-menu.active').waitFor();
  await a.waitForTimeout(1000);
  if(await a.locator('#install-offer').isVisible()) throw Error('Same-tab dismissal was forgotten');
  const b = await context.newPage();
  await ready(b);
  await b.locator('#install-offer').waitFor({state:'visible',timeout:5000});
  console.log('PASS fresh tab automatically offers install after prior tab dismissed');
  await context.close();await browser.close();
}
console.log('ALL INSTALLATION UI TESTS PASSED');
