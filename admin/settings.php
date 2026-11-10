<?php
declare(strict_types=1);
ini_set('display_errors', '0');
header('Cache-Control: no-store, private');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
$secure = !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';
if (!$secure && !in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1', '::1'], true)) {
    http_response_code(403); exit('Требуется HTTPS');
}
session_name('islamquiz_admin');
session_set_cookie_params(['lifetime'=>0, 'path'=>'/admin/', 'secure'=>$secure,
    'httponly'=>true, 'samesite'=>'Strict']);
session_start();
if (empty($_SESSION['admin']) || time() - (int)($_SESSION['admin_at'] ?? 0) > 3600) {
    unset($_SESSION['admin']);
    header('Location: reset.php'); exit;
}
$_SESSION['admin_at'] = time();
if (!isset($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(24));
require_once __DIR__ . '/../server/game-config.php';
$error = ''; $success = '';
try { $config = quizLoadConfig(); }
catch (Throwable $e) { http_response_code(503); exit('Не удалось прочитать настройки игры'); }
if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
    $origin = $_SERVER['HTTP_ORIGIN'] ?? $_SERVER['HTTP_REFERER'] ?? '';
    $host = strtolower(explode(':', $_SERVER['HTTP_HOST'] ?? '')[0]);
    if ($origin === '' || strtolower((string)parse_url($origin, PHP_URL_HOST)) !== $host) {
        http_response_code(403); exit('Недопустимый источник');
    }
    if (!hash_equals($_SESSION['csrf'], (string)($_POST['csrf'] ?? ''))) {
        http_response_code(403); exit('Неверный токен подтверждения');
    }
    try {
        quizSaveConfig([
            'title' => $_POST['title'] ?? '',
            'notice' => $_POST['notice'] ?? '',
            'enabled' => isset($_POST['enabled']),
            'leaderboardEnabled' => isset($_POST['leaderboardEnabled']),
            'allowedModes' => $_POST['allowedModes'] ?? []
        ]);
        $_SESSION['csrf'] = bin2hex(random_bytes(24));
        $config = quizLoadConfig();
        $success = 'Настройки сохранены на сервере';
    } catch (InvalidArgumentException $e) { $error = $e->getMessage(); }
    catch (Throwable $e) { error_log('Quiz settings save: ' . $e->getMessage()); $error = 'Ошибка сохранения настроек'; }
}
function e(string $s): string { return htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'); }
?>
<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Настройки игры — Администратор</title>
<style>
:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;padding:clamp(14px,4vw,36px);background:#070b0a;color:#f2e7d7;font:16px/1.5 system-ui,sans-serif}main{max-width:740px;margin:auto}header{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}h1{font:700 clamp(1.5rem,5vw,2rem) Georgia,serif;color:#e8aa74}a{color:#e8aa74}section{padding:clamp(16px,4vw,28px);border:1px solid #845a3d;background:#111c19;border-radius:18px;margin-top:20px;box-shadow:0 12px 35px #0005}label{display:block;font-weight:600;margin:12px 0 7px}input[type=text],textarea{width:100%;min-height:44px;background:#08120f;border:1px solid #8d6649;border-radius:10px;color:#fff;padding:12px;font:inherit}textarea{resize:vertical;min-height:78px}.check{display:flex;gap:10px;align-items:center;margin:14px 0;font-weight:400}.check input{width:20px;height:20px;accent-color:#cb905e}fieldset{border:1px solid #6d5944;border-radius:12px;margin-top:18px}legend{padding:0 8px;color:#e8aa74}button{background:#d8a06a;color:#0b100e;border:0;border-radius:10px;padding:14px 20px;cursor:pointer;min-height:44px;font:700 1rem system-ui}.error{color:#ffb8b8}.success{color:#a8efbd}.muted{color:#bfb6a7}nav{display:flex;gap:18px;flex-wrap:wrap}button:focus-visible,a:focus-visible,input:focus-visible,textarea:focus-visible{outline:2px solid #ffc990;outline-offset:3px}
</style></head><body><main>
<header><div><h1>Настройки игры</h1><p class="muted">Ислам Квиз · управление на сервере</p></div><nav><a href="reset.php">Управление рейтингом</a><a href="../index.html">К игре</a></nav></header>
<?php if($error!==''): ?><p role="alert" class="error"><?=e($error)?></p><?php endif; ?>
<?php if($success!==''): ?><p role="status" class="success"><?=e($success)?></p><?php endif; ?>
<section><form method="post"><input type="hidden" name="csrf" value="<?=e($_SESSION['csrf'])?>">
<label for="title">Название игры</label><input type="text" id="title" name="title" required maxlength="60" value="<?=e((string)$config['title'])?>">
<label for="notice">Объявление для игроков</label><textarea id="notice" name="notice" maxlength="180" placeholder="Необязательно"><?=e((string)$config['notice'])?></textarea>
<label class="check"><input type="checkbox" name="enabled" value="1" <?=!empty($config['enabled'])?'checked':''?>>Разрешить запуск новых игр</label>
<label class="check"><input type="checkbox" name="leaderboardEnabled" value="1" <?=!empty($config['leaderboardEnabled'])?'checked':''?>>Показывать зал славы</label>
<fieldset><legend>Разрешённые режимы</legend>
<?php foreach ([60=>'1 минута',120=>'2 минуты',180=>'3 минуты'] as $seconds=>$label): ?>
<label class="check"><input type="checkbox" name="allowedModes[]" value="<?=$seconds?>" <?=in_array($seconds,$config['allowedModes'],true)?'checked':''?>><?=e($label)?></label>
<?php endforeach; ?>
</fieldset><p class="muted">Изменения применяются для новых игровых сессий. Уже запущенные раунды могут завершиться.</p>
<button type="submit">Сохранить настройки</button></form></section>
</main></body></html>
