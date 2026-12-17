from concurrent.futures import ThreadPoolExecutor
import csv
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.request
from pathlib import Path

from .capture import normalize_openai_base_url
from .metrics import parse_csv, summarize, workload_worst_spread
from .pins import (CONCURRENCY, HARNESSES, MEASURE_SECONDS, NOISE_FAIL, QUICK_CONCURRENCY, QUICK_MEASURE_SECONDS,
                   QUICK_REPEATS, QUICK_WARMUP_SECONDS, REPEATS, WARMUP_SECONDS, WORKLOADS)

WARMUP_PROMPTS = (
    "Count from 1 to 10 in words.",
    "Name five planets in the solar system.",
    "List four common data structures briefly.",
    "Give three short tips for debugging code.",
)


def cache_dir():
    return Path(os.environ.get("RECEIPTBENCH_CACHE", Path.home() / ".cache" / "receiptbench"))


def git(args, cwd=None):
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout.strip()


def fetch(name):
    pin = HARNESSES[name]
    dest = cache_dir() / "harness" / f"{name}-{pin['commit'][:12]}"
    if not (dest / ".git").exists():
        dest.parent.mkdir(parents=True, exist_ok=True)
        git(["clone", "--quiet", "--filter=blob:none", "--no-checkout", pin["repo"], str(dest)])
    git(["-c", "advice.detachedHead=false", "checkout", "--quiet", "--force", pin["commit"]], cwd=dest)
    git(["clean", "-fdxq"], cwd=dest)
    archive = subprocess.run(["git", "archive", "--format=tar", pin["commit"]], cwd=dest, check=True, capture_output=True).stdout
    return dest, {
        "repo": pin["repo"],
        "pinned_commit": pin["commit"],
        "head": git(["rev-parse", "HEAD"], cwd=dest),
        "clean": git(["status", "--porcelain"], cwd=dest) == "",
        "tree_sha256": hashlib.sha256(archive).hexdigest(),
    }


