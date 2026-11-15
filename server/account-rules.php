<?php
declare(strict_types=1);
/** Shared anti-impersonation rules used by the public game and admin tools. */
function quizValidUsername(string $username): bool {
    return preg_match('/\A[a-z][a-z0-9_]{3,19}\z/D', $username) === 1
        && !in_array($username,['admin','root','support','moderator','system','administrator'],true);
}
function quizUsernameKey(string $username): string {
    return strtr(str_replace('_','',strtolower($username)), [
        '0'=>'o','1'=>'i','l'=>'i','3'=>'e','4'=>'a','5'=>'s','7'=>'t'
    ]);
}
function quizUsernamesSimilar(string $first,string $second): bool {
    $a=quizUsernameKey($first);$b=quizUsernameKey($second);
    if ($a===$b) return true;
    return min(strlen($a),strlen($b))>=5 && levenshtein($a,$b)<=1;
}
function quizReservedUsername(string $username): bool {
    // The owner's name may only be assigned through the existing protected /admin/ panel.
    foreach (['dagxam','admin','root','support','moderator','system','administrator'] as $reserved) {
        if (quizUsernamesSimilar($username,$reserved)) return true;
    }
    return false;
}
function quizUsernameConflict(array $state,string $username,?string $exclude=null): bool {
    foreach (($state['players']??[]) as $id=>$player) {
        if ($exclude!==null && (string)$id===$exclude) continue;
        if (is_string($player['username']??null) &&
            quizUsernamesSimilar($username,$player['username'])) return true;
    }
    return false;
}
function quizValidPlayerPassword(string $password): bool {
    // 6 Unicode characters requested; bcrypt must never silently truncate beyond 72 bytes.
    if (strlen($password)>72 || preg_match('/[\x00-\x1f\x7f]/',$password)) return false;
    return preg_match_all('/./us',$password)>=6;
}
