# Load test report

22 December 2026. Status: **passed locally; the deployed host was not tested.**

## Method

`evaluation/load_test.py` starts one uvicorn worker and drives it with closed-loop virtual users (no think time). It refuses any host that is not local or staging. Requests are a 4:3:2:1 mix of writing review, AI-signal check, similarity (local corpus, no public sources) and rewrite, on synthetic documents of 150 to 3,000 words. The rate limit was raised for the test. Raw results, including each endpoint: `data/benchmarks/load_test.json`.

Machine: Intel i5-8350U (8 logical CPUs), Windows 11; the load generator ran on the same machine.

## Results

| Stage | Users | Successful requests/s | p50 ms | p95 ms | p99 ms | Errors |
|---|---|---|---|---|---|---|
| Smoke | 1 | 10.6 | 41 | 385 | 475 | 0 |
| Baseline | 4 | 9.1 | 324 | 876 | 1,329 | 0 |
| Gradual | 2, 8, 16, 32 | 6.8 | 1,751 | 3,582 | 7,629 | 0 |
| Sustained 90 s | 16 | 11.4 | 1,296 | 2,554 | 2,964 | 0 |
| Burst | 64 | 9.8 | 3,236 | 17,605 | 17,793 | 0 |
| Recovery | 4 | 9.1 | 312 | 1,002 | 1,294 | 0 |

Server CPU about 1 core; peak memory 79 MB; healthy afterwards.

## Reading

One worker handles about 10 requests per second and uses one core, so more users only add waiting. With 64 simultaneous users, 1 in 20 requests waits over 17 s. Latency returns to baseline afterwards.

## Not measured, and next action

Queue depth; browser-side processing time; the free Render instance (less CPU, cold starts); long soak. No capacity figure for production follows from this. Next: run the same script against a staging copy of the deployed container, and try a second worker there if memory allows.
