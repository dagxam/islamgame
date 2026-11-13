/* Automatic, dismissible installation invitation. No automatic downloads.
 * Chromium PWA prompt needs a user click; iOS requires Share > Add to Home Screen.
 * Never change game accounts, saved results or the gameplay flow.
 */
let deferredInstall = null;
let initialized = false;
let installedThisSession = false;
let autoTimer = null;
let shownThisSession = false;
const SESSION_DISMISS_KEY = 'islamquiz_install_dismissed_session_v2';
const INSTALLED_KEY = 'islamquiz_install_confirmed_at_v2';
const RECHECK_AFTER_MS = 30 * 24 * 60 * 60 * 1000;
const el = id => document.getElementById(id);

function platform() {
  const ua = navigator.userAgent || '';
  const ios = /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const android = /Android/i.test(ua);
  const safari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|YaBrowser|Instagram|Telegram|FBAN|FBAV/i.test(ua);
  const embedded = /; wv\)|FBAN|FBAV|Instagram|Telegram|VKClient|MicroMessenger/i.test(ua);
  // Only a real native wrapper is excluded. A site opened inside Messenger/WebView
  // still needs instructions to open in a full browser.
  const nativeShell = !!window.Capacitor?.isNativePlatform?.();
  let standalone = navigator.standalone === true;
  try { standalone ||= matchMedia('(display-mode: standalone)').matches; } catch {}
  let installedBefore = false;
  try {
    const installedAt = Number(localStorage.getItem(INSTALLED_KEY));
    installedBefore = installedAt > 0 && Date.now() - installedAt < RECHECK_AFTER_MS;
  } catch {}
  return { ios, android, safari, embedded, nativeShell,
    standalone: standalone || installedThisSession || installedBefore };
}
function dismissedThisSession() {
  try { return sessionStorage.getItem(SESSION_DISMISS_KEY) === '1'; }
  catch { return false; }
}
function dismiss() {
  try { sessionStorage.setItem(SESSION_DISMISS_KEY, '1'); } catch {}
  hideInstallOffer();
}
function shouldShow(p) {
  return !p.standalone && !p.nativeShell && (p.ios || p.android);
}
function menuActive() {
  return !!el('screen-menu')?.classList.contains('active');
}
function showSteps(html) {
  const guide = el('install-offer-guide');
  if (!guide) return;
  guide.innerHTML = html; // All guide markup is static and controlled by the app.
  guide.hidden = false;
}
function render(p) {
  const title = el('install-offer-title');
  const intro = el('install-offer-intro');
  const action = el('install-offer-action');
  const later = el('install-offer-later');
  const guide = el('install-offer-guide');
  if (!title || !intro || !action || !later || !guide) return;
  title.textContent = 'Установить Ислам Квиз';
  guide.hidden = true;
  guide.textContent = '';
  action.disabled = false;
  action.dataset.guideVisible = '';
  later.hidden = false;
  if (p.ios) {
    intro.textContent = 'Сохрани игру на экран «Домой» и открывай как приложение.';
    if (p.safari) {
      showSteps('<p><strong>На iPhone в Safari:</strong></p><ol><li>Нажми <strong>«Поделиться» ⬆</strong> (или <strong>«Меню страницы» → «Поделиться»</strong>).</li><li>Прокрути список и выбери <strong>«На экран Домой»</strong>.</li><li>Включи <strong>«Открывать как веб-приложение»</strong> и нажми <strong>«Добавить»</strong>.</li></ol><p>Если пункта нет, внизу меню нажми <strong>«Изменить действия»</strong> и добавь «На экран Домой».</p>');
    } else {
      showSteps('<p><strong>На iPhone:</strong></p><ol><li>Открой <strong>game.dagstudio.ru</strong> в Safari (во встроенном браузере мессенджера выбери «Открыть в Safari»).</li><li>Нажми <strong>«Поделиться» ⬆</strong> → <strong>«На экран Домой»</strong>.</li><li>Включи <strong>«Открывать как веб-приложение»</strong> и нажми <strong>«Добавить»</strong>.</li></ol>');
    }
    action.textContent = 'Понятно';
    later.hidden = true;
  } else if (deferredInstall) {
    intro.textContent = 'Установи игру на телефон без APK, прямо из браузера.';
    action.textContent = 'Установить игру';
  } else {
    intro.textContent = p.embedded
      ? 'Чтобы установить игру, открой сайт во внешнем браузере.'
      : 'Добавь игру на главный экран телефона за несколько нажатий.';
    showSteps(p.embedded
      ? '<p><strong>На Android:</strong></p><ol><li>В меню текущего приложения выбери <strong>«Открыть в браузере»</strong> или <strong>«Открыть в Chrome»</strong>.</li><li>В Chrome нажми <strong>⋮</strong> → <strong>«Установить приложение»</strong> или <strong>«Добавить на главный экран»</strong>.</li><li>Подтверди установку.</li></ol>'
      : '<p><strong>На Android:</strong></p><ol><li>Нажми меню браузера <strong>⋮</strong>.</li><li>Выбери <strong>«Установить приложение»</strong> или <strong>«Добавить на главный экран»</strong>.</li><li>Подтверди установку.</li></ol><p>Если пункта нет, открой сайт в Chrome. Появление системной кнопки зависит от браузера.</p>');
    action.textContent = 'Понятно';
    action.dataset.guideVisible = '1';
  }
}
export function refreshInstallControls() {
  const p = platform();
  const block = el('install-app-block');
  const btn = el('btn-install-app');
  if (block) block.hidden = !shouldShow(p);
  if (btn && shouldShow(p)) {
    btn.textContent = p.ios ? '📲 Как установить на iPhone'
      : deferredInstall ? '📲 Установить игру' : '📲 Как установить на Android';
  }
  if (!shouldShow(p)) hideInstallOffer();
  else if (!el('install-offer')?.hidden) render(p);
}
export function hideInstallOffer() {
  const offer = el('install-offer');
  if (offer) offer.hidden = true;
}
export function openInstallOffer(manual = false) {
  const p = platform();
  if (!shouldShow(p)) return false;
  if (!manual && (dismissedThisSession() || shownThisSession || !menuActive())) return false;
  const offer = el('install-offer');
  if (!offer) return false;
  shownThisSession = true;
  render(p);
  offer.hidden = false;
  return true;
}
function scheduleOffer() {
  if (autoTimer !== null || shownThisSession || dismissedThisSession() || !menuActive()) return;
  autoTimer = setTimeout(() => {
    autoTimer = null;
    openInstallOffer(false);
  }, 650);
}
function onInstallAvailable(event) {
  event.preventDefault();
  deferredInstall = event;
  if (!initialized) return;
  refreshInstallControls();
  scheduleOffer();
}
window.addEventListener('beforeinstallprompt', onInstallAvailable);
window.addEventListener('appinstalled', () => {
  installedThisSession = true;
  deferredInstall = null;
  try { localStorage.setItem(INSTALLED_KEY, String(Date.now())); } catch {}
  hideInstallOffer();
  refreshInstallControls();
});

