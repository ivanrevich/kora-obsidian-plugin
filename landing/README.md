# Лендинг Kora Learning

Статический лендинг плагина Kora Learning для Obsidian. Сборки нет: чистый HTML и CSS, около 20 строк JS для увеличения скриншотов.

- `index.html` — русская версия (главная), `en/index.html` — английская
- `style.css`, `lightbox.js`, `favicon.svg`, `og-ru.png`, `og-en.png`, `img/*.webp` (скриншоты из `docs/images`)
- `robots.txt`, `sitemap.xml` — домен `https://koramind.space` прописан в canonical, OG и sitemap
- `Dockerfile`, `nginx.conf` — nginx отдаёт файлы (порт 80, `/healthz`)

## Локально

```bash
cd landing
python3 -m http.server 8080   # откройте http://localhost:8080 и /en/
```

## Docker / Dokploy

```bash
cd landing
docker build -t kora-landing .
docker run --rm -p 8080:80 kora-landing
```

В Dokploy: Application → источник GitHub `ivanrevich/kora-obsidian-plugin`, ветка `main`, Build Type **Dockerfile**, Docker File `landing/Dockerfile`, Docker Context Path `landing`, порт контейнера 80, домен `koramind.space` с HTTPS. Страница ничего не отправляет в сеть: нет аналитики, cookie и внешних шрифтов (CSP в `nginx.conf` это запрещает).

## Что здесь заглушка или требует обновления

- **Цены пакетов** (Starter / Student / Pro, 200 000 / 1 000 000 / 5 000 000 токенов за $2 / $8 / $30) взяты из пакетов-заглушек бэкенда и помечены на странице как предварительные. Обновить, когда цены утвердят.
- **Статус аккаунта Kora:** сервер не задеплоен, оплата не подключена. Страница честно об этом пишет (блок цен, FAQ). Когда сервер заработает, убрать эти оговорки.
- **Community plugins:** заявка ещё не отправлена, на странице написано «Скоро». Заменить на ссылку установки после публикации.
- **Версия 0.2.0** и ссылки на релиз прописаны в `index.html` и `en/index.html`: при новом релизе поменять.
- Скриншоты сняты с тестовым (mock) ИИ, на странице это указано. Заменить на кадры с настоящей моделью, когда появятся.
- Политики конфиденциальности отдельной страницей пока нет: условия приватности описаны в FAQ и блоке «Что нужно знать перед установкой».
- OG-картинки сгенерированы скриптом: простая чёрно-белая карточка со скриншотом.
