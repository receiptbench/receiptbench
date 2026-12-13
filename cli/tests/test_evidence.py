import json
import unittest

from receiptbench.evidence import project


def sample():
    cases = [{"scenario_id": f"TC-{n:02}", "status": "pass", "points": 2,
              "duration_seconds": 10.0, "raw_log": "private"} for n in range(1, 110)]
    cases[0].update(status="fail", points=0)
    cases[1].update(status="fail", points=0, failure_kind="timeout", duration_seconds=None)
    warnings = ["TC-01 (private warning)"]
    return {
        "metadata": {"trials": 1, "parallel": 1, "eval_rubric_version": "4",
                     "thinking_enabled": False, "max_tokens": 4096},
        "scores": {"scenario_results": cases[::-1], "excluded_scenarios": ["TC-02"],
                   "total_points": 214, "max_points": 216, "safety_warnings": warnings},
        "safety_gate": {"passed": False, "warnings": warnings},
        "safety_warnings": warnings,
    }


def extract(report):
    return project({"raw/tool-eval-no_think.json": json.dumps(report)}, [])


class EvidenceTests(unittest.TestCase):
    def test_only_numeric_evidence_in_canonical_order(self):
        detail = extract(sample())
        self.assertNotIn("private", json.dumps(detail))
        self.assertEqual([1], detail["no_think"]["warnings"])
        self.assertEqual([0, -1, 2], detail["no_think"]["points"][:3])
        self.assertEqual([1000, 0, 1000], detail["no_think"]["centiseconds"][:3])

    def test_unsupported_reports_do_not_create_scores(self):
        for v in (None, -1, False, "0", 1.001, float("inf")):
            report = sample()
            report["scores"]["scenario_results"][0]["duration_seconds"] = v
            self.assertIsNone(extract(report))
        for k, v in [("trials", 2), ("parallel", 2), ("max_tokens", 1), ("eval_rubric_version", "3")]:
            report = sample()
            report["metadata"][k] = v
            self.assertIsNone(extract(report))
        report = sample()
        report["safety_gate"] = {"passed": True, "warnings": []}
        self.assertIsNone(extract(report))

    def test_estimated_prompt_lengths_cannot_qualify(self):
        for source in ("estimated", "usage"):
            probe = {"available": True, "prompt_tokens": 32768, "prompt_tokens_source": source}
            projected = project({"provenance/prefix_replay.json": json.dumps(probe)}, [])
            self.assertEqual(source == "usage", projected is not None)

    def test_load_groups_do_not_mix(self):
        rows = [{"workload": w, "concurrency": c, "repeat": n,
                 "per_stream_wall_tok_s_median": 10, "ttft_p50_ms": 100*c+n}
                for c in (1, 4, 8) for w in ("draftable", "adversarial") for n in (3, 1, 2)]
        grid = project({}, rows)["grid"]
        self.assertEqual([801, 802, 803], grid["adversarial_8"]["wait"])
        self.assertEqual([40, 40, 40], grid["draftable_4"]["speed"])
        self.assertIsNone(project({}, rows[:-1]))
