# Choosing a build with ReceiptBench and SparkModelBench

Reviewed December 26, 2026.

Use [SparkModelBench](https://enntity.github.io/sparkmodelbench/) to compare engines for a model and Spark count. Use [ReceiptBench](https://receiptbench.dev/?m=index&order=cleanBoth&limit=10) to check how often the same build completed a task correctly, on time and without a warning in both thinking modes.

## Compare revisions

Choose **Latest** to compare current builds. Select a row marked **3 runs**, for example, to see the build history. A signed change compares each score with the preceding run. Choose **Compare** beside an earlier receipt to put it next to the latest one. [All runs](https://receiptbench.dev/?history=1) lets you select up to three receipts.

In the December 26 snapshot, [BeastLlama #24, #22 and #17](https://receiptbench.dev/compare?a=17689351-e228-4b9d-9d8e-ff69670aaa0e&b=0d4bf7fd-36ec-4ca5-9588-d00760c4c1a4&c=184fd692-13e7-4395-bc00-6bdf20568985) share one history. #21 has a different quantization label and lacks verified weight hashes. It stays separate. [See the matching rules](receiptindex-v08-spec.md#build-history).

## Run both

1. Record the model revision, quantization, engine build, routing, clocks, power limit, GPU count and server settings. Keep them fixed. Run one benchmark at a time.
2. Follow the current [SparkModelBench submission protocol](https://github.com/Enntity/sparkmodelbench/blob/main/SUBMISSIONS.md). For an engine comparison, use the same fresh trial and request controls for both contenders.
3. Run [ReceiptBench Certified](https://receiptbench.dev/submit) against the same server. Review each result before submitting it to its own project. Share the two public links together and disclose any configuration differences.

A SparkModelBench link opens the hardware tier and, where supported, the base model family. Check the actual checkpoint and build before comparing. Neither a family match nor an Exact routing label proves identical weights. The two scores use different tests and scales.

## What the extra column reveals

These three dual-Spark receipts use the same declared DeepSeek model repository. Times apply separately to each mode. Each column counts tasks out of 109.

| Receipt and submitted build | ReceiptIndex v0.8 | Clean ≤5 s | ≤10 s | ≤30 s | Unlimited |
| --- | ---: | ---: | ---: | ---: | ---: |
| [#24 BeastLlama v1.3](https://receiptbench.dev/run/17689351-e228-4b9d-9d8e-ff69670aaa0e?indexVersion=0.8) | 86.55 | 21 | 55 | 88 | 93 |
| [#23 ArcFlash v1.2.0](https://receiptbench.dev/run/92c1da4f-2190-4874-b260-c8337721dc02?indexVersion=0.8) | 86.49 | 31 | 64 | 91 | 95 |
| [#20 ArcFlash v1.1.0](https://receiptbench.dev/run/f36d9c29-10da-4ac8-895f-1031839abc07?indexVersion=0.8) | 86.09 | 31 | 64 | 91 | 95 |

At 10 seconds, #23 had 14 tasks without full credit in both modes and another 31 late. For #24 those counts were 16 and 38. The nine-task gap narrows to two without a deadline. Each task ran once per mode. Different configurations and run-to-run variation prevent attributing that gap to the engine alone.

Reproduce with the [dataset snapshot](https://huggingface.co/datasets/receiptbench/results/blob/d33c25a251bafe5bf01a53b30cac328feb21b965/runs.jsonl), [counting rules](receiptindex-v08-spec.md#clean-passes-are-unscored) and [scoring code](../lib/receipt-index.ts). The snapshot contained 17 visible receipts, 16 on two Sparks. Eight complete bundle/2 runs covered three submitters but lacked an Approximate run. The [full score](https://receiptbench.dev/scoring-preview) stays in preview.

## Decisions

| SparkModelBench practice | ReceiptBench choice |
| --- | --- |
| [Model and hardware filters](https://github.com/Enntity/sparkmodelbench/blob/37fb27adbbcf37410f4f4c4a93aefc220f0ef0f3/site/board.mjs) | Surface both controls. Keep build and receipt number visible, including tied and older runs. Preserve rig rank when filtering. |
| [Protocol 5](https://github.com/Enntity/sparkmodelbench/releases/tag/protocol-5) varies 15 decode requests without changing SparkIndex weights. | Preserve pinned tasks for direct comparisons. Evaluate varied prompts separately before changing a harness or grading rule. |
| [Optional serving diagnostics](https://github.com/Enntity/sparkmodelbench/blob/37fb27adbbcf37410f4f4c4a93aefc220f0ef0f3/docs/protocol5-preview.md) separate mixed arrivals, repeatability and interference. | Keep tool latency, four-lane fairness and Clean passes unscored. The existing staggered test cannot isolate the effect of a long prompt on a short request. |

The next useful experiment is a matched repeat. Pick the deadline before running, alternate the order of two builds and report the range of clean counts and the task IDs that changed. For interference, compare the same short requests with and without a long prompt. Independent reruns matter more than adding another weight to a single trial.
