# error-cap: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **640 errors** per operation, routing the work through `error-cap` adds **90.0 ms** per operation compared with a bare-minimum baseline (**6,665× the baseline**). Overall, it grows O(n) with workload size (measured exponent 0.97). At list prices that is on the order of **~$0.1 – $1 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (640 errors) | Largest (10240 errors) |
| --- | --- | --- |
| Added latency per operation | 90.0 ms | 1.31 s |
| Added latency, relative to baseline | 6,665× baseline | 8,866× baseline |
| Added CPU time per operation | 98.6 ms | 1.33 s |
| Added memory per operation (heap delta) | 1.9 MiB | 5.9 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.1 – $1 | ~$1 – $10 |
| Single-core throughput ceiling of the overhead alone | 11 ops/s | 1 ops/s |
| Shipped code parsed at every cold start (gzip) | 5.4 KiB | 5.4 KiB |

## 1. End-to-end: the package's total impact

Shows what a team pays, per failed operation, to turn a thrown value into a safe client answer instead of reading its message directly. This is the floor of the package's cost.

- **Baseline (no package):** A loop of n calls that read the message of a plain Error, with no package involved.
- **With the package:** The same loop of n calls, each normalizing a plain Error and building the client answer with toClientError.

Both sides use empty or minimal functions on purpose. The difference is then the package's own cost, not the cost of the work an application would plug into it. Real applications add their own work on top; this is the floor the package imposes.

**Variables that could change this result**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| errors per operation | swept | The tier axis: how many errors one operation normalizes and answers. |
| error shape | fixed at "plain Error, no cause, no personal data" | The smallest realistic input. Shapes with causes and personal data are measured per function. |
| runtime | fixed at "node" | Measured on Node only; Bun and Deno are not benchmarked. |

The baseline is an empty or minimal function, so it costs almost nothing. The _relative_ overhead can then look enormous (shown as a multiple of the baseline). Read the absolute columns (time, CPU and dollars added): they are what a bill and a latency budget are made of.

| errors | Baseline | With package | Added | Added vs baseline | Added CPU | Est. $ / 1M ops |
| --- | --- | --- | --- | --- | --- | --- |
| 20 | 3.67 µs | 6.60 ms | 6.60 ms | 1,801× baseline | 7.44 ms | $0.014 – $0.084 |
| 40 | 3.96 µs | 9.44 ms | 9.43 ms | 2,385× baseline | 10.6 ms | $0.020 – $0.119 |
| 80 | 5.23 µs | 14.4 ms | 14.4 ms | 2,763× baseline | 16.1 ms | $0.030 – $0.181 |
| 160 | 6.41 µs | 26.0 ms | 26.0 ms | 4,050× baseline | 28.8 ms | $0.054 – $0.324 |
| 320 | 10.7 µs | 47.1 ms | 47.1 ms | 4,425× baseline | 51.3 ms | $0.098 – $0.577 |
| 640 | 13.5 µs | 90.0 ms | 90.0 ms | 6,665× baseline | 98.6 ms | $0.187 – $1.11 |
| 1280 | 24.8 µs | 174 ms | 174 ms | 6,998× baseline | 186 ms | $0.362 – $2.09 |
| 2560 | 42.3 µs | 346 ms | 346 ms | 8,174× baseline | 362 ms | $0.720 – $4.08 |
| 5120 | 78.5 µs | 698 ms | 698 ms | 8,902× baseline | 717 ms | $1.45 – $8.06 |
| 10240 | 147 µs | 1.31 s | 1.31 s | 8,866× baseline | 1.33 s | $2.72 – $14.93 |

