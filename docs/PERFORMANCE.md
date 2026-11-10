# Performance tests

Run the Node benchmarks with `npm run test:perf`. Each workload has three warm-up runs and 20 measured runs. The output includes median and p95 latency, plus throughput at the median. For concurrent workloads, one sample covers a full wave and the throughput counts the work completed in that wave. Assertions check outputs on every run.

```sh
npm run test:perf
npm run test:perf -- search.tfidf research.cold
npm run --silent test:perf -- --json > performance.json
```

Arguments select scenarios by substring. The benchmarks cover deflated PDF extraction, document chunking and claim extraction, TF-IDF and BM25, long and malformed web pages, research cache misses and hits, concurrent investigations, batch writes, and concurrent file-store reads. Research and graph runs use fixed HTML, search, embedding, reranking, and judging responses. Batch runs start with an empty history each time. All persistence uses a temporary directory.

For the browser and streaming benchmarks, build the production app and install Playwright's Chromium if needed.

```sh
npx playwright install chromium
npm run build
npm run test:perf:browser
```

The browser command starts its own production server on a loopback port in demo mode and uses a temporary store. It opens six fresh browser contexts per desktop and emulated mobile profile. The output includes navigation latency, time until the composer is visible, transferred JavaScript, and time from submitting a claim to rendering its cited verdict. It also runs eight waves of six concurrent SSE requests and checks that each verdict has citations and a distinct saved history ID. Browser timings use local assets and the host machine's CPU.

For before-and-after comparisons, run both revisions on the same machine and Node version with other tests idle. Use the same scenario and distinguish a research cache miss from a process cold start. Live model and search latency, sidecar inference, and Postgres require separate measurements.

`npm test` includes regression checks for exact TF-IDF scores and ordering, large inputs that previously stalled parsing, duplicate page ranking, and redundant graph checkpoints.
