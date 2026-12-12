# Fifteen-stage snapshot compatibility

[한국어](stage-key-compatibility.ko.md)

## Identity and approval

The receiver follows the hub's 0.4 snapshot contract at the commit in [hub-ref.json](../../hub-ref.json). It keeps accepting the two original wire formats during the project-by-project transition. Receiving a snapshot does not migrate the source repository or grant an approval.

| Order | Current key | Previous scope |
| --- | --- | --- |
| 1 | `brief` | No separate approval |
| 2 | `domain` | `01-domain` |
| 3 | `requirements` | `02-prd` |
| 4 | `user-flow` | `03-user-flow` |
| 5 | `service-flow` | None |
| 6 | `wireframe` | `07-sitemap` and `08-screen-states` |
| 7 | `functional-spec` | `04-functional-spec` |
| 8 | `erd` | `05-erd` |
| 9 | `api` | `06-api` |
| 10 | `integration` | None |
| 11 | `wbs` | `10-wbs` |
| 12 | `mockup` | `09-mockup` |
| 13 | `development` | `11-development` |
| 14 | `qa` | `12-qa` |
| 15 | `presentation` | `13-presentation` |

The API uses the current keys in this order. The browser keeps standard stage names, including ERD, API, WBS, mockup and QA, separate from their plain-language explanations. The project grid highlights the stage whose panel is open, independently of hover and of earlier approvals. A prior PRD approval belongs to requirements, not to the brief. The old stages for the sitemap and screen definitions must both be passed to count as a wireframe pass; a new approval of the complete wireframe scope also suffices. Service flow and integration have no old approval. A legacy service-flow row is labelled absent in the old format. An old snapshot does not necessarily carry a separate brief path; the receiver does not guess one. The project read exposes original repository checkpoint text, role, date, optional link and checkpoint ID, and a `legacy` field for the earlier scope. The browser labels the evidence as an earlier-stage approval. Stage passes stored by the server retain their original timestamps and scope as well.

## Receipt and document identity

- The authenticated held endpoint (API-243) advertises `corthex-hub/0.2`, `corthex-hub/0.3` and `corthex-hub/0.4` in `formats`. The separate field `format` describes the held revision. A missing project returns `project_not_found` (404) with the advertisement after agent admission; unauthenticated requests do not receive it. A current-layout project's first push in the pinned hub requires both this advertised 0.4 capability and `--first`. An old-layout first push still uses 0.2.
- A 0.4 snapshot names all fifteen keys and their orders. Its wireframe record has the sitemap's `source` and the separate `screens` path and `screen_source` metadata. The unkeyed `wireframe` picture is the interpreted sitemap; keyed pictures are individual screen definitions or wireframe pages. Their omission and drawing identities are separate. The user-flow map (map.md) is listed first without its own trace ID. Service-flow Markdown files each draw a flow without defining new IDs. Grouped service flows use an actor-lane view at reading size and a responsive action list on phones, with handoff labels and service-element pin anchors. Ungrouped, nested or unsupported drawings retain the original flow layout and its original drawing-coordinate pins. Final cases refer to existing SPEC items rather than creating duplicate rows. Integration Markdown is a keyed text document, not an empty list of trace IDs. Carried HTML is served by the sandboxed preview endpoint, not as NEXUS application HTML.
- A current wireframe proposal (API-256) without a diagram or comment uses the explicit source path to select the sitemap or the separate Markdown screen source before resolving the SCR items. Explicit diagram, comment, part and old aliases retain their scope; an unrelated source path is refused. HTML wireframe previews take comments rather than trace-item proposals.
- Legacy input keys are indexed under the corresponding current key. Synthetic paths such as `/pictures/07-sitemap` change to `/pictures/wireframe`; the old navigation and definition item-table paths stay distinct, as `/items/wireframe` and `/items/wireframe/screens`. Repository file paths, blobs, drawing IDs, approval subjects and the previous digest inputs remain intact. Raw snapshot records remain original evidence; the project read projects them to the new stage table.
- A newer-format completion of a held revision adds missing sources and, for 0.4, the current metadata at `/snapshot/0.4` without overwriting the previous rest or an existing picture document. Contradictory text for an existing keyed file of the same commit is refused; a newer scanner may represent an already-kept interpreted picture differently, so its original parsed document and warnings remain. A later 0.2/0.3 snapshot cannot erase file pictures it does not carry merely because they are absent from that format.
- Existing stage bookmarks, project panels and discussion links redirect to the current address while retaining the part, diagram and thread. The old sitemap and screen-definition aliases select their respective source scopes.
- Receiving old layouts remains supported; the pinned hub's repository-record writer, by its own contract, requires per-project migration before writing current records. Do not change a source project's settings and records separately.

