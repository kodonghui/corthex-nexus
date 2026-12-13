"""TASK-449: the pinned hub's eight commands against a local v3 server (SPEC-014; API-242, API-243, API-245, API-250,
API-252, API-255, API-258, API-259).

Each test builds this checkout's files into a repository in a temporary folder, as tests/test_hub_project.py does,
and starts the v3 server of server/src with tests/hub_run_server.mjs: a new store in a throwaway data folder, every
operation of server/src/routes.js on a free port of 127.0.0.1, and a gate whose key pair is made at run time. The
owner's sign-in is a stand-in for that gate, as the server's own tests make one. The test issues an agent credential
through API-280 with it, and gives the hub the server's address, the credential and a session through the
environment, as the hub reads them with no profile (CORTHEX_NEXUS_URL, CORTHEX_NEXUS_CLIENT_ID,
CORTHEX_NEXUS_CLIENT_SECRET, CORTHEX_NEXUS_PUSH and CORTHEX_NEXUS_SESSION). The hub is the clean checkout of
hub-ref.json that CORTHEX_HUB_CHECKOUT names; nothing is fetched and nothing beyond the loopback port is contacted.

- Each of push, todo, claim, comment, decide, reflect, status and record exits 0 with the outcome done, no problem,
  no failure and no remark, and nothing waits in its outbox: the hub's own code read the server's answer. The owner
  makes the entries the agent commands act on through the owner operations, as the owner's screens send them: a reply
  in the agent's thread (API-268), a direct edit (API-272) and a confirmation (API-275).
- status contacts no server: it writes the stage record in the repository, and the push job's next push carries the
  record, with its NEXUS checkpoint ID, to the server in its snapshot (API-242).
- The server's answers that refuse by design are read too: todo before the first push reads the missing space as an
  empty to-do; push without --first sends nothing and asks for the user's yes; a claim or a write on an entry another
  session holds is refused with the server's Problem, exit 1, and its write is not kept to send again; the push job
  sends the commit of a first push again in corthex-hub/0.3 once, and then nothing, since the server holds it.
- A synthetic feature-cycle project keeps all requirement rows and the other picture drawings, while the hub
  excludes the missing-spec warning only for its planned feature. A read-only store query compares the checks of
  both revisions and verifies that the server kept the feature-cycle revision's checks as received.
- Each command calls the operations it names, in order, and no log line of the server holds the credential's secret
  or its digest, the owner's sign-in or the data folder (rule 5).
"""

import hashlib
import json
import re
import secrets
import sqlite3
import subprocess
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from contextlib import closing
from pathlib import Path

from test_hub_project import HubCheckoutCase, base_environment, node_program
from test_hub_compatibility import LoopbackServer
import test_api as contract

ROOT = Path(__file__).resolve().parents[1]
HARNESS = ROOT / "tests" / "hub_run_server.mjs"
PROJECT = "corthex-nexus"
# Pull request links in the project's repository. The server reads only their form; nothing opens them.
PULL = "https://github.com/kodonghui/corthex-nexus/pull/%d"
# The stage page of a checkpoint in the address form of SCR-145, on a placeholder host. The hub needs an https link
# for the TASK-449 explicit-link check; the local server has no https address.
WHERE = "https://nexus.example.com/p/%s/nexus/domain" % PROJECT
# The 32 characters of the contract's IDs, for a request key of the owner's writes.
ID_ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz"
# The operations each command calls, as the server's log names them; status calls none. A push that sends nothing
# reads the held commit only. The shared map also names propose for test_hub_source_path.py.
CALLS = {
    "push": ["getHeldCommit", "pushSnapshot"],
    "propose": ["makeProposal"],
    "push sending nothing": ["getHeldCommit"],
    "todo": ["getAgentTodo"],
    "claim": ["claimEntry"],
    "comment": ["leaveComment"],
    "decide": ["recordDecision"],
    "reflect": ["reportEdit"],
    "record": ["reportCheckpoint"],
    "status": [],
}
QUESTION = "Does a revoked credential keep its name?"
DECISION = "Kept in the ERD."


