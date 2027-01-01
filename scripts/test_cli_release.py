import unittest
from unittest.mock import patch

import cli_release
from cli_lock import REQUIRED


class ReleaseTests(unittest.TestCase):
    def test_semver_ordering_and_stable_only(self):
        self.assertFalse(cli_release.newer("v0.2.0", "0.3.2"))
        self.assertFalse(cli_release.newer("v0.3.2", "0.3.2"))
        self.assertTrue(cli_release.newer("v0.3.10", "0.3.9"))
        self.assertTrue(cli_release.newer("v0.3.2", "0.3.2-rc1"))
        with self.assertRaises(ValueError):
            cli_release.newer("v0.4.0-preview", "0.3.2")

    def test_tag_protocol_and_capabilities(self):
        sha = "a" * 40
        info = dict(version="0.3.2", protocol=1, revision=sha, capabilities=list(REQUIRED))
        lock = cli_release.validate("v0.3.2", info, sha)
        self.assertEqual(set(lock), {"revision", "version", "protocol"})
        for change in [dict(revision="b" * 40), dict(version="0.3.1"),
                       dict(protocol=2), dict(capabilities=["acp"])]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                cli_release.validate("v0.3.2", dict(info, **change), sha)

    def test_reject_unpublished_revision(self):
        with patch("sys.argv", ["cli_release.py"]), patch.object(cli_release, "get_release", return_value={}):
            with self.assertRaises(ValueError):
                cli_release.main()
