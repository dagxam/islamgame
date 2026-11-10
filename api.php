<?php
declare(strict_types=1);
require_once __DIR__ . '/server/game-config.php';
require_once __DIR__ . '/server/anti-cheat.php';
require_once __DIR__ . '/server/question-bank.php';

// Server-authoritative quiz API. Public clients cannot submit scores or edit rankings.
ini_set('display_errors', '0');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, private');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');

const STATE_DIR = __DIR__ . '/data/private';
const COOKIE_NAME = 'islamquiz_player_v2';
const STATE_GUARD = "<?php http_response_code(404); exit; ?>\n";
const AVATARS = ['🌙', '🕌', '🕋', '📖', '📿', '🌟'];

function fail(int $status, string $message): never {
    http_response_code($status);
    echo json_encode(['error' => $message], JSON_UNESCAPED_UNICODE);
    exit;
}
function respond(array $body): never {
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE | JSON_THROW_ON_ERROR);
    exit;
}
function body(): array {
    if (stripos($_SERVER['CONTENT_TYPE'] ?? '', 'application/json') !== 0) fail(415, 'Требуется application/json');
    $raw = file_get_contents('php://input', false, null, 0, 20481);
    if (!is_string($raw) || strlen($raw) > 20480) fail(413, 'Слишком большой запрос');
    try { $obj = json_decode($raw, true, 32, JSON_THROW_ON_ERROR); }
    catch (Throwable $e) { fail(400, 'Некорректный JSON'); }
    if (!is_array($obj) || array_is_list($obj)) fail(400, 'Ожидается объект JSON');
    return $obj;
}
function sameOrigin(): void {
    $site = $_SERVER['HTTP_SEC_FETCH_SITE'] ?? '';
    if ($site !== '' && !in_array($site, ['same-origin', 'none'], true)) fail(403, 'Доступ запрещён');
    $requestedHost = strtolower($_SERVER['HTTP_HOST'] ?? '');
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    $referer = $_SERVER['HTTP_REFERER'] ?? '';
    $url = $origin !== '' ? $origin : $referer;
    if ($url === '') fail(403, 'Отсутствует проверка источника');
    $host = strtolower((string)parse_url($url, PHP_URL_HOST));
    $port = parse_url($url, PHP_URL_PORT);
    if ($port !== null) $host .= ':' . $port;
    if ($host === '' || !hash_equals($requestedHost, $host)) fail(403, 'Недопустимый источник');
    $scheme = strtolower((string)parse_url($url, PHP_URL_SCHEME));
    if (!in_array($scheme, ['http', 'https'], true)) fail(403, 'Недопустимая схема');
    if (($scheme !== 'https') && (!in_array((string)parse_url($url, PHP_URL_HOST), ['localhost', '127.0.0.1'], true))) fail(403, 'Требуется HTTPS');
}
function storageReady(): void {
    if (!is_dir(STATE_DIR) && !@mkdir(STATE_DIR, 0700, true) && !is_dir(STATE_DIR)) fail(503, 'Хранилище недоступно');
    @chmod(STATE_DIR, 0700);
}
function withState(callable $fn): mixed {
    storageReady();
    $lock = @fopen(STATE_DIR . '/state.lock', 'c');
    if (!$lock || !flock($lock, LOCK_EX)) fail(503, 'Хранилище занято');
    try {
        $path = STATE_DIR . '/state.php';
        $state = ['players' => [], 'leaderboard' => [], 'sessions' => [], 'rate' => [], 'bans' => [], 'violations' => [], 'reviews' => []];
        if (file_exists($path)) {
            $raw = file_get_contents($path);
            if (!is_string($raw) || !str_starts_with($raw, STATE_GUARD)) throw new RuntimeException('Повреждено хранилище');
            $decoded = json_decode(substr($raw, strlen(STATE_GUARD)), true, 128, JSON_THROW_ON_ERROR);
            if (!is_array($decoded) || !isset($decoded['players'], $decoded['leaderboard'], $decoded['sessions'], $decoded['rate'])) throw new RuntimeException('Некорректное состояние');
            $state = $decoded;
        }
        quizModerationInit($state);
        $now = time();
        foreach ($state['sessions'] as $key => $sess) {
            if (($sess['expires'] ?? 0) + 600 < $now) unset($state['sessions'][$key]);
        }
        foreach ($state['rate'] as $key => $times) {
            $state['rate'][$key] = array_values(array_filter($times, static fn($t) => $t > $now - 3600));
            if (!$state['rate'][$key]) unset($state['rate'][$key]);
        }
        $result = $fn($state);
        $json = json_encode($state, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR | JSON_INVALID_UTF8_SUBSTITUTE);
        $tmp = tempnam(STATE_DIR, 'quiz_');
        if ($tmp === false) throw new RuntimeException('Не удалось создать файл');
        @chmod($tmp, 0600);
        if (file_put_contents($tmp, STATE_GUARD . $json) === false || !rename($tmp, $path)) {
            @unlink($tmp);
            throw new RuntimeException('Не удалось сохранить состояние');
        }
        return $result;
    } catch (Throwable $e) {
        error_log('Quiz API storage failure: ' . $e->getMessage());
        fail(503, 'Ошибка хранилища');
    } finally {
        flock($lock, LOCK_UN); fclose($lock);
    }
}
function cookiePlayer(array $state): ?string {
    $value = $_COOKIE[COOKIE_NAME] ?? '';
    if (!is_string($value) || !preg_match('/^([a-f0-9]{24})\.([a-f0-9]{64})$/D', $value, $m)) return null;
    $id = $m[1];
    if (!isset($state['players'][$id]['secretHash'])) return null;
    return hash_equals($state['players'][$id]['secretHash'], hash('sha256', $m[2])) ? $id : null;
}
function requirePlayer(array $state): string {
    return cookiePlayer($state) ?? fail(401, 'Зарегистрируйтесь снова');
}
function makeCookie(string $id, string $secret): void {
    $host = strtolower(explode(':', $_SERVER['HTTP_HOST'] ?? '')[0]);
    $secure = !in_array($host, ['localhost', '127.0.0.1'], true);
    setcookie(COOKIE_NAME, $id . '.' . $secret, [
        'expires' => time() + 180 * 86400, 'path' => '/', 'secure' => $secure,
        'httponly' => true, 'samesite' => 'Strict'
    ]);
}
function normalizeName(string $name): string {
    return function_exists('mb_strtolower') ? mb_strtolower($name, 'UTF-8') : strtolower($name);
}
function rateCheck(array &$state, string $kind, int $limit, int $period): void {
    $ip = $_SERVER['REMOTE_ADDR'] ?? '';
    $key = hash('sha256', $kind . ':' . $ip);
    $now = time();
    $hits = array_values(array_filter($state['rate'][$key] ?? [], static fn($t) => $t > $now - $period));
    if (count($hits) >= $limit) fail(429, 'Слишком много запросов. Попробуйте позже.');
    $hits[] = $now;
    $state['rate'][$key] = $hits;
}
function questions(): array {
    try { $items = quizAllQuestions(); }
    catch (Throwable $e) { error_log('Quiz question bank failure: '.$e->getMessage()); fail(503,'База вопросов недоступна'); }
    if (!is_array($items) || count($items) === 0) fail(503, 'База вопросов недоступна');
    return $items;
}
function shuffleIndices(int $size): array {
    $indices = range(0, $size - 1);
    for ($i = $size - 1; $i > 0; $i--) {
        $j = random_int(0, $i); [$indices[$i], $indices[$j]] = [$indices[$j], $indices[$i]];
    }
    return $indices;
}
function questionPayload(array &$session, array $questions): array {
    if ($session['index'] >= count($session['order'])) {
        $session['order'] = shuffleIndices(count($questions));
        $session['index'] = 0;
    }
    $id = $session['order'][$session['index']];
    $q = $questions[$id];
    if (empty($session['choices'])) $session['choices'] = shuffleIndices(count($q['answers']));
    return ['number' => $session['answered'] + 1, 'question' => $q['question'],
        'answers' => array_map(static fn($i) => $q['answers'][$i], $session['choices']),
        'cursor' => $session['answered']];
}
function finishGame(array &$state, string $id): array {
    $session = $state['sessions'][$id];
    $pid = $session['playerId'];
    $mode = (string)$session['duration'];
    $score = $session['score'];
    $player = $state['players'][$pid];
    $answersCount = (int)($session['answered'] ?? -1);
    $correctCount = (int)($session['correct'] ?? -1);
    $wrongCount = (int)($session['wrong'] ?? -1);
    $integrity = is_int($score) && $answersCount >= 0 && $correctCount >= 0
        && $wrongCount >= 0 && $answersCount === $correctCount + $wrongCount
        && $score <= $correctCount && $score >= $correctCount - $wrongCount
        && quizScorePlausible((int)$session['duration'], $score);
    if (!$integrity) {
        quizQuarantine($state,$pid,$session,'Невозможное значение счёта или нарушение целостности сессии',true);
        unset($state['sessions'][$id]);
        return ['finished'=>true,'underReview'=>true, 'name'=>$player['name'],
            'score'=>0,'correct'=>0,'wrong'=>0,'bestScore'=>0,'timeMode'=>$session['duration']];
    }
    if (quizSuspiciousSession($session)) {
        quizQuarantine($state,$pid,$session,'Подозрительно быстрая серия правильных ответов',false);
        unset($state['sessions'][$id]);
        return ['finished'=>true,'underReview'=>true, 'name'=>$player['name'],
            'score'=>$score,'correct'=>$correctCount,'wrong'=>$wrongCount,
            'bestScore'=>max(0,(int)($state['leaderboard'][$pid]['records'][$mode] ?? 0)),
            'timeMode'=>$session['duration']];
    }
    if (!isset($state['leaderboard'][$pid])) {
        $state['leaderboard'][$pid] = ['records' => [], 'games' => 0, 'lastDate' => ''];
    }
    $record =& $state['leaderboard'][$pid];
    $record['games']++;
    $record['lastDate'] = gmdate('d.m.Y');
    $record['records'][$mode] = max((int)($record['records'][$mode] ?? PHP_INT_MIN), $score);
    $result = ['finished' => true, 'name' => $player['name'], 'score' => $score,
        'correct' => $session['correct'], 'wrong' => $session['wrong'],
        'bestScore' => $record['records'][$mode], 'timeMode' => $session['duration']];
    // Keep the latest completed result briefly so a lost VPN response can be
    // recovered with the original session token without counting the game twice.
    $state['players'][$pid]['lastResult'] = [
        'session' => $id, 'expires' => time() + 600, 'result' => $result
    ];
    unset($state['sessions'][$id]);
    return $result;
}
function publicLeaderboard(array $state): array {
    $output = [];
    foreach ($state['leaderboard'] as $id => $entry) {
        if (!isset($state['players'][$id])) continue;
        if (quizActiveBan($state,(string)$id) !== null || isset($state['reviews'][$id])) continue;
        $validRecords=[];
        foreach (($entry['records'] ?? []) as $mode=>$score) {
            if (is_numeric($score) && quizScorePlausible((int)$mode,(int)$score)) $validRecords[$mode]=(int)$score;
        }
        if (!$validRecords) continue;
        $player = $state['players'][$id];
        $output[] = ['name' => $player['name'], 'avatar' => $player['avatar'],
            'records' => $validRecords, 'games' => $entry['games'], 'lastDate' => $entry['lastDate']];
    }
    return $output;
}

