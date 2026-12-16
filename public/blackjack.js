
(() => {
  'use strict';

  // Blackjack: karty i zasady w JS, wyłącznie żetony w Supabase.
  window.initBlackjack = function initBlackjack(
    panel,
    { client, onBalanceChange } = {}
  ) {
    const $ = id => panel.querySelector('#' + id);
    const dealerCards = $('blackjack-dealer');
    const playerCards = $('blackjack-player');
    const dealerScore = $('blackjack-dealer-score');
    const playerScore = $('blackjack-player-score');
    const result = $('blackjack-result');
    const dealButton = $('blackjack-deal');
    const hitButton = $('blackjack-hit');
    const standButton = $('blackjack-stand');
    const betInput = $('blackjack-bet');

    let userId = null;
    let round = null;
    let busy = false;
    let sessionVersion = 0;
    let lastError = '';

    const storageKey = () => `casino-blackjack-demo-${userId}`;

    function saveRound() {
      if (userId && round) {
        localStorage.setItem(storageKey(), JSON.stringify(round));
      }
    }

    function removeSavedRound() {
      if (userId) localStorage.removeItem(storageKey());
    }

    function shuffledDeck() {
      const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

      const deck = ['♠', '♥', '♦', '♣'].flatMap(suit =>
        ranks.map(rank => ({
          label: rank + suit,
          value: rank === 'A' ? 11 : ['J', 'Q', 'K'].includes(rank) ? 10 : Number(rank)
        }))
      );

      for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
      }

      return deck;
    }

    function score(hand) {
      let total = 0;
      let aces = 0;

      for (const card of hand) {
        total += card.value;
        if (card.value === 11) aces++;
      }

      while (total > 21 && aces > 0) {
        total -= 10;
        aces--;
      }

      return total;
    }

    function isNatural(hand) {
      return hand.length === 2 && score(hand) === 21;
    }

    function showRoundResult(completedRound) {
      if (typeof window.showGameResult !== 'function') return;

      const outcome = completedRound.outcome === 'push'
        ? 'push'
        : ['win', 'blackjack'].includes(completedRound.outcome)
          ? 'win'
          : 'loss';
      const detail = outcome === 'push'
        ? `Remis. Zwrot stawki: ${completedRound.payout} żetonów.`
        : outcome === 'win'
          ? `Wypłata: ${completedRound.payout} żetonów · Zysk: ${completedRound.payout - completedRound.bet} żetonów.`
          : `Strata: ${completedRound.bet} żetonów · Wypłata: ${completedRound.payout} żetonów.`;
      const title = outcome === 'win'
        ? completedRound.outcome === 'blackjack'
          ? 'BLACKJACK!'
          : 'WYGRAŁEŚ'
        : outcome === 'loss'
          ? 'PRZEGRAŁEŚ'
          : 'REMIS';

          window.CasinoAudio?.playResult(outcome);
      window.showGameResult({ outcome, title, detail });
    }

    function renderHand(container, cards, hiddenSecond, animate) {
      cards.forEach((card, index) => {
        const hidden = hiddenSecond && index === 1;
        const label = hidden ? 'Zakryta karta' : card.label;
        const previous = container.children[index];

        if (previous?.dataset.card === label) return;

        const element = document.createElement('span');
        element.className = 'blackjack-card';
        element.dataset.card = label;
        element.textContent = hidden ? '◆' : label;

        if (hidden) {
          element.classList.add('is-hidden');
          element.setAttribute('aria-label', label);
        } else if (label.endsWith('♥') || label.endsWith('♦')) {
          element.classList.add('is-red');
        }

        if (animate) {
          const position = index * 2 + Number(container === dealerCards);
          element.style.animationDelay = `${position * 85}ms`;
        }

        if (previous?.dataset.card === 'Zakryta karta') {
          element.classList.add('is-revealed');
        }

        if (previous) {
          previous.replaceWith(element);
        } else {
          container.append(element);
        }
      });

      while (container.children.length > cards.length) {
        container.lastElementChild.remove();
      }
    }

    function render(animate = false) {
      const playing = round?.stage === 'playing';
      const unresolved = round?.stage === 'starting' || round?.stage === 'settling';

      betInput.disabled = busy || playing || unresolved;
      dealButton.disabled = busy || playing || !userId;
      hitButton.disabled = busy || !playing;
      standButton.disabled = busy || !playing;

      dealButton.textContent = busy
        ? 'Łączenie…'
        : unresolved
          ? 'Ponów / sprawdź'
          : round?.stage === 'finished'
            ? 'Nowa runda'
            : 'Rozdaj karty';

      if (!round?.player || !round?.dealer) {
        dealerCards.replaceChildren();
        playerCards.replaceChildren();

        dealerScore.textContent = '';
        playerScore.textContent = '';

        result.textContent = lastError || (
          !userId
            ? 'Zaloguj się, aby zagrać.'
            : unresolved
              ? 'Kliknij „Ponów / sprawdź”, aby wznowić rozpoczęcie rundy.'
              : 'Wybierz stawkę i rozdaj karty.'
        );
        return;
      }

      renderHand(dealerCards, round.dealer, playing, animate);
      renderHand(playerCards, round.player, false, animate);

      dealerScore.textContent = playing ? '' : `${score(round.dealer)} pkt`;
      playerScore.textContent = `${score(round.player)} pkt`;

      const messages = {
        blackjack: 'Blackjack! Wygrywasz.',
        win: 'Wygrywasz!',
        push: 'Remis. Zwrot stawki.',
        loss: 'Krupier wygrywa.'
      };

      result.textContent = lastError || (
        playing
          ? `Stawka: ${round.bet} żetonów. Dobierz kartę albo spasuj.`
          : round.stage === 'settling'
            ? 'Runda zakończona. Oczekiwanie na rozliczenie w Supabase.'
            : round.stage === 'finished'
              ? `${messages[round.outcome] || 'Koniec rundy.'} Wypłata: ${round.payout} żetonów.`
              : 'Trwa rozpoczynanie rundy.'
      );
    }

    async function rpc(name, args) {
      if (!client) {
        throw new Error('Nie przekazano klienta Supabase do Blackjacka.');
      }

      const { data, error } = await client.rpc(name, args);
      if (error) throw error;

      return data;
    }

    async function refreshWallet() {
      if (typeof onBalanceChange === 'function') {
        try {
          await onBalanceChange();
        } catch (error) {
          console.warn('Nie udało się odświeżyć portfela:', error);
        }
      }
    }

    // Ponowienie tego samego request_id nie wypłaci dwa razy.
    async function settle() {
      if (busy || round?.stage !== 'settling') return;

      const version = sessionVersion;
      const current = round;

      busy = true;
      lastError = '';
      render();

      try {
        const data = await rpc('casino_blackjack_demo_settle', {
          p_request_id: current.requestId,
          p_outcome: current.outcome
        });

        if (version !== sessionVersion || round !== current) return;

        current.payout = Number(data.payout);
        current.stage = 'finished';

        removeSavedRound();
        await refreshWallet();
        showRoundResult(current);
      } catch (error) {
        if (version === sessionVersion) {
          lastError = `${error?.message || 'Błąd rozliczenia.'} Kliknij „Ponów / sprawdź”.`;
        }
      } finally {
        if (version === sessionVersion) {
          busy = false;
          render();
        }
      }
    }

    async function finish(outcome) {
      if (busy || round?.stage !== 'playing') return;

      round.outcome = outcome;
      round.stage = 'settling';
      saveRound();

      await settle();
    }

    async function start() {
      if (busy || !userId || round?.stage === 'playing') return;
      window.CasinoAudio?.ensureAudio();
      window.CasinoAudio?.playAction();

      if (round?.stage === 'settling') {
        return settle();
      }

      if (round?.stage !== 'starting') {
        const bet = Number(betInput.value);

        if (!Number.isSafeInteger(bet) || bet < 1 || bet > 1000) {
          lastError = 'Stawka musi wynosić od 1 do 1000 żetonów.';
          render();
          return;
        }

        round = {
          requestId: crypto.randomUUID(),
          bet,
          stage: 'starting'
        };

        // Zapis przed wysłaniem RPC.
        saveRound();
      }

      const version = sessionVersion;
      const current = round;

      busy = true;
      lastError = '';
      render();

      try {
        const data = await rpc('casino_blackjack_demo_start', {
          p_request_id: current.requestId,
          p_bet: current.bet
        });

        if (version !== sessionVersion || round !== current) return;

        if (data.state === 'settled') {
          current.stage = 'finished';
          current.outcome = data.outcome;
          current.payout = Number(data.payout);
          removeSavedRound();
        } else {
          // Karty losowane lokalnie, zgodnie z wersją demonstracyjną.
          const deck = shuffledDeck();

          current.deck = deck;
          current.player = [deck.pop(), deck.pop()];
          current.dealer = [deck.pop(), deck.pop()];
          current.stage = 'playing';

          saveRound();
          render(true);
          [...current.player, ...current.dealer].forEach((_, index) => {
            window.CasinoAudio?.playCard(index, index * 0.09);
          });
        }

        await refreshWallet();
        if (current.stage === 'finished') {
          showRoundResult(current);
        }
      } catch (error) {
        if (version === sessionVersion) {
          lastError =
            `${error?.message || 'Nie udało się rozpocząć rundy.'} ` +
            'Kliknij „Ponów / sprawdź”, aby ponowić tę samą próbę.';
        }
      } finally {
        if (version === sessionVersion) {
          busy = false;
          render();
        }
      }

      if (
        version !== sessionVersion ||
        round !== current ||
        current.stage !== 'playing'
      ) {
        return;
      }

      const playerBJ = isNatural(current.player);
      const dealerBJ = isNatural(current.dealer);

      if (playerBJ && dealerBJ) {
        await finish('push');
      } else if (playerBJ) {
        await finish('blackjack');
      } else if (dealerBJ) {
        await finish('loss');
      }
    }

    async function stand() {
      if (busy || round?.stage !== 'playing') return;

      window.CasinoAudio?.ensureAudio();
      window.CasinoAudio?.playAction();
      const dealerCardCount = round.dealer.length;
      while (score(round.dealer) < 17) {
        round.dealer.push(round.deck.pop());
      }
      for (let index = dealerCardCount; index < round.dealer.length; index++) {
        window.CasinoAudio?.playCard(index, (index - dealerCardCount) * 0.09);
      }

      saveRound();

      const player = score(round.player);
      const dealer = score(round.dealer);

      if (dealer > 21 || player > dealer) {
        await finish('win');
      } else if (player === dealer) {
        await finish('push');
      } else {
        await finish('loss');
      }
    }

    dealButton.addEventListener('click', start);
    standButton.addEventListener('click', stand);

    hitButton.addEventListener('click', async () => {
      if (busy || round?.stage !== 'playing') return;

      window.CasinoAudio?.ensureAudio();
      window.CasinoAudio?.playCard(round.player.length);
      round.player.push(round.deck.pop());
      saveRound();

      const total = score(round.player);

      if (total > 21) {
        await finish('loss');
      } else if (total === 21) {
        await stand();
      } else {
        render();
      }
    });

    async function restore() {
      if (!userId) return;

      try {
        const saved = localStorage.getItem(storageKey());
        if (!saved) return;

        const data = JSON.parse(saved);

        if (
          !data ||
          typeof data.requestId !== 'string' ||
          !Number.isSafeInteger(data.bet) ||
          data.bet < 1 ||
          data.bet > 1000 ||
          !['starting', 'playing', 'settling'].includes(data.stage)
        ) {
          throw new Error('Niepoprawny zapis rundy.');
        }

        round = data;
        lastError = '';
        render();

        if (round.stage === 'settling') {
          await settle();
        }
      } catch (error) {
        lastError = 'Nie udało się odczytać lokalnie zapisanej rundy.';
        console.warn(error);
        render();
      }
    }

    render();

    return {
      setUser(id) {
        sessionVersion++;
        userId = id || null;
        round = null;
        busy = false;
        lastError = '';
        render();
      },

      restore,

      reset() {
        // Nie przerywamy aktywnej rundy przy przejściu do menu.
        render();
      },

      focus() {
        (hitButton.disabled ? dealButton : hitButton).focus();
      }
    };
  };
})();