**How the total grows:** O(n) (linear), exponent 0.97 over 10 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 640 | At 10240 |
| --- | --- | --- | --- | --- | --- | --- |
| `normalizeError` | error | O(n) | O(n) | ✅ matches | 83.4 ms | 1.27 s |
| `normalizeError (cause, code and personal data)` | error | O(n) | O(n) | ✅ matches | 235 ms | 3.59 s |
| `toClientError` | error | O(n) | O(n) | ✅ matches | 2.14 ms | 27.2 ms |
| `stringifyError` | error | O(n) | O(n) | ✅ matches | 14.4 ms | 206 ms |
| `toLogProperties` | error | O(n) | O(n) | ✅ matches | 7.88 ms | 107 ms |
| `guard (success path)` | error | O(n) | O(n) | ✅ matches | 1.18 ms | 13.2 ms |
| `invalidInput` | error | O(n) | O(n) | ✅ matches | 46.9 ms | 733 ms |
| `internalDefect` | error | O(n) | O(n) | ✅ matches | 35.2 ms | 545 ms |
| `fromProblemDetails` | error | O(n) | O(n) | ✅ matches | 30.5 ms | 464 ms |
| `rebuildError` | error | O(n) | O(n) | ✅ matches | 29.6 ms | 432 ms |
| `toOtelAttributes` | error | O(n) | O(n) | ✅ matches | 267 µs | 3.57 ms |
| `tryCatch (success path)` | error | O(n) | O(n) | ✅ matches | 957 µs | 10.9 ms |

### `normalizeError`

**Why we benchmark it.** Every error passes through it once, so its cost is paid on every failure path.

**What poor performance would mean.** Failures get slower exactly when load is highest, and a retry storm multiplies the slowdown.

**Expected growth: O(n).** Each call inspects one error of bounded size (limits cap depth, properties and string length), so n calls cost n times a constant.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| errors per operation | swept | The tier axis. |
| error shape | variant | A plain Error and an error with a cause and a code are measured by the cause-and-code entry below. |

**Deliberately not covered**

- **concurrent callers**: normalize is synchronous and a normalizer keeps no per-call state, so concurrency cannot change its cost.
- **hostile input at the limits**: Limit behavior is covered by the unit tests; a benchmark would only show the capped cost.

**In the end-to-end run:** Called once per error.

**Measured: O(n)** (exponent 0.99, 10 sizes): ✅ matches.

| errors | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 3.81 ms | 5.26 ms | 8.20 ms | 2.1 MiB | 263 |
| 40 | 6.74 ms | 8.76 ms | 15.1 ms | 4.3 MiB | 148 |
| 80 | 12.1 ms | 14.5 ms | 21.3 ms | 502.9 KiB | 82 |
| 160 | 22.5 ms | 24.2 ms | 32.2 ms | 955.1 KiB | 44 |
| 320 | 42.9 ms | 45.5 ms | 54.0 ms | 1.8 MiB | 23 |
| 640 | 83.4 ms | 84.6 ms | 94.3 ms | 3.6 MiB | 12 |
| 1280 | 162 ms | 162 ms | 173 ms | 7.2 MiB | 6 |
| 2560 | 321 ms | 364 ms | 336 ms | 14.3 MiB | 3 |
| 5120 | 660 ms | 717 ms | 684 ms | 12.5 MiB | 2 |
| 10240 | 1.27 s | 1.30 s | 1.29 s | 6.6 MiB | 1 |

### `normalizeError (cause, code and personal data)`

**Why we benchmark it.** Real errors carry causes, codes and text that needs redaction, which is the expensive path.

**What poor performance would mean.** Redaction of long messages would slow every failure that carries user text.

**Expected growth: O(n).** Each call walks a bounded cause chain and runs a fixed set of linear redaction patterns over strings capped in length.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| errors per operation | swept | The tier axis. |
| error shape | fixed at "message with an email, an IP and a token; one cause" | Triggers every string redaction pass. |

**Deliberately not covered**

- **aggregate errors**: Their cost is the sum of their children, which this entry measures.

**In the end-to-end run:** Not part of the end-to-end loop, which uses a plain Error.

**Measured: O(n)** (exponent 0.98, 10 sizes): ✅ matches.

