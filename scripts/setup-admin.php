<?php
declare(strict_types=1);
// Generates a random admin password and writes only its hash to private server storage.
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
$dir = dirname(__DIR__) . '/data/private';
if (!is_dir($dir) && !mkdir($dir, 0700, true)) { fwrite(STDERR, "Unable to create private directory.\n"); exit(1); }
$file = $dir . '/admin-config.php';
if (file_exists($file)) { fwrite(STDERR, "Admin config already exists. No changes made.\n"); exit(1); }
$password = bin2hex(random_bytes(18));
$hash = password_hash($password, PASSWORD_DEFAULT);
$body = "<?php\n// Generated locally; never publish this file.\nreturn ['password_hash' => " . var_export($hash, true) . "];\n";
if (file_put_contents($file, $body, LOCK_EX) !== strlen($body)) { fwrite(STDERR, "Unable to save admin config.\n"); exit(1); }
chmod($file, 0600);
echo "Admin page: /admin/reset.php\nOne-time generated password (save securely): $password\n";
