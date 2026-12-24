import { showScreen, showNotification } from './app.js';
import { playSound, getSettings } from './settings_new.js';
import { refreshGameConfig } from './game-config.js';
import { api } from './api-client.js';

let session = null;
let nextQuestion = null;
let playerName = '';
let maxTime = 60;
let deadline = 0;
let timerInterval = null;
let busy = false;
let finished = false;
let generation = 0;
let recoveryTimer = null;
let resyncInFlight = false;
let syncAfterBusy = false;
let nextFinishPoll = 0;
let finishFailures = 0;
let earliestNextSubmit = 0;
let lastShownSeconds = -1;
// Keep the server's minimum of 650ms between accepted answers.
const MIN_SUBMIT_GAP_MS = 720;
const ANSWER_FEEDBACK_MS = 150;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const ui = {
    num: document.getElementById('ui-question-num'),
    score: document.getElementById('ui-score'),
    timer: document.getElementById('ui-timer'),
    progress: document.getElementById('ui-progress'),
    text: document.getElementById('ui-question-text'),
    answers: document.getElementById('ui-answers')
};

export function initGame() {
    document.getElementById('btn-play-again').addEventListener('click', () => startGame(playerName));
    document.getElementById('btn-exit-game').addEventListener('click', async () => {
        const oldSession = session;
        stopGame();
        showScreen('screen-menu');
        if (oldSession) api('abandon', { session: oldSession }).catch(() => {});
    });
    document.getElementById('btn-skip-question').addEventListener('click', () => answer(null));
    document.getElementById('btn-network-retry')?.addEventListener('click', () => recoverState());
    window.addEventListener('online', () => { if (session && !finished) queueRecover(0); });
    window.addEventListener('focus', () => { if (session && !finished) queueRecover(100); });
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && session && !finished) queueRecover(100);
    });
}

function stopGame() {
    generation++;
    if (timerInterval) clearInterval(timerInterval);
    if (recoveryTimer) clearTimeout(recoveryTimer);
    recoveryTimer = null;
    timerInterval = null;
    session = null;
    finished = true;
    busy = false;
    resyncInFlight = false;
    syncAfterBusy = false;
    nextFinishPoll = 0;
    finishFailures = 0;
    earliestNextSubmit = 0;
    lastShownSeconds = -1;
    deadline = 0;
    pollInFlight = false;
    setConnectionNotice(false);
}

export async function startGame(name) {
    stopGame();
    const mine = generation;
    playerName = name;
    showScreen('screen-loading');
    try {
        const conf = await refreshGameConfig(8000);
        if (mine !== generation) return;
        if (conf?.enabled === false) throw new Error('Новые игры временно приостановлены');
        maxTime = getSettings().timeMode;
        const startedAt = performance.now();
        const data = await api('start', { timeMode: maxTime });
        if (mine !== generation) return;
        session = data.session;
        syncDeadline(data.remainingMs, startedAt);
        nextQuestion = data.question;
        finished = false;
        busy = false;
        setConnectionNotice(false);
        ui.score.textContent = '🌙 0';
        updateClock();
        timerInterval = setInterval(updateClock, 120);
        showScreen('screen-game');
        showQuestion(nextQuestion);
    } catch (error) {
        if (mine !== generation) return;
        showNotification(error.message);
        showScreen('screen-menu');
    }
}

function syncDeadline(remainingMs, sentAt) {
    // The server owns the expiry. Estimate one-way transit instead of adding
    // the full response latency back to the clock on every correct answer.
    const now = performance.now();
    const roundTrip = Math.max(0, now - sentAt);
    deadline = now + Math.max(0, Number(remainingMs) || 0) - Math.min(300, roundTrip / 2);
    lastShownSeconds = -1;
}
function updateClock() {
    if (finished || !session) return;
    const now = performance.now();
    const ms = Math.max(0, deadline - now);
    const seconds = Math.ceil(ms / 1000);
    if (seconds !== lastShownSeconds) {
        ui.timer.textContent = String(seconds);
        lastShownSeconds = seconds;
    }
    // Transform updates are composited; changing width every frame forces layout.
    ui.progress.style.transform = `scaleX(${Math.min(1, ms / (maxTime * 1000))})`;
    if (ms === 0 && !busy && !resyncInFlight && now >= nextFinishPoll) pollFinish();
}

