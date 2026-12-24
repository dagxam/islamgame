/**
 * Web/PWA update flow. Version comes from the deployment's public version.json;
 * game scores, player state, and native APK files are never altered here.
 */
const versionMeta = document.querySelector('meta[name="quiz-build"]');
const installedBuild = versionMeta?.content ?? 'development';
const installedVersion = document.querySelector('meta[name="quiz-version"]')?.content ?? '1.4.3';
const validBuild = /^[a-f0-9]{12}$/.test(installedBuild);
const VERSION_URL = './version.json';
const CHECK_INTERVAL_MS = 30 * 1000;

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
  if (!manual && Date.now() - checkedAt < 15000) return;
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
  const description = el('update-description');
  const laterButton = el('btn-update-later');
  if (button) { button.disabled = true; button.textContent = 'Проверяем файлы…'; }
  if (laterButton) laterButton.disabled = true;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 18000);
  try {
    const expected = await getCurrentVersion();
    const target = new URL('./index.html', location.href);
    target.searchParams.set('quiz-update', expected);
    target.searchParams.set('t', String(Date.now()));
    const response = await fetch(target.href, {cache:'no-store', credentials:'same-origin', signal:controller.signal});
    if (!response.ok) throw new Error('HTTP '+response.status);
    const documentNew = new DOMParser().parseFromString(await response.text(),'text/html');
    if (documentNew.querySelector('meta[name="quiz-build"]')?.content !== expected)
      throw new Error('Сервер ещё не отдал новую страницу');
    // Validate the new release before navigating; never clear user or offline data.
    const assets = [...documentNew.querySelectorAll('script[src],link[rel="stylesheet"][href]')]
      .map(node => new URL(node.getAttribute('src') || node.getAttribute('href'), target));
    const release = assets.filter(url => url.origin === location.origin &&
      url.pathname.includes('.'+expected+'.'));
    if (!['localhost','127.0.0.1'].includes(location.hostname) && !['/js/game.bundle.'+expected+'.js','/js/bootstrap.'+expected+'.js','/css/style.'+expected+'.css'].every(path=>release.some(url=>url.pathname===path))) throw new Error('Неполная сборка');
    if (release.length) {
      await Promise.all(release.map(async url => {
        const file = await fetch(url.href,{cache:'no-store',credentials:'same-origin',signal:controller.signal});
        if (!file.ok || !(await file.arrayBuffer()).byteLength) throw new Error('Файл обновления недоступен');
      }));
    }
    if (await getCurrentVersion() !== expected) throw new Error('Публикуется следующая версия');
    if (isPlaying()) throw new Error('Завершите текущий раунд');
    if ('serviceWorker' in navigator) {
      try {
        const registration = await Promise.race([navigator.serviceWorker.getRegistration(),new Promise(resolve=>setTimeout(()=>resolve(null),1000))]);
        if (registration) {
          await Promise.race([registration.update().catch(()=>{}),new Promise(resolve=>setTimeout(resolve,2500))]);
          registration.waiting?.postMessage({type:'SKIP_WAITING'});
        }
      } catch {}
    }
    if (isPlaying()) throw new Error('Завершите текущий раунд');
    target.searchParams.set('t',String(Date.now()));
    if (button) button.textContent = 'Открываем новую версию…';
    location.replace(target.href);
  } catch (error) {
    applying = false;
    if (button) { button.disabled = false; button.textContent = 'Повторить обновление'; }
    if (laterButton) laterButton.disabled = false;
    if (description) description.textContent = 'Новая версия пока недоступна полностью. Проверьте соединение и повторите попытку. Ваши данные сохранены.';
    setStatus('Обновление не завершено. Повторите попытку.');
  } finally { clearTimeout(timeout); }
}
export function initUpdates() {
  const url = new URL(location.href);
  if (url.searchParams.has('quiz-update')) {
    const expected = url.searchParams.get('quiz-update');
    url.searchParams.delete('quiz-update');
    url.searchParams.delete('t');
    try { history.replaceState(history.state, '', url.href); } catch {}
    if (expected === installedBuild) setStatus('Обновление успешно установлено.');
  }
  const version = el('update-current-version');
  if (version) version.textContent = 'Версия: ' + installedVersion;
  el('btn-check-update')?.addEventListener('click', () => checkUpdate(true));
  el('btn-update-now')?.addEventListener('click', applyUpdate);
  el('btn-update-later')?.addEventListener('click', later);
  el('update-overlay')?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { event.preventDefault(); if (!applying) later(); }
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
