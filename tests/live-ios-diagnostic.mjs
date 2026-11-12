import { chromium, webkit } from 'playwright';
const SITE = 'https://game.dagstudio.ru/';
let failed = false;
const summarized = [];
for (const [browserName,browserType] of [['WebKit (iPhone)',webkit],['Chromium',chromium]]) {
  const browser = await browserType.launch({headless:true});
  try {
    for (const swMode of ['allow','block']) {
      const context = await browser.newContext({
        viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:swMode,
        userAgent: browserName.startsWith('WebKit')
          ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'
          : undefined
      });
      const page=await context.newPage();
      const logs=[];
      page.on('console',msg=>{if(msg.type()==='error')logs.push('console: '+msg.text().slice(0,250));});
      page.on('pageerror',err=>logs.push('pageerror: '+err.message.slice(0,350)));
      page.on('requestfailed',req=>{if(req.url().includes('dagstudio.ru')) logs.push('failed: '+req.url().split('?')[0]+' '+req.failure()?.errorText);});
      page.on('response',resp=>{
        if(resp.url().includes('/js/') && resp.status()>=400) logs.push('HTTP '+resp.status()+': '+resp.url().split('?')[0]);
      });
      try {
        const response=await page.goto(SITE,{waitUntil:'domcontentloaded',timeout:25000});
        const pageStatus=response?.status()??0;
        await page.waitForTimeout(10500);
        const diagnostic=await page.evaluate(()=>({
          active:document.querySelector('.screen.active')?.id,
          bootReady:document.querySelector('#screen-loading')?.classList.contains('active')===false,
          build:document.querySelector('meta[name="quiz-build"]')?.content,
          scripts:[...document.scripts].map(s=>({src:s.src,type:s.type})),
          serviceWorker: !!navigator.serviceWorker?.controller,
          standalone:window.matchMedia('(display-mode:standalone)').matches,
          loaded:document.readyState
        }));
        summarized.push({browserName,swMode,pageStatus,diagnostic,logs:logs.slice(0,15)});
        if(pageStatus!==200||diagnostic.active!=='screen-menu')failed=true;
        console.log('LIVE '+browserName+' serviceWorkers='+swMode+' HTTP '+pageStatus+' screen='+diagnostic.active+' errors='+logs.length);
      }catch(e){failed=true;summarized.push({browserName,swMode,failure:e.message,logs:logs.slice(0,20)});}
      await context.close();
    }
  }finally{await browser.close();}
}
for(const entry of summarized) console.log('DIAGNOSTIC '+JSON.stringify(entry));
if(failed)process.exitCode=1;
