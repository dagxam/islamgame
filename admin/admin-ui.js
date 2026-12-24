/* Presentation only; no admin credentials or private data in browser storage. */
(() => {
    const readTheme = () => {
        try {
            const own = localStorage.getItem('quiz_admin_theme');
            if (own === 'dark' || own === 'light') return own;
            const game = JSON.parse(localStorage.getItem('quiz_settings') || '{}');
            return game?.theme === 'dark' ? 'dark' : 'light';
        } catch { return 'light'; }
    };
    let theme = readTheme();
    const apply = () => {
        document.documentElement.dataset.theme = theme;
        for (const button of document.querySelectorAll('.admin-theme-toggle')) {
            button.textContent = theme === 'dark' ? '☀' : '☾';
            button.setAttribute('aria-label', theme === 'dark' ? 'Светлая тема' : 'Тёмная тема');
            button.hidden = false;
        }
    };
    apply();
    document.addEventListener('DOMContentLoaded', () => {
        apply();
        document.querySelectorAll('.admin-theme-toggle').forEach(button => button.addEventListener('click', () => {
            theme = theme === 'dark' ? 'light' : 'dark';
            try { localStorage.setItem('quiz_admin_theme', theme); } catch {}
            apply();
        }));
    });
})();