| errors | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 8.74 ms | 10.9 ms | 16.5 ms | 6.2 MiB | 114 |
| 40 | 15.8 ms | 17.9 ms | 23.8 ms | 12.3 MiB | 63 |
| 80 | 31.4 ms | 31.8 ms | 42.5 ms | 8.7 MiB | 32 |
| 160 | 59.6 ms | 62.4 ms | 69.7 ms | 1.3 MiB | 17 |
| 320 | 114 ms | 116 ms | 124 ms | 2.5 MiB | 9 |
| 640 | 235 ms | 273 ms | 247 ms | 4.9 MiB | 4 |
| 1280 | 458 ms | 464 ms | 474 ms | 9.8 MiB | 2 |
| 2560 | 886 ms | 921 ms | 904 ms | 3.4 MiB | 1 |
| 5120 | 1.78 s | 1.82 s | 1.81 s | 6.4 MiB | 1 |
| 10240 | 3.59 s | 3.62 s | 3.62 s | 8.6 MiB | 0 |

### `toClientError`

**Why we benchmark it.** It runs on every response that carries an error.

**What poor performance would mean.** Every failing request pays the slowdown on its way to the client.

**Expected growth: O(n).** Each call copies a fixed number of fields from one error.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| errors per operation | swept | The tier axis. |
| message resolver | fixed at "none" | No resolver, so no locale lookup. |

**Deliberately not covered**

- **locale lookup**: A resolver adds a map lookup per call; its cost depends on the app's catalog size.

**In the end-to-end run:** Called once per error.

**Measured: O(n)** (exponent 0.92, 10 sizes): ✅ matches.

| errors | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 83.2 µs | 124 µs | 209 µs | 46.1 KiB | 12,021 |
| 40 | 169 µs | 246 µs | 406 µs | 91.8 KiB | 5,922 |
| 80 | 314 µs | 482 µs | 773 µs | 182.5 KiB | 3,186 |
| 160 | 566 µs | 925 µs | 1.19 ms | 363.8 KiB | 1,767 |
| 320 | 1.15 ms | 1.93 ms | 2.49 ms | 727.3 KiB | 867 |
| 640 | 2.14 ms | 2.91 ms | 4.46 ms | 1.4 MiB | 467 |
| 1280 | 3.80 ms | 4.71 ms | 6.06 ms | 2.8 MiB | 263 |
| 2560 | 7.32 ms | 8.39 ms | 9.67 ms | 5.7 MiB | 137 |
| 5120 | 13.7 ms | 14.5 ms | 16.1 ms | 11.3 MiB | 73 |
| 10240 | 27.2 ms | 28.1 ms | 29.6 ms | 22.6 MiB | 37 |

### `stringifyError`

**Why we benchmark it.** It runs when an error crosses a process boundary, such as a queue or a worker.

**What poor performance would mean.** Errors sent between services get slower in proportion to their size.

**Expected growth: O(n).** Each call serializes one error whose size the limits cap.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| errors per operation | swept | The tier axis. |
| diagnostics | fixed at "off" | The default, public-only output. |

**Deliberately not covered**

- **diagnostics on**: It adds the redacted message and stack; the cost grows with their capped length.

**In the end-to-end run:** Not part of the end-to-end loop.

**Measured: O(n)** (exponent 0.97, 10 sizes): ✅ matches.

| errors | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 526 µs | 803 µs | 1.17 ms | 457.2 KiB | 1,901 |
| 40 | 1.04 ms | 1.60 ms | 2.35 ms | 909.7 KiB | 957 |
| 80 | 1.94 ms | 2.69 ms | 4.17 ms | 1.8 MiB | 515 |
| 160 | 3.68 ms | 4.53 ms | 5.97 ms | 3.5 MiB | 272 |
| 320 | 7.15 ms | 7.90 ms | 9.74 ms | 7.0 MiB | 140 |
| 640 | 14.4 ms | 15.3 ms | 17.3 ms | 14.0 MiB | 70 |
| 1280 | 26.8 ms | 28.4 ms | 30.4 ms | 27.9 MiB | 37 |
| 2560 | 53.3 ms | 55.5 ms | 60.8 ms | 23.9 MiB | 19 |
| 5120 | 106 ms | 110 ms | 120 ms | 15.6 MiB | 9 |
| 10240 | 206 ms | 207 ms | 224 ms | 27.5 MiB | 5 |

### `toLogProperties`

