(() => {
  'use strict';

  // European roulette wheel order and red-number lookup.
  const REDS = [
    1, 3, 5, 7, 9, 12, 14, 16, 18,
    19, 21, 23, 25, 27, 30, 32, 34, 36
  ];
  const EUROPEAN_ORDER = [
    0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23,
    10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26
  ];
  const LABELS = {
    red: 'Czerwone',
    black: 'Czarne',
    even: 'Parzyste',
    odd: 'Nieparzyste',
    number: 'Numer'
  };

  window.initRoulette = function initRoulette(panel, options = {}) {
    const $ = id => panel.querySelector('#' + id);
    const client = options.client;
    const rpc = options.rpc || ((name, args) => client.rpc(name, args));
    const getBalance = options.getBalance || (() => null);
    const isLocked = options.isLocked || (() => false);
    const onBusyChange = options.onBusyChange || (() => {});
    const onStatus = options.onStatus || (() => {});
    const onError = options.onError || (error =>
      onStatus(error?.message || 'Wystąpił błąd.')
    );
    const onRoundComplete = options.onRoundComplete || (() => {});
    const onBack = options.onBack || (() => {});

    let user = null;
    let pending = null;
    let busy = false;
    let generation = 0;
    let wheelRotation = 0;
    let audioContext = null;
    let rouletteTickTimer = null;
    let soundEnabled = localStorage.getItem('casino-sound') !== 'off';

    // Audio feedback for the wheel and round result.
    function ensureAudio() {
      if (!soundEnabled) return null;
      if (!audioContext) {
        const AudioContextClass =
          window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return null;
        audioContext = new AudioContextClass();
      }
      if (audioContext.state === 'suspended') {
        audioContext.resume().catch(() => {});
      }
      return audioContext;
    }

    function playTone(
      frequency,
      duration,
      volume = 0.05,
      type = 'triangle',
      delay = 0
    ) {
      const context = ensureAudio();
      if (!context) return;
      const start = context.currentTime + delay;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = type;
      oscillator.frequency.setValueAtTime(frequency, start);
      gain.gain.setValueAtTime(volume, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + duration);
    }

    function stopRouletteSound() {
      if (rouletteTickTimer) clearTimeout(rouletteTickTimer);
      rouletteTickTimer = null;
    }

    function startRouletteSound(duration) {
      stopRouletteSound();
      if (!soundEnabled) return;
      ensureAudio();
      playTone(110, 0.12, 0.025, 'sawtooth');
      const startedAt = performance.now();
      function tick() {
        if (!soundEnabled) return;
        const elapsed = performance.now() - startedAt;
        const progress = Math.min(elapsed / duration, 1);
        if (progress >= 1) return;
        playTone(
          620 - progress * 240,
          0.035,
          0.018 + progress * 0.012,
          'triangle'
        );
        rouletteTickTimer = setTimeout(
          tick,
          65 + progress * progress * 170
        );
      }
      tick();
    }

    function playResultSound(won) {
      stopRouletteSound();
      if (!soundEnabled) return;
      if (won) {
        [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5].forEach(
          (frequency, index) => {
            playTone(
              frequency,
              index >= 3 ? 0.42 : 0.28,
              0.075,
              index % 2 ? 'triangle' : 'square',
              index * 0.11
            );
          }
        );
        playTone(1046.5, 0.9, 0.035, 'sine', 0.62);
      } else {
        playTone(220, 0.32, 0.06, 'sawtooth');
        playTone(174.61, 0.38, 0.055, 'triangle', 0.22);
        playTone(130.81, 0.55, 0.065, 'sine', 0.48);
      }
    }

    // Show roulette outcome using the shared full-screen result overlay.
    function showResult(row, bet) {
      const payout = Number(row.payout);
      const staked = Number(row.bet ?? bet);
      const won = payout > staked;
      const lost = payout === 0;
      const profit = payout - staked;
      window.showGameResult({
        outcome: won ? 'win' : lost ? 'loss' : 'push',
        icon: won ? '🏆' : lost ? '💔' : '➖',
        kicker: won ? 'Zwycięstwo!' : lost ? 'Przegrana' : 'Bez zysku',
        title: won ? 'WYGRAŁEŚ' : lost ? 'PRZEGRAŁEŚ' : 'REMIS',
        detail: `Wynik: ${row.result} · ${
          won
            ? `Zysk: ${profit} żetonów`
            : lost
              ? `Strata: ${staked} żetonów`
              : 'Saldo bez zmian'
        } · Saldo: ${row.balance_after}`
      });
    }

    function updateSoundButton() {
      const button = $('sound-toggle');
      button.textContent = soundEnabled ? 'Dźwięk: wł.' : 'Dźwięk: wył.';
      button.setAttribute('aria-pressed', String(soundEnabled));
    }

    function buildWheel() {
      const wheel = $('roulette-wheel');
      const numbers = $('roulette-numbers');
      const segment = 360 / EUROPEAN_ORDER.length;
      const gradient = EUROPEAN_ORDER.map((number, index) => {
        const color = number === 0
          ? '#16a34a'
          : REDS.includes(number)
            ? '#dc2626'
            : '#111827';
        const start = (index * segment).toFixed(4);
        const end = ((index + 1) * segment).toFixed(4);
        return `${color} ${start}deg ${end}deg`;
      }).join(',');
      wheel.style.background =
        `conic-gradient(from -${(segment / 2).toFixed(4)}deg,${gradient})`;
      EUROPEAN_ORDER.forEach((number, index) => {
        const element = document.createElement('span');
        const color = number === 0
          ? 'green'
          : REDS.includes(number)
            ? 'red'
            : 'black';
        element.className = `roulette-number ${color}`;
        element.textContent = String(number);
        const angle = (index * segment - 90) * Math.PI / 180;
        element.style.left = `${50 + Math.cos(angle) * 42}%`;
        element.style.top = `${50 + Math.sin(angle) * 42}%`;
        numbers.append(element);
      });
    }

    async function animate(result) {
      const stage = panel.querySelector('.roulette-stage');
      const wheel = $('roulette-wheel');
      const ball = $('roulette-ball');
      const reducedMotion = window.matchMedia(
        '(prefers-reduced-motion: reduce)'
      ).matches;
      const index = EUROPEAN_ORDER.indexOf(Number(result));
      if (index < 0) return;
      const segment = 360 / EUROPEAN_ORDER.length;
      const normalized = ((wheelRotation % 360) + 360) % 360;
      const targetNormalized =
        (((-index * segment) % 360) + 360) % 360;
      const align = (targetNormalized - normalized + 360) % 360;
      const target = wheelRotation +
        (reducedMotion ? align : 5 * 360 + align);
      stage.classList.remove('result-winner');
      panel.querySelectorAll('.roulette-number').forEach(
        element => element.classList.remove('is-winner')
      );
      stage.classList.add('is-spinning');
      const duration = reducedMotion ? 350 : 2800;
      startRouletteSound(duration);
      const ballFrames = [];
      if (reducedMotion) {
        ballFrames.push({ transform: 'rotate(0deg) translateY(-104px)' });
      } else {
        for (let step = 0; step <= 36; step++) {
          const progress = step / 36;
          const eased = 1 - Math.pow(1 - progress, 3);
          ballFrames.push({
            transform: `rotate(${-eased * 7 * 360}deg) translateY(${-104 + progress * 40}px)`
          });
        }
      }
      ball.style.opacity = '1';
      const ballAnimation = ball.animate(
        ballFrames,
        {
          duration,
          easing: 'cubic-bezier(.16,.72,.18,1)',
          fill: 'forwards'
        }
      );
      const animation = wheel.animate([
        { transform: `rotate(${wheelRotation}deg)` },
        { transform: `rotate(${target}deg)` }
      ], {
        duration,
        easing: 'cubic-bezier(.12,.68,.08,1)',
        fill: 'forwards'
      });
      await Promise.all([
        animation.finished.catch(() => {}),
        ballAnimation.finished.catch(() => {})
      ]);
      wheelRotation = target;
      wheel.style.transform = `rotate(${wheelRotation}deg)`;
      animation.cancel();
      ballAnimation.cancel();
      ball.style.opacity = '0';
      stage.classList.remove('is-spinning');
      stage.classList.add('result-winner');
      const winner = [...panel.querySelectorAll('.roulette-number')].find(
        element => element.textContent === String(result)
      );
      if (winner) winner.classList.add('is-winner');
      setTimeout(() => stage.classList.remove('result-winner'), 1000);
    }

    // Session and pending-round state.
    function update() {
      const locked = busy || isLocked() || !user;
      const currentBalance = getBalance();
      const balance = currentBalance == null ? NaN : Number(currentBalance);
      $('bet-fields').disabled =
        locked || !!pending || !Number.isFinite(balance);
      $('spin').disabled = locked || (!Number.isFinite(balance) && !pending);
      $('spin').textContent = busy
        ? 'Sprawdzam…'
        : pending
          ? 'Sprawdź poprzedni zakład'
          : 'Zakręć';
    }

    const storageKey = () =>
      user ? `casino-pending-${user.id}` : null;

    function setUser(nextUser) {
      generation++;
      busy = false;
      onBusyChange(false);
      user = nextUser || null;
      pending = null;
      if (user) {
        try {
          const saved = JSON.parse(
            localStorage.getItem(storageKey()) || 'null'
          );
          if (saved && typeof saved.p_request_id === 'string') {
            pending = saved;
          }
        } catch (_) {
          onStatus(
            'Nie można odczytać pamięci poprzednich prób. ' +
            'Upewnij się, że przeglądarka pozwala zapisywać dane strony.'
          );
        }
      }
      update();
      return Boolean(pending);
    }

    // Submit and settle a roulette bet through Supabase.
    async function spin(event) {
      event.preventDefault();
      if (busy || isLocked() || !user) return;
      ensureAudio();
      const bet = Number($('bet').value);
      const type = $('bet-type').value;
      const number = Number($('number').value);
      const currentBalance = getBalance();
      const balance = currentBalance == null ? NaN : Number(currentBalance);
      if (
        !pending &&
        (
          !Number.isSafeInteger(bet) ||
          bet < 1 ||
          bet > 1000 ||
          !Number.isFinite(balance) ||
          bet > balance
        )
      ) {
        onStatus(
          'Stawka musi wynosić 1–1000 całych żetonów i nie przekraczać salda.'
        );
        return;
      }
      if (
        !pending &&
        type === 'number' &&
        (!Number.isInteger(number) || number < 0 || number > 36)
      ) {
        onStatus('Wybierz numer od 0 do 36.');
        return;
      }
      const expected = generation;
      const key = storageKey();
      busy = true;
      onBusyChange(true);
      update();
      onStatus('Rozliczanie zakładu…');
      try {
        if (!pending) {
          const request = {
            p_request_id: crypto.randomUUID(),
            p_bet: bet,
            p_type: type,
            p_number: type === 'number' ? number : null
          };
          localStorage.setItem(key, JSON.stringify(request));
          pending = request;
        }
        const result = await rpc('casino_spin', pending);
        if (expected !== generation) return;
        if (result.error) {
          if (
            result.error.code &&
            (
              /^[0-9A-Z]{5}$/.test(result.error.code) ||
              result.error.code.startsWith('PGRST')
            )
          ) {
            localStorage.removeItem(key);
            pending = null;
          }
          throw result.error;
        }
        const row = result.data;
        localStorage.removeItem(key);
        pending = null;
        await animate(row.result);
        const won = Number(row.payout) > Number(row.bet ?? bet);
        playResultSound(won);
        showResult(row, bet);
        const color = row.result === 0
          ? 'zielony'
          : REDS.includes(row.result)
            ? 'czerwony'
            : 'czarny';
        $('result').textContent =
          `Wynik: ${row.result} (${color}). ` +
          `Wypłata: ${row.payout} żetonów. ` +
          `Zmiana salda: ${row.payout - row.bet}.`;
        onStatus('');
        await onRoundComplete(row);
      } catch (error) {
        if (expected === generation) {
          const retryMessage = pending
            ? ' Kliknij „Sprawdź poprzedni zakład”, aby sprawdzić ' +
              'tę samą rundę bez ponownego obciążenia.'
            : '';
          onError(
            new Error(
              (error?.message || 'Nie udało się rozliczyć zakładu.') +
              retryMessage
            )
          );
        }
      } finally {
        if (expected === generation) {
          busy = false;
          onBusyChange(false);
          update();
        }
      }
    }

    buildWheel();
    updateSoundButton();
    $('bet-type').addEventListener('change', () => {
      $('number-label').hidden = $('bet-type').value !== 'number';
    });
    $('bet-form').addEventListener('submit', spin);
    $('back').addEventListener('click', onBack);
    $('sound-toggle').addEventListener('click', () => {
      soundEnabled = !soundEnabled;
      localStorage.setItem(
        'casino-sound',
        soundEnabled ? 'on' : 'off'
      );
      updateSoundButton();
      if (soundEnabled) {
        ensureAudio();
        playTone(523.25, 0.08, 0.04, 'triangle');
      } else {
        stopRouletteSound();
      }
    });
    return {
      setUser,
      update,
      ensureAudio,
      playResultSound,
      formatBetType: type => LABELS[type] || type
    };
  };
})();
