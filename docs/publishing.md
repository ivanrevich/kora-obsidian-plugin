# Публикация в Community plugins

## 1. Релиз на GitHub

Релизы собирает GitHub Actions (`.github/workflows/release.yml`) при пуше тега:

```bash
npm version patch          # 0.1.0 -> 0.1.1: обновит package.json, manifest.json, versions.json и создаст тег 0.1.1
git push && git push --tags
```

Workflow соберёт плагин, прогонит тесты, создаст релиз с `main.js`, `manifest.json`, `styles.css` и подпишет сборку (build provenance attestation).

Требования Obsidian к релизу:

- тег **равен версии** из `manifest.json` без префикса `v` (`0.1.0`, а не `v0.1.0`); название релиза может быть любым — у нас `v0.1.0`;
- к релизу приложены `main.js`, `manifest.json` (и `styles.css`) отдельными файлами;
- `versions.json` — соответствие версии плагина минимальной версии Obsidian.

## 2. Проверка перед отправкой

- [ ] `npm run lint` без ошибок (eslint-plugin-obsidianmd — те же правила, что у автоматического ревью);
- [ ] в `manifest.json`: `id` = `kora-learning` (без слова obsidian), описание короткое, `isDesktopOnly: false`, `fundingUrl`;
- [ ] в README есть раскрытия: **Payment is required for full access**, **Account required**, **Network use**, хранение данных, идентификация устройства;
- [ ] нет телеметрии, обфускации, хоткеев по умолчанию, `innerHTML` с пользовательскими данными;
- [ ] LICENSE (MIT).

## 3. Заявка

1. Форкните [obsidianmd/obsidian-releases](https://github.com/obsidianmd/obsidian-releases).
2. Добавьте в конец `community-plugins.json`:

```json
{
  "id": "kora-learning",
  "name": "Kora Learning",
  "author": "Ivan Revich",
  "description": "Learn inside your notes: step-by-step AI theory, quizzes with answer checking and spaced repetition in a box under the last line. Own API key or optional paid access.",
  "repo": "ivanrevich/kora-obsidian-plugin"
}
```

3. Откройте Pull Request по шаблону, отметьте чек-лист. Пометка **Optional payments**: в описании PR и в README укажите, что полный доступ через Kora платный, а со своим ключом плагин бесплатен. Бот проверит релиз, затем ревьюер — код; отвечайте на замечания в том же PR.

## 4. Перед публикацией обязательно

- Раскрытия для каталога: политика конфиденциальности (https://koramind.space/privacy/, исходник `landing/privacy/index.html`) и оферта (https://koramind.space/terms/) должны быть опубликованы и заполнены (поля [ЗАПОЛНИТЬ]), а README содержит раздел Disclosures с платёжным режимом (см. [payments.md](payments.md)).

- Бэкенд развёрнут по HTTPS на https://api.koramind.space, этот адрес зашит в плагин (BACKEND_URL в src/api/backend.ts) и не настраивается пользователем; старые сохранённые значения backendUrl игнорируются. Перед заявкой проверить /health, ключ AI-провайдера и отправку писем.
- Подключить отправку писем и оплату (см. [backend.md](backend.md)), выключить `DEV_EXPOSE_CODES`.
- Политика конфиденциальности и условия на koramind.space — ссылки в README.
