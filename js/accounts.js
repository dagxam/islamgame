import { api } from './api-client.js';
import { showScreen, showNotification } from './app.js';

function byId(id) { return document.getElementById(id); }
function showLogin() {
  showScreen('screen-login');
  const username = byId('account-login-username');
  if (username && !username.value) {
    try { username.value = localStorage.getItem('quiz_account_username') || ''; }
    catch {}
  }
  username?.focus();
}
function renderAccount(profile) {
  const linked = !!profile?.linked;
  const guest = !!profile && !linked;
  const status = byId('account-profile-status');
  if (status) status.textContent = linked
    ? 'Профиль: '+profile.name+' · логин: '+profile.username
    : guest ? 'Гостевой профиль: '+profile.name
            : 'Сначала создайте имя игрока или войдите в уже привязанный профиль.';
  if (byId('account-bind-block')) byId('account-bind-block').hidden = !guest;
  if (byId('account-linked-block')) byId('account-linked-block').hidden = !linked;
  if (byId('btn-settings-login')) byId('btn-settings-login').hidden = linked;
  if (byId('btn-menu-login')) byId('btn-menu-login').hidden = linked;
}
async function refreshAccount() {
  try {
    const data=await api('profile');
    if (data.profile) {
      localStorage.setItem('quiz_playerName', data.profile.name);
      localStorage.setItem('quiz_playerAvatar', data.profile.avatar);
    }
    renderAccount(data.profile);
  } catch (error) {
    const status=byId('account-profile-status');
    if (status) status.textContent = 'Не удалось проверить профиль. Проверьте интернет или VPN.';
  }
}
export function initAccounts() {
  byId('btn-menu-login')?.addEventListener('click',showLogin);
  byId('btn-login-from-register')?.addEventListener('click',showLogin);
  byId('btn-settings-login')?.addEventListener('click',showLogin);
  window.addEventListener('openSettings',refreshAccount);
  document.addEventListener('quiz:screen',event=>{
    if (event.detail?.id === 'screen-settings') refreshAccount();
  });
  byId('account-bind-form')?.addEventListener('submit', async event=>{
    event.preventDefault();
    const button=byId('btn-account-bind');
    button.disabled=true;
    try {
      const username=byId('account-bind-username').value.trim().toLowerCase();
      const password=byId('account-bind-password').value;
      const result=await api('account_link',{username,password});
      byId('account-bind-password').value='';
      try {localStorage.setItem('quiz_account_username',result.profile.username);}catch{}
      renderAccount(result.profile);
      showNotification('Профиль привязан. На другом телефоне войдите с этим логином и паролем.');
    }catch(error){showNotification(error.message);}
    finally{button.disabled=false;}
  });
  byId('account-login-form')?.addEventListener('submit',async event=>{
    event.preventDefault();
    const btn=byId('btn-account-login');
    btn.disabled=true;
    try {
      const username=byId('account-login-username').value.trim().toLowerCase();
      const password=byId('account-login-password').value;
      // Keep an existing anonymous player from being silently displaced.
      const existing=await api('profile');
      if (existing.profile && !existing.profile.linked) {
        if (!confirm('На этом устройстве есть гостевой профиль. Вход в другой аккаунт НЕ объединит его очки, и гостевой профиль может стать недоступен. Продолжить?')) return;
      }
      const response=await api('account_login',{username,password});
      byId('account-login-password').value='';
      localStorage.setItem('quiz_playerName',response.profile.name);
      localStorage.setItem('quiz_playerAvatar',response.profile.avatar);
      localStorage.setItem('quiz_account_username',response.profile.username);
      renderAccount(response.profile);
      showNotification('С возвращением, '+response.profile.name+'! Рекорды сохранены.');
      showScreen('screen-menu');
    }catch(error){showNotification(error.message);}
    finally{btn.disabled=false;}
  });
  byId('btn-account-logout')?.addEventListener('click',async()=>{
    if (!confirm('Выйти из аккаунта на этом устройстве? Для возврата потребуется пароль.'))return;
    const btn=byId('btn-account-logout');
    btn.disabled=true;
    try {
      await api('account_logout',{});
      localStorage.removeItem('quiz_playerName');
      localStorage.removeItem('quiz_playerAvatar');
      renderAccount(null);
      showNotification('Вы вышли из аккаунта. Ваши рекорды остались на сервере.');
      showScreen('screen-menu');
    }catch(error){showNotification(error.message);}
    finally{btn.disabled=false;}
  });
  refreshAccount();
}
