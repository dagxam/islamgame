<?php
declare(strict_types=1);
/**
 * Append-only editable question bank; original questions are versioned and custom
 * questions live in a PHP-guarded private JSON document.
 */
function quizAllQuestions(): array {
    $base = require __DIR__ . '/questions.php';
    if (!is_array($base)) throw new RuntimeException('Invalid builtin questions');
    return array_merge($base, quizCustomQuestions());
}
function quizCustomQuestions(): array {
    $path = dirname(__DIR__) . '/data/private/custom-questions.php';
    if (!is_file($path)) return [];
    $guard = "<?php http_response_code(404); exit; ?>\n";
    $raw = @file_get_contents($path);
    if (!is_string($raw) || !str_starts_with($raw, $guard)) {
        throw new RuntimeException('Question bank cannot be read');
    }
    $items = json_decode(substr($raw, strlen($guard)), true, 64, JSON_THROW_ON_ERROR);
    if (!is_array($items) || !array_is_list($items)) throw new RuntimeException('Question bank is invalid');
    return $items;
}
function quizQuestionLength(string $value): int {
    if (function_exists('mb_strlen')) return mb_strlen($value, 'UTF-8');
    $count = preg_match_all('/./us', $value);
    return $count === false ? strlen($value) : $count;
}
function quizAddQuestion(string $question, array $answers, int $correct): int {
    $question = trim($question);
    if (quizQuestionLength($question) < 8 || quizQuestionLength($question) > 350) {
        throw new InvalidArgumentException('Текст вопроса: от 8 до 350 символов');
    }
    if (!preg_match('//u', $question) || count($answers) !== 4 || !array_is_list($answers)) {
        throw new InvalidArgumentException('Требуются четыре ответа');
    }
    if ($correct < 0 || $correct > 3) throw new InvalidArgumentException('Некорректный правильный ответ');
    foreach ($answers as $i => $value) {
        if (!is_string($value)) throw new InvalidArgumentException('Ответ должен быть текстом');
        $value = trim($value);
        if (quizQuestionLength($value) < 1 || quizQuestionLength($value) > 160 || !preg_match('//u', $value)) {
            throw new InvalidArgumentException('Каждый ответ: от 1 до 160 символов');
        }
        $answers[$i] = $value;
    }
    if (count(array_unique(array_map('mbSafeNormalizedAnswer', $answers))) !== 4) {
        throw new InvalidArgumentException('Варианты ответов должны отличаться');
    }
    $path = dirname(__DIR__) . '/data/private/custom-questions.php';
    $dir = dirname($path);
    if (!is_dir($dir)) throw new RuntimeException('Приватное хранилище отсутствует');
    $lock = @fopen($dir . '/custom-questions.lock', 'c');
    if (!$lock || !flock($lock, LOCK_EX)) throw new RuntimeException('Не удалось заблокировать хранилище');
    try {
        $items = quizCustomQuestions();
        if (count($items) >= 10000) throw new RuntimeException('Достигнут лимит вопросов');
        foreach ($items as $item) {
            if (mbSafeNormalizedAnswer((string)$item['question']) === mbSafeNormalizedAnswer($question)) {
                throw new InvalidArgumentException('Такой вопрос уже добавлен');
            }
        }
        $items[] = ['question' => $question, 'answers' => $answers, 'correct' => $correct];
        $guard = "<?php http_response_code(404); exit; ?>\n";
        $output = $guard . json_encode($items, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        $tmp = tempnam($dir, 'question_');
        if ($tmp === false) throw new RuntimeException('Не удалось создать временный файл');
        @chmod($tmp, 0600);
        if (file_put_contents($tmp, $output) !== strlen($output) || !rename($tmp, $path)) {
            @unlink($tmp); throw new RuntimeException('Не удалось сохранить вопросы');
        }
        return count($items);
    } finally {
        flock($lock, LOCK_UN); fclose($lock);
    }
}
function mbSafeNormalizedAnswer(string $value): string {
    $value = trim($value);
    return function_exists('mb_strtolower') ? mb_strtolower($value, 'UTF-8') : strtolower($value);
}