$action = $_GET['action'] ?? '';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method === 'GET') {
    if ($action === 'config') respond(quizLoadConfig());
    if ($action === 'leaderboard') {
        if (!quizLoadConfig()['leaderboardEnabled']) respond([]);
        respond(withState(static function (&$s) {
            rateCheck($s,'board',500,60);
            return publicLeaderboard($s);
        }));
    }
    if ($action === 'profile') respond(withState(static function (&$s) {
        $id = cookiePlayer($s);
        if ($id !== null) quizCheckBan($s,$id);
        return ['profile' => $id ? ['name' => $s['players'][$id]['name'], 'avatar' => $s['players'][$id]['avatar']] : null];
    }));
    fail(404, 'Действие не найдено');
}
if ($method !== 'POST') fail(405, 'Метод не поддерживается');
sameOrigin();
$input = body();
// Attempts to submit score-related fields are never accepted. Repeated attempts
// from the same authenticated player trigger a reversible 24h temporary ban.
$forbidden = ['score','bestScore','correct','wrong','points','records','leaderboard'];
if (array_intersect($forbidden,array_keys($input))) {
    withState(static function (&$s) {
        $pid=cookiePlayer($s);
        if ($pid !== null) quizFlagTamper($s,$pid);
        return [];
    });
    fail(403,'Баллы рассчитываются только сервером');
}
if ($action === 'register') {
    $name = trim((string)($input['name'] ?? ''));
    $avatar = (string)($input['avatar'] ?? '🌙');
    if (!preg_match('/\A[\p{L}\p{N} ._-]{1,15}\z/u', $name)) fail(422, 'Имя: 1–15 букв, цифр или символов . _ -');
    if (!in_array($avatar, AVATARS, true)) fail(422, 'Недопустимый аватар');
    $profile = withState(static function (&$s) use ($name, $avatar) {
        rateCheck($s, 'register', 200, 3600);
        $existingId = cookiePlayer($s);
        if ($existingId !== null) quizCheckBan($s,$existingId);
        foreach ($s['players'] as $id => $player) {
            if ($id !== $existingId && normalizeName($player['name']) === normalizeName($name)) fail(409, 'Это имя уже занято');
        }
        if ($existingId !== null) {
            $s['players'][$existingId]['name'] = $name;
            $s['players'][$existingId]['avatar'] = $avatar;
        } else {
            $existingId = bin2hex(random_bytes(12));
            $secret = bin2hex(random_bytes(32));
            $s['players'][$existingId] = ['name' => $name, 'avatar' => $avatar, 'secretHash' => hash('sha256', $secret)];
            makeCookie($existingId, $secret);
        }
        return ['name' => $name, 'avatar' => $avatar];
    });
    respond(['profile' => $profile]);
}
if ($action === 'start') {
    $settings = quizLoadConfig();
    if (!$settings['enabled']) fail(503, 'Новые игры временно приостановлены');
    $mode = $input['timeMode'] ?? null;
    if (!is_int($mode) || !in_array($mode, $settings['allowedModes'], true)) fail(422, 'Недопустимое время игры');
    $questions = questions();
    respond(withState(static function (&$s) use ($mode, $questions) {
        $pid = requirePlayer($s);
        rateCheck($s, 'start', 900, 3600);
        rateCheck($s, 'player-start-'.$pid, 50, 3600);
        quizCheckBan($s,$pid);
        // One active game per player, including other tabs.
        foreach ($s['sessions'] as $id => $session) if ($session['playerId'] === $pid) unset($s['sessions'][$id]);
        $id = bin2hex(random_bytes(16));
        $started = microtime(true);
        $session = ['playerId' => $pid, 'duration' => $mode, 'expires' => $started + $mode,
            'order' => shuffleIndices(count($questions)), 'index' => 0,
            'choices' => [], 'answered' => 0, 'score' => 0, 'correct' => 0, 'wrong' => 0,
            'nextAt' => $started, 'lastQuestionAt'=>$started, 'fastCorrect'=>0];
        $q = questionPayload($session, $questions);
        $s['sessions'][$id] = $session;
        return ['session' => $id, 'remainingMs' => (int)($mode * 1000), 'question' => $q];
    }));
}
if (in_array($action, ['answer', 'status', 'abandon'], true)) {
    $sessionId = $input['session'] ?? '';
    if (!is_string($sessionId) || !preg_match('/^[a-f0-9]{32}$/D', $sessionId)) fail(400, 'Недопустимая сессия');
    $questions = in_array($action, ['answer', 'status'], true) ? questions() : [];
    respond(withState(static function (&$s) use ($action, $sessionId, $input, $questions) {
        $pid = requirePlayer($s);
        quizCheckBan($s,$pid);
        if (!isset($s['sessions'][$sessionId]) || $s['sessions'][$sessionId]['playerId'] !== $pid) {
            $last = $s['players'][$pid]['lastResult'] ?? null;
            if ($action === 'status' && is_array($last)
                && ($last['session'] ?? '') === $sessionId
                && ($last['expires'] ?? 0) > time()
                && is_array($last['result'] ?? null)) return $last['result'];
            fail(404, 'Игровая сессия не найдена');
        }
        $sess =& $s['sessions'][$sessionId];
        if ($action === 'abandon') { unset($s['sessions'][$sessionId]); return ['abandoned' => true]; }
        $now = microtime(true);
        if ($now >= $sess['expires']) return finishGame($s, $sessionId);
        if ($action === 'status') {
            rateCheck($s,'status',600,60);
            // The current question and cursor are needed to recover after a
            // request was processed but the reply was lost during a VPN switch.
            $current = questionPayload($sess, $questions);
            return [
                'finished' => false,
                'remainingMs' => (int)max(0, ($sess['expires'] - $now) * 1000),
                'score' => (int)$sess['score'],
                'rightCount' => (int)$sess['correct'],
                'wrongCount' => (int)$sess['wrong'],
                'question' => $current
            ];
        }
        if (!isset($input['cursor']) || !is_int($input['cursor']) || $input['cursor'] !== $sess['answered']) fail(409, 'Ответ устарел');
        if ($now + 0.025 < $sess['nextAt']) fail(429, 'Ответы отправляются слишком быстро');
        $answer = $input['answer'] ?? null;
        if ($answer !== null && (!is_int($answer) || $answer < 0 || $answer > 3)) fail(422, 'Некорректный ответ');
        $question = $questions[$sess['order'][$sess['index']]];
        $correctIndex = array_search($question['correct'], $sess['choices'], true);
        $isCorrect = $answer !== null && $correctIndex === $answer;
        if ($answer !== null) {
            if ($isCorrect) {
                if ($now - (float)($sess['lastQuestionAt'] ?? 0) < 1.10) $sess['fastCorrect'] = (int)($sess['fastCorrect'] ?? 0) + 1;
                $sess['score']++; $sess['correct']++;
            }
            else { $sess['score']--; $sess['wrong']++; }
        } else { $sess['wrong']++; }
        $sess['answered']++;
        $sess['index']++;
        $sess['choices'] = [];
        $sess['nextAt'] = $now + 0.65;
        $sess['lastQuestionAt'] = $now;
        $next = questionPayload($sess, $questions);
        return ['finished' => false, 'correct' => $isCorrect, 'correctIndex' => $correctIndex,
            'score' => $sess['score'], 'rightCount' => $sess['correct'], 'wrongCount' => $sess['wrong'],
            'remainingMs' => (int)max(0, ($sess['expires'] - $now) * 1000), 'question' => $next];
    }));
}
fail(404, 'Действие не найдено');
