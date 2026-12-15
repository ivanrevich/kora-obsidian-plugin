# Свой API-ключ

Settings → Kora Learning → Access mode: **Own API key**. Запросы идут напрямую из Obsidian к провайдеру; через сервер Kora ничего не проходит, аккаунт не нужен.

## Пресеты

| Пресет | API format | Base URL | Модель по умолчанию |
|---|---|---|---|
| OpenAI | OpenAI-compatible | `https://api.openai.com/v1` | `gpt-4o-mini` |
| DeepSeek | OpenAI-compatible | `https://api.deepseek.com/v1` | `deepseek-chat` |
| OpenRouter | OpenAI-compatible | `https://openrouter.ai/api/v1` | `openai/gpt-4o-mini` |
| Groq | OpenAI-compatible | `https://api.groq.com/openai/v1` | `llama-3.3-70b-versatile` |
| Ollama (локально) | OpenAI-compatible | `http://localhost:11434/v1` | `llama3.1` (ключ не нужен) |
| Anthropic | Anthropic | `https://api.anthropic.com` | `claude-3-5-haiku-latest` |
| Google Gemini | Google Gemini | `https://generativelanguage.googleapis.com/v1beta` | `gemini-2.0-flash` |

Любой другой OpenAI-совместимый сервис (Mistral, Together, Fireworks, LM Studio, vLLM, YandexGPT через совместимый шлюз и т.д.): формат **OpenAI-compatible**, Base URL — всё до `/chat/completions`.

Имена моделей у провайдеров меняются — если получите ошибку «model not found», впишите актуальное имя в поле Model.

## Как считаются токены

Каждый вызов модели считается отдельно, в том числе в новых режимах: «Сначала угадай» — вопрос-прогноз, оценка открытой догадки (для варианта ответа не нужна) и сам шаг; «Свой вопрос» — фрагмент (если ничего не выделено) и оценка вопросов.


Плагин берёт usage из ответа провайдера (входные + выходные токены) и копит по каждой модели — видно в настройках («Usage with your key») и в шапке окна. Если провайдер usage не вернул (бывает у локальных серверов), используется оценка, и в настройках такие вызовы отмечаются как estimated.

## Безопасность ключа

Ключ хранится открытым текстом в `data.json` плагина внутри папки настроек хранилища. Не синхронизируйте эту папку в публичные места и не делитесь ею. Ключ уходит только на указанный вами Base URL.
