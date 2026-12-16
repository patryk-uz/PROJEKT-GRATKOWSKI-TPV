(() => {
  'use strict';

  const overlay = document.getElementById('game-result-overlay');
  const card = document.getElementById('game-result-card');
  const closeButton = document.getElementById('game-result-close');
  const icons = {
    win: '🏆',
    loss: '💔',
    push: '➖'
  };
  const defaultKickers = {
    win: 'Zwycięstwo!',
    loss: 'Przegrana',
    push: 'Remis'
  };

  let closeTimer = null;
  let transitionTimer = null;
  let previousFocus = null;

  function closeGameResult() {
    if (overlay.hidden) return;

    if (closeTimer) clearTimeout(closeTimer);
    if (transitionTimer) clearTimeout(transitionTimer);
    closeTimer = null;
    overlay.classList.add('is-leaving');

    transitionTimer = setTimeout(() => {
      overlay.classList.remove('is-leaving');
      overlay.hidden = true;
      overlay.setAttribute('aria-hidden', 'true');
      transitionTimer = null;

      if (previousFocus?.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
      previousFocus = null;
    }, 220);
  }

  function showGameResult({ outcome = 'loss', title, kicker, detail, icon } = {}) {
    if (!overlay || !card || !closeButton) return;

    if (closeTimer) clearTimeout(closeTimer);
    if (transitionTimer) clearTimeout(transitionTimer);
    closeTimer = null;
    transitionTimer = null;

    if (overlay.hidden) previousFocus = document.activeElement;
    const resultType = Object.prototype.hasOwnProperty.call(icons, outcome)
      ? outcome
      : 'loss';

    overlay.classList.remove('is-leaving');
    card.classList.remove('win', 'loss', 'push');
    card.classList.add(resultType);

    document.getElementById('game-result-icon').textContent =
      icon || icons[resultType];
    document.getElementById('game-result-kicker').textContent =
      kicker || defaultKickers[resultType];
    document.getElementById('game-result-title').textContent =
      title || (resultType === 'win'
        ? 'WYGRAŁEŚ'
        : resultType === 'loss'
          ? 'SPRÓBUJ PONOWNIE'
          : 'REMIS');
    document.getElementById('game-result-detail').textContent = detail || '';

    card.querySelectorAll('.game-result-confetti').forEach(
      element => element.remove()
    );

    if (resultType === 'win') {
      const colors = ['#facc15', '#22c55e', '#38bdf8', '#f472b6', '#fb7185'];
      for (let index = 0; index < 28; index++) {
        const confetti = document.createElement('i');
        confetti.className = 'game-result-confetti';
        confetti.style.setProperty('--x', `${Math.random() * 100}%`);
        confetti.style.setProperty(
          '--duration',
          `${1.4 + Math.random() * 1.1}s`
        );
        confetti.style.setProperty('--delay', `${Math.random() * 0.45}s`);
        confetti.style.background = colors[index % colors.length];
        card.append(confetti);
      }
    }

    overlay.removeAttribute('aria-hidden');
    overlay.hidden = false;
    closeButton.focus({ preventScroll: true });
    closeTimer = setTimeout(closeGameResult, 5000);
  }

  closeButton.addEventListener('click', closeGameResult);
  overlay.addEventListener('click', event => {
    if (event.target === overlay) closeGameResult();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !overlay.hidden) closeGameResult();
  });

  window.showGameResult = showGameResult;
})();
