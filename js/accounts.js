import { api } from './api-client.js';
import { showScreen, showNotification } from './app.js';
import { startGame } from './game.js';

const byId = id => document.getElementById(id);
let autoPlayAfterLogin = false;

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
  selectAccountTab('login');
  showScreen('screen-login');
}

function renderAccount(profile) {
  const linked = !!profile?.linked;
  const guest = !!profile && !linked;
  const status = byId('account-profile-status');
  if (status) status.textContent = linked
    ? 'Логин: '+profile.username
    : guest ? 'Гостевой профиль: '+profile.name+' (в рейтинге не участвует)'
    : 'Играй как гость или создай аккаунт для участия в Зале славы.';
  byId('account-bind-block').hidden = !guest;
  byId('account-linked-block').hidden = !linked;
  byId('menu-logout-block').hidden = !linked;
  // This is a navigation shortcut only, not a grant of administrator rights.
  // The /admin/ endpoint requires its own authenticated admin session.
  byId('settings-admin-link').hidden = !(linked && profile.username === 'dagxam');
  byId('btn-settings-login').hidden = linked;
  const badge = byId('menu-profile-label');
  if (badge) {
    badge.hidden = false;
    badge.textContent = linked ? profile.avatar+' '+profile.username : 'Гость';
    byId('menu-profile-hint').textContent = linked ? 'Рекорды сохраняются на сервере' : 'Войди, чтобы сохранять рекорды';
    byId('btn-menu-account').hidden = linked;
  }
}

function saveProfile(profile) {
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
  try {
    const result = await api('profile');
    if (result.profile) {
      try {
        localStorage.setItem('quiz_playerName', result.profile.name);
        localStorage.setItem('quiz_playerAvatar', result.profile.avatar);
      } catch {}
    }
    renderAccount(result.profile);
    return result.profile;
  } catch {
    const target = byId('account-profile-status');
    if (target) target.textContent = 'Не удалось проверить профиль. Проверьте подключение к интернету.';
    return null;
  }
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
  byId('btn-settings-login')?.addEventListener('click', () => showLogin(false));
  window.addEventListener('openSettings', refreshAccount);
  document.addEventListener('quiz:screen', event => {
    if (event.detail?.id === 'screen-settings' || event.detail?.id === 'screen-menu')
      refreshAccount();
  });

  byId('register-form')?.addEventListener('submit', async event => {
    event.preventDefault();
    const button = byId('btn-save-name');
    button.disabled = true;
    try {
      const data = {
        username: byId('register-username').value.trim().toLowerCase(),
        password: byId('register-password').value
      };
      const response = await api('register_account', data);
      byId('register-password').value = '';
      saveProfile(response.profile);
      await startGame(response.profile.name);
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

  byId('account-bind-form')?.addEventListener('submit', async event => {
    event.preventDefault();
    const button = byId('btn-account-bind');
    button.disabled = true;
    try {
      const username = byId('account-bind-username').value.trim().toLowerCase();
      const password = byId('account-bind-password').value;
      const result = await api('account_link', {username, password});
      byId('account-bind-password').value = '';
      saveProfile(result.profile);
      showNotification('Профиль сохранён. Используйте этот логин для входа с другого устройства.');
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
      renderAccount(null);
      showNotification('Вы вышли из аккаунта. Рейтинг на сервере сохранён.');
      showScreen('screen-menu');
    } catch (error) { showNotification(error.message); }
    finally { button.disabled = false; }
  });
  refreshAccount();
}
