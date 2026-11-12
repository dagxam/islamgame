/* Standalone loading guard; does not modify player records or local identity. */
(function() {
  'use strict';
  var loaded=false;
  var timer=null;
  function show(message) {
    var screen=document.getElementById('screen-loading');
    if(loaded || !screen || !screen.classList.contains('active')) return;
    var panel=document.getElementById('loading-recovery');
    if(panel) panel.classList.add('loading-recovery-visible');
    var label=document.getElementById('loading-recovery-text');
    if(label) label.textContent=message;
    var repair=document.getElementById('btn-loading-fix-cache');
    if(repair && 'serviceWorker' in navigator && 'caches' in window) repair.hidden=false;
  }
  window.quizBootReady=function(){
    loaded=true;clearTimeout(timer);
    var panel=document.getElementById('loading-recovery');
    if(panel) panel.classList.remove('loading-recovery-visible');
  };
  window.quizBootFailed=function(){
    show('Не удалось запустить игру. Проверьте VPN или восстановите файлы интерфейса.');
  };
  var retry=document.getElementById('btn-loading-retry');
  if(retry) retry.addEventListener('click',function(e){
    e.preventDefault();
    location.assign('./index.html?retry='+Date.now());
  });
  var repair=document.getElementById('btn-loading-fix-cache');
  if(repair) repair.addEventListener('click',async function(){
    repair.disabled=true;
    repair.textContent='Проверяем доступ к серверу…';
    // Never erase the only cached playable shell during an unreachable VPN.
    // version.json is never intercepted or cached by the game's service worker.
    var checked;
    var controller=new AbortController();
    var networkTimeout=setTimeout(function(){controller.abort();},8000);
    try {
      var response=await fetch('./version.json?repair='+Date.now(),{
        cache:'no-store',credentials:'same-origin',signal:controller.signal
      });
      if(!response.ok) throw new Error('HTTP '+response.status);
      checked=await response.json();
      if(!checked || !/^[a-f0-9]{12}$/.test(checked.build)) throw new Error('Неверный ответ сервера');
    } catch(err) {
      clearTimeout(networkTimeout);
      repair.disabled=false;
      repair.textContent='Обновить файлы игры';
      show('Сервер недоступен через это подключение или VPN. Кэш сохранён. Проверьте сеть и повторите попытку.');
      return;
    } finally {clearTimeout(networkTimeout);}
    repair.textContent='Восстанавливаем файлы…';
    try {
      if('serviceWorker' in navigator){
        var regs=await navigator.serviceWorker.getRegistrations();
        var scope=new URL('./',location.href).href;
        await Promise.all(regs.filter(function(reg){return reg.scope===scope;})
          .map(function(reg){return reg.unregister();}));
      }
      if('caches' in window){
        var keys=await caches.keys();
        await Promise.all(keys.filter(function(k){return k.indexOf('islamquiz-static-')===0;})
          .map(function(k){return caches.delete(k);}));
      }
    } catch(e) {}
    location.replace('./index.html?repair='+Date.now());
  });
  timer=setTimeout(function(){
    show('Соединение задерживается. Проверьте VPN и нажмите «Повторить загрузку».');
  },8000);
})();