// Invented library workflows. Actor declarations are grouped, not in execution order.
const role = (name) => "<span style='color:black'>" + name + "</span>";
const source = (title, actors, arrows) => [
  "# " + title, "", "```mermaid", "flowchart LR",
  ...actors.flatMap(([id, name, steps]) => [
    `subgraph ${id}["${name}"]`,
    ...steps.map(([id, name, responsibility, kind = "step", trace = "REQ-001"]) => {
      const [open, close] = kind === "decision" ? ["{", "}"] : kind === "terminal" ? ["([", "])"] : ["[", "]"];
      return `  ${id}${open}"${name}<br/>${trace}<br/>${role(responsibility)}"${close}`;
    }), "end",
  ]),
  ...arrows.map(([from, to, label]) => `${from} -->${label ? "|" + label + "|" : ""} ${to}`),
  "```", "",
].join("\n");

export const serviceExamples = [
  ["library-simple", "도서 대출", source("도서 대출", [
    ["customer", "고객", [["A", "대출 신청", "사람"], ["D", "대출 내역 확인", "사람", "terminal"]]],
    ["staff", "직원", [["B", "대출 가능 여부 확인", "사람"]]],
    ["system", "도서관 시스템", [["C", "대출 등록", "자동"]]],
  ], [["A","B","대출 신청서"],["B","C","확인 결과"],["C","D","대출 내역"]])],
  ["library-branch", "도서 예약과 실패 처리", source("도서 예약과 실패 처리", [
    ["customer", "고객", [["A","예약 신청","사람"],["K","예약 결과 확인","사람","terminal"]]],
    ["staff", "직원", [["B","신청 내용 확인","사람"],["F","다른 도서 안내","사람"],["H","예약 승인","사람"]]],
    ["system", "도서관 시스템", [["C","재고 조회","시스템"],["D","예약 가능?","시스템","decision","POL-001"],["G","예약 기록","자동"],["I","예약 알림 요청","자동"],["L","예약 실패 기록","자동","terminal"]]],
    ["external", "알림 서비스", [["E","예약 알림 전송","자동"],["J","알림 전송 결과","시스템"]]],
  ], [["A","B","예약 신청"],["B","C","도서 번호"],["C","D","재고 상태"],["D","G","예"],["D","F","아니요"],["F","L","예약 불가"],["G","H","예약 기록"],["H","I","승인 결과"],["I","E","알림 요청"],["E","J","전송 결과"],["J","K","예약 안내"]])],
  ["library-repeat", "예약 변경 상담", source("예약 변경 상담", [
    ["customer", "고객", [["A","변경 요청","사람"],["C","새 날짜 선택","사람"],["E","변경 확인","사람"],["G","예약 확인","사람","terminal"]]],
    ["staff", "직원", [["B","가능한 날짜 안내","사람"],["D","변경 내용 확인","AI"],["F","변경 등록","사람"]]],
  ], [["A","B","변경 요청"],["B","C","가능한 날짜"],["C","D","선택한 날짜"],["D","E","변경 내용"],["E","F","확인 결과"],["F","G","예약 내역"]])],
];

export const serviceExtraExamples = [
  ["library-five", "상호 대차", source("상호 대차", [
    ["customer", "고객", [["A","상호 대차 신청","사람"]]],
    ["staff", "직원", [["B","대차 신청 확인","사람"]]],
    ["system", "도서관 시스템", [["C","대차 기관 조회","시스템"]]],
    ["external", "다른 도서관", [["D","도서 발송","사람"]]],
    ["delivery", "배송 서비스", [["E","도서 수령","자동"]]],
  ], [["A","B","대출 신청"],["B","C","도서 번호"],["C","D","대차 요청"],["D","E","도서 정보"]])],
  ["library-ungrouped", "도서 찾기", "# 도서 찾기\n\n```mermaid\nflowchart LR\n  A[검색] --> B[도서 선택]\n```"],
];

// Valid grouped service flows whose handoff names need more routing room.
serviceExtraExamples.push(['library-width-dependent', '대출 안내', source('대출 안내', [
  ['customer','Customer',[['A','Request','사람']]],
  ['staff','Staff',[['B','Review','사람']]],
], [['A','B','long '.repeat(12).trim()]])]);
serviceExtraExamples.push(['library-fallback', '대출 기록', source('대출 기록', [
  ['customer','Customer',Array.from({length:6},(_,i)=>['A'+i,'Request '+i,'사람'])],
  ['staff','Staff',Array.from({length:6},(_,i)=>['B'+i,'Review '+i,'사람'])],
], Array.from({length:11},(_,i)=>[
  (i%2?'B':'A')+Math.floor(i/2),(i%2?'A':'B')+Math.floor((i+1)/2),
  i===0?'long '.repeat(50).trim():'handoff',
]))]);
