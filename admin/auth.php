<?php
declare(strict_types=1);
/** Shared server-side authorization for all administration screens. */
require_once __DIR__ . '/credentials.php';
ini_set('display_errors', '0');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store, private');
header('X-Frame-Options: DENY');
header('Referrer-Policy: same-origin');
header("Content-Security-Policy: default-src 'none'; script-src 'self'; font-src 'self' data:; style-src 'self' 'unsafe-inline'; img-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
$secure = !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';
if (!$secure && !in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1','::1'], true)) {
    http_response_code(403); exit('Для входа необходим HTTPS');
}
session_name('islamquiz_admin');
session_set_cookie_params(['lifetime'=>0,'path'=>'/admin/','secure'=>$secure,'httponly'=>true,'samesite'=>'Strict']);
session_start();
$adminConfig = adminReadConfig();
if (!adminSessionValid($adminConfig)) {
    unset($_SESSION['admin'], $_SESSION['admin_tag'], $_SESSION['admin_at']);
    header('Location: '.(basename($_SERVER['SCRIPT_NAME']??'')==='owner.php'?'reset.php?owner=1':'reset.php'),true,302); exit;
}
$_SESSION['admin_at'] = time();
if (empty($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(24));
function adminEscape(string $v): string {
    return htmlspecialchars($v, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}
function adminVerifyPost(): void {
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') return;
    $origin = $_SERVER['HTTP_ORIGIN'] ?? $_SERVER['HTTP_REFERER'] ?? '';
    $host = strtolower(explode(':', (string)($_SERVER['HTTP_HOST'] ?? ''))[0]);
    if ($origin === '' || strtolower((string)parse_url($origin, PHP_URL_HOST)) !== $host) {
        http_response_code(403); exit('Недопустимый источник');
    }
    if (!hash_equals((string)$_SESSION['csrf'], (string)($_POST['csrf'] ?? ''))) {
        http_response_code(403); exit('Сессия формы устарела. Вернитесь назад, обновите страницу и повторите действие.');
    }
}
