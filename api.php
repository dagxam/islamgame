<?php
declare(strict_types=1);
require_once __DIR__ . '/server/game-config.php';
require_once __DIR__ . '/server/anti-cheat.php';
require_once __DIR__ . '/server/question-bank.php';
require_once __DIR__ . '/server/account-rules.php';
require_once __DIR__ . '/server/avatar-rules.php';

// Server-authoritative quiz API. Public clients cannot submit scores or edit rankings.
ini_set('display_errors', '0');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, private');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');

const STATE_DIR = __DIR__ . '/data/private';
const COOKIE_NAME = 'islamquiz_player_v2';
const STATE_GUARD = "<?php http_response_code(404); exit; ?>\n";

function fail(int $status, string $message): never {
    http_response_code($status);
    echo json_encode(['error' => $message], JSON_UNESCAPED_UNICODE);
    exit;
}
function answerCooldown(int $milliseconds): never {
    http_response_code(429);
    header('Retry-After: 1');
    echo json_encode([
        'error'=>'Ответы отправляются слишком быстро',
        'retryAfterMs'=>max(0,min(900,$milliseconds))
    ],JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR);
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
    try { $obj = json_decode($raw, false, 32, JSON_THROW_ON_ERROR); }
    catch (Throwable $e) { fail(400, 'Некорректный JSON'); }
    if (!($obj instanceof stdClass)) fail(400, 'Ожидается объект JSON');
    return (array)$obj;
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
/** Read-only profile lookups share the state lock; they no longer rewrite all scores. */
function readState(callable $fn): mixed {
    storageReady();
    $lock=@fopen(STATE_DIR.'/state.lock','c');
    if (!$lock || !flock($lock,LOCK_SH)) fail(503,'Хранилище занято');
    try {
        $state=['players'=>[],'leaderboard'=>[],'sessions'=>[],'rate'=>[],
            'bans'=>[],'violations'=>[],'reviews'=>[]];
        $path=STATE_DIR.'/state.php';
        if (is_file($path)) {
            $raw=file_get_contents($path);
            if (!is_string($raw) || !str_starts_with($raw,STATE_GUARD))
                throw new RuntimeException('Повреждено хранилище');
            $decoded=json_decode(substr($raw,strlen(STATE_GUARD)),true,128,JSON_THROW_ON_ERROR);
            if (!is_array($decoded) ||
                !isset($decoded['players'],$decoded['leaderboard'],$decoded['sessions'],$decoded['rate']))
                throw new RuntimeException('Некорректное состояние');
            $state=$decoded;
        }
        quizModerationInit($state);
        return $fn($state);
    } catch (Throwable $e) {
        error_log('Quiz read state failure: '.$e->getMessage());
        fail(503,'Ошибка чтения хранилища');
    } finally {
        flock($lock,LOCK_UN);fclose($lock);
    }
}
function cookiePlayer(array $state): ?string {
    $value = $_COOKIE[COOKIE_NAME] ?? '';
    if (!is_string($value) || !preg_match('/^([a-f0-9]{24})\.([a-f0-9]{64})$/D', $value, $m)) return null;
    $id = $m[1];
    if (!isset($state['players'][$id]) || !is_array($state['players'][$id])) return null;
    $digest = hash('sha256', $m[2]);
    $legacy = $state['players'][$id]['secretHash'] ?? null;
    if (is_string($legacy) && hash_equals($legacy, $digest)) return $id;
    $devices = $state['players'][$id]['devices'] ?? [];
    return is_array($devices) && isset($devices[$digest]) ? $id : null;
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
function validUsername(string $username): bool { return quizValidUsername($username); }
function validPassword(string $password): bool { return quizValidPlayerPassword($password); }
function issueDeviceCookie(array &$player, string $pid): void {
    $secret = bin2hex(random_bytes(32));
    $digest = hash('sha256', $secret);
    $devices = $player['devices'] ?? [];
    if (!is_array($devices)) $devices = [];
    $devices[$digest] = time();
    arsort($devices, SORT_NUMERIC);
    $player['devices'] = array_slice($devices, 0, 8, true);
    makeCookie($pid, $secret);
}
function revokeDeviceCookie(array &$player): void {
    $value = $_COOKIE[COOKIE_NAME] ?? '';
    if (!is_string($value) || !preg_match('/^[a-f0-9]{24}\\.([a-f0-9]{64})$/D',$value,$m)) return;
    $digest = hash('sha256',$m[1]);
    if (isset($player['devices'][$digest])) unset($player['devices'][$digest]);
    if (is_string($player['secretHash'] ?? null) && hash_equals($player['secretHash'],$digest)) {
        $player['secretHash'] = null;
    }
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
function rateCheckGlobal(array &$state, string $kind, int $limit, int $period): void {
    // Unlike rateCheck(), this limit follows the account across IP addresses.
    // It mitigates distributed password spraying without trusting proxy headers.
    $key = hash('sha256', 'global:' . $kind);
    $now = time();
    $hits = array_values(array_filter($state['rate'][$key] ?? [],
        static fn($t) => is_numeric($t) && (int)$t > $now-$period));
    if (count($hits) >= $limit) fail(429, 'Слишком много попыток входа. Повторите позже.');
    $hits[]=$now;
    $state['rate'][$key]=$hits;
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
    $displayName = $player['username'] ?? $player['name'];
    $answersCount = (int)($session['answered'] ?? -1);
    $correctCount = (int)($session['correct'] ?? -1);
    $wrongCount = (int)($session['wrong'] ?? -1);
    $integrity = is_int($score) && $answersCount >= 0 && $correctCount >= 0
        && $wrongCount >= 0 && $answersCount === $correctCount + $wrongCount
        && $score === $correctCount
        && quizScorePlausible((int)$session['duration'], $score);
    if (!$integrity) {
        quizQuarantine($state,$pid,$session,'Невозможное значение счёта или нарушение целостности сессии',true);
        unset($state['sessions'][$id]);
        return ['finished'=>true,'underReview'=>true, 'name'=>$displayName,
            'score'=>0,'correct'=>0,'wrong'=>0,'bestScore'=>0,'timeMode'=>$session['duration']];
    }
    if (quizSuspiciousSession($session)) {
        quizQuarantine($state,$pid,$session,'Подозрительно быстрая серия правильных ответов',false);
        unset($state['sessions'][$id]);
        return ['finished'=>true,'underReview'=>true, 'name'=>$displayName,
            'score'=>$score,'correct'=>$correctCount,'wrong'=>$wrongCount,
            'bestScore'=>max(0,(int)($state['leaderboard'][$pid]['records'][$mode] ?? 0)),
            'timeMode'=>$session['duration']];
    }
    // Guests may finish a round, but only password-linked accounts are ranked.
    if (!isset($state['players'][$pid]['passwordHash'])) {
        $result = ['finished'=>true, 'name'=>$displayName, 'score'=>$score,
            'correct'=>$correctCount, 'wrong'=>$wrongCount,
            'bestScore'=>0, 'timeMode'=>$session['duration'], 'guest'=>true];
        $state['players'][$pid]['lastResult'] = [
            'session'=>$id, 'expires'=>time()+600, 'result'=>$result
        ];
        unset($state['sessions'][$id]);
        return $result;
    }
    if (!isset($state['leaderboard'][$pid])) {
        $state['leaderboard'][$pid] = ['records' => [], 'games' => 0, 'lastDate' => ''];
    }
    $record =& $state['leaderboard'][$pid];
    $record['games']++;
    $record['lastDate'] = gmdate('d.m.Y');
    // Historical leaderboards used +1 / -1. Their totals cannot be
    // converted without each individual answer, so archive them per mode
    // rather than incorrectly mixing old and new scoring rules.
    if ((int)($record['scoreRules'][$mode] ?? 1) !== 2) {
        if (array_key_exists($mode, $record['records'] ?? [])) {
            $record['legacyRecords'][$mode] = $record['records'][$mode];
        }
        $record['records'][$mode] = $score;
        $record['scoreRules'][$mode] = 2;
    } else {
        $record['records'][$mode] = max((int)($record['records'][$mode] ?? 0), $score);
    }
    $result = ['finished' => true, 'name' => $displayName, 'score' => $score,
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
        if (!isset($state['players'][$id]['passwordHash'])) continue;
        if (quizActiveBan($state,(string)$id) !== null || isset($state['reviews'][$id])) continue;
        $validRecords=[]; $legacyModes=[];
        foreach (($entry['records'] ?? []) as $mode=>$score) {
            if (is_numeric($score) && quizScorePlausible((int)$mode,(int)$score)) {
                $validRecords[$mode]=(int)$score;
                if ((int)($entry['scoreRules'][$mode] ?? 1) !== 2) $legacyModes[]=(int)$mode;
            }
        }
        if (!$validRecords) continue;
        $player = $state['players'][$id];
        $output[] = ['name' => $player['name'], 'username' => $player['username'] ?? null, 'avatar' => $player['avatar'],
            'records' => $validRecords, 'legacyModes'=>$legacyModes,
            'games' => $entry['games'], 'lastDate' => $entry['lastDate']];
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
            rateCheck($s,'board',120,60);
            return publicLeaderboard($s);
        }));
    }
    if ($action === 'profile') respond(readState(static function (array $s) {
        $id = cookiePlayer($s);
        if ($id !== null) quizCheckBan($s,$id);
        return ['profile' => $id ? [
            'name' => $s['players'][$id]['name'],
            'avatar' => $s['players'][$id]['avatar'],
            'username' => $s['players'][$id]['username'] ?? null,
            'linked' => isset($s['players'][$id]['passwordHash'])
        ] : null];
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
// Account binding preserves the existing anonymous player ID and all records.
// No ranking or score is transferred by the client.
if ($action === 'account_profile') {
    $name=trim((string)($input['name']??''));
    $avatar=(string)($input['avatar']??'🌙');
    if (!preg_match('/\A[\p{L}\p{N} ._-]{1,15}\z/u',$name))
        fail(422,'Имя: 1–15 букв, цифр или символов . _ -');
    if (!quizValidAvatar($avatar)) fail(422,'Недопустимый значок');
    $profile=withState(static function (&$state) use($name,$avatar) {
        $id=requirePlayer($state);
        quizCheckBan($state,$id);
        rateCheck($state,'profile-'.$id,40,3600);
        foreach($state['players'] as $otherId=>$p) {
            if($otherId!==$id && normalizeName((string)$p['name'])===normalizeName($name))
                fail(409,'Это имя уже занято');
        }
        $state['players'][$id]['name']=$name;
        $state['players'][$id]['avatar']=$avatar;
        return ['name'=>$name,'avatar'=>$avatar,
            'linked'=>isset($state['players'][$id]['passwordHash']),
            'username'=>$state['players'][$id]['username']??null];
    });
    respond(['profile'=>$profile]);
}
if ($action === 'account_link') {
    $username = strtolower(trim((string)($input['username'] ?? '')));
    $password = $input['password'] ?? null;
    if (!validUsername($username)) fail(422,'Логин: 4–20 латинских букв, цифр или _, начиная с буквы');
    if (!is_string($password) || !validPassword($password)) fail(422,'Пароль: минимум 6 символов, максимум 72 байта');
    if (quizReservedUsername($username)) fail(409,'Этот логин зарезервирован, выберите другой');
    $out = withState(static function (&$s) use ($username,$password) {
        $id = requirePlayer($s);
        quizCheckBan($s,$id);
        rateCheck($s,'bind-'.$id,6,3600);
        if (isset($s['players'][$id]['passwordHash'])) return ['status'=>'linked'];
        if (quizUsernameConflict($s,$username,$id)) return ['status'=>'occupied'];
        $s['players'][$id]['username'] = $username;
        $s['players'][$id]['passwordHash'] = password_hash($password,PASSWORD_DEFAULT);
        return ['status'=>'ok','profile'=>[
            'name'=>$s['players'][$id]['name'],'avatar'=>$s['players'][$id]['avatar'],
            'username'=>$username,'linked'=>true
        ]];
    });
    if ($out['status'] === 'linked') fail(409,'Этот профиль уже привязан к аккаунту');
    if ($out['status'] === 'occupied') fail(409,'Такой или похожий логин уже занят');
    respond($out);
}
if ($action === 'account_login') {
    $username = strtolower(trim((string)($input['username'] ?? '')));
    $password = $input['password'] ?? null;
    if (!validUsername($username) || !is_string($password) ||
        strlen($password) > 256) fail(401,'Неверный логин или пароль');
    $out = withState(static function (&$s) use ($username,$password) {
        // Both dimensions limit credential stuffing, even behind rotating proxies.
        rateCheck($s,'login-ip',25,900);
        rateCheck($s,'login-user-'.$username,12,900);
        rateCheckGlobal($s,'login-account-'.$username,20,900);
        $foundId = null;
        $storedHash = null;
        foreach ($s['players'] as $id=>$player) {
            if (($player['username'] ?? null) === $username &&
                is_string($player['passwordHash'] ?? null)) {
                $foundId = $id;
                $storedHash = $player['passwordHash'];
                break;
            }
        }
        // Make unknown user names also require a real password verification.
        $valid = password_verify($password, $storedHash ??
            '$2y$12$kZi4pnP7PLWozbuYkNHdUeBV7pvpeH1jkf7UCItXwDwIi5mRKXaN2');
        if (!$valid || $foundId === null) return ['status'=>'invalid'];
        if (quizActiveBan($s,$foundId)) return ['status'=>'banned'];
        issueDeviceCookie($s['players'][$foundId],$foundId);
        return ['status'=>'ok','profile'=>[
            'name'=>$s['players'][$foundId]['name'],
            'avatar'=>$s['players'][$foundId]['avatar'],
            'username'=>$s['players'][$foundId]['username'],
            'linked'=>true
        ]];
    });
    if ($out['status'] === 'invalid') fail(401,'Неверный логин или пароль');
    if ($out['status'] === 'banned') fail(403,'Профиль временно заблокирован');
    respond($out);
}
if ($action === 'account_logout') {
    $out = withState(static function (&$s) {
        $id = cookiePlayer($s);
        if ($id === null) return ['ok'=>true];
        if (!isset($s['players'][$id]['passwordHash'])) return ['status'=>'guest'];
        revokeDeviceCookie($s['players'][$id]);
        return ['ok'=>true];
    });
    if (($out['status'] ?? '') === 'guest') fail(409,'Сначала привяжите аккаунт, иначе не сможете восстановить профиль');
    setcookie(COOKIE_NAME,'',['expires'=>time()-3600,'path'=>'/',
        'secure'=>!in_array(strtolower(explode(':',$_SERVER['HTTP_HOST'] ?? '')[0]),
                           ['localhost','127.0.0.1'],true),
        'httponly'=>true,'samesite'=>'Strict']);
    respond(['ok'=>true]);
}
if ($action === 'register' || $action === 'register_account') {
    $linked = $action === 'register_account';
    $username = strtolower(trim((string)($input['username'] ?? '')));
    // Older clients may still send a separate nickname/avatar. The new form sends
    // only login and password; keep legacy internal nicknames bounded and unique.
    $autoName = $linked && !array_key_exists('name', $input);
    $avatarChosen = $linked && array_key_exists('avatar', $input);
    $name = $autoName ? substr($username,0,15) : trim((string)($input['name'] ?? ''));
    $avatar = (string)($input['avatar'] ?? '🌙');
    if (!$autoName && !preg_match('/\A[\p{L}\p{N} ._-]{1,15}\z/u', $name)) fail(422, 'Имя: 1–15 букв, цифр или символов . _ -');
    if (!quizValidAvatar($avatar)) fail(422, 'Недопустимый аватар');
    $password = $input['password'] ?? null;
    if ($linked && !validUsername($username)) fail(422,'Логин: 4–20 латинских букв, цифр или _');
    if ($linked && (!is_string($password) || !validPassword($password)))
        fail(422,'Пароль: минимум 6 символов, максимум 72 байта');
    if ($linked && quizReservedUsername($username)) fail(409,'Этот логин зарезервирован, выберите другой');
    $profile = withState(static function (&$s) use ($name, $avatar, $linked, $username, $password, $autoName, $avatarChosen) {
        rateCheck($s, 'register', 60, 3600);
        $existingId = cookiePlayer($s);
        if ($existingId !== null) quizCheckBan($s,$existingId);
        if ($existingId !== null && isset($s['players'][$existingId]['passwordHash']))
            fail(409,'Вы уже вошли в аккаунт. Используйте настройки профиля.');
        if ($linked && quizUsernameConflict($s,$username,$existingId))
            fail(409,'Такой или похожий логин уже занят');
        $nameTaken = static function (string $candidate) use (&$s,$existingId): bool {
            foreach ($s['players'] as $id => $player) {
                if ($id !== $existingId && normalizeName($player['name']) === normalizeName($candidate)) return true;
            }
            return false;
        };
        if ($autoName) {
            if ($existingId !== null) {
                // Preserve the guest's ID, internal name and avatar when upgrading.
                $name = $s['players'][$existingId]['name'];
                if (!$avatarChosen) $avatar = $s['players'][$existingId]['avatar'];
            } else {
                // A legacy nickname may equal an available login. Do not block a
                // valid login on that unrelated namespace. Generate a private alias.
                while ($nameTaken($name)) $name = substr($username,0,6).'_'.bin2hex(random_bytes(4));
            }
        } elseif ($nameTaken($name)) fail(409, 'Это имя уже занято');
        if ($existingId !== null) {
            $s['players'][$existingId]['name'] = $name;
            $s['players'][$existingId]['avatar'] = $avatar;
        } else {
            $existingId = bin2hex(random_bytes(12));
            $secret = bin2hex(random_bytes(32));
            $s['players'][$existingId] = ['name' => $name, 'avatar' => $avatar, 'secretHash' => hash('sha256', $secret)];
            makeCookie($existingId, $secret);
        }
        if ($linked) {
            $s['players'][$existingId]['username'] = $username;
            $s['players'][$existingId]['passwordHash'] = password_hash($password, PASSWORD_DEFAULT);
        }
        return ['name'=>$name, 'avatar'=>$avatar, 'linked'=>$linked,
            'username'=>$linked ? $username : null];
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
        if ($now + 0.025 < $sess['nextAt'])
            answerCooldown((int)ceil(max(0,$sess['nextAt']-$now-0.025)*1000));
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
            else { $sess['wrong']++; }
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
