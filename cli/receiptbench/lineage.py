"""Bounded model lineage observations. Never use a served alias or the date of a run."""
import re

from .redact import IPV4, PREFIXED, PRIVATE_HOST, UUID

MAX_BASES = 8
_SEGMENT = r"[A-Za-z0-9](?:[A-Za-z0-9._-]{0,94}[A-Za-z0-9_])?"
_REPO = re.compile(fr"{_SEGMENT}/{_SEGMENT}")
_TOKEN = re.compile(r"(?:^|[./_-])(?:hf_|github_pat_|gh[pousr]_|sk-)[A-Za-z0-9_-]{12,}", re.I)
_SHA = re.compile(r"[a-f0-9]{40}")


def valid_repo(value):
    """Only public-shaped repo IDs can leave local metadata discovery."""
    return (isinstance(value, str) and bool(_REPO.fullmatch(value))
            and ".." not in value and "--" not in value and not _TOKEN.search(value)
            and not value.lower().endswith(".git") and not value.lower().startswith("localhost/")
            and not any(pattern.search(value) for pattern in (IPV4, PRIVATE_HOST, UUID))
            and not any(PREFIXED.match(part) for part in value.split("/")))


def card_bases(data):
    card = data.get("cardData") if isinstance(data, dict) else None
    value = card.get("base_model") if isinstance(card, dict) else None
    if isinstance(value, str):
        value = [value]
    # Never silently collapse an unsupported merge into a single parent.
    if not isinstance(value, list) or len(value) > MAX_BASES or not all(map(valid_repo, value)):
        return []
    return list(dict.fromkeys(value))


# Keep the release boundaries in sync with lib/rowcheck.ts. A quant name, date
# in the organization, context size or arbitrary four digits are not a release.
_DAY = re.compile(r"(?:DeepSeek[-_][VR]|GLM[-_])\d+(?:\.\d+)*(?:[-_](?:Flash|Pro|\d+B))?"
                  r"[-_](\d{2})(\d{2})(?=[-_]|$)", re.I)
_MONTH = re.compile(r"(?:Qwen\d|Mistral[-_]).*[-_](?:Instruct|Thinking)[-_](2\d(?:0[1-9]|1[0-2]))(?=[-_]|$)", re.I)
_CONTEXT = re.compile(r"[-_](?:ctx|context|tokens?)(?:[-_]|$)", re.I)
_DAYS = (0, 31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31)

# Published recipe pinned in lib/rowcheck.ts. This is evidence about a specific
# checkpoint, never a default for other revisions of this repository.
_RECORDS = {
    ("Mia-AiLab/DeepSeek-V4.1-Flash-EXL3-3.0bpw", "c5534b90602b4090980a1c3ded1eb3b4d99a38d5"): "pre-1017",
}


def release_tag(repo):
    if not valid_repo(repo):
        return None
    name = repo.split("/")[1]
    tag = _MONTH.match(name) or _DAY.match(name)
    if not tag or _CONTEXT.match(name, tag.end()):
        return None
    if tag.re is _MONTH:
        return tag[1]
    month, day = map(int, tag.groups())
    if 1 <= month <= 12 and 1 <= day <= _DAYS[month]:
        return tag[1] + tag[2]
    return None


def _bases(values, repo):
    if not isinstance(values, list) or len(values) > MAX_BASES or not all(map(valid_repo, values)):
        raise ValueError("invalid base model list")
    return list(dict.fromkeys(v for v in values if v.lower() != repo.lower()))


def _view(status, evidence, base=None, release=None):
    return {"status": status, "release": release, "base_model": base, "evidence": evidence}


