# Сборка

Требования: Node.js 20+ для плагина, Node.js 22.13+ для бэкенда (он использует встроенный `node:sqlite`).

```bash
git clone https://github.com/ivanrevich/kora-obsidian-plugin
cd kora-obsidian-plugin
npm install          # зависимости плагина
npm run build        # tsc --noEmit + esbuild -> main.js (минифицированный, без sourcemap)
npm run dev          # то же, но в режиме watch и с inline sourcemap
npm run lint         # eslint с eslint-plugin-obsidianmd (правила ревью Obsidian)
```

Результат сборки — три файла, которые и составляют плагин:

| Файл | Откуда |
|---|---|
| `main.js` | собирается из `src/` (в git не коммитится, прикладывается к релизу) |
| `manifest.json` | в корне репозитория |
| `styles.css` | в корне репозитория |

## Сборка прямо в хранилище (удобно при разработке)

```bash
VAULT=~/Documents/MyVault
mkdir -p "$VAULT/.obsidian/plugins/kora-learning"
ln -sf "$PWD/main.js" "$PWD/manifest.json" "$PWD/styles.css" "$VAULT/.obsidian/plugins/kora-learning/"
npm run dev
```

После каждого изменения выключите и включите плагин в Settings → Community plugins (или поставьте плагин [Hot-Reload](https://github.com/pjeby/hot-reload)).

## Версии

`npm version patch|minor|major` поднимает версию в `package.json`, `manifest.json` и дописывает `versions.json` (скрипт `version-bump.mjs` из официального шаблона). Тег создаётся без префикса `v` (см. `.npmrc`), как требует Obsidian.
