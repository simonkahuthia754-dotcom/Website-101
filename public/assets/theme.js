// Runs before paint so the saved theme never flashes.
try { const t = localStorage.getItem('dr-theme'); if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; } catch (e) {}