def calls(*commands):
    return [action for command in commands for action in CALLS[command]]


class LocalServer:
    """The v3 server of tests/hub_run_server.mjs in a data folder of its own, until close()."""

    def __init__(self, node, base):
        self.data = base / "server-data"
        self.data.mkdir()
        self.log = base / "server.log"
        self.errors = (base / "server.err").open("w", encoding="utf8")
        self.process = subprocess.Popen([node, str(HARNESS), str(self.data), str(self.log)], stdin=subprocess.PIPE,
                                        stdout=subprocess.PIPE, stderr=self.errors, text=True, encoding="utf8")
        first = []
        reader = threading.Thread(target=lambda: first.append(self.process.stdout.readline()), daemon=True)
        reader.start()
        reader.join(60)
        try:
            started = json.loads(first[0])
            self.url, self.owner_sign_in = started["url"], started["owner"]
        except (IndexError, ValueError, KeyError, TypeError):
            self.close()
            raise AssertionError("the server did not start: " + (base / "server.err").read_text(encoding="utf8")[-600:])
        # The loopback address goes straight to the server, whatever proxy the environment names.
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def close(self):
        """Stops the server, which closes the store and the log, and returns the log's lines."""
        if self.process.poll() is None:
            self.process.stdin.close()
            try:
                self.process.wait(timeout=30)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait(timeout=30)
        self.process.stdout.close()
        self.errors.close()
        return self.log.read_text(encoding="utf8").splitlines() if self.log.exists() else []

    def owner(self, method, path, body=None):
        """An owner request with the stand-in sign-in: (status, JSON body). A write carries a new request key."""
        headers = {"Accept": "application/json", "Cf-Access-Jwt-Assertion": self.owner_sign_in}
        data = None
        if method != "GET":
            headers["Idempotency-Key"] = '"nw_%s"' % "".join(secrets.choice(ID_ALPHABET) for _ in range(12))
        if body is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(body).encode("utf8")
        request = urllib.request.Request(self.url + path, data=data, method=method, headers=headers)
        try:
            with self.opener.open(request, timeout=30) as answer:
                return answer.status, json.loads(answer.read())
        except urllib.error.HTTPError as refused:
            return refused.code, json.loads(refused.read())


