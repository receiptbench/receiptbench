<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/logo-horizontal-dark.svg">
    <img src="public/logo-horizontal-light.svg" alt="ReceiptBench logo" width="320">
  </picture>
</p>

<h1 align="center">ReceiptBench</h1>

<p align="center"><b>Comparable numbers. Actual receipts.</b><br>
An open benchmark standard for local AI: pinned harnesses, signed bundles and raw data you can check.</p>

<p align="center">
  <a href="https://receiptbench.dev">Website</a> &middot;
  <a href="https://huggingface.co/datasets/receiptbench/results">Results dataset</a> &middot;
  <a href="https://receiptbench.dev/agents.md">Agent guide</a>
</p>

<p align="center">
  <a href="https://github.com/receiptbench/receiptbench/actions/workflows/ci.yml"><img src="https://github.com/receiptbench/receiptbench/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status on main"></a>
  <a href="https://pypi.org/project/receiptbench/"><img src="https://img.shields.io/pypi/v/receiptbench?label=pypi" alt="PyPI version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/code-Apache--2.0-blue" alt="Code license: Apache-2.0"></a>
  <a href="https://huggingface.co/datasets/receiptbench/results"><img src="https://img.shields.io/badge/results-CC--BY--4.0-lightgrey" alt="Results license: CC-BY-4.0"></a>
</p>

![The ReceiptBench leaderboard at receiptbench.dev in the light theme, with the hero "Comparable numbers. Actual receipts.", the pinned harness commits, the top 3 podium and the results table](docs/img/receiptbench-home.png)

## Why ReceiptBench

Most local AI benchmark numbers are vibes: the harness version, the settings and the raw output are missing, so nobody can check them or compare them.

ReceiptBench fixes the things that make a number comparable:

