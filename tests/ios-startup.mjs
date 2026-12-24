import { chromium, webkit } from 'playwright';

const ROOT = 'http://127.0.0.1:8765/';
let failed = false;
const engines=process.env.QUIZ_CHROMIUM_PATH ? [['Chromium',chromium]] : [['Safari WebKit',webkit],['Chromium',chromium]];
for (const [label, engine] of engines) {
  const browser=await engine.launch({headless:true,...(process.env.QUIZ_CHROMIUM_PATH ? {executablePath:process.env.QUIZ_CHROMIUM_PATH,args:['--no-sandbox']} : {})});
  try {
    const context=await browser.newContext({
      viewport:{width:390,height:844},deviceScaleFactor:3,isMobile:true,hasTouch:true,
      serviceWorkers:'block'
    });
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror', e=>errors.push(e.message));
    await page.goto(ROOT,{waitUntil:'domcontentloaded'});
    await page.locator('#screen-menu.active').waitFor({timeout:15000});
    if(errors.length)throw new Error('Page errors: '+errors.join('; '));
    const boot=await page.evaluate(()=>({
      loading:document.getElementById('screen-loading').classList.contains('active'),
      menu:document.getElementById('screen-menu').classList.contains('active'),
      repairShown:getComputedStyle(document.getElementById('loading-recovery')).visibility
    }));
    if(boot.loading||!boot.menu)throw new Error('Normal startup not finished '+JSON.stringify(boot));
    console.log('PASS '+label+' normal startup reaches menu');
    await page.addInitScript(() => {
      localStorage.setItem('quiz_settings',JSON.stringify({
        sound:true,music:false,theme:'dark',fullscreen:true,timeMode:60
      }));
      // Emulate iOS where the Fullscreen API isn't implemented.
      try {Object.defineProperty(Element.prototype,'requestFullscreen',{value:undefined,configurable:true});}
      catch {}
    });
    await page.reload({waitUntil:'domcontentloaded'});
    await page.locator('#screen-menu.active').waitFor({timeout:15000});
    if(errors.length)throw new Error('Fullscreen preference caused startup error: '+errors.join('; '));
    const hidden=await page.locator('#setting-fullscreen').evaluate(node=>node.closest('.setting-row').hidden);
    if(!hidden)throw new Error('Unsupported Fullscreen switch is exposed on Safari');
    console.log('PASS '+label+' saved fullscreen setting never breaks Safari startup');


    // Switch the test DOM to the game without sending answers or creating players.
    await page.evaluate(()=>{
      const game=document.getElementById('screen-game');
      const menu=document.getElementById('screen-menu');
      menu.classList.remove('active');menu.classList.add('hidden');
      game.classList.add('active');game.classList.remove('hidden');
      document.body.dataset.screen='screen-game';
      document.getElementById('sunrise-main-nav').hidden=true;
      document.getElementById('sunrise-game-nav').hidden=false;
      document.documentElement.style.setProperty('--sun-top','74px');
    });
    const rect=await page.evaluate(()=>{
      const button=document.getElementById('btn-exit-game').getBoundingClientRect();
      return {top:button.top,bottom:button.bottom,viewport:innerHeight,pad:getComputedStyle(document.getElementById('screen-game')).paddingTop};
    });
    if(rect.top<70||rect.bottom>rect.viewport||parseFloat(rect.pad)<74)
      throw new Error(label+' top buttons overlap simulated iPhone notch: '+JSON.stringify(rect));
    console.log('PASS '+label+' game buttons clear 74px simulated iPhone safe area');
    await context.close();

    // A VPN can interrupt an ES-module graph even while returning HTML/CSS.
    const offline=await browser.newContext({
      viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'
    });
    const broken=await offline.newPage();
    await broken.route('**/js/menu.js',route=>route.abort('failed'));
    await broken.goto(ROOT,{waitUntil:'domcontentloaded'});
    await broken.locator('#loading-recovery').waitFor({state:'visible',timeout:15000});
    if(!await broken.locator('#btn-loading-retry').isVisible())
      throw new Error('The offline recovery retry is hidden');
    console.log('PASS '+label+' VPN blocked module shows recovery instead of infinite spinner');
    await broken.evaluate(() => localStorage.setItem('quiz_playerName','PreservedLocalProfile'));
    await broken.locator('#btn-loading-fix-cache').click();
    await broken.locator('#loading-recovery-text').filter({
      hasText:'Кэш сохранён'
    }).waitFor({timeout:10000});
    const preserved=await broken.evaluate(()=>localStorage.getItem('quiz_playerName'));
    if(preserved!=='PreservedLocalProfile')
      throw new Error('Cache repair erased the saved player name');
    console.log('PASS '+label+' failed repair preserves player data and cached resources');
    await broken.unroute('**/js/menu.js');
    await broken.locator('#btn-loading-retry').click();
    await broken.locator('#screen-menu.active').waitFor({timeout:15000});
    console.log('PASS '+label+' retry starts game when VPN connection returns');
    await offline.close();
  }catch(error){failed=true;console.error('FAIL '+label+':',error);}
  finally{await browser.close();}
}
if(failed)process.exitCode=1;
