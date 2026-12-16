
/* Aplikacja łączy gry, konto gracza i wspólny portfel Supabase. */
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

  let user = null;
  let balance = null;
  let busy = false;
  let authBusy = false;
  let generation = 0;
  let slots = null;
  let roulette = null;
  const slotsHistoryKey = userId => `casino-slots-history-${userId}`;

  function readSlotsHistory(userId) {
    const value = localStorage.getItem(slotsHistoryKey(userId));
    if (!value) return [];

    const rows = JSON.parse(value);
    if (!Array.isArray(rows)) {
      throw new Error('Nieprawidłowy format historii slotów.');
    }

    return rows.filter(row =>
      row &&
      typeof row.played_at === 'string' &&
      Array.isArray(row.symbols) &&
      row.symbols.length === 3 &&
      row.symbols.every(symbol => typeof symbol === 'string') &&
      Number.isSafeInteger(row.bet) &&
      Number.isSafeInteger(row.multiplier) &&
      Number.isSafeInteger(row.payout) &&
      Number.isFinite(row.balance_after)
    ).slice(0, 20);
  }

  function saveSlotsHistory(userId, entry) {
    try {
      const rows = [entry, ...readSlotsHistory(userId)].slice(0, 20);
      localStorage.setItem(slotsHistoryKey(userId), JSON.stringify(rows));
      return rows;
    } catch (e) {
      status(
        'Spin został rozliczony, ale nie udało się zapisać historii slotów.'
      );
      return null;
    }
  }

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
    $('refresh').disabled = busy;
    $('logout').disabled = busy;
    $('back').disabled = busy;
    $('login').disabled = authBusy;
    $('signup').disabled = authBusy;

    if (roulette) roulette.update();
    if (slots) slots.update();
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

  slots = window.initSlots($('slots'), {
    getBalance: () => balance,
    isLocked: () => busy || !user,
    onSpinStart: () => {
      window.CasinoAudio.ensureAudio();
      window.CasinoAudio.playAction();
      busy = true;
      controls();
      status('Losowanie slotów…');
    },
    onSpinComplete: outcome => {
      try {
        balance += outcome.balanceDelta;
        $('balance').textContent = String(balance);
        renderLobby();
        syncMyLobbyState();
        window.CasinoAudio.playResult(outcome.won ? 'win' : 'loss');
        status('');
        const history = saveSlotsHistory(user.id, {
          played_at: new Date().toISOString(),
          symbols: outcome.symbols,
          bet: outcome.bet,
          multiplier: outcome.multiplier,
          payout: outcome.payout,
          balance_after: balance
        });
        if (history) slots.setHistory(history);
      } finally {
        busy = false;
        controls();
      }
    },
    onSpinCancel: () => {
      busy = false;
      controls();
    },
    onError: error => status(message(error)),
    onBack: () => {
      showGame('menu');
      $('open-slots').focus();
    }
  });

  roulette = window.initRoulette($('roulette'), {
    client,
    rpc: (name, args) => limited(client.rpc(name, args)),
    getBalance: () => balance,
    isLocked: () => busy || !user,
    onBusyChange: value => {
      busy = value;
      controls();
    },
    onStatus: status,
    onError: error => status(message(error)),
    onRoundComplete: async row => {
      balance = Number(row.balance_after);
      $('balance').textContent = String(balance);
      renderLobby();
      syncMyLobbyState();

      try {
        await refresh();
      } catch (_) {
        status(
          'Runda została rozliczona, ale nie udało się odświeżyć historii. ' +
          'Kliknij „Odśwież”.'
        );
      }
    },
    onBack: () => {
      showGame('menu');
      $('open-roulette').focus();
    }
  });

  function renderHistory(rows) {
    $('history').replaceChildren();
    $('empty-history').hidden = rows.length > 0;

    rows.forEach(row => {
      const tr = document.createElement('tr');

      [
        new Date(row.played_at).toLocaleString('pl-PL'),
        roulette.formatBetType(row.bet_type),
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
    busy = false;
    slots.setHistory([]);

    $('balance').textContent = '—';
    $('account').textContent = user?.email || '';

    $('auth-panel').hidden = !!user;
    $('game-panel').hidden = !user;

    renderLobby();

    $('result').textContent = '';
    renderHistory([]);

    // Przekazujemy aktualnie zalogowanego gracza do Blackjacka.
    blackjack.setUser(user?.id || null);
    const hasPendingRoulette = roulette.setUser(user);

    showGame('menu');
    status('');
    if (hasPendingRoulette) {
      showGame('roulette');
      status('Poprzedni zakład wymaga sprawdzenia. Kliknij „Sprawdź poprzedni zakład”.');
    }
    controls();

    if (!user) return;

    try {
      slots.setHistory(readSlotsHistory(user.id));
    } catch (e) {
      status(
        'Nie udało się odczytać historii slotów z pamięci przeglądarki.'
      );
    }

    const expected = generation;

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

  $('auth-form').addEventListener('submit', event => {
    event.preventDefault();
    authenticate(false);
  });

  $('signup').addEventListener('click', () => authenticate(true));

  $('open-roulette').addEventListener('click', () => showGame('roulette'));

  $('open-slots').addEventListener('click', () => showGame('slots'));

  $('open-blackjack').addEventListener('click', () => {
    showGame('blackjack');
    blackjack.focus();
  });

  $('blackjack-back').addEventListener('click', () => {
    showGame('menu');
    $('open-blackjack').focus();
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
