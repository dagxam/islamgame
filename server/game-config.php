<?php
declare(strict_types=1);

/** Server-side configuration, never writable by public visitors. */
function quizDefaultConfig(): array {
    return ['title' => 'Вопросы про Ислам', 'enabled' => true,
        'leaderboardEnabled' => true, 'allowedModes' => [60, 120, 180], 'notice' => ''];
}
function quizConfigPath(): string {
    return dirname(__DIR__) . '/data/private/game-settings.php';
}
function quizLoadConfig(): array {
    $path = quizConfigPath();
    $defaults = quizDefaultConfig();
    if (!is_file($path)) return $defaults;
    $raw = @file_get_contents($path);
    $guard = "<?php http_response_code(404); exit; ?>\n";
    if (!is_string($raw) || !str_starts_with($raw, $guard)) {
        error_log('Quiz settings file is invalid');
        throw new RuntimeException('Недоступны настройки игры');
    }
    $saved = json_decode(substr($raw, strlen($guard)), true, 16, JSON_THROW_ON_ERROR);
    if (!is_array($saved)) throw new RuntimeException('Повреждены настройки игры');
    return array_replace($defaults, array_intersect_key($saved, $defaults));
}
function quizSaveConfig(array $input): void {
    $title = trim((string)($input['title'] ?? ''));
    $notice = trim((string)($input['notice'] ?? ''));
    if ($title === '' || mbSafeLength($title) > 60 || !preg_match('//u', $title)) {
        throw new InvalidArgumentException('Название должно содержать от 1 до 60 символов');
    }
    if (mbSafeLength($notice) > 180 || !preg_match('//u', $notice)) {
        throw new InvalidArgumentException('Сообщение не должно превышать 180 символов');
    }
    $modes = $input['allowedModes'] ?? [];
    if (!is_array($modes)) throw new InvalidArgumentException('Некорректные режимы');
    $modes = array_values(array_unique(array_map('intval', $modes)));
    $modes = array_values(array_intersect([60, 120, 180], $modes));
    if (!$modes) throw new InvalidArgumentException('Нужен хотя бы один режим времени');
    $config = [
        'title' => $title,
        'enabled' => ($input['enabled'] ?? false) === true,
        'leaderboardEnabled' => ($input['leaderboardEnabled'] ?? false) === true,
        'allowedModes' => $modes,
        'notice' => $notice
    ];
    $dir = dirname(quizConfigPath());
    if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir)) {
        throw new RuntimeException('Не удалось создать каталог настроек');
    }
    $lock = @fopen($dir . '/game-settings.lock', 'c');
    if (!$lock || !flock($lock, LOCK_EX)) throw new RuntimeException('Не удалось заблокировать настройки');
    try {
        $guard = "<?php http_response_code(404); exit; ?>\n";
        $content = $guard . json_encode($config, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        $tmp = tempnam($dir, 'cfg_');
        if ($tmp === false) throw new RuntimeException('Не удалось создать временный файл');
        @chmod($tmp, 0600);
        if (file_put_contents($tmp, $content) !== strlen($content) || !rename($tmp, quizConfigPath())) {
            @unlink($tmp);
            throw new RuntimeException('Не удалось записать настройки');
        }
    } finally { flock($lock, LOCK_UN); fclose($lock); }
}
function mbSafeLength(string $value): int {
    if (function_exists('mb_strlen')) return mb_strlen($value, 'UTF-8');
    $count = preg_match_all('/./us', $value);
    return $count === false ? strlen($value) : $count;
}
