<?php
declare(strict_types=1);
require __DIR__ . '/auth.php';
require_once __DIR__ . '/../server/question-bank.php';
$customCount = 0;
try { $customCount = count(quizCustomQuestions()); }
catch (Throwable $e) { /* Keep dashboard available if question storage fails. */ }
?>
<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Управление — Ислам Квиз</title><link rel="stylesheet" href="admin.css?v=1"></head><body>
<div class="shell"><aside class="sidebar"><div class="brand">☪ ISLAM QUIZ <small>CONTROL CENTER</small></div><nav>
<a href="index.php" aria-current="page">📊 Обзор</a><a href="settings.php">⚙ Настройки</a>
<a href="questions.php">📚 Вопросы</a><a href="players.php">🛡 Игроки и рейтинг</a>
<a href="reset.php">🏆 Рейтинг</a><a href="../index.html">↗ Открыть игру</a>
</nav></aside><main class="content">
<header class="top"><div><p class="eyebrow">Администрирование</p><h1>Центр управления</h1><p class="muted">Серверные настройки игры и защита честных результатов.</p></div>
<span class="chip">🔒 Защищённый вход</span></header>
<div class="tiles">
<a class="tile" href="questions.php"><span class="tile-icon">📚</span><b>Банк вопросов</b><span>Добавлено: <?=$customCount?></span><small>Добавлять новые вопросы и ответы</small></a>
<a class="tile" href="settings.php"><span class="tile-icon">⚙</span><b>Настройки</b><span>Игровые режимы, статус</span><small>Название, объявления и время игры</small></a>
<a class="tile" href="players.php"><span class="tile-icon">🛡</span><b>Безопасность</b><span>Игроки и блокировки</span><small>Редактирование игроков, паролей и результатов</small></a>
<a class="tile" href="reset.php"><span class="tile-icon">🏆</span><b>Рейтинг</b><span>Обнуление с резервной копией</span><small>Защищённое подтверждение операции</small></a>
</div><section class="panel"><h2>Как устроен доступ</h2><p class="muted">
Панель не показывается в обычном игровом меню. Вход по отдельному адресу /admin/ с парольной авторизацией и ограничением попыток. Скрытие ссылки — не мера защиты: все действия дополнительно проверяются на сервере.
</p></section></main></div></body></html>