- **Pinned harnesses.** [sparklab](https://github.com/harshilmathur/sparklab) and [tool-eval-bench](https://github.com/SeraphimSerapis/tool-eval-bench) run unmodified at fixed commits (`b0b2f3c` and `6ba05b8`).
- **Signed bundles & tamper-proof gates.** Each run is written on your machine as one `.rbz` archive signed with your ed25519 key. Submitter tokens are PR-only (even maintainers get HTTP 403 on direct `main` commits), only the hash-pinned `Check submissions` bot writes `runs.jsonl`, signing keys pin on first use (`keys.json`), and every promotion/hide/delete logs a public reason to `audit.jsonl`.
- **Raw data.** The bundle carries the raw harness CSVs and tool-eval JSON, so anyone can recompute the metrics and run `receiptbench validate` locally.
- **Rig provenance.** GPU (34 named classes across RTX, Apple Silicon, AMD/ROCm, DGX Spark, workstation + `custom`), driver, clocks, CPU, OS, engine (`vllm`, `sglang`, `llamacpp`, `exllama`, `tensorfold`, `ollama`, `mlx`, `other`), quant, redacted flags, and model file hashes are recorded with the run.

## Quickstart

You need [uv](https://docs.astral.sh/uv/), Git and a model server with an OpenAI-compatible API. Certified runs require Python 3.11 or later.

```sh
# 1. Check the CLI and pinned benchmark commits. Add --json for machine-readable output.
uvx --from "receiptbench[hub]==0.4.1" receiptbench versions

# 2. Optional 2–3 minute local smoke test (Tier 1, unranked, never uploads)
uvx --from "receiptbench[hub]==0.4.1" receiptbench run --quick

# 3. Run a full Certified benchmark (~20-35 min on fast GPUs; longer at ~30 tok/s) and open a submission PR
# Auto-detects local OpenAI-compatible ports (common ports + active listening TCP ports), served model ID,
# engine, quant, context window, spec decoding, Docker container, multi-node cluster/cable and revision.
uvx --from "receiptbench[hub]==0.4.1" receiptbench run --submit

# Or pass explicit flags. Use --tokenizer-repo for GGUF repos without base_model metadata.
# Without --revision, Certified uses a matching local snapshot when detected, otherwise Hugging Face HEAD.
uvx --from "receiptbench[hub]==0.4.1" receiptbench run --submit \
  --base-url http://localhost:8000/v1 \
  --model-repo ORG/MODEL \
  --engine vllm --quant FP8 \
  --cooling "describe your cooling"
```

`uvx` downloads the pinned release from PyPI. For an existing pip installation, run `python -m pip install --upgrade "receiptbench[hub]==0.4.1"` in its environment. Use `receiptbench --version` to check the installed CLI. ReceiptIndex scoring is versioned separately on the website.

You can also check the same CLI from the Git tag with `uvx --from "receiptbench[hub] @ git+https://github.com/receiptbench/receiptbench@cli-v0.4.1#subdirectory=cli" receiptbench versions`.

**Certified window and preflight.** With `--submit`, the CLI checks Hugging Face sign-in before benchmarking. It checks `/v1/models`, makes a short streaming request to `/v1/chat/completions`, and checks the tokenizer. For aliases or multiple models, pass the exact ID from `/v1/models` with `--served-model`. Check the revision and context length for that model. The Certified SparkLab run uses a 10-second warmup and a 45-second measurement window for three repeats at C1, C4 and C8. Tool-Eval runs Hard Mode with thinking on and off. Throughput repeat noise must stay at or below 10%.

**Unscored diagnostics.** CLI 0.4.1 reports how long the model takes to request the next tool and how evenly four concurrent requests progress. Full runs save these results in `provenance/agent_diagnostics.json`. They do not affect scores or eligibility. See the [CLI guide](cli/README.md) for timing definitions and opt-out flags.

**Model source.** CLI 0.4.1 checks local model metadata when available and the pinned Hugging Face model card during Certified preflight. If the upstream model is ambiguous, choose a candidate or press Enter for **Unknown**. The signed bundle can include upstream repository IDs and your selection. Review them before publishing.

Open **Evidence → Model source** on a new receipt. **Verified** means the declared checkpoint has corroborating evidence. **Detected** means the CLI inferred a likely source or you selected it. **Unknown** means evidence is missing or conflicts. These labels cannot prove which weights were in memory and do not affect the score or run certification.

**Signing in to submit.** The CLI reuses an existing Hugging Face sign-in when available. For browser sign-in, follow these steps.

1. The CLI prints a code, a link and the time left to sign in.
2. ReceiptBench asks only for `openid`, `profile` and `write-discussions` (open a pull request on the results dataset).
3. On the Hugging Face screen, pick **"Do not grant access to any of your organizations"**, then click **Authorize**. Authorize does nothing until that option is picked.
4. Browser sign-in lasts for this CLI process. A later process may require fresh approval.

Before uploading, review the original archive, including reports, logs and local identifiers. The CLI lists the files and previews up to 40 lines per CSV and 64 KiB per displayed non-CSV file. Upload only a passing bundle you want to make public. Agents can follow the [submission guide](https://receiptbench.dev/agents.md).

## Certification levels

| Level | Meaning | Eligible for ranking |
| --- | --- | --- |
| Submitted | Public historical receipt accepted under the previous checks. | No |
| Harness-valid | The automated bot checks passed and the bot published the receipt. | Yes |
| Verified | A different account re-ran it and matched within tolerance. A maintainer records this by hand; hardware is not checked. | Yes |
| Reference | Maintainers ran it on reference hardware, checked by an outside verifier. | Yes |

The bot recomputes Tool-Eval scores from the submitter's Hard Mode reports for both thinking modes. The results remain self-reported until independently reproduced.

## How ReceiptIndex ranks runs

The [leaderboard](https://receiptbench.dev/) defaults to **ReceiptIndex v0.8** out of **100 points** (7-day open feedback window through December 24, 2026). Existing signed receipts need no CLI update or rerun. Every earlier formula (`v0.7`, `v0.6`, `v0.5`, `v0.4`) stays frozen in **View options** and permanent links such as `?indexVersion=0.7`.

| Pillar | Full v0.8 | Live today | What earns credit |
| --- | ---: | ---: | --- |
| Quality & safety | 70 | 70 | 35 pts thinking off + 35 pts thinking on (1.0 core, 1.5 hard, fixed denominator 129). Deducts 0.50 per warning per mode (cap -15) and 1.50 per ungraded task (cap -15). Five or more warnings in either mode cap the total at 75. |
| Smoothness & tail | 12 | 3 | TTFT p50 (2) and repeat spread (1) are live. TTFT p95 C4/C8 (2), ITL chunk p99 C1 (2), ITL chunk p95 C8 (2), and staggered 4x16K max pause (3) are implemented in CLI 0.4.1 (`bundle/2`). |
| Speed | 10 | 10 | 2 pts thinking-off task speed (full credit through 2 s, half at 17 s, full passes only), plus 2 pts each for C1 draftable, C1 adversarial, C4, and C8 on fixed logarithmic curves multiplied by raw accuracy (goodput). |
| Long context | 8 | 0 | Cold 32K prefill (3) and warm 32K replay (3, requiring >=80% cache reuse and parity) stay held out of the shared board until the `bundle/2` cutover gate. Verified context (2) is implemented in CLI 0.4.1 (`bundle/2`). |

**Measured-only scoring (no imputation).** On current `bundle/1` receipts, **83 of 100 points** are measured on every published run and scaled to 100. Missing fields are excluded from the denominator rather than scored as zero or imputed. The 6 long-prompt 32K points are shown separately on [Scoring comparison](https://receiptbench.dev/scoring-preview) for the CLI 0.3.0+ runs that recorded them, so older runs cannot skip a slow probe to raise their score.

**Routing divisions (zero bonus points).** Receipts display a read-only label (`Exact (Unpruned)`, `Approximate / Pruned`, or `Undisclosed / Legacy`). Zero `bundle/1` runs claim `Exact` yet because it requires structured `bundle/2` disclosure, local weight hashes, and the C8-vs-C1 greedy batch-parity probe.

**`receiptbench-bundle/2` (CLI 0.4.1).** The `bundle/2` format is live in CLI `0.4.1` on PyPI alongside backend validation, site schema support, and the Quickstart commands above. It adds a passive SSE smoothness observer, staggered 4x16K mixed prefill+decode probe, 32K replay cache-reuse and greedy parity checks, C8-vs-C1 greedy batch parity, 3-image CC0 vision sanity checks, context-boundary verification, allowlisted `disclosure.json` (with local served weight hashes), all-rank GPU provenance, and explicit error-component counts. All existing `bundle/1` receipts stay valid, and the default shared board remains on the `83/100` baseline until the cutover gate (at least 3 independent submitters and 5 valid `bundle/2` runs spanning Exact and Approximate, with 0 open RFC objections).

Open [Scoring comparison](https://receiptbench.dev/scoring-preview) to compare `v0.7` and `v0.8` side by side, or read the [v0.8 specification](docs/receiptindex-v08-spec.md), the [bundle/2 schema and ingest spec](docs/bundle-v2-schema.md), the [7-day RFC and nine-run comparison](docs/receiptindex-v08-rfc-2026-12-17.md), and the [earlier v0.6 to v0.7 comparison (December 15, 2026)](docs/receiptindex-v07-preview-2026-12-15.md).

The leaderboard starts in overall rank order. Summary shows ReceiptIndex, correct tasks out of 109 and single-chat tokens per second. Choose All metrics for nine measurements side by side. Filters previews the matching runs. Clear filters keeps the selected hardware. View options controls grouping and the scoring version. Versions 0.8, 0.7, 0.6, 0.5 and 0.4 preserve hardware ranks across filters. Open a recipe for its breakdown and same-model place, or a score for full evidence. Mixed hardware views have no Index rank.

Expand a recipe and choose **Copy setup** to copy the reported configuration. **Run locally** opens the receipt's Setup section with the original model, revision, engine and quantization. Start a compatible server first. A **Partial setup** label means the contributor supplied no startup guide. Choose a quick local check or the full benchmark, review the settings, then copy the command or agent prompt. Both stay local. Publishing is a separate action.

The same core evidence checks apply across v0.8, v0.7, v0.6, v0.5 and v0.4. A score requires valid task results and times, all six sets of repeat measurements and matching medians for the four throughput rates and first-token wait. Certification, the signed bundle and the upstream Tool-Eval grade are unchanged.

**Earlier scores.** Choose **View options → Scoring version → v0.7 → Apply view** to see the frozen [v0.7 score](https://receiptbench.dev/standard#ranking-v07) (90 accuracy + 10 task speed out of 100, thinking off only). [v0.6](https://receiptbench.dev/standard#ranking-v06), [v0.5](https://receiptbench.dev/standard#ranking-v05) and [v0.4](https://receiptbench.dev/standard#ranking-v04) each keep their original 90-point scale. New links specify the formula with `indexVersion`. Saved v2 Index links without that field use v0.4.

See the [v0.8 formula and limitations](https://receiptbench.dev/standard#ranking), [scoring code](lib/receipt-index.ts) and [harness credits](https://receiptbench.dev/standard#attribution). Existing links to the [v0.3 presets](https://receiptbench.dev/standard#ranking-v03) retain their original 100-point scoring. Compare scores within the same version and preset.

## How a submission is checked

```mermaid
flowchart LR
  A[You: receiptbench run --submit] --> B[Signed bundle]
  B --> C[Pull request on the results dataset]
  C --> D{Bot checks twice an hour}
  D -- passes --> E[Bot commits the verified bundle and row to main as Harness-valid]
  D -- fails --> F[Pull request closed with the failed checks]
  E --> G[Bot posts the receipt link and closes the pull request]
  E --> H[Listed on receiptbench.dev]
```

- The [Check submissions](.github/workflows/submissions.yml) workflow is scheduled at :20 and :50 UTC each hour. GitHub can delay scheduled jobs.
- Vercel checks at :02 and :32 UTC. If no check is active and no scheduled run started successfully in the past 30 minutes, it dispatches the same workflow on main. Production requires a sensitive `CRON_SECRET` and a sensitive `RECEIPTBENCH_ACTIONS_TOKEN` with Actions read/write scoped to this repository. Rotate the authorization before expiry and redeploy after changing either variable.
- Track a PR number at [Submission status](https://receiptbench.dev/submit#status) or open the Hugging Face PR printed by the CLI for the bot checklist.
- The bot never merges contributor pull requests. It verifies the bundle, commits the verified bytes and an allowlisted row to the dataset itself, and closes the pull request.
- A pull request that hits a transient Hub error (network, timeout, HTTP 429 or 5xx) is deferred: no strike, no close, and it stays open for the next run. The pass continues with the other pull requests, including the second dataset. The run exits 1 at the end if anything was transient, and it only stops early if every pull request that dataset tried was transient.
- Datasets: [receiptbench/results](https://huggingface.co/datasets/receiptbench/results) (production) and [receiptbench/results-test](https://huggingface.co/datasets/receiptbench/results-test) (test fixtures).

## What gets collected, and privacy

- **Website:** receiptbench.dev uses Vercel Web Analytics, which counts cookieless page views.
- **CLI:** no usage tracking.
- **CLI network calls:** GitHub (to clone the two pinned harnesses), PyPI (tool-eval-bench dependencies), Hugging Face (weight hashes, the tokenizer, and your upload if you choose to submit) and your own model server. Nothing else.
- **Left out of the bundle:** listening port numbers only, with no addresses; GPU process names as basenames, with no paths or PIDs; kernel error lines without your hostname; MAC addresses and GUIDs removed; API keys, tokens and home folder paths in `--launch-args` replaced by `<redacted>` or `~`.
- **Public on submit:** the signed bundle, your Hugging Face username and the submission time. Do not submit secrets.

## Repository layout

| Path | What it is |
| --- | --- |
| `app/`, `components/`, `lib/` | The Next.js site. It reads `runs.jsonl` from the dataset and shows an empty state when there is nothing to read. |
| `cli/` | The `receiptbench` CLI: runs the harnesses, writes and validates signed bundles, and holds the submission bot. |
| `datasets/` | Dataset cards for the results datasets. |
| `registry/keys.json` | Signing keys pinned to Hugging Face usernames. |
| `docs/` | [Maintaining](docs/maintaining.md), [roadmap](docs/ROADMAP.md), [v0.8 spec](docs/receiptindex-v08-spec.md) and [bundle/2 schema](docs/bundle-v2-schema.md). |
| `third_party/` | Licenses of the pinned harnesses (both MIT). |

## Local development

```sh
# Site (Node 22)
npm ci
RECEIPTBENCH_EXAMPLES=1 npm run dev   # shows labeled example rows outside production
npm run check                        # lint, typecheck, site tests, build
node tests/e2e-hostile.mjs           # hostile dataset end-to-end check

# CLI (use Python 3.11+ for Certified runs)
pip install "./cli[hub]"
cd cli && python3 -m unittest discover -s tests
```

## Contributing

Open an issue or a pull request on GitHub. Keep changes small, run `npm run check` and the CLI tests before you push, and do not edit `LICENSE`.

## Security

Report vulnerabilities privately through [GitHub private vulnerability reporting](https://github.com/receiptbench/receiptbench/security/advisories/new). Do not open a public issue. See [SECURITY.md](SECURITY.md).

## Removal and takedown

To have a submitted run removed, use private vulnerability reporting or open an issue titled "Removal request" with the run id and your reason. Maintainers remove listings with the audited `manage-listings` workflow. Removed files can remain in Hugging Face dataset history until a maintainer runs `super_squash_history`.

## Maintainers

See [docs/maintaining.md](docs/maintaining.md) for environments, listing management, releases and signing keys. Built by Robert Hattala, [Random Llama Software](https://randomllama.dev).

## License

Code is [Apache-2.0](LICENSE). Results are CC-BY-4.0. The pinned harnesses are MIT; see `third_party/`.
