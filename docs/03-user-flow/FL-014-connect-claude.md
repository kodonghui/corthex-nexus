# FL-014 Connect Claude

[한국어](FL-014-connect-claude.ko.md)

Goal: The owner connects Claude to read and leave pins, then can revoke access.

Serves: REQ-066, REQ-085, REQ-086, REQ-087

The owner issues a connector credential and enters its secret once in Claude. Claude can read and pin; confirmation and cancellation are unavailable.

```mermaid
flowchart TD
  A(["Owner issues credential<br/>REQ-085"])
  B["Show secret once<br/>REQ-085"]
  C["Claude reads or pins<br/>REQ-086"]
  D{"Owner revokes?<br/>REQ-085"}
  E["Refuse later requests<br/>REQ-066"]
  Z(["End"])
  A e1@--> B
  B e2@--> C
  C e3@--> D
  D e4@-->|yes| E
  D e5@-->|no| Z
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

| Shape | Means |
| --- | --- |
| Rounded box | Start or end |
| Rectangle | A step |
| Diamond | A decision; branches are labelled |

Failure paths: invalid or revoked credentials are refused; a stale picture must be read again before adding a pin.
