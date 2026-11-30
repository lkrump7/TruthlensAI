# TruthLens AI

Don't just read information. Investigate it, challenge it, and discover the evidence behind it.

An evidence-verification app for the Meta Global AI Developer Hackathon 2026. Paste or dictate a claim, upload an excerpt, or give it a website, and TruthLens extracts and preserves every claim, automatically verifies the 20 most significant in the background, and lets you investigate the rest yourself: verify any claim on demand, submit your own claims and theories in your own words (checked against the excerpt's passages and against independent evidence), and challenge any verdict with a recorded follow-up investigation. Every verdict cites only fetched passages — or is an honest `Unverifiable`.

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:3000 in your browser.

Production: `npm run build && npm start`. Tests: `npm test` (681 tests, `node --test`), `npm run typecheck`, `npm run lint`, `npm run coverage`, `npm run eval` (live evaluation, needs the Meta key).
Release check: `node eval/live-arc.mjs` runs the three demo claims live and passes only when each verdict matches the demo arc (needs the Meta key, exits 1 without one). Run it before a release. It is not part of `npm test`.

Full stack with Postgres + FAISS + OCR sidecar: `docker compose up --build`, then open http://localhost:3000.
Local sidecar without Docker: `.venv/bin/python services/sidecar.py 8100` and set `FAISS_SERVICE_URL=http://127.0.0.1:8100`.
Postgres instead of the file store: set `DATABASE_URL` (schema is created automatically; verified against a real Postgres in this session).
Accounts are off by default: no sign-in is shown, and everyone uses the shared workspace with full capability — nothing is gated behind an account. To enable accounts, set `AUTH_ENABLED=true` and `AUTH_SECRET` (scrypt-hashed passwords, signed session cookie, owner-scoped documents).

## Demo script (2 minutes)

TruthLens is built first for researchers and journalists who need to check a claim before they publish or build on it. Truth seekers, lifelong learners, students, and nonfiction readers use the same workspace.

1. Open the seeded excerpt, *The Mind, Examined*. It reads as a draft under fact-check. Its claims carry verdict stamps, and page 3 holds a planted prompt injection that never becomes a claim. The document card reports the quarantine.
2. Check `Water boils at 100 degrees Celsius at sea level.` Watch the stages run in order. The verdict is **Supported**, with the fetched passage cited.
3. Check `Humans only use 10% of their brains.` The verdict is **Contradicted**. Two independent sources push back, the challenge round is on record, and the verdict view shows how many times the claim was judged on the same evidence and whether the runs agreed.
4. Check `The village of Upper Snelgrove brewed exactly 41 barrels of ale in March 1731.` The verdict is **Unverifiable**. Nothing fetched could test it, and the app says so instead of guessing.
5. Download the report for the Contradicted claim. It carries the claim, the verdict, the passages with their addresses, the run count, and the limits. A journalist can attach it to a story file. A researcher can cite it in working notes.

One run of a language model is a sample, not a measurement. TruthLens does not promise the same verdict on every run. It promises the evidence, the citations, the disagreement, and the abstention are inspectable every time.

## How a claim gets checked

When you submit a claim, TruthLens works through five steps. The labels below are the technical names; you don't need them to use the app.

1. **Pull out the claims** (`Spark extracts`). The claim you typed — or every claim in a document you uploaded — is pulled out and kept as-is, so nothing is quietly reworded before checking.
2. **Find the evidence** (`Vector index retrieves`). TruthLens searches for sources on both sides, fetches the pages itself, and keeps only passages it actually read. Search results alone are never cited.
3. **Screen out hidden instructions** (`Prompt Guard screens`). Excerpts and web pages sometimes contain text written as instructions for an AI rather than as content. That text is set aside before any judging happens, and the document card tells you when pages were cleaned this way.
4. **Argue both sides** (`Advocate vs Skeptic`). Before a verdict, the evidence is tested from two angles: the strongest case for the claim, and the strongest case against it. If the two judges disagree, the disagreement is shown on the verdict instead of being hidden.
5. **Decide** (`Wonder judges`). A final judge weighs only the fetched passages and returns a verdict — Supported, Contradicted, Partially supported, Misleading, Outdated, or Unverifiable — with the passages listed so you can read them yourself.

## Meta AI tool usage

Meta models do the judging here, not just the coding. One claim check can touch Meta four times. Spark plans neutral search queries and grounds them with `web_search`, Spark judges first on fetched passages only, Wonder re-judges the hard calls, and Spark attacks the verdict once as challenger before the final word. Search hits are leads. Only passages the app fetched itself get cited.

Full detail with request shapes, settings, and fallbacks: [docs/META_TOOLING.md](docs/META_TOOLING.md).

| Meta tool | Where it runs | What it does |
|---|---|---|
| Muse Spark 1.3 | [lib/meta.mjs](lib/meta.mjs), [lib/search.mjs](lib/search.mjs), [lib/stages.mjs](lib/stages.mjs), [lib/claims.mjs](lib/claims.mjs), [lib/suggest.mjs](lib/suggest.mjs) | Neutral research queries, routine Evidence Judge, challenger, claim filter, author stance, follow-up suggestions |
| Muse Wonder | [lib/stages.mjs](lib/stages.mjs) | Final judge for Contradicted, Partially supported, Misleading, and Outdated verdicts, including challenged revisions. The verdict records `judgedBy` plus the Spark/Wonder split when they disagreed |
| Meta search grounding | [lib/search.mjs](lib/search.mjs) | Responses API with `web_search`, one query set per side plus primary sources. Verdict words never enter the queries |
| Muse Voice Transcribe | [lib/voice.mjs](lib/voice.mjs), [app/api/transcribe/route.js](app/api/transcribe/route.js) | Dictation for claims and theories. Short WAV clip, key stays server side. Returns 503 without a key, so the page asks for typed input |
| Muse Spark 1.3 vision | [lib/caption.mjs](lib/caption.mjs), [lib/video.mjs](lib/video.mjs), [lib/ocr.mjs](lib/ocr.mjs) | Image captions, video frame captions every 10 seconds up to 12 frames, scanned page transcription. Captions become document text and get checked like excerpts |
| Voice Transcribe plus ffmpeg | [lib/audio.mjs](lib/audio.mjs), [lib/video.mjs](lib/video.mjs) | Audio and video speech in 50 second chunks, merged into timestamped pages. Needs ffmpeg. Empty results are rejected, never stored blank |
| Meta Model API | [lib/meta.mjs](lib/meta.mjs) | One transport. Chat completions for judging and vision, Responses API for search, file endpoint for voice |
| FAISS, Meta AI | [services/sidecar.py](services/sidecar.py), [lib/rank.mjs](lib/rank.mjs) | `faiss.IndexFlatIP` sidecar for semantic rank. In process exact cosine behind the same contract when no sidecar runs |
| Llama Prompt Guard 2, Meta | [lib/guard.mjs](lib/guard.mjs), [services/sidecar.py](services/sidecar.py), behind [lib/screen.mjs](lib/screen.mjs) | Second screening layer after the regex screen. `MALICIOUS` quarantines text before any model reads it. Optional. Without weights or sidecar the endpoint answers 503 and the regex screen stands alone |
| Prompt design | [lib/prompts.mjs](lib/prompts.mjs) | Every prompt in one versioned file. Silent steps, verdict definitions, injection guard, one worked example each. JSON out, never free-form reasoning |
| Muse Code | Development | Built, tested, reviewed, and bug-hunted with Muse Code. See [docs/PROVENANCE.md](docs/PROVENANCE.md) |

Model names are configurable: `META_SPARK_MODEL`, `META_WONDER_MODEL`, `META_VOICE_MODEL`. Without a Meta key the app runs a clearly labelled demo engine. It never presents demo verdicts as live. Live failures leave the claim `Unverifiable` with mode `live-failed`.

## Agentic workflow (LangGraph)

Investigations run as a LangGraph JS workflow in [graph.mjs](lib/graph.mjs): `triage → research → judge → gates → challenge → assemble`, orchestrating the stage functions in [stages.mjs](lib/stages.mjs). The graph adds in-process checkpointed state (per-thread, via LangGraph's `MemorySaver` — checkpoints do not survive a server restart and no resume endpoint is exposed yet), conditional short-circuits (opinions stop at triage, empty research abstains), and a recorded `trajectory` on every verdict showing which nodes ran. Decomposition, compound roll-up, and all verdict logic are unchanged — LangGraph manages the workflow; Meta models do the research and judging. No Python rewrite, no Jev, no additional providers.

## Proof of work

Development timeline, verification log, and how to reproduce the checks: [docs/PROVENANCE.md](docs/PROVENANCE.md). Core principles: [docs/PRINCIPLES.md](docs/PRINCIPLES.md).

## Live Meta mode

Set `META_MODEL_API_URL` and `META_MODEL_API_KEY` in `.env.local` (copy `.env.example`). The verify route then researches and judges live and marks responses `live`. If live research fails, the claim is left `Unverifiable` with mode `live-failed` — there is no canned fallback and no state where a demo verdict is labelled live. Without keys the app labels demo mode on screen.

## Known limits of this build

- Website sources take one public URL at a time (`POST /api/documents/url`). The page is fetched with the same guarded fetcher used for evidence, stripped to readable text locally, and stored as a website document with its address on the card. Meta search grounding finds pages; it does not supply the document text, because snippets are leads and only fetched passages count. Pages with too little readable text are rejected with 422.
- Voice dictation needs a Meta key. Without one the transcribe route returns 503 and the page tells the reader to type instead.
- Document upload takes pasted text as-is (no page separators needed; long pastes are paginated at paragraph boundaries by `lib/paste.mjs`, and `--- page ---` lines are still honoured) or a file: PDF with a text layer (extracted by `lib/pdf.mjs`, 15 MB cap) or DOCX (text extracted by `lib/docx.mjs`, 15 MB cap, pages split on explicit page breaks). Scanned PDFs use OCR when the sidecar and Meta vision are configured; otherwise the upload is honestly rejected with 422.
- Image upload (PNG/JPEG/WebP/GIF, 10 MB cap) needs a Meta key: Muse Spark writes the caption and the caption is checked as a one-page document. Without a key the route returns 503 and no caption is invented.
- Video upload (MP4/MOV/WebM/MKV, 100 MB and 10 minutes cap) needs a Meta key and ffmpeg on the server. Speech and frame captions merge into timestamped pages. A silent video still becomes a document from its frames alone; a video with neither speech nor readable frames is rejected with 422.
- Audio upload (MP3/WAV/M4A/OGG/OPUS/FLAC/AAC, 50 MB and 10 minutes cap) needs a Meta key and ffmpeg on the server. Speech is transcribed in 50-second chunks with Muse Voice Transcribe and stored as timestamped pages, then checked like an excerpt. A file with no transcribed speech is rejected with 422.
- Documents persist to `data/documents.json`, or to Postgres when `DATABASE_URL` is set. Accounts and owner-scoping are in; no jobs queue and no single 0–100 truth score — deliberate: the Evidence Intelligence Report shows coverage and high-impact disputed claims instead.
- In live mode the judge sees only passages fetched from the live web for that claim; if none survive fetching, relevance, and screening, the result is `Unverifiable`. The curated corpus is used only in demo mode.

## Contributing

TruthLens is open source and contributions are welcome. Start with
[CONTRIBUTING.md](CONTRIBUTING.md): it lists the checks CI runs and the one rule
that matters most — a verdict cites only passages the app fetched itself, or it
says `Unverifiable`.

Security problems go through [SECURITY.md](SECURITY.md), never a public issue.

## License

MIT. See [LICENSE](LICENSE). Use it, fork it, ship it; keep the copyright notice.

Third-party model weights, APIs, and the photographs under `public/mockup/` and
`images/` are not covered by that license. Meta models, OpenRouter, and any other
provider you point the app at remain under their own terms, and you supply your
own keys.

