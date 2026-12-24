<?php
declare(strict_types=1);
/** Protected state access shared by the admin player manager. */
require_once __DIR__ . '/../server/anti-cheat.php';
require_once __DIR__ . '/../server/account-rules.php';
require_once __DIR__ . '/../server/avatar-rules.php';
require_once __DIR__ . '/../server/player-session.php';

const PLAYER_STATE_GUARD = "<?php http_response_code(404); exit; ?>\n";
function playerStoreDir(): string { return dirname(__DIR__) . '/data/private'; }
function playerStoreLoad(): array {
    $path=playerStoreDir().'/state.php';
    if (!is_file($path)) return ['players'=>[],'leaderboard'=>[],'sessions'=>[],'rate'=>[],'bans'=>[],'reviews'=>[],'violations'=>[]];
    $raw=@file_get_contents($path);
    if (!is_string($raw) || !str_starts_with($raw,PLAYER_STATE_GUARD))
        throw new RuntimeException('Не удалось прочитать хранилище игроков');
    $data=json_decode(substr($raw,strlen(PLAYER_STATE_GUARD)),true,128,JSON_THROW_ON_ERROR);
    if (!is_array($data)||!isset($data['players'],$data['leaderboard'],$data['sessions'],$data['rate']))
        throw new RuntimeException('Некорректный формат данных игроков');
    quizModerationInit($data);
    return $data;
}
function playerStoreLocked(callable $callback): mixed {
    $dir=playerStoreDir();
    if (!is_dir($dir)) throw new RuntimeException('Нет каталога игроков');
    $lock=@fopen($dir.'/state.lock','c');
    if (!$lock||!flock($lock,LOCK_EX)) throw new RuntimeException('Не удалось заблокировать данные');
    try { return $callback(playerStoreLoad()); }
    finally { flock($lock,LOCK_UN);fclose($lock); }
}
function playerStoreUsername(string $value): bool { return quizValidUsername($value); }
function playerStorePassword(string $pass): bool { return quizValidPlayerPassword($pass); }
function playerStoreSave(array $state, string $snapshot, string $action, string $id): void {
    $dir=playerStoreDir();
    $backupDir=$dir.'/backups';
    if (!is_dir($backupDir)&&!@mkdir($backupDir,0700,true)&&!is_dir($backupDir))
        throw new RuntimeException('Не удалось создать каталог резервных копий');
    $backup=$backupDir.'/player-'.gmdate('Ymd-His').'-'.bin2hex(random_bytes(4)).'.php';
    if (file_put_contents($backup,$snapshot,LOCK_EX)!==strlen($snapshot))
        throw new RuntimeException('Не удалось создать резервную копию');
    @chmod($backup,0600);
    $output=PLAYER_STATE_GUARD.json_encode($state,JSON_UNESCAPED_UNICODE|JSON_INVALID_UTF8_SUBSTITUTE|JSON_THROW_ON_ERROR);
    $tmp=tempnam($dir,'admin_player_');
    if (!$tmp) throw new RuntimeException('Не удалось создать временный файл');
    @chmod($tmp,0600);
    if (file_put_contents($tmp,$output,LOCK_EX)!==strlen($output) || !@rename($tmp,$dir.'/state.php')) {
        @unlink($tmp); throw new RuntimeException('Не удалось сохранить игроков');
    }
    // The audit trail never contains passwords, hashes or auth cookies.
    $auditPath=$dir.'/admin-player-audit.php';
    if (!is_file($auditPath)) @file_put_contents($auditPath,PLAYER_STATE_GUARD,LOCK_EX);
    $entry=json_encode(['at'=>gmdate('c'),'player'=>$id,'action'=>$action,'backup'=>basename($backup)],JSON_THROW_ON_ERROR)."\n";
    @file_put_contents($auditPath,$entry,FILE_APPEND|LOCK_EX);
    @chmod($auditPath,0600);
}
function playerStoreMutate(string $id, string $action, array $post): string {
    if (!preg_match('/\A[a-f0-9]{24}\z/D',$id))
        throw new InvalidArgumentException('Некорректный идентификатор игрока');
    return playerStoreLocked(static function (array $state) use($id,$action,$post) {
        $dir=playerStoreDir();
        $file=$dir.'/state.php';
        $snapshot=@file_get_contents($file);
        if (!is_string($snapshot)||!str_starts_with($snapshot,PLAYER_STATE_GUARD))
            throw new RuntimeException('Хранилище игроков недоступно');
        if (!isset($state['players'][$id])) throw new InvalidArgumentException('Игрок не найден');
        $player=&$state['players'][$id];
        $message='';
        switch($action) {
            case 'profile':
                $name=trim((string)($post['name']??''));
                $avatar=(string)($post['avatar']??'');
                $username=strtolower(trim((string)($post['username']??'')));
                if (!preg_match('/\A[\p{L}\p{N} ._-]{1,15}\z/u',$name))
                    throw new InvalidArgumentException('Имя: от 1 до 15 букв, цифр, пробелов или . _ -');
                if (!quizValidAvatar($avatar))
                    throw new InvalidArgumentException('Выберите допустимый значок');
                if (isset($player['passwordHash']) && !playerStoreUsername($username))
                    throw new InvalidArgumentException('Нужен корректный логин: 4–20 латинских символов');
                if (!isset($player['passwordHash']) && $username !== '')
                    throw new InvalidArgumentException('Гостю можно создать логин в разделе смены пароля');
                foreach ($state['players'] as $otherId=>$other) {
                    if ($otherId===$id) continue;
                    if (function_exists('mb_strtolower')
                        ? mb_strtolower((string)$other['name'],'UTF-8')===mb_strtolower($name,'UTF-8')
                        : strtolower((string)$other['name'])===strtolower($name))
                        throw new InvalidArgumentException('Имя уже используется другим игроком');

                }
                if ($username!=='' && quizUsernameConflict($state,$username,$id))
                    throw new InvalidArgumentException('Такой или похожий логин уже занят');
                $player['name']=$name;$player['avatar']=$avatar;
                if ($username!=='') $player['username']=$username;
                $message='Данные игрока обновлены';
                break;
            case 'password':
                $password=(string)($post['password']??'');
                $username=strtolower(trim((string)($post['username']??($player['username']??''))));
                if (!playerStorePassword($password)) throw new InvalidArgumentException('Пароль должен быть от 6 символов и не более 72 байт');
                if (!playerStoreUsername($username)) throw new InvalidArgumentException('Введите корректный логин');
                if (quizUsernameConflict($state,$username,$id))
                    throw new InvalidArgumentException('Такой или похожий логин уже занят');
                $player['username']=$username;
                $player['passwordHash']=password_hash($password,PASSWORD_DEFAULT);
                // Revoke ALL sessions and legacy devices so stolen cookies stop working.
                unset($player['devices'],$player['lastResult']);
                $player['secretHash']=null;
                foreach ($state['sessions'] as $sid=>$session) {
                    if (($session['playerId']??null)===$id) unset($state['sessions'][$sid]);
                }
                $message='Пароль изменён. Все устройства игрока выйдут из аккаунта';
                break;
            case 'rating':
                $records=[];
                foreach ([60,120,180] as $mode) {
                    $input=trim((string)($post['score_'.$mode]??''));
                    if ($input==='') continue;
                    if (!preg_match('/\A-?\d{1,4}\z/D',$input))
                        throw new InvalidArgumentException('Рейтинг: только целые значения');
                    $score=(int)$input;
                    if (!quizScorePlausible($mode,$score))
                        throw new InvalidArgumentException('Баллы выходят за допустимый диапазон для '.$mode.' секунд');
                    $records[(string)$mode]=$score;
                }
                $games=filter_var($post['games']??null,FILTER_VALIDATE_INT,
                    ['options'=>['min_range'=>0,'max_range'=>1000000]]);
                if ($games===false) throw new InvalidArgumentException('Число игр должно быть от 0 до 1 000 000');
                if (!$records && $games>0)
                    throw new InvalidArgumentException('Без рекордов количество игр должно быть равно 0');
                $old=$state['leaderboard'][$id]??[];
                $scoreRules=array_fill_keys(array_keys($records),2);
                $state['leaderboard'][$id]=[
                    'records'=>$records, 'scoreRules'=>$scoreRules,
                    'legacyRecords'=>$old['legacyRecords']??[],
                    'games'=>$games, 'lastDate'=>$records ? gmdate('d.m.Y') : ''
                ];
                $message='Рейтинг игрока обновлён вручную';
                break;
            case 'ban':
                $state['bans'][$id]=['until'=>time()+7*86400,'reason'=>'Блокировка администратором',
                    'at'=>time(),'auto'=>false];
                foreach ($state['sessions'] as $sid=>$session) {
                    if (($session['playerId']??null)===$id) unset($state['sessions'][$sid]);
                }
                $message='Игрок заблокирован на 7 дней';
                break;
            case 'unban':
                unset($state['bans'][$id],$state['violations'][$id],$state['reviews'][$id]);
                $message='Игрок разблокирован';
                break;
            case 'clearReview':
                $review=$state['reviews'][$id]??null;
                if (is_array($review) &&
                    ($review['reason']??'')==='Подозрительно быстрая серия правильных ответов' &&
                    is_int($review['score']??null) &&
                    ($review['scoreRule']??null)===2 &&
                    $review['score']===(int)($review['correct']??-1) &&
                    quizScorePlausible((int)($review['mode']??0),$review['score']) &&
                    isset($player['passwordHash'])) {
                    $mode=(string)$review['mode'];
                    if (!isset($state['leaderboard'][$id])) $state['leaderboard'][$id]=['records'=>[],'games'=>0,'lastDate'=>''];
                    $entry=&$state['leaderboard'][$id];
                    if ((int)($entry['scoreRules'][$mode]??1)!==2) {
                        if (isset($entry['records'][$mode]))
                            $entry['legacyRecords'][$mode]=$entry['records'][$mode];
                        $entry['records'][$mode]=$review['score'];
                        $entry['scoreRules'][$mode]=2;
                    } else {
                        $entry['records'][$mode]=max((int)($entry['records'][$mode]??0),$review['score']);
                    }
                    $entry['games']=(int)$entry['games']+1;
                    $entry['lastDate']=gmdate('d.m.Y');
                    unset($entry);
                }
                unset($state['reviews'][$id]);
                $message='Проверка результата закрыта';
                break;
            case 'delete':
                $expected='УДАЛИТЬ '.(string)$player['name'];
                if (!hash_equals($expected,(string)($post['confirm']??'')))
                    throw new InvalidArgumentException('Для удаления введите: '.$expected);
                unset($state['players'][$id],$state['leaderboard'][$id],
                      $state['bans'][$id],$state['reviews'][$id],$state['violations'][$id]);
                foreach ($state['sessions'] as $sid=>$session) {
                    if (($session['playerId']??null)===$id) unset($state['sessions'][$sid]);
                }
                $message='Игрок и его рейтинг удалены';
                break;
            default: throw new InvalidArgumentException('Неизвестная операция');
        }
        unset($player);
        playerStoreSave($state,$snapshot,$action,$id);
        return $message;
    });
}

