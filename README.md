# NEXUS

[한국어](README.ko.md)

NEXUS shows a project's stages, pictures and discussions in a private browser view. **NEXUS v3 is being rebuilt from stage 01 in this repository, starting on 2026-11-22.** There is no v3 product yet; its stage sources and then its code will arrive here through pull requests.

- **v2 is archived** at the tag [`archive/nexus-v2-2026-11-22`](https://github.com/kodonghui/corthex-nexus/tree/archive/nexus-v2-2026-11-22), with its server, browser views, design tokens, stage sources and QA records.
- **The branch [`legacy/v2`](https://github.com/kodonghui/corthex-nexus/tree/legacy/v2) serves the running production instance** until v3 replaces it. Fixes to the running instance go there.
- **The hub plugin and the core skills stay in [kodonghui/corthex](https://github.com/kodonghui/corthex).** `hub-ref.json` pins the hub commit that this repository's checks and its push job use.

## Working here

[AGENTS.md](AGENTS.md) has the repository's rules and checks, and [SECURITY.md](SECURITY.md) its security scope. [server/](server/README.md) holds the v3 server, built task by task from the WBS. `.corthex/project.json` declares the project and its stages for the hub, with one part, `nexus`, and `.corthex/stages/nexus.json` records that part's progress. After a commit reaches `main`, the `NEXUS push` workflow sends the default branch's snapshot to the maintainer's NEXUS server with the pinned hub. The pinned hub sends the `corthex-hub/0.2` snapshot unless the server's held commit lists `corthex-hub/0.3`, and the running v2 lists no format; 0.3 adds the user flows, the screen definitions and the mockup page that `.corthex/project.json` names. `tests/test_hub_compatibility.py` checks both formats against `api/openapi.yaml` with a local test server, and `tests/test_hub_run.py` runs the pinned hub's agent commands against the v3 server on a loopback port.

개발 컨테이너는 악성 코드에 대한 완전한 격리 장치가 아니다. 없던 최상위 단일 설정 파일은 생성될 수 있고 Git 무시 규칙에 따라 보이지 않을 수 있으며, 추적되는 실행기와 Compose 파일은 수정 가능하므로 git diff를 확인해야 한다. 하위 폴더의 중첩 Git 저장소는 루트 git status에 안 보일 수 있으므로 모르는 하위 저장소에서 호스트 Git을 실행하지 않는다.

실행 중인 컨테이너 설정이 같으면 재사용해 여러 `./dev run`을 동시에 실행한다. 재생성이 필요하면 기존 컨테이너를 멈춘 뒤 보호 경로를 다시 검사하고 생성 후 마운트를 검증하며, 실행 중인 작업이 있으면 보류한다. 작업공간 상태는 XDG_STATE_HOME을 따른다.

개발 컨테이너는 필요한 공용 캐시가 없으면 rootless Docker에 생성하고 현재 의존성 해시와 컨테이너를 기준으로 준비 상태를 확인한다.
