# Content Guide

This document is everything you need to **edit `data.json`** — change topics, add questions, tune the gamification, or extend the engine with new question types.

> No JavaScript edits are required for any normal content change.

---

## File Anatomy

`data.json` has four top-level fields:

```json
{
  "title":     "...",        // Big title shown on the home screen
  "subtitle":  "...",        // Small line under the title
  "settings":  { ... },      // XP / level / streak tuning (optional, has defaults)
  "rewards":   [ ... ],      // Unlockable companions/badges (optional)
  "questions": [ ... ]       // The quiz itself — required, must be non-empty
}
```

If you omit `settings` or `rewards`, the engine falls back to sensible defaults. If you omit `questions`, the engine shows the friendly error screen.

---

## Settings

```json
"settings": {
  "xpPerCorrect": 10,
  "xpPerLevel": 100,
  "streakBonus": 5,
  "streakStartsAt": 3,
  "questionsPerRound": 10,
  "difficultyMultiplier": {
    "easy": 1,
    "medium": 1.5,
    "hard": 2
  }
}
```

| Key | Default | Meaning |
| --- | ---: | --- |
| `xpPerCorrect` | `10` | Base XP awarded per correct answer |
| `xpPerLevel` | `100` | XP needed to advance one level |
| `streakBonus` | `5` | Extra XP added once the streak threshold is reached |
| `streakStartsAt` | `3` | Streak length at which the bonus kicks in (and the 🔥 chip appears) |
| `questionsPerRound` | `10` | How many questions to ask per round (questions are shuffled then capped at this number) |
| `difficultyMultiplier.easy/medium/hard` | `1 / 1.5 / 2` | Per-difficulty XP multiplier |

**Worked example.** A `medium` question worth 10 base XP, answered correctly while on a 4-streak:

```
xp = round(10 × 1.5) + 5  =  15 + 5  =  20 XP
```

---

## Questions

The minimum every question needs:

```json
{
  "id": 1,
  "type": "multiple_choice",
  "text": "What is 2 + 2?",
  "options": ["3", "4", "5", "22"],
  "correct": 1,
  "explanation": "Two plus two equals four!"
}
```

| Field | Required | Notes |
| --- | --- | --- |
| `id` | yes | **Must be unique**. Used for the answer history and "retry missed questions". |
| `type` | yes | Currently `"multiple_choice"` or `"true_false"`. Custom types are easy to add — see below. |
| `text` | yes | The question itself. Plain text. |
| `difficulty` | optional | `"easy"`, `"medium"`, or `"hard"`. Drives the XP multiplier. Defaults to `easy`. |
| `topic` | optional | Free-form label (e.g. `"Biology"`). Reserved for future filtering — not yet shown in UI. |
| `explanation` | recommended | Shown after answering. Keep it short, encouraging, and **kid-friendly**. |
| `options` | only for `multiple_choice` | Array of 2 to 6 strings. |
| `correct` | yes | For `multiple_choice`: 0-based index. For `true_false`: a boolean. |

### Multiple Choice

```json
{
  "id": 5,
  "type": "multiple_choice",
  "difficulty": "medium",
  "text": "Which planet has rings?",
  "options": ["Mars", "Earth", "Saturn", "Venus"],
  "correct": 2,
  "explanation": "Saturn has gigantic rings made of ice and rock!"
}
```

- `correct: 2` means the **third** option (`"Saturn"`) — indices start at 0.
- 2–6 options supported. The UI labels them A, B, C, D, E, F.
- Avoid giant strings — long options wrap onto multiple lines and slow comprehension.

### True / False

```json
{
  "id": 12,
  "type": "true_false",
  "difficulty": "easy",
  "text": "Energy can be created or destroyed.",
  "correct": false,
  "explanation": "Energy is never created or destroyed — it's conserved."
}
```

- `correct` must be `true` or `false` (boolean, not a string).
- The UI renders two big colored buttons (green ✅ True / red ❌ False).

---

## Rewards (Companions / Badges)

```json
"rewards": [
  {
    "id": "foxy",
    "name": "Foxy",
    "emoji": "🦊",
    "color": "#fb923c",
    "description": "A clever friend who joined your team!",
    "unlock": { "type": "level", "value": 1 }
  }
]
```

| Field | Required | Notes |
| --- | --- | --- |
| `id` | yes | Unique slug — stored in `unlockedRewards` |
| `name` | yes | Display name |
| `emoji` | yes | One emoji used as the visual icon (any Unicode emoji works) |
| `color` | optional | CSS hex/rgb — used as a soft tint on the unlocked card |
| `description` | optional | Shown on the reward card once unlocked |
| `unlock.type` | yes | One of `"level"`, `"streak"`, `"correctTotal"` |
| `unlock.value` | yes | Threshold to reach |

### Unlock types

