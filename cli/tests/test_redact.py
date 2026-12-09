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
        self.assertEqual(out[8], "~/models/qwen")
        self.assertEqual(out[10], "0123456789abcdef0123456789abcdef01234567")
        self.assertEqual(out[11], "Qwen3-Coder-30B-A3B-Instruct-FP8-dynamic")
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


if __name__ == "__main__":
    unittest.main()
