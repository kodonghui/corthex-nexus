import { canonicalStage, STAGE_KEYS } from './stage-keys.js';

// Names for the person reviewing the work; numbers come from the shared order.
const names = {
  brief: ['기획서', '제품 기획서', '무엇을 만드는지 정리'],
  domain: ['도메인 탐색', '업무 흐름과 용어', '업무와 용어'],
  requirements: ['요구사항·정책', '요구사항과 정책', '꼭 필요한 기능과 정책'],
  'user-flow': ['사용자 흐름', '사용 순서', '사용하는 순서'],
  'service-flow': ['서비스 흐름', '고객·직원·시스템이 하는 일', '고객·직원·시스템이 하는 일'],
  wireframe: ['와이어프레임', '화면 구조와 화면 설계서', '화면 구조와 설계'],
  'functional-spec': ['기능 명세', '기능별 동작', '기능 자세히'],
  erd: ['ERD', '데이터 관계도', '저장할 자료'],
  api: ['API', 'API 계약', '주고받는 약속'],
  integration: ['통합 명세', '기능·데이터·화면 연결', '기능과 화면 연결'],
  wbs: ['WBS', '작업 계획', '할 일 나누기'],
  mockup: ['목업', '화면 시안', '화면 시안'],
  development: ['개발', '개발 결과', '만들기'],
  qa: ['QA', '품질 검증', '테스트'],
  presentation: ['발표', '발표 자료', '발표'],
};
export const STAGES = Object.freeze(STAGE_KEYS.map((id, index) => Object.freeze({
  id, number: String(index + 1).padStart(2, '0'), name: names[id][0], title: names[id][1], timeline: names[id][2],
})));

export function stageOf(id) {
  return STAGES.find((stage) => stage.id === canonicalStage(id));
}

export const legacyStageName = (id) => ({
  '07-sitemap': '사이트맵', '08-screen-states': '화면 상태', '02-prd': '제품 요구사항',
}[id] ?? stageOf(id)?.name ?? '이전 단계');
