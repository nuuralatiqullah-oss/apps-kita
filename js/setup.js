// Runs before the page is drawn.
(function () {
  window.KITA_RECOVERY = /type=recovery/.test(location.hash);
  // iPhone zooms in when a text box is tapped. maximum-scale stops that; iOS
  // still allows pinch zoom. Not applied on Android, where it would block it.
  if (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) {
    document.querySelector('meta[name=viewport]').content += ', maximum-scale=1';
  }
  const dark = window.matchMedia('(prefers-color-scheme: dark)');
  window.applyTheme = function (choice) {
    if (choice) localStorage.setItem('kita-theme', choice);
    const saved = localStorage.getItem('kita-theme') || 'auto';
    const theme = saved === 'auto' ? (dark.matches ? 'dark' : 'light') : saved;
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name=theme-color]').content = theme === 'dark' ? '#101a19' : '#fbf5ec';
    return saved;
  };
  dark.addEventListener('change', () => window.applyTheme());
  window.applyTheme();
})();
