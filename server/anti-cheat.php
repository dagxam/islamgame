<?php
declare(strict_types=1);
/** Server-side moderation: no client-supplied scores are trusted. */
function quizModerationInit(array &$state): void {
    foreach (['bans','violations','reviews'] as $key) {
        if (!isset($state[$key]) || !is_array($state[$key])) $state[$key] = [];
    }
}
function quizActiveBan(array $state, string $pid): ?array {
    $ban = $state['bans'][$pid] ?? null;
    return is_array($ban) && (int)($ban['until'] ?? 0) > time() ? $ban : null;
}
function quizCheckBan(array $state, string $pid): void {
    if (quizActiveBan($state,$pid) !== null) {
        fail(403, 'Аккаунт временно заблокирован за нарушения правил. Обратитесь к администратору.');
    }
}
function quizFlagTamper(array &$state, string $pid): void {
    quizModerationInit($state);
    $now = time();
    $signals = array_values(array_filter($state['violations'][$pid]['timestamps'] ?? [],
        static fn($ts) => is_numeric($ts) && (int)$ts > $now-900));
    $signals[] = $now;
    $state['violations'][$pid] = [
        'timestamps' => array_slice($signals,-10),
        'count' => count($signals),
        'lastAt' => $now,
        'reason' => 'Передача клиентом полей начисления очков'
    ];
    // Three confirmed attempts to inject score fields in 15 minutes.
    // Network retries and fast legitimate play alone never cause a ban.
    if (count($signals) >= 3) {
        $state['bans'][$pid] = ['until' => $now + 86400,
            'reason' => 'Повторная попытка подмены счёта', 'at' => $now, 'auto'=>true];
        $state['reviews'][$pid] = ['at' => $now, 'reason'=>'Повторная подмена счёта',
            'score'=>null, 'mode'=>null];
        foreach ($state['sessions'] as $sid=>$session) {
            if (($session['playerId']??null)===$pid) unset($state['sessions'][$sid]);
        }
    }
}
function quizQuarantine(array &$state, string $pid, array $session, string $reason, bool $ban): void {
    quizModerationInit($state);
    $now=time();
    $state['reviews'][$pid] = ['at'=>$now,'reason'=>$reason,
        'score'=>$session['score']??null, 'correct'=>$session['correct']??null,
        'scoreRule'=>2, 'mode'=>$session['duration']??null];
    if ($ban) {
        $state['bans'][$pid] = ['until'=>$now + 86400,'reason'=>$reason,'at'=>$now,'auto'=>true];
    }
}
function quizScorePlausible(int $mode,int $score): bool {
    if (!in_array($mode,[60,120,180],true)) return false;
    // Existing backend enforces one answer per 0.65 s, with first answer immediate.
    // Correct answers cannot be negative. Older negative records will be
    // retained in protected state but excluded from the public leaderboard.
    return $score >= 0 && $score <= (int)ceil($mode/0.65) + 1;
}
function quizSuspiciousSession(array $session): bool {
    $answered=(int)($session['answered']??0);
    $correct=(int)($session['correct']??0);
    $rapid=(int)($session['fastCorrect']??0);
    // Repeated sub-1.1s correct answers are sent for admin review, NOT auto-ban.
    return $answered >= 12 && $correct >= 11 && $rapid >= 10 && $correct/$answered >= .85;
}