**Why we benchmark it.** It runs once for every error that is logged, which is usually every error.

**What poor performance would mean.** Logging an error costs more than the work that failed.

**Expected growth: O(n).** Each call copies a fixed number of fields from one error whose size the limits cap.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| errors per operation | swept | The tier axis. |
| diagnostics | fixed at "present" | The normalized error carries diagnostics, which the properties include. |

**Deliberately not covered**

- **snippet and origin**: They add two short strings; the unit tests cover their content.

**In the end-to-end run:** Not part of the end-to-end loop.

**Measured: O(n)** (exponent 0.94, 10 sizes): ✅ matches.

| errors | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 350 µs | 535 µs | 825 µs | 313.8 KiB | 2,861 |
| 40 | 612 µs | 1.02 ms | 1.20 ms | 622.7 KiB | 1,633 |
| 80 | 1.25 ms | 2.13 ms | 2.46 ms | 1.2 MiB | 801 |
| 160 | 2.36 ms | 3.24 ms | 4.95 ms | 2.4 MiB | 424 |
| 320 | 4.26 ms | 5.17 ms | 6.82 ms | 4.8 MiB | 234 |
| 640 | 7.88 ms | 9.14 ms | 14.0 ms | 8.6 MiB | 127 |
| 1280 | 15.3 ms | 17.2 ms | 22.0 ms | 16.1 MiB | 66 |
| 2560 | 28.0 ms | 37.6 ms | 36.8 ms | 29.0 MiB | 36 |
| 5120 | 54.7 ms | 57.9 ms | 67.4 ms | 26.6 MiB | 18 |
| 10240 | 107 ms | 112 ms | 114 ms | 15.9 MiB | 9 |

### `guard (success path)`

**Why we benchmark it.** It wraps calls in code that must stay small, such as a browser bundle, where the success path is by far the most common.

**What poor performance would mean.** Every guarded call, successful or not, pays the wrapper's cost.

**Expected growth: O(n).** Each call runs one function and builds one result tuple.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| calls per operation | swept | The tier axis. |
| outcome | fixed at "success" | The failure path is the invalid-input entry. |

**Deliberately not covered**

- **timeouts and signals**: They make the call asynchronous and add a timer; the unit tests cover them.

**In the end-to-end run:** Not part of the end-to-end loop.

**Measured: O(n)** (exponent 0.87, 10 sizes): ✅ matches.

| errors | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 46.4 µs | 60.8 µs | 137 µs | 38.8 KiB | 21,531 |
| 40 | 101 µs | 165 µs | 305 µs | 77.6 KiB | 9,922 |
| 80 | 186 µs | 246 µs | 529 µs | 154.5 KiB | 5,364 |
| 160 | 376 µs | 460 µs | 1.05 ms | 308.2 KiB | 2,657 |
| 320 | 600 µs | 866 µs | 1.41 ms | 611.8 KiB | 1,668 |
| 640 | 1.18 ms | 1.61 ms | 2.77 ms | 1.2 MiB | 849 |
| 1280 | 2.13 ms | 2.88 ms | 4.91 ms | 2.4 MiB | 470 |
| 2560 | 3.94 ms | 4.53 ms | 7.42 ms | 4.7 MiB | 254 |
| 5120 | 7.21 ms | 8.10 ms | 11.1 ms | 9.5 MiB | 139 |
| 10240 | 13.2 ms | 14.1 ms | 17.8 ms | 18.8 MiB | 76 |

### `invalidInput`

**Why we benchmark it.** It builds the error for every call that got input it cannot use, which is the usual failure of a public function.

**What poor performance would mean.** Rejecting bad input costs more than doing the work, so a flood of bad requests costs more than good ones.

**Expected growth: O(n).** Each call builds one error of bounded size from two short strings.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| calls per operation | swept | The tier axis. |
| outcome | fixed at "error" | The function only returns the failure. |

**Deliberately not covered**

- **long parameter names**: Strings are capped in length, so the cost has a constant bound.

**In the end-to-end run:** Not part of the end-to-end loop.

**Measured: O(n)** (exponent 0.99, 10 sizes): ✅ matches.

