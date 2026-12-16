(() => {
  const key = 'casino-theme';
  const root = document.documentElement;
  try {
    if (localStorage.getItem(key) === 'classic') root.dataset.theme = 'classic';
  } catch {
    // Prywatna sesja może blokować pamięć przeglądarki.
  }

  document.addEventListener('DOMContentLoaded', () => {
    const picker = document.getElementById('theme');
    picker.value = root.dataset.theme;
    picker.addEventListener('change', () => {
      root.dataset.theme = picker.value;
      try {
        localStorage.setItem(key, picker.value);
      } catch {
        // Wybór działa również bez zapisu.
      }
    });
  });
})();
