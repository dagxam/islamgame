<?php
/**
 * Administrative CLI-only reset of game results.
 *
 * Usage:
 *   php scripts/reset-results.php --config=/secure/path/reset-config.php --dry-run
 *   php scripts/reset-results.php --config=/secure/path/reset-config.php --execute --confirm=RESET-ALL-RESULTS
 *
 * Config file must return:
 * [
 *   'pdo' => new PDO(...),
 *   'tables' => ['game_results', 'leaderboard'], // verified, dedicated result tables ONLY
 * ]
 *
 * No table names are assumed. No web requests are allowed.
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
$options = getopt('', ['config:', 'dry-run', 'execute', 'confirm:']);
$execute = isset($options['execute']);
if ($execute === isset($options['dry-run'])) {
    fwrite(STDERR, "Choose exactly one: --dry-run or --execute\n");
    exit(2);
}
$configPath = $options['config'] ?? '';
if (!is_string($configPath) || !is_file($configPath) || !is_readable($configPath)) {
    fwrite(STDERR, "A readable --config path is required.\n");
    exit(2);
}
if ($execute && ($options['confirm'] ?? '') !== 'RESET-ALL-RESULTS') {
    fwrite(STDERR, "Execution requires --confirm=RESET-ALL-RESULTS\n");
    exit(2);
}
$config = require $configPath;
$pdo = $config['pdo'] ?? null;
$tables = $config['tables'] ?? null;
if (!$pdo instanceof PDO || !is_array($tables) || count($tables) === 0) {
    fwrite(STDERR, "Config must contain a PDO connection and nonempty verified table list.\n");
    exit(2);
}
$pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
if ($pdo->getAttribute(PDO::ATTR_DRIVER_NAME) !== 'mysql') {
    fwrite(STDERR, "Only MySQL is supported by this script.\n");
    exit(2);
}
$tables = array_values(array_unique($tables));
foreach ($tables as $table) {
    if (!is_string($table) || !preg_match('/^[A-Za-z_][A-Za-z0-9_]*$/D', $table)) {
        fwrite(STDERR, "Invalid table name.\n");
        exit(2);
    }
}
try {
    $database = (string)$pdo->query('SELECT DATABASE()')->fetchColumn();
    if ($database === '') {
        throw new RuntimeException('No selected database');
    }
    $counts = [];
    foreach ($tables as $table) {
        $exists = $pdo->prepare('SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = ? AND table_name = ? AND table_type = ?');
        $exists->execute([$database, $table, 'BASE TABLE']);
        if ((int)$exists->fetchColumn() !== 1) {
            throw new RuntimeException("Table not found: $table");
        }
        $counts[$table] = (int)$pdo->query("SELECT COUNT(*) FROM `$table`")->fetchColumn();
    }
    foreach ($counts as $table => $count) {
        echo "$table: $count rows\n";
    }
    if (!$execute) {
        echo "DRY RUN: nothing changed. Verify the tables and make a database backup first.\n";
        exit(0);
    }
    fwrite(STDERR, "Make sure a verified backup exists before continuing.\n");
    fwrite(STDERR, "Type the exact database name ($database) to authorize deletion: ");
    $typed = trim((string)fgets(STDIN));
    if (!hash_equals($database, $typed)) {
        fwrite(STDERR, "Cancelled: database name mismatch.\n");
        exit(2);
    }
    $pdo->beginTransaction();
    // DELETE (not TRUNCATE) keeps changes transactional in InnoDB.
    foreach ($tables as $table) {
        $pdo->exec("DELETE FROM `$table`");
    }
    $pdo->commit();
    echo "Result tables cleared. Verify the application before reopening the game.\n";
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    fwrite(STDERR, "Reset failed: " . $e->getMessage() . "\n");
    exit(1);
}