| errors | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 1.86 ms | 2.79 ms | 4.16 ms | 1.7 MiB | 537 |
| 40 | 3.33 ms | 4.16 ms | 5.69 ms | 3.3 MiB | 300 |
| 80 | 6.23 ms | 7.35 ms | 8.72 ms | 6.6 MiB | 161 |
| 160 | 12.0 ms | 13.0 ms | 14.8 ms | 13.2 MiB | 83 |
| 320 | 24.4 ms | 25.2 ms | 28.6 ms | 26.3 MiB | 41 |
| 640 | 46.9 ms | 47.7 ms | 51.6 ms | 20.5 MiB | 21 |
| 1280 | 93.1 ms | 94.6 ms | 98.3 ms | 9.1 MiB | 11 |
| 2560 | 182 ms | 189 ms | 188 ms | 18.1 MiB | 5 |
| 5120 | 368 ms | 374 ms | 375 ms | 4.0 MiB | 3 |
| 10240 | 733 ms | 796 ms | 744 ms | 7.9 MiB | 1 |

### `internalDefect`

**Why we benchmark it.** It builds the error for a state a package's own code rules out, with the caught value as the cause.

**What poor performance would mean.** A defect that repeats under load makes every repeat slower.

**Expected growth: O(n).** Each call builds one error and reads the type name and code of one cause.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| calls per operation | swept | The tier axis. |
| cause | fixed at "a plain Error" | The common case: something was caught. |

**Deliberately not covered**

- **no cause**: It skips the cause step, so it is cheaper than the case measured.

**In the end-to-end run:** Not part of the end-to-end loop.

**Measured: O(n)** (exponent 0.99, 10 sizes): ✅ matches.

| errors | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 1.40 ms | 2.29 ms | 2.72 ms | 977.9 KiB | 715 |
| 40 | 2.68 ms | 3.58 ms | 5.35 ms | 1.9 MiB | 373 |
| 80 | 4.91 ms | 5.94 ms | 7.65 ms | 3.8 MiB | 203 |
| 160 | 9.24 ms | 10.1 ms | 12.4 ms | 7.6 MiB | 108 |
| 320 | 17.6 ms | 46.6 ms | 20.7 ms | 15.1 MiB | 57 |
| 640 | 35.2 ms | 35.6 ms | 40.6 ms | 30.2 MiB | 28 |
| 1280 | 69.5 ms | 71.2 ms | 74.6 ms | 28.3 MiB | 14 |
| 2560 | 136 ms | 143 ms | 143 ms | 24.5 MiB | 7 |
| 5120 | 282 ms | 288 ms | 289 ms | 16.7 MiB | 4 |
| 10240 | 545 ms | 605 ms | 561 ms | 31.9 MiB | 2 |

### `fromProblemDetails`

**Why we benchmark it.** It turns a problem body received from another service back into an error, once per failed upstream call.

**What poor performance would mean.** A failing dependency makes every caller slower while it is already failing.

**Expected growth: O(n).** Each call reads a fixed set of members from one body and builds one error.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| bodies per operation | swept | The tier axis. |
| body shape | fixed at "a body for CORE.UNKNOWN with no field problems" | The common case; field problems add at most a bounded list. |

**Deliberately not covered**

- **field problems**: They are capped at a fixed count, so they add a constant at most.

**In the end-to-end run:** Not part of the end-to-end loop.

**Measured: O(n)** (exponent 0.98, 10 sizes): ✅ matches.

| errors | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 1.27 ms | 1.90 ms | 2.72 ms | 883.0 KiB | 787 |
| 40 | 2.92 ms | 3.11 ms | 5.84 ms | 1.7 MiB | 342 |
| 80 | 4.28 ms | 5.11 ms | 7.18 ms | 3.4 MiB | 233 |
| 160 | 8.24 ms | 8.57 ms | 11.3 ms | 6.8 MiB | 121 |
| 320 | 15.1 ms | 16.6 ms | 18.3 ms | 13.6 MiB | 66 |
| 640 | 30.5 ms | 31.8 ms | 35.5 ms | 27.3 MiB | 33 |
| 1280 | 60.0 ms | 62.4 ms | 70.1 ms | 22.5 MiB | 17 |
| 2560 | 116 ms | 118 ms | 125 ms | 13.0 MiB | 9 |
| 5120 | 234 ms | 238 ms | 246 ms | 25.8 MiB | 4 |
| 10240 | 464 ms | 491 ms | 482 ms | 17.4 MiB | 2 |

