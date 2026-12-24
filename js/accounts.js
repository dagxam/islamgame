import { api } from './api-client.js';
import { showScreen, showNotification } from './app.js';
import { startGame } from './game.js';
import { setAvatar } from './avatars.js';

const byId = id => document.getElementById(id);
let autoPlayAfterLogin = false;
let profileRevision = 0;
let selectedAvatar = 'logo';

// Do not expose account existence via a public username lookup.
// The player chooses between Login and Create account on one screen.
function selectAccountTab(mode, focus = false) {
  const create = mode === 'create';
  const loginForm = byId('account-login-form');
  const registerForm = byId('register-form');
  if (!loginForm || !registerForm) return;
  loginForm.hidden = create;
  registerForm.hidden = !create;
  byId('account-guest-section').hidden = false;
  byId('account-tab-login').classList.toggle('is-active', !create);
  byId('account-tab-create').classList.toggle('is-active', create);
  byId('account-tab-login').setAttribute('aria-selected', String(!create));
  byId('account-tab-create').setAttribute('aria-selected', String(create));
  byId('account-entry-title').textContent = create ? 'Создать аккаунт' : 'Начать игру';
  byId('account-entry-description').textContent = create
    ? 'Придумай логин и пароль. Сохраняй результаты на всех устройствах.'
    : 'Войди в свой аккаунт, чтобы продолжить игру и сохранить рейтинг.';
  if (create) updateOwnerRegistrationMode();
  if (focus) (create ? byId('register-username') : byId('account-login-username'))?.focus();
}

function showLogin(autoPlay = false) {
  autoPlayAfterLogin = autoPlay;
  const username = byId('account-login-username');
  if (username && !username.value) {
    try { username.value = localStorage.getItem('quiz_account_username') || ''; } catch {}
  }
  byId('btn-account-login').textContent = autoPlay ? 'Войти и играть' : 'Войти';
  byId('account-login-password').value = '';
  byId('register-password').value = '';
  chooseAvatar('logo');
  selectAccountTab('login');
  showScreen('screen-login');
}

function renderAccount(profile) {
  const linked = !!profile?.linked;
  byId('menu-logout-block').hidden = !linked;
  // Visibility is based only on the latest verified profile, not a local login string.
  byId('settings-admin-link').hidden = !(linked && profile.username === 'dagxam');
  const badge = byId('menu-profile-label');
  if (badge) {
    badge.hidden = false;
    badge.replaceChildren();
    if (linked) {
      const avatar = document.createElement('span');
      avatar.className = 'menu-account-avatar';
      setAvatar(avatar,profile.avatar);
      badge.append(avatar, document.createTextNode(' '+profile.username));
    } else badge.textContent = 'Гость';
    byId('menu-profile-hint').textContent = linked ? 'Рекорды сохраняются на сервере' : 'Войди, чтобы сохранять рекорды';
    byId('btn-menu-account').hidden = linked;
  }
}

function saveProfile(profile) {
  ++profileRevision; // Older background reads cannot replace this verified mutation.
  try {
    localStorage.setItem('quiz_playerName', profile.name);
    localStorage.setItem('quiz_playerAvatar', profile.avatar);
    if (profile.linked && profile.username) localStorage.setItem('quiz_account_username', profile.username);
  } catch {}
  renderAccount(profile);
  // The mutation response already contains the server-verified profile.
  // Avoid immediately re-fetching and re-writing the same profile state.
}

async function refreshAccount() {
  const revision = ++profileRevision;
  try {
    const result = await api('profile');
    if (revision !== profileRevision) return null;
    if (result.profile) {
      try {
        localStorage.setItem('quiz_playerName', result.profile.name);
        localStorage.setItem('quiz_playerAvatar', result.profile.avatar);
        if (result.profile.linked && result.profile.username) localStorage.setItem('quiz_account_username',result.profile.username);
      } catch {}
    }
    renderAccount(result.profile);
    return result.profile;
  } catch {
    if (revision !== profileRevision) return null;
    // Never leave an owner shortcut visible after the server cannot verify the account.
    byId('settings-admin-link').hidden = true;
    return null;
  }
}

