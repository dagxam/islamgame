<?php
declare(strict_types=1);
require __DIR__.'/auth.php';
adminVerifyPost();
$error='';
if (($_SERVER['REQUEST_METHOD']??'')==='POST') {
    $now=time();
    $attempts=array_values(array_filter($_SESSION['password_attempts']??[],static fn($t)=>$t>$now-900));
    $_SESSION['password_attempts']=$attempts;
    if (count($attempts)>=5) { http_response_code(429); $error='Слишком много попыток. Повторите через 15 минут.'; }
    else {
        try {
            adminRotatePassword((string)($_POST['current']??''),(string)($_POST['new']??''),(string)($_POST['confirm']??''));
            adminEndSession();
            header('Location: reset.php?password_changed=1',true,303); exit;
        } catch (InvalidArgumentException $e) { $error=$e->getMessage(); }
        catch (DomainException $e) { $_SESSION['password_attempts'][]=$now; $error=$e->getMessage(); }
        catch (Throwable $e) { error_log('Admin password update failed'); $error='Не удалось сохранить пароль. Проверьте права хранилища.'; }
    }
}
?>
<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Пароль — Ислам Квиз</title><meta name="theme-color" content="#0b2b23"><script src="admin-ui.js?v=20261224"></script><link rel="stylesheet" href="admin.css?v=20261224"></head><body><div class="shell"><?php require __DIR__.'/navigation.php'; ?><main class="content"><header class="top"><div><p class="eyebrow">Безопасность</p><h1>Пароль администратора</h1><p class="muted">Настройка отдельного доступа к управлению игрой.</p></div><span class="chip">Защищённый доступ</span></header>
<?php if ($error!==''): ?><p class="alert error" role="alert"><?=adminEscape($error)?></p><?php endif; ?>
<section class="panel"><h2>Сменить пароль</h2><form method="post" class="password-form"><input type="hidden" name="csrf" value="<?=adminEscape($_SESSION['csrf'])?>"><label for="current">Текущий пароль</label><input id="current" type="password" name="current" autocomplete="current-password" required maxlength="256"><label for="new">Новый пароль</label><input id="new" type="password" name="new" autocomplete="new-password" required minlength="16" maxlength="72"><p class="muted small-note">От 16 до 72 байт. Рекомендуется длинный уникальный пароль.</p><label for="confirm">Повторите новый пароль</label><input id="confirm" type="password" name="confirm" autocomplete="new-password" required minlength="16" maxlength="72"><p class="muted small-note">После сохранения все старые административные сессии станут недействительными. Данные игроков и их пароли не изменятся.</p><button type="submit">Сохранить новый пароль</button></form></section></main></div></body></html>
