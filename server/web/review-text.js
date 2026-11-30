import { stageOf } from './stages.js';

// Titles and notes can carry tracking details from older snapshots. Keep them in the API and link targets.
const TRACKING = /https?:\/\/[^\s<>)\]]+|\b(?:CTX|TERM|REQ|SPEC|FL|SCR|API|TBL|DEC|TASK|TC|BUG|H|SCENE|NFR)-\d{1,6}\b|\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b|\b(?:dg|dw|nc|nk|np|pi)_[0-9a-hjkmnp-tv-z]{12}\b/g;
const DOCUMENT_REFERENCES = /\b(?:CTX|TERM|REQ|SPEC|FL|SCR|API|TBL|DEC|TASK|TC|BUG|H|SCENE|NFR)-\d{1,6}\b(?:\s*[·,~–]\s*\d{3}(?![\p{L}\p{N}%]))*/gu;
const SEPARATORS = /^[\s,·~–:]+|[\s,·~–:]+$/g;
const GENERATED_NAMES = new Set(['Item table', 'DDD board', 'ERD', 'Sitemap', 'User flow', 'Screen states', 'Mockup']);

export function reviewText(value, fallback = '') {
  if (typeof value !== 'string') return fallback;
  return value.replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, '$1')
    .replace(TRACKING, '').replace(/\(\s*\)|\[\s*\]/g, '')
    .replace(/ {2,}/g, ' ').trim() || fallback;
}

export function reviewRowName(name) {
  if (typeof name !== 'string') return '항목';
  const description = reviewText(name.replace(DOCUMENT_REFERENCES, '')).replace(SEPARATORS, '');
  if (description) return description;
  // Some QA rows have no label besides a group of references. Keep each group whole.
  const references = name.match(DOCUMENT_REFERENCES) ?? [];
  return references.length ? references.join(', ') : '항목';
}

export function reviewName(diagram, stage = diagram.stage, { stripReferences = true } = {}) {
  const name = reviewText(diagram.name);
  const fileName = diagram.kind === 'mockup' && /^[\w.-]+\.html?$/i.test(name);
  if (name && name !== stage && !GENERATED_NAMES.has(name) && !fileName) return stripReferences ? name : diagram.name;
  if (diagram.kind === 'ddd_board') return 'DDD 보드';
  if (diagram.kind === 'mockup') return '목업';
  const heading = stageOf(stage);
  return heading?.title ?? heading?.name ?? '그림';
}

export function cleanReviewTree(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.data.replace(TRACKING, '');
    if (text !== node.data) node.data = text;
  }
}
