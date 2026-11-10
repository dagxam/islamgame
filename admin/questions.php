<?php
declare(strict_types=1);
require __DIR__ . '/auth.php';
require_once __DIR__ . '/../server/question-bank.php';
$error=''; $success='';
adminVerifyPost();
if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
    try {
        $correct = filter_var($_POST['correct'] ?? null, FILTER_VALIDATE_INT);
        if ($correct === false) throw new InvalidArgumentException('Выберите правильный ответ');
        $answers = $_POST['answers'] ?? null;
        if (!is_array($answers)) throw new InvalidArgumentException('Заполните четыре варианта');
        $count = quizAddQuestion((string)($_POST['question'] ?? ''), array_values($answers), $correct);
        $_SESSION['csrf'] = bin2hex(random_bytes(24));
        $success = 'Вопрос сохранён. Добавленных вопросов: ' . $count;
    } catch (InvalidArgumentException $e) { $error = $e->getMessage(); }
      catch (Throwable $e) { error_log('Admin add question: '.$e->getMessage()); $error='Не удалось сохранить вопрос'; }
}
try { $custom = quizCustomQuestions(); }
catch (Throwable $e) { http_response_code(503); exit('Хранилище вопросов временно недоступно'); }
?>
<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Вопросы — Ислам Квиз</title><link rel="stylesheet" href="admin.css?v=1"></head>
<body><div class="shell"><aside class="sidebar"><div class="brand">☪ ISLAM QUIZ <small>CONTROL CENTER</small></div>
<nav><a href="index.php">📊 Обзор</a><a href="settings.php">⚙ Настройки</a><a href="questions.php" aria-current="page">📚 Вопросы</a><a href="players.php">🛡 Игроки и нарушения</a><a href="reset.php">🏆 Рейтинг</a><a href="../index.html">↗ Открыть игру</a></nav></aside>
<main class="content"><header class="top"><div><p class="eyebrow">Банк знаний</p><h1>Управление вопросами</h1><p class="muted">Добавление вопросов без публикации правильных ответов в браузере.</p></div><span class="chip"><?=count($custom)?> добавлено</span></header>
<?php if ($error!==''): ?><p class="alert error" role="alert"><?=adminEscape($error)?></p><?php endif; ?>
<?php if ($success!==''): ?><p class="alert success" role="status"><?=adminEscape($success)?></p><?php endif; ?>
<section class="panel"><h2>Создать вопрос</h2><form method="post">
<input type="hidden" name="csrf" value="<?=adminEscape($_SESSION['csrf'])?>">
<label for="question">Текст вопроса</label>
<textarea id="question" name="question" maxlength="350" minlength="8" required placeholder="Введите вопрос..." rows="3"></textarea>
<div class="answer-fields"><?php foreach (['А','Б','В','Г'] as $i=>$letter): ?>
<div class="answer-field"><label for="answer<?=$i?>">Вариант <?=$letter?></label><input type="text" name="answers[]" id="answer<?=$i?>" maxlength="160" required>
<label class="radio"><input type="radio" name="correct" value="<?=$i?>" <?=$i===0?'checked':''?>> Правильный ответ</label></div>
<?php endforeach; ?></div>
<button type="submit">+ Добавить вопрос</button></form></section>
<section class="panel"><h2>Добавленные вопросы</h2>
<?php if (!$custom): ?><p class="muted">Здесь появятся добавленные администратором вопросы.</p><?php endif; ?>
<div class="question-list"><?php foreach (array_reverse($custom,true) as $i=>$q): ?>
<details class="q-item"><summary><span class="q-number">#<?=($i+1)?></span> <?=adminEscape((string)$q['question'])?></summary>
<div class="q-answers"><?php foreach ($q['answers'] as $j=>$option): ?>
<p class="<?=$j===$q['correct']?'correct':''?>"><?=$j===$q['correct']?'✓ ':''?><?=adminEscape((string)$option)?></p>
<?php endforeach; ?></div></details>
<?php endforeach; ?></div></section>
</main></div></body></html>
