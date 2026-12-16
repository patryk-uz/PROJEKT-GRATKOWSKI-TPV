(() => {
  'use strict';

  const STORAGE_KEY = 'casino-sound';
  let soundEnabled = localStorage.getItem(STORAGE_KEY) !== 'off';
  let audioContext = null;
  let masterGain = null;
  let rouletteTickTimer = null;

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
    oscillator.start(start);
    oscillator.stop(start + duration);
  }

  function stopRoulette() {
    if (rouletteTickTimer !== null) {
      window.clearTimeout(rouletteTickTimer);
    }
    rouletteTickTimer = null;
  }

  function startRoulette(duration) {
    stopRoulette();
    if (!soundEnabled) return;

    ensureAudio();
    playTone(110, 0.12, 0.025, 'sawtooth');
    const startedAt = performance.now();

    function tick() {
      if (!soundEnabled) return;
      const progress = Math.min((performance.now() - startedAt) / duration, 1);
      if (progress >= 1) return;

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
    playTone(480 + index * 95, 0.08, 0.04, 'triangle');
  }

  function playCard(index = 0, delay = 0) {
    const notes = [440, 523.25, 659.25, 783.99];
    playTone(notes[index % notes.length], 0.07, 0.025, 'triangle', delay);
  }

  function playAction() {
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
    }

    updateToggle();
    if (soundEnabled) {
      ensureAudio();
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
    playReelStop,
    playResult,
    startRoulette,
    stopRoulette
  });
})();
