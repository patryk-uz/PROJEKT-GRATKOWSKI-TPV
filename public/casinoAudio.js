(() => {
  'use strict';

  const STORAGE_KEY = 'casino-sound';
  let soundEnabled = localStorage.getItem(STORAGE_KEY) !== 'off';
  let audioContext = null;
  let masterGain = null;
  let rouletteTickTimer = null;

  const isNeon = () => document.documentElement.dataset.theme === 'neon';
  const activeSources = new Set();
  let noiseBuffer;
  let nextReelClick = 0;

  function startSource(source, start, end) {
    activeSources.add(source);
    source.onended = () => activeSources.delete(source);
    source.start(start);
    source.stop(end);
  }

  // Wycisz również efekty zaplanowane z wyprzedzeniem, np. rozdanie kart.
  function silenceEffects() {
    nextReelClick = 0;
    for (const source of activeSources) source.stop();
    activeSources.clear();
  }

  document.getElementById('theme')?.addEventListener('change', silenceEffects);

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

  // Neon: ruch filtra na szumie daje szelest, szybki zjazd oscylatora – uderzenie.
  function effect(kind, from, to, duration, volume, delay = 0, attack = 0.002) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const start = ctx.currentTime + delay;
    const end = start + duration;
    const envelope = ctx.createGain();
    let source, frequency;

    if (kind === 'noise') {
      if (!noiseBuffer) {
        noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const samples = noiseBuffer.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      }
      source = ctx.createBufferSource();
      source.buffer = noiseBuffer;
      source.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 1.4;
      frequency = filter.frequency;
      source.connect(filter);
      filter.connect(envelope);
    } else {
      source = ctx.createOscillator();
      source.type = kind;
      frequency = source.frequency;
      source.connect(envelope);
    }

    frequency.setValueAtTime(from, start);
    frequency.exponentialRampToValueAtTime(to, end);
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(volume, start + attack);
    envelope.gain.exponentialRampToValueAtTime(0.0001, end);
    envelope.connect(masterGain);
    startSource(source, start, end);
  }

  function neonResult(outcome) {
    if (outcome === 'win') {
      // Rozbłysk i kaskada metalicznych zderzeń żetonów.
      effect('noise', 480, 7400, 0.86, 0.24, 0, 0.14);
      effect('sine', 195, 48, 0.36, 0.16);
      for (let i = 0; i < 16; i++) {
        const delay = 0.09 + Math.random() * 0.68;
        const impact = 1600 + Math.random() * 1900;
        effect('sine', impact, impact * 0.94, 0.19, 0.033, delay);
        effect('sine', impact * 1.71, impact * 1.65, 0.09, 0.014, delay);
      }
    } else if (outcome === 'push') {
      effect('noise', 3800, 870, 0.24, 0.23);
      effect('sine', 890, 360, 0.09, 0.06, 0.085);
    } else {
      // Krótkie wygaszenie z basowym impulsem.
      effect('triangle', 370, 54, 0.58, 0.11, 0, 0.025);
      effect('noise', 2700, 180, 0.52, 0.22, 0, 0.04);
      effect('sine', 144, 43, 0.32, 0.13, 0.18);
    }
  }

  function playReelStep(index, progress) {
    if (!isNeon() || !soundEnabled || !audioContext) return;
    // Kilka bębnów może przekroczyć granicę symbolu w tej samej klatce.
    const now = audioContext.currentTime;
    if (now < nextReelClick) return;
    nextReelClick = now + 0.026;
    effect('noise', 4600 - progress * 2300, 940, 0.046, 0.16);
    effect('triangle', 760 + index * 75, 190, 0.04, 0.048);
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
    if (isNeon()) {
      effect('sine', 270, 55, 0.22, 0.14);
      effect('noise', 650, 3800, Math.min(0.45, duration / 1000), 0.2, 0, 0.06);
    } else {
      playTone(110, 0.12, 0.025, 'sawtooth');
    }
    const startedAt = performance.now();

    function tick() {
      if (!soundEnabled) return;
      const progress = Math.min((performance.now() - startedAt) / duration, 1);
      if (progress >= 1) return;

      if (isNeon()) {
        const speed = 1 - progress;
        const gap = 34 + 172 * progress ** 3;
        effect('noise', 1700 + 2400 * speed, 480, gap / 480, 0.12);
        effect('sine', 1450 + 680 * speed, 560, 0.055, 0.055);
        effect('sine', 380, 125, 0.074, 0.045 + progress * 0.04);
        rouletteTickTimer = window.setTimeout(tick, gap);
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
    if (isNeon()) return neonResult(outcome);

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
      effect('sine', 235, 48, 0.18, 0.15);
      effect('noise', 5300, 620, 0.115, 0.29);
      effect('triangle', 1800 + index * 180, 320, 0.081, 0.065, 0.016);
      return;
    }
    playTone(480 + index * 95, 0.08, 0.04, 'triangle');
  }

  function playCard(index = 0, delay = 0) {
    if (isNeon()) {
      effect('noise', 1300 + index * 120, 6900, 0.126, 0.21, delay, 0.035);
      effect('noise', 4200, 650, 0.078, 0.22, delay + 0.052);
      effect('sine', 410, 95, 0.08, 0.08, delay + 0.056);
      return;
    }
    const notes = [440, 523.25, 659.25, 783.99];
    playTone(notes[index % notes.length], 0.07, 0.025, 'triangle', delay);
  }

  function playAction() {
    if (isNeon()) {
      effect('sine', 960, 155, 0.085, 0.085);
      effect('noise', 3100, 850, 0.062, 0.15);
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
    playReelStep,
    playReelStop,
    playResult,
    startRoulette,
    stopRoulette
  });
})();
