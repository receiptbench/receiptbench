import json
import urllib.request

from . import __version__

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


def _fetch_tokenizer_json(repo, revision="main", timeout=60):
    last_err = None
    for rel in ("tokenizer.json", "tokenizer-compat/tokenizer.json"):
        try:
            with urllib.request.urlopen(f"https://huggingface.co/{repo}/resolve/{revision}/{rel}", timeout=timeout) as r:
                return r.read().decode("utf-8")
        except Exception as e:
            last_err = e
    raise last_err


def _base_model_from_hf(repo, timeout=15):
    """Read cardData.base_model from HF model metadata (common on GGUF quant repos without tokenizer.json)."""
    try:
        with urllib.request.urlopen(f"https://huggingface.co/api/models/{repo}", timeout=timeout) as r:
            meta = json.load(r)
    except Exception:
        return None
    card = meta.get("cardData") if isinstance(meta, dict) else None
    if not isinstance(card, dict):
        return None
    base = card.get("base_model")
    if isinstance(base, list):
        base = base[0] if base else None
    if isinstance(base, str) and "/" in base.strip():
        return base.strip()
    return None


def resolve_tokenizer_source(repo, revision, tokenizer_repo=None, timeout=60):
    """Return (tokenizer_json_str, source_label, error_or_None). Falls back to HF base_model for GGUF repos."""
    candidates = []
    if tokenizer_repo:
        candidates.append((tokenizer_repo.strip(), "main"))
    if repo:
        pair = (repo.strip(), revision or "main")
        if pair not in candidates:
            candidates.append(pair)
    last_err = None
    for cand_repo, cand_rev in candidates:
        try:
            return _fetch_tokenizer_json(cand_repo, cand_rev, timeout=timeout), f"{cand_repo}@{cand_rev[:12]}", None
        except Exception as e:
            last_err = e

    # GGUF quant repos on Hugging Face rarely ship tokenizer.json; fall back to their declared base_model.
    if repo and not tokenizer_repo:
        base = _base_model_from_hf(repo)
        if base and base != repo:
            try:
                return _fetch_tokenizer_json(base, "main", timeout=timeout), f"{base}@main (base_model)", None
            except Exception as e:
                last_err = e

    name = type(last_err).__name__ if last_err else "Unavailable"
    return None, None, f"tokenizer.json not found on {repo} or base_model ({name}); pass --tokenizer-repo ORG/BASE-MODEL"


def _tokenizer(repo, revision, tokenizer_repo=None):
    try:
        from tokenizers import Tokenizer
    except ImportError:
        return None, None, f'tokenizers not installed (python -m pip install "receiptbench[hub]=={__version__}")'
    raw, source, err = resolve_tokenizer_source(repo, revision, tokenizer_repo=tokenizer_repo)
    if raw is None:
        return None, None, err
    try:
        return Tokenizer.from_str(raw), source, None
    except Exception as e:
        return None, source, f"tokenizer parse failed: {type(e).__name__}"


def _sample_tolerance(reported):
    """Per-sample token count tolerance: handles reasoning <think>/</think> delimiters, EOS, and BPE merges."""
    if reported is None or isinstance(reported, bool) or not isinstance(reported, (int, float)) or reported < 0:
        return None
    return max(3, int(round(reported * 0.03)))


def _score_samples(tok, responses):
    samples = []
    for text, reported in responses:
        counted = len(tok.encode(text, add_special_tokens=False).ids)
        tol = _sample_tolerance(reported)
        diff = abs(reported - counted) if tol is not None else None
        match = diff is not None and diff <= tol
        samples.append({
            "reported": reported,
            "recounted": counted,
            "diff": diff,
            "tolerance": tol,
            "match": match,
        })
    return samples


def recount(base_url, model, repo, revision, api_key=None, timeout=300, tokenizer_repo=None):
    tok, source, err = _tokenizer(repo, revision, tokenizer_repo=tokenizer_repo)
    if tok is None:
        return {"available": False, "reason": err, "match": None}
    url = base_url.rstrip("/").removesuffix("/v1") + "/v1/chat/completions"
    responses = []
    for prompt in PROMPTS:
        data = _post(url, {"model": model, "messages": [{"role": "user", "content": prompt}], "max_tokens": 128, "temperature": 0}, api_key, timeout)
        choices = data.get("choices") if isinstance(data, dict) else None
        msg = choices[0].get("message") if isinstance(choices, list) and choices and isinstance(choices[0], dict) else {}
        if not isinstance(msg, dict):
            msg = {}
        text = (msg.get("reasoning_content") or msg.get("reasoning") or "") + (msg.get("content") or "")
        usage = data.get("usage") if isinstance(data, dict) else None
        reported = usage.get("completion_tokens") if isinstance(usage, dict) else None
        responses.append((text, reported))

    samples = _score_samples(tok, responses)
    matched = all(s["match"] for s in samples)

    # Self-heal: if primary repo tokenizer mismatches and --tokenizer-repo wasn't explicitly set,
    # retry recounting against HF cardData.base_model's tokenizer and keep it if it matches.
    if not matched and not tokenizer_repo and repo:
        base = _base_model_from_hf(repo)
        if base and base != repo.strip() and not (source or "").startswith(f"{base}@"):
            fb_tok, fb_source, _fb_err = _tokenizer(base, "main", tokenizer_repo=base)
            if fb_tok is not None:
                fb_samples = _score_samples(fb_tok, responses)
                if all(s["match"] for s in fb_samples):
                    samples = fb_samples
                    matched = True
                    source = f"{fb_source} (base_model fallback)" if fb_source else f"{base}@main (base_model fallback)"

    out = {"available": True, "tokenizer_source": source, "samples": samples, "match": matched}
    if not matched:
        bad = [
            f"sample {i + 1}: reported={s['reported']} vs recounted={s['recounted']} (diff={s['diff']}, tol={s['tolerance']})"
            for i, s in enumerate(samples)
            if not s["match"]
        ]
        out["reason"] = "; ".join(bad)
    return out
