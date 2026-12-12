import { stageOf } from './stages.js';

export function emptyStageGuidance(id) {
  const stage = stageOf(id);
  const subject = stage ? stage.title.includes(stage.name) ? stage.title : `${stage.name}(${stage.title})` : '이 단계에 필요한';
  return `지금 쓰는 AI 대화창에 “이 프로젝트의 ${subject} 내용을 정리해 NEXUS에 보내줘”라고 요청하세요.`;
}