function showQuestion(q) {
    if (finished || !session || !q) return;
    ui.num.textContent = String(q.number);
    ui.text.textContent = q.question;
    ui.answers.replaceChildren();
    const letters = ['A', 'B', 'C', 'D'];
    q.answers.forEach((answerText, index) => {
        const button = document.createElement('button');
        button.className = 'answer-btn mil-btn';
        const letter = document.createElement('span');
        letter.className = 'letter';
        letter.textContent = `${letters[index]}:`;
        const text = document.createElement('span');
        text.className = 'text';
        text.textContent = answerText;
        button.append(letter, document.createTextNode(' '), text);
        button.addEventListener('click', () => answer(index));
        ui.answers.appendChild(button);
    });
}

async function answer(selected) {
    if (busy || finished || !session || performance.now() >= deadline) return;
    busy = true;
    const mine = generation;
    const oldSession = session;
    const cursor = nextQuestion.cursor;
    const skipButton = document.getElementById('btn-skip-question');
    skipButton.disabled = true;
    ui.answers.querySelectorAll('button').forEach((button, i) => {
        button.disabled = true;
        if (selected === i) button.classList.add('answer-pending');
    });
    if (selected === null) skipButton.classList.add('skip-pending');
    try {
        let res;
        // A tap is acknowledged immediately. If a rapid player taps before the
        // server cooldown expires, queue the POST instead of discarding the tap.
        // A definitive HTTP 429 from the server is safe to retry; network errors
        // are NEVER blindly replayed because the first request may have scored.
        for (let attempt = 0; attempt < 3; attempt++) {
            const delay = Math.max(0, earliestNextSubmit - performance.now());
            if (delay > 0) await sleep(delay);
            if (mine !== generation) return;
            if (performance.now() >= deadline) {
                busy = false;
                pollFinish();
                return;
            }
            const sentAt = performance.now();
            try {
                res = await api('answer', { session: oldSession, cursor, answer: selected });
                earliestNextSubmit = sentAt + MIN_SUBMIT_GAP_MS;
                break;
            } catch (error) {
                if (error.status !== 429 || !Number.isFinite(error.retryAfterMs) ||
                    error.retryAfterMs < 0 || error.retryAfterMs > 900 || attempt === 2) throw error;
                earliestNextSubmit = performance.now() + error.retryAfterMs + 50;
            }
        }
        if (mine !== generation) return;
        if (res.finished) { renderResult(res); return; }

        ui.score.textContent = `🌙 ${res.score}`;
        ui.answers.querySelectorAll('.answer-pending').forEach(b => b.classList.remove('answer-pending'));
        if (selected !== null) {
            const buttons = ui.answers.querySelectorAll('button');
            if (buttons[res.correctIndex]) buttons[res.correctIndex].classList.add('correct');
            if (!res.correct && buttons[selected]) buttons[selected].classList.add('wrong');
            playSound(res.correct ? 'sfx-correct' : 'sfx-wrong');
        }
        nextQuestion = res.question;
        // Previously an extra 700-800ms was spent here AFTER the network reply.
        // Keep brief feedback for a real answer, and advance skips immediately.
        if (selected !== null) await sleep(ANSWER_FEEDBACK_MS);
        if (mine !== generation) return;
        busy = false;
        skipButton.disabled = false;
        skipButton.classList.remove('skip-pending');
        if (performance.now() >= deadline) { pollFinish(); return; }
        showQuestion(nextQuestion);
        setConnectionNotice(false);
        if (syncAfterBusy) {
            syncAfterBusy = false;
            queueRecover(0);
        }
    } catch (err) {
        if (mine !== generation) return;
        busy = false;
        skipButton.disabled = false;
        skipButton.classList.remove('skip-pending');
        ui.answers.querySelectorAll('.answer-pending').forEach(b => b.classList.remove('answer-pending'));
        if (err.status === 403 || err.status === 401) {
            stopGame();
            showScreen('screen-menu');
            showNotification(err.message);
            return;
        }
        // The answer may have reached PHP just before the VPN was interrupted.
        // Ask for the server cursor rather than re-sending an uncertain POST.
        setConnectionNotice(true, err.message);
        await recoverState();
    }
}
function setConnectionNotice(visible, message = '') {
    const bar = document.getElementById('game-network');
    if (!bar) return;
    bar.hidden = !visible;
    if (visible) {
        const label = document.getElementById('game-network-text');
        if (label) label.textContent = message || 'Соединение нестабильно. Восстанавливаем игру…';
    }
}

