# wow-completionist-data :: tests/test_pull_backend.py
# Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
"""tools/pull_backend.py folds server submissions into contributions/ the way an issue submission is folded."""
import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tools"))
import contrib  # noqa: E402
import pull_backend  # noqa: E402


class PullBackend(unittest.TestCase):
    def test_merge(self):
        with tempfile.TemporaryDirectory() as tmp:
            keep = contrib.BASE, contrib.RAW
            contrib.BASE, contrib.RAW = tmp, os.path.join(tmp, "raw")
            try:
                rows = [
                    {"contributor": "a" * 64, "flavor": "forever", "body": "forever||A:754|1412,47.4,62.6,3", "trusted": True},
                    {"contributor": "a" * 64, "flavor": "era", "body": "era||A:5|1431,18.0,56.0,3", "trusted": True},
                ]
                self.assertEqual(pull_backend.merge(rows, out=lambda *_: None), 1)
                with open(os.path.join(tmp, "areas", "forever.json"), encoding="utf-8") as f:
                    area = json.load(f)["areas"]["A:754"][0]
                self.assertEqual((area["map"], area["confidence"]), (1412, "trusted"))
                self.assertTrue(os.path.exists(os.path.join(tmp, "areas", "era.json")), "both games kept")
            finally:
                contrib.BASE, contrib.RAW = keep


if __name__ == "__main__":
    unittest.main()
