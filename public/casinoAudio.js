(() => {
  'use strict';

  const STORAGE_KEY = 'casino-sound';
  let soundEnabled = localStorage.getItem(STORAGE_KEY) !== 'off';
  let audioContext = null;
  let masterGain = null;
  let rouletteTickTimer = null;

  const isNeon = () => document.documentElement.dataset.theme === 'neon';
  const activeSources = new Set();
  let neonBuffer;
  let loading;
  let wheelSource;
  let reelSource;

  // Początek i długość nagrań w neon.wav, w sekundach.
  const clips = {
    wheel: [0, 2.8], reels: [2.8, 2.45], latch: [5.25, 0.3],
    win: [5.55, 1.6], loss: [7.15, 0.85],
    cards: [8, 8.32, 8.64, 8.96].map(offset => [offset, 0.32]),
    push: [9.28, 0.32], button: [9.6, 0.32]
  };

  function loadNeon() {
    if (!isNeon() || loading || neonBuffer) return;
    loading = fetch('/neon.wav?v=1')
      .then(response => {
        if (!response.ok) throw new Error(response.statusText);
        return response.arrayBuffer();
      })
      .then(bytes => new OfflineAudioContext(1, 1, 24000).decodeAudioData(bytes))
      .then(buffer => { neonBuffer = buffer; })
      .catch(error => {
        loading = null;
        console.warn('Nie udało się wczytać efektów Neon Vegas', error);
      });
  }
  loadNeon();

  function startSource(source, start, end, offset = 0) {
    activeSources.add(source);
    source.onended = () => activeSources.delete(source);
    source.start(start, offset);
    source.stop(end);
  }

  // Wycisz również efekty zaplanowane z wyprzedzeniem, np. rozdanie kart.
  function silenceEffects() {
    wheelSource = reelSource = null;
    for (const source of activeSources) source.stop();
    activeSources.clear();
  }

  document.addEventListener('change', event => {
    if (event.target.id !== 'theme') return;
    silenceEffects();
    loadNeon();
  });

  function ensureAudio() {
    if (!soundEnabled) return null;

    if (!audioContext) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return null;

      audioContext = new AudioContextClass();
      masterGain = audioContext.createGain();
      masterGain.gain.value = 1;
      masterGain.connect(audioContext.destination);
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
    if (!context || !masterGain) return;

    const start = context.currentTime + delay;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
    oscillator.connect(gain);
    gain.connect(masterGain);
    startSource(oscillator, start, start + duration);
  }

  function playClip([offset, length], rate = 1, delay = 0, skip = 0) {
    const ctx = ensureAudio();
    if (!ctx || !neonBuffer || skip >= length) return;
    const source = ctx.createBufferSource();
    source.buffer = neonBuffer;
    source.playbackRate.value = rate;
    source.connect(masterGain);
    const start = ctx.currentTime + delay;
    startSource(source, start, start + (length - skip) / rate, offset + skip);
    return source;
  }

  function startReels(durationMs) {
    if (!isNeon()) return;
    // Turbo skraca pracę silnika, bez przyspieszania nagrania trzykrotnie.
    const seconds = durationMs / 1000;
    const rate = Math.min(1.16, clips.reels[1] / seconds);
    reelSource = playClip(clips.reels, rate, 0, Math.max(0, clips.reels[1] - seconds * rate));
  }

  function stopReels() {
    reelSource?.stop();
    reelSource = null;
  }

  function stopRoulette() {
    wheelSource?.stop();
    wheelSource = null;
    if (rouletteTickTimer !== null) {
      window.clearTimeout(rouletteTickTimer);
    }
    rouletteTickTimer = null;
  }

  function startRoulette(duration) {
    stopRoulette();
    if (!soundEnabled) return;

    ensureAudio();
    if (!isNeon()) playTone(110, 0.12, 0.025, 'sawtooth');
    const startedAt = performance.now();

    function tick() {
      if (!soundEnabled) return;
      const progress = Math.min((performance.now() - startedAt) / duration, 1);
      if (progress >= 1) return;

      if (isNeon()) {
        const remaining = (duration - (performance.now() - startedAt)) / 1000;
        if (!wheelSource) {
          wheelSource = playClip(clips.wheel, 1, 0, Math.max(0, clips.wheel[1] - remaining));
        }
        rouletteTickTimer = window.setTimeout(tick, 80);
        return;
      }

      playTone(
        620 - progress * 240,
        0.035,
        0.018 + progress * 0.012,
        'triangle'
      );
      rouletteTickTimer = window.setTimeout(
        tick,
        65 + progress * progress * 170
      );
    }

    tick();
  }

  function playResult(outcome) {
    stopRoulette();
    if (outcome === true) outcome = 'win';
    if (outcome === false) outcome = 'loss';
    if (!soundEnabled) return;
    if (isNeon()) {
      const clip = outcome === 'win' ? clips.win : outcome === 'push' ? clips.push : clips.loss;
      playClip(clip, 1, 0.17);
      return;
    }

    if (outcome === 'win') {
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
    } else if (outcome === 'push') {
      playTone(392, 0.2, 0.045, 'triangle');
      playTone(493.88, 0.28, 0.04, 'triangle', 0.16);
    } else {
      playTone(220, 0.32, 0.06, 'sawtooth');
      playTone(174.61, 0.38, 0.055, 'triangle', 0.22);
      playTone(130.81, 0.55, 0.065, 'sine', 0.48);
    }
  }

  function playReelStop(index = 0) {
    if (isNeon()) {
      playClip(clips.latch, [0.96, 1.04, 0.91][index]);
      return;
    }
    playTone(480 + index * 95, 0.08, 0.04, 'triangle');
  }

  function playCard(index = 0, delay = 0) {
    if (isNeon()) {
      playClip(clips.cards[index % clips.cards.length], 1, delay);
      return;
    }
    const notes = [440, 523.25, 659.25, 783.99];
    playTone(notes[index % notes.length], 0.07, 0.025, 'triangle', delay);
  }

  function playAction() {
    if (isNeon()) {
      playClip(clips.button);
      return;
    }
    playTone(330, 0.06, 0.025, 'triangle');
  }

  function updateToggle() {
    const button = document.getElementById('sound-toggle');
    if (!button) return;
    button.textContent = soundEnabled ? 'Dźwięk: wł.' : 'Dźwięk: wył.';
    button.setAttribute('aria-pressed', String(soundEnabled));
  }

  function setEnabled(enabled, persist = true) {
    soundEnabled = Boolean(enabled);
    if (persist) {
      localStorage.setItem(STORAGE_KEY, soundEnabled ? 'on' : 'off');
    }

    if (audioContext && masterGain) {
      const now = audioContext.currentTime;
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setTargetAtTime(soundEnabled ? 1 : 0, now, 0.015);
    }

    if (!soundEnabled) {
      stopRoulette();
      silenceEffects();
    }

    updateToggle();
    if (soundEnabled) {
      ensureAudio();
      if (isNeon()) return playAction();
      playTone(523.25, 0.08, 0.04, 'triangle');
    }
  }

  const toggle = document.getElementById('sound-toggle');
  if (toggle) {
    updateToggle();
    toggle.addEventListener('click', () => setEnabled(!soundEnabled));
  }

  window.addEventListener('storage', event => {
    if (event.key === STORAGE_KEY) {
      setEnabled(event.newValue !== 'off', false);
    }
  });

  window.CasinoAudio = Object.freeze({
    ensureAudio,
    playAction,
    playCard,
    startReels,
    stopReels,
    playReelStop,
    playResult,
    startRoulette,
    stopRoulette
  });
})();
