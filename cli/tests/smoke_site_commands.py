"""Parse website commands using the installed wheel; never run or upload."""
import json
from pathlib import Path
import re
from unittest.mock import patch

from receiptbench import cli


def main():
    root = Path(__file__).resolve().parents[2]
    rowcheck = (root / "lib" / "rowcheck.ts").read_text(encoding="utf-8")
    engines = json.loads(re.search(r"export const ENGINES = (\[[^\n]+\]);", rowcheck)[1])
    for engine in engines:
        for quick in (False, True):
            with patch.object(cli, "cmd_run") as run:
                cli.main([
                    "run", "--model-repo", "example/model", "--revision", "a" * 40,
                    "--engine", engine, "--quant", "FP8", *(["--quick"] if quick else ["--hardware-class", "spark-2x"]),
                ])
                args = run.call_args.args[0]
                assert args.engine == engine and args.quick == quick and not args.submit
        with patch.object(cli, "cmd_run") as run:
            cli.main([
                "run", "--submit", "--base-url", "http://localhost:8000",
                "--model-repo", "example/model", "--engine", engine, "--quant", "FP8",
            ])
            assert run.call_args.args[0].submit and run.call_args.args[0].engine == engine
    for flags in ([], ["--check"]):
        with patch.object(cli, "cmd_submit") as submit:
            cli.main(["submit", "your-receipt.rbz", *flags])
            assert submit.call_args.args[0].check == bool(flags)
    print(f"Installed CLI parsed Reproduce and Submit flags for {len(engines)} engines, plus saved-receipt retry.")


if __name__ == "__main__":
    main()
