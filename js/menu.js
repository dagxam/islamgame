import { showScreen, showNotification } from './app.js';
import { startGame } from './game.js';
import { api } from './api-client.js';

export function initMenu() {
    const btnPlay = document.getElementById('btn-play');
    const btnSaveName = document.getElementById('btn-save-name');
    const inputName = document.getElementById('input-name');
    let selectedAvatar = '🌙';
    document.querySelectorAll('#register-avatars .avatar-item').forEach(item => {
        item.addEventListener('click', () => {
            document.querySelectorAll('#register-avatars .avatar-item').forEach(i => i.classList.remove('selected'));
            item.classList.add('selected');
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
            if (response.profile) {
                localStorage.setItem('quiz_playerName', response.profile.name);
                localStorage.setItem('quiz_playerAvatar', response.profile.avatar);
                await startGame(response.profile.name);
            } else {
                inputName.value = localStorage.getItem('quiz_playerName') || '';
                showScreen('screen-register');
            }
        } catch (error) { showNotification(error.message); }
        finally { btnPlay.disabled = false; }
    });
    btnSaveName.addEventListener('click', async () => {
        btnSaveName.disabled = true;
        try {
            const response = await api('register', { name: inputName.value.trim(), avatar: selectedAvatar });
            const { name, avatar } = response.profile;
            localStorage.setItem('quiz_playerName', name);
            localStorage.setItem('quiz_playerAvatar', avatar);
            await startGame(name);
        } catch (error) { showNotification(error.message); }
        finally { btnSaveName.disabled = false; }
    });
}