async function doPrimaryAction() {
  const p = platform();
  if (p.ios || !deferredInstall) {
    dismiss(); // Steps are already visible for browsers without the native prompt.
    return;
  }
  const prompt = deferredInstall;
  deferredInstall = null; // A BeforeInstallPromptEvent may be used only once.
  try {
    prompt.prompt(); // Must run in the direct user-click handler.
    const choice = await prompt.userChoice;
    if (choice?.outcome === 'accepted') {
      installedThisSession = true;
      try { localStorage.setItem(INSTALLED_KEY, String(Date.now())); } catch {}
    }
    dismiss();
    refreshInstallControls();
  } catch {
    // Keep fallback guidance available when the browser declines a native prompt.
    refreshInstallControls();
    openInstallOffer(true);
  }
}
export function initInstall() {
  if (initialized) return;
  initialized = true;
  el('install-offer-action')?.addEventListener('click', () => { void doPrimaryAction(); });
  el('install-offer-close')?.addEventListener('click', dismiss);
  el('install-offer-later')?.addEventListener('click', dismiss);
  document.addEventListener('quiz:screen', event => {
    if (event.detail?.id !== 'screen-menu') {
      if (autoTimer !== null) clearTimeout(autoTimer);
      autoTimer = null;
      hideInstallOffer();
    } else scheduleOffer();
  });
  window.addEventListener('pageshow', () => {
    refreshInstallControls();
    scheduleOffer();
  });
  refreshInstallControls();
  scheduleOffer();
}
