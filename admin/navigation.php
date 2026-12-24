<?php
if (!isset($_SESSION['admin']) || $_SESSION['admin'] !== true) { http_response_code(403); exit; }
$current = basename($_SERVER['SCRIPT_NAME'] ?? '');
if ($current === 'player.php') $current = 'players.php';
$items = [
    'index.php'=>['📊','Обзор'], 'settings.php'=>['⚙','Настройки'],
    'questions.php'=>['📚','Вопросы'], 'players.php'=>['🛡','Игроки'],
    'reset.php'=>['🏆','Рейтинг'], 'password.php'=>['🔐','Пароль'],
    '../index.html'=>['↗','В игру']
];
?>
<aside class="sidebar">
<div class="admin-sidebar-header">
  <a class="brand" href="index.php"><img src="../assets/images/apple-touch-icon.png" width="48" height="48" alt=""><div><strong><span>ВОПРОСЫ</span> <span class="brand-word-pro">ПРО</span> <span>ИСЛАМ</span></strong><small>Панель управления</small></div></a>
  <div class="admin-header-actions">
    <button class="admin-theme-toggle" type="button" aria-label="Сменить тему" hidden>☀</button>
    <form class="nav-logout" method="post" action="reset.php"><input type="hidden" name="csrf" value="<?=htmlspecialchars($_SESSION['csrf'],ENT_QUOTES,'UTF-8')?>"><button type="submit" name="logout" value="1" aria-label="Выйти из админки">Выйти</button></form>
  </div>
</div>
<nav aria-label="Разделы админки">
<?php foreach ($items as $href=>$item): ?><a href="<?=htmlspecialchars($href, ENT_QUOTES, 'UTF-8')?>" <?=$current===$href?'aria-current="page"':''?>><span class="nav-icon" aria-hidden="true"><?=$item[0]?></span><span><?=$item[1]?></span></a><?php endforeach; ?>
</nav></aside>
