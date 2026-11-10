<?php
declare(strict_types=1);

/** Reset scores without deleting registered player identities or question banks. */
function resetGameRankings(): array {
    $dir = dirname(__DIR__) . '/data/private';
    if (!is_dir($dir) && !mkdir($dir, 0700, true)) throw new RuntimeException('Хранилище недоступно');
    $lock = fopen($dir . '/state.lock', 'c');
    if (!$lock || !flock($lock, LOCK_EX)) throw new RuntimeException('Не удалось заблокировать хранилище');
    try {
        $guard = "<?php http_response_code(404); exit; ?>\n";
        $statePath = $dir . '/state.php';
        $legacyPath = dirname(__DIR__) . '/data/leaderboard.json';
        $stateRaw = is_file($statePath) ? file_get_contents($statePath) : null;
        $legacyRaw = is_file($legacyPath) ? file_get_contents($legacyPath) : null;
        $state = null;
        if ($stateRaw !== null) {
            if (!is_string($stateRaw) || !str_starts_with($stateRaw, $guard)) throw new RuntimeException('Некорректный формат хранилища');
            $state = json_decode(substr($stateRaw, strlen($guard)), true, 128, JSON_THROW_ON_ERROR);
            if (!is_array($state) || !isset($state['leaderboard'], $state['sessions'], $state['players'])) throw new RuntimeException('Хранилище повреждено');
        }
        if ($legacyRaw !== null && !is_string($legacyRaw)) throw new RuntimeException('Не удалось прочитать старый рейтинг');
        $backupDir = $dir . '/backups';
        if (!is_dir($backupDir) && !mkdir($backupDir, 0700, true)) throw new RuntimeException('Каталог резервных копий недоступен');
        $stamp = gmdate('Ymd-His') . '-' . bin2hex(random_bytes(5));
        $backups = [];
        foreach (['state' => $stateRaw, 'legacy-leaderboard' => $legacyRaw] as $label => $raw) {
            if ($raw === null) continue;
            $target = $backupDir . '/' . $label . '-' . $stamp . '.php';
            // The PHP guard protects JSON backups if .htaccess is ignored by the server.
            $protected = $label === 'state' ? $raw : $guard . $raw;
            if (file_put_contents($target, $protected, LOCK_EX) !== strlen($protected)) throw new RuntimeException('Резервная копия не создана');
            chmod($target, 0600);
            $backups[] = basename($target);
        }
        if ($state !== null) {
            $state['leaderboard'] = [];
            $state['sessions'] = [];
            $new = $guard . json_encode($state, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
            atomicResetWrite($statePath, $new);
        }
        if ($legacyRaw !== null) atomicResetWrite($legacyPath, "[]\n");
        return ['backupFiles' => $backups,
            'preservedPlayers' => $state !== null ? count($state['players']) : 0,
            'clearedNewRankings' => $state !== null,
            'clearedLegacyRankings' => $legacyRaw !== null];
    } finally { flock($lock, LOCK_UN); fclose($lock); }
}
function atomicResetWrite(string $path, string $content): void {
    $tmp = tempnam(dirname($path), 'reset_');
    if ($tmp === false) throw new RuntimeException('Не удалось создать временный файл');
    chmod($tmp, 0600);
    if (file_put_contents($tmp, $content) !== strlen($content) || !rename($tmp, $path)) {
        @unlink($tmp);
        throw new RuntimeException('Не удалось обновить файл');
    }
}
