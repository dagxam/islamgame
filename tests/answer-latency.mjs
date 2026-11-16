import { chromium } from 'playwright';

const browser = await chromium.launch({headless:true});
const BASE = 'http://127.0.0.1:8765/';
try {
  const context = await browser.newContext({
    viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'
  });
  const page = await context.newPage();
  await page.goto(BASE,{waitUntil:'domcontentloaded'});
  await page.locator('#screen-menu.active').waitFor({timeout:12000});
  await page.locator('#btn-play').click();
  await page.locator('#screen-login.active').waitFor();
  await page.locator('#btn-play-guest').click();
  await page.locator('#screen-game.active').waitFor({timeout:12000});

  // Artificially slow down accepted replies. A click must illuminate immediately,
  // while the next question should not wait for an additional 700-800ms.
  let accepted = 0;
  await page.route('**/api.php?action=answer', async route => {
    const response = await route.fetch();
    if (response.status() === 200) accepted++;
    await new Promise(resolve => setTimeout(resolve,180));
    await route.fulfill({response});
  });
  await page.evaluate(() => {
    window.__answerTapAt = null;
    window.__answerReplyAt = null;
    const original = window.fetch.bind(window);
    window.fetch = async (...args) => {
      const response = await original(...args);
      if (String(args[0]).includes('action=answer')) window.__answerReplyAt = performance.now();
      return response;
    };
    document.getElementById('ui-answers').querySelector('button').addEventListener(
      'click', () => window.__answerTapAt = performance.now(),{once:true,capture:true}
    );
  });
  await page.locator('#ui-answers button').first().click();
  await page.locator('#ui-answers .answer-pending').waitFor({state:'visible',timeout:2500});
  const pending=await page.evaluate(() => ({
    seconds:document.getElementById('ui-timer').textContent,
    pending:!!document.querySelector('#ui-answers .answer-pending')
  }));
  if (!pending.pending) throw Error('Tap was not immediately acknowledged');
  await page.waitForFunction(() => document.getElementById('ui-question-num')?.textContent === '2',
    null,{timeout:12000});
  const timing=await page.evaluate(() => ({
    clickToNext:performance.now()-window.__answerTapAt,
    replyToNext:performance.now()-window.__answerReplyAt
  }));
  if(timing.replyToNext>500 || timing.clickToNext>1300)
    throw Error('Extra post-response delay persists: '+JSON.stringify(timing));
  console.log('PASS answer tap is immediate and next question follows response quickly',JSON.stringify(timing));

  // Rapid second tap is queued rather than silently discarded or penalized.
  await page.locator('#ui-answers button').nth(1).click();
  await page.waitForFunction(() => document.getElementById('ui-question-num')?.textContent === '3',
    null,{timeout:12000});
  if(accepted!==2) throw Error('Accepted answer count differs: '+accepted);
  console.log('PASS fast consecutive taps are accepted once each');
  await context.close();
} finally {
  await browser.close();
}
console.log('ALL answer responsiveness tests passed');
