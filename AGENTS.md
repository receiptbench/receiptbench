# Submitting a run to ReceiptBench

For Claude Code, Codex, Hermes or any other agent. Agents get no special path: the same validator checks the signed bundle whoever ran it.

## 1. Install

Nothing to install ahead of time. `uvx` fetches the CLI from git:

```
uvx --from "receiptbench[hub] @ git+https://github.com/receiptbench/receiptbench@cli-v0.1.0#subdirectory=cli" receiptbench --version
```

## 2. Collect the inputs

Ask the person you are helping for:

- the server URL (for example http://localhost:8000)
- the Hugging Face model repo and its full 40-character revision
- the engine (vllm, sglang, llamacpp, mlx, other) and the quant
- their cooling, and on multi-box rigs their cable

Never ask for, read or print tokens or keys.

## 3. Run and submit

```
uvx --from "receiptbench[hub] @ git+https://github.com/receiptbench/receiptbench@cli-v0.1.0#subdirectory=cli" receiptbench run --submit \
  --base-url http://localhost:8000 \
  --model-repo ORG/MODEL \
  --revision FULL_40_CHAR_SHA \
  --engine vllm --quant FP8 \
  --cooling "describe your cooling"
```

This fetches both harnesses at their pinned commits, runs every test 3 times back to back in one session (no cool-down between repeats; up to 10% repeat spread is accepted), captures the provenance, writes one signed bundle, then submits it.

## 4. Verify the hardware

The CLI detects the hardware class. Check the checklist it prints. If "Hardware class recognized" fails, rerun with `--hardware-class` set to one of: spark-1x, spark-2x, spark-3x, spark-4x, rtx-3090, rtx-4090, rtx-5090, rtx-pro-blackwell, mac-m3-max, mac-m4-max, mac-m3-ultra, mac-m4-pro.

## 5. Submit

`--submit` signs in to Hugging Face with its browser device-code flow if you are not signed in yet. When the code appears, stop and let the person approve it in their browser. Tell them: On the Hugging Face screen, pick "Do not grant access to any of your organizations", then click Authorize (Authorize does nothing until that option is picked). The code expires in 5 minutes. The sign-in is kept in memory only, so each submit asks for a fresh approval. The bundle is then uploaded as a pull request to the dataset receiptbench/results, and the link is printed.

If the checklist shows a failed check, report it with its fix. Do not submit a bundle that failed integrity checks. Dry runs (`--dry-run`) are never submitted.

To submit a bundle made earlier:

```
uvx --from "receiptbench[hub] @ git+https://github.com/receiptbench/receiptbench@cli-v0.1.0#subdirectory=cli" receiptbench submit receiptbench-XXXX.rbz
```

## Consent

Never pass `--yes` for a submitter. Uploading needs a person at a terminal to confirm, or, without a terminal, both `--yes` and `RECEIPTBENCH_CONSENT=publish` set by that person.