The older numbered design and task documents remain historical references. This receiver change does not rewrite any project's stage sources or records.

## Release and rollback

Perform these steps only after deployment approval, using the [Compose guide](../../deploy/seoul/README.md). Keep backup files, checksums, counts, host configuration and credentials outside Git; none of these steps requires exposing their contents.

1. **Rehearse on an isolated copy.** Build the candidate release image in advance. Restore a consistent v3 backup to a separate data directory, attach a separate backup directory and use a separate Compose project without the tunnel. With the staging writer stopped, run `node /app/tools/stage_keys.mjs --check /data/nexus-v3.sqlite` in the candidate environment. The command opens SQLite read-only and reports projected unique-key conflict counts for diagrams, snapshot files and live tool links. Stop if any is nonzero; the forward SQL checks again inside its transaction. Open the copy with the candidate's ordinary store opener to apply migration 5. Verify `PRAGMA integrity_check` and `PRAGMA foreign_key_check`, compare row counts and retained IDs, then start the isolated candidate and verify old/new snapshots, approvals, source scopes, page links and its health. Rehearse a rollback on a separate migrated copy before allowing new writes.
2. **Back up the running release.** Record the existing release identifier privately, verify that its image and configuration are available, and close the intake and owner-write paths for the maintenance window. Stop the existing v3 writer gracefully, allowing its outstanding transaction to finish. Keep the tunnel's maintenance boundary in place. Use SQLite's online backup API from a read-only source connection (or copy the entire closed, checkpointed store) into a private, separately retained file. Verify its checksum, schema version, integrity and foreign keys. Do not merely copy an active database file and omit its journal.
3. **Migrate while the writer is stopped.** Repeat the conflict check against the final closed store. Run the candidate image's `openStore` from its server working directory against the mounted data directory, for example:

   ```sh
   node --input-type=module -e 'import {openStore} from "./src/store.js"; const s=openStore(process.env.NEXUS_DATA_DIR); s.db.close();'
   ```

   This applies `db/migrations/0005_stage_keys.sql` under the normal user-version fence, write transaction and foreign-key check. Verify version 5 and integrity again. A failure rolls the migration back; do not start a new writer until the cause is understood.
4. **Replace the container, then check.** Use the prebuilt candidate release and the existing private settings, with the same Compose stack and mount permissions. Start only one v3 writer; keep the intake closed. Check health and logs, the owner project view and the authenticated held reply (all three formats). Verify retained diagram and thread identities, the original approval evidence, both screen scopes, old bookmarks and the backup schedule. Use an existing authorized session for owner checks; do not expose credentials or create a new login. Reopen intake only after these checks pass. Staging is where synthetic pushes are exercised.
5. **Rollback if needed.** Close traffic and stop the candidate writer. Before accepting new-format data or native current-key writes, the versioned reverse script can restore version 4: `node /app/tools/stage_keys.mjs --rollback /data/nexus-v3.sqlite`. It is transactional, idempotent on version 4 and rejects rows that cannot be represented by the old schema, including native service-flow rows or tool links on a project that has only received legacy snapshots. Verify integrity, foreign keys and version 4, then start the previous image. If the guard refuses, preserve the newer database and assess any later writes before restoring the verified pre-upgrade backup; no automatic data loss is permitted. A restore reverts to its backup time, so obtain separate authorization before discarding later writes.

**Maintenance estimate:** 1–3 minutes if the candidate is already built, the rehearsal has passed and the final backup is small; extend the window by the measured backup and integrity-check time on the isolated copy. In an invented file-backed test with 1,000 diagram rows and 10,010 snapshot-file rows, the conflict query took 19 ms, migration 101 ms and reversal 101 ms. These are test-machine measurements, not a production time guarantee. The full backup, shutdown, restart, health probes and operator checks dominate the estimate.

## Verification

`server/test/stage-keys.test.js` exercises the pinned wire receipts, exact approval evidence, schema migration and rollback, conflict guards and address aliases. `tests/test_hub04_receiver.py` checks receipt identity against the pinned hub and the real loopback first-push negotiation. The Chromium walk in `server/browser/interactions.js` exercises old bookmarks, both project-panel aliases, saved comment and notification links, project-list navigation, and the fifteen-stage screens at desktop and phone sizes.
