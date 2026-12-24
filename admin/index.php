<?php
declare(strict_types=1);
require __DIR__ . '/auth.php';
require_once __DIR__ . '/../server/question-bank.php';
$customCount = 0;
try { $customCount = count(quizCustomQuestions()); }
catch (Throwable $e) { /* Keep dashboard available if question storage fails. */ }
?>
<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Управление — Ислам Квиз</title><meta name="theme-color" content="#0b2b23"><script src="admin-ui.js?v=20261224"></script><link rel="stylesheet" href="admin.css?v=20261224"></head><body>
<div class="shell"><?php require __DIR__.'/navigation.php'; ?><main class="content">
<header class="top"><div><p class="eyebrow">Администрирование</p><h1>Центр управления</h1><p class="muted">Серверные настройки игры и защита честных результатов.</p></div>
<span class="chip">🔒 Защищённый вход</span></header>
<div class="tiles">
<a class="tile" href="owner.php"><span class="tile-icon">👑</span><b>Мой аккаунт dagxam</b><span>Игровой профиль владельца</span><small>Защищённое создание или управление</small></a>
<a class="tile" href="questions.php"><span class="tile-icon">📚</span><b>Банк вопросов</b><span>Добавлено: <?=$customCount?></span><small>Добавлять новые вопросы и ответы</small></a>
<a class="tile" href="settings.php"><span class="tile-icon">⚙</span><b>Настройки</b><span>Игровые режимы, статус</span><small>Название, объявления и время игры</small></a>
<a class="tile" href="players.php"><span class="tile-icon">🛡</span><b>Безопасность</b><span>Игроки и блокировки</span><small>Редактирование игроков, паролей и результатов</small></a>
<a class="tile" href="reset.php"><span class="tile-icon">🏆</span><b>Рейтинг</b><span>Обнуление с резервной копией</span><small>Защищённое подтверждение операции</small></a>
<a class="tile" href="password.php"><span class="tile-icon">🔐</span><b>Пароль администратора</b><span>Защита доступа</span><small>Изменить пароль без FTP</small></a>
</div><section class="panel"><h2>Как устроен доступ</h2><p class="muted">
Ссылка в настройках игры видна только подтверждённому аккаунту dagxam. Вход в админку требует отдельного пароля. Все действия защищены серверной авторизацией и проверкой подтверждения.
</p></section></main></div></body></html>
