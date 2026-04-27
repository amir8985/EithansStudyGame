# Architecture

This document explains how Quiz Quest is wired together internally — the modules, their responsibilities, and how data flows between them.

> **Goal**: keep the **quiz engine** completely separate from the **quiz content**, so the same code can drive a math quiz, a science quiz, or a language quiz just by swapping `data.json`.

---

## High-Level Picture

```
┌─────────────┐    fetch     ┌──────────────┐
│  data.json  │ ───────────▶ │  DataLoader  │
└─────────────┘              └──────┬───────┘
                                    │ validated content
                                    ▼
┌─────────────┐  read/write  ┌──────────────┐  read    ┌──────────────┐
│ localStorage│ ◀──────────▶ │    Storage   │  ◀────── │     State    │
└─────────────┘              └──────────────┘          └──────┬───────┘
                                                              │
                          single source of truth              │
                              (player + session)              │
                                                              ▼
                              ┌────────────────────────────────────┐
                              │              Game (controller)     │
                              │  • Bootstrap                       │
                              │  • Event wiring                    │
                              │  • Quiz flow / orchestration       │
                              └──────┬──────────────┬──────────────┘
                                     │              │
                       picks handler │              │ asks to render
                                     ▼              ▼
                          ┌──────────────┐  ┌──────────────┐
                          │QuestionTypes │  │   Renderer   │ ◀─┐
                          │  (registry)  │  │  (per-screen)│   │ paints
                          └──────┬───────┘  └──────┬───────┘   │
                                 │                 │           │
                                 ▼                 ▼           │
                              renders into the DOM ─────────── ┘
                                       │
                                       ▼
                          ┌────────────────────────┐
                          │    Effects (FX layer)  │
                          │  confetti / xp pop     │
                          └────────────────────────┘
```

---

## Modules at a Glance

All modules live in `script.js` as **closures (IIFE pattern)**. Each one returns a small public API and keeps everything else private. There are no globals leaked to `window`.

| Module          | Responsibility                                           | Depends on            |
| --------------- | -------------------------------------------------------- | --------------------- |
| `Storage`       | Read/write player progress to `localStorage` safely      | —                     |
| `DataLoader`    | Fetch + validate `data.json`                             | —                     |
| `State`         | Single source of truth for player + active session       | `Storage`             |
| `UI`            | Screen switcher and DOM helpers                          | —                     |
| `Effects`       | Confetti, XP popups, encouraging-message picker          | —                     |
| `QuestionTypes` | Registry of per-type renderers (`multiple_choice`, etc.) | —                     |
| `Renderer`      | Renders home / HUD / feedback / result / rewards screens | `State`, `UI`, `Effects` |
| `Game`          | Controller — boot, events, quiz flow                     | All of the above      |

The bottom-up dependency direction means lower-level modules know **nothing** about higher-level ones. `Storage` doesn't know there's a UI. `State` doesn't know about screens. Easy to refactor or replace.

---

## Module Details

### Storage

A thin wrapper around `localStorage` with safe defaults and try/catch around every call (because Safari Private Mode and quota errors exist).

```js
Storage.load()        // returns the saved player object, or defaults
Storage.save(player)  // persists the player object as JSON
Storage.clear()       // wipes the key
Storage.defaults()    // returns the schema for a new player
```

Default player shape:

```js
{
  xp: 0,
  level: 1,
  streakBest: 0,
  correctTotal: 0,
  answered: {},          // { [questionId]: { correct, attempts } }
  unlockedRewards: [],
  lastPlayedAt: null,
}
```

### DataLoader

Fetches `data.json` and validates the schema before returning. Throws specific errors that `Game.friendlyError()` translates into kid-appropriate messages.

```js
await DataLoader.load('data.json')   // returns validated content, or throws
```

Validation rules:

- `data.questions` is a non-empty array
- Each question has `id`, `type`, and `text`
- `multiple_choice` needs at least 2 `options` and a `correct` index in range
- `true_false` needs a boolean `correct`
- `data.rewards` (if present) must be an array

### State

The "brain". Holds three things:

- `State.player` — persistent profile (XP, level, unlocked rewards…)
- `State.content` — the validated `data.json` payload
- `State.session` — the *current* quiz run (questions, index, streak…)

It exposes the verbs that actually mutate progress:

```js
State.startSession(questions)            // begin a new run
State.recordAnswer(question, correct)    // update XP, streak, level, history
State.checkUnlocks()                     // returns reward objects newly unlocked
State.settings()                         // resolves settings with defaults
State.reset()                            // clear everything
```

Every mutation persists to `localStorage` immediately via `Storage.save()`.

### UI

Tiny helpers — nothing fancy. Only thing worth highlighting is `UI.show(name)` which toggles the visible screen by adding/removing `hidden` and `flex` classes. There's no router; the URL never changes.

### Effects

Side-effect-only stuff — confetti, the floating "+10 XP" popup, and a curated list of encouraging phrases that get randomly picked. Decoupled so it's easy to mute (e.g. for `prefers-reduced-motion`) without touching game logic.

### QuestionTypes (the extension point)

A **registry pattern** keyed by `type` string. Each handler is the contract:

