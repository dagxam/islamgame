<?php
declare(strict_types=1);
const COOKIE_NAME = 'islamquiz_player_v2';
const PLAYER_COOKIE_TTL = 180 * 86400;
function cookiePlayer(array $state): ?string {
    $value = $_COOKIE[COOKIE_NAME] ?? '';
    if (!is_string($value) || !preg_match('/^([a-f0-9]{24})\.([a-f0-9]{64})$/D', $value, $m)) return null;
    $id = $m[1];
    if (!isset($state['players'][$id]) || !is_array($state['players'][$id])) return null;
    $digest = hash('sha256', $m[2]);
    $legacy = $state['players'][$id]['secretHash'] ?? null;
    if (is_string($legacy) && hash_equals($legacy, $digest)) return $id;
    $devices = $state['players'][$id]['devices'] ?? [];
    return is_array($devices) && is_numeric($devices[$digest] ?? null) && (int)$devices[$digest] >= time()-PLAYER_COOKIE_TTL ? $id : null;
}
function makeCookie(string $id, string $secret): void {
    $host = strtolower(explode(':', $_SERVER['HTTP_HOST'] ?? '')[0]);
    $secure = !in_array($host, ['localhost', '127.0.0.1'], true);
    setcookie(COOKIE_NAME, $id . '.' . $secret, [
        'expires' => time() + PLAYER_COOKIE_TTL, 'path' => '/', 'secure' => $secure,
        'httponly' => true, 'samesite' => 'Strict'
    ]);
}
function mintDeviceSecret(array &$player): string {
    $secret = bin2hex(random_bytes(32));
    $digest = hash('sha256', $secret);
    $devices = $player['devices'] ?? [];
    if (!is_array($devices)) $devices = [];
    $devices = array_filter($devices, static fn($at) => is_numeric($at) && (int)$at >= time()-PLAYER_COOKIE_TTL);
    $devices[$digest] = time();
    arsort($devices, SORT_NUMERIC);
    $player['devices'] = array_slice($devices, 0, 8, true);
    return $secret;
}
function revokeDeviceCookie(array &$player): void {
    $value = $_COOKIE[COOKIE_NAME] ?? '';
    if (!is_string($value) || !preg_match('/^[a-f0-9]{24}\\.([a-f0-9]{64})$/D',$value,$m)) return;
    $digest = hash('sha256',$m[1]);
    if (isset($player['devices'][$digest])) unset($player['devices'][$digest]);
    if (is_string($player['secretHash'] ?? null) && hash_equals($player['secretHash'],$digest)) {
        $player['secretHash'] = null;
    }
}

/** Extend a verified linked device periodically; never accept a client-supplied password or identity. */
function playerCookieRenewalNeeded(array $player): bool {
    $value=$_COOKIE[COOKIE_NAME]??'';
    if (!is_string($value)||!preg_match('/^[a-f0-9]{24}\.([a-f0-9]{64})$/D',$value,$m)) return false;
    $digest=hash('sha256',$m[1]);
    return isset($player['passwordHash']) &&
        (int)($player['devices'][$digest]??0) < time()-86400;
}
function renewPlayerDevice(array &$player): ?string {
    $value=$_COOKIE[COOKIE_NAME]??'';
    if (!is_string($value)||!preg_match('/^[a-f0-9]{24}\.([a-f0-9]{64})$/D',$value,$m)) return null;
    $digest=hash('sha256',$m[1]);
    $devices=is_array($player['devices']??null)?$player['devices']:[];
    $devices=array_filter($devices,static fn($at)=>is_numeric($at)&&(int)$at>=time()-PLAYER_COOKIE_TTL);
    $devices[$digest]=time();arsort($devices,SORT_NUMERIC);
    $player['devices']=array_slice($devices,0,8,true);
    if (is_string($player['secretHash']??null)&&hash_equals($player['secretHash'],$digest)) $player['secretHash']=null;
    return $m[1];
}
