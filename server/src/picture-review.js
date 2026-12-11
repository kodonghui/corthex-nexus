// The same review policy drives writes, owner entries and stage passes.
const REVIEW_KINDS = Object.freeze(['ddd_board', 'mockup']);
export const REVIEW_KINDS_SQL = `(${REVIEW_KINDS.map((kind) => `'${kind}'`).join(', ')})`;
export const needsPictureReview = (kind) => REVIEW_KINDS.includes(kind);
// Service diagrams take discussion pins without acquiring the confirmation
// gate of a domain board or mockup.
export const takesPicturePins = (kind, stage) => needsPictureReview(kind) || (kind === 'user_flow' && stage === 'service-flow');
export const isPictureReviewStage = (stage) => stage === 'domain' || stage === 'mockup';