```js
QuestionTypes.register('my_type', {
  render(question, mountEl, onAnswer) {
    // 1. Build DOM into mountEl
    // 2. When the user has answered, call:
    //    onAnswer({ correct: boolean, choiceEl: HTMLElement })
  }
});
```

The handler is fully responsible for its own DOM and for disabling its own controls after an answer is given. The `Game` controller doesn't care *how* the question gets rendered — it only cares about getting one `onAnswer(...)` callback per question.

This is the seam where you add new question formats (drag-and-drop, fill-in-the-blank, image picker, etc.) without modifying any existing code. See [CONTENT_GUIDE.md](./CONTENT_GUIDE.md) for a worked example.

### Renderer

Renders everything *except* the question card itself (which is delegated to a `QuestionTypes` handler). Pure functions of state — call them whenever state changes:

```js
Renderer.home()             // home screen XP/level + title/subtitle
Renderer.quizHud()          // top bar + progress bar + streak chip
Renderer.feedback({ correct, explanation })
Renderer.hideFeedback()
Renderer.result(session)    // end-of-run screen with stats + new unlocks
Renderer.rewards()          // collection screen
```

### Game

The orchestrator. The only module with knowledge of *flow*: when to start a quiz, what to do after an answer, when to finish.

```
Game.init()
   ├── bindEvents()       // wire up every button on every screen once
   └── bootstrap()        // load data → render home  (or error screen)

Game.startQuiz('all'|'wrong')
   ├── pick + shuffle question pool
   ├── State.startSession(pool)
   └── renderCurrent()

renderCurrent()
   └── QuestionTypes.get(q.type).render(q, mount, onAnswer)

onAnswer(question, correct, choiceEl)
   ├── State.recordAnswer(question, correct)
   ├── Renderer.quizHud()
   ├── Renderer.feedback(...)
   └── Effects.confetti() / xpPop()       (only on correct)

[user clicks Next]
   └── nextQuestion() → renderCurrent()  or  finishQuiz()

finishQuiz()
   ├── Renderer.result(session)
   ├── State.checkUnlocks()  (called inside Renderer.result)
   └── UI.show('result')
```

---

## Data Flow Walkthrough — One Question

Let's trace what happens when a kid taps an answer:

1. **User taps a `.choice-btn`**
2. The handler registered in `QuestionTypes` runs:
   - Disables all buttons in this question
   - Marks the correct one green, the wrong one (if any) red
   - Calls `onAnswer({ correct, choiceEl })`
3. `Game.onAnswer()` receives the result:
   - `State.recordAnswer(question, correct)` updates XP, streak, history, level → persists to `localStorage`
   - `Renderer.quizHud()` re-paints the score chip and progress bar
   - `Renderer.feedback({...})` shows the explanation panel with an encouraging title
   - If correct: `Effects.confetti()` + `Effects.xpPop()` from the chosen button
   - `navigator.vibrate()` fires a tiny haptic on supporting devices
4. **User taps "Next →"**
5. `Game.nextQuestion()`:
   - Increments `session.index`
   - If we still have questions → `renderCurrent()` (loop back to step 2 with a new question)
   - If we ran out → `finishQuiz()`
6. **`finishQuiz()`**:
   - `Renderer.result(session)` paints stats + checks for newly unlocked rewards
   - Big confetti if the score is high
   - `UI.show('result')`

---

## Why No Framework?

For a self-contained kid's quiz game, a framework would add ~150KB and a build step in exchange for what we already get from a few hundred lines of vanilla JS:

- The state machine is small (5 screens)
- The DOM mutation surface is tiny (one question card at a time)
- There's no routing, no server, no auth, no hot-reload requirement
- Static deployment is trivial — drop the four runtime files on any static host

The trade-off goes the other way once a project has hundreds of components or complex state graphs. For Quiz Quest, vanilla wins on simplicity.

---

## Why a Module Pattern (and not ES Modules)?

We use IIFE-based closures rather than `<script type="module">` for one reason: **`type="module"` blocks `file://` opens in some browsers entirely**, while a classic script can at least be served from `npx serve` without surprise CORS friction. Both styles enforce encapsulation; closures just sidestep one configuration variable.

Migrating to native ES modules later is a 5-minute search-and-replace if you want it.

---

## Failure Modes & UX

| Failure | What the user sees |
| --- | --- |
| `data.json` 404 | Friendly error screen with a Try Again button: "We can't find the question file. Check that data.json exists." |
| Malformed JSON | "The question file looks broken. Ask a grown-up to peek at it." |
| Unsupported `type` | The card renders an inline note and auto-advances after 1.5s so the user is never stuck |
| `localStorage` blocked (e.g. Safari Private Mode) | Game still runs in-memory; warnings logged, no crashes |
| Offline | "No connection. Are you offline?" via `friendlyError()` |

---

## Files & Lines of Code (approx.)

| File | Lines | Purpose |
| --- | ---: | --- |
| `index.html` | ~270 | Markup for all 6 screens |
| `style.css`  | ~250 | Animations + custom button states |
| `script.js`  | ~530 | The whole engine |
| `data.json`  | varies | Content |

That's the entire app.
