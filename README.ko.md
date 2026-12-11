# NEXUS

[English](README.md)

NEXUS는 프로젝트의 단계·그림·논의를 비공개 브라우저 화면으로 보여 줍니다. **NEXUS v3**는 2026-11-22부터 01단계부터 다시 만들었으며, 현재 운영하는 제품입니다.

- **v2는 태그 [`archive/nexus-v2-2026-11-22`](https://github.com/kodonghui/corthex-nexus/tree/archive/nexus-v2-2026-11-22)에 보관**되어 있습니다. 서버, 브라우저 화면, 디자인 토큰, 단계 원본과 QA 기록이 그대로 있습니다.
- **브랜치 [`legacy/v2`](https://github.com/kodonghui/corthex-nexus/tree/legacy/v2)**는 이전 버전의 수정에만 사용합니다.
- **허브 플러그인과 코어 스킬은 [kodonghui/corthex](https://github.com/kodonghui/corthex)에 남습니다.** `hub-ref.json`은 이 저장소의 검사와 push 작업이 쓰는 허브 커밋을 고정합니다.

## 작업하기

저장소 규칙과 검사는 [AGENTS.md](AGENTS.md)에, 보안 범위는 [SECURITY.ko.md](SECURITY.ko.md)에 있습니다. [server/](server/README.ko.md)에는 WBS의 태스크 순서대로 만든 v3 서버가 있습니다. `.corthex/project.json`은 허브에 프로젝트와 단계를 알리며 파트는 `nexus` 하나이고, `.corthex/stages/nexus.json`은 그 파트의 진행을 기록합니다. 커밋이 `main`에 들어오면 `NEXUS push` 워크플로가 고정된 허브로 기본 브랜치의 스냅샷을 관리자의 NEXUS 서버에 보냅니다. 수신 서버는 0.2·0.3·0.4를 모두 받아요. [15단계 호환과 이전 안내](docs/11-development/stage-key-compatibility.ko.md)에 형식 협상, 단계 별칭과 승인 근거 보존 방법을 적었습니다. 각 프로젝트가 개별적으로 이전하기 전까지 옛 단계 구조를 사용할 수 있습니다. `tests/test_hub_compatibility.py`, `tests/test_hub04_receiver.py`, `tests/test_hub_run.py`는 고정된 허브를 API와 루프백 v3 서버로 시험합니다.