def resolve(repo, revision, weights=None, *, local_bases=None, snapshot=None,
            confirmed_base=None, alias=False, choose=None):
    """Create the signed claim. Only a genuine ambiguity can have a user choice."""
    if not isinstance(repo, str) or not isinstance(revision, str):
        raise ValueError("invalid model identity")
    if snapshot not in (None, "matched", "mismatch") or not isinstance(alias, bool):
        raise ValueError("invalid snapshot observation")
    local = _bases([] if local_bases is None else local_bases, repo)
    weights = weights if isinstance(weights, dict) else {}
    pinned = (valid_repo(repo) and _SHA.fullmatch(revision) and revision != "0" * 40
              and weights.get("source") == "hf-api" and weights.get("available") is True
              and weights.get("sha") == revision and bool(weights.get("files")))
    parents = weights.get("base_models", []) if pinned else []
    hub = _bases(parents, repo)
    # A self-reference alongside another parent is a broken or ambiguous card.
    self_merge = bool(hub) and any(v.lower() == repo.lower() for v in parents)
    candidates = list(dict.fromkeys(local + hub))
    record = _RECORDS.get((repo, revision))
    # Resolving HEAD for a served ID cannot establish the loaded release.
    # Still notice contradictions with any positively identified upstream release.
    repo_tag = release_tag(repo)
    tag = None if alias else repo_tag
    evidence = []
    if tag:
        evidence.append("repository")
    if snapshot == "matched":
        evidence.append("local_snapshot")
    if local:
        evidence.append("local_metadata")
    if hub:
        evidence.append("hf_base_model")

    releases = {r for r in [record, repo_tag, *map(release_tag, candidates)] if r}
    ambiguous = len(candidates) > 1 or len(releases) > 1
    conflict = snapshot == "mismatch" or self_merge or (record and ambiguous)
    if confirmed_base is not None and (not ambiguous or confirmed_base not in candidates
                                       or conflict or record):
        raise ValueError("invalid model selection")
    if conflict:
        claim = _view("unknown", evidence + ["conflict"])
    elif ambiguous:
        if choose:
            confirmed_base = choose(candidates)
        if confirmed_base is None:
            claim = _view("unknown", evidence + ["conflict"])
        elif confirmed_base in candidates:
            claim = _view("detected", evidence + ["user_confirmed"], confirmed_base, release_tag(confirmed_base))
        else:
            raise ValueError("invalid model selection")
    elif record:
        claim = _view("verified", ["revision_record"], release=record)
    else:
        base = candidates[0] if candidates else None
        inherited = release_tag(base)
        # A parent without a version cannot confirm a date added by a quantizer.
        if hub and (snapshot == "matched" or local == hub) and (not repo_tag or repo_tag == inherited):
            claim = _view("verified", evidence, base, inherited)
        elif base or tag:
            claim = _view("detected", evidence, base, tag or inherited)
        else:
            claim = _view("unknown", evidence)
    claim["observations"] = {
        "snapshot": snapshot, "local_bases": local, "confirmed_base": confirmed_base, "alias": alias,
    }
    return claim


def checked(result):
    """Recompute offline. Never copy a submitter-supplied status into the public row."""
    claim = result.get("model_lineage")
    obs = claim.get("observations") if isinstance(claim, dict) else None
    prov = result.get("provenance")
    if not isinstance(obs, dict) or not isinstance(prov, dict):
        raise ValueError("missing lineage observations")
    expected = resolve(result.get("model_repo"), result.get("model_revision"), prov.get("weights"),
                       local_bases=obs.get("local_bases"), snapshot=obs.get("snapshot"),
                       confirmed_base=obs.get("confirmed_base"), alias=obs.get("alias"))
    if expected != claim:
        raise ValueError("model lineage does not match the signed observations")
    del expected["observations"]
    if expected["status"] == "verified" and "revision_record" not in expected["evidence"]:
        expected["status"] = "detected"
    return expected


def corroborate(row, info):
    """Use the bot's independent, already-required model_info response at this exact commit."""
    view = row.get("model_lineage")
    if not view or "hf_base_model" not in view["evidence"] or view["status"] != "detected":
        return
    if (getattr(info, "sha", None) != row["model_revision"] or getattr(info, "private", None) is not False
            or getattr(info, "id", None) != row["model_repo"]):
        return
    card = getattr(info, "card_data", None)
    if not isinstance(card, dict):
        card = {"base_model": getattr(card, "base_model", None)}
    bases = card_bases({"cardData": card})
    evidence = view["evidence"]
    if "user_confirmed" in evidence or not bases:
        return
    if bases != [view["base_model"]]:
        row["model_lineage"] = _view("unknown", evidence + ["conflict"])
    elif ({"local_metadata", "local_snapshot"}.intersection(evidence)
          and view["release"] == release_tag(bases[0])
          and release_tag(row["model_repo"]) in (None, view["release"])):
        view["status"] = "verified"
        evidence.append("hub_verified")


def summary(claim):
    parts = [claim["status"].title(), claim["base_model"]]
    if claim["release"] != release_tag(claim["base_model"]):
        parts.append(claim["release"])
    if "conflict" in claim["evidence"]:
        parts.append("conflicting evidence")
    return " · ".join(value for value in parts if value)
