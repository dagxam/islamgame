import { api } from './api-client.js';
import { showScreen, showNotification } from './app.js';
import { startGame } from './game.js';

const byId = id => document.getElementById(id);
let autoPlayAfterLogin = false;

function showLogin(autoPlay = false, forceLogin = false) {
  autoPlayAfterLogin = autoPlay;
  // Existing login can be remembered on this device, but not searched by name:
  // a public username-existence endpoint would expose other players' accounts.
  let remembered = '';
  try { remembered = localStorage.getItem('quiz_account_username') || ''; } catch {}
  if (!forceLogin && !remembered) {
    registerScreen('account');
    return;
  }
  showScreen('screen-login');
  const user = byId('account-login-username');
  if (user && !user.value) {
    try { user.value = localStorage.getItem('quiz_account_username') || ''; } catch {}
  }
  byId('btn-account-login').textContent = autoPlay ? 'Войти и играть' : 'Войти';
  user?.focus();
}
function registerScreen(mode) {
  const linked = mode === 'account';
  const screen = byId('screen-register');
  screen.dataset.registration = mode;
  const accountFields = byId('register-account-fields');
  accountFields.hidden = !linked;
  // Explicit visibility prevents an older cached CSS rule from exposing
  // password fields in guest mode on Safari or Android WebViews.
  accountFields.style.display = linked ? 'grid' : 'none';
  // Hidden required fields must be disabled so guest forms can submit normally.
  byId('register-username').disabled = !linked;
  byId('register-password').disabled = !linked;
  byId('btn-save-name').textContent = linked ? 'Создать аккаунт' : 'Играть как гость';
  byId('btn-guest-from-register').textContent = linked ? 'Играть как гость' : 'Создать аккаунт';
  byId('btn-guest-from-register').classList.toggle('account-create-toggle', !linked);
  byId('register-description').textContent = linked
    ? 'Придумай имя, выбери значок и защити свои рекорды логином и паролем.'
    : 'Выбери имя и значок. Гостевые баллы не попадают в Зал славы.';
  const cachedName = localStorage.getItem('quiz_playerName') || '';
  byId('input-name').value = cachedName;
  const icon = localStorage.getItem('quiz_playerAvatar') || '🌙';
  [...document.querySelectorAll('#register-avatars .avatar-item')]
    .find(el => el.dataset.avatar === icon)?.click();
  showScreen('screen-register');
  byId('input-name').focus();
}
function renderAccount(profile) {
  const linked = !!profile?.linked;
  const guest = !!profile && !linked;
  const status = byId('account-profile-status');
  if (status) status.textContent = linked
    ? 'Профиль: '+profile.name+' · логин: '+profile.username
    : guest ? 'Гостевой профиль: '+profile.name+' (в рейтинге не участвует)'
    : 'Играй как гость или создай аккаунт для участия в Зале славы.';
  byId('account-bind-block').hidden = !guest;
  byId('account-linked-block').hidden = !linked;
  byId('btn-settings-login').hidden = linked;
  const badge=byId('menu-profile-label');
  if (badge) {
    badge.hidden = !profile;
    badge.textContent = linked ? profile.avatar+' '+profile.name+' · профиль сохранён'
                               : profile?.avatar+' '+profile?.name+' · гость';
  }
}
async function refreshAccount() {
  try {
    const result = await api('profile');
    if (result.profile) {
      localStorage.setItem('quiz_playerName', result.profile.name);
      localStorage.setItem('quiz_playerAvatar', result.profile.avatar);
    }
    renderAccount(result.profile);
    return result.profile;
  } catch {
    const target = byId('account-profile-status');
    if (target) target.textContent = 'Не удалось проверить профиль. Проверьте интернет или VPN.';
    return null;
  }
}
export function initAccounts() {
  document.addEventListener('quiz:open-login', event =>
    showLogin(event.detail?.autoPlay !== false));
  document.addEventListener('quiz:profile-changed', refreshAccount);
  byId('btn-login-from-register')?.addEventListener('click', event => {
    event.preventDefault();
    showLogin(true, true);
  });
  byId('btn-settings-login')?.addEventListener('click', () => showLogin(false, true));
  byId('link-create-account')?.addEventListener('click', event => {
    event.preventDefault();
    registerScreen('account');
  });
  byId('btn-guest-from-register')?.addEventListener('click', () =>
    registerScreen(byId('screen-register').dataset.registration === 'guest' ? 'account' : 'guest'));
  byId('btn-play-guest')?.addEventListener('click', async () => {
    const button = byId('btn-play-guest');
    button.disabled = true;
    try {
      const response = await api('profile');
      if (response.profile?.linked) {
        await startGame(response.profile.name);
      } else if (response.profile) {
        await startGame(response.profile.name);
      } else {
        registerScreen('guest');
      }
    } catch (error) {
      showNotification(error.message);
      registerScreen('guest');
    } finally { button.disabled = false; }
  });
  window.addEventListener('openSettings', refreshAccount);
  document.addEventListener('quiz:screen', event => {
    if (event.detail?.id === 'screen-settings' || event.detail?.id === 'screen-menu')
      refreshAccount();
  });
  byId('account-bind-form')?.addEventListener('submit', async event => {
    event.preventDefault();
    const button = byId('btn-account-bind');
    button.disabled = true;
    try {
      const username = byId('account-bind-username').value.trim().toLowerCase();
      const password = byId('account-bind-password').value;
      const result = await api('account_link',{username,password});
      byId('account-bind-password').value = '';
      localStorage.setItem('quiz_account_username',result.profile.username);
      renderAccount(result.profile);
      showNotification('Профиль сохранён. Используйте этот логин для входа с другого устройства.');
    } catch (error) { showNotification(error.message); }
    finally { button.disabled = false; }
  });
  byId('account-login-form')?.addEventListener('submit', async event => {
    event.preventDefault();
    const btn=byId('btn-account-login');
    btn.disabled=true;
    try {
      const username=byId('account-login-username').value.trim().toLowerCase();
      const password=byId('account-login-password').value;
      const existing=await api('profile');
      if(existing.profile && !existing.profile.linked) {
        if(!confirm('На этом устройстве есть гостевой профиль. Вход в другой аккаунт не объединит его результаты. Продолжить?')) return;
      }
      const response=await api('account_login',{username,password});
      byId('account-login-password').value='';
      localStorage.setItem('quiz_playerName',response.profile.name);
      localStorage.setItem('quiz_playerAvatar',response.profile.avatar);
      localStorage.setItem('quiz_account_username',response.profile.username);
      renderAccount(response.profile);
      if (autoPlayAfterLogin) await startGame(response.profile.name);
      else { showScreen('screen-menu'); showNotification('С возвращением, '+response.profile.name+'!'); }
    } catch (error) { showNotification(error.message); }
    finally { btn.disabled=false; }
  });
  byId('btn-account-logout')?.addEventListener('click', async () => {
    if(!confirm('Выйти из аккаунта на этом устройстве? Для возврата потребуется пароль.'))return;
    const btn=byId('btn-account-logout');
    btn.disabled=true;
    try {
      await api('account_logout',{});
      localStorage.removeItem('quiz_playerName');
      localStorage.removeItem('quiz_playerAvatar');
      renderAccount(null);
      showNotification('Вы вышли из аккаунта. Рейтинг на сервере сохранён.');
      showScreen('screen-menu');
    }catch(error){showNotification(error.message);}
    finally{btn.disabled=false;}
  });
  refreshAccount();
}