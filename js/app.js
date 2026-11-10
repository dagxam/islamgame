import { initMenu } from './menu.js';
import { initSettings, applySettings } from './settings_new.js'; 
import { initGame } from './game.js';
import { initLeaderboard } from './leaderboard_new.js';
import { initUpdates } from './updates.js'; 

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
    // Static UI fallback when a VPN temporarily disconnects.
    // API, admin and private data never go through the service-worker cache.
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
        navigator.serviceWorker.register('./service-worker.js').catch(() => {});
    }
    applySettings(); 
    initMenu();
    initSettings();
    initGame();
    initLeaderboard();
    initUpdates();

    UI.navBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            showScreen('screen-menu');
        });
    });

    setTimeout(() => {
        showScreen('screen-menu');
    }, 1000);
});