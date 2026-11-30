<?php
declare(strict_types=1);

function adminConfigPath(): string { return __DIR__.'/../data/private/admin-config.php'; }
function adminReadConfig(?string $path=null): array {
    $path ??= adminConfigPath();
    if (!is_file($path)) { http_response_code(503); exit('Администрирование не настроено.'); }
    if (function_exists('opcache_invalidate')) @opcache_invalidate($path,true);
    $config = require $path;
    if (!is_array($config) || !is_string($config['password_hash']??null) || $config['password_hash']==='') {
        http_response_code(503); exit('Настройка администратора отсутствует.');
    }
    return $config;
}
function adminCredentialTag(array $config): string { return hash('sha256',$config['password_hash']); }
function adminSessionValid(array $config): bool {
    return !empty($_SESSION['admin']) && time()-(int)($_SESSION['admin_at']??0)<=3600
        && is_string($_SESSION['admin_tag']??null)
        && hash_equals(adminCredentialTag($config),$_SESSION['admin_tag']);
}
function adminEndSession(): void {
    $_SESSION=[];
    $params=session_get_cookie_params();
    setcookie(session_name(),'', ['expires'=>time()-3600,'path'=>$params['path'],'secure'=>$params['secure'],'httponly'=>true,'samesite'=>'Strict']);
    session_destroy();
}
function adminRotatePassword(string $current,string $new,string $confirm,?string $path=null): void {
    $path ??= adminConfigPath();
    if (strlen($new)<16 || strlen($new)>72 || preg_match('/[\x00-\x1f\x7f]/',$new)) throw new InvalidArgumentException('Новый пароль: 16–72 байта, без управляющих символов.');
    if (!hash_equals($new,$confirm)) throw new InvalidArgumentException('Новые пароли не совпадают.');
    if (hash_equals($current,$new)) throw new InvalidArgumentException('Выберите пароль, отличающийся от текущего.');
    $lock=@fopen(dirname($path).'/admin-config.lock','c');
    if (!$lock || !flock($lock,LOCK_EX)) { if (is_resource($lock)) fclose($lock); throw new RuntimeException('Хранилище недоступно.'); }
    $tmp=null;
    try {
        $config=adminReadConfig($path);
        if (!adminSessionValid($config)) throw new DomainException('Сессия устарела. Войдите снова.');
        if (strlen($current)>256 || !password_verify($current,$config['password_hash'])) throw new DomainException('Текущий пароль неверен.');
        $config['password_hash']=password_hash($new,PASSWORD_DEFAULT);
        $body="<?php\n// Private administrator credentials.\nreturn ".var_export($config,true).";\n";
        $tmp=tempnam(dirname($path),'admin_config_');
        if ($tmp===false || !chmod($tmp,0600) || file_put_contents($tmp,$body,LOCK_EX)!==strlen($body) || !rename($tmp,$path)) throw new RuntimeException('Не удалось сохранить пароль.');
        $tmp=null;
        if (function_exists('opcache_invalidate')) @opcache_invalidate($path,true);
    } finally {
        if (is_string($tmp) && is_file($tmp)) @unlink($tmp);
        flock($lock,LOCK_UN); fclose($lock);
    }
}