/** Only called by the authenticated, CSRF-protected admin owner form. */
function playerStoreCreateOwner(string $password,string $avatar): array {
    if (!playerStorePassword($password)) throw new InvalidArgumentException('Пароль игры: от 6 символов, максимум 72 байта');
    if (!quizValidAvatar($avatar)) throw new InvalidArgumentException('Выберите допустимый аватар');
    return playerStoreLocked(static function(array $state) use($password,$avatar) {
        if (quizUsernameConflict($state,'dagxam')) throw new InvalidArgumentException('Аккаунт dagxam или похожий логин уже существует. Используйте управление игроками.');
        $id=cookiePlayer($state);
        if ($id!==null&&quizActiveBan($state,$id)) throw new InvalidArgumentException('Текущий профиль заблокирован.');
        // Upgrade only the guest proved by its current browser cookie. Never overwrite another linked account.
        $guest=$id!==null&&!isset($state['players'][$id]['passwordHash']);
        if (!$guest) $id=bin2hex(random_bytes(12));
        $file=playerStoreDir().'/state.php';
        $snapshot=is_file($file)?file_get_contents($file):PLAYER_STATE_GUARD.json_encode($state,JSON_THROW_ON_ERROR);
        if (!is_string($snapshot)||!str_starts_with($snapshot,PLAYER_STATE_GUARD)) throw new RuntimeException('Хранилище недоступно');
        if (!$guest) {
            $name='dagxam';
            foreach ($state['players'] as $player) if (strcasecmp((string)($player['name']??''),$name)===0) {
                $name='dagxam_'.bin2hex(random_bytes(3));break;
            }
            $state['players'][$id]=['name'=>$name,'avatar'=>$avatar];
        }
        $player=&$state['players'][$id];
        $player['avatar']=$avatar;$player['username']='dagxam';
        $player['passwordHash']=password_hash($password,PASSWORD_DEFAULT);
        $player['secretHash']=null;unset($player['devices']);
        $secret=mintDeviceSecret($player);unset($player);
        playerStoreSave($state,$snapshot,'create_owner',$id);
        return [$id,$secret];
    });
}
