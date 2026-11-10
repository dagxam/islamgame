/**
 * Web/PWA update flow. Version comes from the deployment's public version.json;
 * game scores, player state, and native APK files are never altered here.
 */
const versionMeta = document.querySelector('meta[name="quiz-build"]');
const installedBuild = versionMeta?.content ?? 'development';
const validBuild = /^[a-f0-9]{12}$/.test(installedBuild);
const VERSION_URL = './version.json';
const CHECK_INTERVAL_MS = 5 * 60 * 1000;

let nextBuild = null;
let checking = false;
let applying = false;
let checkedAt = 0;
let previousFocus = null;

const el = (id) => document.getElementById(id);
function setStatus(message) {
  const target = el('update-check-message');
  if (target) target.textContent = message;
}
function isPlaying() {
  return el('screen-game')?.classList.contains('active') === true;
}
function modalVisible() {
  return el('update-overlay')?.hidden === false;
}
function hasDismissed(build) {
  try { return sessionStorage.getItem('quiz-update-dismissed') === build; }
  catch { return false; }
}
function dismiss() {
  const overlay = el('update-overlay');
  if (overlay) overlay.hidden = true;
  if (previousFocus?.isConnected) previousFocus.focus();
}
function openDialog(force = false) {
  if (!nextBuild || applying || isPlaying() || (!force && hasDismissed(nextBuild))) return;
  if (modalVisible()) return;
  const overlay = el('update-overlay');
  if (!overlay) return;
  previousFocus = document.activeElement;
  overlay.hidden = false;
  el('btn-update-now')?.focus();
}
function later() {
  if (nextBuild) {
    try { sessionStorage.setItem('quiz-update-dismissed', nextBuild); } catch {}
  }
  dismiss();
}
async function getCurrentVersion() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(VERSION_URL + '?t=' + Date.now(), {
      cache: 'no-store', credentials: 'same-origin', signal: controller.signal
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const body = await res.json();
    if (!body || typeof body.build !== 'string' || !/^[a-f0-9]{12}$/.test(body.build)) {
      throw new Error('Некорректная версия сервера');
    }
    return body.build;
  } finally {
    clearTimeout(timeout);
  }
}
async function checkUpdate(manual = false) {
  if (checking || applying) return;
  if (!validBuild) {
    if (manual) setStatus('Обновления проверяются после публикации на сайте.');
    return;
  }
  if (!manual && Date.now() - checkedAt < 60000) return;
  checking = true;
  const button = el('btn-check-update');
  if (button) button.disabled = true;
  if (manual) setStatus('Проверяем новую версию…');
  try {
    const liveBuild = await getCurrentVersion();
    checkedAt = Date.now();
    if (liveBuild !== installedBuild) {
      nextBuild = liveBuild;
      setStatus('Доступно обновление. Нажмите «Обновить».');
      openDialog(manual);
    } else {
      nextBuild = null;
      if (modalVisible()) dismiss();
      setStatus('Установлена актуальная версия игры.');
    }
  } catch (error) {
    if (manual) setStatus('Не удалось проверить обновления. Проверьте интернет или VPN.');
    // Do not tell players they are up to date unless the server answered.
  } finally {
    checking = false;
    if (button) button.disabled = false;
  }
}
async function applyUpdate() {
  if (applying || !nextBuild || isPlaying()) return;
  applying = true;
  const button = el('btn-update-now');
  if (button) { button.disabled = true; button.textContent = 'Обновляем…'; }
  try {
    // Trigger SW update if available. If it is slow, HTML reload is still safe.
    if ('serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.getRegistration();
      if (registration) {
        await Promise.race([
          registration.update().catch(() => {}),
          new Promise(resolve => setTimeout(resolve, 2500))
        ]);
        if (registration.waiting) registration.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
    }
  } catch {
    // Reload works on browsers without SW support too.
  }
  location.reload();
}
export function initUpdates() {
  const version = el('update-current-version');
  if (version) version.textContent = validBuild ? 'Версия сайта: ' + installedBuild.slice(0,7) : 'Версия сайта: разработка';
  el('btn-check-update')?.addEventListener('click', () => checkUpdate(true));
  el('btn-update-now')?.addEventListener('click', applyUpdate);
  el('btn-update-later')?.addEventListener('click', later);
  el('update-overlay')?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { event.preventDefault(); later(); }
    if (event.key === 'Tab') {
      const focusable = [el('btn-update-now'),el('btn-update-later')].filter(Boolean);
      if (!focusable.length) return;
      const index = focusable.indexOf(document.activeElement);
      if (event.shiftKey && index === 0) { event.preventDefault(); focusable.at(-1).focus(); }
      if (!event.shiftKey && index === focusable.length - 1) { event.preventDefault(); focusable[0].focus(); }
    }
  });
  document.addEventListener('quiz:screen', () => {
    if (nextBuild && !isPlaying()) openDialog();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) checkUpdate();
  });
  window.addEventListener('online', () => checkUpdate());
  setInterval(() => checkUpdate(), CHECK_INTERVAL_MS);
  setTimeout(() => checkUpdate(), 1800);
}