def warmup_server(base_url, model, api_key=None, concurrency=4, max_tokens=32, timeout=30):
    """Best-effort parallel warmup burst before sparklab so CUDA graphs (C1/C4) and paged KV caches are warm."""
    url = normalize_openai_base_url(base_url) + "/chat/completions"
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    def _one(prompt):
        body = json.dumps({
            "model": model,
            "messages": [{"role": "user", "content": prompt}],
            "max_tokens": max_tokens,
            "temperature": 0,
        }).encode("utf-8")
        req = urllib.request.Request(url, data=body, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                r.read()
            return True
        except Exception:
            return False

    count = max(1, int(concurrency))
    prompts = [WARMUP_PROMPTS[i % len(WARMUP_PROMPTS)] for i in range(count)]
    with ThreadPoolExecutor(max_workers=count) as pool:
        results = list(pool.map(_one, prompts))
    return sum(1 for ok in results if ok)


def _sparklab_cmd(path, base_url, args, workload, conc, reps, warm, meas, target_dir):
    return [
        sys.executable, str(path / "bench" / "agent_bench.py"),
        "--base-url", base_url, "--model", args.served_model or args.model_repo,
        "--engine", args.engine, "--workload", workload,
        "--concurrency", *map(str, conc), "--repeats", str(reps),
        "--warmup-seconds", str(warm), "--measure-seconds", str(meas),
        "--outdir", str(target_dir),
    ]


def _csv_spread_and_errors(csv_paths):
    rows = []
    for p in csv_paths:
        try:
            rows.extend(parse_csv(p.read_text(encoding="utf-8", errors="replace")))
        except (OSError, csv.Error):
            continue
    return workload_worst_spread(rows), summarize(rows)["error_count"]


_SPARKLAB_PHASE_RE = re.compile(r"^===\s*c=(\d+)\s+repeat=(\d+)\s+\(([^)]+)\)\s*===$")


def _run_sparklab_once(cmd, observer=None, workload=None, warm=0):
    if observer is None:
        subprocess.run(cmd, check=True)
        return
    run_cmd = list(cmd)
    if run_cmd and run_cmd[0] == sys.executable and (len(run_cmd) < 2 or run_cmd[1] != "-u"):
        run_cmd.insert(1, "-u")
    env = {**os.environ, "PYTHONUNBUFFERED": "1"}
    proc = subprocess.Popen(run_cmd, stdout=subprocess.PIPE, text=True, bufsize=1, env=env)
    assert proc.stdout is not None
    aborted = False
    try:
        for line in proc.stdout:
            sys.stdout.write(line)
            sys.stdout.flush()
            m = _SPARKLAB_PHASE_RE.match(line.strip())
            if m:
                observer.set_context(workload or m.group(3), int(m.group(1)), int(m.group(2)), warmup_seconds=warm)
    except BaseException:
        aborted = True
        raise
    finally:
        try:
            proc.stdout.close()
        except OSError:
            pass
        if proc.poll() is None:
            if aborted:
                proc.terminate()
            try:
                proc.wait(timeout=5 if aborted else None)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()
            except BaseException:
                if proc.poll() is None:
                    proc.terminate()
                    try:
                        proc.wait(timeout=5)
                    except subprocess.TimeoutExpired:
                        proc.kill()
                        proc.wait()
                raise
    rc = proc.returncode if proc.returncode is not None else proc.wait()
    if rc != 0:
        raise subprocess.CalledProcessError(rc, run_cmd)


def run_sparklab(path, args, outdir, quick=False, observer=None):
    csvs = []
    base_url = normalize_openai_base_url(observer.base_url if observer is not None else args.base_url)
    conc = QUICK_CONCURRENCY if quick else CONCURRENCY
    reps = QUICK_REPEATS if quick else REPEATS
    warm = QUICK_WARMUP_SECONDS if quick else WARMUP_SECONDS
    meas = QUICK_MEASURE_SECONDS if quick else MEASURE_SECONDS
    for workload in WORKLOADS:
        before = set(outdir.glob("*.csv"))
        if observer is not None:
            observer.begin_attempt(workload, 0)
        cmd = _sparklab_cmd(path, base_url, args, workload, conc, reps, warm, meas, outdir)
        _run_sparklab_once(cmd, observer=observer, workload=workload, warm=warm)
        chosen = sorted(set(outdir.glob("*.csv")) - before)
        kept_attempt = 0
        if not quick and chosen:
            worst1, errs1 = _csv_spread_and_errors(chosen)
            if worst1 > NOISE_FAIL:
                print(
                    f"Workload '{workload}' repeat spread was {worst1:.1%} (> {NOISE_FAIL:.0%} limit, likely cold start); "
                    f"re-running full official {reps}-repeat '{workload}' workload once while warm...",
                    file=sys.stderr,
                    flush=True,
                )
                retry_dir = outdir / f"_retry_{workload}"
                retry_dir.mkdir(parents=True, exist_ok=True)
                try:
                    if observer is not None:
                        observer.begin_attempt(workload, 1)
                    retry_cmd = _sparklab_cmd(path, base_url, args, workload, conc, reps, warm, meas, retry_dir)
                    _run_sparklab_once(retry_cmd, observer=observer, workload=workload, warm=warm)
                    retry_csvs = sorted(retry_dir.glob("*.csv"))
                    if retry_csvs:
                        worst2, errs2 = _csv_spread_and_errors(retry_csvs)
                        if (errs2, worst2) < (errs1, worst1):
                            print(
                                f"Warm retry for '{workload}' improved repeat spread ({worst1:.1%} -> {worst2:.1%}); keeping warm retry CSV.",
                                file=sys.stderr,
                                flush=True,
                            )
                            for old in chosen:
                                old.unlink(missing_ok=True)
                            moved = []
                            for new_p in retry_csvs:
                                dest = outdir / new_p.name
                                new_p.replace(dest)
                                moved.append(dest)
                            chosen = moved
                            kept_attempt = 1
                        else:
                            print(
                                f"Warm retry for '{workload}' had spread {worst2:.1%} (initial was {worst1:.1%}); keeping initial CSV.",
                                file=sys.stderr,
                                flush=True,
                            )
                finally:
                    shutil.rmtree(retry_dir, ignore_errors=True)
        if observer is not None:
            observer.commit_attempt(workload, kept_attempt)
        csvs += chosen
    return csvs


def _venv_bin(venv, name):
    """Cross-platform path to an executable inside a Python venv (Scripts on Windows, bin on POSIX)."""
    if sys.platform == "win32":
        exe = venv / "Scripts" / (name + ".exe")
        return exe if exe.exists() else venv / "Scripts" / name
    return venv / "bin" / name


def run_tool_eval(path, args, outdir):
    venv = cache_dir() / "venv" / f"tool-eval-bench-{HARNESSES['tool-eval-bench']['commit'][:12]}"
    py = _venv_bin(venv, "python")
    if not py.exists():
        subprocess.run([sys.executable, "-m", "venv", str(venv)], check=True)
        subprocess.run([str(py), "-m", "pip", "install", "--quiet", str(path)], check=True)
    tool_eval_bin = _venv_bin(venv, "tool-eval-bench")
    base_url = normalize_openai_base_url(args.base_url)
    model = args.served_model or args.model_repo
    out = {}
    for mode, extra in [("think", []), ("no_think", ["--no-think"])]:
        target = outdir / f"tool-eval-{mode}.json"
        subprocess.run([str(tool_eval_bin), "run", "--hardmode", "--seed", "42",
                        "--base-url", base_url, "--model", model, "--json-file", str(target), *extra], check=True)
        out[mode] = target
    return out
