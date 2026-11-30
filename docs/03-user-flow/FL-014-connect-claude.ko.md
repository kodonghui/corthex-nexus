# FL-014 Claude 연결

[English](FL-014-connect-claude.md)

목표: 사용자가 Claude를 연결해 읽기와 핀 추가를 사용하고, 연결을 폐기할 수 있습니다.

다루는 요구 사항: REQ-066, REQ-085, REQ-086, REQ-087

사용자가 커넥터 자격을 발급하고 비밀값을 Claude에 한 번 입력합니다. Claude는 읽기와 핀 추가를 할 수 있지만 확정과 확정 취소는 할 수 없습니다.

```mermaid
flowchart TD
  A(["사용자가<br/>자격 발급<br/>REQ-085"])
  B["비밀값을<br/>한 번 표시<br/>REQ-085"]
  C["Claude가 읽기<br/>또는 핀 추가<br/>REQ-086"]
  D{"사용자가 폐기?<br/>REQ-085"}
  E["이후 요청 거절<br/>REQ-066"]
  Z(["끝"])
  A e1@--> B
  B e2@--> C
  C e3@--> D
  D e4@-->|예| E
  D e5@-->|아니요| Z
  E e6@--> Z
  %% legend: below
  classDef term fill:#e7f5ff,stroke:#1c7ed6,color:#212529
  classDef proc fill:#f8f9fa,stroke:#495057,color:#212529
  classDef decide fill:#f3f0ff,stroke:#7048e8,color:#212529
  classDef gap fill:#f1f3f5,stroke:#adb5bd,stroke-dasharray:2 3,color:#495057
  classDef pass stroke:#868e96,stroke-width:1.5px
  class A,Z term
  class B,C,E proc
  class D decide
  class e1,e2,e3,e4,e5,e6 pass
```

| 모양 | 뜻 |
| --- | --- |
| 둥근 상자 | 시작과 끝 |
| 사각형 | 단계 |
| 마름모 | 분기. 각 분기에 답을 적음 |

실패 경로: 유효하지 않거나 폐기한 자격은 거절하고, 오래된 그림에는 다시 읽은 뒤 핀을 남깁니다.
