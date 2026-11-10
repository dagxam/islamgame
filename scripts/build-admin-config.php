<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
$password = getenv('QUIZ_ADMIN_PASSWORD');
$output = getenv('ADMIN_CONFIG_OUTPUT');
if (!is_string($password) || strlen($password) < 16 || strlen($password) > 256) {
    fwrite(STDERR, "QUIZ_ADMIN_PASSWORD must be 16-256 bytes.\n");
    exit(2);
}
if (!is_string($output) || $output === '' || !is_dir(dirname($output))) {
    fwrite(STDERR, "ADMIN_CONFIG_OUTPUT must point to an existing private directory.\n");
    exit(2);
}
if (file_exists($output)) {
    fwrite(STDERR, "Admin config already exists; aborting.\n");
    exit(1);
}
$hash = password_hash($password, PASSWORD_DEFAULT);
$body = "<?php\n// Private server-side admin credentials. Never commit this file.\nreturn ['password_hash' => " . var_export($hash, true) . "];\n";
$bytes = @file_put_contents($output, $body, LOCK_EX);
if ($bytes === false || $bytes !== strlen($body)) {
    fwrite(STDERR, "Unable to write admin config.\n");
    exit(1);
}
@chmod($output, 0600);
echo "Prepared administrator password hash without exposing the password.\n";
