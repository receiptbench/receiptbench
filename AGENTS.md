# Submitting a run to ReceiptBench

For Claude Code, Codex, Hermes or any other agent. Agents get no special path: the same validator checks the signed bundle whoever ran it.

## 1. Install

Nothing to install ahead of time. `uvx` downloads the released CLI from PyPI:

```
uvx --from "receiptbench[hub]==0.3.0" receiptbench --version
```

## 2. Collect the inputs

Check which local OpenAI-compatible server is running (the CLI auto-probes ports `8000`, `8080`, `11434`, `1234`, `30000` and reads `/v1/models` to auto-detect `--served-model`), and confirm with the person you are helping:

- the server URL (optional if running on a standard local port)
- the exact ID from `/v1/models` for aliases or multi-model servers (pass it with `--served-model`)
- the Hugging Face model repo and revision (a single-model server can omit `--revision` to auto-resolve HEAD)
- the engine (`vllm`, `sglang`, `llamacpp`, `exllama`, `tensorfold`, `ollama`, `mlx`, `other`) and the quant (optional `--fidelity-tier lossless|calibrated|lossy` if you want to override auto-inference)
- their cooling, and on multi-box rigs their cable

On multi-model servers, pin `--revision` and verify `--context-window` for the selected model because CLI 0.3.0 can read metadata from the first model.

Never ask for, read or print tokens or keys.

## 3. Run and submit

```
uvx --from "receiptbench[hub]==0.3.0" receiptbench run --submit \
  --base-url http://localhost:8000 \
  --model-repo ORG/MODEL \
  --engine vllm --quant FP8 \
  --cooling "describe your cooling"
```

This runs a fast preflight check (Hugging Face sign-in, `/v1/models` reachability, and a short streaming `/v1/chat/completions` check), fetches both harnesses at their pinned commits, runs Certified `sparklab` (3 repeats × C1/C4/C8, 10s warmup + 45s measurement window, ~16 min) + `tool-eval-bench` Hard Mode (~5–10 min), plus automatic Fidelity Tier classification, an optional non-blocking teacher-forced NLL probe (when `/v1/completions` prompt logprobs are supported), and a ~15s 32K prefix-cache replay TTFT probe (when context >= 34K), captures provenance, writes one signed bundle, prints a Markdown receipt summary, then submits it.

For a fast ~2-minute local smoke test before committing to a Certified run (Tier 1, unranked, never uploaded):

```
uvx --from "receiptbench[hub]==0.3.0" receiptbench run --quick
```

## 4. Verify the hardware

The CLI detects the hardware class automatically (including multi-GPU RTX 3090/4090/5090, Apple Silicon, AMD Strix Halo / 7900 XTX / MI300X, DGX Spark, workstation GPUs, and `custom` fallback). Pass `--hardware-class` only if you want to override detection.

## 5. Submit

`--submit` reuses an existing `hf` CLI login if present, or signs in to Hugging Face with its browser device-code flow. When the code appears, stop and let the person approve it in their browser. Tell them: On the Hugging Face screen, pick "Do not grant access to any of your organizations", then click Authorize (Authorize does nothing until that option is picked). The code expires in 5 minutes. The sign-in is kept in memory only, so each submit asks for a fresh approval. The bundle is then uploaded as a pull request to the dataset receiptbench/results, and the link is printed.

If the checklist shows a failed check, report it with its fix. Do not submit a bundle that failed integrity checks. Dry runs (`--dry-run`) are never submitted.

Track the pull request number at [Submission status](https://receiptbench.dev/submit#status). Once the bundle passes the scheduled checks, the bot publishes the receipt as Harness-valid and posts its link on the pull request before closing it.

To submit a bundle made earlier:

```
uvx --from "receiptbench[hub]==0.3.0" receiptbench submit receiptbench-XXXX.rbz
```

## Consent

Never pass `--yes` for a submitter. Uploading needs a person at a terminal to confirm, or, without a terminal, both `--yes` and `RECEIPTBENCH_CONSENT=publish` set by that person.
