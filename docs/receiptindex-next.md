# What should ReceiptIndex tell a buyer?

Decision note · December 13, 2026

Keep the current v0.3 presets reproducible. Show the primary outcome for the job a user chose. Use an index to describe tradeoffs. Avoid declaring a universal winner while the measured activities cover only a narrow slice of useful work.

## Why the order changes

These are results from [the original receipts](https://huggingface.co/datasets/receiptbench/results/tree/ad19618e2c326f7de2cd24e3d7a8d8016fc92b38) by @randomllama, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Counts below are derived from per-task reports. Both setups used two DGX Sparks. [Blackfrost’s model card](https://huggingface.co/Blackfrost-AI/Cyber-Frost-35B-NVFP4) identifies Qwen4-35B-A3B as the base. Run #12 measured its Cyber-Frost derivative. Keep the exact derivative, precision, software and revision attached to the result.

| Question | #12 Qwen4 35B · Cyber-Frost | #11 GLM-5.3 Flash |
| --- | ---: | ---: |
| Correct in 10 s per task, thinking off | 86/109 | 81/109 |
| Correct without a time limit, thinking off | 86/109 | 95/109 |
| Hard tool tasks correct, no limit, thinking off | 29/40 | 32/40 |
| Hard tool tasks correct, no limit, thinking on | 33/40 | 32/40 |
| Hard tool points, thinking on, including partial credit | 67/80 | 68/80 |
| ReceiptIndex v0.3 Balanced | 85.86 | 68.14 |
| ReceiptIndex v0.3 Quality | 62.92 | 65.15 |

One more full pass changes the hard-task rate by 2.5 percentage points. With thinking on, awarding partial credit reverses the order here. Define success before examining results. A single attempt per task from one contributor cannot establish repeatability or predict completion of a longer project.

### Interpreting the formula

The [v0.3 implementation](../lib/ranking.ts) uses the published thinking-off grade. Switching the task display to thinking on leaves this index unchanged. With Balanced, #12 receives 45.00 of 45 points for output and capacity, compared with 24.83 for #11. The quality and fidelity pillar favors #11 by 2.24 points. That explains the gap. The Quality preset puts 70 points into quality and fidelity and uses a fourth-power transform on the tool grade. Both presets are sensitive to the weights. Neither observes project completion.

## Proposed evaluation for complex work

1. **Define comparable jobs.** Keep tool use, repository fixes, data analysis and long-document synthesis separate. Start with one track. For example, give a model an unfamiliar local repository, a failing behavior and a written requirement. Require a working patch that passes hidden acceptance and regression tests. Include cases that need several dependent actions and recovery from a failed attempt.
2. **Freeze the protocol.** Publish the task mix, pass criteria, time and compute budgets, agent scaffold, tools, allowed retries, context policy and grader version before scoring. Use the same effective budget within each comparison. Record the actual model, mode, harness, precision and hardware. Include setup overhead separately. Hold back fresh tasks to check generalization.
3. **Score outcomes first.** For each task, divide successful independent attempts by scheduled attempts. Average those rates equally across tasks within a track. Show counts as well as percentages. Record timeouts and model failures as unsuccessful attempts. Identify infrastructure errors separately and rerun them under a predeclared rule. If coverage is incomplete, label it and withhold a definitive placement. Report partial progress separately.
4. **Show the cost of success.** Report median and tail time for successes, timeout rate, total tokens and elapsed time across all attempts per successful job. With no successes, cost per success is unavailable. A fast failure earns no success credit. Publish completion curves so readers can choose a practical wait.
5. **Measure uncertainty.** Repeat with fresh sessions and independent operators. Match the same tasks across runs, cluster related variants together and report paired uncertainty across tasks and runs. Mark close comparisons inconclusive until the observed advantage is reproducible. Keep scores from different protocol versions separate.
6. **Validate the index.** Compare v0.3 and any proposed replacement on a held-out set of complete jobs. Evaluate whether each predicts which setup actually finishes more work within the user's budget. Test sensitivity to weights, contributors, missing evidence and hardware. Adopt a new version only if it improves that decision. Never assign bonus points for parameter count or tune weights to favor a named model.

[METR’s time-horizon research](https://metr.org/blog/2025-03-19-measuring-ai-ability-to-complete-long-tasks/) motivates stratifying tasks by how long a skilled human needs. The model’s response time is a separate measurement. [Terminal-Bench](https://www.tbench.ai/) provides an example of reporting task resolution with uncertainty. These are design references for a future protocol. ReceiptBench has no scores from those evaluations here.
