"""Structure tests for the GitHub workflows. They read the files as text so CI needs no YAML library."""
import io
import json
import re
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

from receiptbench import cli, hub, pins

WF = Path(__file__).resolve().parents[2] / ".github" / "workflows"
FILES = sorted(WF.glob("*.yml"))
ALLOWED_THIRD_PARTY = {"pypa/gh-action-pypi-publish"}


def text(name):
    return (WF / name).read_text()


def jobs(src):
    """Split the jobs: section into {job name: block text}."""
    body = src.split("\njobs:\n", 1)[1]
    parts = re.split(r"(?m)^  ([A-Za-z0-9_-]+):\n", body)
    return {parts[i]: parts[i + 1] for i in range(1, len(parts), 2)}


class WorkflowTests(unittest.TestCase):
    def test_package_and_installer_versions(self):
        root = WF.parents[1]
        package = (root / "cli/pyproject.toml").read_text(encoding="utf-8")
        site = (root / "lib/site.ts").read_text(encoding="utf-8")
        self.assertIn(f'version = "{cli.__version__}"', package.splitlines())
        self.assertEqual(hub.CLI_REF, "cli-v" + cli.__version__)
        # The site can lag a pending release. CI installs its pin directly from PyPI.
        release = re.search(r'export const CLI_VERSION = "([^"]+)"', site).group(1)
        self.assertRegex(release, r"^\d+\.\d+\.\d+$")
        self.assertLessEqual(tuple(map(int, release.split("."))), tuple(map(int, cli.__version__.split("."))))
        for filename in ("AGENTS.md", "README.md"):
            docs = (root / filename).read_text(encoding="utf-8")
            pins_in_docs = set(re.findall(r'receiptbench\[hub\]==([0-9.]+)', docs))
            self.assertEqual(pins_in_docs, {release}, filename)

    def test_missing_hub_suggests_installed_version(self):
        with patch.dict("sys.modules", {"huggingface_hub": None}), self.assertRaises(SystemExit) as error:
            hub._hub()
        self.assertIn(f"@cli-v{cli.__version__}#subdirectory=cli", str(error.exception))

    def test_offline_versions_and_site_benchmark_pins(self):
        buf = io.StringIO()
        with redirect_stdout(buf), patch("urllib.request.urlopen", side_effect=AssertionError("network")):
            cli.main(["versions", "--json"])
        info = json.loads(buf.getvalue())
        self.assertEqual(info["cli_version"], cli.__version__)
        self.assertEqual(info["spec_version"], pins.SPEC_VERSION)
        self.assertEqual(info["harness_version"], pins.HARNESS_VERSION)
        self.assertEqual(info["bundle_format"], pins.BUNDLE_FORMAT)
        site = (WF.parents[1] / "lib/harnesses.ts").read_text(encoding="utf-8")
        for name, pin in pins.HARNESSES.items():
            block = site.split(f'name: "{name}"', 1)[1].split("license:", 1)[0]
            for field, label in (("repo", "url"), ("commit", "commit"), ("tag", "tag")):
                if field in pin:
                    self.assertEqual(info["harnesses"][name][field], pin[field])
                    self.assertIn(f'{label}: "{pin[field]}"', block)

    def test_workflows_exist(self):
        names = {p.name for p in FILES}
        self.assertTrue({"ci.yml", "submissions.yml", "manage-listings.yml", "release.yml"} <= names)

    def test_every_uses_is_pinned_to_a_full_sha(self):
        for p in FILES:
            for line in p.read_text().splitlines():
                m = re.search(r"uses:\s*(\S+)", line)
                if m:
                    self.assertRegex(m.group(1), r"^[\w.-]+/[\w./-]+@[0-9a-f]{40}$", p.name + ": " + line)

    def test_only_github_actions_plus_the_allow_listed_publisher(self):
        found = set()
        for p in FILES:
            for m in re.finditer(r"uses:\s*([\w.-]+/[\w./-]+)@", p.read_text()):
                if not m.group(1).startswith("actions/"):
                    found.add(m.group(1))
        self.assertEqual(found, ALLOWED_THIRD_PARTY)

    def test_n11_inputs_never_interpolated_into_scripts(self):
        for p in FILES:
            for n, line in enumerate(p.read_text().splitlines(), 1):
                if "inputs." in line and "${{" in line:
                    self.assertRegex(line, r"^\s+[A-Z][A-Z0-9_]*: \$\{\{ (github\.event\.)?inputs\.\w+ \}\}\s*$", p.name + ":" + str(n))

    def test_n9_every_job_that_sees_a_secret_token_is_in_an_environment(self):
        for p in FILES:
            src = p.read_text()
            if "secrets." not in src:
                continue
            for name, block in jobs(src).items():
                if re.search(r"secrets\.(HF|PYPI)", block):
                    self.assertRegex(block, r"(?m)^    environment: [\w-]+$", p.name + ":" + name)

    def test_submissions_bot_uses_hf_bot_environment(self):
        found = False
        for name, block in jobs(text("submissions.yml")).items():
            if "secrets.HF_TOKEN" in block:
                found = True
                self.assertIn("environment: hf-bot", block)
        self.assertTrue(found)

    def test_submissions_poll_twice_per_hour_off_the_top_of_hour(self):
        src = text("submissions.yml")
        self.assertEqual(re.findall(r'(?m)^    - cron: "([^"]+)"$', src), ["20 * * * *", "50 * * * *"])
        self.assertIn("workflow_dispatch:", src)
        self.assertIn("cancel-in-progress: false", src)
        self.assertIn("timeout-minutes: 25", src)

    def test_listings_uses_listings_environment_and_its_own_token(self):
        src = text("manage-listings.yml")
        self.assertIn("environment: listings", src)
        self.assertNotIn("environment: hf-bot", src)
        self.assertIn("secrets.HF_TOKEN", src)
        self.assertNotIn("HF_LISTINGS_TOKEN", src)
        self.assertIn("if: github.actor == 'beastllama'", src)
        self.assertIn("HF_TOKEN is not set in the 'listings' environment", src)
        self.assertRegex(src, r"(?m)^on:\n  workflow_dispatch:")
        self.assertNotIn("pull_request", src)
        self.assertNotIn("schedule:", src)
        self.assertRegex(src, r"(?m)^permissions:\n  contents: read$")
        self.assertIn("cancel-in-progress: false", src)

    def test_listings_validates_inputs_before_use(self):
        src = text("manage-listings.yml")
        self.assertIn("4[0-9a-f]{3}", src)
        self.assertIn("^test-", src)
        self.assertIn('"${#IN_REASON}" -gt 200', src)
        for block in re.findall(r"run: \|\n((?:\s{10,}.*\n)+)", src):
            self.assertNotIn("${{", block)

    def test_release_triggers_only_on_cli_tags(self):
        src = text("release.yml")
        self.assertRegex(src, r"(?m)^on:\n  push:\n    tags:\n      - \"cli-v\*\"\n")
        self.assertNotIn("branches:", src)
        self.assertNotIn("pull_request", src)
        self.assertNotIn("workflow_dispatch", src)

    def test_release_permissions_and_environment(self):
        src = text("release.yml")
        self.assertRegex(src, r"(?m)^permissions:\n  contents: read$")
        self.assertEqual(src.count("id-token: write"), 1)
        j = jobs(src)
        self.assertIn("id-token: write", j["publish"])
        self.assertNotIn("id-token", j["build"])
        self.assertIn("environment: pypi", j["publish"])
        self.assertNotIn("environment:", j["build"])
        self.assertNotRegex(src, r"(?i)secrets\.|password:|api[-_]token")
        self.assertIn("needs: build", j["smoke"])
        self.assertIn("needs: smoke", j["publish"])
        self.assertNotIn("id-token", j["smoke"])
        self.assertNotIn("environment:", j["smoke"])
        self.assertIn("smoke_site_commands.py", j["smoke"])
        self.assertRegex(j["publish"], r"pypa/gh-action-pypi-publish@[0-9a-f]{40} # v\d+\.\d+\.\d+")

    def test_release_checks_tag_version_before_building(self):
        j = jobs(text("release.yml"))["build"]
        self.assertLess(j.index("Tag version must match"), j.index("python -m build"))
        self.assertIn("--require-hashes", j)
        self.assertIn("exit 1", j)

    def test_bot_dependencies_installed_with_hashes(self):
        for name in ("submissions.yml", "manage-listings.yml"):
            self.assertIn("--require-hashes", text(name))

    def test_release_fails_if_tagged_commit_is_not_on_main(self):
        j = jobs(text("release.yml"))["build"]
        self.assertIn("git merge-base --is-ancestor", j)
        self.assertIn("origin/main", j)
        self.assertLess(j.index("Tagged commit must be on main"), j.index("python -m build"))

    def test_ci_runs_clean_hub_install_smoke_test_and_hostile_e2e(self):
        j = jobs(text("ci.yml"))
        self.assertIn('pip install --quiet "./cli[hub]"', j["cli"])
        self.assertIn("smoke_device_login.py", j["cli"])
        self.assertIn("node tests/e2e-hostile.mjs", j["site"])