function chooseAvatar(value) {
  selectedAvatar = value;
  document.querySelectorAll('#register-avatar-options [data-avatar]').forEach(button => {
    const chosen = button.dataset.avatar === value;
    button.classList.toggle('selected',chosen);
    button.setAttribute('aria-pressed',String(chosen));
  });
  const custom = byId('register-avatar-custom');
  if (custom) custom.classList.toggle('selected',value.startsWith('data:image/jpeg;base64,'));
  const preview=byId('register-avatar-preview');
  if (preview) {
    if (value.startsWith('data:image/jpeg;base64,')) setAvatar(preview,value);
    else preview.textContent='＋';
  }
}
function initAvatarPicker() {
  const options = [...document.querySelectorAll('#register-avatar-options [data-avatar]')];
  for (const button of options) button.addEventListener('click',()=>chooseAvatar(button.dataset.avatar));
  byId('register-avatar-random')?.addEventListener('click',()=>{
    const picks=options.filter(button=>button.dataset.avatar!=='logo');
    const card=picks[Math.floor(Math.random()*picks.length)];
    if(card)chooseAvatar(card.dataset.avatar);
  });
  const file=byId('register-avatar-file');
  const custom=byId('register-avatar-custom');
  custom?.addEventListener('click',()=>{ if(file){file.value='';file.click();} });
  file?.addEventListener('change',async()=>{
    const selected=file.files?.[0];
    if(!selected)return;
    const submit=byId('btn-save-name');
    if(submit)submit.disabled=true;
    try {
      if(!['image/jpeg','image/png','image/webp'].includes(selected.type)||selected.size>8*1024*1024)
        throw new Error('Выберите JPG, PNG или WebP до 8 МБ.');
      const original=await new Promise((resolve,reject)=>{
        const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(selected);
      });
      const picture=await new Promise((resolve,reject)=>{
        const img=new Image();img.onload=()=>resolve(img);img.onerror=reject;img.src=original;
      });
      const canvas=document.createElement('canvas');canvas.width=canvas.height=128;
      const ctx=canvas.getContext('2d');const size=Math.min(picture.naturalWidth,picture.naturalHeight);
      if(!ctx||!size)throw new Error('Не удалось прочитать картинку.');
      ctx.fillStyle='#15372a';ctx.fillRect(0,0,128,128);
      ctx.drawImage(picture,(picture.naturalWidth-size)/2,(picture.naturalHeight-size)/2,size,size,0,0,128,128);
      let value;
      for(const quality of [.84,.70,.55,.42,.3]) {
        value=canvas.toDataURL('image/jpeg',quality);
        if(value.length<=12000)break;
      }
      if(!value?.startsWith('data:image/jpeg;base64,')||value.length>12000)
        throw new Error('Не удалось подготовить аватар.');
      chooseAvatar(value);
    } catch(error) { showNotification(error?.message||'Не удалось открыть картинку.'); }
    finally { if(submit)submit.disabled=false; }
  });
}

function updateOwnerRegistrationMode() {
  const owner=byId('register-username')?.value.trim().toLowerCase()==='dagxam';
  const pass=byId('register-password');
  const label=byId('register-password-label');
  const hint=byId('register-owner-hint');
  const picker=document.querySelector('#register-form .register-avatar-picker');
  const normalHint=document.querySelector('#register-form .register-hint:not(#register-owner-hint)');
  if (!pass || !label || !hint || !picker || !normalHint) return;
  label.hidden=owner;pass.hidden=owner;pass.disabled=owner;pass.required=!owner;
  if(owner)pass.value='';
  picker.hidden=owner;normalHint.hidden=owner;hint.hidden=!owner;
  byId('btn-save-name').textContent=owner?'Подтвердить администратора':'Создать аккаунт и играть';
}

function makeGuestName() {
  // Guest names must be unique server-side; random suffix avoids a shared "Гость" collision.
  const random = new Uint32Array(1);
  crypto.getRandomValues(random);
  return 'Гость_' + random[0].toString(36).padStart(7, '0').slice(-7);
}

