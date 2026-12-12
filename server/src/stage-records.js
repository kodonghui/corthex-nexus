// Project the held snapshot's original evidence into the current stage table.
// Do not rewrite the document blobs: they are evidence for historical drawings
// and approval records. A projection never creates a new checkpoint.
import { canonicalStage, LEGACY_STAGES } from '../web/stage-keys.js';

const states = ['unknown', 'not_started', 'in_progress', 'skipped', 'done'];
const object = (value) => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const text = (value) => typeof value === 'string' && value.trim().length > 0;
const pathText = (value) => typeof value === 'string' && value.length <= 300 && text(value);
const boundedText = (value, max) => typeof value === 'string' && value.length <= max * 2 &&
  text(value) && (value.length <= max || [...value].length <= max);
const approvalText = (value) => boundedText(value, 2000);
const roleText = (value) => boundedText(value, 120);
const stateOf = (record) => states.includes(record.state) ? record.state : 'unknown';
const legacyFor = (stage) => Object.keys(LEGACY_STAGES).find((key) => LEGACY_STAGES[key] === stage);
const date = (value) => {
  if (!text(value) || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
};

function checkpoints(record, stage, legacy = null) {
  const result = [];
  for (const given of Array.isArray(record.checkpoints) ? record.checkpoints : []) {
    const item = object(given);
    if (!approvalText(item.approved) || !roleText(item.by) || !date(item.date)) continue;
    const former = legacy ?? item.legacy;
    if (former !== undefined && former !== null && (typeof former !== 'string' || !Object.hasOwn(LEGACY_STAGES, former)
        || canonicalStage(former) !== stage)) continue;
    const fields = Object.fromEntries(['approved', 'date', 'by', 'where', 'nexus']
      .filter((name) => text(item[name])).map((name) => [name, item[name]]));
    result.push({ ...fields, ...(former ? { legacy: former } : {}) });
  }
  // A device-status fallback has only the approval and calendar date. Never
  // invent a role or URL for it, or duplicate a structured checkpoint.
  if (!Object.hasOwn(record, 'checkpoints') && approvalText(record.checkpoint) && date(record.checkpoint_date)) {
    result.push({ approved: record.checkpoint, date: record.checkpoint_date, ...(legacy ? { legacy } : {}) });
  }
  return result;
}
// A device-status record can be unpartitioned even when the project
// declares parts. Keep that evidence at the common (project-wide) scope;
// do not manufacture approval records for every declared part.
const partRecord = (record, part, parts) => part ? object(object(record.parts)[part])
  : parts.length && Object.hasOwn(record, 'parts') ? {} : record;
const source = (record) => pathText(record.source) ? { source: record.source } : {};
const count = (value) => Number.isSafeInteger(value) && value >= 0;
// The source metadata is common to all parts. Project only the scalar source
// fields and bounded omission counts, not arbitrary nested snapshot values.
// The original rest document keeps every member as received.
function screenMetadata(record) {
  const entries = [];
  for (const key of ['source', 'source_state', 'repo']) if (pathText(record[key])) entries.push([key, record[key]]);
  for (const key of ['default_source', 'skip', 'read']) if (typeof record[key] === 'boolean') entries.push([key, record[key]]);
  for (const key of ['files', 'items']) if (count(record[key])) entries.push([key, record[key]]);
  const skipped = Object.entries(object(record.skipped)).filter(([key, value]) => key.length <= 40 && count(value)).slice(0, 32);
  if (skipped.length) entries.push(['skipped', Object.fromEntries(skipped)]);
  return Object.fromEntries(entries);
}
const lessAdvanced = (one, two) => {
  if (one === 'done' && two === 'done') return 'done';
  if (one === 'skipped' && two === 'skipped') return 'skipped';
  if (one === 'unknown' || two === 'unknown') return 'unknown';
  if (one === 'not_started' || two === 'not_started') return 'not_started';
  return 'in_progress';
};
const verifiedState = (record, evidence) => stateOf(record) === 'done' && !evidence.length ? 'in_progress' : stateOf(record);

export function stageRecord(rest, stage, part, parts) {
  const stages = object(rest?.stages);
  const current = rest?.schema === 'corthex-hub/0.4';
  // Even an old payload with empty stage metadata never supplied service flow.
  if (!current && stage === 'service-flow' && ['corthex-hub/0.2', 'corthex-hub/0.3'].includes(rest?.schema)) {
    return { record_state: 'unknown', legacy_unsupplied: true };
  }
  if (!current && !Object.keys(stages).length) return {};
  if (!current && stage === 'brief') {
    const path = stages['02-prd']?.brief;
    // Old hubs generally did not send the brief path. No path or checkpoint
    // is guessed when it is absent.
    return { ...(pathText(path) ? { source: path } : {}), record_state: 'unknown' };
  }
  if (!current && stage === 'integration') return { record_state: 'unknown', legacy_unsupplied: true };
  if (!current && stage === 'wireframe') {
    const sitemap = object(stages['07-sitemap']), screens = object(stages['08-screen-states']);
    const navigation = partRecord(sitemap, part, parts), definitions = partRecord(screens, part, parts);
    const navApprovals = checkpoints(navigation, stage, '07-sitemap');
    const scrApprovals = checkpoints(definitions, stage, '08-screen-states');
    const combined = lessAdvanced(verifiedState(navigation, navApprovals), verifiedState(definitions, scrApprovals));
    return {
      ...source(sitemap), ...(pathText(screens.source) ? { screens: screens.source } : {}),
      ...(Object.keys(screens).length ? { screen_source: screenMetadata(screens) } : {}),
      record_state: combined, checkpoints: [...navApprovals, ...scrApprovals],
    };
  }
  const legacy = current ? null : legacyFor(stage);
  const record = object(stages[current ? stage : legacy]);
  const entry = partRecord(record, part, parts);
  const approvals = checkpoints(entry, stage, legacy);
  let state = verifiedState(entry, approvals);
  if (current && stage === 'wireframe' && state === 'done' && approvals.every((item) => item.legacy)
      && !['07-sitemap', '08-screen-states'].every((key) => approvals.some((item) => item.legacy === key))) {
    state = 'in_progress';
  }
  return {
    ...source(record),
    ...(stage === 'wireframe' && pathText(record.screens) ? { screens: record.screens } : {}),
    ...(stage === 'wireframe' && Object.keys(object(record.screen_source)).length ? { screen_source: screenMetadata(record.screen_source) } : {}),
    record_state: state, checkpoints: approvals,
  };
}
