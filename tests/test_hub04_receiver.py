"""Exercise the 0.4 negotiation with the pinned hub and a real loopback v3 server."""

import json
import sqlite3
import subprocess
import sys
import tempfile
import unittest
import urllib.error
import urllib.request
from contextlib import closing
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
        for sitemap_source in ("docs/navigation/sitemap.yaml", "docs/screens/sitemap.yaml"):
            with self.subTest(sitemap_source=sitemap_source):
                self.check_current_layout(sitemap_source)

    def check_current_layout(self, sitemap_source):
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
                "name": NAME, "title": "Library service", "ids": {"internal_api": "IAPI", "job": "JOB"}, "stages": {
                    "api": {"source": "api/contracts/"},
                    "brief": {"source": "docs/brief/brief.md"},
                    "wireframe": {"source": sitemap_source, "screens": "docs/screens/"},
                    "integration": {"source": "docs/integration/integration.md"},
                },
            }))
            write("docs/brief/brief.md", "# Library service\n")
            write("docs/user-flow/FL-001.md", "# FL-001 Borrow a book\n\n```mermaid\nflowchart LR\n A[Start] --> B[Borrow]\n```\n")
            write("docs/user-flow/map.md", "# Flow map\n\n```mermaid\nflowchart LR\n A[Entry] --> B[FL-001 Borrow a book]\n```\n")
            for name, title in (("borrow", "Borrow a book"), ("return", "Return a book")):
                write(f"docs/service-flow/{name}.md", f"# {title}\n\nServes: FL-001, REQ-001\n\n"
                      "```mermaid\nflowchart LR\n subgraph staff[Staff]\n A[Check eligibility]\n end\n"
                      " subgraph system[System]\n B[Record result]\n end\n A -->|Result| B\n```\n")
            write("docs/spec/spec.md", "| ID | Behaviour | From | API |\n| --- | --- | --- | --- |\n"
                  "| SPEC-001 | Borrow a book | REQ-001, FL-001 | pending: loan checkout |\n"
                  "| SPEC-101 | Place order | REQ-001 | calls: API-101 |\n"
                  "| SPEC-102 | Save audit record | REQ-001 | runs-in: API-101 |\n"
                  "| SPEC-201 | Reserve stock | REQ-001 | calls: IAPI-201 |\n"
                  "| SPEC-301 | Send receipt | REQ-001 | job: JOB-301 |\n"
                  "\n## Final cases\n\n| SPEC | Case | API | Status code | Test |\n| --- | --- | --- | --- | --- |\n"
                  "| SPEC-001 | issued | API-001#201 | 201 | TC-001 |\n"
                  "| SPEC-001 | denied | API-001#409 | 409 | TC-002 |\n")
            write(sitemap_source, "- id: SCR-001\n  name: Books\n  path: /books\n")
            write("api/contracts/public.yaml", "openapi: 3.1.0\npaths:\n  /orders:\n    post:\n"
                  "      x-corthex: {id: API-101, spec: SPEC-101, status: Draft}\n")
            write("api/contracts/stock.internal.yaml", "openapi: 3.1.0\npaths:\n  /reserve:\n    put:\n"
                  "      x-corthex: {id: IAPI-201, spec: SPEC-201, caller: order-service,"
                  " provider: stock-service, startedBy: API-101, status: Reviewed}\n")
            write("api/contracts/jobs.md", "| ID | Name | SPEC | Started by | Status |\n"
                  "| --- | --- | --- | --- | --- |\n| JOB-301 | Send receipt | SPEC-301 | API-101 | active |\n")
            write("docs/screens/SCR-001.md", "# SCR-001 Books\n\n| State | Description | From responses |\n"
                  "| --- | --- | --- |\n| SCR-001#normal | Show books | API-001#200 |\n")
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
                self.assertEqual(len(project["stages"]), 15)
                stages = {row["stage"]: row for row in project["stages"]}
                for key in ("brief", "service-flow", "integration", "wireframe"):
                    self.assertNotEqual(stages[key]["state"], "passed")
                self.assertEqual(stages["wireframe"]["screen_source"]["source"], "docs/screens/")
                self.assertEqual([d["name"] for d in stages["user-flow"]["diagrams"]], ["Flow map", "FL-001 Borrow a book"])
                self.assertEqual([d["name"] for d in stages["service-flow"]["diagrams"]], ["Borrow a book", "Return a book"])
                self.assertEqual(len(stages["functional-spec"]["diagrams"]), 1)
                spec = stages["functional-spec"]["diagrams"][0]["id"]
                status, details = server.owner("GET", f"/api/projects/{NAME}/diagrams/{spec}")
                self.assertEqual(status, 200)
                self.assertEqual([(item["trace_id"], item["name"]) for item in details["elements"]],
                                 [("SPEC-001", "Borrow a book"), ("SPEC-101", "Place order"),
                                  ("SPEC-102", "Save audit record"), ("SPEC-201", "Reserve stock"),
                                  ("SPEC-301", "Send receipt")])
                self.assertIn("TC-002", [link["id"] for link in details["elements"][0]["detail"]["links"]])
                self.check_server_contracts(server, stages["api"])
                # The same SCR is held by the sitemap and Markdown definition.
                # The final hub supplies distinct source paths without a diagram ID.
                wire = {d["kind"]: d["id"] for d in stages["wireframe"]["diagrams"]}
                for source, kind in ((sitemap_source, "sitemap"),
                                     ("docs/screens/SCR-001.md", "screen_states")):
                    result = subprocess.run([sys.executable, str(locate_hub() / SKILL / "scripts/hub.py"),
                                             "--home", str(home), "propose", NAME, "--stage", "wireframe",
                                             "--item", "SCR-001", "--source-file", str(repo / source),
                                             "--reason", "Review source", "--change", "Keep source",
                                             "--session", "fixture-review", "--json"],
                                            cwd=repo, env=env, capture_output=True, text=True, timeout=90)
                    self.assertEqual(result.returncode, 0, result.stderr or result.stdout)
                    output = json.loads(result.stdout.strip().splitlines()[-1])
                    self.assertEqual(output["answer"]["diagram"], wire[kind])
                    self.assertEqual(output["answer"]["changes"], [])
            finally:
                server.close()

    def check_server_contracts(self, server, stage):
        # Read the stored wire documents to check the ID map and trace warnings
        # that the receiver accepted. The owner API below checks the visible rows.
        database_uri = (server.data / "nexus-v3.sqlite").resolve().as_uri() + "?mode=ro"
        with closing(sqlite3.connect(database_uri, uri=True)) as database:
            rows = database.execute("""SELECT f.path, b.body FROM project_spaces p
                JOIN snapshots s ON s.project_id = p.id AND s.commit_sha = p.held_commit
                JOIN snapshot_files f ON f.snapshot_id = s.id
                JOIN document_blobs b ON b.sha256 = f.blob_sha256
                WHERE p.name = ? AND f.path IN ('/snapshot', '/snapshot/0.4', '/items/api')""", (NAME,)).fetchall()
        documents = {path: json.loads(body) for path, body in rows}
        snapshot = documents.get("/snapshot/0.4") or documents["/snapshot"]
        api_stage = snapshot["stages"]["api"]
        self.assertEqual((api_stage["state"], api_stage["source_state"]), ("unknown", "found"))
        self.assertEqual((snapshot["ids"]["IAPI"], snapshot["ids"]["JOB"]), ("internal_api", "job"))
        warnings = [row for row in snapshot["checks"] if row["rule"] == "spec-api-mismatch"]
        self.assertEqual(len(warnings), 1)
        self.assertEqual(warnings[0]["refs"], ["API-101", "SPEC-102"])
        self.assertEqual(warnings[0]["args"]["reason"], "missing-api")
        items = documents["/items/api"]
        self.assertEqual([(row["id"], row["kind"]) for row in items],
                         [("API-101", "api"), ("IAPI-201", "internal_api"), ("JOB-301", "job")])
        [table] = [row for row in stage["diagrams"] if row["kind"] == "item_table"]
        status, diagram = server.owner("GET", f"/api/projects/{NAME}/diagrams/{table['id']}")
        self.assertEqual(status, 200)
        self.assertEqual([row["trace_id"] for row in diagram["elements"]], ["API-101", "IAPI-201", "JOB-301"])
        for row, title, state, spec in zip(diagram["elements"][1:], ("PUT /reserve", "Send receipt"),
                                            ("Reviewed", "active"), ("SPEC-201", "SPEC-301")):
            self.assertEqual(row["name"], title)
            self.assertIsNone(row["status"])
            self.assertEqual(row["detail"]["status"], state)
            self.assertEqual({link["id"] for link in row["detail"]["links"]}, {spec, "API-101"})


if __name__ == "__main__":
    unittest.main()
