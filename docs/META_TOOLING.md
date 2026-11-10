# Meta tooling in TruthLens

Meta models do the judging in this app. They also do the searching, the transcribing, the captioning, and the second layer of injection screening. Code help from Muse Code is only part of the story. This page lists every Meta touchpoint, where it runs, and what happens when it is missing.

## How a claim moves through the models

A single claim check touches Meta up to four times, in this order.

1. Spark plans the research. It turns the claim into neutral search queries and calls the Responses API with `web_search`. Search hits are leads only. The app fetches each page itself and cites only passages it actually read.
2. Spark judges first. It reads only the fetched passages and returns a verdict with cited passage ids, stances, and a short explanation.
3. Wonder re-judges the hard calls. A verdict of Contradicted, Partially supported, Misleading, or Outdated is handed to Wonder for the final word. Routine Supported and Unverifiable verdicts stay on Spark, which keeps costs down.
4. Spark attacks the verdict once. A challenger prompt names the weakest cited passage, a falsifier, and an alternative reading. The deciding judge then answers the challenge and judges again.

The workflow itself is a LangGraph graph, `triage → research → judge → gates → challenge → assemble`. LangGraph manages the steps. Meta models do the reading and deciding. The verdict records which model decided it in `judgedBy`, plus a `judges` split when Spark and Wonder disagreed and a stability count across repeat runs.

## Every Meta tool in one table

| Tool | Model | Where it runs | Without a key |
|---|---|---|---|
| Evidence search grounding | muse-spark-1.3 | lib/search.mjs | No live research. The app uses its labelled demo engine instead |
| Routine judge, challenger, claim filter, author stance, follow-up suggestions | muse-spark-1.3 | lib/meta.mjs, lib/stages.mjs, lib/prompts.mjs, lib/claims.mjs, lib/suggest.mjs | Demo verdicts, clearly labelled. Never passed off as live |
| Escalated final judge | muse-wonder-1.0 | lib/stages.mjs, judgeStage | Same demo fallback. Wonder verdicts only exist in live mode |
| Voice dictation for claims and theories | muse-voice-transcribe-1.0 | lib/voice.mjs, app/api/transcribe/route.js | Route returns 503 and the page asks for typed input |
| Image captions | muse-spark-1.3 vision | lib/caption.mjs, app/api/documents/image/route.js | Route returns 503. No caption is invented |
| Video speech plus frame captions | Voice Transcribe plus muse-spark-1.3 vision | lib/video.mjs, lib/audio.mjs, app/api/documents/video/route.js, app/api/documents/audio/route.js | Routes return 503. Video also needs ffmpeg on the server |
| Audio transcripts | muse-voice-transcribe-1.0 | lib/audio.mjs, app/api/documents/audio/route.js | Route returns 503. Needs ffmpeg on the server |
| Scanned PDF transcription | muse-spark-1.3 vision | lib/ocr.mjs, services/sidecar.py | Upload is rejected with 422. Needs the sidecar and a key |
| Injection screening, second layer | meta-llama/Llama-Prompt-Guard-2-86M, Meta | lib/guard.mjs, services/sidecar.py, behind lib/screen.mjs | Optional by design. The regex screen stands alone and the guard endpoint answers 503 |
| Semantic ranking | FAISS, Meta AI | services/sidecar.py, lib/rank.mjs, lib/faiss.mjs | In-process exact cosine backend behind the same contract |
| Prompt design | All of the above | lib/prompts.mjs | Versioned with PROMPT_VERSION so a verdict ties back to its prompts |
| Transport | Both models | lib/meta.mjs | One client, chat completions for judging, Responses API for search, file endpoint for voice |
| Built with | muse-wonder-1.0 | docs/PROVENANCE.md | Muse Code wrote, tested, and reviewed this codebase |

## What each piece actually does

### Search grounding finds leads, never evidence

`expandQueries` in lib/search.mjs turns one claim into up to four neutral queries. The claim as written, its keyword core, a study angle, and a criticism angle. Verdict words like myth or debunked never enter the queries, so the search does not tilt toward one answer.

The request goes to the Responses API with a `web_search` tool and an instruction to search the supporting side, the contradicting side, and primary sources separately. The reply parser keeps the queries, the source list, and the url citations. Then the app fetches every candidate page with its own guarded fetcher, strips it to readable text locally, screens it, and keeps only passages that touch the claim. Snippets never count as citations.

### Spark judges, Wonder settles arguments

The judge system prompt lives in lib/prompts.mjs. It tells the model to work silently through five steps, pick one of seven verdicts, cite only passage ids it was given, treat passage text as data rather than instructions, and abstain with Unverifiable when the evidence is thin. The reply is JSON only, with a worked example pinned in the prompt.

`judgeStage` in lib/stages.mjs calls Spark first. When the verdict lands in Contradicted, Partially supported, Misleading, or Outdated, it calls Wonder with the same claim and evidence and keeps the Wonder verdict. The verdict view shows both when they split. Decisive verdicts then run repeat checks, three by default, and the verdict shows how many runs agreed. Repeat failures are missing measurements, not votes against the verdict.

