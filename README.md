# NEXUS

[한국어](README.ko.md)

NEXUS shows a project's stages, pictures and discussions in a private browser view. **NEXUS v3** was rebuilt from stage 01 starting on 2026-11-22 and is the running product.

- **v2 is archived** at the tag [`archive/nexus-v2-2026-11-22`](https://github.com/kodonghui/corthex-nexus/tree/archive/nexus-v2-2026-11-22), with its server, browser views, design tokens, stage sources and QA records.
- **The branch [`legacy/v2`](https://github.com/kodonghui/corthex-nexus/tree/legacy/v2)** is retained for legacy fixes only.
- **The hub plugin and the core skills stay in [kodonghui/corthex](https://github.com/kodonghui/corthex).** `hub-ref.json` pins the hub commit that this repository's checks and its push job use.

## Working here

[AGENTS.md](AGENTS.md) has the repository's rules and checks, and [SECURITY.md](SECURITY.md) its security scope. [server/](server/README.md) holds the v3 server, built task by task from the WBS. `.corthex/project.json` declares the project and its stages for the hub, with one part, `nexus`, and `.corthex/stages/nexus.json` records that part's progress. After a commit reaches `main`, the `NEXUS push` workflow sends the default branch's snapshot to the maintainer's NEXUS server with the pinned hub. The receiver supports 0.2, 0.3 and 0.4; its [fourteen-stage compatibility and migration guide](docs/11-development/stage-key-compatibility.md) explains format negotiation, stage aliases and preserved approval evidence. The old layout is still valid until each project migrates independently. `tests/test_hub_compatibility.py`, `tests/test_hub04_receiver.py` and `tests/test_hub_run.py` exercise the pinned hub against the API and the loopback v3 server.
