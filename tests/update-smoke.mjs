import { chromium } from 'playwright';

const base = 'http://127.0.0.1:8765/';
const OLD = 'aaaaaaaaaaaa';
const NEW = 'bbbbbbbbbbbb';
let currentBuild = OLD;
let liveBuild = OLD;
const browser = await chromium.launch({ headless: true });
let pass = false;
try {
  const context = await browser.newContext({
    viewport: {width:390,height:844}, isMobile:true, hasTouch:true, serviceWorkers:'block'
  });
  const page = await context.newPage();
  // Isolate UI tests from the real service worker: response rewriting works only for page requests.\n  // Production service worker behavior is checked by independent network/PWA tests.\n  // Simulate a production-stamped page. Test data is never sent to the live domain.
  await page.route(url => url.origin === new URL(base).origin && (url.pathname === '/' || url.pathname === '/index.html'), async route => {
    const response = await route.fetch();
    const html = (await response.text()).replace(
      '<meta name="quiz-build" content="development">',
      '<meta name="quiz-build" content="' + currentBuild + '">'
    );
    await route.fulfill({response,body:html});
  });
  await page.route('**/version.json?*', route =>
    route.fulfill({
      status:200, contentType:'application/json',
      body: JSON.stringify({build:liveBuild,platform:'web'})
    })
  );
  await page.goto(base,{waitUntil:'domcontentloaded'});
  await page.locator('#screen-menu.active').waitFor({timeout:12000});
  await page.locator('#btn-settings').click();
  await page.locator('#screen-settings.active').waitFor();
  await page.locator('#btn-check-update').click();
  await page.locator('#update-check-message').filter({
    hasText: 'Установлена актуальная версия игры.'
  }).waitFor({timeout:10000});
  if(await page.locator('#update-overlay').isVisible())
    throw new Error('False positive when build matches');
  console.log('PASS no false update notification for matching version');

  liveBuild=NEW;
  await page.locator('#btn-check-update').click();
  await page.locator('#update-overlay').waitFor({state:'visible',timeout:10000});
  if(!await page.locator('#btn-update-now').isVisible())
    throw new Error('Missing update button in modal');
  console.log('PASS new web build shows update dialog and settings button');

  await page.locator('#btn-update-later').click();
  if(!await page.locator('#update-overlay').isHidden())
    throw new Error('Later did not dismiss update dialog');
  await page.locator('#btn-check-update').click();
  await page.locator('#update-overlay').waitFor({state:'visible',timeout:10000});
  console.log('PASS Later is reversible through explicit settings check');

  await page.locator('#btn-update-now').click();
  await page.locator('#btn-update-now').filter({hasText:'Повторить обновление'}).waitFor({timeout:20000});
  if((await page.locator('meta[name="quiz-build"]').getAttribute('content'))!==OLD) throw new Error('Incomplete release must not reload');
  console.log('PASS incomplete deployment preserves existing page and offers retry');
  currentBuild=NEW; // Simulate successful publishing before the browser reloads.
  const reload=page.waitForEvent('load',{timeout:20000});
  await page.locator('#btn-update-now').click();
  await reload;
  await page.locator('#screen-menu.active').waitFor({timeout:15000});
  if((await page.locator('meta[name="quiz-build"]').getAttribute('content'))!==NEW)
    throw new Error('New build was not loaded');
  await page.waitForTimeout(2200);
  if(await page.locator('#update-overlay').isVisible())
    throw new Error('Updated build still prompts');
  if(new URL(page.url()).searchParams.has('quiz-update')) throw new Error('Update URL was not normalized');
  console.log('PASS Update reloads new version without repeated modal');

  // A new version must not interrupt an active round; defer until a safe screen.
  currentBuild=OLD;
  liveBuild=NEW;
  await page.evaluate(() => sessionStorage.removeItem('quiz-update-dismissed'));
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('#screen-menu.active').waitFor({timeout:15000});
  await page.evaluate(() => {
    document.querySelectorAll('.screen').forEach(screen => {
      screen.classList.toggle('active',screen.id === 'screen-game');
      screen.classList.toggle('hidden',screen.id !== 'screen-game');
    });
  });
  await page.waitForTimeout(2400);
  if(await page.locator('#update-overlay').isVisible())
    throw new Error('Modal appeared while game was active');
  await page.evaluate(() => {
    document.querySelector('#screen-game').classList.remove('active');
    document.querySelector('#screen-menu').classList.add('active');
    document.dispatchEvent(new CustomEvent('quiz:screen',{detail:{id:'screen-menu'}}));
  });
  await page.locator('#update-overlay').waitFor({state:'visible',timeout:8000});
  console.log('PASS update is deferred during gameplay until menu');
  await context.close();
  pass=true;
} catch (error) {
  console.error('FAIL game update flow:',error);
} finally { await browser.close(); }
if(!pass) process.exitCode=1;
