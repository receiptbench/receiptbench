import io
import json
import os
from pathlib import Path
import stat
import struct
import tempfile
import unittest
from unittest.mock import patch

from receiptbench import capture


SHA = "a" * 40
REPO = "quantizer/Model-Q4"
BASE = "Example/Model-1017"


def _string(value):
    raw = value.encode()
    return struct.pack("<Q", len(raw)) + raw


def _gguf(*pairs):
    return b"GGUF" + struct.pack("<IQQ", 3, 0, len(pairs)) + b"".join(
        _string(key) + (struct.pack("<I", 8) + _string(value) if isinstance(value, str) else value)
        for key, value in pairs
    )


class LocalLineageTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.cache = self.root / "hub"
        self.snapshot = self.cache / "models--quantizer--Model-Q4" / "snapshots" / SHA
        self.snapshot.mkdir(parents=True)
        env = patch.dict(os.environ, HF_HUB_CACHE=str(self.cache))
        env.start()
        self.addCleanup(env.stop)

    def test_selected_process_reads_primary_config_without_disclosing_paths(self):
        (self.snapshot / "config.json").write_text(json.dumps({"_name_or_path": BASE, "private": str(self.root)}))
        (self.root / "config.json").write_text(json.dumps({"base_model": "wrong/Draft-1214"}))
        args = ["python", "-m", "sglang.launch_server", "--model-path", str(self.snapshot),
                "--tokenizer-path", str(self.root), "--draft-model", str(self.root), "--port", "9988"]
        proc = capture._parse_engine_cmdline(args)
        self.assertEqual((proc["model_repo"], proc["model_revision"]), (REPO, SHA))
        self.assertEqual(proc["lineage_bases"], [BASE])
        self.assertNotIn(self.root.name, json.dumps(proc))
        self.assertNotIn("lineage_bases", capture._parse_engine_cmdline(args + ["--model", str(self.root)]))

    def test_discovery_and_ambiguous_ports_never_read_files(self):
        process = f'vllm serve "{self.snapshot}" --port 9911'
        with patch.object(capture, "sh", return_value=process), patch.object(capture, "local_model_metadata") as read:
            self.assertEqual(capture.inspect_local_processes()["ports"], [9911])
            self.assertEqual(capture.inspect_local_processes(port=9912), {})
            read.assert_not_called()
        with patch.object(capture, "sh", return_value=process + "\n" + process), \
             patch.object(capture, "local_model_metadata") as read:
            self.assertEqual(capture.inspect_local_processes(port=9911), {})
            read.assert_not_called()
        (self.snapshot / "config.json").write_text(json.dumps({"base_model_name_or_path": BASE}))
        with patch.object(capture, "sh", return_value=process):
            self.assertEqual(capture.inspect_local_processes(port=9911)["lineage_bases"], [BASE])

    def test_alias_draft_and_http_paths_do_not_trigger_local_reads(self):
        (self.root / "config.json").write_text(json.dumps({"base_model": BASE}))
        args = ["vllm", "serve", "vendor/alias-1017", "--draft-model", str(self.root),
                "--served-model-name", str(self.root)]
        payload = {"data": [{"id": "public/alias", "root": str(self.root)}]}
        with patch("urllib.request.urlopen", return_value=io.BytesIO(json.dumps(payload).encode())), \
             patch.object(capture, "_get_json", return_value={"model_path": str(self.root)}), \
             patch.object(Path, "open", side_effect=AssertionError("unexpected local read")):
            self.assertNotIn("lineage_bases", capture._parse_engine_cmdline(args))
            self.assertNotIn("lineage_bases", capture.inspect_openai_endpoint("http://mock.invalid"))

    def test_cache_identity_needs_exact_repo_and_revision_components(self):
        path = f"/hub/models--quantizer--Model-Q4/snapshots/{SHA}"
        self.assertEqual(capture.parse_hf_cache_path(path + "/weights.gguf"), (REPO, SHA))
        for fake in [path + "b", path + "-copy", "https://example.com" + path, path + "/../other",
                     path.replace("models--", "alias-models--"), path.replace("quantizer", "hidden.local")]:
            self.assertEqual(capture.parse_hf_cache_path(fake), (None, None))

    def test_pinned_snapshot_and_cache_env_precedence(self):
        (self.snapshot / "adapter_config.json").write_text(json.dumps({"base_model_name_or_path": BASE}))
        self.assertEqual(capture.cached_lineage_bases(REPO, SHA), [BASE])
        self.assertEqual(capture.cached_lineage_bases(REPO, "b" * 40), [])
        self.assertEqual(capture.cached_lineage_bases("other/Repo", SHA), [])
        with patch.dict(os.environ, HF_HUB_CACHE="", HUGGINGFACE_HUB_CACHE="", HF_HOME=str(self.root)):
            self.assertEqual(capture.cached_lineage_bases(REPO, SHA.upper()), [BASE])
        with patch.object(Path, "lstat", side_effect=AssertionError("invalid cache path")):
            for repo, sha in [("a/../x", SHA), ("a\\x/b", SHA), (REPO, "main"), (REPO, SHA + "/..")]:
                self.assertEqual(capture.cached_lineage_bases(repo, sha), [])

    def test_snapshot_link_must_point_to_same_repos_blob(self):
        blobs = self.snapshot.parent.parent / "blobs"
        blobs.mkdir()
        blob = blobs / ("b" * 64)
        blob.write_text(json.dumps({"_name_or_path": BASE}))
        link = self.snapshot / "config.json"
        outside = self.root / ("c" * 64)
        outside.write_bytes(blob.read_bytes())
        relative = Path("../..") / "blobs" / blob.name
        if os.name == "nt":
            # Windows may require elevated privileges. Simulate only the link itself.
            lstat = Path.lstat
            symlink = os.stat_result((stat.S_IFLNK,) + (0,) * 9)
            with patch.object(Path, "lstat", lambda p: symlink if p == link else lstat(p)), \
                 patch.object(Path, "readlink", side_effect=[relative, outside]):
                self.assertEqual(capture.cached_lineage_bases(REPO, SHA), [BASE])
                self.assertEqual(capture.cached_lineage_bases(REPO, SHA), [])
            return
        link.symlink_to(relative)
        self.assertEqual(capture.cached_lineage_bases(REPO, SHA), [BASE])
        link.unlink()
        link.symlink_to(outside)
        self.assertEqual(capture.cached_lineage_bases(REPO, SHA), [])

    def test_bad_or_oversized_configs_are_optional_and_paths_are_never_followed(self):
        config = self.snapshot / "config.json"
        for raw in [b"{", b"\xff", b"[" * 2048 + b"]" * 2048, b"null",
                    json.dumps({"base_model": BASE}).encode() + b" " * 262144,
                    json.dumps({"base_model": [f"example/Version-{i}" for i in range(9)]}).encode(),
                    json.dumps({"base_model": ["private.local/Repo", "https://user:pw@host/a/b", str(self.root),
                                              "org/hf_TestSecret0123456", None, {"path": "bad/Repo"}]}).encode()]:
            config.write_bytes(raw)
            self.assertEqual(capture.cached_lineage_bases(REPO, SHA), [])
        config.write_text(json.dumps({"base_model": [BASE, "Other/Second-1214"], "_name_or_path": BASE}))
        self.assertEqual(capture.cached_lineage_bases(REPO, SHA), [BASE, "Other/Second-1214"])

    def test_gguf_header_preserves_quant_and_ignores_aliases(self):
        path = self.root / "my-weights.gguf"
        header = _gguf(
            ("general.file_type", struct.pack("<II", 4, 15)),
            ("general.name", "Wrong/Server-Alias-1214"),
            ("general.base_model.count", struct.pack("<II", 4, 1)),
            ("general.base_model.0.repo_url", "https://huggingface.co/" + BASE),
            ("tokenizer.ggml.tokens", struct.pack("<IIQ", 9, 8, 150000)),
        )
        path.write_bytes(header)
        self.assertEqual(capture.read_gguf_quant(path), "Q4_K_M")
        args = ["llama-server", "-m", str(path), "--port", "9090"]
        info = capture._parse_engine_cmdline(args)
        self.assertEqual((info["quant"], info["lineage_bases"]), ("Q4_K_M", [BASE]))
        # Even an already identifiable quantization needs the file's base-model metadata.
        self.assertEqual(capture._parse_engine_cmdline(args + ["--dtype", "FP8"])["lineage_bases"], [BASE])
        path.write_bytes(header.replace(b"huggingface.co", b"huggingface.io"))
        self.assertNotIn("lineage_bases", capture._parse_engine_cmdline(args))

    def test_explicit_quant_reader_still_uses_magic_for_extensionless_files(self):
        path = self.root / "download"
        path.write_bytes(_gguf(("general.file_type", struct.pack("<II", 4, 15))))
        self.assertEqual(capture.read_gguf_quant(path), "Q4_K_M")
        self.assertIsNone(capture.read_gguf_quant(None))

    def test_incomplete_or_excessive_gguf_metadata_never_suggests_one_base(self):
        path = self.root / "mix.gguf"
        base = ("general.base_model.0.url", "https://huggingface.co/" + BASE)
        args = ["llama-server", "--model", str(path)]
        for raw in [b"GGUF", _gguf(base)[:-3], _gguf(base, ("general.base_model.count", struct.pack("<II", 4, 2))),
                    _gguf(base, ("broken", struct.pack("<IQ", 8, 2**64 - 1))),
                    _gguf(*[(f"general.base_model.{i}.url", base[1]) for i in range(9)])]:
            path.write_bytes(raw)
            self.assertNotIn("lineage_bases", capture._parse_engine_cmdline(args))

    def test_hf_weight_request_reuses_pinned_card_and_rejects_mismatches(self):
        for overrides, expected in [
            ({}, [BASE]), ({"cardData": {"base_model": [BASE, "Other/Second"]}}, [BASE, "Other/Second"]),
            ({"sha": "b" * 40}, None), ({"id": "unrelated/Model"}, None), ({"cardData": "bad"}, None),
            ({"private": True}, None), ({"modelId": "unrelated/Model"}, None),
            ({"cardData": {"base_model": str(self.root)}}, None),
        ]:
            data = {"sha": SHA, "id": REPO, "siblings": [{"rfilename": "weights", "lfs": {"sha256": "b" * 64}}],
                    "cardData": {"base_model": BASE}, **overrides}
            with patch("urllib.request.urlopen", return_value=io.BytesIO(json.dumps(data).encode())) as fetch:
                meta = capture.hf_weight_hashes(REPO, SHA)
            fetch.assert_called_once_with(f"https://huggingface.co/api/models/{REPO}/revision/{SHA}?blobs=true", timeout=20)
            self.assertEqual(meta.get("base_models"), expected)
            self.assertEqual(meta["files"], {"weights": "b" * 64})
