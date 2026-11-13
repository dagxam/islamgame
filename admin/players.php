<?php
declare(strict_types=1);
require __DIR__.'/auth.php';
require_once __DIR__.'/player-store.php';
$query=trim((string)($_GET['q']??''));
$query=substr($query,0,80);
try { $state=playerStoreLocked(static fn(array $data)=>$data); }
catch (Throwable $e) { error_log('Admin player list '.$e->getMessage());http_response_code(503);exit('База игроков временно недоступна'); }
$rows=[];
$stats=['registered'=>0,'guests'=>0,'banned'=>0,'review'=>0];
foreach($state['players'] as $id=>$p) {
    $linked=isset($p['passwordHash']);
    $ban=quizActiveBan($state,(string)$id);
    $review=isset($state['reviews'][$id]);
    $linked ? $stats['registered']++ : $stats['guests']++;
    if($ban)$stats['banned']++;
    if($review)$stats['review']++;
    if($query!=='') {
        $haystack=(string)$p['name'].' '.(string)($p['username']??'').' '.$id;
        $haystack=function_exists('mb_strtolower')?mb_strtolower($haystack,'UTF-8'):strtolower($haystack);
        $term=function_exists('mb_strtolower')?mb_strtolower($query,'UTF-8'):strtolower($query);
        if(!str_contains($haystack,$term))continue;
    }
    $rows[]=['id'=>$id,'name'=>(string)($p['name']??'Игрок'),
        'avatar'=>(string)($p['avatar']??'🌙'),
        'username'=>(string)($p['username']??''),'linked'=>$linked,
        'ban'=>$ban,'review'=>$review,
        'rank'=>$state['leaderboard'][$id]['records']??[],
        'games'=>(int)($state['leaderboard'][$id]['games']??0)];
}
usort($rows,static fn($a,$b)=>
    (($b['review']?4:0)+($b['ban']?2:0))<=>(($a['review']?4:0)+($a['ban']?2:0))
    ?: strcasecmp($a['name'],$b['name']));
$page=max(1,min(100000,(int)($_GET['page']??1)));
$pageSize=30;$total=count($rows);$maxPages=max(1,(int)ceil($total/$pageSize));
$page=min($page,$maxPages);
$rows=array_slice($rows,($page-1)*$pageSize,$pageSize);
?>
<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Игроки и рейтинг — Ислам Квиз</title><link rel="stylesheet" href="admin.css?v=2"></head><body>
<div class="shell"><aside class="sidebar"><div class="brand">☪ ISLAM QUIZ <small>CONTROL CENTER</small></div>
<nav><a href="index.php">📊 Обзор</a><a href="settings.php">⚙ Настройки</a>
<a href="questions.php">📚 Вопросы</a><a href="players.php" aria-current="page">🛡 Игроки и рейтинг</a>
<a href="reset.php">🏆 Общий сброс</a><a href="../index.html">↗ Открыть игру</a></nav></aside>
<main class="content"><header class="top"><div><p class="eyebrow">Система управления</p><h1>Игроки и рейтинг</h1>
<p class="muted">Профили, блокировки, смена пароля и ручная корректировка рекордов.</p></div><span class="chip"><?=count($state['players'])?> игроков</span></header>
<div class="admin-stats">
<div><strong><?=$stats['registered']?></strong><span>Аккаунтов</span></div>
<div><strong><?=$stats['guests']?></strong><span>Гостей</span></div>
<div><strong><?=$stats['banned']?></strong><span>Блокировок</span></div>
<div><strong><?=$stats['review']?></strong><span>На проверке</span></div></div>
<section class="panel"><div class="panel-title-row"><h2>Список игроков</h2><span class="muted">Найдено: <?=$total?></span></div>
<form method="get" class="admin-search"><label for="q">Поиск по имени, логину или ID</label>
<div class="search-row"><input id="q" name="q" type="text" value="<?=adminEscape($query)?>" placeholder="Найти игрока…" maxlength="80"><button type="submit">Поиск</button></div></form>
<div class="table-wrap"><table class="list-table"><thead><tr>
<th>Игрок</th><th>Аккаунт</th><th>Рекорды</th><th>Статус</th><th>Управление</th></tr></thead><tbody>
<?php foreach ($rows as $p): ?>
<tr><td><span class="player-avatar"><?=adminEscape($p['avatar'])?></span><strong><?=adminEscape($p['name'])?></strong>
<small class="subtext"><?=adminEscape(substr($p['id'],0,8))?></small></td>
<td><?php if($p['linked']):?><span class="status">Аккаунт</span><small class="subtext"><?=adminEscape($p['username'])?></small>
<?php else:?><span class="status review">Гость</span><small class="subtext">В Зал славы не попадает</small><?php endif;?></td>
<td><span class="score-small">1м: <?=isset($p['rank']['60'])?(int)$p['rank']['60']:'—'?></span>
<span class="score-small">2м: <?=isset($p['rank']['120'])?(int)$p['rank']['120']:'—'?></span>
<span class="score-small">3м: <?=isset($p['rank']['180'])?(int)$p['rank']['180']:'—'?></span>
<small class="subtext">Игр: <?=$p['games']?></small></td>
<td><?php if($p['ban']):?><span class="status banned">Блокирован</span>
<?php elseif($p['review']):?><span class="status review">На проверке</span>
<?php else:?><span class="status">Активен</span><?php endif;?></td>
<td><a class="action" href="player.php?id=<?=rawurlencode($p['id'])?>">Управлять</a></td></tr>
<?php endforeach;?></tbody></table>
<?php if(!$rows):?><p class="muted">Игроки не найдены.</p><?php endif;?></div>
<?php if($maxPages>1):?><div class="admin-pagination">
<?php if($page>1):?><a href="?q=<?=rawurlencode($query)?>&page=<?=$page-1?>">← Назад</a><?php endif;?>
<span>Страница <?=$page?> из <?=$maxPages?></span>
<?php if($page<$maxPages):?><a href="?q=<?=rawurlencode($query)?>&page=<?=$page+1?>">Далее →</a><?php endif;?>
</div><?php endif;?>
</section></main></div></body></html>