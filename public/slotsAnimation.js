(() => {
  'use strict';

  const clamp = value => Math.min(Math.max(value, 0), 1);
  const easeOutCubic = value => 1 - Math.pow(1 - value, 3);

  window.createSlotsAnimation = function createSlotsAnimation(
    reels,
    resultSymbols,
    options = {}
  ) {
    const symbols = options.symbols;
    if (
      !Array.isArray(reels) ||
      reels.length === 0 ||
      !Array.isArray(resultSymbols) ||
      resultSymbols.length !== reels.length ||
      !Array.isArray(symbols) ||
      symbols.length === 0 ||
      typeof window.requestAnimationFrame !== 'function' ||
      typeof window.cancelAnimationFrame !== 'function'
    ) {
      throw new TypeError('Nieprawidłowe dane animacji bębnów.');
    }

    const turbo = Boolean(options.turbo);
    const onReelStop = options.onReelStop || (() => {});
    const reducedMotion = window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const duration = reducedMotion
      ? turbo ? 500 : 1100
      : turbo ? 550 : 1750;
    const stagger = reducedMotion
      ? turbo ? 90 : 260
      : turbo ? 100 : 340;
    const stepsPerReel = reducedMotion
      ? turbo ? 12 : 18
      : turbo ? 14 : 28;

    let frameId = null;
    let startedAt = null;
    let cancelled = false;
    let resolved = false;
    const stopped = new Set();
    const lastSteps = reels.map(() => 0);
    let resolveFinished;

    const finished = new Promise(resolve => {
      resolveFinished = resolve;
    });

    function createTrack(reel, resultSymbol) {
      let track = reel.querySelector('.slot-reel-track');
      if (!track) {
        track = document.createElement('div');
        track.className = 'slot-reel-track';
        reel.replaceChildren(track);
      }

      const currentCells = track.querySelectorAll('.slot-symbol');
      const currentSymbol = reel.dataset.currentSymbol ||
        currentCells[Math.floor(currentCells.length / 2)]?.textContent ||
        symbols[0];
      const fragment = document.createDocumentFragment();

      for (let step = 0; step < stepsPerReel + 3; step++) {
        const cell = document.createElement('span');
        cell.className = 'slot-symbol';
        cell.textContent = step === 1
          ? currentSymbol
          : step === stepsPerReel + 1
            ? resultSymbol
            : symbols[Math.floor(Math.random() * symbols.length)];
        fragment.append(cell);
      }

      track.replaceChildren(fragment);
      track.style.transform = '';
      return track;
    }

    const tracks = reels.map((reel, index) =>
      createTrack(reel, resultSymbols[index])
    );

    function finish(result) {
      if (resolved) return;
      resolved = true;
      resolveFinished(result);
    }

    function tick(timestamp) {
      if (cancelled) return;
      if (startedAt === null) startedAt = timestamp;

      const elapsed = timestamp - startedAt;
      let allStopped = true;

      reels.forEach((reel, index) => {
        const reelElapsed = elapsed - index * stagger;
        if (reelElapsed < 0) {
          allStopped = false;
          return;
        }

        const progress = duration === 0
          ? 1
          : clamp(reelElapsed / duration);

        if (progress < 1) {
          allStopped = false;
          const position = easeOutCubic(progress) * stepsPerReel;
          const step = Math.floor(position);
          if (step !== lastSteps[index]) {
            lastSteps[index] = step;
            options.onReelStep?.(index, progress);
          }
          const symbolHeight = (reel.clientHeight || 216) / 3;
          tracks[index].style.transform =
            `translate3d(0, ${-position * symbolHeight}px, 0)`;
          reel.classList.add('is-spinning');
          return;
        }

        const symbolHeight = (reel.clientHeight || 216) / 3;
        tracks[index].style.transform =
          `translate3d(0, ${-stepsPerReel * symbolHeight}px, 0)`;
        reel.dataset.currentSymbol = resultSymbols[index];
        reel.classList.remove('is-spinning');

        if (!stopped.has(index)) {
          stopped.add(index);
          onReelStop(index);
        }
      });

      if (allStopped) {
        finish({ cancelled: false });
        return;
      }

      frameId = window.requestAnimationFrame(tick);
    }

    function cancel() {
      if (cancelled || resolved) return;
      cancelled = true;

      if (frameId !== null) {
        window.cancelAnimationFrame(frameId);
        frameId = null;
      }

      reels.forEach(reel => {
        reel.classList.remove('is-spinning');
      });
      tracks.forEach((track, index) => {
        const cells = [symbols[1] || symbols[0],
          reels[index].dataset.currentSymbol || symbols[0],
          symbols[2] || symbols[0]];
        track.replaceChildren(...cells.map(symbol => {
          const cell = document.createElement('span');
          cell.className = 'slot-symbol';
          cell.textContent = symbol;
          return cell;
        }));
        track.style.transform = '';
      });

      finish({ cancelled: true });
    }

    cancel.finished = finished;
    frameId = window.requestAnimationFrame(tick);
    return cancel;
  };
})();
