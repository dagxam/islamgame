/* Installation assistant: no automatic downloads and no player-data changes.
 * Android uses the browser's native PWA prompt when available.
 * iOS requires the user to choose Add to Home Screen from the Share menu.
 */
let deferredInstall = null;
let initialized = false;
let installedThisSession = false;
let autoTimer = null;
let shownThisSession = false;
const DISMISS_KEY = 'islamquiz_install_asked_at_v1';
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const el = id => document.getElementById(id);

function platform() {
  const ua = navigator.userAgent || '';
  const ios = /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const android = /Android/i.test(ua);
  const safari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
  const nativeShell = !!(window.Capacitor?.isNativePlatform?.()) ||
    (android && /; wv\)/i.test(ua));
  let standalone = navigator.standalone === true;
  try { standalone = standalone || matchMedia('(display-mode: standalone)').matches; }
  catch {}
  return { ios, android, safari, standalone: standalone || installedThisSession, nativeShell };
}
function dismissedRecently() {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY));
    return Number.isFinite(at) && at > 0 && Date.now() - at < WEEK_MS;
  } catch { return false; }
}
function dismiss() {
  try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch {}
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
  guide.innerHTML = html;
  guide.hidden = false;
}
function render(platformInfo) {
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
  if (platformInfo.ios) {
    intro.textContent = 'Добавь игру на экран «Домой» — и запускай как приложение.';
    showSteps(platformInfo.safari
      ? '<p><strong>На iPhone в Safari:</strong></p><ol><li>Нажми <strong>«Поделиться» ⬆</strong> (или «Меню страницы» → «Поделиться»).</li><li>Выбери <strong>«На экран Домой»</strong>.</li><li>Включи <strong>«Открывать как веб-приложение»</strong>, затем нажми <strong>«Добавить»</strong>.</li></ol>'
      : '<p><strong>На iPhone:</strong></p><ol><li>Открой меню браузера и нажми <strong>«Поделиться»</strong>. Если пункта нет, открой <strong>game.dagstudio.ru</strong> в Safari.</li><li>Выбери <strong>«На экран Домой»</strong>.</li><li>Нажми <strong>«Добавить»</strong>; если есть переключатель «Открывать как веб-приложение», включи его.</li></ol>');
    action.textContent = 'Понятно';
    later.hidden = true;
  } else if (deferredInstall) {
    intro.textContent = 'Устанавливается с главного экрана браузера — без скачивания APK.';
    action.textContent = 'Установить игру';
  } else {
    intro.textContent = 'Добавь игру на главный экран телефона через меню браузера.';
    action.textContent = 'Как установить';
  }
}
export function refreshInstallControls() {
  const p = platform();
  const block = el('install-app-block');
  const btn = el('btn-install-app');
  if (block) block.hidden = !shouldShow(p);
  if (btn && shouldShow(p)) {
    btn.textContent = p.ios ? '📲 Как установить на iPhone' :
      deferredInstall ? '📲 Установить игру' : '📲 Как установить на Android';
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
  if (!manual && (dismissedRecently() || shownThisSession || !menuActive())) return false;
  const offer = el('install-offer');
  if (!offer) return false;
  shownThisSession = true;
  render(p);
  offer.hidden = false;
  return true;
}
function scheduleOffer() {
  if (autoTimer !== null || shownThisSession || dismissedRecently()) return;
  autoTimer = setTimeout(() => {
    autoTimer = null;
    openInstallOffer(false);
  }, 2800);
}
function onInstallAvailable(e) {
  e.preventDefault();
  deferredInstall = e;
  if (!initialized) return;
  refreshInstallControls();
  scheduleOffer();
}
// Register as soon as the JS bundle evaluates, not on DOMContentLoaded.
window.addEventListener('beforeinstallprompt', onInstallAvailable);
window.addEventListener('appinstalled', () => {
  installedThisSession = true;
  deferredInstall = null;
  hideInstallOffer();
  refreshInstallControls();
  try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch {}
});
async function doPrimaryAction() {
  const p = platform();
  if (p.ios) { dismiss(); return; }
  if (deferredInstall) {
    const prompt = deferredInstall;
    deferredInstall = null;
    try {
      // prompt() is called directly from the user's click.
      prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice?.outcome === 'accepted') {
        installedThisSession = true;
        dismiss();
        refreshInstallControls();
      } else {
        dismiss();
        refreshInstallControls();
      }
    } catch {
      refreshInstallControls();
      openInstallOffer(true);
    }
    return;
  }
  showSteps('<p><strong>На Android:</strong></p><ol><li>Открой меню браузера <strong>⋮</strong>.</li><li>Нажми <strong>«Установить приложение»</strong> или <strong>«Добавить на главный экран»</strong>.</li><li>Подтверди установку.</li></ol><p>Если пункта нет, попробуй открыть сайт в Chrome. Возможность установки зависит от браузера.</p>');
  const action = el('install-offer-action');
  if (action) action.textContent = 'Понятно';
  if (action) action.dataset.guideVisible = '1';
}
export function initInstall() {
  if (initialized) return;
  initialized = true;
  const action = el('install-offer-action');
  action?.addEventListener('click', () => {
    if (action.dataset.guideVisible === '1') {
      action.dataset.guideVisible = '';
      dismiss();
      return;
    }
    doPrimaryAction();
  });
  el('install-offer-close')?.addEventListener('click', dismiss);
  el('install-offer-later')?.addEventListener('click', dismiss);
  document.addEventListener('quiz:screen', e => {
    if (e.detail?.id !== 'screen-menu') hideInstallOffer();
    else scheduleOffer();
  });
  window.addEventListener('pageshow', refreshInstallControls);
  refreshInstallControls();
  if (menuActive()) scheduleOffer();
}
