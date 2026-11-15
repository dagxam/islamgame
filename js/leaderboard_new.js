import { api } from './api-client.js';
let currentTab = 60;
let requestSequence = 0;

export function initLeaderboard() {
    const tabs = document.querySelectorAll('#leaderboard-tabs .tab-btn');
    tabs.forEach(button => button.addEventListener('click', () => {
        tabs.forEach(b => b.classList.remove('active'));
        button.classList.add('active');
        currentTab = Number(button.dataset.tab);
        renderLeaderboard();
    }));
    window.addEventListener('updateLeaderboard', renderLeaderboard);
}

async function renderLeaderboard() {
    const seq = ++requestSequence;
    const requestedTab = currentTab;
    const tbody = document.querySelector('#leaderboard-table tbody');
    tbody.replaceChildren();
    const loading = document.createElement('tr');
    const loadingCell = document.createElement('td');
    loadingCell.colSpan = 3;
    loadingCell.textContent = 'Загрузка рейтинга...';
    loadingCell.style.cssText = 'text-align:center;padding:30px;';
    loading.appendChild(loadingCell);
    tbody.appendChild(loading);
    let leaderboard;
    try { leaderboard = await api('leaderboard'); }
    catch (e) { if (seq === requestSequence) loadingCell.textContent = e.message; return; }
    if (seq !== requestSequence) return; // An older tab request must not replace the latest selection.
    const players = (Array.isArray(leaderboard) ? leaderboard : [])
        .filter(p => p && p.records && Number.isFinite(Number(p.records[requestedTab])))
        .sort((a, b) => Number(b.records[requestedTab]) - Number(a.records[requestedTab]) ||
            Number(b.games || 0) - Number(a.games || 0) ||
            String(a.name || '').localeCompare(String(b.name || ''), 'ru'))
        .slice(0, 20);
    tbody.replaceChildren();
    if (players.length === 0) {
        loadingCell.textContent = 'В этой категории пока пусто. Будьте первым! 🏆';
        tbody.appendChild(loading);
        return;
    }
    players.forEach((player, index) => {
        const row = document.createElement('tr');
        const place = document.createElement('td');
        place.style.cssText = 'text-align:center;font-weight:bold;padding:15px;';
        place.textContent = ['🥇', '🥈', '🥉'][index] || String(index + 1);
        const identity = document.createElement('td');
        identity.style.cssText = 'font-weight:bold;padding:10px;';
        const avatar = document.createElement('span');
        avatar.style.cssText = 'font-size:1.6rem;margin-right:12px;';
        avatar.textContent = typeof player.avatar === 'string' ? player.avatar : '🌙';
        identity.append(avatar, document.createTextNode(String(player.name || 'Игрок')));
        const points = document.createElement('td');
        points.style.cssText = 'color:var(--gold);font-weight:bold;text-align:center;padding:10px;';
        const old = Array.isArray(player.legacyModes) && player.legacyModes.includes(requestedTab);
        points.textContent = `🌙 ${Number(player.records[requestedTab])}` + (old ? ' · старый' : '');
        if (old) points.title = 'Рекорд по прежней формуле. После новой игры он будет заменён количеством правильных ответов.';
        row.append(place, identity, points);
        tbody.appendChild(row);
    });
}
