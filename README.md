<p align="center">
  <img src="assets/logo.svg" alt="Kora logo: a white brain with a thick black outline and two eyes" width="128" height="128">
</p>

<h1 align="center">Kora Learning</h1>

<p align="center"><b>Get to the heart of it.</b><br><i>Докопайся до сути.</i></p>

<p align="center">
  <a href="https://koramind.space">Website</a> ·
  <a href="https://github.com/ivanrevich/kora-obsidian-plugin/releases/latest">Latest release</a> ·
  <a href="https://koramind.space/privacy/">Privacy</a> ·
  <a href="#русский">По-русски</a>
</p>

Kora is an AI study box that sits **right under the last line of the note you are editing**. It teaches a topic step by step, quizzes you on your own notes and checks your answers, and trains the most important skill in learning: **asking good questions**. Everything you accept lands in the note as plain Markdown.

Built for students before an exam: open a lecture note, press **Questions**, and find out what you actually know.

<p align="center">
  <img src="assets/screenshots/desktop-en-01-ask.png" alt="Kora box under a note: a question about the chain rule is answered with rendered formulas" width="860">
</p>

## Screenshots

**Desktop**

| Questions with answer checking | Plan and theory |
|---|---|
| <img src="assets/screenshots/desktop-en-02-questions.png" alt="Quiz with checked answers and feedback"> | <img src="assets/screenshots/desktop-en-03-plan.png" alt="A study plan generated for a topic"> |
| **Guess first** | **Feedback on your guess, then the step** |
| <img src="assets/screenshots/desktop-en-04-guess-first.png" alt="Guess first: a prediction question before the theory step"> | <img src="assets/screenshots/desktop-en-05-guess-result.png" alt="The right answer and the guess inserted as a callout"> |
| **Ask your own question** | **Spaced repetition** |
| <img src="assets/screenshots/desktop-en-06-own-question.png" alt="Your own questions rated for depth, precision and relevance"> | <img src="assets/screenshots/desktop-en-07-review.png" alt="Review card with Again, Hard, Good and Easy"> |

**Mobile**

<table>
  <tr>
    <td><img src="assets/screenshots/mobile-en-01-ask.png" alt="Mobile: asking a question" width="220"></td>
    <td><img src="assets/screenshots/mobile-en-02-questions.png" alt="Mobile: checked quiz" width="220"></td>
    <td><img src="assets/screenshots/mobile-en-03-guess.png" alt="Mobile: guess first" width="220"></td>
    <td><img src="assets/screenshots/mobile-en-04-review.png" alt="Mobile: review card" width="220"></td>
  </tr>
</table>

*Screenshots show real AI answers in the plugin, with the DeepSeek model and an own API key.*

## What it does

- **Inline box under the note.** Not a sidebar: the panel appears after the last line in editing mode and uses your theme's colors. Open or close it from the status bar, the ribbon icon or the command palette.
- **Plan and theory, step by step.** Type a topic (or use the note title), get a plan, insert it, then press **Next step** to generate the theory one piece at a time. Each step builds on what is already in the note.
- **Guess first.** Before each theory step Kora asks a prediction question. You guess, then see the right answer, a short explanation and feedback on your guess. Even a wrong guess helps you remember. Can be switched off in settings.
- **Questions of six types:** single choice, multiple choice, true/false, numeric, short answer and open answer graded by the AI with feedback. Answers are checked right in the box, and the set can be inserted into the note as collapsible callouts.
- **Ask your own question.** Kora picks a key fragment of your note, you write 1–3 questions about it, and each one is rated for depth, precision and relevance, with a stronger version and examples of good questions.
- **Spaced repetition.** Send questions to review; intervals grow 1 → 2 → 4 → 8 days with Again / Hard / Good / Easy. Review one note or all notes, and see the number of due cards in the status bar.
- **Summary, Explain selection, free questions** about the note, and **progress** per note (steps done, answers, % correct).
- **Honest token counting:** it uses the provider's own usage numbers when available and marks estimates as estimates.
- Interface in **English and Russian**. Works on desktop and mobile.

