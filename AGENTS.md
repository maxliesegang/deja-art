# Agent notes

See [README.md](README.md) for commands, structure and decisions.

- Write code comments and all Markdown files in English. Keep them short and plain; comment only what the code does not show.
- Interface texts live in `src/i18n`. Add every new text in all five languages.
- Never lose or upload visits. Database changes need a new Dexie version and a migration test.
- Any new host must be added to the Content Security Policy in `vite.config.ts` and to the privacy text.
- Before finishing, run `npm run typecheck`, `npm test` and `npm run test:e2e`.
