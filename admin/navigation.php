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
<aside class="sidebar"><div class="brand"><img src="../assets/images/icon-192.png" width="48" height="48" alt=""><div>Ислам Квиз<small>Панель управления</small></div></div><nav aria-label="Разделы админки">
<?php foreach ($items as $href=>$item): ?><a href="<?=htmlspecialchars($href, ENT_QUOTES, 'UTF-8')?>" <?=$current===$href?'aria-current="page"':''?>><span class="nav-icon" aria-hidden="true"><?=$item[0]?></span><span><?=$item[1]?></span></a><?php endforeach; ?>
</nav><form class="nav-logout" method="post" action="reset.php"><input type="hidden" name="csrf" value="<?=htmlspecialchars($_SESSION['csrf'],ENT_QUOTES,'UTF-8')?>"><button type="submit" name="logout" value="1">Выйти из админки</button></form></aside>
