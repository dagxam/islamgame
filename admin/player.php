<?php
declare(strict_types=1);
require __DIR__.'/auth.php';
require_once __DIR__.'/player-store.php';
$id=(string)($_POST['player']??$_GET['id']??'');
if (!preg_match('/\A[a-f0-9]{24}\z/D',$id)) {http_response_code(400);exit('Некорректный ID');}
$error='';$success='';
adminVerifyPost();
if(($_SERVER['REQUEST_METHOD']??'')==='POST') {
    try {
        $action=(string)($_POST['action']??'');
        $success=playerStoreMutate($id,$action,$_POST);
        $_SESSION['csrf']=bin2hex(random_bytes(24));
        if($action==='delete') {
            header('Location: players.php?deleted=1',true,303);exit;
        }
    }catch(InvalidArgumentException $e) {$error=$e->getMessage();}
    catch(Throwable $e) {error_log('Admin player editor '.$e->getMessage());$error='Сохранение не удалось. Проверьте журнал сервера.';}
}
try { $state=playerStoreLocked(static fn(array $data)=>$data); }
catch(Throwable $e) {http_response_code(503);exit('База временно недоступна');}
if(!isset($state['players'][$id])) {http_response_code(404);exit('Игрок не найден');}
$p=$state['players'][$id];
$linked=isset($p['passwordHash']);
$entry=$state['leaderboard'][$id]??['records'=>[],'games'=>0];
$ban=quizActiveBan($state,$id);$review=$state['reviews'][$id]??null;
?>
<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title><?=adminEscape((string)$p['name'])?> — Управление игроком</title><meta name="theme-color" content="#0b2b23"><script src="admin-ui.js?v=20261224"></script><link rel="stylesheet" href="admin.css?v=20261224"></head><body>
<div class="shell"><?php require __DIR__.'/navigation.php'; ?>
<main class="content">
<a class="admin-back" href="players.php">← Все игроки</a>
<header class="top"><div><p class="eyebrow">Карточка игрока</p>
<h1><?=quizAdminAvatar((string)$p['avatar'])?> <?=adminEscape((string)$p['name'])?></h1>
<p class="muted">ID: <?=adminEscape($id)?> · <?=$linked?'Аккаунт':'Гостевой профиль'?></p></div>
<span class="chip"><?=($ban?'Заблокирован':($review?'На проверке':'Активен'))?></span></header>
<?php if($error):?><p class="alert error" role="alert"><?=adminEscape($error)?></p><?php endif;?>
<?php if($success):?><p class="alert success" role="status"><?=adminEscape($success)?></p><?php endif;?>
<div class="admin-editor-grid">
<section class="panel"><h2>Профиль игрока</h2>
<form method="post"><input type="hidden" name="csrf" value="<?=adminEscape($_SESSION['csrf'])?>">
<input type="hidden" name="player" value="<?=adminEscape($id)?>">
<input type="hidden" name="action" value="profile">
<label for="pname">Имя</label><input id="pname" type="text" name="name" maxlength="15" required value="<?=adminEscape((string)$p['name'])?>">
<label for="pavatar">Значок</label><select id="pavatar" name="avatar">
<?php $avatars=['logo','🌙','🕌','🕋','📖','📿','🌟'];if(!in_array($p['avatar'],$avatars,true)&&quizValidAvatar((string)$p['avatar']))$avatars[]=$p['avatar'];foreach($avatars as $av):?><option value="<?=adminEscape($av)?>" <?=$av===$p['avatar']?'selected':''?>><?=adminEscape($av==='logo'?'Логотип игры':(str_starts_with($av,'data:')?'Своя картинка':$av))?></option><?php endforeach;?></select>
<label for="pusername">Логин</label><input id="pusername" type="text" name="username"
value="<?=adminEscape((string)($p['username']??''))?>" <?=$linked?'required':'readonly'?> pattern="[a-z][a-z0-9_]{3,19}" maxlength="20" placeholder="<?=$linked?'Логин аккаунта':'Гость без логина'?>">
<p class="muted small-note"><?=$linked?'Логин можно изменить, пароль останется прежним.':'Гостю можно создать аккаунт через раздел смены пароля.'?></p>
<button type="submit">Сохранить профиль</button></form></section>

