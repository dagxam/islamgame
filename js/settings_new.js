
import { openInstallOffer, refreshInstallControls } from './install.js';

export function getSettings() {
    const defaults = { sound: true, music: false, theme: 'light', timeMode: 60 };
    try { const value = JSON.parse(localStorage.getItem('quiz_settings')); return value && typeof value === 'object' ? { ...defaults, ...value } : defaults; } catch { return defaults; }
}

export function initSettings() {
    const settings = getSettings();
    const soundChk = document.getElementById('setting-sound');
    const musicChk = document.getElementById('setting-music');
    const themeChk = document.getElementById('setting-theme');

    if (!soundChk) return;

    soundChk.checked = settings.sound; musicChk.checked = settings.music;
    themeChk.checked = settings.theme === 'light';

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
            timeMode: activeTimeBtn ? parseInt(activeTimeBtn.dataset.time) : 60
        };
        localStorage.setItem('quiz_settings', JSON.stringify(newSet));
        applySettings();
    };

    [soundChk, musicChk, themeChk].forEach(el => el.addEventListener('change', saveSettings));

    const btnInstall = document.getElementById('btn-install-app');
    if (btnInstall) btnInstall.addEventListener('click', () => openInstallOffer(true));

    window.addEventListener('openSettings', refreshInstallControls);
}

export function applySettings() {
    const settings = getSettings();
    document.documentElement.setAttribute('data-theme', settings.theme);
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) themeMeta.setAttribute('content', '#0b2b23');
    const bgMusic = document.getElementById('sfx-bg');
    if (bgMusic) { if (settings.music) { bgMusic.volume = 0.3; bgMusic.play().catch(() => {}); } else { bgMusic.pause(); } }

}

export function playSound(id) {
    if (getSettings().sound) { const sound = document.getElementById(id); if (sound) { sound.currentTime = 0; sound.play().catch(() => {}); } }
}