"""Tests added to prove the status of Sentinel items: A1, B2, B3, B13 and --check/--dataset."""
import io
import json
import os
import tarfile
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest import mock

from receiptbench import bundle, cli, hub

from test_adversarial import resign
from test_bot import Base, rows_of

BT = chr(96)


def tar_of(entries, path):
    with tarfile.open(path, "w:gz") as t:
        for name, data in entries:
            if isinstance(name, tarfile.TarInfo):
                t.addfile(name)
                continue
            ti = tarfile.TarInfo(name)
            ti.size = len(data)
            t.addfile(ti, io.BytesIO(data))
    return path


class BundleCapTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())

    def read(self, entries):
        return bundle.read(tar_of(entries, self.tmp / "b.rbz"))

    def test_b3_traversal_and_odd_names_rejected(self):
        for bad in ["../evil.json", "raw/../../x.csv", "/etc/passwd", "raw\\x.csv", "C:evil.json", "raw/a.sh", "result.json/../x", "a" * 400, "provenance/.hidden", "raw/tool-eval-other.json"]:
            with self.assertRaises(ValueError, msg=bad):
                self.read([(bad, b"x")])

    def test_b3_symlink_hardlink_directory_rejected(self):
        for typ in (tarfile.SYMTYPE, tarfile.LNKTYPE, tarfile.DIRTYPE, tarfile.FIFOTYPE):
            ti = tarfile.TarInfo("result.json")
            ti.type = typ
            ti.linkname = "/etc/passwd"
            with self.assertRaises(ValueError, msg=str(typ)):
                self.read([(ti, b"")])

    def test_b3_more_than_64_entries_rejected(self):
        entries = [("provenance/p%d.json" % i, b"{}") for i in range(bundle.MAX_MEMBERS + 1)]
        with self.assertRaises(ValueError):
            self.read(entries)

    def test_b3_per_entry_caps(self):
        with self.assertRaises(ValueError):
            self.read([("result.json", b"x" * (64 * 1024 + 1))])
        with self.assertRaises(ValueError):
            self.read([("raw/draftable.csv", b"x" * (5 * 1024 * 1024 + 1))])
        with self.assertRaises(ValueError):
            self.read([("manifest.sig", b"x" * 5000)])

    def test_b3_duplicate_entries_rejected(self):
        with self.assertRaises(ValueError):
            self.read([("result.json", b"{}"), ("result.json", b"{}")])

    def test_b3_compression_bomb_rejected_from_the_header(self):
        with self.assertRaises(ValueError):
            self.read([("raw/tool-eval-think.json", b"\0" * (21 * 1024 * 1024))])


class InjectionRowTests(Base):
    def put(self, edit, run_id):
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        from receiptbench.fixture import make_fixture
        p = self.tmp / (run_id + "-src.rbz")
        make_fixture(p, run_id=run_id, submitter="alice")
        data = resign(bundle.read(p), edit, Ed25519PrivateKey.generate())
        self.test.prs[len(self.test.prs) + 1] = {"status": "open", "author": "alice", "base": dict(self.test.main), "files": {"submissions/" + run_id + ".rbz": data}}

    def test_a1_shell_metacharacters_in_declared_fields_are_rejected(self):
        samples = {
            "model_repo": ["a/b; rm -rf /", "a/b$(id)", "a/b" + BT + "id" + BT, "a/b && curl evil", "../x/y", "a/b\nc", "a b/c"],
            "model_revision": ["x; id", "0" * 39 + "'", "$(id)" + "0" * 35],
            "quant": ["FP8; id", "FP8 && id", "$(id)", "FP8" + BT],
        }
        n = 0
        for field, vals in samples.items():
            for v in vals:
                n += 1

                def edit(f, field=field, v=v):
                    r = json.loads(f["result.json"])
                    r[field] = v
                    f["result.json"] = json.dumps(r).encode()
                self.put(edit, "test-a1-%d" % n)
        for field, sub, vals in [("software", "engine", ["vllm; id", "$(id)", "vllm" + BT + "id" + BT]), ("hardware", "hardware_class", ["rtx-4090; id", "$(id)"])]:
            for v in vals:
                n += 1

                def edit(f, field=field, sub=sub, v=v):
                    r = json.loads(f["result.json"])
                    r[field][sub] = v
                    f["result.json"] = json.dumps(r).encode()
                self.put(edit, "test-a1-%d" % n)
        self.run_bot(self.test)
        self.assertEqual(rows_of(self.test), [])
        self.assertGreaterEqual(n, 15)


class B2Tests(Base):
    def test_b2_rejected_pr_is_closed_and_not_downloaded_again(self):
        self.add_pr(self.test, 1, tamper=True)
        downloads = []
        orig = self.api.hf_hub_download

        def counting(repo, name, **kw):
            downloads.append(name)
            return orig(repo, name, **kw)
        self.api.hf_hub_download = counting
        self.run_bot(self.test)
        self.assertEqual(self.test.prs[1]["status"], "closed")
        first = len(downloads)
        self.assertGreaterEqual(first, 1)
        self.test.prs[1]["status"] = "open"
        self.run_bot(self.test)
        self.assertEqual([d for d in downloads[first:] if d.startswith("submissions/")], [])
        self.assertEqual(self.test.prs[1]["status"], "closed")
        self.assertEqual(rows_of(self.test), [])


class RootAndTargetTests(unittest.TestCase):
    def run_cli(self, *argv):
        out, err = io.StringIO(), io.StringIO()
        with redirect_stdout(out), redirect_stderr(err):
            try:
                cli.main(list(argv))
                code = 0
            except SystemExit as e:
                code = e.code
        return code, out.getvalue() + err.getvalue()

    def test_b13_refuses_root(self):
        with mock.patch.object(os, "geteuid", return_value=0, create=True):
            code, out = self.run_cli("keygen")
        self.assertIn("Refusing to run as root", str(code) + out)

    def test_b13_allow_root_flag_is_explicit(self):
        with mock.patch.object(os, "geteuid", return_value=0, create=True):
            code, out = self.run_cli("--allow-root", "--help")
        self.assertNotIn("Refusing to run as root", str(code) + out)

    def test_check_prints_target_and_warns_on_production(self):
        buf = io.StringIO()
        with redirect_stdout(buf):
            cli.print_target(hub.PROD)
        out = buf.getvalue()
        self.assertIn("TARGET DATASET: " + hub.PROD, out)
        self.assertIn("PRODUCTION", out)
        self.assertIn("--dataset " + hub.TEST, out)
        buf = io.StringIO()
        with redirect_stdout(buf):
            cli.print_target(hub.TEST)
        self.assertIn("TEST dataset", buf.getvalue())
        self.assertNotIn("PRODUCTION", buf.getvalue())

    def test_dataset_flag_is_listed_in_submit_help(self):
        code, out = self.run_cli("submit", "--help")
        self.assertIn("--dataset", out)
