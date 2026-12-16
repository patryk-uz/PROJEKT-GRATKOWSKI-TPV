
/* Ruletka rozlicza wynik i saldo przez funkcje Supabase. */
(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const status = message => {
    $('status').textContent = message || '';
  };

  if (!window.supabase || typeof window.supabase.createClient !== 'function') {
    status('Nie udało się wczytać biblioteki Supabase. Wgraj folder public/vendor i odśwież stronę.');
    return;
  }

  const client = window.supabase.createClient(
    'https://tnpvcbdoocdxsepauzdm.supabase.co',
    'sb_publishable_hcSnixt194jfNd00iaFHEA_0N4IHhzF'
  );

  const reds = [1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36];
  const europeanOrder = [0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26];

  const labels = {
    red: 'Czerwone',
    black: 'Czarne',
    even: 'Parzyste',
    odd: 'Nieparzyste',
    number: 'Numer'
  };

  let user = null;
  let balance = null;
  let pending = null;
  let busy = false;
  let authBusy = false;
  let generation = 0;

  let wheelRotation = 0;
  let audioContext = null;
  let rouletteTickTimer = null;
  let soundEnabled = localStorage.getItem('casino-sound') !== 'off';
  let rouletteOverlayTimer = null;

  function ensureAudio() {
    if (!soundEnabled) return null;

    if (!audioContext) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return null;
      audioContext = new AudioContextClass();
    }

    if (audioContext.state === 'suspended') {
      audioContext.resume().catch(() => {});
    }

    return audioContext;
  }

  function playTone(frequency, duration, volume = 0.05, type = 'triangle', delay = 0) {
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

      const nextDelay = 65 + progress * progress * 170;
      rouletteTickTimer = setTimeout(tick, nextDelay);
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

  function closeRouletteResult() {
    const overlay = $('roulette-overlay');
    if (overlay.hidden) return;

    if (rouletteOverlayTimer) clearTimeout(rouletteOverlayTimer);
    rouletteOverlayTimer = null;

    overlay.classList.add('is-leaving');

    setTimeout(() => {
      overlay.classList.remove('is-leaving');
      overlay.hidden = true;
      overlay.setAttribute('aria-hidden', 'true');
    }, 220);
  }

  function showRouletteResult(row, bet) {
    const payout = Number(row.payout);
    const staked = Number(row.bet ?? bet);
    const won = payout > staked;
    const lost = payout === 0;
    const overlay = $('roulette-overlay');
    const card = $('roulette-overlay-card');
    const profit = payout - staked;

    if (rouletteOverlayTimer) clearTimeout(rouletteOverlayTimer);

    overlay.classList.remove('is-leaving');
    card.classList.remove('win', 'loss');
    card.classList.add(won ? 'win' : 'loss');

    $('roulette-overlay-icon').textContent =
      won ? '🏆' : lost ? '💔' : '➖';

    $('roulette-overlay-kicker').textContent =
      won ? 'Zwycięstwo!' : lost ? 'Przegrana' : 'Bez zysku';

    $('roulette-overlay-title').textContent =
      won ? 'WYGRAŁEŚ' : lost ? 'SPRÓBUJ PONOWNIE' : 'RUNDY REMIS';

    $('roulette-overlay-detail').textContent =
      `Wynik: ${row.result} · ${
        won
          ? `Zysk: ${profit} żetonów`
          : lost
            ? `Strata: ${staked} żetonów`
            : 'Saldo bez zmian'
      } · Saldo: ${row.balance_after}`;

    card.querySelectorAll('.roulette-confetti').forEach(
      element => element.remove()
    );

    if (won) {
      const colors = ['#facc15', '#22c55e', '#38bdf8', '#f472b6', '#fb7185'];

      for (let index = 0; index < 28; index++) {
        const confetti = document.createElement('i');
        confetti.className = 'roulette-confetti';

        confetti.style.setProperty('--x', `${Math.random() * 100}%`);
        confetti.style.setProperty('--duration', `${1.4 + Math.random() * 1.1}s`);
        confetti.style.setProperty('--delay', `${Math.random() * 0.45}s`);
        confetti.style.background = colors[index % colors.length];

        card.append(confetti);
      }
    }

    overlay.removeAttribute('aria-hidden');
    overlay.hidden = false;

    $('roulette-overlay-close').focus({ preventScroll: true });
    rouletteOverlayTimer = setTimeout(closeRouletteResult, 3800);
  }

  function updateSoundButton() {
    const button = $('sound-toggle');
    if (!button) return;

    button.textContent = soundEnabled ? 'Dźwięk: wł.' : 'Dźwięk: wył.';
    button.setAttribute('aria-pressed', String(soundEnabled));
  }

  function buildRouletteWheel() {
    const wheel = $('roulette-wheel');
    const numbers = $('roulette-numbers');
    const segment = 360 / europeanOrder.length;

    const gradient = europeanOrder.map((number, index) => {
      const color =
        number === 0
          ? '#16a34a'
          : reds.includes(number)
            ? '#dc2626'
            : '#111827';

      const start = (index * segment).toFixed(4);
      const end = ((index + 1) * segment).toFixed(4);

      return `${color} ${start}deg ${end}deg`;
    }).join(',');

    wheel.style.background =
      `conic-gradient(from -${(segment / 2).toFixed(4)}deg,${gradient})`;

    europeanOrder.forEach((number, index) => {
      const element = document.createElement('span');

      element.className =
        'roulette-number ' +
        (number === 0 ? 'green' : reds.includes(number) ? 'red' : 'black');

      element.textContent = String(number);

      const angle = (index * segment - 90) * Math.PI / 180;

      element.style.left = `${50 + Math.cos(angle) * 42}%`;
      element.style.top = `${50 + Math.sin(angle) * 42}%`;

      numbers.append(element);
    });
  }

  async function animateRoulette(result) {
    const stage = document.querySelector('.roulette-stage');
    const wheel = $('roulette-wheel');
    const ball = $('roulette-ball');

    const reducedMotion =
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const index = europeanOrder.indexOf(Number(result));
    if (index < 0) return;

    const segment = 360 / europeanOrder.length;
    const normalized = ((wheelRotation % 360) + 360) % 360;
    const targetNormalized = (((-index * segment) % 360) + 360) % 360;
    const align = (targetNormalized - normalized + 360) % 360;

    const target =
      wheelRotation + (reducedMotion ? align : 5 * 360 + align);

    stage.classList.remove('result-winner');

    [...document.querySelectorAll('.roulette-number')].forEach(
      element => element.classList.remove('is-winner')
    );

    stage.classList.add('is-spinning');

    const duration = reducedMotion ? 350 : 2800;
    startRouletteSound(duration);

    const ballFrames = [];

    if (reducedMotion) {
      ballFrames.push({
        transform: 'rotate(0deg) translateY(-104px)'
      });
    } else {
      for (let step = 0; step <= 36; step++) {
        const progress = step / 36;
        const eased = 1 - Math.pow(1 - progress, 3);

        const angle = -eased * 7 * 360;
        const radius = 104 - progress * 40;

        ballFrames.push({
          transform: `rotate(${angle}deg) translateY(${-radius}px)`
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

    const animation = wheel.animate(
      [
        { transform: `rotate(${wheelRotation}deg)` },
        { transform: `rotate(${target}deg)` }
      ],
      {
        duration,
        easing: 'cubic-bezier(.12,.68,.08,1)',
        fill: 'forwards'
      }
    );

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

    const winner = [...document.querySelectorAll('.roulette-number')]
      .find(element => element.textContent === String(result));

    if (winner) winner.classList.add('is-winner');

    setTimeout(() => stage.classList.remove('result-winner'), 1000);
  }

  buildRouletteWheel();
  updateSoundButton();

  const key = () => 'casino-pending-' + user.id;

  const message = error => {
    const text = error?.message ||
      'Nie udało się połączyć. Spróbuj ponownie.';

    if (text.includes('Invalid login credentials')) {
      return 'Niepoprawny e-mail lub hasło.';
    }

    if (text.includes('Email not confirmed')) {
      return 'Najpierw potwierdź adres e-mail.';
    }

    if (text.includes('Email address not authorized')) {
      return 'Supabase nie może wysłać wiadomości na ten adres. Administrator musi skonfigurować SMTP lub utworzyć konto testowe w panelu.';
    }

    if (text.includes('Failed to fetch')) {
      return 'Brak połączenia z Supabase. Sprawdź internet i spróbuj ponownie.';
    }

    return text;
  };

  async function limited(promise) {
    let timer;

    try {
      return await Promise.race([
        promise,
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(
              'Przekroczono czas oczekiwania na Supabase. Spróbuj ponownie.'
            )),
            15000
          );
        })
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  function controls() {
    $('bet-fields').disabled = busy || !!pending || balance === null;
    $('spin').disabled = busy || (balance === null && !pending);

    $('spin').textContent = busy
      ? 'Sprawdzam…'
      : pending
        ? 'Sprawdź poprzedni zakład'
        : 'Zakręć';

    $('refresh').disabled = busy;
    $('logout').disabled = busy;
    $('back').disabled = busy;
    $('login').disabled = authBusy;
    $('signup').disabled = authBusy;
  }

  // Integracja Blackjacka z istniejącym klientem Supabase.
  const blackjack = window.initBlackjack($('blackjack'), {
    client,
    onBalanceChange: () => refresh()
  });

  function showGame(game) {
    $('menu').hidden = game !== 'menu';
    $('roulette').hidden = game !== 'roulette';
    $('slots').hidden = game !== 'slots';
    $('blackjack').hidden = game !== 'blackjack';
  }

  function renderHistory(rows) {
    $('history').replaceChildren();
    $('empty-history').hidden = rows.length > 0;

    rows.forEach(row => {
      const tr = document.createElement('tr');

      [
        new Date(row.played_at).toLocaleString('pl-PL'),
        labels[row.bet_type] || row.bet_type,
        row.bet,
        row.result,
        row.payout,
        row.balance_after
      ].forEach(value => {
        const td = document.createElement('td');
        td.textContent = String(value);
        tr.append(td);
      });

      $('history').append(tr);
    });
  }

  // --- LOBBY MULTIPLAYER (SUPABASE REALTIME PRESENCE) ---
  let lobbyChannel = null;
  let currentRoomCode = null;
  let lobbyMembers = {};

  function initLobbyWidget() {
    if ($('lobby-widget')) return;

    const style = document.createElement('style');

    style.textContent = `
      .lobby-widget {
        position: fixed; top: 24px; right: 24px; z-index: 999;
        display: flex; flex-direction: column; gap: 12px;
        background: rgba(15, 23, 42, 0.9); backdrop-filter: blur(8px);
        padding: 16px 18px; border-radius: 14px;
        border: 1px solid #334155; box-shadow: 0 8px 25px rgba(0,0,0,0.5);
        width: 240px;
      }
      .lobby-header {
        display: flex; justify-content: space-between; align-items: center;
      }
      .lobby-title {
        font-size: 11px; text-transform: uppercase; letter-spacing: 1.4px;
        color: #94a3b8; font-weight: bold;
      }
      .lobby-code-badge {
        background: #1e293b; color: #38bdf8; padding: 3px 8px;
        border-radius: 6px; font-family: monospace; font-weight: bold;
        font-size: 12px; border: 1px solid #38bdf8; cursor: pointer;
      }
      .lobby-controls { display: flex; flex-direction: column; gap: 8px; }
      .lobby-join-row { display: flex; gap: 6px; }
      .lobby-join-row input {
        padding: 7px 10px; font-size: 12px; text-transform: uppercase;
        font-family: monospace;
      }
      .lobby-btn-sm {
        padding: 7px 10px; font-size: 12px; white-space: nowrap;
      }
      .lobby-list { display: flex; flex-direction: column; gap: 10px; }
      .player-row { display: flex; align-items: center; gap: 10px; }
      .player-avatar {
        width: 34px; height: 34px; border-radius: 50%; background: #1e293b;
        border: 2px solid #334155; display: flex; align-items: center;
        justify-content: center; font-size: 15px; flex-shrink: 0;
      }
      .player-row.is-me .player-avatar {
        border-color: #38bdf8; box-shadow: 0 0 10px rgba(56,189,248,0.4);
      }
      .player-info { display: flex; flex-direction: column; min-width: 0; }
      .player-name {
        font-size: 13px; font-weight: 600; color: #f1f5f9;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .player-balance {
        font-size: 12px; color: #4ade80; font-family: monospace;
        font-weight: bold;
      }
      @media (max-width: 768px) {
        .lobby-widget {
          position: static; width: 100%; margin: 16px 0;
        }
      }
    `;

    document.head.append(style);

    const widget = document.createElement('aside');

    widget.id = 'lobby-widget';
    widget.className = 'lobby-widget';
    widget.hidden = true;

    widget.innerHTML = `
      <div class="lobby-header">
        <span class="lobby-title" id="lobby-title">Lobby</span>
        <span class="lobby-code-badge" id="lobby-code-badge" title="Kliknij, aby skopiować kod" hidden></span>
      </div>
      <div class="lobby-controls" id="lobby-controls">
        <button type="button" class="lobby-btn-sm" id="lobby-create-btn">+ Stwórz lobby</button>
        <div class="lobby-join-row">
          <input type="text" id="lobby-code-input" placeholder="KOD (np. A7K9)" maxlength="6">
          <button type="button" class="secondary lobby-btn-sm" id="lobby-join-btn">Dołącz</button>
        </div>
      </div>
      <div class="lobby-list" id="lobby-list"></div>
      <button type="button" class="secondary lobby-btn-sm" id="lobby-leave-btn" hidden>Opuść lobby</button>
    `;

    document.body.append(widget);

    $('lobby-create-btn').addEventListener('click', () => {
      const code = Math.random().toString(36).substring(2, 6).toUpperCase();
      joinLobby(code);
    });

    $('lobby-join-btn').addEventListener('click', () => {
      const code = $('lobby-code-input').value.trim().toUpperCase();
      if (code.length >= 3) joinLobby(code);
    });

    $('lobby-leave-btn').addEventListener('click', leaveLobby);

    $('lobby-code-badge').addEventListener('click', () => {
      if (!currentRoomCode) return;

      navigator.clipboard?.writeText(currentRoomCode);

      const badge = $('lobby-code-badge');
      badge.textContent = 'Skopiowano!';

      setTimeout(() => {
        badge.textContent = `KOD: ${currentRoomCode}`;
      }, 1200);
    });
  }

  async function leaveLobby() {
    if (lobbyChannel) {
      await client.removeChannel(lobbyChannel);
      lobbyChannel = null;
    }

    currentRoomCode = null;
    lobbyMembers = {};
    renderLobby();
  }

  async function joinLobby(code) {
    if (!user) return;

    await leaveLobby();
    currentRoomCode = code;

    lobbyChannel = client.channel(`casino-lobby-${code}`, {
      config: {
        presence: { key: user.id }
      }
    });

    lobbyChannel
      .on('presence', { event: 'sync' }, () => {
        const state = lobbyChannel.presenceState();
        const updated = {};

        Object.keys(state).forEach(uid => {
          const entries = state[uid];

          if (entries && entries.length > 0) {
            updated[uid] = entries[entries.length - 1];
          }
        });

        lobbyMembers = updated;
        renderLobby();
      })
      .subscribe(async status => {
        console.log('Status kanału lobby:', status);

        if (status === 'SUBSCRIBED') {
          await syncMyLobbyState();
        }
      });

    renderLobby();
  }

  async function syncMyLobbyState() {
    if (!lobbyChannel || !user) return;

    const myNick = user.email
      ? user.email.split('@')[0]
      : 'Gracz';

    await lobbyChannel.track({
      user_id: user.id,
      nick: myNick,
      balance: balance,
      joined_at: Date.now()
    });
  }

  function renderLobby() {
    initLobbyWidget();

    const widget = $('lobby-widget');

    if (!user) {
      widget.hidden = true;
      return;
    }

    widget.hidden = false;

    const inRoom = Boolean(currentRoomCode);

    $('lobby-controls').hidden = inRoom;
    $('lobby-leave-btn').hidden = !inRoom;
    $('lobby-code-badge').hidden = !inRoom;

    if (inRoom) {
      $('lobby-code-badge').textContent = `KOD: ${currentRoomCode}`;
    }

    const avatars = ['👑', '🎩', '🕶️', '🎮', '🎲', '🃏'];

    const myNick = user.email
      ? user.email.split('@')[0]
      : 'Ty';

    let players = [];

    if (!inRoom) {
      $('lobby-title').textContent = 'Tryb solo';

      players = [{
        user_id: user.id,
        nick: `${myNick} (Ty)`,
        balance,
        isMe: true
      }];
    } else {
      const listFromRoom = Object.values(lobbyMembers);

      if (!listFromRoom.some(p => p.user_id === user.id)) {
        listFromRoom.unshift({
          user_id: user.id,
          nick: myNick,
          balance
        });
      }

      players = listFromRoom.map(p => ({
        ...p,
        isMe: p.user_id === user.id,
        nick: p.user_id === user.id ? `${p.nick} (Ty)` : p.nick
      }));

      $('lobby-title').textContent = `W lobby (${players.length})`;
    }

    const list = $('lobby-list');
    list.replaceChildren();

    players.forEach((p, idx) => {
      const row = document.createElement('div');
      row.className = `player-row ${p.isMe ? 'is-me' : ''}`;

      const balText =
        p.balance == null
          ? '—'
          : p.balance <= 0
            ? 'BANKRUT'
            : `${p.balance} żet.`;

      row.innerHTML = `
        <div class="player-avatar">${p.isMe ? '👑' : avatars[(idx + 1) % avatars.length]}</div>
        <div class="player-info">
          <span class="player-name">${p.nick}</span>
          <span class="player-balance">${balText}</span>
        </div>
      `;

      list.append(row);
    });
  }

  async function refresh(expected = generation) {
    const result = await limited(client.rpc('casino_open_wallet'));

    if (expected !== generation || !user) return;
    if (result.error) throw result.error;

    balance = Number(result.data);
    $('balance').textContent = String(balance);

    renderLobby();
    syncMyLobbyState();
    controls();

    const history = await limited(
      client.from('casino_rounds')
        .select('request_id,played_at,bet,bet_type,result,payout,balance_after')
        .order('played_at', { ascending: false })
        .limit(20)
    );

    if (expected !== generation || !user) return;
    if (history.error) throw history.error;

    renderHistory(history.data || []);
  }

  async function changeSession(session) {
    const next = session?.user || null;

    if (user && next?.id === user.id) return;

    await leaveLobby();

    user = next;
    generation++;
    balance = null;
    pending = null;
    busy = false;

    $('balance').textContent = '—';
    $('account').textContent = user?.email || '';

    $('auth-panel').hidden = !!user;
    $('game-panel').hidden = !user;

    renderLobby();

    $('result').textContent = '';
    renderHistory([]);

    // Przekazujemy aktualnie zalogowanego gracza do Blackjacka.
    blackjack.setUser(user?.id || null);

    showGame('menu');
    status('');
    controls();

    if (!user) return;

    const expected = generation;

    try {
      const saved = JSON.parse(
        localStorage.getItem(key()) || 'null'
      );

      if (saved && typeof saved.p_request_id === 'string') {
        pending = saved;
        showGame('roulette');
        status(
          'Poprzedni zakład wymaga sprawdzenia. Kliknij „Sprawdź poprzedni zakład”.'
        );
      }
    } catch (_) {
      status(
        'Nie można odczytać pamięci poprzednich prób. Upewnij się, że przeglądarka pozwala zapisywać dane strony.'
      );
    }

    controls();

    try {
      await refresh(expected);
    } catch (e) {
      if (expected === generation) {
        status(message(e));
      }
    }

    // Przywrócenie niedokończonej rundy Blackjacka.
    if (expected === generation && user) {
      try {
        await blackjack.restore();
      } catch (e) {
        console.warn('Nie udało się przywrócić Blackjacka:', e);
      }
    }
  }

  async function authenticate(register) {
    if (authBusy || !$('auth-form').reportValidity()) return;

    authBusy = true;
    controls();
    status('Łączenie…');

    try {
      const credentials = {
        email: $('email').value.trim(),
        password: $('password').value
      };

      const result = await limited(
        register
          ? client.auth.signUp({
              ...credentials,
              options: {
                emailRedirectTo: location.origin + '/'
              }
            })
          : client.auth.signInWithPassword(credentials)
      );

      if (result.error) throw result.error;

      $('password').value = '';

      if (result.data?.session) {
        await changeSession(result.data.session);
      } else {
        status(
          register
            ? 'Sprawdź pocztę i potwierdź adres e-mail. Potem zaloguj się.'
            : 'Sprawdź dane logowania.'
        );
      }
    } catch (e) {
      status(message(e));
    } finally {
      authBusy = false;
      controls();
    }
  }

  async function spin(event) {
    event.preventDefault();

    if (busy || !user) return;
    ensureAudio();

    const bet = Number($('bet').value);
    const type = $('bet-type').value;
    const number = Number($('number').value);

    if (
      !pending &&
      (
        !Number.isSafeInteger(bet) ||
        bet < 1 ||
        bet > 1000 ||
        balance === null ||
        bet > balance
      )
    ) {
      status(
        'Stawka musi wynosić 1–1000 całych żetonów i nie przekraczać salda.'
      );
      return;
    }

    if (
      !pending &&
      type === 'number' &&
      (
        !Number.isInteger(number) ||
        number < 0 ||
        number > 36
      )
    ) {
      status('Wybierz numer od 0 do 36.');
      return;
    }

    const expected = generation;
    const storageKey = key();

    busy = true;
    controls();
    status('Rozliczanie zakładu…');

    try {
      if (!pending) {
        const request = {
          p_request_id: crypto.randomUUID(),
          p_bet: bet,
          p_type: type,
          p_number: type === 'number' ? number : null
        };

        localStorage.setItem(storageKey, JSON.stringify(request));
        pending = request;
      }

      const result = await limited(client.rpc('casino_spin', pending));

      if (expected !== generation) return;

      if (result.error) {
        if (
          result.error.code &&
          (
            /^[0-9A-Z]{5}$/.test(result.error.code) ||
            result.error.code.startsWith('PGRST')
          )
        ) {
          localStorage.removeItem(storageKey);
          pending = null;
        }

        throw result.error;
      }

      const row = result.data;

      localStorage.removeItem(storageKey);
      pending = null;

      await animateRoulette(row.result);

      const won = Number(row.payout) > Number(row.bet ?? bet);

      playResultSound(won);
      showRouletteResult(row, bet);

      balance = Number(row.balance_after);
      $('balance').textContent = String(balance);

      renderLobby();
      syncMyLobbyState();

      const color =
        row.result === 0
          ? 'zielony'
          : reds.includes(row.result)
            ? 'czerwony'
            : 'czarny';

      $('result').textContent =
        `Wynik: ${row.result} (${color}). Wypłata: ${row.payout} żetonów. ` +
        `Zmiana salda: ${row.payout - row.bet}.`;

      status('');

      try {
        await refresh(expected);
      } catch (_) {
        status(
          'Runda została rozliczona, ale nie udało się odświeżyć historii. Kliknij „Odśwież”.'
        );
      }
    } catch (e) {
      if (expected === generation) {
        status(
          message(e) +
          (
            pending
              ? ' Kliknij „Sprawdź poprzedni zakład”, aby sprawdzić tę samą rundę bez ponownego obciążenia.'
              : ''
          )
        );
      }
    } finally {
      if (expected === generation) {
        busy = false;
        controls();
      }
    }
  }

  // Sloty 777 — dotychczasowy kod kolegi, bez zmian.
  const SLOT_SYMBOLS = ['7️⃣', '🍒', '🍋', '🔔', '💎'];

  async function spinSlots(event) {
    event.preventDefault();
    if (busy || !user) return;
    ensureAudio();

    const bet = Number($('slots-bet').value);
    if (!Number.isSafeInteger(bet) || bet < 1 || bet > 1000 || balance === null || bet > balance) {
      status('Stawka musi wynosić 1–1000 żetonów i nie przekraczać salda.');
      return;
    }

    busy = true;
    controls();
    status('Losowanie slotów…');
    $('slots-result').textContent = '';

    const reelEls = [$('reel-1'), $('reel-2'), $('reel-3')];
    reelEls.forEach(el => el.classList.add('spinning'));

    const animInterval = setInterval(() => {
      reelEls.forEach(el => {
        el.textContent = SLOT_SYMBOLS[Math.floor(Math.random() * SLOT_SYMBOLS.length)];
      });
    }, 80);

    try {
      setTimeout(() => {
        clearInterval(animInterval);
        reelEls.forEach(el => el.classList.remove('spinning'));

        const res1 = SLOT_SYMBOLS[Math.floor(Math.random() * SLOT_SYMBOLS.length)];
        const res2 = SLOT_SYMBOLS[Math.floor(Math.random() * SLOT_SYMBOLS.length)];
        const res3 = SLOT_SYMBOLS[Math.floor(Math.random() * SLOT_SYMBOLS.length)];

        reelEls[0].textContent = res1;
        reelEls[1].textContent = res2;
        reelEls[2].textContent = res3;

        let multiplier = 0;

        if (res1 === '7️⃣' && res2 === '7️⃣' && res3 === '7️⃣') {
          multiplier = 10;
        } else if (res1 === res2 && res2 === res3) {
          multiplier = 5;
        } else if (
          (res1 === '7️⃣' && res2 === '7️⃣') ||
          (res2 === '7️⃣' && res3 === '7️⃣') ||
          (res1 === '7️⃣' && res3 === '7️⃣')
        ) {
          multiplier = 2;
        }

        const payout = bet * multiplier;

        balance += payout - bet;
        $('balance').textContent = String(balance);

        renderLobby();
        syncMyLobbyState();
        playResultSound(payout > 0);

        $('slots-result').textContent = payout > 0
          ? `Wygrana! Otrzymujesz ${payout} żetonów (Mnożnik ×${multiplier}).`
          : `Brak wygranej. Strata: ${bet} żetonów.`;

        status('');
        busy = false;
        controls();
      }, 1000);
    } catch (e) {
      clearInterval(animInterval);
      reelEls.forEach(el => el.classList.remove('spinning'));
      status(message(e));
      busy = false;
      controls();
    }
  }

  $('auth-form').addEventListener('submit', event => {
    event.preventDefault();
    authenticate(false);
  });

  $('signup').addEventListener('click', () => authenticate(true));

  $('open-roulette').addEventListener('click', () => showGame('roulette'));
  $('back').addEventListener('click', () => showGame('menu'));

  $('open-slots').addEventListener('click', () => showGame('slots'));
  $('slots-back').addEventListener('click', () => showGame('menu'));

  $('open-blackjack').addEventListener('click', () => {
    showGame('blackjack');
    blackjack.focus();
  });

  $('blackjack-back').addEventListener('click', () => {
    showGame('menu');
    $('open-blackjack').focus();
  });

  $('bet-type').addEventListener('change', () => {
    $('number-label').hidden = $('bet-type').value !== 'number';
  });

  $('bet-form').addEventListener('submit', spin);
  $('slots-bet-form').addEventListener('submit', spinSlots);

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

  $('roulette-overlay-close').addEventListener(
    'click',
    closeRouletteResult
  );

  $('roulette-overlay').addEventListener('click', event => {
    if (event.target === $('roulette-overlay')) {
      closeRouletteResult();
    }
  });

  document.addEventListener('keydown', event => {
    if (
      event.key === 'Escape' &&
      !$('roulette-overlay').hidden
    ) {
      closeRouletteResult();
    }
  });

  $('refresh').addEventListener('click', async () => {
    try {
      status('');
      await refresh();
    } catch (e) {
      status(message(e));
    }
  });

  $('logout').addEventListener('click', async () => {
    try {
      const { error } = await limited(client.auth.signOut());

      if (error) throw error;

      await changeSession(null);
    } catch (e) {
      status(message(e));
    }
  });

  // Zapytania Supabase wykonujemy po wyjściu z callbacku Auth.
  let authEventSeen = false;

  client.auth.onAuthStateChange((event, session) => {
    authEventSeen = true;

    setTimeout(
      () => changeSession(session).catch(e => status(message(e))),
      0
    );
  });

  limited(client.auth.getSession())
    .then(({ data, error }) => {
      if (error) throw error;

      if (!authEventSeen) {
        return changeSession(data.session);
      }
    })
    .catch(e => {
      $('auth-panel').hidden = false;
      status(message(e));
    });
})();