class HubRunFixture(HubCheckoutCase):
    use_legacy_layout = True

    def setUp(self):
        self.node = node_program(self, "the hub run")
        super().setUp()
        self.run_git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main")
        self.server = LocalServer(self.node, self.base)
        self.log_lines = None
        self.addCleanup(self.stop_server)
        status, issued = self.server.owner("POST", "/api/credentials", {"name": "hub-run"})
        self.assertEqual(status, 201, issued)
        self.credential, self.secret = issued["credential"]["id"], issued["secret"]
        self.outputs = []
        self.session = self.agent_environment("hub-run-a")
        self.other = self.agent_environment("hub-run-b")

    def stop_server(self):
        if self.log_lines is None:
            self.log_lines = self.server.close()
        return self.log_lines

    def agent_environment(self, label):
        """The hub's environment with no profile, for one agent session with a device home of its own."""
        home = Path(tempfile.mkdtemp(prefix="agent-home-", dir=str(self.base)))
        return dict(base_environment(home), CORTHEX_NEXUS_URL=self.server.url, CORTHEX_NEXUS_PUSH=PROJECT,
                    CORTHEX_NEXUS_CLIENT_ID=self.credential, CORTHEX_NEXUS_CLIENT_SECRET=self.secret,
                    CORTHEX_NEXUS_SESSION="%s-%s" % (label, secrets.token_hex(6)))

    # How the hub runs: a session's command, and the push job's own lines.

    def command(self, env, name, *words):
        """Runs one hub command with --json: (exit code, its outcome row)."""
        result = self.hub(env, name, *words, "--json")
        self.outputs += [result.stdout, result.stderr]
        rows = result.stdout.strip().splitlines()
        self.assertTrue(rows, "%s: exit %d and no result line: %s" % (name, result.returncode, result.stderr[-600:]))
        row = json.loads(rows[-1])
        self.assertEqual((row["command"], row["project"]), (name, PROJECT), row)
        self.row = row
        return result.returncode, row

    def read(self, env, name, *words):
        """A command whose answer the hub read without error: its answer."""
        code, row = self.command(env, name, *words)
        self.assertEqual((code, row["outcome"], row["problem"], row["failure"], row["remarks"]),
                         (0, "done", None, None, []), row)
        self.assertEqual(row["outbox"]["waiting"], 0, row)
        return row["answer"]

    def refused(self, env, name, *words):
        """A command the server refused by design: exit 1 and the server's Problem."""
        code, row = self.command(env, name, *words)
        self.assertEqual((code, row["outcome"], row["answer"], row["failure"]), (1, "refused", None, None), row)
        self.assertEqual(row["outbox"]["waiting"], 0, "a refused write is not kept to send again")
        return row["problem"]

    def push_job(self):
        code, row, home = self.run_push_step({"CORTHEX_NEXUS_URL": self.server.url,
                                              "CORTHEX_NEXUS_CLIENT_ID": self.credential,
                                              "CORTHEX_NEXUS_CLIENT_SECRET": self.secret})
        self.outputs.append(self.push_output)
        self.assertEqual((code, row["command"], row["project"], row["outcome"], row["problem"], row["failure"],
                          row["remarks"]), (0, "push", PROJECT, "done", None, None, []), row)
        return row["answer"], home

    def commit_and_publish(self, message):
        """Commits the repository's changes to its default branch, as a merge to main does."""
        self.run_git("add", "-A")
        self.run_git("commit", "--no-verify", "-q", "-m", message)
        commit = self.run_git("rev-parse", "HEAD")
        self.run_git("update-ref", "refs/remotes/origin/main", commit)
        return commit

    def migrate_fixture_layout(self):
        """Migrate the disposable test repository, not the product's stage records."""
        mapping = {
            "01-domain": "domain", "02-prd": "requirements", "03-user-flow": "user-flow",
            "04-functional-spec": "functional-spec", "05-erd": "erd", "06-api": "api",
            "07-sitemap": "wireframe", "08-screen-states": "wireframe", "09-mockup": "mockup",
            "10-wbs": "wbs", "11-development": "development", "12-qa": "qa",
            "13-presentation": "presentation",
        }
        settings_path = self.project / ".corthex" / "project.json"
        settings = json.loads(settings_path.read_text(encoding="utf8"))
        old = settings["stages"]
        current = {mapping[key]: value for key, value in old.items() if key != "08-screen-states"}
        current["wireframe"]["screens"] = old["08-screen-states"]["source"]
        settings["stages"] = current
        settings_path.write_text(json.dumps(settings), encoding="utf8")
        record_path = self.project / ".corthex" / "stages" / "nexus.json"
        records = json.loads(record_path.read_text(encoding="utf8"))
        migrated = {}
        for key, record in records["stages"].items():
            record["checkpoints"] = [dict(checkpoint, legacy=key) for checkpoint in record["checkpoints"]]
            if key == "08-screen-states":
                prior = migrated["wireframe"]
                record["checkpoints"] = prior["checkpoints"] + record["checkpoints"]
                if prior["state"] != "done" or record["state"] != "done":
                    record["state"] = "in_progress"
            migrated[mapping[key]] = record
        records["stages"] = migrated
        record_path.write_text(json.dumps(records), encoding="utf8")
        self.commit = self.commit_and_publish("Migrate only the test fixture's stage layout")

    # The owner's side, through the owner operations.

    def drawings(self, *stages):
        """The diagram and its drawing shown for each stage of the nexus part, from one project read."""
        status, project = self.server.owner("GET", "/api/projects/%s" % PROJECT)
        self.assertEqual(status, 200, project)
        found = []
        for stage in stages:
            diagrams = [d for s in project["stages"] if s["stage"] == stage.split("-", 1)[1].replace("prd", "requirements").replace("sitemap", "wireframe").replace("screen-states", "wireframe")
                        for d in s["diagrams"] if not d["removed"]
                        and (s["part"] == "nexus" or d["kind"] == "mockup")]
            self.assertEqual(len(diagrams), 1, diagrams)
            status, diagram = self.server.owner("GET", "/api/projects/%s/diagrams/%s" % (PROJECT, diagrams[0]["id"]))
            self.assertEqual(status, 200, diagram)
            found.append((diagram["id"], diagram["drawing"]["id"]))
        return found

    def owner_reply(self, thread):
        """The owner replies in the thread, which then waits on the agent."""
        status, reply = self.server.owner("POST", "/api/projects/%s/threads/%s/comments" % (PROJECT, thread),
                                          {"text": "Yes: a revoked credential keeps its name."})
        self.assertEqual((status, reply["thread"]["waits_on"]), (201, "agent"), reply)

    def owner_edit_and_confirmation(self):
        """The owner renames an element of the ERD and confirms the DDD board. Returns the reflection's and the
        confirmation's entries."""
        (erd, erd_drawing), (board, board_drawing) = self.drawings("05-erd", "01-domain")
        status, edit = self.server.owner("POST", "/api/projects/%s/diagrams/%s/direct-edits" % (PROJECT, erd),
                                         {"drawing": erd_drawing, "op": "rename", "element": "TBL-146",
                                          "name": "agent_keys"})
        self.assertEqual(status, 201, edit)
        status, confirmed = self.server.owner("POST", "/api/projects/%s/diagrams/%s/confirmation" % (PROJECT, board),
                                              {"drawing": board_drawing})
        self.assertEqual(status, 201, confirmed)
        return edit["change_set"]["reflection"], confirmed["confirmation"]["id"]

    def first_push_and_comment(self):
        pushed = self.read(self.session, "push", PROJECT, "--first")
        self.assertEqual((pushed["revision"], pushed["commit"], pushed["created"], pushed["failures"],
                          pushed["refused"]), (1, self.commit, True, [], []), pushed)
        self.assertGreater(pushed["diagrams"]["drawn"], 0, pushed)
        thread = self.read(self.session, "comment", PROJECT, "--part", "nexus", "--stage", "05-erd", "--item",
                           "TBL-146", "--text", QUESTION, "--asks", "answer")
        self.assertRegex(thread["id"], r"^nc_")
        self.assertEqual((thread["stage"], thread["element"], thread["waits_on"], thread["entries"][0]["author"]),
                         ("erd", "TBL-146", "owner", "agent"), thread)
        return thread["id"]

    def assert_private_log(self, *extra):
        """Check protected values in the server log and the credential secret in hub output."""
        lines = [json.loads(line) for line in self.stop_server()]
        text = "\n".join(self.log_lines + [value for line in lines for value in map(str, line.values())])
        digest = hashlib.sha256(self.secret.encode("ascii")).hexdigest()
        data = str(self.server.data)
        protected = (self.secret, digest, self.server.owner_sign_in, data, data.replace("\\", "/"),
                     json.dumps(data)[1:-1], self.session["CORTHEX_NEXUS_SESSION"],
                     self.other["CORTHEX_NEXUS_SESSION"], PULL % 1, PULL % 2, QUESTION, DECISION,
                     "Yes: a revoked credential keeps its name.") + extra
        # Check raw JSON too: paths may have escaped backslashes. Never print a protected value on failure.
        for value in protected:
            self.assertFalse(value in text or json.dumps(value, ensure_ascii=False)[1:-1] in text,
                             "the server log holds protected test data; value withheld")
        for output in self.outputs:
            self.assertFalse(self.secret in output, "the hub shows the credential's secret; value withheld")

    def assert_calls_and_log(self, *commands):
        """Check the hub's ordered operations and rule-5 protected values."""
        lines = [json.loads(line) for line in self.stop_server()]
        self.assertEqual([line["action"] for line in lines if line["sender"] == "hub-run"], calls(*commands))
        self.assert_private_log()


