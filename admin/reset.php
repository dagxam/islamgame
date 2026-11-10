<?php
declare(strict_types=1);
// Password-protected admin reset, disabled until private config is created.
ini_set('display_errors', '0');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store, private');
header('X-Frame-Options: DENY');
header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
$secure = isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';
if (!$secure && !in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1', '::1'], true)) {
    http_response_code(403); exit('Для входа необходим HTTPS');
}
session_name('islamquiz_admin');
session_set_cookie_params(['lifetime' => 0, 'path' => '/admin/', 'secure' => $secure,
    'httponly' => true, 'samesite' => 'Strict']);
session_start();
if (!empty($_SESSION['admin']) && time() - (int)($_SESSION['admin_at'] ?? 0) > 3600) unset($_SESSION['admin']);
if (!empty($_SESSION['admin'])) $_SESSION['admin_at'] = time();
if (!isset($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(24));
$configFile = __DIR__ . '/../data/private/admin-config.php';
if (!is_file($configFile)) { http_response_code(503); exit('Администрирование не настроено. Сначала задайте пароль вне GitHub.'); }
$config = require $configFile;
if (!is_array($config) || empty($config['password_hash'])) { http_response_code(503); exit('Настройка администратора отсутствует.'); }
$error = ''; $success = ''; $justLoggedIn = false;
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST') {
    $origin = $_SERVER['HTTP_ORIGIN'] ?? $_SERVER['HTTP_REFERER'] ?? '';
    if ($origin === '' || strtolower((string)parse_url($origin, PHP_URL_HOST)) !== strtolower(explode(':', $_SERVER['HTTP_HOST'] ?? '')[0])) {
        http_response_code(403); exit('Недопустимый источник');
    }
    if (!hash_equals($_SESSION['csrf'], (string)($_POST['csrf'] ?? ''))) { http_response_code(403); exit('Некорректное подтверждение'); }
    if (isset($_POST['logout'])) { $_SESSION = []; session_destroy(); header('Location: reset.php'); exit; }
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
    header('Location: index.php', true, 303); exit;
}
function escapeHtml(string $value): string { return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'); }
?>
<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Администрирование — Ислам Квиз</title>
<style>body{margin:0;background:#0e1517;color:#f1efdf;font:16px system-ui;display:grid;place-items:center;min-height:100vh}main{max-width:460px;width:calc(100% - 44px);padding:25px;border:1px solid #a5824f;border-radius:16px;background:#171d1c}h1{font-size:24px;color:#edc784}p{line-height:1.55}input[type=password],input[type=text]{width:100%;box-sizing:border-box;padding:13px;background:#0d1514;color:white;border:1px solid #a5824f;border-radius:8px;margin:8px 0 16px}button{padding:12px 22px;background:#bb9561;color:#0e1517;font-weight:bold;border:0;border-radius:8px;cursor:pointer;margin-top:15px}label{display:block}.error{color:#ffa9a9}.success{color:#a5efb6}.warn{color:#ffc786}</style></head><body><main><h1>🔒 Панель администратора</h1><p>Ислам Квиз · управление игрой и рейтингом</p>
<?php if ($error !== ''): ?><p class="error"><?=escapeHtml($error)?></p><?php endif; ?>
<?php if ($success !== ''): ?><p class="success"><?=escapeHtml($success)?></p><?php endif; ?>
<?php if (!($_SESSION['admin'] ?? false)): ?>
<p>Доступ только администраторам. Для входа введите пароль, заданный в защищённом конфигурационном файле сервера.</p>
<form method="post"><input type="hidden" name="csrf" value="<?=escapeHtml($_SESSION['csrf'])?>"><label for="password">Пароль администратора</label><input type="password" id="password" name="password" autocomplete="current-password" required><button type="submit">Войти</button></form>
<?php else: ?>
<p style="display:flex;gap:9px;flex-wrap:wrap"><a href="index.php" style="color:#edc784;font-weight:bold;padding:12px;border:1px solid #a5824f;border-radius:10px;text-decoration:none">📊 Панель управления</a> <a href="questions.php" style="color:#edc784;padding:12px;border:1px solid #a5824f;border-radius:10px;text-decoration:none">📚 Вопросы</a> <a href="players.php" style="color:#edc784;padding:12px;border:1px solid #a5824f;border-radius:10px;text-decoration:none">🛡 Игроки</a></p>
<h2 style="font-size:1.15rem;color:#edc784;margin-top:25px">Обнуление рейтинга</h2>
<p class="warn">Будут удалены все рекорды и текущие игровые сессии. Вопросы и профили игроков останутся. Перед изменением автоматически создаются резервные копии.</p>
<form method="post"><input type="hidden" name="csrf" value="<?=escapeHtml($_SESSION['csrf'])?>"><label for="confirm">Введите: <strong>ОБНУЛИТЬ РЕЙТИНГ</strong></label><input type="text" id="confirm" name="confirm" autocomplete="off" required><label><input type="checkbox" name="agree" value="1" required> Понимаю, что все результаты игроков будут обнулены</label><button type="submit" name="reset" value="1">Обнулить рейтинг</button></form>
<form method="post"><input type="hidden" name="csrf" value="<?=escapeHtml($_SESSION['csrf'])?>"><button name="logout" value="1" type="submit">Выйти</button></form>
<?php endif; ?>
</main></body></html>
