<?php
declare(strict_types=1);
// Password-protected admin reset, disabled until private config is created.
require_once __DIR__ . '/credentials.php';
ini_set('display_errors', '0');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store, private');
header('X-Frame-Options: DENY');
header('Referrer-Policy: same-origin');
header("Content-Security-Policy: default-src 'none'; script-src 'self'; font-src 'self' data:; style-src 'self'; img-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
$secure = isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';
if (!$secure && !in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1', '::1'], true)) {
    http_response_code(403); exit('Для входа необходим HTTPS');
}
session_name('islamquiz_admin');
session_set_cookie_params(['lifetime' => 0, 'path' => '/admin/', 'secure' => $secure,
    'httponly' => true, 'samesite' => 'Strict']);
session_start();
$config = adminReadConfig();
if (!adminSessionValid($config)) unset($_SESSION['admin'], $_SESSION['admin_tag'], $_SESSION['admin_at']);
if (!empty($_SESSION['admin'])) $_SESSION['admin_at'] = time();
if (!isset($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(24));
$error = ''; $success = ''; $justLoggedIn = false;
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST') {
    $origin = $_SERVER['HTTP_ORIGIN'] ?? $_SERVER['HTTP_REFERER'] ?? '';
    if ($origin === '' || strtolower((string)parse_url($origin, PHP_URL_HOST)) !== strtolower(explode(':', $_SERVER['HTTP_HOST'] ?? '')[0])) {
        http_response_code(403); exit('Недопустимый источник');
    }
    if (!hash_equals($_SESSION['csrf'], (string)($_POST['csrf'] ?? ''))) { http_response_code(403); exit('Сессия формы устарела. Вернитесь назад, обновите страницу и повторите действие.'); }
    if (isset($_POST['logout'])) { adminEndSession(); header('Location: reset.php', true, 303); exit; }
    if (!($_SESSION['admin'] ?? false)) {
        // Per-IP login throttling persists independently of the PHP session cookie.
        $attemptFile = __DIR__ . '/../data/private/admin-attempts.php';
        $guard = "<?php http_response_code(404); exit; ?>\n";
        $limitLock = fopen(__DIR__ . '/../data/private/admin-attempts.lock', 'c');
        if (!$limitLock || !flock($limitLock, LOCK_EX)) { http_response_code(503); exit('Хранилище недоступно'); }
        try {
            $entries = [];
            if (is_file($attemptFile)) {
                $raw = file_get_contents($attemptFile);
                if (!is_string($raw) || !str_starts_with($raw, $guard)) throw new RuntimeException('Invalid attempts file');
                $entries = json_decode(substr($raw, strlen($guard)), true, 32, JSON_THROW_ON_ERROR);
            }
            $key = hash('sha256', $_SERVER['REMOTE_ADDR'] ?? 'unknown');
            $now = time();
            $attempts = array_values(array_filter($entries[$key] ?? [], static fn($v) => $v > $now - 900));
            if (count($attempts) >= 5) { http_response_code(429); $error = 'Слишком много попыток. Повторите позже.'; }
            elseif (!password_verify((string)($_POST['password'] ?? ''), $config['password_hash'])) {
                $attempts[] = $now; $entries[$key] = $attempts;
                $error = 'Неверный пароль';
            } else {
                unset($entries[$key]);
                session_regenerate_id(true);
                $_SESSION['admin'] = true;
                $_SESSION['admin_tag'] = adminCredentialTag($config);
                $_SESSION['csrf'] = bin2hex(random_bytes(24));
                $_SESSION['admin_at'] = time();
                $justLoggedIn = true;
            }
            $new = $guard . json_encode($entries, JSON_THROW_ON_ERROR);
            $temp = tempnam(dirname($attemptFile), 'attempt_');
            if ($temp === false || file_put_contents($temp, $new) !== strlen($new)) throw new RuntimeException('Could not save attempts');
            chmod($temp, 0600);
            if (!rename($temp, $attemptFile)) throw new RuntimeException('Could not save attempts');
        } catch (Throwable $e) { http_response_code(503); $error = 'Ошибка проверки доступа'; }
        finally { flock($limitLock, LOCK_UN); fclose($limitLock); }
    } elseif (isset($_POST['reset'])) {
        if (($_POST['confirm'] ?? '') !== 'ОБНУЛИТЬ РЕЙТИНГ' || !isset($_POST['agree'])) {
            $error = 'Введите подтверждение и установите флажок';
        } else {
            try {
                require_once __DIR__ . '/../server/reset-lib.php';
                $result = resetGameRankings();
                $success = 'Рейтинг обнулён. Сохранено резервных копий: ' . count($result['backupFiles']);
                // One-use CSRF token prevents accidental resubmission.
                $_SESSION['csrf'] = bin2hex(random_bytes(24));
            } catch (Throwable $e) { error_log('Admin reset failed: ' . $e->getMessage()); $error = 'Ошибка сброса: проверьте права записи и журналы сервера'; }
        }
    }
}
if ($justLoggedIn && ($_SESSION['admin'] ?? false)) {
    header('Location: '.(($_GET['owner']??'')==='1'?'owner.php':'index.php'),true,303); exit;
}
function escapeHtml(string $value): string { return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'); }
?>
<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Администрирование — Ислам Квиз</title><meta name="theme-color" content="#0b2b23"><script src="admin-ui.js?v=20261224"></script><link rel="stylesheet" href="admin.css?v=20261224"></head>
<?php if (empty($_SESSION['admin'])): ?>
<body class="login-body"><main class="login-card"><button class="admin-theme-toggle login-theme" type="button" aria-label="Сменить тему" hidden>☀</button><img class="login-logo" src="../assets/images/apple-touch-icon.png" alt="Ислам Квиз" width="88" height="88"><p class="eyebrow">Ислам Квиз · управление</p><h1>Вход в админку</h1><p class="muted">Введите отдельный пароль администратора.</p>
<?php if (isset($_GET['password_changed'])): ?><p class="alert success" role="status">Войдите с действующим паролем администратора.</p><?php endif; ?>
<?php if ($error !== ''): ?><p class="alert error" role="alert"><?=escapeHtml($error)?></p><?php endif; ?>
<form method="post"><input type="hidden" name="csrf" value="<?=escapeHtml($_SESSION['csrf'])?>"><label for="password">Пароль администратора</label><input type="password" id="password" name="password" autocomplete="current-password" required><button type="submit">Войти</button></form><a class="admin-back" href="../index.html">← Вернуться в игру</a></main></body>
<?php else: ?>
<body><div class="shell"><?php require __DIR__.'/navigation.php'; ?><main class="content"><header class="top"><div><p class="eyebrow">Управление результатами</p><h1>Обнуление рейтинга</h1></div></header>
<?php if ($error !== ''): ?><p class="alert error" role="alert"><?=escapeHtml($error)?></p><?php endif; ?>
<?php if ($success !== ''): ?><p class="alert success" role="status"><?=escapeHtml($success)?></p><?php endif; ?>
<section class="panel admin-danger-zone"><h2>Необратимое действие</h2><p class="muted">Будут обнулены рекорды и отменены текущие игровые сессии. Профили и вопросы сохранятся. Перед операцией создаются резервные копии.</p><form method="post"><input type="hidden" name="csrf" value="<?=escapeHtml($_SESSION['csrf'])?>"><label for="confirm">Введите: <strong>ОБНУЛИТЬ РЕЙТИНГ</strong></label><input type="text" id="confirm" name="confirm" autocomplete="off" required><label class="radio"><input type="checkbox" name="agree" value="1" required> Понимаю, что все результаты будут обнулены</label><button class="danger" type="submit" name="reset" value="1">Обнулить рейтинг</button></form></section></main></div></body>
<?php endif; ?></html>