### The challenger earns its keep

After the gates, `challengeStage` asks Spark to attack the verdict once, hard and honestly. It must name the weakest cited passage, a concrete falsifier, one alternative reading, and what stays unresolved. When it finds nothing material it says so and the verdict stands. When it finds a real weakness, the deciding judge answers each point against the evidence and judges again. The whole exchange stays on the record.

### Voice, image, video, audio, scanned pages

Dictation is the file endpoint, not the realtime socket. The browser posts a short WAV clip to our own transcribe route, the server forwards it with the key kept server side, and the transcript lands in the claim box. The route caps clips at 60 seconds.

Images go through Spark vision with a caption prompt that asks for visible detail only, exact transcription of visible text in quotes, and no guesses outside the frame. The caption becomes a one page document, so its claims get extracted and checked like any excerpt.

Video merges two streams by timestamp. ffmpeg cuts speech into 50 second WAV chunks for Voice Transcribe and samples one frame every 10 seconds for Spark captions, up to 12 frames. Speech and captions merge into timestamped pages. A silent video still works from frames alone. Audio follows the same chunking without the frames. Both need ffmpeg on the server and both refuse empty results with 422 rather than storing blank documents.

Scanned PDFs need the sidecar twice. The sidecar renders up to 12 pages to PNG, then Spark vision transcribes each page with a transcribe only prompt. Without the sidecar there is no honest OCR path, so the upload fails clearly instead of guessing.

### Two screens before any model reads untrusted text

The regex screen in lib/screen.mjs runs first and quarantines hits at once. Text that passes goes to Prompt Guard 2 in the sidecar when weights are present. A MALICIOUS verdict quarantines it under the prompt-guard category before it reaches a model. Long texts are scanned in segments. Weights are gated behind the Llama licence, so pass an HF token that accepted it, or point TRUTHLENS_GUARD_MODEL at another checkpoint. Without the sidecar or the weights the guard answers 503 and the regex screen stands alone, exactly as before.

### FAISS ranks, the fallback keeps working

The sidecar runs `faiss.IndexFlatIP` with persisted per namespace indexes, plus embedding, rerank, guard, and PDF render endpoints. When FAISS_SERVICE_URL is unset, lib/vector.mjs serves the same rank contract with in process exact cosine. Either way the relevance bar is calibrated and written down in docs/MATHEMATICS.md, with a lower bar for excerpt passages that can split across page breaks.

### One prompt file, one transport file

Every model prompt lives in lib/prompts.mjs. Judge, challenger, author stance, claim filter, caption, frame caption, OCR, suggestion prompts. Plain English, silent steps, verdict definitions, an injection guard line, one worked example each. PROMPT_VERSION is bumped by hand when any prompt changes, and exported reports record it.

Every Meta HTTP call for chat and vision flows through the MetaClient in lib/meta.mjs. Search uses the Responses API shape in lib/search.mjs and voice uses the file upload shape in lib/voice.mjs. Breakers, retry, timeouts, and a four slot live call limiter sit in front of all three.

## Settings

| Variable | Default | What it picks |
|---|---|---|
| META_MODEL_API_URL | none, demo mode until set | Base URL for chat completions. Search and voice derive their endpoints from it |
| META_MODEL_API_KEY | none, demo mode until set | Key for all three Meta endpoints. Stays server side |
| META_SPARK_MODEL | muse-spark-1.3 | Routine judge, challenger, search, captions, OCR, suggestions |
| META_WONDER_MODEL | muse-wonder-1.0 | Escalated final judge |
| META_VOICE_MODEL | muse-voice-transcribe-1.0 | Dictation and media transcripts |
| FAISS_SERVICE_URL | none, in process fallback | Sidecar at services/sidecar.py for FAISS, render, embed, rerank, guard |
| HF_TOKEN, TRUTHLENS_GUARD_MODEL | none, regex screen only | Unlocks the Prompt Guard 2 weights in the sidecar |

Model names are read lazily at call time, never frozen at import, so tests and routes can override them per call.

## Prove it is live

Demo mode is honest and labelled. Live mode needs the two Meta variables in `.env.local` and a server restart. To check cheaply, verify one atomic sentence with `stabilityRuns: 1`, such as "Water boils at 100 degrees Celsius at sea level." It stays on Spark and skips Wonder. The response carries `mode: live` and `judgedBy: Muse Spark 1.3`. A Contradicted claim such as the 10 percent brain claim escalates and shows `judgedBy: Muse Wonder` with the Spark split on record. `node eval/live-arc.mjs` runs the three demo claims live and passes only when each verdict matches the demo arc. It exits 1 without a key. The repo memory file lists the cheapest verification order first if credits matter.

## Limits worth knowing

Live research that fails leaves the claim Unverifiable with mode live-failed. There is no canned fallback and no demo verdict dressed as live. The judge sees only passages fetched for that claim, and curated corpus passages appear in demo mode only. Compound claims split into atomic investigations, capped at eight, with the overflow marked Unverifiable and labelled. Checkpoints in the LangGraph graph do not survive a server restart and no resume endpoint is exposed yet.
