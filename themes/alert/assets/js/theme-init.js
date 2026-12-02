// Apply a saved light/dark choice before first paint. Dark is the default
// and is already in the markup, so this only runs work for a saved choice.
(function () {
  try {
    var theme = window.localStorage.getItem('theme');
    if (theme === 'dark' || theme === 'light') {
      document.documentElement.setAttribute('data-theme', theme);
    }
  } catch (error) {
    // Storage can be unavailable in private or restricted contexts.
  }
})();
