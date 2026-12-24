import { chromium, webkit } from 'playwright';
const root='http://127.0.0.1:8765/';
const engines=process.env.QUIZ_CHROMIUM_PATH ? [['chromium',chromium]] : [['webkit',webkit],['chromium',chromium]];
for (const [tag,type] of engines) {
  const browser=await type.launch(process.env.QUIZ_CHROMIUM_PATH ? {executablePath:process.env.QUIZ_CHROMIUM_PATH,args:['--no-sandbox']} : {});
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
    await page1.locator('#btn-menu-account').click();
    await page1.locator('#account-tab-create').click();
    await page1.locator('#register-username').fill(username);
    await page1.locator('#register-password').fill(password);
    await page1.locator('#register-avatar-options [data-avatar="📖"]').click();
    await page1.locator('#btn-save-name').click();
    await page1.locator('#menu-logout-block').waitFor({state:'visible',timeout:10000});
    if(!(await page1.locator('#menu-profile-label').textContent()).includes(username))
      throw Error(tag+' upgraded guest profile missing');
    const remembered=(await ctx1.cookies(root)).find(c=>c.name==='islamquiz_player_v2');
    if(!remembered||!remembered.httpOnly||remembered.sameSite!=='Strict'||remembered.expires<Date.now()/1000+170*86400)
      throw Error(tag+' registration session is not persistent and protected');
    const restored=await browser.newContext({storageState:await ctx1.storageState(),viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
    const reopened=await restored.newPage();await reopened.goto(root);
    await reopened.locator('#menu-logout-block').waitFor({state:'visible'});
    if(!(await reopened.locator('#menu-profile-label').textContent()).includes(username))throw Error(tag+' restored registration lost the account');
    await reopened.locator('#btn-play').click();await reopened.locator('#screen-game.active').waitFor({timeout:10000});
    await reopened.locator('#btn-exit-game').click();await restored.close();
    console.log('PASS '+tag+' guest upgrade at registration preserves identity and chooses avatar');

    const ctx2=await browser.newContext({
      viewport:{width:320,height:650},isMobile:true,hasTouch:true,serviceWorkers:'block'
    });
    const page2=await ctx2.newPage();
    await page2.goto(root,{waitUntil:'domcontentloaded'});
    await page2.locator('#screen-menu.active').waitFor();
    await page2.locator('#btn-play').click();
    await page2.locator('#screen-login.active').waitFor();
    if(!(await page2.locator('#account-login-form').isVisible()) ||
       await page2.locator('#register-form').isVisible())
      throw Error(tag+' login should be the default tab');
    if((await page2.locator('#btn-account-login').textContent()).trim()!=='Войти и играть')
      throw Error(tag+' existing account should show Login and Play button');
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
    if(!badge.includes(username)) throw Error(tag+' signed-in profile badge not visible');
    const profile=await page2.evaluate(async()=>{
      const res=await fetch('/api.php?action=profile',{credentials:'same-origin'});
      return res.json();
    });
    if(profile.profile.name!==name||profile.profile.username!==username||profile.profile.avatar!=='📖')
      throw Error(tag+' cross-device profile differs: '+JSON.stringify(profile));
    const loginCookie=(await ctx2.cookies(root)).find(c=>c.name==='islamquiz_player_v2');
    if(!loginCookie||!loginCookie.httpOnly||loginCookie.expires<Date.now()/1000+170*86400)throw Error(tag+' login cookie not persistent');
    const loginRestored=await browser.newContext({storageState:await ctx2.storageState(),viewport:{width:320,height:650},serviceWorkers:'block'});
    const loginReload=await loginRestored.newPage();await loginReload.goto(root);
    await loginReload.locator('#menu-logout-block').waitFor({state:'visible'});
    if(!(await loginReload.locator('#menu-profile-label').textContent()).includes(username))throw Error(tag+' restored login lost profile');
    await loginRestored.close();
    console.log('PASS '+tag+' login second device with preserved name');

    await page2.locator('#menu-logout-block').waitFor({state:'visible',timeout:10000});
    await page2.locator('#btn-settings').click();
    await page2.locator('#screen-settings.active').waitFor();
    if(await page2.locator('#settings-admin-link').isVisible())
      throw Error(tag+' admin shortcut leaked to regular account');
    if(await page2.locator('#account-settings,#setting-fullscreen,#input-change-name,#settings-avatars').count())
      throw Error(tag+' old settings logout button still exists');
    await page2.locator('#screen-settings .btn-back').click();
    await page2.locator('#screen-menu.active').waitFor();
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
    await create.locator('#screen-login.active').waitFor();
    if(await create.locator('#screen-register').count())
      throw Error(tag+' obsolete separate register screen still exists');
    await create.locator('#account-tab-create').click();
    if(!await create.locator('#account-guest-section').isVisible())
      throw Error(tag+' guest option must remain available');
    if(!await create.locator('#register-form').isVisible() ||
       await create.locator('#account-login-form').isVisible())
      throw Error(tag+' account creation tab not displayed');
    const createdUser='create_'+tag+'_2026';
    if(await create.locator('#register-form input:not([type=file])').count()!==2 || await create.locator('#input-name').count() || !await create.locator('#register-avatar-options').isVisible())
      throw Error(tag+' registration must contain login and password only');
    await create.locator('#register-username').fill(createdUser);
    await create.locator('#register-password').fill('aB7!x9');
    await create.locator('#btn-save-name').click();
    await create.locator('#screen-game.active').waitFor({timeout:12000});
    const createdProfile=await create.evaluate(async()=>{
      const r=await fetch('/api.php?action=profile',{credentials:'same-origin'});
      return r.json();
    });
    if(!createdProfile.profile.linked||createdProfile.profile.username!==createdUser || createdProfile.profile.avatar!=='logo')
      throw Error(tag+' create-account did not save login');
    console.log('PASS '+tag+' Play opens login with one-step account creation');
    await createCtx.close();

    // A selected custom image is reduced locally, validated server-side and
    // rendered as a real image, never as a data-URL string or executable markup.
    const pictureCtx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
    const picture=await pictureCtx.newPage();await picture.goto(root);await picture.locator('#screen-menu.active').waitFor();
    await picture.locator('#btn-menu-account').click();await picture.locator('#account-tab-create').click();
    const png=await picture.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=64;const x=c.getContext('2d');x.fillStyle='#135338';x.fillRect(0,0,64,64);x.fillStyle='#d9b66f';x.fillRect(16,16,32,32);return c.toDataURL('image/png').split(',')[1]});
    await picture.locator('#register-avatar-file').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
    await picture.locator('#register-avatar-preview img').waitFor();
    const photoUser='photo_'+tag+'_2026';
    await picture.locator('#register-username').fill(photoUser);await picture.locator('#register-password').fill('aB7!x9');
    await picture.locator('#btn-save-name').click();await picture.locator('#screen-menu.active').waitFor();
    await picture.locator('#menu-profile-label img').waitFor();
    const avatar=await picture.evaluate(async()=>{const r=await fetch('/api.php?action=profile');return(await r.json()).profile.avatar});
    if(!/^data:image\/jpeg;base64,/.test(avatar)||avatar.length>12000)throw Error('Custom avatar was not safely reduced');
    await pictureCtx.close();console.log('PASS '+tag+' custom avatar is reduced, saved and displayed');

    // Guest sign-up must not require password and must never be publicly ranked.
    const guestCtx=await browser.newContext({
      viewport:{width:320,height:650},isMobile:true,hasTouch:true,serviceWorkers:'block'
    });
    const guest=await guestCtx.newPage();
    await guest.goto(root,{waitUntil:'domcontentloaded'});
    await guest.locator('#screen-menu.active').waitFor();
    await guest.locator('#btn-play').click();
    await guest.locator('#screen-login.active').waitFor();
    if(!await guest.locator('#account-guest-section').isVisible())
      throw Error(tag+' guest option not visible on Login tab');
    await guest.locator('#btn-play-guest').click();
    await guest.locator('#screen-game.active').waitFor({timeout:12000});
    const guestProfile=await guest.evaluate(async()=>{
      const res=await fetch('/api.php?action=profile',{credentials:'same-origin'});
      return res.json();
    });
    if(guestProfile.profile?.linked || !guestProfile.profile?.name?.startsWith('Гость_'))
      throw Error(tag+' guest should have unlinked unique server profile');
    console.log('PASS '+tag+' guest can play with one click, no registration form');
    await guestCtx.close();
  } finally {await browser.close();}
}
console.log('ALL account UI tests passed');
