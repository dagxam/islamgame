<?php
declare(strict_types=1);
require __DIR__.'/auth.php';
require_once __DIR__.'/player-store.php';
$error='';
adminVerifyPost();
if (($_SERVER['REQUEST_METHOD']??'GET')==='POST') {
    try {
        $password=$_POST['password']??null;$avatar=$_POST['avatar']??null;
        if (!is_string($password)||!is_string($avatar)||($_POST['action']??'')!=='create_owner')
            throw new InvalidArgumentException('Проверьте поля формы');
        $device=playerStoreCreateOwner($password,$avatar);
        // Only a newly created owner gets a game cookie. Existing owners must use normal login.
        makeCookie($device[0],$device[1]);
        $_SESSION['csrf']=bin2hex(random_bytes(24));
        header('Location: ../index.html',true,303);exit;
    } catch (InvalidArgumentException $e) {$error=$e->getMessage();}
    catch (Throwable $e) {error_log('Owner profile creation failed: '.$e->getMessage());$error='Не удалось создать аккаунт. Повторите позже.';}
}
try {
    $info=playerStoreLocked(static function(array $state) {
        foreach ($state['players'] as $id=>$p) if (($p['username']??null)==='dagxam'&&isset($p['passwordHash'])) return ['existing'=>$id];
        $id=cookiePlayer($state);$guest=$id!==null&&!isset($state['players'][$id]['passwordHash']);
        return ['existing'=>null,'guest'=>$guest,'avatar'=>$guest?($state['players'][$id]['avatar']??'logo'):'logo'];
    });
} catch(Throwable $e) {http_response_code(503);exit('База временно недоступна');}
?>
<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Игровой аккаунт владельца — Ислам Квиз</title><meta name="theme-color" content="#0b2b23"><script src="admin-ui.js?v=20261224"></script><link rel="stylesheet" href="admin.css?v=20261224"></head><body>
<div class="shell"><?php require __DIR__.'/navigation.php'; ?><main class="content">
<header class="top"><div><p class="eyebrow">Профиль владельца</p><h1>Мой аккаунт dagxam</h1><p class="muted">Доступ подтверждён паролем администратора.</p></div><span class="chip">🔒 Защищённый вход</span></header>
<?php if($error!==''):?><p class="alert error" role="alert"><?=adminEscape($error)?></p><?php endif;?>
<?php if($info['existing']!==null):?>
<section class="panel"><h2>Аккаунт уже создан</h2><p class="muted">В игре войдите как dagxam с игровым паролем. Если забыли пароль, задайте новый в карточке профиля. Рейтинг и данные сохранятся.</p><div class="action-stack"><a class="admin-back" href="../index.html">Перейти в игру</a><a class="admin-back" href="player.php?id=<?=adminEscape($info['existing'])?>">Управлять своим аккаунтом</a></div></section>
<?php else:?>
<section class="panel"><h2>Создать игровой аккаунт</h2><p class="muted">Логин dagxam зарезервирован за владельцем. После создания вы сразу войдёте в игру. Пароль админки остаётся отдельным.</p>
<?php if(!empty($info['guest'])):?><p class="alert success">Гостевой профиль на этом устройстве будет сохранён вместе с результатами.</p><?php endif;?>
<form method="post" autocomplete="on">
<input type="hidden" name="csrf" value="<?=adminEscape($_SESSION['csrf'])?>"><input type="hidden" name="action" value="create_owner">
<label for="owner-login">Логин</label><input id="owner-login" value="dagxam" readonly autocomplete="username">
<label for="owner-password">Пароль для игры</label><input id="owner-password" name="password" type="password" minlength="6" maxlength="72" autocomplete="new-password" required placeholder="Придумайте игровой пароль">
<label for="owner-avatar">Аватар</label><select id="owner-avatar" name="avatar">
<?php $avatars=['logo','🌙','🕌','🕋','📖','📿','🌟'];$current=(string)$info['avatar'];if(!in_array($current,$avatars,true)&&quizValidAvatar($current))$avatars[]=$current;foreach($avatars as $av):?><option value="<?=adminEscape($av)?>" <?=$av===$current?'selected':''?>><?=adminEscape($av==='logo'?'Логотип игры':(str_starts_with($av,'data:')?'Моя картинка':$av))?></option><?php endforeach;?>
</select><button type="submit">Создать аккаунт dagxam и войти</button></form></section>
<?php endif;?><a class="admin-back" href="index.php">← Центр управления</a></main></div></body></html>
