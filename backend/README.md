# Kora backend

Accounts (email + confirmation code + password), one free start per device, token ledger and an OpenAI-compatible AI proxy for the Kora Learning Obsidian plugin.

```bash
npm install
cp .env.example .env   # PROVIDER=mock works offline
npm start              # http://localhost:8787 (web account page at /)
npm test
```

Requires Node.js 22.13+ (built-in `node:sqlite`). Full documentation (in Russian): [../docs/backend.md](../docs/backend.md).

Not deployed anywhere; payments and email delivery are stubs (see docs).
