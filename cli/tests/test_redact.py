import unittest

from receiptbench import capture
from receiptbench.redact import R, kernel_line, process_name, redact_args, scrub_text


class RedactTests(unittest.TestCase):
    def test_secret_flags_and_tokens(self):
        args = ["--api-key", "abc123", "--hf-token=hf_abcdefghijklmnopqrstuv", "--port", "8000",
                "sk-ABCDEFGHIJKLMNOPQRSTUVWX", "HF_TOKEN=whatever", "--model", "/home/bob/models/qwen",
                "--revision", "0123456789abcdef0123456789abcdef01234567", "Qwen3-Coder-30B-A3B-Instruct-FP8-dynamic",
                "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789"]
        out = redact_args(args, hostname="")
        self.assertEqual(out[0:2], ["--api-key", R])
        self.assertEqual(out[2], "--hf-token=" + R)
        self.assertEqual(out[3:5], ["--port", "8000"])
        self.assertEqual(out[5], R)
        self.assertEqual(out[6], "HF_TOKEN=" + R)
        # --model and --revision are not on the launch_args allowlist, so flag values and bare tokens are redacted.
        self.assertEqual(out[7:9], ["--model", R])
        self.assertEqual(out[9:11], ["--revision", R])
        self.assertEqual(out[11], R)
        self.assertEqual(out[12], R)
        self.assertNotIn("bob", " ".join(out))

    def test_secret_flag_followed_by_flag_is_kept(self):
        self.assertEqual(redact_args(["--token", "--port", "1"], hostname=""), ["--token", "--port", "1"])

    def test_link_state_macs_guids_host(self):
        text = "enp1s0 UP 3c:ec:ef:12:34:56 <BROADCAST>\nnode_guid: 0002:c903:0042:1a2b\nsys_image_guid 0x0002c90300421a2b\nmy-spark-box lo"
        out = scrub_text(text, hostname="my-spark-box")
        for leak in ("3c:ec:ef", "0002:c903", "0x0002c903", "my-spark-box"):
            self.assertNotIn(leak, out)
        self.assertIn("enp1s0 UP", out)

    def test_kernel_line_drops_hostname(self):
        line = "2026-12-01T10:00:00+0000 sparky kernel: NVRM: Xid 79 at /home/bob/x"
        out = kernel_line(line, hostname="sparky")
        self.assertEqual(out, "2026-12-01T10:00:00+0000 kernel: NVRM: Xid 79 at ~/x")

    def test_process_basename(self):
        self.assertEqual(process_name("/home/bob/venvs/vllm/bin/python3"), "python3")
        self.assertEqual(process_name("C:\\Users\\bob\\app.exe"), "app.exe")

    def test_gpu_processes_basename_only(self):
        orig = capture.sh
        capture.sh = lambda cmd, **kw: "/home/bob/venv/bin/python, 1234\n"
        try:
            self.assertEqual(capture.gpu_processes(), [{"process": "python", "used_mib": 1234}])
        finally:
            capture.sh = orig

    def test_n4_leaky_launch_args_samples(self):
        # Each leaky sample from Sentinel's N4 (redact_probe.py).
        samples = {
            "bearer header": ["-H", "Authorization: Bearer abc123XYZ"],
            "json api_key": ["--chat-template-kwargs", '{"api_key":"abc123"}'],
            "url userinfo": ["--download-url", "https://user:p4ss@host.example.com/v1"],
            "env MYPASS": ["MYPASS=hunter2"],
            "ipv4": ["--host", "192.168.1.50"],
            "ipv6": ["--host", "fe80::1cff:dead:beef"],
            "tailscale": ["--url", "https://mybox.tail1234.ts.net"],
            "ngrok": ["--url", "https://a1b2.ngrok-free.app"],
            "registry": ["--image", "registry.internal.example.com/team/vllm:latest"],
            "corp fqdn": ["--hostname", "spark-lab-01.corp.example.com"],
            "mnt path": ["--model", "/mnt/nas-bob/models"],
            "data path": ["--model", "/data/users/bob"],
            "served name": ["--served-model-name", "bobs-spark"],
        }
        leaks = ["abc123XYZ", "abc123", "user:p4ss", "hunter2", "192.168.1.50", "fe80::1cff", "mybox", "ts.net",
                 "ngrok", "registry.internal", "corp.example.com", "nas-bob", "users/bob", "bobs-spark"]
        for label, args in samples.items():
            out = " ".join(redact_args(args, hostname=""))
            for leak in leaks:
                self.assertNotIn(leak, out, label + " leaked " + leak + " in " + out)

    def test_n4_scrub_text_samples(self):
        for s, leak in [
            ("Authorization: Bearer abc123XYZ", "abc123XYZ"),
            ('{"api_key": "abc123"}', "abc123"),
            ("https://user:p4ss@host.example.com/v1", "p4ss"),
            ("MYPASS=hunter2", "hunter2"),
            ("peer 192.168.1.50 connected", "192.168.1.50"),
            ("https://mybox.tail1234.ts.net", "mybox"),
            ("https://a1b2.ngrok-free.app", "ngrok"),
            ("spark-lab-01.corp.example.com", "corp.example"),
            ("reading /mnt/nas-bob/models", "nas-bob"),
        ]:
            self.assertNotIn(leak, scrub_text(s, hostname=""), s)
        self.assertEqual(scrub_text("https://huggingface.co/org/model", hostname=""), "https://huggingface.co/org/model")

    def test_n4_container_name_and_image_dropped(self):
        from receiptbench.redact import image_digest
        info = {"available": True, "container": "bobs-vllm", "image": "ghcr.io/bob/vllm:latest",
                "image_id": "sha256:" + "a" * 64, "repo_digests": ["ghcr.io/bob/vllm@sha256:" + "b" * 64]}
        out = image_digest(info)
        self.assertEqual(out, {"available": True, "digests": ["sha256:" + "b" * 64, "sha256:" + "a" * 64]})


if __name__ == "__main__":
    unittest.main()
