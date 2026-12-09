# Submitting a run to ReceiptBench

For Claude Code, Codex, Hermes or any other agent. Agents get no special path: the same validator checks the signed bundle whoever ran it.

## 1. Install

Nothing to install ahead of time. `uvx` fetches the CLI from git:

```
uvx --from "receiptbench[hub] @ git+https://github.com/receiptbench/receiptbench@cli-v0.2.1#subdirectory=cli" receiptbench --version
```

## 2. Collect the inputs

Check which local OpenAI-compatible server is running (the CLI auto-probes ports `8000`, `8080`, `11434`, `1234`, `30000` and reads `/v1/models` to auto-detect `--served-model`), and confirm with the person you are helping:

- the server URL (optional if running on a standard local port)
- the Hugging Face model repo (optional `--revision`; omit to auto-resolve HEAD)
- the engine (`vllm`, `sglang`, `llamacpp`, `exllama`, `ollama`, `mlx`, `other`) and the quant
- their cooling, and on multi-box rigs their cable

Never ask for, read or print tokens or keys.

## 3. Run and submit

```
uvx --from "receiptbench[hub] @ git+https://github.com/receiptbench/receiptbench@cli-v0.2.1#subdirectory=cli" receiptbench run --submit \
  --base-url http://localhost:8000 \
  --model-repo ORG/MODEL \
  --engine vllm --quant FP8 \
  --cooling "describe your cooling"
```

This runs a fast preflight check (Hugging Face sign-in and `/v1/models` reachability), fetches both harnesses at their pinned commits, runs every test 3 times back to back in one session (no cool-down between repeats; up to 10% repeat spread is accepted), captures the provenance, writes one signed bundle, prints a Markdown receipt summary, then submits it.

## 4. Verify the hardware

The CLI detects the hardware class automatically (including multi-GPU RTX 3090/4090/5090, Apple Silicon, AMD Strix Halo / 7900 XTX / MI300X, DGX Spark, workstation GPUs, and `custom` fallback). Pass `--hardware-class` only if you want to override detection.

## 5. Submit

`--submit` reuses an existing `hf` CLI login if present, or signs in to Hugging Face with its browser device-code flow. When the code appears, stop and let the person approve it in their browser. Tell them: On the Hugging Face screen, pick "Do not grant access to any of your organizations", then click Authorize (Authorize does nothing until that option is picked). The code expires in 5 minutes. The sign-in is kept in memory only, so each submit asks for a fresh approval. The bundle is then uploaded as a pull request to the dataset receiptbench/results, and the link is printed.

If the checklist shows a failed check, report it with its fix. Do not submit a bundle that failed integrity checks. Dry runs (`--dry-run`) are never submitted.

To submit a bundle made earlier:

```
uvx --from "receiptbench[hub] @ git+https://github.com/receiptbench/receiptbench@cli-v0.2.1#subdirectory=cli" receiptbench submit receiptbench-XXXX.rbz
```

## Consent

Never pass `--yes` for a submitter. Uploading needs a person at a terminal to confirm, or, without a terminal, both `--yes` and `RECEIPTBENCH_CONSENT=publish` set by that person.
