<?php
declare(strict_types=1);
require __DIR__ . '/auth.php';
require_once __DIR__ . '/../server/anti-cheat.php';
$error='';$success='';
$path=__DIR__.'/../data/private/state.php';
$dir=dirname($path);
$guard="<?php http_response_code(404); exit; ?>\n";
$state=['players'=>[],'leaderboard'=>[],'sessions'=>[],'rate'=>[]];
adminVerifyPost();
if (($_SERVER['REQUEST_METHOD'] ?? '')==='POST') {
    $pid=(string)($_POST['player']??'');
    $action=(string)($_POST['action']??'');
    if (!preg_match('/^[a-f0-9]{24}$/D',$pid) || !in_array($action,['ban','unban','clearReview'],true)) {
        http_response_code(400); exit('Недопустимая операция');
    }
}
$lock=@fopen($dir.'/state.lock','c');
if (!$lock||!flock($lock,LOCK_EX)){http_response_code(503);exit('Хранилище временно недоступно');}
try {
    if (is_file($path)) {
        $raw=file_get_contents($path);
        if (!is_string($raw)||!str_starts_with($raw,$guard)) throw new RuntimeException('Invalid state');
        $state=json_decode(substr($raw,strlen($guard)),true,128,JSON_THROW_ON_ERROR);
        if (!is_array($state)||!isset($state['players'],$state['leaderboard'],$state['sessions'],$state['rate']))throw new RuntimeException('Invalid state shape');
    }
    quizModerationInit($state);
    if (($_SERVER['REQUEST_METHOD']??'')==='POST') {
        if (!isset($state['players'][$pid])) throw new InvalidArgumentException('Игрок не найден');
        if ($action==='ban') {
            $state['bans'][$pid]=['until'=>time()+7*86400,
                'reason'=>'Блокировка администратором','at'=>time(),'auto'=>false];
            foreach ($state['sessions'] as $sid=>$sess) if (($sess['playerId']??'')===$pid)unset($state['sessions'][$sid]);
            $success='Игрок заблокирован на 7 дней, его результаты исключены из рейтинга';
        } elseif($action==='unban') {
            unset($state['bans'][$pid],$state['violations'][$pid],$state['reviews'][$pid]);
            $success='Блокировка снята';
        } else {
            $review=$state['reviews'][$pid]??null;
            $mode=$review['mode']??null;
            $score=$review['score']??null;
            if (is_array($review) && in_array((int)$mode,[60,120,180],true)
                && is_int($score) && quizScorePlausible((int)$mode,$score)
                && ($review['reason']??'')==='Подозрительно быстрая серия правильных ответов') {
                if (!isset($state['leaderboard'][$pid])) {
                    $state['leaderboard'][$pid]=['records'=>[],'games'=>0,'lastDate'=>''];
                }
                $entry =& $state['leaderboard'][$pid];
                $key=(string)$mode;
                $entry['records'][$key]=max((int)($entry['records'][$key]??PHP_INT_MIN),$score);
                $entry['games']=(int)($entry['games']??0)+1;
                $entry['lastDate']=gmdate('d.m.Y');
                unset($entry);
                $success='Результат проверки одобрен и включён в рейтинг';
            } else {
                $success='Проверка закрыта без изменения рейтинга';
            }
            unset($state['reviews'][$pid]);
        }
        // Preserve the pre-moderation state before any permanent write.
        $backups=$dir.'/backups';
        if (!is_dir($backups)&&!@mkdir($backups,0700,true)&&!is_dir($backups)) throw new RuntimeException('Backup directory unavailable');
        if (isset($raw) && is_string($raw)) {
            $backupFile=$backups.'/moderation-'.gmdate('Ymd-His').'-'.bin2hex(random_bytes(4)).'.php';
            if (file_put_contents($backupFile,$raw,LOCK_EX)!==strlen($raw))
                throw new RuntimeException('Backup could not be created');
            @chmod($backupFile,0600);
        }
        $new=$guard.json_encode($state,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR);
        $tmp=tempnam($dir,'moderation_');
        if ($tmp===false)throw new RuntimeException('Cannot write state');
        @chmod($tmp,0600);
        if (file_put_contents($tmp,$new)!==strlen($new)||!rename($tmp,$path)){
            @unlink($tmp);throw new RuntimeException('Cannot save state');
        }
        $_SESSION['csrf']=bin2hex(random_bytes(24));
    }
} catch(InvalidArgumentException $e){$error=$e->getMessage();}
catch(Throwable $e){error_log('Admin moderation: '.$e->getMessage());$error='Ошибка чтения или сохранения данных';}
finally{flock($lock,LOCK_UN);fclose($lock);}
$rows=[];
foreach($state['players'] as $pid=>$p){
    $ban=quizActiveBan($state,$pid);
    $review=$state['reviews'][$pid]??null;
    $rank=$state['leaderboard'][$pid]['records']??[];
    $rows[]=['id'=>$pid,'name'=>(string)($p['name']??'Игрок'),
        'avatar'=>(string)($p['avatar']??'🌙'),
        'ban'=>$ban,'review'=>$review,'rank'=>$rank,
        'violations'=>(int)($state['violations'][$pid]['count']??0)];
}
usort($rows,static function($a,$b){
    $riskA=($a['ban']?2:0)+($a['review']?1:0);
    $riskB=($b['ban']?2:0)+($b['review']?1:0);
    return $riskB<=>$riskA ?: strcasecmp($a['name'],$b['name']);
});
$rows=array_slice($rows,0,300);
?>
<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Модерация — Ислам Квиз</title><link rel="stylesheet" href="admin.css?v=1"></head><body>
<div class="shell"><aside class="sidebar"><div class="brand">☪ ISLAM QUIZ <small>CONTROL CENTER</small></div>
<nav><a href="index.php">📊 Обзор</a><a href="settings.php">⚙ Настройки</a>
<a href="questions.php">📚 Вопросы</a><a href="players.php" aria-current="page">🛡 Игроки и нарушения</a>
<a href="reset.php">🏆 Рейтинг</a><a href="../index.html">↗ Игра</a></nav></aside><main class="content">
<header class="top"><div><p class="eyebrow">Защита рейтинга</p><h1>Игроки и нарушения</h1>
<p class="muted">Подозрительные серии отправляются на проверку. Автоматическая блокировка — только при повторных подтверждённых попытках подмены счёта.</p></div><span class="chip"><?=count($state['players'])?> игроков</span></header>
<?php if($error):?><p role="alert" class="alert error"><?=adminEscape($error)?></p><?php endif;?>
<?php if($success):?><p role="status" class="alert success"><?=adminEscape($success)?></p><?php endif;?>
<section class="panel"><h2>Модерация результатов</h2>
<div class="table-wrap"><table class="list-table"><thead><tr><th>Игрок</th><th>Лучший счёт</th><th>Статус</th><th>Действия</th></tr></thead><tbody>
<?php foreach($rows as $row): ?><tr><td><?=adminEscape($row['avatar'].' '.$row['name'])?><br><small class="muted"><?=adminEscape(substr($row['id'],0,8))?></small></td>
<td><?php foreach([60,120,180] as $s): ?><?=($s/60)?>м: <?=isset($row['rank'][(string)$s])?(int)$row['rank'][(string)$s]:'—'?>&nbsp; <?php endforeach; ?></td>
<td><?php if($row['ban']):?><span class="status banned">Бан до <?=date('d.m.Y H:i',(int)$row['ban']['until'])?></span><?php elseif($row['review']):?><span class="status review">На проверке</span><?php else:?><span class="status">Без нарушений</span><?php endif;?>
<?php if($row['review']):?><small class="muted" style="display:block;max-width:260px"><?=adminEscape((string)($row['review']['reason']??''))?></small><?php endif;?>
<?php if($row['violations']):?><small class="muted" style="display:block">Сигналов: <?=$row['violations']?></small><?php endif;?></td>
<td><div class="row-actions"><?php foreach($row['ban']?['unban']:['ban'] as $action):?>
<form method="post"><input type="hidden" name="csrf" value="<?=adminEscape($_SESSION['csrf'])?>"><input type="hidden" name="player" value="<?=adminEscape($row['id'])?>"><input type="hidden" name="action" value="<?=$action?>">
<button type="submit" class="<?=$action==='ban'?'danger':''?>"><?=$action==='ban'?'Бан 7 дней':'Разблокировать'?></button></form>
<?php endforeach; ?>
<?php if($row['review']&&!$row['ban']):?><form method="post"><input type="hidden" name="csrf" value="<?=adminEscape($_SESSION['csrf'])?>"><input type="hidden" name="player" value="<?=adminEscape($row['id'])?>"><input type="hidden" name="action" value="clearReview"><button type="submit">Снять проверку</button></form><?php endif;?></div></td></tr>
<?php endforeach;?></tbody></table></div>
<?php if(!$rows):?><p class="muted">Игроков пока нет.</p><?php endif;?></section></main></div></body></html>
