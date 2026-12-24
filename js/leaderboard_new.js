import { api } from './api-client.js';
import { setAvatar } from './avatars.js';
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

async function renderLeaderboard(event) {
    const background = event?.detail?.background === true;
    const seq = ++requestSequence;
    const requestedTab = currentTab;
    const tbody = document.querySelector('#leaderboard-table tbody');
    const podium = document.getElementById('leaderboard-podium');
    const loading = document.createElement('tr');
    const loadingCell = document.createElement('td');
    loadingCell.colSpan = 3;
    loadingCell.textContent = 'Загрузка рейтинга...';
    loadingCell.style.cssText = 'text-align:center;padding:30px;';
    loading.appendChild(loadingCell);
    if (!background) {
        tbody.closest('.table-container').hidden = false;
        podium.hidden = true;
        podium.replaceChildren();
        tbody.replaceChildren(loading);
    }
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
    tbody.closest('.table-container').hidden = false;
    podium.hidden = true;
    podium.replaceChildren();
    tbody.replaceChildren();
    if (players.length === 0) {
        loadingCell.textContent = 'В этой категории пока пусто. Будьте первым! 🏆';
        tbody.appendChild(loading);
        return;
    }
    const displayLogin = player => String(player.username || player.name || 'Игрок');
    // Display the same ranked top three; no change to server score, mode or sorting.
    if (players.length >= 3) {
        const visualOrder = [1, 0, 2];
        visualOrder.forEach(index => {
            const player = players[index];
            const card = document.createElement('div');
            card.className = 'sunrise-podium-card rank-'+(index+1);
            const icon = document.createElement('span');
            icon.className = 'podium-avatar';
            setAvatar(icon,player.avatar);
            const rank = document.createElement('span');
            rank.className = 'podium-rank';
            rank.textContent = String(index+1);
            const login = document.createElement('strong');
            login.textContent = displayLogin(player);
            const score = document.createElement('small');
            const old = Array.isArray(player.legacyModes) && player.legacyModes.includes(requestedTab);
            score.textContent = String(Number(player.records[requestedTab]))+' балл.'+(old ? ' · старый' : '');
            card.append(icon,rank,login,score);
            podium.appendChild(card);
        });
        podium.hidden = false;
    }
    const displayedRows=players.length>=3 ? players.slice(3) : players;
    tbody.closest('.table-container').hidden = displayedRows.length === 0;
    displayedRows.forEach((player, rowIndex) => {
        const index=players.length>=3 ? rowIndex+3 : rowIndex;
        const row = document.createElement('tr');
        const place = document.createElement('td');
        place.style.cssText = 'text-align:center;font-weight:bold;padding:15px;';
        place.textContent = String(index + 1);
        place.className = 'sunrise-place';
        const identity = document.createElement('td');
        identity.style.cssText = 'font-weight:bold;padding:10px;';
        const avatar = document.createElement('span');
        avatar.style.cssText = 'font-size:1.6rem;margin-right:12px;';
        setAvatar(avatar,player.avatar);
        identity.append(avatar, document.createTextNode(displayLogin(player)));
        const points = document.createElement('td');
        points.style.cssText = 'color:var(--gold);font-weight:bold;text-align:center;padding:10px;';
        const old = Array.isArray(player.legacyModes) && player.legacyModes.includes(requestedTab);
        points.textContent = `🌙 ${Number(player.records[requestedTab])}` + (old ? ' · старый' : '');
        if (old) points.title = 'Рекорд по прежней формуле. После новой игры он будет заменён количеством правильных ответов.';
        row.append(place, identity, points);
        tbody.appendChild(row);
    });
}
