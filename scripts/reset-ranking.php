<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require_once __DIR__ . '/../server/reset-lib.php';
$opts = getopt('', ['dry-run', 'execute', 'confirm:']);
$exec = isset($opts['execute']);
if ($exec === isset($opts['dry-run'])) { fwrite(STDERR, "Choose --dry-run or --execute\n"); exit(2); }
if ($exec && ($opts['confirm'] ?? '') !== 'RESET-ALL-RANKINGS') {
    fwrite(STDERR, "Use --confirm=RESET-ALL-RANKINGS\n"); exit(2);
}
$base = dirname(__DIR__) . '/data';
$statePath = $base . '/private/state.php';
$guard = "<?php http_response_code(404); exit; ?>\n";
try {
    if (is_file($statePath)) {
        $raw = file_get_contents($statePath);
        if (!is_string($raw) || !str_starts_with($raw, $guard)) throw new RuntimeException('Invalid state');
        $state = json_decode(substr($raw, strlen($guard)), true, 128, JSON_THROW_ON_ERROR);
        echo 'Players: ' . count($state['players'] ?? []) . "\n";
        echo 'Rankings: ' . count($state['leaderboard'] ?? []) . "\n";
        echo 'Active sessions: ' . count($state['sessions'] ?? []) . "\n";
    }
    $legacy = $base . '/leaderboard.json';
    if (is_file($legacy)) {
        $old = json_decode(file_get_contents($legacy), true, 128, JSON_THROW_ON_ERROR);
        echo 'Legacy leaderboard entries: ' . count($old) . "\n";
    }
    if (!$exec) { echo "DRY RUN: nothing changed.\n"; exit(0); }
    fwrite(STDOUT, "Type RESET-ALL-RANKINGS to continue: ");
    if (!hash_equals('RESET-ALL-RANKINGS', trim((string)fgets(STDIN)))) throw new RuntimeException('Cancelled');
    $result = resetGameRankings();
    echo "Rankings cleared, player profiles preserved. Backup files: " . implode(', ', $result['backupFiles']) . "\n";
} catch (Throwable $e) { fwrite(STDERR, $e->getMessage() . "\n"); exit(1); }