## Install

1. **Community plugins (recommended).** In Obsidian open **Settings → Community plugins → Browse**, search for **Kora Learning**, then **Install** and **Enable**. If it does not show up yet, use one of the options below.
2. **From the website.** Download an installer or the zip at [koramind.space](https://koramind.space/#install) and follow the steps there.
3. **BRAT.** Install the BRAT plugin, choose *Add beta plugin* and enter `ivanrevich/kora-obsidian-plugin`.
4. **Manually.** Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/ivanrevich/kora-obsidian-plugin/releases/latest), put them into `<your vault>/.obsidian/plugins/kora-learning/`, restart Obsidian and enable the plugin in **Settings → Community plugins**.

Requires Obsidian 1.5.0 or newer.

## Getting started

1. Open **Settings → Kora Learning** and choose how to connect:
   - **Own API key (free plugin):** pick a provider (OpenAI, DeepSeek, OpenRouter, Groq, Ollama, Anthropic, Google Gemini) and paste your key. You pay the provider directly for tokens.
   - **Kora account:** sign in with your email and a confirmation code. The first 5000 tokens are free; paid token packages are planned (prices are preliminary, see [koramind.space](https://koramind.space)).
2. Open a note in editing mode. The Kora box appears under the last line. If it is hidden, click **Kora** in the status bar.
3. Type a topic or a question and press the paper-plane button, or use **Plan & theory**, **Questions**, **My questions**, **Explain selection**, **Summary** and **Review**.

Commands in the command palette: *Toggle Kora box under the note*, *Generate questions from the current note*, *Review due cards*, *Explain selection*, *Ask your own question about the note or selection* and *Sign in to Kora account*. No hotkeys are set by default; assign your own in **Settings → Hotkeys**.

## Privacy

- Nothing is sent until you press a button in the Kora box or run a Kora command. Then the plugin sends the text of the current note (up to about 12 000 characters), your request and, for *Explain*, the selected fragment.
- With **your own key** this goes straight from Obsidian to the AI provider you chose. With a **Kora account** it goes to Kora's server, which forwards it to its AI provider and counts tokens.
- A Kora account is needed only for Kora mode. In that mode the plugin also sends your email, a random installation ID and a hash of device traits (used only to allow one free start per device).
- No telemetry, no ads, no tracking.
- Your settings, API key, study plans, review cards and progress are stored **in plain text** in the plugin's `data.json` inside your vault's config folder. Do not publish or sync that folder to public places.
- Payment is required only for paid Kora access. With your own key the plugin is free.

Read more: [Privacy policy](https://koramind.space/privacy/) · [Terms](https://koramind.space/terms/)

## Support

Questions, bugs, ideas: open an [issue on GitHub](https://github.com/ivanrevich/kora-obsidian-plugin/issues) or write to [iamivanrevich@gmail.com](mailto:iamivanrevich@gmail.com).

## Русский

**Kora Learning — «Докопайся до сути».** Окно с ИИ прямо под последней строкой заметки в Obsidian. Объясняет тему по шагам (с режимом «Сначала угадай»), задаёт вопросы шести типов и проверяет ответы, учит задавать собственные вопросы («Свои вопросы») и повторяет материал по интервальной схеме 1 → 2 → 4 → 8 дней. Всё, что вы принимаете, вставляется в заметку обычным Markdown. Интерфейс на русском и английском, работает на компьютере и телефоне.

Установка: **Настройки → Сторонние плагины → Обзор → «Kora Learning»**, либо установщик на [koramind.space](https://koramind.space). С собственным API-ключом плагин бесплатный; аккаунт Kora даёт 5000 бесплатных токенов. Подробности и политика конфиденциальности — на сайте.

<table>
  <tr>
    <td><img src="assets/screenshots/desktop-ru-01-ask.png" alt="Kora на русском: объяснение геометрического смысла производной" width="560"></td>
    <td><img src="assets/screenshots/mobile-ru-01-questions.png" alt="Kora на телефоне: проверенные ответы" width="200"></td>
  </tr>
</table>

## License

[MIT](LICENSE)
