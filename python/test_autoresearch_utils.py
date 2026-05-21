import tempfile
import tomllib
import unittest
from pathlib import Path

from autoresearch_utils import claim_status_counts, read_jsonl, summarize_run, verify_claim_support, write_jsonl


class AutoresearchUtilsTests(unittest.TestCase):
    def test_jsonl_roundtrip(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "events.jsonl"
            rows = [{"type": "objective.validated"}, {"type": "runtime.turn_completed"}]
            write_jsonl(path, rows)
            self.assertEqual(read_jsonl(path), rows)

    def test_claim_counts_include_zero_statuses(self):
        counts = claim_status_counts([{"status": "supported"}, {"status": "unknown"}])
        self.assertEqual(counts["supported"], 1)
        self.assertEqual(counts["not_tested"], 0)

    def test_verify_claim_support_flags_missing_evidence(self):
        claims = [{"claim_id": "claim_1", "status": "supported", "evidence_ids": ["missing"]}]
        self.assertEqual(verify_claim_support(claims, []), ["claim_1"])

    def test_summarize_run_preserves_unknowns(self):
        summary = summarize_run(
            {"run_id": "run_1", "status": "completed", "runtime": {"kind": "dry_run"}},
            [{"status": "not_tested"}],
            {"label": "needs_review"},
        )
        self.assertEqual(summary["unknown_claims"], 1)

    def test_python_package_metadata_exists(self):
        pyproject = Path(__file__).parent / "pyproject.toml"
        metadata = tomllib.loads(pyproject.read_text(encoding="utf8"))
        self.assertEqual(metadata["project"]["name"], "autoresearch-utils")
        self.assertEqual(metadata["project"]["version"], "0.1.0")
        self.assertEqual(metadata["tool"]["setuptools"]["packages"]["find"]["include"], ["autoresearch_utils*"])


if __name__ == "__main__":
    unittest.main()
