import hashlib
import os
import subprocess
import sys
from pathlib import Path

from .pins import CONCURRENCY, HARNESSES, REPEATS, WORKLOADS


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


def run_sparklab(path, args, outdir):
    csvs = []
    for workload in WORKLOADS:
        before = set(outdir.glob("*.csv"))
        cmd = [sys.executable, str(path / "bench" / "agent_bench.py"),
               "--base-url", args.base_url, "--model", args.served_model or args.model_repo,
               "--engine", args.engine, "--workload", workload,
               "--concurrency", *map(str, CONCURRENCY), "--repeats", str(REPEATS),
               "--outdir", str(outdir)]
        subprocess.run(cmd, check=True)
        csvs += sorted(set(outdir.glob("*.csv")) - before)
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
    out = {}
    for mode, extra in [("think", []), ("no_think", ["--no-think"])]:
        target = outdir / f"tool-eval-{mode}.json"
        subprocess.run([str(tool_eval_bin), "run", "--hardmode", "--seed", "42",
                        "--base-url", args.base_url, "--json-file", str(target), *extra], check=True)
        out[mode] = target
    return out