<section class="panel"><h2>Смена пароля</h2>
<p class="muted">Старый пароль нельзя просмотреть — он хранится как хеш. Установите новый и передайте игроку отдельно.</p>
<form method="post"><input type="hidden" name="csrf" value="<?=adminEscape($_SESSION['csrf'])?>">
<input type="hidden" name="player" value="<?=adminEscape($id)?>">
<input type="hidden" name="action" value="password">
<label for="newuser">Логин</label><input type="text" name="username" id="newuser" maxlength="20"
value="<?=adminEscape((string)($p['username']??''))?>" pattern="[a-z][a-z0-9_]{3,19}" required placeholder="player_2026">
<label for="newpass">Новый пароль</label><input type="password" id="newpass" name="password" minlength="6" maxlength="72"
autocomplete="new-password" required placeholder="От 6 символов">
<p class="muted small-note">После сброса все устройства игрока будут автоматически отключены. Результаты сохранятся.</p>
<button type="submit">Установить новый пароль</button></form></section>

<section class="panel"><h2>Редактировать рейтинг</h2>
<p class="muted">1 правильный ответ = 1 балл. Неправильные ответы не отнимают баллы. Рейтинг виден только аккаунтам с логином и паролем.</p>
<?php if (!empty($entry['legacyRecords'])): ?>
<p class="muted small-note">Рекорды по старым правилам сохранены в архиве и не подменяют новые достижения: <?=adminEscape(json_encode($entry['legacyRecords'], JSON_UNESCAPED_UNICODE))?></p>
<?php endif; ?>
<form method="post"><input type="hidden" name="csrf" value="<?=adminEscape($_SESSION['csrf'])?>">
<input type="hidden" name="player" value="<?=adminEscape($id)?>">
<input type="hidden" name="action" value="rating">
<div class="score-edit-grid">
<?php foreach([60=>'1 минута',120=>'2 минуты',180=>'3 минуты'] as $seconds=>$label):?>
<div><label for="score<?=$seconds?>"><?=$label?></label><input type="number" step="1" id="score<?=$seconds?>" name="score_<?=$seconds?>"
value="<?=isset($entry['records'][(string)$seconds])?(int)$entry['records'][(string)$seconds]:''?>" placeholder="—">
</div><?php endforeach;?></div>
<label for="pgames">Выполнено игр</label><input type="number" min="0" max="1000000" name="games" id="pgames"
value="<?=(int)($entry['games']??0)?>">
<p class="muted small-note">Пустое поле удаляет рекорд соответствующего режима. Допустимый максимум баллов проверяется на сервере.</p>
<button type="submit">Сохранить рейтинг</button></form></section>

<section class="panel"><h2>Блокировка и проверка</h2>
<?php if($ban):?><p class="muted">Блокировка до <?=date('d.m.Y H:i',(int)$ban['until'])?></p><?php endif;?>
<?php if($review):?><p class="muted">Причина проверки: <?=adminEscape((string)($review['reason']??''))?></p><?php endif;?>
<form method="post" class="action-stack"><input type="hidden" name="csrf" value="<?=adminEscape($_SESSION['csrf'])?>">
<input type="hidden" name="player" value="<?=adminEscape($id)?>">
<input type="hidden" name="action" value="<?=$ban?'unban':'ban'?>">
<button type="submit" class="<?=$ban?'':'danger'?>"><?=$ban?'Разблокировать':'Заблокировать на 7 дней'?></button></form>
<?php if($review):?><form method="post" class="action-stack"><input type="hidden" name="csrf" value="<?=adminEscape($_SESSION['csrf'])?>">
<input type="hidden" name="player" value="<?=adminEscape($id)?>"><input type="hidden" name="action" value="clearReview">
<button type="submit">Закрыть проверку результата</button></form><?php endif;?>
</section>
</div>
<section class="panel admin-danger-zone"><h2>Удалить игрока</h2>
<p class="muted">Будут удалены аккаунт, его рейтинг, блокировки и активные игры. Действие нельзя отменить из интерфейса; на сервере сохраняется резервная копия.</p>
<form method="post"><input type="hidden" name="csrf" value="<?=adminEscape($_SESSION['csrf'])?>">
<input type="hidden" name="player" value="<?=adminEscape($id)?>"><input type="hidden" name="action" value="delete">
<label for="delete-confirm">Для подтверждения введите: <strong><?=adminEscape('УДАЛИТЬ '.(string)$p['name'])?></strong></label>
<input type="text" id="delete-confirm" name="confirm" required autocomplete="off" placeholder="Введите фразу целиком">
<button type="submit" class="danger">Удалить игрока навсегда</button></form>
</section>
</main></div></body></html>