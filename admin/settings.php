<?php
declare(strict_types=1);
require __DIR__ . '/auth.php';
require_once __DIR__ . '/../server/game-config.php';
$error = ''; $success = '';
try { $config = quizLoadConfig(); }
catch (Throwable $e) { http_response_code(503); exit('Не удалось прочитать настройки игры'); }
adminVerifyPost();
if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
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
        $success = 'Настройки сохранены. Изменения применены на сервере';
    } catch (InvalidArgumentException $e) { $error = $e->getMessage(); }
    catch (Throwable $e) { error_log('Quiz settings save: ' . $e->getMessage()); $error = 'Ошибка сохранения настроек'; }
}
?>
<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Настройки — Ислам Квиз</title><meta name="theme-color" content="#0b2b23"><script src="admin-ui.js?v=20261224"></script><link rel="stylesheet" href="admin.css?v=20261224"></head>
<body><div class="shell"><?php require __DIR__.'/navigation.php'; ?>
<main class="content"><header class="top"><div><p class="eyebrow">Параметры платформы</p><h1>Настройки игры</h1>
<p class="muted">Настройки сохраняются на сервере. Игроки увидят обновления на главном экране и в настройках в течение 15 секунд. Начатые раунды не прерываются.</p></div><span class="chip">⚙ Управление</span></header>
<?php if($error!==''):?><p class="alert error" role="alert"><?=adminEscape($error)?></p><?php endif;?>
<?php if($success!==''):?><p class="alert success" role="status"><?=adminEscape($success)?></p><?php endif;?>
<section class="panel"><h2>Основные параметры</h2>
<form method="post"><input type="hidden" name="csrf" value="<?=adminEscape($_SESSION['csrf'])?>">
<label for="title">Название игры</label><input type="text" id="title" name="title" maxlength="60" required value="<?=adminEscape((string)$config['title'])?>">
<label for="notice">Объявление игрокам</label><textarea id="notice" name="notice" rows="3" maxlength="180" placeholder="Необязательно"><?=adminEscape((string)$config['notice'])?></textarea>
<div class="toggles">
<label class="radio"><input type="checkbox" name="enabled" value="1" <?=!empty($config['enabled'])?'checked':''?>> Разрешить запуск новых игр</label>
<label class="radio"><input type="checkbox" name="leaderboardEnabled" value="1" <?=!empty($config['leaderboardEnabled'])?'checked':''?>> Показывать зал славы</label>
</div><h2>Доступное время</h2><div class="toggles">
<?php foreach ([60=>'1 минута',120=>'2 минуты',180=>'3 минуты'] as $seconds=>$label): ?>
<label class="radio"><input type="checkbox" name="allowedModes[]" value="<?=$seconds?>" <?=in_array($seconds,$config['allowedModes'],true)?'checked':''?>> <?=adminEscape($label)?></label>
<?php endforeach; ?>
</div><p class="muted">Хотя бы один режим должен быть доступен. Действующие раунды не прерываются.</p>
<button type="submit">Сохранить изменения</button>
</form></section><section class="panel"><h2>Безопасность</h2><p class="muted">Измените отдельный пароль администратора.</p><a class="action" href="password.php">Сменить пароль</a></section></main></div></body></html>