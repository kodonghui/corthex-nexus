import { stageOf } from './stages.js';

// Titles and notes can carry tracking details from older snapshots. Keep them in the API and link targets.
const TRACKING = /https?:\/\/[^\s<>)\]]+|\b(?:CTX|TERM|REQ|SPEC|FL|SCR|API|TBL|DEC|TASK|TC|BUG|H|SCENE|NFR)-\d{1,6}\b|\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b|\b(?:dg|dw|nc|nk|np|pi)_[0-9a-hjkmnp-tv-z]{12}\b/g;
const DOCUMENT_REFERENCES = /\b(?:CTX|TERM|REQ|SPEC|FL|SCR|API|TBL|DEC|TASK|TC|BUG|H|SCENE|NFR)-\d{1,6}\b(?:\s*[·,~–]\s*\d{3}(?![\p{L}\p{N}%]))*/gu;
const SEPARATORS = /^[\s,·~–:]+|[\s,·~–:]+$/g;
const GENERATED_NAMES = new Set(['Item table', 'DDD board', 'ERD', 'Sitemap', 'User flow', 'Screen states', 'Mockup']);
const CONTEXT_ID = /^CTX-\d{1,6}$/;
export const DDD_REFERENCE_KINDS = new Set(['policy', 'hotspot', 'command', 'event']);
const DDD_REFERENCE_LABELS = [...DDD_REFERENCE_KINDS].map((kind) =>
  `.stk.k-${kind} :is(.nm, .sticky-short-name)`).join(', ');

export function reviewText(value, fallback = '', contextNames = null) {
  if (typeof value !== 'string') return fallback;
  return value.replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, '$1')
    .replace(TRACKING, (match) => contextNames && CONTEXT_ID.test(match) ? contextNames.get(match) ?? match : '')
    .replace(/\(\s*\)|\[\s*\]/g, '')
    .replace(/ {2,}/g, ' ').trim() || fallback;
}

// Unlike a heading's trace ID, a reference in a DDD statement is part of its meaning.
// Resolve only context elements of this drawing; never invent a name for an unknown ID.
export function contextNamesOf(elements) {
  const names = new Map();
  for (const element of elements ?? []) {
    if (element.kind !== 'context' || !CONTEXT_ID.test(element.trace_id)) continue;
    const name = reviewText(element.name);
    if (name) names.set(element.trace_id, name);
  }
  return names;
}

export function reviewContextText(value, contextNames, fallback = '') {
  return reviewText(value, '', contextNames)
    // Other tracking metadata may have shared the parentheses with the references.
    .replace(/\(\s*[,·]+\s*/g, '(').replace(/\s*[,·]+\s*\)/g, ')')
    .replace(/\([\s,·]*\)/g, '').replace(/ {2,}/g, ' ').trim() || fallback;
}

export function documentText(value) {
  if (typeof value !== 'string') return '';
  return reviewText(value.replace(DOCUMENT_REFERENCES, ''))
    .replace(/\([\s·,:~–]*\)|\[[\s·,:~–]*\]/g, '')
    .replace(/(?:\s*·\s*){2,}/g, ' · ')
    .replace(SEPARATORS, '');
}

export function documentReferences(value) {
  return typeof value === 'string' ? value.match(DOCUMENT_REFERENCES) ?? [] : [];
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

export function cleanReviewTree(root, preserveContextLabels = false) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    // The DDD label (including its compact form) was already cleaned before layout.
    // Do not remove unresolved references in the second, rendered-text pass.
    if (preserveContextLabels && node.parentElement?.closest(DDD_REFERENCE_LABELS)) continue;
    const text = node.data.replace(TRACKING, '');
    if (text !== node.data) node.data = text;
  }
}
