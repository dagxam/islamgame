import { chromium, webkit } from 'playwright';
const root='http://127.0.0.1:8765/';
for (const [tag,type] of [['webkit',webkit],['chromium',chromium]]) {
  const browser=await type.launch();
  try {
    const ctx1=await browser.newContext({
      viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'
    });
    const page1=await ctx1.newPage();
    await page1.goto(root,{waitUntil:'domcontentloaded'});
    await page1.locator('#screen-menu.active').waitFor();
    const name='Sync'+tag;
    const username='sync_'+tag+'_test';
    const password='very-secure-password-2026';
    const register=await page1.evaluate(async profile=>{
      const r=await fetch('/api.php?action=register',{
        method:'POST',credentials:'same-origin',headers:{
          'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'
        },body:JSON.stringify(profile)
      });
      return {status:r.status,payload:await r.json()};
    },{name,avatar:'🌙'});
    if(register.status!==200)throw Error(tag+' register '+JSON.stringify(register));
    await page1.locator('#btn-settings').click();
    await page1.locator('#account-bind-block').waitFor({state:'visible',timeout:10000});
    await page1.locator('#account-bind-username').fill(username);
    await page1.locator('#account-bind-password').fill(password);
    await page1.locator('#btn-account-bind').click();
    await page1.locator('#account-linked-block').waitFor({state:'visible',timeout:10000});
    if(!(await page1.locator('#account-profile-status').textContent()).includes(username))
      throw Error(tag+' bound profile name missing');
    console.log('PASS '+tag+' bind guest profile from settings');

    const ctx2=await browser.newContext({
      viewport:{width:320,height:650},isMobile:true,hasTouch:true,serviceWorkers:'block'
    });
    const page2=await ctx2.newPage();
    await page2.goto(root,{waitUntil:'domcontentloaded'});
    await page2.locator('#screen-menu.active').waitFor();
    await page2.locator('#btn-play').click();
    await page2.locator('#screen-login.active').waitFor();
    await page2.locator('#account-login-username').fill(username);
    await page2.locator('#account-login-password').fill('invalid-password');
    await page2.locator('#btn-account-login').click();
    await page2.waitForTimeout(350);
    if(!await page2.locator('#screen-login.active').isVisible())
      throw Error(tag+' wrong password exited login screen');
    await page2.locator('#account-login-password').fill(password);
    await page2.locator('#btn-account-login').click();
    await page2.locator('#screen-game.active').waitFor({timeout:10000});
    await page2.locator('#btn-exit-game').click();
    await page2.locator('#screen-menu.active').waitFor({timeout:10000});
    const badge=await page2.locator('#menu-profile-label').textContent();
    if(!badge.includes(name)) throw Error(tag+' signed-in profile badge not visible');
    const profile=await page2.evaluate(async()=>{
      const res=await fetch('/api.php?action=profile',{credentials:'same-origin'});
      return res.json();
    });
    if(profile.profile.name!==name||profile.profile.username!==username)
      throw Error(tag+' cross-device profile differs: '+JSON.stringify(profile));
    console.log('PASS '+tag+' login second device with preserved name');

    await page2.locator('#btn-settings').click();
    await page2.locator('#account-linked-block').waitFor({state:'visible',timeout:10000});
    page2.on('dialog',dialog=>dialog.accept());
    await page2.locator('#btn-account-logout').click();
    await page2.locator('#screen-menu.active').waitFor({timeout:10000});
    const afterLogout=await page2.evaluate(async()=>{
      const r=await fetch('/api.php?action=profile',{credentials:'same-origin'});return r.json();
    });
    if(afterLogout.profile!==null)throw Error(tag+' logout did not revoke second device');
    const first=await page1.evaluate(async()=>{
      const r=await fetch('/api.php?action=profile',{credentials:'same-origin'});return r.json();
    });
    if(!first.profile||first.profile.username!==username)
      throw Error(tag+' first device was logged out');
    console.log('PASS '+tag+' mobile login, invalid password, device-only logout');
    await ctx2.close(); await ctx1.close();
  } finally {await browser.close();}
}
console.log('ALL account UI tests passed');