### `rebuildError`

**Why we benchmark it.** It rebuilds a stored or received error so a mapper will publish it, once per such error.

**What poor performance would mean.** Reading errors back from a queue or a store gets slower with every error.

**Expected growth: O(n).** Each call reads a fixed set of members from one value and builds one error.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| errors per operation | swept | The tier axis. |
| value shape | fixed at "a stored error that holds only an identity code" | The smallest realistic input. |

**Deliberately not covered**

- **parameters and retry advice**: They add a bounded copy after redaction.

**In the end-to-end run:** Not part of the end-to-end loop.

**Measured: O(n)** (exponent 0.97, 10 sizes): ✅ matches.

| errors | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 1.24 ms | 1.77 ms | 2.87 ms | 879.0 KiB | 809 |
| 40 | 2.19 ms | 3.12 ms | 5.04 ms | 1.7 MiB | 457 |
| 80 | 4.04 ms | 4.96 ms | 6.92 ms | 3.4 MiB | 248 |
| 160 | 7.72 ms | 8.78 ms | 11.2 ms | 6.8 MiB | 130 |
| 320 | 14.8 ms | 17.5 ms | 18.4 ms | 13.6 MiB | 67 |
| 640 | 29.6 ms | 32.0 ms | 35.8 ms | 27.1 MiB | 34 |
| 1280 | 58.6 ms | 60.8 ms | 67.5 ms | 22.3 MiB | 17 |
| 2560 | 116 ms | 120 ms | 129 ms | 12.5 MiB | 9 |
| 5120 | 231 ms | 232 ms | 245 ms | 25.0 MiB | 4 |
| 10240 | 432 ms | 448 ms | 450 ms | 15.3 MiB | 2 |

### `toOtelAttributes`

**Why we benchmark it.** It runs once for every error that is attached to a span, which is usually every error.

**What poor performance would mean.** Tracing an error costs more than the work that failed.

**Expected growth: O(n).** Each call reads a fixed number of fields from one error.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| errors per operation | swept | The tier axis. |
| exception attributes | fixed at "off" | The default, which sets only the error type. |

**Deliberately not covered**

- **exception attributes**: They add three short strings, capped in length.

**In the end-to-end run:** Not part of the end-to-end loop.

**Measured: O(n)** (exponent 0.94, 10 sizes): ✅ matches.

| errors | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 15.7 µs | 18.6 µs | 16.8 µs | 16.8 KiB | 63,658 |
| 40 | 21.1 µs | 29.1 µs | 56.1 µs | 33.2 KiB | 47,306 |
| 80 | 35.5 µs | 56.3 µs | 92.4 µs | 66.0 KiB | 28,164 |
| 160 | 71.2 µs | 112 µs | 181 µs | 131.7 KiB | 14,047 |
| 320 | 132 µs | 227 µs | 295 µs | 263.0 KiB | 7,549 |
| 640 | 267 µs | 458 µs | 601 µs | 525.7 KiB | 3,747 |
| 1280 | 524 µs | 898 µs | 1.30 ms | 1.0 MiB | 1,907 |
| 2560 | 1.02 ms | 1.82 ms | 2.28 ms | 2.1 MiB | 978 |
| 5120 | 1.93 ms | 2.92 ms | 4.46 ms | 4.1 MiB | 518 |
| 10240 | 3.57 ms | 4.61 ms | 6.16 ms | 8.2 MiB | 280 |

### `tryCatch (success path)`

**Why we benchmark it.** It wraps calls that succeed far more often than they fail, so the success path is the one that matters.

**What poor performance would mean.** Every wrapped call, successful or not, pays the wrapper's cost.

