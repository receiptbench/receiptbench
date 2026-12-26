# Submitting a run to ReceiptBench

For Claude Code, Codex, Hermes or any other agent. Agents get no special path: the same validator checks the signed bundle whoever ran it.

## 1. Install

Use `uvx` to download the released CLI from PyPI. Certified runs require Python 3.11 or later.

```
uvx --from "receiptbench[hub]==0.4.1" receiptbench versions --json
```

Check `cli_version` against the pinned version above. This command reports the benchmark commits without contacting the model server. Use `--version` for the package version alone.

## 2. Collect the inputs

Check which local OpenAI-compatible server is running (the CLI auto-probes ports `8000`, `8080`, `11434`, `1234`, `30000` and reads `/v1/models` to auto-detect `--served-model`), and confirm with the person you are helping:

- the server URL (optional if running on a standard local port)
- the exact ID from `/v1/models` for aliases or multi-model servers (pass it with `--served-model`)
- the Hugging Face model repo and revision (without `--revision`, Certified uses a matching local snapshot when detected, otherwise Hugging Face HEAD)
- the engine (`vllm`, `sglang`, `llamacpp`, `exllama`, `tensorfold`, `ollama`, `mlx`, `other`) and the quant (optional `--fidelity-tier lossless|calibrated|lossy` if you want to override auto-inference)
- their cooling, and on multi-box rigs their cable

On multi-model servers, pin `--revision` and check `--context-window` against the selected model. If the CLI lists several served IDs, confirm the intended ID with the person. Stop if the selected server snapshot differs from the declared model or revision.

If the CLI asks which upstream model was used, let the person choose or press Enter for **Unknown**. Never guess from a server alias. A manual selection counts as **Detected**. Report the model source label separately from run certification. **Verified** describes the declared checkpoint. It cannot prove which weights were in memory. **Unknown** alone does not disqualify a run.

Never ask for, read or print tokens or keys.

## 3. Run and submit

```
uvx --from "receiptbench[hub]==0.4.1" receiptbench run --submit \
  --base-url http://localhost:8000 \
  --model-repo ORG/MODEL \
  --engine vllm --quant FP8 \
  --cooling "describe your cooling"
```

The CLI checks sign-in, model access and streaming, then runs the pinned benchmarks. SparkLab tests one, four and eight requests with three repeats. Tool-Eval runs Hard Mode with thinking off and on. A full run also records optional diagnostics. It saves one signed archive and asks for approval before upload.

Use `--quick` for a 2–3 minute local test before a Certified run. Quick tests are unranked and never uploaded.

```
uvx --from "receiptbench[hub]==0.4.1" receiptbench run --quick
```

## 4. Verify the hardware

Check the detected GPU class, count and cooling. Use `--hardware-class` only to correct detection.

## 5. Submit

`--submit` reuses an existing `hf` CLI login if available. If a browser sign-in code appears, pause and let the person approve it before the displayed time limit. Ask them to choose "Do not grant access to any of your organizations" on the Hugging Face screen, then click Authorize. Browser sign-in lasts for this process and may require fresh approval next time.

Before publishing, let the person inspect the entire signed archive, including any upstream repository IDs and model selection, and approve the upload in their terminal. The CLI opens a pull request on the `receiptbench/results` dataset and prints the link.

If the checklist shows a failed check, report it with its fix. Do not submit a bundle that failed integrity checks. Dry runs (`--dry-run`) are never submitted.

Track the pull request number at [Submission status](https://receiptbench.dev/submit#status). Once the bundle passes the scheduled checks, the bot publishes the receipt as Harness-valid and posts its link on the pull request before closing it.

For a saved bundle, the first command checks it without uploading. It may contact Hugging Face to verify a saved login. Only run the second command if checks pass and the person wants to submit.

```
uvx --from "receiptbench[hub]==0.4.1" receiptbench submit receiptbench-XXXX.rbz --check
uvx --from "receiptbench[hub]==0.4.1" receiptbench submit receiptbench-XXXX.rbz
```

## 6. Read the result

Find the [receipt](https://receiptbench.dev/) by its number. Check the engine build, hardware and model revision. **Latest** ranks the newest qualifying run of each build. Use [All runs](https://receiptbench.dev/?history=1) or expand the build to compare earlier receipts. [Grouping](https://receiptbench.dev/standard#build-history) uses published evidence. Never change run metadata to force a match.

**Clean** counts tasks that earned full credit without a warning in either mode and finished within the limit in both. The time limit, tool latency and lane fairness leave the score unchanged.

On DGX Spark, the expanded row links to SparkModelBench for [engine comparisons](https://receiptbench.dev/standard#run-both). Each project requires a separate run and submission.

## Consent

Never pass `--yes` for a submitter. Uploading needs a person at a terminal to confirm, or, without a terminal, both `--yes` and `RECEIPTBENCH_CONSENT=publish` set by that person.