function queueRecover(delay = 2800) {
    if (!session || finished) return;
    if (recoveryTimer) clearTimeout(recoveryTimer);
    recoveryTimer = setTimeout(() => {
        recoveryTimer = null;
        recoverState();
    }, delay);
}

async function recoverState() {
    if (!session || finished) return;
    if (busy || pollInFlight) { syncAfterBusy = true; return; }
    if (resyncInFlight) return;
    resyncInFlight = true;
    const mine = generation;
    const oldSession = session;
    const sentAt = performance.now();
    try {
        const res = await api('status', { session: oldSession });
        if (mine !== generation) return;
        if (res.finished) { renderResult(res); return; }
        syncDeadline(res.remainingMs, sentAt);
        if (Number.isFinite(res.score)) ui.score.textContent = `🌙 ${res.score}`;
        if (res.question) {
            const changed = !nextQuestion || res.question.cursor !== nextQuestion.cursor;
            nextQuestion = res.question;
            if (changed) showQuestion(res.question);
        }
        document.getElementById('btn-skip-question').disabled = false;
        ui.answers.querySelectorAll('button').forEach(b => b.disabled = false);
        nextFinishPoll = 0;
        finishFailures = 0;
        setConnectionNotice(false);
    } catch (err) {
        if (mine !== generation) return;
        if (err.status === 401 || err.status === 403 || err.status === 404) {
            stopGame();
            showScreen('screen-menu');
            showNotification(err.message);
            return;
        }
        setConnectionNotice(true, err.message);
        queueRecover(3500);
    } finally {
        if (mine === generation) {
            resyncInFlight = false;
            if (syncAfterBusy && !busy) {
                syncAfterBusy = false;
                queueRecover(100);
            }
        }
    }
}

let pollInFlight = false;
async function pollFinish() {
    if (finished || !session || pollInFlight || resyncInFlight || performance.now() < nextFinishPoll) return;
    pollInFlight = true;
    nextFinishPoll = performance.now() + 1300;
    const mine = generation;
    const s = session;
    const sentAt = performance.now();
    try {
        const res = await api('status', { session: s });
        if (mine !== generation) return;
        if (res.finished) { renderResult(res); return; }
        syncDeadline(res.remainingMs, sentAt);
        finishFailures = 0;
        setConnectionNotice(false);
    } catch (err) {
        if (mine === generation) {
            if (err.status === 401 || err.status === 403 || err.status === 404) {
                stopGame();
                showScreen('screen-menu');
                showNotification(err.message);
                return;
            }
            setConnectionNotice(true, err.message);
            finishFailures++;
            nextFinishPoll = performance.now() + Math.min(12000, 1600 * (2 ** Math.min(3, finishFailures)));
        }
    } finally { if (mine === generation) pollInFlight = false; }
}

function renderResult(result) {
    if (finished) return;
    finished = true;
    clearInterval(timerInterval);
    session = null;
    ui.progress.style.transform = 'scaleX(0)';
    playSound('sfx-gameover');
    const reviewNote = document.getElementById('res-review-note');
    if (reviewNote) reviewNote.hidden = !result.underReview;
    const guestNote=document.getElementById('res-guest-note');
    if (guestNote) guestNote.hidden = !result.guest;
    document.getElementById('res-name').textContent = result.name;
    document.getElementById('res-correct').textContent = String(result.correct);
    document.getElementById('res-wrong').textContent = String(result.wrong);
    document.getElementById('res-score').textContent = `🌙 ${result.score}`;
    document.getElementById('res-best').textContent = `🌙 ${result.bestScore}`;
    document.getElementById('res-time-mode').textContent = `${result.timeMode / 60} мин`;
    window.dispatchEvent(new Event('updateLeaderboard'));
    showScreen('screen-result');
}
