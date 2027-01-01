import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import cli_lock


class CliLockTests(unittest.TestCase):
    def setUp(self):
        self.lock = cli_lock.read_lock()
        self.info = dict(version=self.lock["version"], protocol=cli_lock.PROTOCOL,
                         capabilities=sorted(cli_lock.REQUIRED))

    def test_repository_versions(self):
        cli_lock.check_versions()
        cli_lock.verify_info(self.info, self.lock)
        with self.assertRaises(ValueError):
            cli_lock.check_versions("v99.99.99")

    def test_rejects_floating_revisions(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "lock.json"
            with patch.object(cli_lock, "LOCK", path):
                for rev in ["main", "v0.3.1", "a" * 7, "z" * 40]:
                    path.write_text(json.dumps(dict(self.lock, revision=rev)), encoding="utf-8")
                    with self.assertRaises(ValueError):
                        cli_lock.read_lock()

    def test_rejects_mismatched_binaries(self):
        for change in [dict(protocol=0), dict(version="0.0.0"),
                       dict(capabilities=list(cli_lock.REQUIRED - {"docs"}))]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                cli_lock.verify_info(dict(self.info, **change), self.lock)


if __name__ == "__main__":
    unittest.main()
