export const CREDITS: Record<string, [string, string, string, string][]> = {
  "Harnesses and data": [
    ["harshilmathur / sparklab", "Tier 2A harness: agent_bench.py, quality eval, long-context probe", "MIT (c) 2026 SparkLab", "Keep the copyright and license text on any copy. Credit by name and link."],
    ["SeraphimSerapis / tool-eval-bench", "Tier 2B harness: Hard Mode tool scenarios, needle, perf presets", "MIT (c) 2026 SeraphimSerapis", "Keep the copyright and license text on any copy. Credit by name and link."],
    ["tool-eval-bench contributors: siertum, jetnet, Whning0513, lhl, ivanfioravanti", "Code inside tool-eval-bench (top contributors by commits)", "MIT, via the project", "Covered by the project license. Thank them on the credits page."],
    ["stevibe / ToolCall-15", "Scenario methodology that tool-eval-bench adapted", "MIT", "Credit by name. Keep the notice if scenario text is ever copied."],
    ["LocalLLaMA org / Typed Decisions (HF dataset)", "Test split used by the decision-model plugin, only if that plugin runs", "Apache-2.0", "Ship the license and NOTICE, say what was changed, pin the revision."],
  ],
  "Engines and platforms": [
    ["vLLM", "Engine that runs are measured on", "Apache-2.0", "None to run it. Record the exact version and stack hash."],
    ["SGLang", "Engine that runs are measured on", "Apache-2.0", "None to run it. Record the exact version and stack hash."],
    ["llama.cpp (ggml-org)", "Engine that runs are measured on", "MIT", "None to run it. Record the exact commit."],
    ["MLX (ml-explore)", "Engine for Mac runs", "MIT", "None to run it. Record the exact version."],
    ["ashhart / TensorFold", "Engine used in community Spark runs", "Apache-2.0", "None to run it. Record the exact build commit."],
    ["Hugging Face", "Model repos, results Dataset, Space, huggingface_hub and datasets libraries", "Libraries Apache-2.0, Hub under HF terms", "Credit on the site footer. Follow the HF content policy and never rehost weights."],
  ],
  "Community": [
    ["Mia Lab (@MiaAI_lab, GitHub MiaAI-Lab)", "Founding verifier. Credited by sparklab for the 2x DGX recipe and sparkDash", "sparkDash is Apache-2.0", "Ask first, then name on the verifier page."],
    ["Tech2Wild (@Tech2Wild, GitHub tonyd2wild)", "Founding verifier. Credited by sparklab for the V4.1 TensorFold TP2 run. Same person per web search, please confirm", "Recipe licenses not checked", "Ask first, then name on the verifier page."],
    ["bertholomus", "Founding verifier. Credited by sparklab for the TensorFold dsv41 family and kit", "Not checked", "Ask first, then name on the verifier page."],
    ["harshilmathur", "Founding verifier and author of sparklab", "MIT (sparklab)", "Ask first, then name on the verifier page and credits page."],
    ["jayleaton", "Founding verifier", "No project sourced", "Ask first, then name on the verifier page."],
    ["Elevatormusic", "Founding verifier. GitHub has several similar logins, confirm which one", "No project sourced", "Ask first, then name on the verifier page."],
    ["ashhart", "Founding verifier and author of TensorFold", "Apache-2.0 (TensorFold)", "Ask first, then name on the verifier page."],
    ["Recipe community thanked by sparklab: eugr/spark-vllm-docker, Anemll/dspark-vllm-gx10, hazyumps/deepseek-v4-flash-gb10, Entrpi/ds4, 0xSero, tpurtell, LibertAI, jasl, trenchnotes.blog", "Optional thanks. They are the serving recipes people run on Sparks", "Only eugr/spark-vllm-docker checked (MIT)", "Optional. Link on the credits page, no permission needed to link."],
  ],
};
