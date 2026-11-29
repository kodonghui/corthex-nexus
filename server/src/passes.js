// Stage passes (SPEC-035, REQ-042, TBL-161) count the active DDD boards or mockups of the stage
// across its parts. Every eligible drawing must have a live recorded confirmation. The last
// confirmation time is the pass time. A stage that has no review pictures does not get a picture pass.
// Cancellation and invalidation mark passes that rested on the confirmation, preserving their history.

import { isPictureReviewStage, needsPictureReview, REVIEW_KINDS_SQL } from './picture-review.js';
import { checkKey, checkTime } from './entries.js';

// The statements of each store, prepared on first use (see credentials.js).
const prepared = new WeakMap();

function statementsOf(store) {
  let statements = prepared.get(store);
  if (statements === undefined) {
    statements = {
      // The active review pictures and their live recorded confirmation times.
      stage: store.prepare(
        `SELECT d.id, (SELECT k.confirmed_at FROM confirmations k
                       WHERE k.diagram_id = d.id AND k.state = 'confirmed' AND k.recorded_at IS NOT NULL) AS recorded
         FROM diagrams d WHERE d.project_id = ? AND d.stage = ? AND d.removed_at IS NULL AND d.kind IN ${REVIEW_KINDS_SQL}`,
      ),
      resting: store.prepare(
        'SELECT 1 AS rests FROM stage_passes WHERE project_id = ? AND stage = ? AND changed_at IS NULL AND passed_at >= ? LIMIT 1',
      ),
      insert: store.prepare('INSERT INTO stage_passes (project_id, stage, passed_at) VALUES (?, ?, ?)'),
      confirmation: store.prepare(
        `SELECT d.stage, d.kind, k.confirmed_at, k.ended_at FROM confirmations k JOIN diagrams d ON d.id = k.diagram_id
         WHERE k.id = ? AND k.project_id = ?`,
      ),
      change: store.prepare(
        `UPDATE stage_passes SET changed_at = ?
         WHERE project_id = ? AND stage = ? AND changed_at IS NULL AND passed_at >= ? AND passed_at <= ?`,
      ),
    };
    prepared.set(store, statements);
  }
  return statements;
}

// Writes the stage's pass when it has passed and no pass rests on its confirmations yet (see the top of this file).
// Returns the pass's passed_at, or null when none was written.
export function passStage(store, { project, stage }) {
  checkKey(project, 'project');
  if (typeof stage !== 'string' || stage === '') throw new TypeError('stage is a stage key');
  const statements = statementsOf(store);
  const diagrams = statements.stage.all(project, stage);
  if (diagrams.length === 0 || diagrams.some((diagram) => diagram.recorded === null)) return null;
  const last = diagrams.map((diagram) => diagram.recorded).sort().at(-1);
  if (statements.resting.get(project, stage, last) !== undefined) return null;
  statements.insert.run(project, stage, last);
  return last;
}

// Marks the passes that rested on the cancelled confirmation changed at time (see the top of this file). Returns how
// many were marked.
export function cancelRecorded(store, { project, confirmation, time }) {
  checkKey(project, 'project');
  checkKey(confirmation, 'confirmation');
  checkTime(time);
  const statements = statementsOf(store);
  const row = statements.confirmation.get(confirmation, project);
  if (row === undefined || row.ended_at === null) throw new TypeError('a cancel is of an ended confirmation of the project');
  if (isPictureReviewStage(row.stage) && !needsPictureReview(row.kind)) return 0;
  return Number(statements.change.run(time, project, row.stage, row.confirmed_at, row.ended_at).changes);
}
