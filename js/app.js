import { initMenu } from './menu.js';
import { initSettings, applySettings } from './settings_new.js'; 
import { initGame } from './game.js';
import { initLeaderboard } from './leaderboard_new.js';
import { initUpdates } from './updates.js';
import { initAccounts } from './accounts.js';
import { initInstall } from './install.js'; 

export const UI = {
    screens: document.querySelectorAll('.screen'),
    navBtns: document.querySelectorAll('.btn-back')
};

export function showScreen(screenId) {
    UI.screens.forEach(screen => {
        if (screen.id === screenId) {
            screen.classList.add('active');
            screen.classList.remove('hidden');
        } else {
            screen.classList.remove('active');
            screen.classList.add('hidden');
        }
    });
    document.body.dataset.screen = screenId;
    document.getElementById('sunrise-main-nav').hidden = screenId === 'screen-game';
    document.getElementById('sunrise-game-nav').hidden = screenId !== 'screen-game';
    const currentNav = screenId === 'screen-leaderboard' ? 'btn-leaderboard'
        : screenId === 'screen-settings' ? 'btn-settings' : 'btn-nav-home';
    for (const button of document.querySelectorAll('#sunrise-main-nav button')) {
        if (button.id === currentNav) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
    }
    document.dispatchEvent(new CustomEvent('quiz:screen', { detail: { id: screenId } }));
}

export function showNotification(message) {
    const container = document.getElementById('notification-container');
    const note = document.createElement('div');
    note.className = 'notification';
    note.textContent = message;
    container.appendChild(note);
    setTimeout(() => {
        note.style.opacity = '0';
        setTimeout(() => note.remove(), 300);
    }, 3000);
}

document.addEventListener('DOMContentLoaded', () => {
    try {
        if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
            navigator.serviceWorker.register('./service-worker.js').catch(() => {});
        }
        applySettings();
        initMenu();
        initSettings();
        initGame();
        initLeaderboard();
        initUpdates();
        initAccounts();
        UI.navBtns.forEach(btn => btn.addEventListener('click', () => showScreen('screen-menu')));
        showScreen('screen-menu');
        initInstall();
        window.quizBootReady?.();
    } catch (error) {
        console.error('Failed to initialize quiz:', error);
        window.quizBootFailed?.();
    }
});
