// Titles and notes can carry tracking details from older snapshots. Keep them in the API and link targets.
const TRACKING = /https?:\/\/[^\s<>)\]]+|\b(?:CTX|TERM|REQ|SPEC|FL|SCR|API|TBL|DEC|TASK|TC|BUG|H|SCENE|NFR)-\d{1,6}\b|\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b|\b(?:dg|dw|nc|nk|np|pi)_[0-9a-hjkmnp-tv-z]{12}\b/g;

export function reviewText(value, fallback = '') {
  if (typeof value !== 'string') return fallback;
  return value.replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, '$1')
    .replace(TRACKING, '').replace(/\(\s*\)|\[\s*\]/g, '')
    .replace(/ {2,}/g, ' ').trim() || fallback;
}

export function reviewName(diagram) {
  if (diagram.kind === 'ddd_board') return 'DDD 보드';
  if (diagram.kind === 'mockup') return '목업';
  return reviewText(diagram.name, '그림');
}

export function cleanReviewTree(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.data.replace(TRACKING, '');
    if (text !== node.data) node.data = text;
  }
}
