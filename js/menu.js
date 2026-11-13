import { showScreen, showNotification } from './app.js';
import { startGame } from './game.js';
import { api } from './api-client.js';

export function initMenu() {
    refreshGameConfig();
    window.addEventListener('focus', refreshGameConfig);
    const btnPlay = document.getElementById('btn-play');
    document.getElementById('btn-settings').addEventListener('click', () => {
        window.dispatchEvent(new Event('openSettings'));
        showScreen('screen-settings');
    });
    document.getElementById('btn-leaderboard').addEventListener('click', () => {
        window.dispatchEvent(new Event('updateLeaderboard'));
        showScreen('screen-leaderboard');
    });
    btnPlay.addEventListener('click', async () => {
        btnPlay.disabled = true;
        try {
            const response = await api('profile');
            if (response.profile?.linked) {
                await startGame(response.profile.name);
            } else {
                document.dispatchEvent(new CustomEvent('quiz:open-login', {detail:{autoPlay:true}}));
            }
        } catch (error) {
            // The login screen remains usable even after temporary network errors.
            showNotification(error.message);
            document.dispatchEvent(new CustomEvent('quiz:open-login', {detail:{autoPlay:true}}));
        } finally { btnPlay.disabled = false; }
    });

}

async function refreshGameConfig() {
    try {
        const conf = await api('config');
        if (!conf || typeof conf !== 'object') return;
        const play = document.getElementById('btn-play');
        const board = document.getElementById('btn-leaderboard');
        const notice = document.getElementById('public-announcement');
        document.title = String(conf.title || 'Вопросы про Ислам');
        if (play) {
            play.disabled = !conf.enabled;
            play.textContent = conf.enabled ? '▶ Играть' : '⏸ Игра временно приостановлена';
        }
        if (board) board.style.display = conf.leaderboardEnabled ? '' : 'none';
        if (notice) {
            notice.textContent = String(conf.notice || '');
            notice.hidden = !(conf.notice || '');
            notice.style.display = notice.hidden ? 'none' : 'block';
        }
        const allowed = Array.isArray(conf.allowedModes) ? conf.allowedModes : [60,120,180];
        document.querySelectorAll('.time-set-btn').forEach(button => {
            button.hidden = !allowed.includes(Number(button.dataset.time));
            button.style.display = button.hidden ? 'none' : '';
        });
        const current = JSON.parse(localStorage.getItem('quiz_settings') || '{}');
        if (!allowed.includes(Number(current.timeMode ?? 60)) && allowed.length) {
            current.timeMode = allowed[0];
            localStorage.setItem('quiz_settings', JSON.stringify(current));
            document.querySelectorAll('.time-set-btn').forEach(button => {
                button.classList.toggle('active', Number(button.dataset.time) === allowed[0]);
            });
        }
    } catch {
        // The game API will also enforce settings; keep the UI available on transient network errors.
    }
}
