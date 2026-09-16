import json
import tempfile
import unittest
from pathlib import Path

from scripts.export_openapi import SNAPSHOT, json_bytes, offline_app


class OpenApiSnapshotTest(unittest.TestCase):
    def test_public_contract_matches_snapshot_except_release_version(self) -> None:
        expected_bytes = SNAPSHOT.read_bytes()
        expected = json.loads(expected_bytes)
        with tempfile.TemporaryDirectory() as directory:
            actual = offline_app(Path(directory)).openapi()
        actual["info"]["version"] = expected["info"]["version"]
        self.assertEqual(json_bytes(actual), expected_bytes)
