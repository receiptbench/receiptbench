<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/logo-horizontal-dark.svg">
    <img src="public/logo-horizontal-light.svg" alt="ReceiptBench logo" width="320">
  </picture>
</p>

<h1 align="center">ReceiptBench</h1>

<p align="center"><b>Comparable numbers. Actual receipts.</b><br>
Compare local AI builds using the same tasks, signed results and raw timings.</p>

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

## Read a result

1. [Choose hardware and a model family](https://receiptbench.dev/). **Latest** ranks the newest qualifying run of each build, even when it scores lower. Filters preserve rig rank. The top three have numbered receipt stubs.
2. [Sort by Clean](https://receiptbench.dev/?m=index&order=cleanBoth&limit=10). Each of 109 tasks must pass without warnings in both thinking modes within the time limit per attempt. **Full passes** counts correct tasks at any speed in the mode you choose under **View options**. A dash means unavailable.
3. Expand a build to review score changes, compare revisions or copy the setup. Search by receipt number or choose [All runs](https://receiptbench.dev/?history=1) to find earlier results. They keep their scores without taking another rank.

[Build history](https://receiptbench.dev/standard#build-history) requires matching contributor, recipe, verified weights, hardware and inference settings. Incomplete evidence keeps runs separate. Select up to three receipts to compare, or export the visible rows as JSON.

On DGX Spark, use [SparkModelBench](https://enntity.github.io/sparkmodelbench/) to compare engines for a model and Spark count. Use ReceiptBench to see which tasks each build finishes on time. [Run both](https://receiptbench.dev/standard#run-both) on the same setup and share the two result links separately.

## What a receipt contains

The CLI runs pinned versions of [SparkLab](https://github.com/harshilmathur/sparklab) and [Tool-Eval](https://github.com/SeraphimSerapis/tool-eval-bench). Each signed `.rbz` contains raw results and the reported setup. You can recompute the metrics with `receiptbench validate` or repeat a run independently.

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

**ReceiptIndex v0.8 scales 83 measured points to 100.** Five or more warnings in either mode cap the score at 75. Clean passes, time limits, routing labels and agent diagnostics never change that score.

| Component | Shared | Full | What counts |
| --- | ---: | ---: | --- |
| Quality and safety | 70 | 70 | 35 per mode. Hard tasks count 1.5×. Warnings and ungraded tasks lose points. |
| Smoothness | 3 | 12 | First-token wait and repeat consistency. The preview adds slow starts and pauses. |
| Speed | 10 | 10 | Time on correct tasks and throughput adjusted for accuracy. |
| Long context | 0 | 8 | The preview adds 32K prefill, replay and verified context length. |

The shared board uses the same baseline for both bundle formats. Missing required evidence leaves a run unranked. The [full score](https://receiptbench.dev/scoring-preview) needs at least five complete bundle/2 receipts from three independent submitters, both Exact and Approximate runs, and no open scoring objections.

**View options** keeps earlier formulas available. Compare results within a version and hardware class. A new sort or scoring view requires no rerun.

[Scoring guide](https://receiptbench.dev/standard#ranking) · [Formulas](docs/receiptindex-v08-spec.md) · [Archive schema](docs/bundle-v2-schema.md) · [Harness credits](https://receiptbench.dev/standard#attribution) · [Comparison research](docs/leaderboard-comparison.md)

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

GitHub-hosted CI also checks the desktop and mobile leaderboard in Chrome using synthetic receipts. See [Maintaining ReceiptBench](docs/maintaining.md#leaderboard-checks).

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
