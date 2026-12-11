"""Exercise the 0.4 negotiation with the pinned hub and a real loopback v3 server."""

import json
import subprocess
import sys
import tempfile
import unittest
import urllib.error
import urllib.request
from pathlib import Path

from test_hub_project import SKILL, base_environment, git_program, locate_hub, node_program
from test_hub_run import LocalServer


ROOT = Path(__file__).resolve().parents[1]
FORMATS = ["corthex-hub/0.2", "corthex-hub/0.3", "corthex-hub/0.4"]
NAME = "library-current"


class CurrentSnapshotReceiver(unittest.TestCase):
    def test_contract_receipts_match_the_pin_byte_for_byte(self):
        for name in ("legacy-0.2.json", "legacy-0.3.json", "current-0.4.json"):
            with self.subTest(receipt=name):
                self.assertEqual((ROOT / "server/test/fixtures/hub04" / name).read_bytes(),
                                 (locate_hub() / "tests/fixtures/hub04" / name).read_bytes())

    def test_new_project_needs_first_and_the_authenticated_formats(self):
        node = node_program(self, "0.4 receiver")
        with tempfile.TemporaryDirectory(prefix="nexus-current-layout-") as folder:
            base = Path(folder)
            home, repo = base / "home", base / NAME
            home.mkdir()
            repo.mkdir()
            env = base_environment(home)
            author = dict(env, GIT_AUTHOR_NAME="Fixture author", GIT_AUTHOR_EMAIL="fixture@example.com",
                          GIT_COMMITTER_NAME="Fixture author", GIT_COMMITTER_EMAIL="fixture@example.com")

            def git(*words):
                return subprocess.run([git_program(), *words], cwd=repo, env=author, check=True,
                                      capture_output=True, text=True, timeout=30).stdout.strip()

            def write(path, data):
                target = repo / path
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text(data, encoding="utf8")

            write(".corthex/project.json", json.dumps({
                "name": NAME, "title": "Library service", "stages": {
                    "brief": {"source": "docs/brief/brief.md"},
                    "wireframe": {"source": "docs/screens/sitemap.yaml", "screens": "docs/screens/"},
                    "integration": {"source": "docs/integration/integration.md"},
                },
            }))
            write("docs/brief/brief.md", "# Library service\n")
            write("docs/screens/sitemap.yaml", "- id: SCR-001\n  name: Books\n  path: /books\n")
            write("docs/screens/wireframes.html", "<!doctype html><title>Books</title><p>Borrow a book</p>\n")
            write("docs/integration/integration.md", "# Integration\n\nSPEC-001 links API-001 and SCR-001.\n")
            git("init", "-q", "-b", "main")
            git("add", ".")
            git("commit", "--no-verify", "-q", "-m", "Current layout")
            commit = git("rev-parse", "HEAD")
            git("remote", "add", "origin", "https://example.invalid/library.git")
            git("update-ref", "refs/remotes/origin/main", commit)
            git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main")
            server = LocalServer(node, base)
            try:
                held = server.url + "/api/snapshots/" + NAME + "/held"
                status, issued = server.owner("POST", "/api/credentials", {"name": "fixture agent"})
                self.assertEqual(status, 201)
                env.update(CORTHEX_NEXUS_URL=server.url, CORTHEX_NEXUS_PUSH=NAME,
                           CORTHEX_NEXUS_CLIENT_ID=issued["credential"]["id"],
                           CORTHEX_NEXUS_CLIENT_SECRET=issued["secret"])
                headers = {"Nexus-Agent-Client-Id": env["CORTHEX_NEXUS_CLIENT_ID"],
                           "Nexus-Agent-Client-Secret": env["CORTHEX_NEXUS_CLIENT_SECRET"]}

                def read_held(authenticated=True):
                    request = urllib.request.Request(held, headers=headers if authenticated else {})
                    try:
                        with server.opener.open(request, timeout=30) as response:
                            return response.status, json.load(response)
                    except urllib.error.HTTPError as error:
                        return error.code, json.load(error)

                def push(*words):
                    result = subprocess.run([sys.executable, str(locate_hub() / SKILL / "scripts/hub.py"),
                                             "--home", str(home), "push", *words, "--json"],
                                            cwd=repo, env=env, capture_output=True, text=True, timeout=90)
                    return result.returncode, json.loads(result.stdout.strip().splitlines()[-1])

                status, body = read_held(False)
                self.assertEqual(status, 401)
                self.assertNotIn("formats", body)
                status, body = read_held()
                self.assertEqual((status, body["code"], body["formats"]), (404, "project_not_found", FORMATS))
                code, refused = push(NAME)
                self.assertEqual((code, refused["failure"]), (1, "first push needs --first"))
                self.assertEqual(read_held()[0], 404)
                code, sent = push(NAME, "--first")
                self.assertEqual(code, 0)
                self.assertEqual((sent["answer"]["created"], sent["answer"]["failures"]), (True, []))
                self.assertEqual(read_held(), (200, {
                    "project": NAME, "default_commit": commit, "revision": 1,
                    "format": FORMATS[-1], "formats": FORMATS,
                }))
                code, already = push("--job")
                self.assertEqual(code, 0)
                self.assertEqual(already["answer"], {"sent": False, "why": "already-held"})
                status, project = server.owner("GET", "/api/projects/" + NAME)
                self.assertEqual(status, 200)
                self.assertEqual(len(project["stages"]), 14)
                stages = {row["stage"]: row for row in project["stages"]}
                for key in ("brief", "integration", "wireframe"):
                    self.assertNotEqual(stages[key]["state"], "passed")
                self.assertEqual(stages["wireframe"]["screen_source"]["source"], "docs/screens/")
            finally:
                server.close()


if __name__ == "__main__":
    unittest.main()
