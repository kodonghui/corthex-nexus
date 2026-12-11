const MATERIAL = Object.freeze({
  brief: '제품 기획서',
  domain: '업무 흐름과 용어',
  requirements: '요구사항과 정책',
  'user-flow': '사용 순서',
  wireframe: '화면 구조와 화면 설계',
  'functional-spec': '기능별 동작',
  erd: '저장할 데이터와 관계',
  api: '서로 주고받을 정보',
  integration: '기능·데이터·화면 연결',
  wbs: '할 일과 작업 순서',
  mockup: '화면 시안',
  development: '개발 결과',
  qa: '테스트 결과',
  presentation: '발표 자료',
});

export function emptyStageGuidance(stage) {
  const subject = MATERIAL[stage] ?? '이 단계에 필요한';
  return `지금 쓰는 AI 대화창에 “이 프로젝트의 ${subject} 내용을 정리해 NEXUS에 보내줘”라고 요청하세요.`;
}
