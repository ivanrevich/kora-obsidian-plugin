# Kora Learning for Obsidian

Learn inside your notes. Kora puts a small AI box **right under the last line of the note you are editing**: it writes theory step by step, asks questions of several types and checks your answers, makes a summary of the note, explains a selected fragment and schedules spaced-repetition reviews. Everything you accept is inserted into the note as plain Markdown.

It is part of [Kora](https://koramind.space), an AI learning app. This plugin is its first "branch" inside Obsidian.

![Kora box under the last line of a note](docs/images/box-home.png)

| Step-by-step plan | Quiz with answer checking | Dark theme |
|---|---|---|
| ![plan](docs/images/box-plan.png) | ![quiz](docs/images/box-quiz.png) | ![dark](docs/images/box-quiz-dark.png) |

| Guess first | Answer + feedback, then the step | Ask your own question |
|---|---|---|
| ![guess](docs/images/guess-first.png) | ![guess result](docs/images/guess-first-result.png) | ![own questions](docs/images/own-questions.png) |

*(Screenshots are from a local run with the backend's offline mock provider, so the texts are placeholders.)*

## Disclosures

Please read this before installing. These are required by the [Obsidian developer policies](https://docs.obsidian.md/Developer+policies).

- **Payment is required for full access (Optional payments).** You can use the plugin for free with **your own API key** of any supported provider. If you use a **Kora account** instead, the first **5000 tokens are free**; after that Kora access is paid. Payment (card, Russian and foreign, or Telegram Stars) is implemented but not switched on yet, see [docs/payments.md](docs/payments.md). Legal: [Privacy policy](https://koramind.space/privacy/) ([source](landing/privacy/index.html)) · [Public offer / terms](https://koramind.space/terms/) ([source](landing/terms/index.html)).
- **Account required for Kora access only.** A Kora account (email, confirmation code, password) is needed only for the Kora access mode. With your own API key no account is needed.
- **Network use.** The plugin sends the text of the current note (trimmed to about 12 000 characters), your request and, for "Explain", the selected fragment to:
  - **your own key mode:** the AI provider you configured (OpenAI-compatible endpoint, Anthropic or Google Gemini), directly from Obsidian;
  - **Kora account mode:** the Kora server you configured (by default https://api.koramind.space), which forwards the request to its AI provider and counts tokens.
  Nothing is sent until you press a button in the Kora box or run a Kora command.
- **Device identification (Kora mode only).** To allow only one free start per device, the plugin sends a random installation ID and, on desktop, a SHA-256 hash of the device's host name, OS user name, CPU model and platform. The raw values never leave your device. No other telemetry, no ads, no tracking.
- **Local storage.** Settings, your API key, the Kora session token, study plans, review cards and progress are stored in this vault's plugin data file (`<vault>/<config folder>/plugins/kora-learning/data.json`) in plain text. Do not publish that file.
- **Closed source:** none. The plugin and the reference backend are MIT-licensed and fully in this repository.

## Features

- **Inline AI box, not a sidebar.** A CodeMirror 6 block widget placed after the last line of the note, in Live Preview and Source mode. Black-and-white, uses your theme's colors.
- **Plan & theory step by step.** Type a topic (or use the note title), get a plan, insert it, then generate each step with "Next step". The note so far is used as context, so steps build on each other.
- **Questions of six types:** single choice, multiple choice (partial credit), true/false, numeric (with tolerance), short answer (with accepted variants) and open answer (graded by the AI with feedback). Answers are checked in the box; the set can be inserted into the note as callouts with collapsible answers.
- **Guess first (pretesting).** Before each theory step the AI asks a prediction question. You guess (free text or an option), then see the right answer, a short explanation and feedback on your guess, followed by the step. The guess and the answer are inserted into the note as a callout together with the step. On by default; toggle in settings, or use the "Guess first" button when it is off.
- **Ask your own question (question generation).** The AI picks a key fragment of the note (or uses your selection); you write 1–3 questions about it. Each question is rated for depth, precision and relevance (1–5) with a score out of 10, a comment and a stronger version, plus 2–3 strong example questions. Insert the result as a callout and send the good questions (score 7+) and the examples to spaced repetition.
- **Spaced repetition.** Add questions to review; intervals grow 1 → 2 → 4 → 8 days (Kora style), with Again / Hard / Good / Easy. Review this note or all notes.
- **Summary** of the note and **Explain selection**, **Ask** a free question with the note as context.
- **Progress:** step n/m of the plan, questions answered and % correct per note, cards due in the status bar.
- **Honest token counting:** the provider's own usage numbers (input + output) are used whenever the API returns them; otherwise the plugin estimates and marks the numbers as estimated. In Kora mode each model has a published multiplier (`GET /v1/models`).
- English and Russian interface.

## Getting started

1. Install the plugin (Community plugins once published, or manually: copy `main.js`, `manifest.json`, `styles.css` from the [latest release](../../releases/latest) to `<vault>/.obsidian/plugins/kora-learning/` and enable it).
2. Open **Settings → Kora Learning** and choose an access mode:
   - **Own API key:** pick a preset (OpenAI, DeepSeek, OpenRouter, Groq, Ollama, Anthropic, Gemini), paste your key. See [docs/own-api-key.md](docs/own-api-key.md).
   - **Kora account:** run the backend (see [docs/run.md](docs/run.md)), then "Sign in / create account".
3. Open a note and click the graduation-cap ribbon icon or run **"Toggle Kora box under the note"** from the command palette.

## Commands

| Command | What it does |
|---|---|
| Toggle Kora box under the note | show/hide the box in the active editor |
| Generate questions from the current note | opens the box and creates a question set |
| Review due cards | opens the review mode |
| Explain selection | explains the selected fragment |
| Ask your own question about the note or selection | opens the question-generation exercise |
| Sign in to Kora account | opens the account dialog |

No default hotkeys are set; assign your own in Settings → Hotkeys.

## Documentation

- [Build](docs/build.md) · [Run locally](docs/run.md) · [Code architecture](docs/architecture.md)
- [Backend: accounts, tokens, proxy](docs/backend.md) · [Own API key](docs/own-api-key.md)
- [Payments: card + Telegram Stars, env vars, registration](docs/payments.md) · [Privacy policy](https://koramind.space/privacy/) · [Terms](https://koramind.space/terms/)
- [Testing](docs/testing.md) · [Publishing to Community plugins](docs/publishing.md) · [Roadmap / TODO](docs/roadmap.md)

## Кратко по-русски

Плагин Kora для Obsidian: окно с ИИ прямо под последней строкой заметки. Теория по шагам (с режимом «Сначала угадай»), вопросы шести типов с проверкой, упражнение «Свой вопрос», конспект, «объяснить выделенное», интервальное повторение. Доступ — свой API-ключ (бесплатно) или аккаунт Kora (5000 токенов бесплатно, дальше платно). Вся документация в `docs/` написана по-русски.

## License

[MIT](LICENSE)
