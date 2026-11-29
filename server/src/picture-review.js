// The same review policy drives writes, owner entries and stage passes.
const REVIEW_KINDS = Object.freeze(['ddd_board', 'mockup']);
export const REVIEW_KINDS_SQL = `(${REVIEW_KINDS.map((kind) => `'${kind}'`).join(', ')})`;
export const needsPictureReview = (kind) => REVIEW_KINDS.includes(kind);
export const isPictureReviewStage = (stage) => stage === '01-domain' || stage === '09-mockup';
