(function () {
  var COLORS = {
    grimoire: '#141019',
    parchemin: '#f5ebd9',
    'omni-systeme': '#14111d',
  };
  var theme = 'omni-systeme';
  var saved = null;
  try {
    if (
      window.omniDesktop &&
      window.omniDesktop.storage &&
      typeof window.omniDesktop.storage.getThemeSync === 'function'
    ) {
      saved = window.omniDesktop.storage.getThemeSync();
    }
  } catch (_) {}
  if (!saved) {
    try {
      saved = localStorage.getItem('omni-grimoire:theme');
    } catch (_) {}
  }
  if (saved && Object.prototype.hasOwnProperty.call(COLORS, saved)) {
    theme = saved;
  }
  document.documentElement.dataset.theme = theme;
  var color = COLORS[theme];
  var metas = document.querySelectorAll('meta[name="theme-color"]');
  for (var i = 0; i < metas.length; i++) {
    metas[i].setAttribute('content', color);
  }
})();
