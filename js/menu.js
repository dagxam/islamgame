import { showScreen, showNotification } from './app.js';
import { startGame } from './game.js';
import { api } from './api-client.js';
import { refreshGameConfig, currentGameConfig, updatePlayButton } from './game-config.js';

export function initMenu() {
    const refreshVisible = async () => {
        if (document.visibilityState !== 'visible' || document.body.dataset.screen === 'screen-game') return;
        const conf = await refreshGameConfig();
        if (document.body.dataset.screen === 'screen-leaderboard' && conf?.leaderboardEnabled !== false)
            window.dispatchEvent(new CustomEvent('updateLeaderboard', {detail:{background:true}}));
    };
    refreshVisible();
    window.addEventListener('focus', refreshVisible);
    window.addEventListener('pageshow', refreshVisible);
    document.addEventListener('visibilitychange', refreshVisible);
    document.addEventListener('quiz:screen', event => {
        if (['screen-menu','screen-settings','screen-leaderboard','screen-result'].includes(event.detail?.id))
            refreshGameConfig(3000);
    });
    // Settings saved from another device are visible without restarting the game.
    setInterval(refreshVisible, 15000);
    document.addEventListener('quiz:config-changed', event => {
        if (event.detail.leaderboardEnabled === false && document.body.dataset.screen === 'screen-leaderboard')
            showScreen('screen-menu');
    });
    const btnPlay = document.getElementById('btn-play');
    document.getElementById('btn-settings').addEventListener('click', () => {
        window.dispatchEvent(new Event('openSettings'));
        showScreen('screen-settings');
    });
    document.getElementById('btn-leaderboard').addEventListener('click', () => {
        if (currentGameConfig()?.leaderboardEnabled === false) return;
        window.dispatchEvent(new Event('updateLeaderboard'));
        showScreen('screen-leaderboard');
    });
    btnPlay.addEventListener('click', async () => {
        btnPlay.dataset.starting = 'true';
        updatePlayButton();
        try {
            const conf = await refreshGameConfig(8000);
            if (conf?.enabled === false) return;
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
        } finally { delete btnPlay.dataset.starting; updatePlayButton(); }
    });

}