| `type` | Unlocks when… |
| --- | --- |
| `level` | Player's level ≥ `value` |
| `streak` | Player's all-time best streak ≥ `value` |
| `correctTotal` | Total correct answers across all sessions ≥ `value` |

Locked rewards are still visible in the collection screen, but greyed out and showing a hint like "Reach level 5".

---

## Adding a New Question Type (Code Change)

This is the only scenario that touches `script.js`. The engine uses a registry pattern, so you don't modify any existing code — you just register a new handler.

**Step 1 — register a handler.** Add this near the other `QuestionTypes.register(...)` calls in `script.js`:

```js
QuestionTypes.register('fill_blank', {
  render(question, mount, onAnswer) {
    mount.innerHTML = ''; // clear

    const card = document.createElement('div');
    card.className = 'question-card';
    card.innerHTML = `
      <p class="q-text">${question.text}</p>
      <input type="text" id="fb-input"
             class="mt-4 w-full rounded-2xl border-2 border-brand-300 px-4 py-3 text-lg"
             placeholder="Type your answer..." />
      <button id="fb-submit"
              class="mt-3 w-full rounded-2xl bg-brand-600 py-3 font-display text-white">
        Submit
      </button>
    `;
    mount.appendChild(card);

    const input = card.querySelector('#fb-input');
    const submit = card.querySelector('#fb-submit');

    submit.addEventListener('click', () => {
      const userAnswer = input.value.trim().toLowerCase();
      const expected = String(question.correct).toLowerCase();
      const correct = userAnswer === expected;

      input.disabled = true;
      submit.disabled = true;
      input.classList.add(correct ? 'border-green-500' : 'border-red-500');

      onAnswer({ correct, choiceEl: submit });
    });

    input.focus();
  },

  // Shown in the end-of-round "Review Missed Questions" panel.
  formatCorrect(question) {
    return String(question.correct);
  },
});
```

**Step 2 — use it in `data.json`.**

```json
{
  "id": 99,
  "type": "fill_blank",
  "text": "What gas do plants need to make food?",
  "correct": "carbon dioxide",
  "explanation": "Plants use carbon dioxide and sunlight in photosynthesis."
}
```

That's it. The new type works everywhere the old ones do — gamification, retry-wrong-answers, persistence, all of it.

### The Handler Contract

```js
{
  render(question, mountEl, onAnswer) {
    // 1. Build your DOM into mountEl.
    // 2. When the user has decided on an answer, call onAnswer EXACTLY ONCE:
    //      onAnswer({ correct: true|false, choiceEl?: HTMLElement });
    //    The optional choiceEl anchors the floating "+10 XP" popup.
    // 3. Disable your own controls so the user can't double-answer.
  },
  formatCorrect(question) {
    // Return a human-readable string for the correct answer.
    // Used by the end-of-round "Review Missed Questions" panel.
  }
}
```

Future ideas: `image_choice`, `drag_drop`, `match_pairs`, `audio_guess`, `tap_correct_word`. The contract is the same.

---

## Tips for Kid-Friendly Questions

- **One idea per question.** If a question has two clauses, split it.
- **Avoid trick wording.** Ages 6–10 read literally; phrases like "all of the following EXCEPT" are confusing.
- **Make wrong answers plausible**, not joke options. Joke options feel patronizing once kids notice them.
- **Explanations should celebrate.** Even "wrong" should leave the kid smarter and not embarrassed: explain *why* the right answer is right, don't dwell on what went wrong.
- **Vary the difficulty.** A run that's all `easy` feels boring; all `hard` feels punishing. A 60/30/10 mix of easy/medium/hard works well.
- **Keep emoji to a minimum inside questions.** They're decoration in the UI; in question text they distract.

---

## Validation Cheatsheet

If `data.json` doesn't load, the engine throws a specific error. Common ones:

| Error message | What to fix |
| --- | --- |
| `Quiz data has no questions.` | `questions` is missing or empty |
| `Question N is missing "id".` | Every question needs a unique numeric `id` |
| `Question N is missing "type".` | Add `"type": "multiple_choice"` or `"true_false"` |
| `Question N needs at least 2 options.` | `options` array too short |
| `Question N has an invalid "correct" index.` | The index is out of range for the options array |
| `Question N needs a boolean "correct".` | True/False questions need `true` / `false`, not `"true"` / `0` / `1` |
| `JSON / Unexpected token` (in browser console) | Pure JSON syntax — usually a stray comma or comment. **JSON does not allow `//` comments.** |

Sanity-check your file from the command line:

```bash
node -e "console.log('OK', require('./data.json').questions.length)"
```

If it prints `OK <number>`, the JSON is parseable.

---

## Tip: Keep a Backup

Before swapping out questions, copy `data.json` to `data.backup.json`. The engine doesn't touch the file — but mistakes happen, and `localStorage` progress relies on stable question IDs.
