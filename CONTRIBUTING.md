# Contributing to TruthLens AI

TruthLens is open source under the MIT license. Bug reports, verdict-quality
findings, and pull requests are welcome.

## Ground rules

- A verdict must cite only passages the app fetched itself. Never cite search
  snippets, and never invent a source.
- If the evidence cannot test a claim, the answer is `Unverifiable`. Abstention
  is a feature; guessing is a bug.
- Every prompt lives in `lib/prompts.mjs`. Do not scatter prompts through the
  codebase.
- Never commit keys. `.env.local` is gitignored; `.env.example` documents the
  variables with placeholder values only.

## Getting set up

```bash
npm install
cp .env.example .env.local   # set AUTH_SECRET at minimum
npm run dev
```

Full stack with Postgres, FAISS, and the OCR sidecar: `docker compose up --build`.
See [SETUP.md](SETUP.md) for the detailed path.

## Before you open a pull request

Run the same checks CI runs:

```bash
npm test
npm run typecheck
npm run lint
npm run build
npm run test:e2e   # once: npx playwright install --with-deps chromium
```

`npm run eval` and `node eval/live-arc.mjs` need a live model key and are not
part of CI. Run them when you change research, judging, or verdict logic, and
say in the PR what they returned.

## Pull requests

- Keep the change focused. One behaviour per PR.
- Add or update tests for anything you fix. A fix without a failing-then-passing
  test is unfinished.
- Explain the evidence path for verdict changes: which stage changed, what the
  old verdict was, and what the new one is.
- Note any new environment variable in `.env.example` and in the README.

## Reporting security issues

Do not open a public issue. See [SECURITY.md](SECURITY.md).
