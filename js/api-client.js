export async function api(action, data = null) {
    const options = { cache: 'no-store', credentials: 'same-origin' };
    if (data !== null) {
        options.method = 'POST';
        options.headers = { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' };
        options.body = JSON.stringify(data);
    }
    let response;
    try { response = await fetch(`api.php?action=${encodeURIComponent(action)}`, options); }
    catch { throw new Error('Нет связи с сервером. Проверьте интернет.'); }
    let result;
    try { result = await response.json(); }
    catch { throw new Error('Некорректный ответ сервера.'); }
    if (!response.ok) throw new Error(result.error || `Ошибка ${response.status}`);
    return result;
}
