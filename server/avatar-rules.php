<?php
declare(strict_types=1);
/** Avatars are public by choice. Accept only presets or a small square JPEG,
 * never arbitrary URLs, HTML, SVG or original uploads. */
function quizValidAvatar(string $value): bool {
    if (in_array($value,['logo','🌙','🕌','🕋','📖','📿','🌟'],true)) return true;
    if (strlen($value)>12000 || !preg_match('/\Adata:image\/jpeg;base64,([A-Za-z0-9+\/]+={0,2})\z/D',$value,$m)) return false;
    $bytes=base64_decode($m[1],true);
    if ($bytes===false || base64_encode($bytes)!==$m[1] ||
        !str_starts_with($bytes,"\xff\xd8") || !str_ends_with($bytes,"\xff\xd9")) return false;
    $info=@getimagesizefromstring($bytes);
    return is_array($info) && $info[0]===128 && $info[1]===128 && $info[2]===IMAGETYPE_JPEG;
}
function quizAdminAvatar(string $value): string {
    $escaped=static fn(string $v)=>htmlspecialchars($v,ENT_QUOTES|ENT_SUBSTITUTE,'UTF-8');
    if ($value==='logo') return '<img class="player-avatar-image" alt="" width="32" height="32" src="../assets/images/icon-192.png">';
    if (str_starts_with($value,'data:image/jpeg;base64,') && quizValidAvatar($value))
        return '<img class="player-avatar-image" alt="" width="32" height="32" src="'.$escaped($value).'">';
    return $escaped(quizValidAvatar($value)?$value:'🌙');
}
