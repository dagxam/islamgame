import { showScreen, showNotification } from './app.js';
import { startGame } from './game.js';
import { api } from './api-client.js';

export function initMenu() {
    refreshGameConfig();
    window.addEventListener('focus', refreshGameConfig);
    const btnPlay = document.getElementById('btn-play');
    const btnSaveName = document.getElementById('btn-save-name');
    const inputName = document.getElementById('input-name');
    let selectedAvatar = '🌙';
    document.querySelectorAll('#register-avatars .avatar-item').forEach(item => {
        item.addEventListener('click', () => {
            document.querySelectorAll('#register-avatars .avatar-item').forEach(i => {
                i.classList.remove('selected');
                i.setAttribute('aria-pressed', 'false');
            });
            item.classList.add('selected');
            item.setAttribute('aria-pressed', 'true');
            selectedAvatar = item.dataset.avatar;
        });
    });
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
    inputName.addEventListener('keydown', e => { if (e.key === 'Enter') btnSaveName.click(); });
    btnSaveName.addEventListener('click', async () => {
        btnSaveName.disabled = true;
        try {
            const linked = document.getElementById('screen-register').dataset.registration === 'account';
            const data = { name: inputName.value.trim(), avatar: selectedAvatar };
            if (linked) {
                data.username = document.getElementById('register-username').value.trim().toLowerCase();
                data.password = document.getElementById('register-password').value;
            }
            const response = await api(linked ? 'register_account' : 'register', data);
            if (linked) {
                document.getElementById('register-password').value = '';
                localStorage.setItem('quiz_account_username', response.profile.username);
            }
            const { name, avatar } = response.profile;
            localStorage.setItem('quiz_playerName', name);
            localStorage.setItem('quiz_playerAvatar', avatar);
            document.dispatchEvent(new CustomEvent('quiz:profile-changed'));
            await startGame(name);
        } catch (error) { showNotification(error.message); }
        finally { btnSaveName.disabled = false; }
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
