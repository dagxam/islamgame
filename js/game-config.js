import { api } from './api-client.js';

// The server is authoritative, but a small read-only cache avoids a second
// network round-trip whenever a player starts a new round from the menu.
let latest = null;
let checkedAt = 0;
let pending = null;

export function updatePlayButton() {
    const play = document.getElementById('btn-play');
    if (!play) return;
    const paused = latest?.enabled === false;
    play.disabled = paused || play.dataset.starting === 'true';
    play.textContent = paused ? 'Игра временно приостановлена' : 'Играть';
}

function renderConfig(conf) {
    const title = String(conf.title || 'Вопросы про Ислам');
    document.title = title;
    const heading = document.getElementById('game-brand-title');
    if (heading) {
        const useWordmark = ['вопросы про ислам', 'ислам квиз'].includes(title.trim().toLocaleLowerCase('ru-RU'));
        if (useWordmark) {
            if (!heading.classList.contains('brand-logo-wordmark') || heading.textContent !== 'ВОПРОСЫ ПРО ИСЛАМ') {
                const words = ['ВОПРОСЫ', 'ПРО', 'ИСЛАМ'].map((word, index) => {
                    const span = document.createElement('span');
                    span.textContent = word;
                    if (index === 1) span.className = 'brand-word-pro';
                    return span;
                });
                heading.replaceChildren(words[0], ' ', words[1], ' ', words[2]);
            }
        } else if (heading.textContent !== title || heading.classList.contains('brand-logo-wordmark')) {
            heading.textContent = title;
        }
        heading.classList.toggle('brand-logo-wordmark', useWordmark);
    }
    updatePlayButton();

    const board = document.getElementById('btn-leaderboard');
    if (board) board.hidden = conf.leaderboardEnabled === false;
    const notice = document.getElementById('public-announcement');
    if (notice) {
        notice.textContent = String(conf.notice || '');
        notice.hidden = !notice.textContent;
    }
    const allowed = Array.isArray(conf.allowedModes)
        ? [60,120,180].filter(mode => conf.allowedModes.includes(mode)) : [60,120,180];
    if (!allowed.length) return;
    const buttons = document.querySelectorAll('.time-set-btn');
    buttons.forEach(button => { button.hidden = !allowed.includes(Number(button.dataset.time)); });
    let current = {};
    try {
        const saved = JSON.parse(localStorage.getItem('quiz_settings') || '{}');
        if (saved && typeof saved === 'object' && !Array.isArray(saved)) current = saved;
    } catch {}
    const mode = allowed.includes(Number(current.timeMode ?? 60)) ? Number(current.timeMode ?? 60) : allowed[0];
    if (mode !== Number(current.timeMode ?? 60)) {
        current.timeMode = mode;
        try { localStorage.setItem('quiz_settings', JSON.stringify(current)); } catch {}
    }
    buttons.forEach(button => button.classList.toggle('active', Number(button.dataset.time) === mode));
    document.dispatchEvent(new CustomEvent('quiz:config-changed', {detail: conf}));
}

export function refreshGameConfig(maxAgeMs = 0) {
    if (pending) return pending;
    if (latest && Date.now() - checkedAt < maxAgeMs) return Promise.resolve(latest);
    pending = (async () => {
        try {
            const conf = await api('config');
            if (conf && typeof conf.enabled === 'boolean' &&
                typeof conf.leaderboardEnabled === 'boolean' && Array.isArray(conf.allowedModes)) {
                latest = conf;
                checkedAt = Date.now();
                renderConfig(conf);
            }
        } catch { /* The server still enforces settings if a read is unavailable. */ }
        return latest;
    })().finally(() => { pending = null; });
    return pending;
}

export function currentGameConfig() { return latest; }