class HubRunTest(HubRunFixture):
    def test_pinned_hub_reads_the_optional_resolved_decision_summary(self):
        thread = "nc_0123456789ab"
        link = PULL % 1
        answer = {
            "thread": {"id": thread, "state": "closed", "waits_on": None, "closed_by": "reflection",
                       "resolved": True, "last_at": "2026-11-23T01:00:00.000Z"},
            "entry": {"seq": 1, "author": "agent", "kind": "decision", "text": DECISION,
                      "link": link, "made_at": "2026-11-23T01:00:00.000Z"},
        }
        self.assertEqual(contract.validate(contract.load(), answer, {"$ref": "#/components/schemas/EntryAnswer"}), [])
        path = "/api/spaces/%s/comments/%s/decisions" % (PROJECT, thread)
        with LoopbackServer({("POST", path): (201, answer)}) as server:
            env = self.agent_environment("resolved-response")
            env["CORTHEX_NEXUS_URL"] = server.url
            decided = self.read(env, "decide", PROJECT, thread, "--link", link, "--text", DECISION)
        self.assertIs(decided["thread"]["resolved"], True)

    def test_pinned_hub_sends_a_commit_record_link_without_a_new_field(self):
        thread = self.first_push_and_comment()
        self.owner_reply(thread)
        link = "https://github.com/kodonghui/corthex-nexus/commit/" + self.commit
        decided = self.read(self.session, "decide", PROJECT, thread, "--link", link, "--text", DECISION)
        self.assertEqual((decided["entry"]["kind"], decided["entry"]["link"]), ("decision", link), decided)

    def test_each_command_gets_an_answer_the_hub_reads(self):
        first = self.commit
        thread = self.first_push_and_comment()
        self.owner_reply(thread)
        reflection, confirmation = self.owner_edit_and_confirmation()

        todo = self.read(self.session, "todo", PROJECT)
        self.assertEqual((todo["default_commit"], todo["session"]),
                         (first, self.session["CORTHEX_NEXUS_SESSION"]), todo)
        listed = {kind: [entry["id"] for entry in todo[kind]["entries"]]
                  for kind in ("comments", "reflections", "checkpoints")}
        self.assertEqual(listed, {"comments": [thread], "reflections": [reflection], "checkpoints": [confirmation]})
        # The hub keeps what the session read, and names what is new since its last read.
        self.assertEqual((self.row["read"], {kind: self.row["new"][kind] for kind in listed}), (True, listed), self.row)

        claim = self.read(self.session, "claim", PROJECT, thread)
        self.assertEqual((claim["entry"], claim["session"], claim["mine"]),
                         (thread, self.session["CORTHEX_NEXUS_SESSION"], True), claim)

        decided = self.read(self.session, "decide", PROJECT, thread, "--link", PULL % 1, "--text", DECISION)
        self.assertEqual((decided["thread"]["id"], decided["thread"]["waits_on"], decided["entry"]["kind"],
                          decided["entry"]["link"]), (thread, "owner", "decision", PULL % 1), decided)

        reflected = self.read(self.session, "reflect", PROJECT, reflection, "opened", "--pr", PULL % 2)
        self.assertEqual((reflected["edit"]["id"], reflected["edit"]["state"], reflected["edit"]["pull_request"],
                          reflected["edit"]["claim"]["mine"], reflected["changed"]),
                         (reflection, "in_review", PULL % 2, True, True), reflected)

        recorded = self.read(self.session, "record", PROJECT, confirmation, "opened", "--pr", PULL % 2)
        self.assertEqual((recorded["checkpoint"]["id"], recorded["checkpoint"]["record_state"],
                          recorded["checkpoint"]["pull_request"], recorded["changed"]),
                         (confirmation, "in_review", PULL % 2, True), recorded)

        # The new hub reads old layouts, but deliberately refuses writes until
        # that project's settings and records have migrated together.
        self.migrate_fixture_layout()
        # status writes the stage record in the repository; the next push carries it to the server.
        checkpoint = {"approved": "The DDD board confirmed on NEXUS", "by": "the maintainer", "nexus": confirmation,
                      "where": WHERE, "date": "2026-11-24"}
        status = self.read(self.session, "status", PROJECT, "domain", "--part", "nexus", "--repository",
                           "--state", "done", "--checkpoint", checkpoint["approved"], "--by", checkpoint["by"],
                           "--date", checkpoint["date"], "--nexus", confirmation, "--where", WHERE)
        self.assertEqual((status["stage"], status["from"], status["record"]["checkpoints"][-1]),
                         ("domain", "repository", checkpoint), status)
        stages = json.loads((self.project / ".corthex" / "stages" / "nexus.json").read_text(encoding="utf8"))
        self.assertEqual(stages["stages"]["domain"]["checkpoints"][-1], checkpoint)
        self.commit = self.commit_and_publish("Record the confirmation of the DDD board")

        answer, home = self.push_job()
        pushed = answer["pushed"]
        self.assertEqual((answer["sent"], pushed["revision"], pushed["commit"], pushed["replaced"], pushed["failures"],
                          pushed["refused"]), (True, 2, self.commit, first, [], []), answer)
        sent = json.loads((home / ".corthex" / "hub" / "snapshots" / ("%s.json" % PROJECT)).read_text(encoding="utf8"))
        self.assertEqual(sent["repos"]["."]["default"]["commit"], self.commit)
        self.assertEqual(sent["schema"], "corthex-hub/0.4")
        self.assertEqual(sent["stages"]["domain"]["parts"]["nexus"]["checkpoints"][-1]["nexus"], confirmation)

        self.assert_calls_and_log("push", "comment", "todo", "claim", "decide", "reflect", "record", "status", "push")

    def test_feature_cycle_snapshot_keeps_requirements_and_the_hubs_checks(self):
        # Feature status is an input to the hub's checks, not a new wire format. Use an
        # isolated copy of the project with a part-named PRD so the feature assignment is
        # unambiguous. No product documents are changed by the test.
        settings_path = self.project / ".corthex" / "project.json"
        settings = json.loads(settings_path.read_text(encoding="utf8"))
        settings["stages"]["02-prd"]["source"] = "docs/02-prd/"
        settings["cycle"] = "project"
        settings_path.write_text(json.dumps(settings), encoding="utf8")
        (self.project / "docs/02-prd/nexus-feature-example.md").write_text("""\
# Synthetic feature list

| Feature | Name | Status |
| --- | --- | --- |
| borrowing | Borrowing | in_progress |
| reservations | Reservations | planned |

| ID | Requirement | Type | Priority | Feature |
| --- | --- | --- | --- | --- |
| REQ-901 | Borrow a book | functional | Must | borrowing |
| REQ-902 | Reserve a book | functional | Must | reservations |
| REQ-903 | Shared catalog | functional | Must | all |
""", encoding="utf8")
        examples = {"REQ-901", "REQ-902", "REQ-903"}
        original_requirements = (self.project / "docs/02-prd/requirements.md").read_text(encoding="utf8")
        expected_requirements = examples | set(re.findall(r"^\| (REQ-\d+) \|", original_requirements, re.M))
        self.assertGreater(len(expected_requirements), len(examples))
        self.commit = self.commit_and_publish("Synthetic project cycle")
        first = self.read(self.session, "push", PROJECT, "--first")
        self.assertEqual((first["revision"], first["commit"], first["failures"], first["refused"]),
                         (1, self.commit, [], []), first)
        pictures = self.drawings("01-domain", "05-erd", "07-sitemap")

        settings["cycle"] = "feature"
        settings_path.write_text(json.dumps(settings), encoding="utf8")
        self.commit = self.commit_and_publish("Synthetic feature cycle")
        answer, home = self.push_job()
        pushed = answer["pushed"]
        self.assertEqual((answer["sent"], pushed["revision"], pushed["commit"], pushed["replaced"],
                          pushed["failures"], pushed["refused"]), (True, 2, self.commit, first["commit"], [], []), answer)
        sent = json.loads((home / ".corthex" / "hub" / "snapshots" / (PROJECT + ".json")).read_text(encoding="utf8"))
        self.assertEqual(sent["schema"], "corthex-hub/0.3")
        self.assertEqual(contract.validate(contract.load(), sent, {"$ref": "#/components/schemas/Snapshot"}), [])
        self.assertEqual(expected_requirements, {item["id"] for item in sent["items"] if item["kind"] == "requirement"})
        self.assertEqual(sent["stages"]["02-prd"]["files"], 2, "the Korean translation is not a third source")
        self.assertEqual(self.drawings("01-domain", "05-erd", "07-sitemap"), pictures)

        # The actual product draws the requirements even when the hub suppresses a warning.
        status, project = self.server.owner("GET", "/api/projects/" + PROJECT)
        self.assertEqual((status, project["revision"]), (200, 2))
        tables = [d for stage in project["stages"] if stage["stage"] == "requirements"
                  for d in stage["diagrams"] if d["kind"] == "item_table" and not d["removed"]]
        self.assertEqual(len(tables), 1, tables)
        status, diagram = self.server.owner("GET", "/api/projects/%s/diagrams/%s" % (PROJECT, tables[0]["id"]))
        self.assertEqual(status, 200)
        self.assertEqual(expected_requirements, {element["trace_id"] for element in diagram["elements"]})

        # The store retains the hub's checks as received, not an interpretation of feature status.
        # The owner API does not expose these checks; intentionally use TBL-148–150 and the
        # /snapshot document to verify the recorded warnings across both revisions.
        database_uri = (self.server.data / "nexus-v3.sqlite").resolve().as_uri() + "?mode=ro"
        with closing(sqlite3.connect(database_uri, uri=True)) as database:
            rows = database.execute("""SELECT s.revision, b.body FROM snapshots s
                JOIN snapshot_files f ON f.snapshot_id = s.id AND f.path = '/snapshot'
                JOIN document_blobs b ON b.sha256 = f.blob_sha256 ORDER BY s.revision""").fetchall()
        self.assertEqual([revision for revision, _ in rows], [1, 2])
        before, after = (json.loads(body) for _, body in rows)
        for snapshot in (before, after):
            self.assertFalse([check for check in snapshot["checks"] if check.get("stage") == "02-prd"
                              and check["level"] == "error"], "the source and its translation read without conflicts")

        def uncovered(snapshot):
            return {ref for check in snapshot["checks"] if check["rule"] == "req-without-spec"
                    for ref in check["refs"]} & examples
        self.assertEqual(uncovered(before), examples)
        self.assertEqual(uncovered(after), {"REQ-901", "REQ-903"})
        self.assertEqual(after["checks"], sent["checks"])
        self.assert_calls_and_log("push", "push")

    def test_main_push_accepts_the_migrated_project(self):
        first = self.read(self.session, "push", PROJECT, "--first")
        for name in ("project.json", "stages/nexus.json"):
            source = Path(".corthex") / name
            (self.project / source).write_bytes((ROOT / source).read_bytes())
        self.commit = self.commit_and_publish("Use the repository's migrated stage settings and records")

        answer, _ = self.push_job()
        self.assertIs(answer["sent"], True)
        pushed = answer["pushed"]
        self.assertEqual((pushed["commit"], pushed["replaced"], pushed["failures"]),
                         (self.commit, first["commit"], []))
        database = (self.server.data / "nexus-v3.sqlite").resolve().as_uri() + "?mode=ro"
        with closing(sqlite3.connect(database, uri=True)) as store:
            held = store.execute(
                "SELECT s.format_version FROM snapshots s JOIN project_spaces p ON s.project_id = p.id "
                "AND s.commit_sha = p.held_commit WHERE p.name = ? AND p.held_commit = ?",
                (PROJECT, self.commit),
            ).fetchone()
        self.assertEqual(held, ("corthex-hub/0.4",))
        self.assert_calls_and_log("push", "push")

    def test_the_v3_push_job_after_header_cutover(self):
        first = self.read(self.session, "push", PROJECT, "--first")
        self.assertEqual((first["revision"], first["commit"]), (1, self.commit))
        with (self.project / "README.md").open("a", encoding="utf8") as readme:
            readme.write("\nSynthetic v3 push revision.\n")
        self.commit = self.commit_and_publish("Synthetic v3 push revision")
        code, row, _ = self.run_push_step({"CORTHEX_NEXUS_URL": self.server.url,
                                          "CORTHEX_NEXUS_CLIENT_ID": self.credential,
                                          "CORTHEX_NEXUS_CLIENT_SECRET": self.secret},
                                         use_workflow_header_mode=False)
        self.outputs.append(self.push_output)
        self.assertEqual((code, row["outcome"], row["answer"]["sent"]), (0, "done", True), row)
        self.assertEqual((row["answer"]["pushed"]["revision"], row["answer"]["pushed"]["commit"]),
                         (2, self.commit))
        status, project = self.server.owner("GET", "/api/projects/" + PROJECT)
        self.assertEqual(status, 200)
        self.assertEqual(project["revision"], 2)
        self.assert_calls_and_log("push", "push")

    def test_the_hub_reads_the_refusals_by_design(self):
        # Before the first push, the space is missing: the to-do is empty, and push waits for the user's yes.
        empty = self.read(self.session, "todo", PROJECT)
        self.assertEqual([empty[kind]["total"] for kind in ("comments", "discrepancies", "reflections", "checkpoints")],
                         [0, 0, 0, 0], empty)
        code, row = self.command(self.session, "push", PROJECT)
        self.assertEqual((code, row["outcome"], row["answer"], row["problem"], row["failure"]),
                         (1, "refused", None, None, "first push needs --first"), row)

        thread = self.first_push_and_comment()
        self.owner_reply(thread)
        self.read(self.session, "claim", PROJECT, thread)
        # Another session's claim and write on the entry the first holds.
        for words in (("claim", PROJECT, thread),
                      ("decide", PROJECT, thread, "--link", PULL % 1, "--text", DECISION)):
            with self.subTest(command=words[0]):
                problem = self.refused(self.other, *words)
                self.assertEqual((problem["status"], problem["code"], problem["session"]),
                                 (409, "claimed", self.session["CORTHEX_NEXUS_SESSION"]), problem)

        # The push job sends the commit the first push sent in corthex-hub/0.2 again in 0.3, which the server lists,
        # and then nothing: the server holds the commit in the newest format the hub knows.
        answer, _ = self.push_job()
        self.assertEqual((answer["sent"], answer["pushed"]["revision"], answer["pushed"]["commit"],
                          answer["pushed"]["same_commit"]), (True, 1, self.commit, True), answer)
        answer, _ = self.push_job()
        self.assertEqual(answer, {"sent": False, "why": "already-held"})

        self.assert_calls_and_log("todo", "push sending nothing", "push", "comment", "claim", "claim", "decide", "push",
                                  "push sending nothing")


if __name__ == "__main__":
    unittest.main()