**Expected growth: O(n).** Each call runs one function and builds one result tuple.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| calls per operation | swept | The tier axis. |
| outcome | fixed at "success" | The failure path is the normalize entry. |

**Deliberately not covered**

- **timeouts and signals**: They make the call asynchronous and add a timer; the unit tests cover them.

**In the end-to-end run:** Not part of the end-to-end loop.

**Measured: O(n)** (exponent 0.88, 10 sizes): ✅ matches.

| errors | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 40.7 µs | 46.4 µs | 124 µs | 37.8 KiB | 24,558 |
| 40 | 65.5 µs | 87.1 µs | 176 µs | 74.1 KiB | 15,258 |
| 80 | 117 µs | 169 µs | 290 µs | 149.9 KiB | 8,563 |
| 160 | 258 µs | 338 µs | 659 µs | 299.0 KiB | 3,872 |
| 320 | 444 µs | 634 µs | 1.06 ms | 592.6 KiB | 2,252 |
| 640 | 957 µs | 1.37 ms | 2.33 ms | 1.2 MiB | 1,045 |
| 1280 | 1.82 ms | 2.64 ms | 4.26 ms | 2.3 MiB | 551 |
| 2560 | 3.36 ms | 4.15 ms | 7.13 ms | 4.6 MiB | 298 |
| 5120 | 6.05 ms | 7.12 ms | 9.73 ms | 9.2 MiB | 165 |
| 10240 | 10.9 ms | 11.7 ms | 15.5 ms | 18.4 MiB | 92 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 640 errors** (whole operation: 90.0 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `normalize-error` | 640 | 53.4 s | 53.4 s | 594× baseline |
| `to-client-error` | 640 | 1.37 s | 1.37 s | 16× baseline |
| `normalize-error-personal` | 0 | 0 | 0 | 0.0% |
| `stringify` | 0 | 0 | 0 | 0.0% |
| `to-log-properties` | 0 | 0 | 0 | 0.0% |
| `guard` | 0 | 0 | 0 | 0.0% |
| `invalid-input` | 0 | 0 | 0 | 0.0% |
| `internal-defect` | 0 | 0 | 0 | 0.0% |
| `from-problem-details` | 0 | 0 | 0 | 0.0% |
| `rebuild-error` | 0 | 0 | 0 | 0.0% |
| `to-otel-attributes` | 0 | 0 | 0 | 0.0% |
| `try-catch` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 0 | 0.0% |

**At 10240 errors** (whole operation: 1.31 s)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `normalize-error` | 10240 | 1.30e+4 s | 1.30e+4 s | 9,955× baseline |
| `to-client-error` | 10240 | 279 s | 279 s | 214× baseline |
| `normalize-error-personal` | 0 | 0 | 0 | 0.0% |
| `stringify` | 0 | 0 | 0 | 0.0% |
| `to-log-properties` | 0 | 0 | 0 | 0.0% |
| `guard` | 0 | 0 | 0 | 0.0% |
| `invalid-input` | 0 | 0 | 0 | 0.0% |
| `internal-defect` | 0 | 0 | 0 | 0.0% |
| `from-problem-details` | 0 | 0 | 0 | 0.0% |
| `rebuild-error` | 0 | 0 | 0 | 0.0% |
| `to-otel-attributes` | 0 | 0 | 0 | 0.0% |
| `try-catch` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 0 | 0.0% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time; override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-18T20:27:55.124Z` → `2026-12-18T20:30:18.163Z` (143 s), ci: Benchmark record (run 50381794391)
- Machine: AMD EPYC 9V45 96-Core Processor, 4 logical core(s) (2 physical), 15983 MB RAM, linux/x64, Node v24.24.0, GitHub Actions
- Git: `d63731bd0c6ab15ab32cd733a0c3e0fca047f699` on `main`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240 errors: One thrown error normalized and answered to a client. A request that fails usually handles one to a few errors, and a retry storm or a batch job handles hundreds, so 640 is the size a busy handler sees.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware, and how it scales with size. See [READING-BENCHMARKS.md](READING-BENCHMARKS.md).

