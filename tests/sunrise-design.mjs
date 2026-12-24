import assert from 'node:assert/strict';
import { mkdirSync,readFileSync,writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
assert.equal(process.env.QUIZ_TEST_LOCAL_ONLY,'1','Local test only');
const base='http://127.0.0.1:8765/';
const statePath='data/private/state.php';
const guard='<?php http_response_code(404); exit; ?>\n';
const browser=await chromium.launch({headless:true,...(process.env.QUIZ_CHROMIUM_PATH ? {executablePath:process.env.QUIZ_CHROMIUM_PATH,args:['--no-sandbox']} : {})});
mkdirSync('sunrise-shots',{recursive:true});
try {
  const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,serviceWorkers:'block'});
  const pg=await ctx.newPage();const errors=[];pg.on('pageerror',e=>errors.push(String(e)));
  await pg.goto(base,{waitUntil:'domcontentloaded'});
  await pg.locator('#screen-menu.active').waitFor();
  await pg.waitForTimeout(600);
  assert.equal(await pg.locator('html').getAttribute('data-theme'),'light');
  const top=pg.locator('.sunrise-topbar'),bottom=pg.locator('.sunrise-bottombar');
  assert(await top.isVisible() && await bottom.isVisible());
  assert.equal(await pg.locator('#btn-nav-home').getAttribute('aria-current'),'page');
  assert(await pg.locator('.main-logo-img').evaluate(x=>x.complete&&x.naturalWidth>0));
  await pg.screenshot({path:'sunrise-shots/menu.png'});
  await pg.locator('#btn-play').click();await pg.locator('#screen-login.active').waitFor();
  await pg.locator('#account-tab-create').click();
  assert.equal(await pg.locator('#register-form input:not([type=file])').count(),2);
  assert(await pg.locator('#btn-play-guest').isVisible());
  const username='golden_sunrise_12345'; // exactly 20 chars
  assert.equal(username.length,20);
  await pg.locator('#register-username').fill(username);await pg.locator('#register-password').fill('qZ76!p');
  await pg.locator('#register-password').blur();
  await pg.waitForTimeout(500);await pg.screenshot({path:'sunrise-shots/register.png'});
  const req=pg.waitForRequest(r=>r.url().includes('action=register_account'));
  await pg.locator('#btn-save-name').click();
  assert.deepEqual(Object.keys((await req).postDataJSON()).sort(),['avatar','password','username']);
  await pg.locator('#screen-game.active').waitFor();
  const profile=await pg.evaluate(async()=>await (await fetch('/api.php?action=profile')).json());
  assert.equal(profile.profile.username,username);assert.equal(profile.profile.avatar,'logo');assert(profile.profile.linked);
  assert(await pg.locator('#sunrise-main-nav').isHidden());
  assert(await pg.locator('#btn-exit-game').isVisible());assert(await pg.locator('#btn-skip-question').isVisible());
  await pg.waitForTimeout(600);await pg.screenshot({path:'sunrise-shots/game.png'});
  await pg.locator('#btn-skip-question').click();await pg.waitForFunction(()=>document.querySelector('#ui-question-num').textContent==='2');
  assert((await pg.locator('#ui-score').textContent()).includes('0'));
  // Complete only this isolated local session to test real server-authoritative ranking rendering.
  const raw=readFileSync(statePath,'utf8');assert(raw.startsWith(guard));const st=JSON.parse(raw.slice(guard.length));
  const pid=Object.keys(st.players).find(k=>st.players[k].username===username);
  const sid=Object.keys(st.sessions).find(k=>st.sessions[k].playerId===pid);
  assert(pid&&sid);st.sessions[sid].expires=Math.floor(Date.now()/1000)-1;
  writeFileSync(statePath,guard+JSON.stringify(st));
  // Existing game status endpoint used; no score is inserted by this test.
  const finished=await pg.evaluate(async sid=>await (await fetch('/api.php?action=status',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({session:sid})})).json(),sid);
  assert.equal(finished.finished,true);assert.equal(finished.name,username);
  assert.equal(finished.score,0);
  await pg.locator('#btn-exit-game').click();await pg.locator('#screen-menu.active').waitFor();
  await pg.locator('#btn-leaderboard').click();await pg.locator('#screen-leaderboard.active').waitFor();
  await pg.locator('#leaderboard-table tbody').getByText(username,{exact:false}).waitFor();
  assert(!(await pg.locator('#leaderboard-table tbody').textContent()).includes('golden_sunrise_ ·'));
  assert.equal(await pg.locator('#btn-leaderboard').getAttribute('aria-current'),'page');
  await pg.waitForTimeout(500);await pg.screenshot({path:'sunrise-shots/hall.png'});
  // Isolated browser fixture for the four-player podium; score ranking was
  // verified above with the real PHP endpoint and by the scoring tests.
  const examples=[
    {name:'LegacyFour',username:'player_four',avatar:'🌙',records:{60:12},games:2},
    {name:'LegacyTwo',username:'amina22',avatar:'🌙',records:{60:32},games:2},
    {name:'LegacyOne',username:'player_one',avatar:'🌙',records:{60:38},games:4},
    {name:'LegacyThree',username:'sabr_01',avatar:'🌙',records:{60:29},games:1}
  ];
  await pg.route('**/api.php?action=leaderboard',route=>route.fulfill({json:examples}));
  await pg.locator('#btn-leaderboard').click();
  await pg.locator('.sunrise-podium-card.rank-1 strong').filter({hasText:'player_one'}).waitFor();
  assert.equal(await pg.locator('.sunrise-podium-card').count(),3);
  assert.equal(await pg.locator('#leaderboard-table tbody tr').count(),1);
  assert((await pg.locator('#leaderboard-table tbody').textContent()).includes('player_four'));
  assert(!(await pg.locator('#screen-leaderboard').textContent()).includes('LegacyOne'));
  await pg.waitForTimeout(500);await pg.screenshot({path:'sunrise-shots/hall-example.png'});
  await pg.unroute('**/api.php?action=leaderboard');
  await pg.locator('#btn-settings').click();await pg.locator('#screen-settings.active').waitFor();
  assert.equal(await pg.locator('#btn-settings').getAttribute('aria-current'),'page');
  await pg.waitForTimeout(600);await pg.screenshot({path:'sunrise-shots/settings.png'});
  await pg.locator('#setting-theme').locator('xpath=..').click();
  assert.equal(await pg.locator('html').getAttribute('data-theme'),'dark');
  await pg.locator('#btn-nav-home').click();await pg.locator('#screen-menu.active').waitFor();
  assert.equal(await pg.locator('html').getAttribute('data-theme'),'dark');
  assert.deepEqual(errors,[]);
  console.log('PASS real browser: logo, safe-area bars, login/password only, 20-char login, guest option, skip, server score/ranking login, theme and navigation');
  await ctx.close();
} finally { await browser.close(); }

// The v1.4.2 premium shell is checked in both CI browser engines.
await import("./premium-layout.mjs");
