import json
import urllib.request

PROMPTS = [
    "Explain how a hash map handles collisions in four sentences.",
    "Write a short Python function that merges two sorted lists.",
    "List five prime numbers above 1000 and say how you checked them.",
    "Describe the water cycle to a ten year old.",
]


def _post(url, body, api_key, timeout):
    req = urllib.request.Request(url, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    if api_key:
        req.add_header("Authorization", f"Bearer {api_key}")
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


def _tokenizer(repo, revision):
    try:
        from tokenizers import Tokenizer
    except ImportError:
        return None, "tokenizers not installed (pip install 'receiptbench[retok]')"
    try:
        with urllib.request.urlopen(f"https://huggingface.co/{repo}/resolve/{revision}/tokenizer.json", timeout=60) as r:
            return Tokenizer.from_str(r.read().decode()), None
    except Exception as e:
        return None, f"tokenizer download failed: {type(e).__name__}"


def recount(base_url, model, repo, revision, api_key=None, timeout=300):
    tok, err = _tokenizer(repo, revision)
    if tok is None:
        return {"available": False, "reason": err, "match": None}
    url = base_url.rstrip("/").removesuffix("/v1") + "/v1/chat/completions"
    samples = []
    for prompt in PROMPTS:
        data = _post(url, {"model": model, "messages": [{"role": "user", "content": prompt}], "max_tokens": 128, "temperature": 0}, api_key, timeout)
        msg = data["choices"][0]["message"]
        text = (msg.get("reasoning_content") or msg.get("reasoning") or "") + (msg.get("content") or "")
        reported = data.get("usage", {}).get("completion_tokens")
        counted = len(tok.encode(text, add_special_tokens=False).ids)
        samples.append({"reported": reported, "recounted": counted, "match": reported is not None and abs(reported - counted) <= 1})
    return {"available": True, "samples": samples, "match": all(s["match"] for s in samples)}
