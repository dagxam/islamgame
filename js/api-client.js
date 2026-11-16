/**
 * Reliable, same-origin quiz API client.
 * IMPORTANT: POST answer/start/register requests are never replayed blindly:
 * an answer might already have been scored before a VPN disconnect.
 */
export async function api(action, data = null) {
    const safeToRetry = data === null || action === 'status';
    const attempts = safeToRetry ? 2 : 1;
    const timeoutMs = action === 'answer' ? 12000 : action === 'status' ? 8000 : 14000;
    const url = `api.php?action=${encodeURIComponent(action)}`;
    const options = { cache: 'no-store', credentials: 'same-origin' };
    if (data !== null) {
        options.method = 'POST';
        options.headers = { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' };
        options.body = JSON.stringify(data);
    }
    for (let attempt = 0; attempt < attempts; attempt++) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), timeoutMs);
        let response;
        try {
            response = await fetch(url, { ...options, signal: controller.signal });
        } catch (cause) {
            clearTimeout(timeout);
            if (safeToRetry && attempt + 1 < attempts) {
                await new Promise(resolve => setTimeout(resolve, 400 * (attempt + 1)));
                continue;
            }
            const error = new Error(
                cause?.name === 'AbortError'
                    ? 'Сервер слишком долго не отвечает. Проверьте VPN и подключение.'
                    : 'Связь с сервером прервана. Проверьте VPN или интернет.'
            );
            error.network = true;
            throw error;
        }
        clearTimeout(timeout);
        let payload;
        try { payload = await response.json(); }
        catch {
            const error = new Error('Сервер вернул некорректный ответ. Повторите подключение.');
            error.network = true;
            throw error;
        }
        if (response.ok) return payload;
        if (safeToRetry && attempt + 1 < attempts && [502, 503, 504].includes(response.status)) {
            await new Promise(resolve => setTimeout(resolve, 450 * (attempt + 1)));
            continue;
        }
        const error = new Error(payload?.error || `Ошибка сервера ${response.status}`);
        error.status = response.status;
        // Only a definite server-side rejection can be retried safely.
        error.retryAfterMs = Number.isInteger(payload?.retryAfterMs) ? payload.retryAfterMs : null;
        error.network = response.status >= 500;
        throw error;
    }
    throw new Error('Нет связи с сервером.');
}
