# Neighbourhood library
Status: draft for checking context boundaries

## Timeline
| Lane | Events |
| --- | --- |
| 대출 | 대출됨 → 연장됨, 또는 연장 거절됨 → 반납됨 |
| 알림 | 반납 알림 예약됨 → 알림 기록됨 |
| 재고 | 도서 등록됨 → 상태 갱신됨 |
| 예약 | 예약됨 → 예약 해제됨 |
| 요금 | 요금 부과됨 → 결제됨 |
| 회원 | 회원 등록됨 |
| 보고 | 보고서 저장됨 |

## Context map
| Context | Type | Aggregates |
| --- | --- | --- |
| CTX-001 회원 관리 | 일반 | 회원 |
| CTX-002 알림 | 지원 | 알림 |
| CTX-003 대출 | 핵심 | 대출 기록, 반납 기록 |
| CTX-004 재고 | 지원 | 도서 |
| CTX-005 예약 | 핵심 | 예약 |
| CTX-006 요금 | 핵심 | 요금 |
| CTX-007 보고 | 일반 | 보고서 |

## Contexts

### CTX-001 회원 관리
Purpose: 도서관 회원을 등록한다.
| Given by | Read model | Command | Aggregate | Events |
| --- | --- | --- | --- | --- |
| 사서 | 회원 목록 | 회원 등록 | 회원 | 회원 등록됨 |

- Aggregate rules: 회원: 회원 번호는 유일하다 (운영 규칙).
- External systems: 없음

### CTX-002 알림
Purpose: 반납 알림을 예약한다.
| Given by | Read model | Command | Aggregate | Events |
| --- | --- | --- | --- | --- |
| 정책: 대출됨이면 (CTX-003), 조건: 알림 동의, 한 트랜잭션 |  | 알림 예약 | 알림 | 반납 알림 예약됨, 알림 기록됨 |
| 정책: 시간: 반납일 아침 | 필요 없음 | 알림 전송 | 알림 | 알림 전송됨 |
| Policy: when Missing event | | 재시도 | 알림 | 재시도됨 |

- Aggregate rules:
  - 알림: 알림 동의를 확인한다 (운영 규칙).
- External systems: 문자 발송 서비스

### CTX-003 대출
Purpose: 도서를 빌리고 되돌려 받는 책임을 가진다.
| Given by | Read model | Command | Aggregate | Events |
| --- | --- | --- | --- | --- |
| 회원 | 대출 가능 도서 | 도서 대출 | 대출 기록 | 대출됨 |
| 사서 | | 반납 확인 | 반납 기록 | 반납됨 |
| 회원 | 필요 없음 | 대출 연장 | 대출 기록 | 연장됨, 또는 연장 거절됨 |

- Aggregate rules: 대출 기록: 한 회원은 도서를 최대 세 권 빌린다 (운영 규칙). 반납 기록: 반납 시간 기록을 보존한다 (운영 규칙).
- External systems: 없음

### CTX-004 재고
Purpose: 도서의 상태를 관리한다.
| Given by | Read model | Command | Aggregate | Events |
| --- | --- | --- | --- | --- |
| 사서 | | 도서 등록 | 도서 | 도서 등록됨 |
| Policy: when 반납됨 (CTX-003) | | 상태 변경 | 도서 | 상태 갱신됨 |
- Aggregate rules: 도서: 도서 식별 번호는 중복할 수 없다 (운영 규칙).

### CTX-005 예약
Purpose: 예약한 도서를 보관한다.
| Given by | Read model | Command | Aggregate | Events |
| --- | --- | --- | --- | --- |
| 회원 | | 도서 예약 | 예약 | 예약됨 |
| 사서 | | 예약 해제 | 예약 | 예약 해제됨 |

### CTX-006 요금
Purpose: 연체 요금을 처리한다.
| Given by | Read model | Command | Aggregate | Events |
| --- | --- | --- | --- | --- |
| 사서 | | 요금 부과 | 요금 | 요금 부과됨 |
| 회원 | | 요금 결제 | 요금 | 결제됨 |
- Aggregate rules: 요금: 부과액은 음수가 아니다 (운영 규칙).

### CTX-007 보고
Purpose: 통계 자료를 남긴다.
| Given by | Read model | Command | Aggregate | Events |
| --- | --- | --- | --- | --- |
| 사서 | | 보고서 저장 | 보고서 | 보고서 저장됨 |

## Dependencies
| From | To | Kind | Pattern | Why | Data |
| --- | --- | --- | --- | --- | --- |
| CTX-003 | CTX-004 | 호출(동기) | Customer/Supplier | 재고 확인 | 도서 번호 |
| CTX-006 | CTX-007 | 이벤트(비동기) | Published Language | 통계 알림 | 결제 번호 |

## Hotspots
| Hotspot | Context | State | Answer or next step |
| --- | --- | --- | --- |
| 1. 반납 알림 기준은 무엇인가? | CTX-002, CTX-003 | open | |
| 2. 대출 기간은 며칠인가? | CTX-003 | answered | 14일 (운영 규칙) |
| 3. 예약 규칙 미정 | CTX-005 | open | |
| 4. 도서관 휴관일은? | | open | |

## Glossary
| ID | Term | Definition | Context | Status |
| --- | --- | --- | --- | --- |
| TERM-001 | 회원 | 도서관에 등록된 사람 | CTX-001 | active |
| TERM-002 | 회원 (대출) | 현재 도서를 빌린 사람 | CTX-003 | active |
| TERM-003 | 알림 | 반납 예정 안내 | CTX-002 | active |
| TERM-004 | 대출 기록 | 현재 대출 상태 | CTX-003 | active |
| TERM-005 | 반납 기록 | 반납 시각 | CTX-003 | active |
| TERM-006 | 도서 | 소장 도서 한 권 | CTX-004 | active |
| TERM-007 | 예약 | 책을 보관하는 요청 | CTX-005 | active |
| TERM-008 | 요금 | 연체 금액 | CTX-006 | active |
| TERM-009 | 보고서 | 통계 자료 | CTX-007 | active |
| TERM-010 | 대출 가능 도서 | 대출할 수 있는 도서 목록 | CTX-003 | active |
| TERM-011 | 회원 목록 | 등록된 회원의 목록 | CTX-001 | active |