export function initAccounts() {
  document.addEventListener('quiz:open-login', event =>
    showLogin(event.detail?.autoPlay !== false));
  document.addEventListener('quiz:profile-changed', refreshAccount);
  byId('account-tab-login')?.addEventListener('click', () => selectAccountTab('login', true));
  byId('account-tab-create')?.addEventListener('click', () => selectAccountTab('create', true));
  byId('btn-menu-account')?.addEventListener('click', () => showLogin(false));
  // A rename or account revocation in the administration panel also reaches
  // a currently open player menu/settings screen.
  document.addEventListener('quiz:config-changed', () => {
    if (document.body.dataset.screen === 'screen-menu' || document.body.dataset.screen === 'screen-settings')
      refreshAccount();
  });
  document.addEventListener('quiz:screen', event => {
    if (event.detail?.id === 'screen-settings' || event.detail?.id === 'screen-menu')
      refreshAccount();
  });

  initAvatarPicker();
  byId('register-username')?.addEventListener('input',updateOwnerRegistrationMode);
  byId('register-form')?.addEventListener('submit', async event => {
    event.preventDefault();
    if (byId('register-username').value.trim().toLowerCase()==='dagxam') {
      window.location.assign('admin/owner.php'); return;
    }
    const button = byId('btn-save-name');
    button.disabled = true;
    try {
      const data = {
        username: byId('register-username').value.trim().toLowerCase(),
        password: byId('register-password').value,
        avatar: selectedAvatar
      };
      const response = await api('register_account', data);
      byId('register-password').value = '';
      saveProfile(response.profile);
      if (autoPlayAfterLogin) await startGame(response.profile.name);
      else { showScreen('screen-menu'); showNotification('Аккаунт создан.'); }
    } catch (error) { showNotification(error.message); }
    finally { button.disabled = false; }
  });

  byId('btn-play-guest')?.addEventListener('click', async () => {
    const button = byId('btn-play-guest');
    button.disabled = true;
    try {
      const current = await api('profile');
      let profile = current.profile;
      if (!profile) {
        // Name uniqueness is validated by the server; retry a random collision.
        for (let i = 0; i < 3 && !profile; i++) {
          try {
            const response = await api('register', {name: makeGuestName(), avatar: '🌙'});
            profile = response.profile;
          } catch (error) {
            if (error.status !== 409 || i === 2) throw error;
          }
        }
      }
      saveProfile(profile);
      await startGame(profile.name);
    } catch (error) { showNotification(error.message); }
    finally { button.disabled = false; }
  });

  byId('account-login-form')?.addEventListener('submit', async event => {
    event.preventDefault();
    const button = byId('btn-account-login');
    button.disabled = true;
    try {
      const username = byId('account-login-username').value.trim().toLowerCase();
      const password = byId('account-login-password').value;
      const existing = await api('profile');
      if (existing.profile && !existing.profile.linked) {
        if (!confirm('На этом устройстве есть гостевой профиль. Вход в другой аккаунт не объединит его результаты. Продолжить?')) return;
      }
      const response = await api('account_login', {username,password});
      byId('account-login-password').value = '';
      saveProfile(response.profile);
      if (autoPlayAfterLogin) await startGame(response.profile.name);
      else { showScreen('screen-menu'); showNotification('С возвращением, '+response.profile.username+'!'); }
    } catch (error) { showNotification(error.message); }
    finally { button.disabled = false; }
  });

  byId('btn-account-logout')?.addEventListener('click', async () => {
    if (!confirm('Выйти из аккаунта на этом устройстве? Для возврата потребуется пароль.')) return;
    const button = byId('btn-account-logout');
    button.disabled = true;
    try {
      await api('account_logout', {});
      byId('account-login-password').value = '';
      byId('register-password').value = '';
      try {
        localStorage.removeItem('quiz_playerName');
        localStorage.removeItem('quiz_playerAvatar');
      } catch {}
      ++profileRevision;
      renderAccount(null);
      showNotification('Вы вышли из аккаунта. Рейтинг на сервере сохранён.');
      showScreen('screen-menu');
    } catch (error) { showNotification(error.message); }
    finally { button.disabled = false; }
  });
  refreshAccount();
}
