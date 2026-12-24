import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chromium, webkit } from 'playwright';
assert.equal(process.env.QUIZ_TEST_LOCAL_ONLY,'1','Local synthetic data only');
const base='http://127.0.0.1:8765/';
const password=execFileSync('php',['scripts/setup-admin.php'],{encoding:'utf8'}).trim().split('One-time generated password (save securely): ')[1];
assert(password,'Fresh local admin credential required');
const engines=process.env.QUIZ_CHROMIUM_PATH ? [['Chromium',chromium]] : [['WebKit',webkit],['Chromium',chromium]];
const authPassword='LocalTestPass2026!';
for(const [name,type] of engines){
 const browser=await type.launch(process.env.QUIZ_CHROMIUM_PATH?{executablePath:process.env.QUIZ_CHROMIUM_PATH,args:['--no-sandbox']}:{});
 try {
  const guest=await browser.newContext({viewport:{width:320,height:650},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  const pg=await guest.newPage();
  await pg.goto(base); await pg.locator('#screen-menu.active').waitFor();
  await pg.locator('#btn-settings').click(); await pg.locator('#screen-settings.active').waitFor();
  assert(!await pg.locator('#settings-admin-link').isVisible(),'Guest must not see admin link');
  // Normal account with the same display name as owner must not get the link.
  const normal='ordinary_'+name.toLowerCase();
  const reg=await pg.evaluate(async ({normal,authPassword}) => {
    const res=await fetch('/api.php?action=register_account',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:normal,password:authPassword})});return res.status;
  },{normal,authPassword});
  assert.equal(reg,200);
  await pg.reload(); await pg.locator('#screen-menu.active').waitFor(); await pg.locator('#menu-logout-block').waitFor({state:'visible'}); await pg.locator('#btn-settings').click();
  assert(!await pg.locator('#settings-admin-link').isVisible());
  const owner=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  const game=await owner.newPage();
  await game.goto(base); await game.locator('#screen-menu.active').waitFor();
  const loginOwner=()=>game.evaluate(async (authPassword)=>{
    let r=await fetch('/api.php?action=account_login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'dagxam',password:authPassword})});
    return r.status;
  },authPassword);
  let result=await loginOwner();
  if(result===401){
    // Public creation of the reserved owner login is prohibited. Assign it
    // through the actual protected player editor on this isolated test server.
    const rejected=await game.evaluate(async password=>{
      const r=await fetch('/api.php?action=register_account',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'dagxam',password})});return r.status;
    },authPassword);
    assert.equal(rejected,409);
    const seed=await game.evaluate(async()=>{
      const r=await fetch('/api.php?action=register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'OwnerFixture',avatar:'🌙'})});return r.status;
    });
    assert.equal(seed,200);
    const oldGuestCookie=(await owner.cookies(base)).find(c=>c.name==='islamquiz_player_v2');
    assert(oldGuestCookie);
    await game.reload();await game.locator('#screen-menu.active').waitFor();
    await game.locator('#btn-menu-account').click();await game.locator('#account-tab-create').click();
    await game.locator('#register-username').fill('dagxam');
    assert(await game.locator('#register-owner-hint').isVisible());
    assert(!await game.locator('#register-password').isVisible());
    await game.locator('#btn-save-name').click();
    await game.locator('#password').waitFor();
    assert(game.url().includes('/admin/reset.php?owner=1'));
    await game.locator('#password').fill(password);
    await game.getByRole('button',{name:'Войти',exact:true}).click();
    await game.locator('#owner-password').waitFor();
    await game.locator('#owner-password').fill(authPassword);
    await game.locator('#owner-avatar').selectOption('📖');
    await game.getByRole('button',{name:'Создать аккаунт dagxam и войти',exact:true}).click();
    await game.locator('#menu-logout-block').waitFor({state:'visible'});
    const created=await game.evaluate(async()=>await (await fetch('/api.php?action=profile')).json());
    assert.deepEqual(created.profile,{name:'OwnerFixture',avatar:'📖',username:'dagxam',linked:true});
    const ownerCookie=(await owner.cookies(base)).find(c=>c.name==='islamquiz_player_v2');
    assert(ownerCookie.httpOnly&&ownerCookie.sameSite==='Strict'&&ownerCookie.expires>Date.now()/1000+170*86400);
    assert.equal(ownerCookie.value.split('.')[0],oldGuestCookie.value.split('.')[0],'Guest ID must survive owner creation');
    assert.notEqual(ownerCookie.value,oldGuestCookie.value,'Guest secret must rotate on owner activation');
    const old=await browser.newContext();await old.addCookies([oldGuestCookie]);const oldPage=await old.newPage();
    await oldPage.goto(base);assert.equal(await oldPage.evaluate(async()=>(await (await fetch('/api.php?action=profile')).json()).profile),null,'Pre-upgrade guest credential must not access the owner');
    await old.close();
    const reopen=await browser.newContext({storageState:await owner.storageState(),viewport:{width:390,height:844},serviceWorkers:'block'});
    const reopened=await reopen.newPage();await reopened.goto(base);await reopened.locator('#menu-logout-block').waitFor({state:'visible'});
    assert((await reopened.locator('#menu-profile-label').textContent()).includes('dagxam'));
    await reopen.close();result=200;
  }
  assert.equal(result,200);
  await game.reload();await game.locator('#screen-menu.active').waitFor();await game.locator('#btn-settings').click();
  const link=game.locator('#settings-admin-link');
  await link.waitFor({state:'visible'});assert.equal(await link.getAttribute('href'),'admin/index.php');
  // The game cookie itself must never authorize administrator routes.
  await owner.clearCookies({name:'islamquiz_admin'});
  await link.click();await game.locator('#password').waitFor();
  await game.locator('#password').fill(password);
  await game.getByRole('button',{name:'Войти',exact:true}).click();
  await game.locator('h1',{hasText:'Центр управления'}).waitFor();
  await game.evaluate(()=>document.fonts.ready);
  assert(await game.evaluate(()=>document.fonts.check('700 18px "Khaib Logo Serif"','ВОПРОСЫ ПРО ИСЛАМ')&&getComputedStyle(document.querySelector('.brand strong')).fontFamily.includes('Khaib Logo Serif')));
  assert(await game.locator('.brand img').evaluate(img=>img.complete&&img.naturalWidth>0),'Admin logo must load');
  assert(await game.evaluate(()=>document.fonts.check('500 16px "Quiz Golos"','Настройки')));
  assert.equal(await game.locator('html').getAttribute('data-theme'),'light');
  await game.getByRole('button',{name:'Тёмная тема'}).click(); assert.equal(await game.locator('html').getAttribute('data-theme'),'dark');
  await game.getByRole('button',{name:'Светлая тема'}).click();
  const bounds=await game.evaluate(()=>{const h=document.querySelector('.admin-sidebar-header').getBoundingClientRect();const n=document.querySelector('.sidebar nav').getBoundingClientRect();const c=document.querySelector('.content').getBoundingClientRect();return {h:h.bottom,n:n.top,cTop:c.top,cBottom:c.bottom,w:document.documentElement.scrollWidth,inner:innerWidth};});
  assert(bounds.cTop>=bounds.h-1&&bounds.cBottom<=bounds.n+1&&bounds.w<=bounds.inner+1,'Admin content must fit between fixed bars');
  if(process.env.QUIZ_ADMIN_SHOTS)await game.screenshot({path:process.env.QUIZ_ADMIN_SHOTS+'/'+name+'-admin-light.png'});
  await game.locator('nav a[href="settings.php"]').click();await game.locator('#title').waitFor();
  const title='Ислам Квиз — проверка '+name;
  const notice='Тестовое объявление: настройки сервера применены.';
  // Validate real form controls, not an injected fake API response.
  await game.locator('#title').fill(title);await game.locator('#notice').fill(notice);
  await game.locator('input[name=enabled]').uncheck();await game.locator('input[name=leaderboardEnabled]').uncheck();
  await game.locator('input[name="allowedModes[]"][value="60"]').uncheck();
  await game.locator('input[name="allowedModes[]"][value="120"]').check();
  await game.locator('input[name="allowedModes[]"][value="180"]').uncheck();
  await game.getByRole('button',{name:'Сохранить изменения'}).click();
  await game.getByRole('status').filter({hasText:'Настройки сохранены'}).waitFor();
  // Existing open player UI updates after returning to a screen, without page reload.
  await pg.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await pg.locator('.time-set-btn[data-time="120"]:not([hidden])').waitFor({state:'visible'});
  await pg.waitForFunction(()=>document.querySelector('.time-set-btn[data-time="60"]').hidden);
  assert.equal(await pg.evaluate(()=>JSON.parse(localStorage.getItem('quiz_settings')).timeMode),120);
  await pg.locator('#btn-nav-home').click();
  await pg.locator('#public-announcement').waitFor({state:'visible'});
  assert.equal(await pg.locator('#public-announcement').textContent(),notice);
  assert.equal(await pg.locator('#game-brand-title').textContent(),title);
  assert(await pg.locator('#btn-play').isDisabled());
  assert(!await pg.locator('#btn-leaderboard').isVisible());
  const conf=await pg.evaluate(async()=>await (await fetch('/api.php?action=config')).json());
  assert.deepEqual(conf.allowedModes,[120]);assert.equal(conf.enabled,false);assert.equal(conf.leaderboardEnabled,false);
  const paused=await pg.evaluate(async()=>{let r=await fetch('/api.php?action=start',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({timeMode:120})});return r.status});
  assert.equal(paused,503,'Server must enforce pause');
  await game.locator('#title').fill('Вопросы про Ислам');await game.locator('#notice').fill('');
  await game.locator('input[name=enabled]').check();await game.locator('input[name=leaderboardEnabled]').check();
  for(const mode of [60,120,180])await game.locator('input[name="allowedModes[]"][value="'+mode+'"]').check();
  await game.getByRole('button',{name:'Сохранить изменения'}).click();await game.getByRole('status').filter({hasText:'Настройки сохранены'}).waitFor();
  await pg.evaluate(()=>window.dispatchEvent(new Event('focus')));await pg.waitForFunction(()=>!document.querySelector('#btn-play').disabled);
  assert(await pg.locator('#btn-leaderboard').isVisible());assert(!await pg.locator('#public-announcement').isVisible());
  await game.locator('nav a[href="questions.php"]').click();await game.locator('#question').fill('Локальный проверочный вопрос '+name+'?');
  for(let i=0;i<4;i++)await game.locator('#answer'+i).fill('Вариант '+i);
  await game.locator('input[name=correct][value="2"]').check();
  await game.getByRole('button',{name:'Добавить вопрос'}).click();
  await game.getByRole('status').filter({hasText:'Вопрос сохранён'}).waitFor();
  await pg.locator('#btn-leaderboard').click();await pg.locator('#screen-leaderboard.active').waitFor();
  await game.goto(base+'admin/players.php?q='+normal);await game.getByRole('link',{name:'Управлять',exact:true}).click();
  await game.locator('#score60').fill('12');await game.locator('#pgames').fill('1');
  await game.getByRole('button',{name:'Сохранить рейтинг'}).click();await game.getByRole('status').waitFor();
  await pg.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await pg.waitForFunction(n=>document.querySelector('#leaderboard-table').textContent.includes(n)||document.querySelector('#leaderboard-podium').textContent.includes(n),normal);
  assert((await pg.locator('#screen-leaderboard').innerText()).includes('12'),'Updated score must appear on the existing leaderboard');
  await game.goto(base+'admin/players.php?q=dagxam');
  assert(await game.getByText('dagxam',{exact:true}).count()>0);
  await game.locator('nav a[href="../index.html"]').click();
  await game.locator('#menu-logout-block').waitFor({state:'visible'});
  game.on('dialog',d=>d.accept());await game.locator('#btn-account-logout').click();
  await game.waitForFunction(()=>document.querySelector('#menu-logout-block').hidden);
  await game.locator('#btn-settings').click();assert(!await game.locator('#settings-admin-link').isVisible());
  console.log('PASS '+name+' owner-only link, dedicated password, both themes, fixed bars, save and live apply config, protected question creation and logout');
  await owner.close();await guest.close();
 }finally{await browser.close();}
}
