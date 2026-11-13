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
    await page2.locator('#screen-register.active').waitFor();
    if((await page2.locator('#btn-save-name').textContent()).trim()!=='Создать аккаунт')
      throw Error(tag+' new device should default to create account');
    await page2.locator('#btn-login-from-register').click();
    await page2.locator('#screen-login.active').waitFor();
    if((await page2.locator('#btn-account-login').textContent()).trim()!=='Войти и играть')
      throw Error(tag+' existing account should show single Login and Play button');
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

    // Verify the streamlined Play -> login/create-account -> game journey.
    const createCtx=await browser.newContext({
      viewport:{width:375,height:812},isMobile:true,hasTouch:true,serviceWorkers:'block'
    });
    const create=await createCtx.newPage();
    await create.goto(root,{waitUntil:'domcontentloaded'});
    await create.locator('#screen-menu.active').waitFor();
    if(await create.locator('#btn-menu-login').count()!==0)
      throw Error(tag+' obsolete menu login button still exists');
    await create.locator('#btn-play').click();
    await create.locator('#screen-register.active').waitFor();
    if(await create.locator('#btn-create-account').count())
      throw Error(tag+' old duplicate Create account button remains');
    if(await create.locator('#register-account-fields').isHidden())
      throw Error(tag+' account creation fields are hidden');
    const createdName='New'+tag;
    const createdUser='create_'+tag+'_2026';
    await create.locator('#input-name').fill(createdName);
    await create.locator('#register-username').fill(createdUser);
    await create.locator('#register-password').fill('long-account-pass-2026');
    create.on('response',async resp=>{
      if(resp.url().includes('action=register_account'))
        console.log('TEST create account server response', resp.status(), (await resp.text()).slice(0,400));
    });
    const creating=await create.evaluate(()=>({
      screen:document.getElementById('screen-register').dataset.registration,
      user:document.getElementById('register-username').value,
      passLength:document.getElementById('register-password').value.length,
      name:document.getElementById('input-name').value,
      hidden:document.getElementById('register-account-fields').hidden,
      usernameDisabled:document.getElementById('register-username').disabled
    }));
    console.log('TEST create account form',JSON.stringify(creating));
    await create.locator('#btn-save-name').click();
    await create.locator('#screen-game.active').waitFor({timeout:12000});
    const createdProfile=await create.evaluate(async()=>{
      const r=await fetch('/api.php?action=profile',{credentials:'same-origin'});
      return r.json();
    });
    if(!createdProfile.profile.linked||createdProfile.profile.username!==createdUser)
      throw Error(tag+' create-account did not save login');
    console.log('PASS '+tag+' Play opens login with one-step account creation');
    await createCtx.close();

    // Guest sign-up must not require password and must never be publicly ranked.
    const guestCtx=await browser.newContext({
      viewport:{width:320,height:650},isMobile:true,hasTouch:true,serviceWorkers:'block'
    });
    const guest=await guestCtx.newPage();
    await guest.goto(root,{waitUntil:'domcontentloaded'});
    await guest.locator('#screen-menu.active').waitFor();
    await guest.locator('#btn-play').click();
    await guest.locator('#screen-register.active').waitFor();
    await guest.locator('#btn-guest-from-register').click();
    await guest.waitForTimeout(150);
    const guestMode=await guest.evaluate(()=>({
      mode:document.getElementById('screen-register').dataset.registration,
      hidden:document.getElementById('register-account-fields').hidden,
      display:getComputedStyle(document.getElementById('register-account-fields')).display,
      inline:document.getElementById('register-account-fields').style.display,
      userDisabled:document.getElementById('register-username').disabled,
      passDisabled:document.getElementById('register-password').disabled,
      text:document.getElementById('btn-guest-from-register').textContent
    }));
    if(guestMode.mode!=='guest'||!guestMode.hidden||
        guestMode.display!=='none'||!guestMode.userDisabled||!guestMode.passDisabled)
      throw Error(tag+' guest-mode state is invalid '+JSON.stringify(guestMode));
    await guest.locator('#input-name').fill('Guest'+tag);
    await guest.locator('#btn-save-name').click();
    await guest.locator('#screen-game.active').waitFor({timeout:12000});
    console.log('PASS '+tag+' guest can play without login and password');
    await guestCtx.close();
  } finally {await browser.close();}
}
console.log('ALL account UI tests passed');
