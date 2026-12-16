(() => {
  'use strict';

  const SLOT_SYMBOLS = ['7️⃣', '🍒', '🍋', '🔔', '💎'];
  const RESULT_PAUSE_MS = 900;

  function randomSymbol() {
    return SLOT_SYMBOLS[Math.floor(Math.random() * SLOT_SYMBOLS.length)];
  }

  function getMultiplier(symbols) {
    if (symbols.every(symbol => symbol === '7️⃣')) return 10;
    if (symbols.every(symbol => symbol === symbols[0])) return 5;
    if (symbols.filter(symbol => symbol === '7️⃣').length >= 2) return 2;
    return 0;
  }

  window.initSlots = function initSlots(root, options = {}) {
    if (!root || typeof window.createSlotsAnimation !== 'function') {
      throw new Error('Nie można uruchomić automatu slotowego.');
    }

    const getBalance = options.getBalance || (() => null);
    const isLocked = options.isLocked || (() => false);
    const onSpinStart = options.onSpinStart || (() => {});
    const onSpinComplete = options.onSpinComplete || (() => {});
    const onSpinCancel = options.onSpinCancel || (() => {});
    const onError = options.onError || (() => {});
    const onBack = options.onBack || (() => {});

    root.innerHTML = `
      <div class="section-heading">
        <h2>Slots 777</h2>
        <div class="actions">
          <button class="secondary" type="button" data-slots-back>← Menu</button>
        </div>
      </div>

      <div class="slots-stage" aria-label="Automat sloty 777">
        <div class="slot-machine-frame">
          <div class="reels-container" aria-label="Wynik losowania" aria-live="polite">
            ${SLOT_SYMBOLS.slice(0, 3).map((symbol, index) =>
              `<div class="slot-reel" data-slot-reel="${index}">
                <div class="slot-reel-track">
                  <span class="slot-symbol">${SLOT_SYMBOLS[(index + 1) % SLOT_SYMBOLS.length]}</span>
                  <span class="slot-symbol">${symbol}</span>
                  <span class="slot-symbol">${SLOT_SYMBOLS[(index + 2) % SLOT_SYMBOLS.length]}</span>
                </div>
              </div>`
            ).join('')}
          </div>
        </div>
      </div>

      <form data-slots-form>
        <fieldset class="slots-fields">
          <label>
            Stawka (1–1000 żetonów)
            <input data-slots-bet type="number" min="1" max="1000" step="1" value="10" required>
          </label>
        </fieldset>

        <p class="muted small">
          Tabela wygranych: 3× 7️⃣ (10×), 3 takie same (5×), 2× 7️⃣ (2×).
        </p>

        <div class="slots-options">
          <label class="slots-toggle">
            <input data-slots-auto type="checkbox">
            Auto-spin
          </label>
          <label class="slots-toggle">
            <input data-slots-turbo type="checkbox">
            Turbo
          </label>
        </div>

        <button data-slots-spin type="submit">Zakręć slotami</button>
      </form>

      <p class="result slots-result" data-slots-result aria-live="polite"></p>
      <p class="muted small slots-feedback" data-slots-feedback role="status" aria-live="polite"></p>

      <section class="slots-history" aria-labelledby="slots-history-title">
        <h3 id="slots-history-title">Twoje ostatnie 20 spinów</h3>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Czas</th>
                <th>Wynik</th>
                <th>Stawka</th>
                <th>Mnożnik</th>
                <th>Wypłata</th>
                <th>Saldo po spinie</th>
              </tr>
            </thead>
            <tbody data-slots-history></tbody>
          </table>
        </div>
        <p class="muted" data-slots-history-empty>Nie masz jeszcze zapisanych spinów.</p>
      </section>
    `;

    const form = root.querySelector('[data-slots-form]');
    const betInput = root.querySelector('[data-slots-bet]');
    const autoInput = root.querySelector('[data-slots-auto]');
    const turboInput = root.querySelector('[data-slots-turbo]');
    const spinButton = root.querySelector('[data-slots-spin]');
    const backButton = root.querySelector('[data-slots-back]');
    const result = root.querySelector('[data-slots-result]');
    const feedback = root.querySelector('[data-slots-feedback]');
    const historyBody = root.querySelector('[data-slots-history]');
    const emptyHistory = root.querySelector('[data-slots-history-empty]');
    const reels = [...root.querySelectorAll('[data-slot-reel]')];

    let spinning = false;
    let destroyed = false;
    let animationCancel = null;
    let autoTimer = null;
    let spinStarted = false;

    function updateControls() {
      const balance = Number(getBalance());
      const bet = Number(betInput.value);
      const validBet = Number.isSafeInteger(bet) &&
        bet >= 1 &&
        bet <= 1000 &&
        Number.isFinite(balance) &&
        balance >= bet;
      const locked = Boolean(isLocked());

      betInput.disabled = spinning;
      backButton.disabled = spinning;
      spinButton.disabled = spinning || locked || !validBet;
      spinButton.textContent = spinning
        ? turboInput.checked ? 'Turbo: kręcenie…' : 'Kręcenie…'
        : 'Zakręć slotami';
      root.classList.toggle('is-spinning', spinning);
      root.classList.toggle('is-turbo', turboInput.checked);
    }

    function renderHistory(rows) {
      const recentSpins = Array.isArray(rows) ? rows.slice(0, 20) : [];
      historyBody.replaceChildren();
      emptyHistory.hidden = recentSpins.length > 0;

      recentSpins.forEach(spin => {
        const row = document.createElement('tr');
        const playedAt = new Date(spin.played_at);
        const values = [
          Number.isNaN(playedAt.getTime())
            ? '—'
            : playedAt.toLocaleString('pl-PL'),
          Array.isArray(spin.symbols) ? spin.symbols.join(' ') : '—',
          spin.bet,
          `×${spin.multiplier}`,
          spin.payout,
          spin.balance_after
        ];

        values.forEach(value => {
          const cell = document.createElement('td');
          cell.textContent = String(value);
          row.append(cell);
        });

        historyBody.append(row);
      });
    }

    function stopAutoSpin() {
      autoInput.checked = false;
      if (autoTimer !== null) {
        window.clearTimeout(autoTimer);
        autoTimer = null;
      }
    }

    function notifyCancel() {
      if (!spinStarted) return;
      spinStarted = false;
      onSpinCancel();
    }

    function scheduleAutoSpin() {
      if (!autoInput.checked || destroyed) return;

      const bet = Number(betInput.value);
      const balance = Number(getBalance());
      if (!Number.isSafeInteger(bet) || bet < 1 || bet > balance) {
        stopAutoSpin();
        feedback.textContent = 'Auto-spin zatrzymano: stawka przekracza dostępne saldo.';
        return;
      }

      autoTimer = window.setTimeout(() => {
        autoTimer = null;
        spin();
      }, 1500);
      feedback.textContent = 'Auto-spin: następne kręcenie za 1,5 s.';
    }

    async function spin(event) {
      if (event) event.preventDefault();
      if (destroyed || spinning || isLocked()) return;

      const bet = Number(betInput.value);
      const balance = Number(getBalance());
      if (
        !Number.isSafeInteger(bet) ||
        bet < 1 ||
        bet > 1000 ||
        !Number.isFinite(balance) ||
        bet > balance
      ) {
        feedback.textContent =
          'Stawka musi wynosić 1–1000 całych żetonów i nie przekraczać salda.';
        updateControls();
        return;
      }

      const turbo = turboInput.checked;
      const symbols = [randomSymbol(), randomSymbol(), randomSymbol()];
      const multiplier = getMultiplier(symbols);
      const outcome = {
        bet,
        symbols,
        multiplier,
        payout: bet * multiplier,
        balanceDelta: bet * multiplier - bet,
        won: multiplier > 0,
        turbo
      };

      spinning = true;
      spinStarted = true;
      result.textContent = '';
      feedback.textContent = '';
      reels.forEach(reel => reel.classList.remove('is-winner'));
      updateControls();

      try {
        onSpinStart({ bet, turbo });
        animationCancel = window.createSlotsAnimation(reels, symbols, {
          symbols: SLOT_SYMBOLS,
          turbo,
          onReelStop: index => {
            reels[index].classList.add('is-stopped');
            window.CasinoAudio?.playReelStop(index);
          }
        });

        window.CasinoAudio?.startReels(animationCancel.durationMs);
        const animationResult = await animationCancel.finished;
        animationCancel = null;
        if (animationResult.cancelled || destroyed) {
          notifyCancel();
          return;
        }

        if (outcome.won) {
          reels.forEach(reel => reel.classList.add('is-winner'));
        }
        // Pozostaw cały układ widoczny po zatrzymaniu ostatniego bębna.
        await new Promise(resolve => window.setTimeout(resolve, RESULT_PAUSE_MS));
        if (destroyed) return;
        reels.forEach(reel => reel.classList.remove('is-stopped'));

        result.textContent = outcome.won
          ? `Wygrana! Wypłata ${outcome.payout} żetonów (mnożnik ×${multiplier}).`
          : `Brak wygranej. Strata: ${bet} żetonów.`;

        if (typeof window.showGameResult === 'function') {
          window.showGameResult({
            outcome: outcome.won ? 'win' : 'loss',
            title: outcome.won ? 'WYGRAŁEŚ' : 'PRZEGRAŁEŚ',
            detail: outcome.won
              ? `Wynik: ${symbols.join(' ')} · Wypłata: ${outcome.payout} żetonów · Zysk: ${outcome.balanceDelta} żetonów.`
              : `Wynik: ${symbols.join(' ')} · Strata: ${outcome.bet} żetonów.`
          });
        }

        await onSpinComplete(outcome);
        spinStarted = false;
      } catch (error) {
        if (animationCancel) {
          animationCancel();
          animationCancel = null;
        }
        notifyCancel();
        feedback.textContent = 'Nie udało się zakończyć spina.';
        onError(error);
      } finally {
        window.CasinoAudio?.stopReels();
        spinning = false;
        updateControls();
      }

      scheduleAutoSpin();
    }

    form.addEventListener('submit', spin);
    betInput.addEventListener('input', updateControls);
    autoInput.addEventListener('change', () => {
      if (!autoInput.checked && autoTimer !== null) {
        window.clearTimeout(autoTimer);
        autoTimer = null;
        feedback.textContent = '';
      }
    });
    turboInput.addEventListener('change', updateControls);
    backButton.addEventListener('click', onBack);

    renderHistory([]);
    updateControls();

    return {
      update() {
        updateControls();
      },
      setHistory(rows) {
        renderHistory(rows);
      },
      destroy() {
        if (destroyed) return;
        destroyed = true;
        stopAutoSpin();
        if (animationCancel) animationCancel();
        notifyCancel();
        form.removeEventListener('submit', spin);
        betInput.removeEventListener('input', updateControls);
        turboInput.removeEventListener('change', updateControls);
        root.replaceChildren();
      }
    };
  };
})();
