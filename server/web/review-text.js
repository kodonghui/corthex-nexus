import { stageOf } from './stages.js';

// Titles and notes can carry tracking details from older snapshots. Keep them in the API and link targets.
const TRACKING = /https?:\/\/[^\s<>)\]]+|\b(?:CTX|TERM|REQ|SPEC|FL|SCR|API|TBL|DEC|TASK|TC|BUG|H|SCENE|NFR)-\d{1,6}\b|\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b|\b(?:dg|dw|nc|nk|np|pi)_[0-9a-hjkmnp-tv-z]{12}\b/g;
const DOCUMENT_PREFIXES = 'CTX|TERM|REQ|SPEC|FL|SCR|API|TBL|DEC|TASK|TC|BUG|H|SCENE|NFR';
const DOCUMENT_ID = String.raw`-\d{1,6}\b(?:\s*[·,~–]\s*\d{3}(?![\p{L}\p{N}%]))*`;
const DOCUMENT_REFERENCES = new RegExp(String.raw`\b(?:${DOCUMENT_PREFIXES})${DOCUMENT_ID}`, 'gu');
const API_DOCUMENT_REFERENCES = new RegExp(String.raw`${DOCUMENT_REFERENCES.source}|\b(?:IAPI|JOB)-\d{1,6}\b`, 'gu');
const SEPARATORS = /^[\s,·~–:]+|[\s,·~–:]+$/g;
const GENERATED_NAMES = new Set(['Item table', 'DDD board', 'ERD', 'Sitemap', 'User flow', 'Screen states', 'Mockup']);
const CONTEXT_ID = /^CTX-\d{1,6}$/;
export const DDD_REFERENCE_KINDS = new Set(['policy', 'hotspot', 'command', 'event']);
const DDD_REFERENCE_LABELS = [
  ...[...DDD_REFERENCE_KINDS].map((kind) => `.stk.k-${kind} :is(.nm, .sticky-short-name)`),
  '.leftout li > span:first-child',
].join(', ');

function linkLabels(value) {
  return value.replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, '$1');
}

function finishText(value, fallback) {
  return value.replace(/\(\s*\)|\[\s*\]/g, '')
    .replace(/ {2,}/g, ' ').trim() || fallback;
}

export function reviewText(value, fallback = '') {
  return typeof value === 'string' ? finishText(linkLabels(value).replace(TRACKING, ''), fallback) : fallback;
}

// Unlike a heading's trace ID, a reference in a DDD statement is part of its meaning.
// Resolve only context elements of this drawing; never invent a name for an unknown ID.
export function contextNamesOf(elements) {
  const names = new Map();
  for (const element of elements ?? []) {
    if (element.kind !== 'context' || !CONTEXT_ID.test(element.trace_id)) continue;
    if (element.status === 'removed' || element.status === 'left_out') continue;
    const name = reviewText(element.name);
    if (!name) continue;
    const id = element.trace_id;
    // Conflicting names in a malformed drawing are not a reliable reference.
    names.set(id, names.has(id) && names.get(id) !== name ? null : name);
  }
  return names;
}

export function reviewContextText(value, contextNames, fallback = '') {
  if (typeof value !== 'string') return fallback;
  const text = linkLabels(value);
  let rendered = '', cursor = 0;
  for (const match of text.matchAll(TRACKING)) {
    const before = text.slice(cursor, match.index);
    cursor = match.index + match[0].length;
    if (CONTEXT_ID.test(match[0])) {
      rendered += before + (contextNames.get(match[0]) ?? match[0]);
    } else {
      // Remove an adjacent separator of a dropped tracking ID, not punctuation
      // elsewhere in the author's statement. Prefer the preceding separator.
      let trimmed = before.replace(/\s*[,·/;]\s*$/, '');
      const following = /^\s*[,·/;]\s*/.exec(text.slice(cursor));
      if (following && (before === trimmed || /^(?:[)\]]|$)/.test(text.slice(cursor + following[0].length)))) {
        cursor += following[0].length;
      }
      // A dropped ID at a bracket edge must not leave whitespace inside it.
      const tail = text.slice(cursor);
      if (/^\s*(?:[)\]]|$)/.test(tail) || /[([]\s*$/.test(rendered + trimmed)) {
        trimmed = trimmed.trimEnd();
        cursor += /^\s*/.exec(tail)[0].length;
      }
      rendered += trimmed;
    }
  }
  return finishText(rendered + text.slice(cursor), fallback);
}

export function documentText(value, serverContracts = false) {
  if (typeof value !== 'string') return '';
  const references = serverContracts ? API_DOCUMENT_REFERENCES : DOCUMENT_REFERENCES;
  return reviewText(value.replace(references, ''))
    .replace(/\([\s·,:~–]*\)|\[[\s·,:~–]*\]/g, '')
    .replace(/(?:\s*·\s*){2,}/g, ' · ')
    .replace(SEPARATORS, '');
}

export function documentReferences(value, serverContracts = false) {
  const references = serverContracts ? API_DOCUMENT_REFERENCES : DOCUMENT_REFERENCES;
  return typeof value === 'string' ? value.match(references) ?? [] : [];
}

export function reviewName(diagram, stage = diagram.stage, { stripReferences = true } = {}) {
  const name = reviewText(diagram.name);
  const fileName = ['mockup', 'wireframe_page'].includes(diagram.kind) && /^[\w.-]+\.html?$/i.test(name);
  if (name && name !== stage && stageOf(name)?.id !== stage && !GENERATED_NAMES.has(name) && !fileName) return stripReferences ? name : diagram.name;
  if (diagram.kind === 'ddd_board') return 'DDD 보드';
  if (diagram.kind === 'mockup') return '목업';
  if (diagram.kind === 'wireframe_page') return '와이어프레임';
  if (diagram.kind === 'sitemap') return '사이트맵';
  if (diagram.kind === 'screen_states' && !name) return '화면 설계서';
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
