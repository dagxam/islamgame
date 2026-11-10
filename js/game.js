import { showScreen, showNotification } from './app.js';
import { playSound, getSettings } from './settings_new.js';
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
}

function stopGame() {
    generation++;
    if (timerInterval) clearInterval(timerInterval);
    timerInterval = null;
    session = null;
    finished = true;
    busy = false;
}

export async function startGame(name) {
    stopGame();
    const mine = generation;
    playerName = name;
    maxTime = getSettings().timeMode;
    showScreen('screen-loading');
    try {
        const data = await api('start', { timeMode: maxTime });
        if (mine !== generation) return;
        session = data.session;
        deadline = performance.now() + data.remainingMs;
        nextQuestion = data.question;
        finished = false;
        busy = false;
        ui.score.textContent = '🌙 0';
        updateClock();
        timerInterval = setInterval(updateClock, 150);
        showScreen('screen-game');
        showQuestion(nextQuestion);
    } catch (error) {
        if (mine !== generation) return;
        showNotification(error.message);
        showScreen('screen-menu');
    }
}

function updateClock() {
    if (finished || !session) return;
    const ms = Math.max(0, deadline - performance.now());
    ui.timer.textContent = Math.ceil(ms / 1000);
    ui.progress.style.width = `${100 * ms / (maxTime * 1000)}%`;
    if (ms === 0 && !busy) pollFinish();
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
    document.getElementById('btn-skip-question').disabled = true;
    ui.answers.querySelectorAll('button').forEach(b => b.disabled = true);
    try {
        const res = await api('answer', { session: oldSession, cursor: nextQuestion.cursor, answer: selected });
        if (mine !== generation) return;
        if (res.finished) { renderResult(res); return; }
        deadline = performance.now() + res.remainingMs;
        ui.score.textContent = `🌙 ${res.score}`;
        if (selected !== null) {
            const buttons = ui.answers.querySelectorAll('button');
            if (buttons[res.correctIndex]) buttons[res.correctIndex].classList.add('correct');
            if (!res.correct && buttons[selected]) buttons[selected].classList.add('wrong');
            playSound(res.correct ? 'sfx-correct' : 'sfx-wrong');
        }
        nextQuestion = res.question;
        await new Promise(resolve => setTimeout(resolve, selected === null ? 700 : 800));
        if (mine !== generation) return;
        busy = false;
        document.getElementById('btn-skip-question').disabled = false;
        if (performance.now() >= deadline) { pollFinish(); return; }
        showQuestion(nextQuestion);
    } catch (err) {
        if (mine !== generation) return;
        busy = false;
        document.getElementById('btn-skip-question').disabled = false;
        showNotification(err.message);
        if (performance.now() >= deadline) pollFinish();
        else ui.answers.querySelectorAll('button').forEach(b => b.disabled = false);
    }
}

let pollInFlight = false;
async function pollFinish() {
    if (finished || !session || pollInFlight) return;
    pollInFlight = true;
    const mine = generation;
    const s = session;
    try {
        const res = await api('status', { session: s });
        if (mine !== generation) return;
        if (res.finished) { renderResult(res); return; }
        deadline = performance.now() + res.remainingMs;
    } catch (err) {
        if (mine === generation) showNotification(err.message);
    } finally { pollInFlight = false; }
}

function renderResult(result) {
    if (finished) return;
    finished = true;
    clearInterval(timerInterval);
    session = null;
    ui.progress.style.width = '0%';
    playSound('sfx-gameover');
    const reviewNote = document.getElementById('res-review-note');
    if (reviewNote) reviewNote.hidden = !result.underReview;
    document.getElementById('res-name').textContent = result.name;
    document.getElementById('res-correct').textContent = String(result.correct);
    document.getElementById('res-wrong').textContent = String(result.wrong);
    document.getElementById('res-score').textContent = `🌙 ${result.score}`;
    document.getElementById('res-best').textContent = `🌙 ${result.bestScore}`;
    document.getElementById('res-time-mode').textContent = `${result.timeMode / 60} мин`;
    window.dispatchEvent(new Event('updateLeaderboard'));
    showScreen('screen-result');
}
