# Quiz Quest

A modular, mobile-first educational quiz game for kids. Built with **HTML, Tailwind CSS, and Vanilla JavaScript** — no build step, no framework, no dependencies.

> **TL;DR** — A generic quiz engine where all content lives in `data.json`. Drop in your own questions and the game just works.

---

## Highlights

- **Generic engine** — zero hardcoded quiz content; everything ships from `data.json`
- **Multiple question types** — `multiple_choice`, `true_false`, with a registry pattern for adding more
- **Gamification** — XP, levels, streaks, and unlockable companion characters
- **Shuffled rounds** — questions are reshuffled at the start of every game, so the order is different each play
- **Review missed questions** — at the end of each round, an expandable panel lists every question the kid got wrong, with the correct answer and explanation
- **Persistent progress** — saved automatically in `localStorage` so kids pick up where they left off
- **Kid-friendly UX** — big tap targets, playful animations, encouraging messages, vibrant colors
- **Mobile-first & responsive** — works great on phones, tablets, and desktops
- **Accessible** — respects `prefers-reduced-motion`, semantic HTML, ARIA live regions
- **Resilient** — friendly retry screen if `data.json` fails to load or is malformed

---

## Project Structure

```
GameForEithan/
├── index.html         # All screens (markup only)
├── style.css          # Custom animations layered on Tailwind
├── script.js          # Modular quiz engine
├── data.json          # All quiz content (questions + rewards + settings)
├── README.md          # You are here
├── ARCHITECTURE.md    # Deep dive into module design & data flow
└── CONTENT_GUIDE.md   # How to add questions, rewards, or new question types
```

Just **4 runtime files** — `index.html`, `style.css`, `script.js`, `data.json`. The other three are documentation.

---

## Quick Start

The app makes a `fetch('data.json')` request, so it must be served — opening `index.html` directly via `file://` will trip CORS in modern browsers.

### Option A — Python

```bash
python -m http.server 8080
```

### Option B — Node

```bash
npx serve .
```

### Option C — VS Code

Install the **Live Server** extension, right-click `index.html`, "Open with Live Server".

Then visit `http://localhost:8080` on your phone or desktop.

---

## Editing the Quiz

All quiz content lives in **`data.json`**. To change topics, add questions, or tune the gamification, you edit *only this file* — the JavaScript stays untouched.

Minimal example:

```json
{
  "title": "My Quiz",
  "questions": [
    {
      "id": 1,
      "type": "multiple_choice",
      "difficulty": "easy",
      "text": "What is 2 + 2?",
      "options": ["3", "4", "5", "22"],
      "correct": 1,
      "explanation": "Two plus two equals four!"
    }
  ]
}
```

See **[CONTENT_GUIDE.md](./CONTENT_GUIDE.md)** for the complete schema, supported question types, reward unlock rules, and tips for writing kid-friendly questions.

---

## Game Mechanics

| Mechanic | Default | Configured in |
|---|---|---|
| XP per correct answer | 10 | `data.json → settings.xpPerCorrect` |
| XP needed per level | 100 | `data.json → settings.xpPerLevel` |
| Streak bonus | +5 XP after 3 in a row | `data.json → settings.streakBonus` / `streakStartsAt` |
| Difficulty multiplier | easy ×1, medium ×1.5, hard ×2 | `data.json → settings.difficultyMultiplier` |
| Quiz length per round | up to 10 questions, shuffled every game | `data.json → settings.questionsPerRound` |

Unlockable rewards (companion characters / badges) are also defined in `data.json`. Each has an `unlock` rule based on **level**, **streak**, or **total correct answers**.

---

## Persistence

Player progress is stored under one `localStorage` key: `quiz-quest:v1`.

```json
{
  "xp": 240,
  "level": 3,
  "streakBest": 7,
  "correctTotal": 18,
  "answered": { "5": { "correct": true, "attempts": 1 } },
  "unlockedRewards": ["foxy", "tigro", "rocket"],
  "lastPlayedAt": 1761594000000
}
```

A "Start over from scratch" button on the home screen wipes this with confirmation.

---

## Browser Support

Tested on the latest stable versions of Chrome, Edge, Safari, and Firefox (desktop + mobile). Uses standard ES2020+ features (arrow functions, optional chaining, nullish coalescing, `replaceAll`).

No transpilation needed for evergreen browsers.

---

## Accessibility

- Semantic landmarks (`main`, `header`, `section`, `footer`)
- ARIA live region for feedback (`role="status"` `aria-live="polite"`)
- Tap targets ≥ 56px (exceeds WCAG 2.5.5 minimum)
- Visible focus states inherited from browser defaults (Tailwind doesn't strip them)
- Confetti and animations honor `prefers-reduced-motion`
- Color is never the *only* signal — correct/wrong always pair color with an emoji + text

---

## Further Reading

- **[ARCHITECTURE.md](./ARCHITECTURE.md)** — module breakdown, data flow, design decisions
- **[CONTENT_GUIDE.md](./CONTENT_GUIDE.md)** — schema reference, examples, extension points

---

## License

Free to use, modify, and share for personal and educational purposes. Made with care for curious kids.
