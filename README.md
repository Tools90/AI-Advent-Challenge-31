# AI Notes

Монорепа Day 31: веб, мобильное приложение и backend с локальной LLM.

## Слои

- `apps/web` — React + Vite;
- `apps/mobile` — Expo React Native;
- `apps/api` — Fastify + TypeScript + Ollama;
- `packages/contracts` — общие Zod-схемы и типы;
- `packages/api-client` — общий типизированный клиент API;
- `infra` — Docker Compose и Caddy.

AI-фича одна: заметка → summary + tags.

Провайдер выбирается через `AI_PROVIDER`:
- `deepseek` — по умолчанию, DeepSeek API;
- `local` — локальная Ollama `qwen2.5:3b` (код сохранён);
- `local-stub` — заглушка без модели.

## Локальный запуск

Для `AI_PROVIDER=deepseek` нужен серверный ключ: `DEEPSEEK_API_KEY` в `.env` или файл `api_key.txt` в корне (не коммитить).

Для `AI_PROVIDER=local` нужен Ollama с моделью:

```powershell
ollama pull qwen2.5:3b
```

Установка и запуск:

```powershell
npm install
npm run dev:api
npm run dev:web
```

Веб: `http://127.0.0.1:5173`  
API: `http://127.0.0.1:8787`

Мобильное приложение:

```powershell
$env:EXPO_PUBLIC_API_URL="http://10.0.2.2:8787" # Android emulator
npm run dev:mobile
```

Для реального телефона замени `10.0.2.2` на IP компьютера в локальной сети.

## API

- `GET /health`
- `GET /api/notes`
- `POST /api/notes`
- `POST /api/notes/:id/analyze`
- `DELETE /api/notes/:id`

## Docker

```powershell
docker compose -f infra/compose.yaml up -d --build
```

Веб будет на `http://127.0.0.1:8080`.

## Переменные

- `OLLAMA_URL` — по умолчанию `http://127.0.0.1:11434`;
- `OLLAMA_MODEL` — по умолчанию `qwen2.5:3b`;
- `PORT` — по умолчанию `8787`;
- `DATA_FILE` — путь к JSON-хранилищу заметок;
- `EXPO_PUBLIC_API_URL` — адрес API для мобильного приложения.

Секреты в репозиторий не коммитятся.

