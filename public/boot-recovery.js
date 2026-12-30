// ============================================================
// SELF-HEALING: Deteksi blank page → clear cache → reload
// Mencegah PWA stuck blank putih karena cache Service Worker lama
// ============================================================
(function () {
  var HEAL_KEY = 'sw_self_heal_attempt';
  var MAX_RETRIES = 2;

  function heal() {
    var attempt = parseInt(sessionStorage.getItem(HEAL_KEY) || '0', 10);
    if (attempt >= MAX_RETRIES) {
      sessionStorage.removeItem(HEAL_KEY);
      return;
    }
    sessionStorage.setItem(HEAL_KEY, String(attempt + 1));

    var tasks = [];
    if ('caches' in window) {
      tasks.push(
        caches.keys().then(function (names) {
          return Promise.all(names.map(function (n) { return caches.delete(n); }));
        })
      );
    }
    if ('serviceWorker' in navigator) {
      tasks.push(
        navigator.serviceWorker.getRegistrations().then(function (regs) {
          return Promise.all(regs.map(function (r) { return r.unregister(); }));
        })
      );
    }
    Promise.all(tasks).catch(function () {}).then(function () {
      location.reload();
    });
  }

  // Cek setelah 8 detik apakah app benar-benar sudah render dan loading
  // fallback sudah dihapus. Jika masih stuck, bersihkan cache/PWA lama.
  setTimeout(function () {
    var root = document.getElementById('root');
    var loading = document.getElementById('app-loading');
    if (!root || root.children.length === 0 || loading) {
      console.warn('[Self-Heal] App/loading fallback masih stuck, memperbaiki cache...');
      heal();
    } else {
      sessionStorage.removeItem(HEAL_KEY);
    }
  }, 8000);
})();
