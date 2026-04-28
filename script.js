/* ==========================================================================
 * Quiz Quest — Modular Quiz Engine
 * ----------------------------------------------------------------------
 * Modules (separation of concerns):
 *   • Storage         — read/write to localStorage with safe defaults
 *   • DataLoader      — fetch + validate data.json
 *   • State           — single source of truth (player + session)
 *   • QuestionTypes   — registry of question renderers (extensible)
 *   • UI              — dumb DOM helpers + screen switcher
 *   • Effects         — confetti, XP popups, encouraging messages
 *   • Game            — controller / orchestrator
 *
 * IMPORTANT: This file contains zero hardcoded quiz content. Everything
 * comes from data.json so the engine stays generic.
 * ========================================================================== */

(() => {
  'use strict';

  /* ============================ Storage =================================== */
  const Storage = (() => {
    const KEY = 'quiz-quest:v1';
    const defaults = () => ({
      xp: 0,
      level: 1,
      streakBest: 0,
      correctTotal: 0,
      answered: {},        // { [questionId]: { correct: bool, attempts: int } }
      unlockedRewards: [], // [rewardId, ...]
      lastPlayedAt: null,
    });

    function load() {
      try {
        const raw = localStorage.getItem(KEY);
        if (!raw) return defaults();
        const parsed = JSON.parse(raw);
        return { ...defaults(), ...parsed };
      } catch (e) {
        console.warn('Storage.load failed, resetting', e);
        return defaults();
      }
    }

    function save(data) {
      try {
        localStorage.setItem(KEY, JSON.stringify(data));
      } catch (e) {
        console.warn('Storage.save failed', e);
      }
    }

    function clear() {
      try {
        localStorage.removeItem(KEY);
      } catch (e) { /* ignore */ }
    }

    return { load, save, clear, defaults };
  })();

  /* ============================ DataLoader ================================ */
  const DataLoader = (() => {
    async function load(url = 'data.json') {
      const res = await fetch(url, { cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      validate(data);
      return data;
    }

    function validate(data) {
      if (!data || typeof data !== 'object') {
        throw new Error('Quiz data is not an object.');
      }
      if (!Array.isArray(data.questions) || data.questions.length === 0) {
        throw new Error('Quiz data has no questions.');
      }
      data.questions.forEach((q, i) => {
        if (q.id === undefined) throw new Error(`Question ${i} is missing "id".`);
        if (!q.type) throw new Error(`Question ${q.id} is missing "type".`);
        if (!q.text) throw new Error(`Question ${q.id} is missing "text".`);
        if (q.type === 'multiple_choice') {
          if (!Array.isArray(q.options) || q.options.length < 2) {
            throw new Error(`Question ${q.id} needs at least 2 options.`);
          }
          if (typeof q.correct !== 'number' || q.correct < 0 || q.correct >= q.options.length) {
            throw new Error(`Question ${q.id} has an invalid "correct" index.`);
          }
        } else if (q.type === 'true_false') {
          if (typeof q.correct !== 'boolean') {
            throw new Error(`Question ${q.id} needs a boolean "correct".`);
          }
        }
      });
      if (data.rewards && !Array.isArray(data.rewards)) {
        throw new Error('"rewards" must be an array.');
      }
    }

    return { load };
  })();

  /* ============================ State ===================================== */
  const State = (() => {
    let player = Storage.load();
    let content = null;            // parsed data.json
    let session = createSession(); // active quiz run

    function createSession(questions = []) {
      return {
        questions,
        index: 0,
        correct: 0,
        wrong: 0,
        xpEarned: 0,
        streak: 0,
        wrongIds: [],
        startedAt: Date.now(),
      };
    }

    function settings() {
      const s = (content && content.settings) || {};
      return {
        xpPerCorrect: s.xpPerCorrect ?? 10,
        xpPerLevel: s.xpPerLevel ?? 100,
        streakBonus: s.streakBonus ?? 5,
        streakStartsAt: s.streakStartsAt ?? 3,
        questionsPerRound: s.questionsPerRound ?? 10,
        difficultyMultiplier: s.difficultyMultiplier || { easy: 1, medium: 1.5, hard: 2 },
      };
    }

    function xpForCorrect(question) {
      const cfg = settings();
      const mult = cfg.difficultyMultiplier[question.difficulty || 'easy'] ?? 1;
      let xp = Math.round(cfg.xpPerCorrect * mult);
      if (session.streak >= cfg.streakStartsAt) {
        xp += cfg.streakBonus;
      }
      return xp;
    }

    function recordAnswer(question, correct) {
      const prior = player.answered[question.id] || { correct: false, attempts: 0 };
      player.answered[question.id] = {
        correct: prior.correct || correct,
        attempts: prior.attempts + 1,
      };

      if (correct) {
        const gained = xpForCorrect(question);
        player.xp += gained;
        player.correctTotal += 1;
        session.correct += 1;
        session.streak += 1;
        session.xpEarned += gained;
        if (session.streak > player.streakBest) player.streakBest = session.streak;
      } else {
        session.wrong += 1;
        session.streak = 0;
        if (!session.wrongIds.includes(question.id)) {
          session.wrongIds.push(question.id);
        }
      }

      // Recalculate level
      const xpPerLevel = settings().xpPerLevel;
      player.level = Math.max(1, Math.floor(player.xp / xpPerLevel) + 1);
      player.lastPlayedAt = Date.now();

      Storage.save(player);
      return correct ? xpForCorrect(question) : 0;
    }

    function checkUnlocks() {
      if (!content || !Array.isArray(content.rewards)) return [];
      const newly = [];
      content.rewards.forEach(r => {
        if (player.unlockedRewards.includes(r.id)) return;
        if (isUnlocked(r)) {
          player.unlockedRewards.push(r.id);
          newly.push(r);
        }
      });
      if (newly.length) Storage.save(player);
      return newly;
    }

    function isUnlocked(reward) {
      if (!reward || !reward.unlock) return false;
      const { type, value } = reward.unlock;
      switch (type) {
        case 'level':        return player.level >= value;
        case 'streak':       return player.streakBest >= value;
        case 'correctTotal': return player.correctTotal >= value;
        default:             return false;
      }
    }

    function reset() {
      Storage.clear();
      player = Storage.load();
      session = createSession();
    }

    return {
      get player() { return player; },
      get session() { return session; },
      get content() { return content; },
      setContent(c) { content = c; },
      settings,
      startSession(questions) { session = createSession(questions); },
      recordAnswer,
      checkUnlocks,
      isUnlocked,
      xpForCorrect,
      reset,
    };
  })();

  /* ============================ UI ======================================== */
  const UI = (() => {
    const screens = {
      loading: document.getElementById('screen-loading'),
      error:   document.getElementById('screen-error'),
      home:    document.getElementById('screen-home'),
      quiz:    document.getElementById('screen-quiz'),
      result:  document.getElementById('screen-result'),
      rewards: document.getElementById('screen-rewards'),
    };

    function show(name) {
      Object.entries(screens).forEach(([key, el]) => {
        if (!el) return;
        if (key === name) {
          el.classList.remove('hidden');
          el.classList.add('flex');
        } else {
          el.classList.add('hidden');
          el.classList.remove('flex');
        }
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function $(selector, root = document) {
      return root.querySelector(selector);
    }

    function setText(id, value) {
      const el = document.getElementById(id);
      if (el) el.textContent = String(value);
    }

    function on(id, event, handler) {
      const el = document.getElementById(id);
      if (el) el.addEventListener(event, handler);
    }

    function clear(node) {
      while (node.firstChild) node.removeChild(node.firstChild);
    }

    return { screens, show, $, setText, on, clear };
  })();

  /* ============================ Effects =================================== */
  const Effects = (() => {
    const CONFETTI = ['🎉', '⭐', '✨', '🎈', '💫', '🌟', '🍭'];
    const POSITIVE_CORRECT = [
      'Awesome!', 'You nailed it!', 'Brilliant!', 'High five!',
      'You\'re on fire!', 'Super smart!', 'Way to go!',
    ];
    const POSITIVE_WRONG = [
      'Almost!', 'Nice try!', 'Good thinking!',
      'You\'ll get the next one!', 'Keep going!', 'No worries — keep learning!',
    ];

    function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

    function confetti(count = 28) {
      const layer = document.getElementById('confetti');
      if (!layer) return;
      for (let i = 0; i < count; i++) {
        const piece = document.createElement('span');
        piece.className = 'confetti-piece';
        piece.textContent = pick(CONFETTI);
        const left = Math.random() * 100;
        const dx   = (Math.random() - 0.5) * 200;
        const dur  = 1.6 + Math.random() * 1.6;
        const delay = Math.random() * 0.3;
        piece.style.left = `${left}vw`;
        piece.style.setProperty('--dx', `${dx}px`);
        piece.style.animationDuration = `${dur}s`;
        piece.style.animationDelay = `${delay}s`;
        layer.appendChild(piece);
        setTimeout(() => piece.remove(), (dur + delay) * 1000 + 100);
      }
    }

    function xpPop(amount, anchor) {
      if (!amount || !anchor) return;
      const rect = anchor.getBoundingClientRect();
      const el = document.createElement('div');
      el.className = 'xp-pop';
      el.textContent = `+${amount} XP`;
      el.style.left = `${rect.left + rect.width / 2 - 30}px`;
      el.style.top  = `${rect.top - 10}px`;
      document.body.appendChild(el);
      setTimeout(() => el.remove(), 1100);
    }

    return { confetti, xpPop, pickCorrect: () => pick(POSITIVE_CORRECT), pickWrong: () => pick(POSITIVE_WRONG) };
  })();

  /* ============================ QuestionTypes ============================= */
  /**
   * Registry pattern — register handlers per question "type". Each handler:
   *   render(question, mountEl, onAnswer)
   *     - onAnswer({ correct: bool, choiceEl?: HTMLElement }) is called once.
   *   formatCorrect(question)
   *     - returns a human-readable string for the correct answer (used by the
   *       end-of-round "Review Missed Questions" section).
   */
  const QuestionTypes = (() => {
    const registry = {};

    function register(type, handler) { registry[type] = handler; }
    function get(type) { return registry[type]; }

    /* ---- multiple_choice ---- */
    register('multiple_choice', {
      render(q, mount, onAnswer) {
        UI.clear(mount);
        const card = document.createElement('div');
        card.className = 'question-card';

        const text = document.createElement('p');
        text.className = 'q-text';
        text.textContent = q.text;
        card.appendChild(text);

        const list = document.createElement('div');
        list.className = 'mt-4 flex flex-col gap-3';
        const letters = ['A', 'B', 'C', 'D', 'E', 'F'];

        q.options.forEach((opt, i) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'choice-btn';
          btn.dataset.index = String(i);
          btn.innerHTML = `
            <span class="choice-letter">${letters[i] || (i + 1)}</span>
            <span class="flex-1">${escapeHTML(opt)}</span>
          `;
          btn.addEventListener('click', () => {
            const correct = i === q.correct;
            // Highlight states
            const buttons = list.querySelectorAll('.choice-btn');
            buttons.forEach((b, idx) => {
              b.disabled = true;
              if (idx === q.correct) b.classList.add('is-correct');
              else if (idx === i)    b.classList.add('is-wrong');
              else                   b.classList.add('is-dim');
            });
            onAnswer({ correct, choiceEl: btn });
          });
          list.appendChild(btn);
        });

        card.appendChild(list);
        mount.appendChild(card);
      },
      formatCorrect(q) {
        return q.options[q.correct];
      },
    });

    /* ---- true_false ---- */
    register('true_false', {
      render(q, mount, onAnswer) {
        UI.clear(mount);
        const card = document.createElement('div');
        card.className = 'question-card';

        const text = document.createElement('p');
        text.className = 'q-text';
        text.textContent = q.text;
        card.appendChild(text);

        const grid = document.createElement('div');
        grid.className = 'tf-grid mt-4';

        const buttons = [
          { value: true,  label: '✅ True'  },
          { value: false, label: '❌ False' },
        ].map(({ value, label }) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'tf-btn';
          btn.dataset.value = String(value);
          btn.textContent = label;
          btn.addEventListener('click', () => {
            const correct = value === q.correct;
            grid.querySelectorAll('.tf-btn').forEach(b => {
              b.disabled = true;
              const v = b.dataset.value === 'true';
              if (v === q.correct) b.classList.add('is-correct');
              else if (v === value) b.classList.add('is-wrong');
              else b.classList.add('is-dim');
            });
            onAnswer({ correct, choiceEl: btn });
          });
          grid.appendChild(btn);
          return btn;
        });

        card.appendChild(grid);
        mount.appendChild(card);
      },
      formatCorrect(q) {
        return q.correct ? 'True' : 'False';
      },
    });

    /* ---- 🚧 future hooks: register('drag_drop', { render, formatCorrect }) ---- */

    function escapeHTML(s) {
      return String(s)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#039;');
    }

    return { register, get };
  })();

  /* ============================ Renderer ================================== */
  const Renderer = (() => {
    function home() {
      const { content, player } = State;
      UI.setText('home-level', player.level);
      UI.setText('home-xp', player.xp);
      if (content?.title)    UI.setText('home-title', content.title);
      if (content?.subtitle) UI.setText('home-subtitle', content.subtitle);
    }

    function quizHud() {
      const { player, session } = State;
      const cfg = State.settings();
      UI.setText('quiz-level', player.level);
      UI.setText('quiz-xp', player.xp);
      UI.setText('quiz-current', Math.min(session.index + 1, session.questions.length));
      UI.setText('quiz-total', session.questions.length);

      const progress = document.getElementById('quiz-progress');
      if (progress) {
        const pct = (session.index / session.questions.length) * 100;
        progress.style.width = `${Math.min(pct, 100)}%`;
      }

      const streakEl = document.getElementById('quiz-streak');
      if (streakEl) {
        if (session.streak >= cfg.streakStartsAt) {
          streakEl.classList.remove('hidden');
          streakEl.classList.add('flex');
          UI.setText('quiz-streak-value', session.streak);
        } else {
          streakEl.classList.add('hidden');
          streakEl.classList.remove('flex');
        }
      }

      const q = session.questions[session.index];
      const diff = document.getElementById('quiz-difficulty');
      if (diff) {
        if (q && q.difficulty) {
          diff.textContent = q.difficulty;
          diff.classList.remove('hidden');
        } else {
          diff.classList.add('hidden');
        }
      }
    }

    function feedback({ correct, explanation }) {
      const panel = document.getElementById('feedback');
      panel.classList.remove('hidden', 'feedback-correct', 'feedback-wrong');
      panel.classList.add(correct ? 'feedback-correct' : 'feedback-wrong');
      UI.setText('feedback-icon', correct ? '🎉' : '💡');
      UI.setText('feedback-title', correct ? Effects.pickCorrect() : Effects.pickWrong());
      UI.setText('feedback-text', explanation || (correct ? 'You got it!' : "That's okay, you'll get the next one!"));
    }

    function hideFeedback() {
      document.getElementById('feedback').classList.add('hidden');
    }

    function result(session) {
      const { player } = State;
      const total = session.questions.length;
      const correct = session.correct;
      const ratio = correct / total;

      let emoji = '🎉', title = 'Great job!', subtitle = 'You finished the quiz!';
      if (ratio === 1)        { emoji = '🏆'; title = 'PERFECT!';     subtitle = 'You got every single one right!'; }
      else if (ratio >= 0.7)  { emoji = '🌟'; title = 'Awesome work!'; subtitle = 'You\'re a quiz superstar!'; }
      else if (ratio >= 0.4)  { emoji = '👍'; title = 'Nice try!';     subtitle = 'Keep practicing — you\'re getting smarter!'; }
      else                    { emoji = '💪'; title = 'Good effort!';  subtitle = 'Every quiz makes you stronger!'; }

      UI.setText('result-emoji', emoji);
      UI.setText('result-title', title);
      UI.setText('result-subtitle', subtitle);
      UI.setText('result-correct', correct);
      UI.setText('result-xp', session.xpEarned);
      UI.setText('result-streak', player.streakBest);

      const replayBtn = document.getElementById('btn-replay-wrong');
      if (session.wrongIds.length > 0) replayBtn.classList.remove('hidden');
      else                              replayBtn.classList.add('hidden');

      const newRewards = State.checkUnlocks();
      const wrap = document.getElementById('result-rewards');
      const list = document.getElementById('result-rewards-list');
      UI.clear(list);
      if (newRewards.length > 0) {
        wrap.classList.remove('hidden');
        newRewards.forEach(r => list.appendChild(rewardCard(r, true, true)));
      } else {
        wrap.classList.add('hidden');
      }

      reviewMissed(session);
    }

    /**
     * Populate (or hide) the "Review Missed Questions" panel on the result
     * screen. Shows each missed question with its correct answer + explanation.
     * The panel is collapsed by default; the toggle handler is bound once in
     * Game.bindEvents.
     */
    function reviewMissed(session) {
      const panel = document.getElementById('result-review');
      const list  = document.getElementById('result-review-list');
      const toggle = document.getElementById('btn-review-toggle');

      const missed = session.questions.filter(q => session.wrongIds.includes(q.id));

      UI.clear(list);
      list.classList.add('hidden');
      if (toggle) toggle.setAttribute('aria-expanded', 'false');

      if (missed.length === 0) {
        panel.classList.add('hidden');
        return;
      }

      panel.classList.remove('hidden');
      UI.setText('result-review-count', missed.length);

      missed.forEach(q => list.appendChild(reviewItem(q)));
    }

    function reviewItem(q) {
      const item = document.createElement('div');
      item.className = 'review-item';

      const handler = QuestionTypes.get(q.type);
      const correctAnswer = handler && typeof handler.formatCorrect === 'function'
        ? handler.formatCorrect(q)
        : '—';

      const diffBadge = q.difficulty
        ? `<span class="review-difficulty">${escapeHTML(q.difficulty)}</span>`
        : '';

      item.innerHTML = `
        <p class="review-q">${escapeHTML(q.text)}${diffBadge}</p>
        <div class="review-answer">
          <span class="label">✓ Correct:</span>
          <span>${escapeHTML(correctAnswer)}</span>
        </div>
        ${q.explanation ? `<p class="review-explain">💡 ${escapeHTML(q.explanation)}</p>` : ''}
      `;
      return item;
    }

    function rewardCard(reward, unlocked, isNew = false) {
      const card = document.createElement('div');
      card.className = `reward-card ${unlocked ? '' : 'is-locked'} ${isNew ? 'is-new' : ''}`.trim();
      if (reward.color && unlocked) {
        card.style.background = `linear-gradient(160deg, ${reward.color}22, white)`;
      }
      card.innerHTML = `
        <div class="reward-emoji">${reward.emoji || '🎁'}</div>
        <div class="font-display text-base text-slate-800">${unlocked ? escapeHTML(reward.name) : '???'}</div>
        <div class="text-xs text-slate-500">${unlocked ? escapeHTML(reward.description || '') : unlockHint(reward)}</div>
      `;
      return card;
    }

    function unlockHint(reward) {
      if (!reward.unlock) return 'Locked';
      const { type, value } = reward.unlock;
      switch (type) {
        case 'level':        return `Reach level ${value}`;
        case 'streak':       return `Streak of ${value}`;
        case 'correctTotal': return `${value} correct answers`;
        default:             return 'Locked';
      }
    }

    function rewards() {
      const { content, player } = State;
      const grid = document.getElementById('rewards-grid');
      UI.clear(grid);
      const rewards = content?.rewards || [];
      UI.setText('rewards-total-count', rewards.length);
      UI.setText('rewards-unlocked-count', player.unlockedRewards.length);
      if (rewards.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'col-span-full text-center text-slate-500 py-8';
        empty.textContent = 'No rewards yet — check back soon!';
        grid.appendChild(empty);
        return;
      }
      rewards.forEach(r => {
        const unlocked = player.unlockedRewards.includes(r.id);
        grid.appendChild(rewardCard(r, unlocked, false));
      });
    }

    function escapeHTML(s) {
      return String(s)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#039;');
    }

    return { home, quizHud, feedback, hideFeedback, result, rewards };
  })();

  /* ============================ Game (controller) ========================= */
  const Game = (() => {
    function init() {
      bindEvents();
      bootstrap();
    }

    async function bootstrap() {
      UI.show('loading');
      try {
        const data = await DataLoader.load('data.json');
        State.setContent(data);
        // Sync any unlocks the player already qualifies for (e.g. after schema change)
        State.checkUnlocks();
        Renderer.home();
        UI.show('home');
      } catch (err) {
        console.error(err);
        const msg = document.getElementById('error-message');
        if (msg) msg.textContent = friendlyError(err);
        UI.show('error');
      }
    }

    function friendlyError(err) {
      const m = (err && err.message) || '';
      if (/HTTP 4\d\d/.test(m))   return "We can't find the question file. Check that data.json exists.";
      if (/HTTP 5\d\d/.test(m))   return 'The server is having a hiccup. Please try again!';
      if (/JSON|Unexpected/.test(m)) return 'The question file looks broken. Ask a grown-up to peek at it.';
      if (/Failed to fetch|NetworkError/i.test(m)) return 'No connection. Are you offline?';
      return "Something funny happened. Let's try once more!";
    }

    function bindEvents() {
      UI.on('btn-retry',        'click', bootstrap);
      UI.on('btn-start',        'click', () => startQuiz('all'));
      UI.on('btn-rewards',      'click', () => { Renderer.rewards(); UI.show('rewards'); });
      UI.on('btn-rewards-back', 'click', () => { Renderer.home(); UI.show('home'); });
      UI.on('btn-quit',         'click', () => { Renderer.home(); UI.show('home'); });
      UI.on('btn-home',         'click', () => { Renderer.home(); UI.show('home'); });
      UI.on('btn-play-again',   'click', () => startQuiz('all'));
      UI.on('btn-replay-wrong', 'click', () => startQuiz('wrong'));
      UI.on('btn-next',         'click', () => nextQuestion());
      UI.on('btn-review-toggle','click', () => {
        const list   = document.getElementById('result-review-list');
        const toggle = document.getElementById('btn-review-toggle');
        const isOpen = !list.classList.contains('hidden');
        list.classList.toggle('hidden', isOpen);
        toggle.setAttribute('aria-expanded', String(!isOpen));
      });
      UI.on('btn-reset',        'click', () => {
        const ok = window.confirm('Start over and erase all rewards & XP?');
        if (!ok) return;
        State.reset();
        Renderer.home();
      });
    }

    /**
     * Fisher–Yates shuffle. Returns a new array; does not mutate the input.
     * Used at the start of every round so the question order is different
     * every time the user plays.
     */
    function shuffle(arr) {
      const a = arr.slice();
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    }

    /**
     * Build the pool of questions for a new round.
     *   mode === 'all'   → every question from data.json
     *   mode === 'wrong' → only the IDs the player missed last session
     * Then shuffle and cap at settings.questionsPerRound (default 10).
     */
    function buildRoundPool(mode) {
      const all = State.content?.questions || [];
      let pool = all.slice();
      if (mode === 'wrong') {
        const ids = State.session.wrongIds.slice();
        pool = all.filter(q => ids.includes(q.id));
        if (pool.length === 0) pool = all.slice();
      }
      const shuffled = shuffle(pool);
      const cap = State.settings().questionsPerRound;
      return shuffled.slice(0, Math.min(cap, shuffled.length));
    }

    /**
     * mode: 'all' | 'wrong'
     */
    function startQuiz(mode = 'all') {
      const pool = buildRoundPool(mode);
      State.startSession(pool);
      Renderer.hideFeedback();
      Renderer.quizHud();
      UI.show('quiz');
      renderCurrent();
    }

    function renderCurrent() {
      Renderer.hideFeedback();
      Renderer.quizHud();
      const { session } = State;
      const q = session.questions[session.index];
      if (!q) return finishQuiz();

      const handler = QuestionTypes.get(q.type);
      const mount = document.getElementById('question-container');
      if (!handler) {
        mount.innerHTML = `
          <div class="question-card">
            <p class="q-text text-rose-600">Oops! Question type "${q.type}" isn't supported yet.</p>
          </div>
        `;
        // Auto-advance after a moment so we don't get stuck
        setTimeout(() => { State.session.index++; renderCurrent(); }, 1500);
        return;
      }

      handler.render(q, mount, ({ correct, choiceEl }) => onAnswer(q, correct, choiceEl));
    }

    function onAnswer(question, correct, choiceEl) {
      const xpGained = State.recordAnswer(question, correct);
      Renderer.quizHud();
      Renderer.feedback({ correct, explanation: question.explanation });

      if (correct) {
        Effects.confetti(correct ? 24 : 0);
        if (xpGained > 0 && choiceEl) Effects.xpPop(xpGained, choiceEl);
        if (navigator.vibrate) navigator.vibrate(20);
      } else {
        if (navigator.vibrate) navigator.vibrate([15, 40, 15]);
      }
    }

    function nextQuestion() {
      const { session } = State;
      session.index++;
      if (session.index >= session.questions.length) {
        return finishQuiz();
      }
      renderCurrent();
    }

    function finishQuiz() {
      Renderer.result(State.session);
      // Big celebration if perfect
      if (State.session.correct === State.session.questions.length) {
        Effects.confetti(60);
      } else if (State.session.correct >= State.session.questions.length / 2) {
        Effects.confetti(20);
      }
      UI.show('result');
    }

    return { init };
  })();

  /* ============================ Boot ====================================== */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', Game.init);
  } else {
    Game.init();
  }
})();
