import { showNotification } from './app.js';
import { api } from './api-client.js';

let deferredPrompt;

window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    checkInstallStatus();
});

export function getSettings() {
    const defaults = { sound: true, music: false, theme: 'dark', fullscreen: false, timeMode: 60 };
    try { const value = JSON.parse(localStorage.getItem('quiz_settings')); return value && typeof value === 'object' ? { ...defaults, ...value } : defaults; } catch { return defaults; }
}

function checkInstallStatus() {
    const installBlock = document.getElementById('install-app-block');
    const btnInstall = document.getElementById('btn-install-app');
    if (!installBlock) return;

    const isIos = /iphone|ipad|ipod/.test(window.navigator.userAgent.toLowerCase());
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone;

    if (isStandalone) { installBlock.style.display = 'none'; return; }

    if (isIos) {
        installBlock.style.display = 'block';
        if (btnInstall) btnInstall.style.display = 'none';
        if (!document.getElementById('ios-install-instruction')) {
            const text = document.createElement('p');
            text.id = 'ios-install-instruction';
            text.style = 'font-size: 0.95rem; color: #ccc; margin-top: 10px; line-height: 1.6; background: rgba(255,255,255,0.05); padding: 15px; border-radius: 10px; border: 1px solid #3258a8; text-align: left;';
            text.innerHTML = '🍎 <b>Для установки на iPhone:</b><br><br>1. Нажмите иконку <b>Поделиться</b> (квадрат со стрелочкой вверх).<br>2. Выберите <b>«На экран "Домой"»</b> ➕.';
            installBlock.appendChild(text);
        }
    } else if (deferredPrompt) {
        installBlock.style.display = 'block';
        if (btnInstall) btnInstall.style.display = 'block';
    } else {
        installBlock.style.display = 'none';
    }
}

export function initSettings() {
    const settings = getSettings();
    const soundChk = document.getElementById('setting-sound');
    const musicChk = document.getElementById('setting-music');
    const themeChk = document.getElementById('setting-theme');
    const fullChk = document.getElementById('setting-fullscreen');

    if (!soundChk) return;

    soundChk.checked = settings.sound; musicChk.checked = settings.music;
    themeChk.checked = settings.theme === 'light'; fullChk.checked = settings.fullscreen;
    if (typeof document.documentElement.requestFullscreen !== 'function' && fullChk.closest('.setting-row')) {
        fullChk.closest('.setting-row').hidden = true;
    }

    // Инициализация кнопок времени
    const timeBtns = document.querySelectorAll('.time-set-btn');
    timeBtns.forEach(btn => {
        if (parseInt(btn.dataset.time) === settings.timeMode) {
            timeBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
        }
        
        btn.addEventListener('click', () => {
            timeBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            saveSettings(); 
        });
    });

    const saveSettings = () => {
        const activeTimeBtn = document.querySelector('.time-set-btn.active');
        const newSet = { 
            sound: soundChk.checked, 
            music: musicChk.checked, 
            theme: themeChk.checked ? 'light' : 'dark', 
            fullscreen: fullChk.checked,
            timeMode: activeTimeBtn ? parseInt(activeTimeBtn.dataset.time) : 60
        };
        localStorage.setItem('quiz_settings', JSON.stringify(newSet));
        applySettings();
    };

    [soundChk, musicChk, themeChk, fullChk].forEach(el => el.addEventListener('change', saveSettings));

    const btnChangeName = document.getElementById('btn-change-name');
    if (btnChangeName) {
        btnChangeName.addEventListener('click', async () => {
            const newName = document.getElementById('input-change-name').value.trim();
            if (!newName) return showNotification('Введите новое имя!');
            btnChangeName.disabled = true;
            try {
                const avatar = localStorage.getItem('quiz_playerAvatar') || '🌙';
                const response = await api('account_profile', { name: newName, avatar });
                document.dispatchEvent(new CustomEvent('quiz:profile-changed'));
                localStorage.setItem('quiz_playerName', response.profile.name);
                document.getElementById('input-change-name').value = '';
                showNotification('Имя успешно изменено!');
            } catch (e) { showNotification(e.message); }
            finally { btnChangeName.disabled = false; }
        });
    }

    const btnInstall = document.getElementById('btn-install-app');
    if (btnInstall) {
        btnInstall.addEventListener('click', async () => {
            if (deferredPrompt) {
                deferredPrompt.prompt();
                const { outcome } = await deferredPrompt.userChoice;
                if (outcome === 'accepted') { deferredPrompt = null; document.getElementById('install-app-block').style.display = 'none'; }
            }
        });
    }

    window.addEventListener('openSettings', () => {
        checkInstallStatus();
        const settingsAvatars = document.getElementById('settings-avatars');
        if (!settingsAvatars) return;
        const avatarsList = ["🌙", "🕌", "🕋", "📖", "📿", "🌟"];
        const currentAvatar = localStorage.getItem('quiz_playerAvatar') || "🌙";
        settingsAvatars.innerHTML = '';
        avatarsList.forEach(av => {
            const div = document.createElement('div');
            div.className = `avatar-item ${av === currentAvatar ? 'selected' : ''}`;
            div.textContent = av;
            div.addEventListener('click', () => {
                document.querySelectorAll('#settings-avatars .avatar-item').forEach(i => i.classList.remove('selected'));
                div.classList.add('selected');
                localStorage.setItem('quiz_playerAvatar', av);
                const name = localStorage.getItem('quiz_playerName');
                if (name) api('account_profile', { name, avatar: av })
                    .then(() => document.dispatchEvent(new CustomEvent('quiz:profile-changed')))
                    .catch(e => showNotification(e.message));
            });
            settingsAvatars.appendChild(div);
        });
    });
}

export function applySettings() {
    const settings = getSettings();
    document.documentElement.setAttribute('data-theme', settings.theme);
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) themeMeta.setAttribute('content', settings.theme === 'light' ? '#f7f2e9' : '#070b0a');
    const bgMusic = document.getElementById('sfx-bg');
    if (bgMusic) { if (settings.music) { bgMusic.volume = 0.3; bgMusic.play().catch(() => {}); } else { bgMusic.pause(); } }
    // iOS Safari / Home Screen mode can lack the Fullscreen API entirely.
    // Never prevent the whole game from booting because a saved setting is true.
    if (settings.fullscreen && !document.fullscreenElement && typeof document.documentElement.requestFullscreen === 'function') {
        try {
            Promise.resolve(document.documentElement.requestFullscreen()).catch(() => {});
        } catch { /* Browser does not support entering fullscreen in this context. */ }
    } else if (!settings.fullscreen && document.fullscreenElement && typeof document.exitFullscreen === 'function') {
        try {
            Promise.resolve(document.exitFullscreen()).catch(() => {});
        } catch { /* Fullscreen exit is not available. */ }
    }
}

export function playSound(id) {
    if (getSettings().sound) { const sound = document.getElementById(id); if (sound) { sound.currentTime = 0; sound.play().catch(() => {}); } }
}