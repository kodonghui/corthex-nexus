// Agent proposals (TASK-438; API-256, API-257, SPEC-014, SPEC-018, SPEC-027): an agent posts a change set laid over a
// drawn picture, and withdraws it while it is still proposed. The server's README, "Proposals", says the same for the
// owner's side.
//
// A proposal is a row of TBL-158 change_sets of origin proposal, state proposed, against the current drawing of one
// diagram (TBL-152), with its steps as rows of TBL-159 changes in order. TBL-158's detail keeps the request under
// ProposalRequest's own names, items, adds, reason, change and source_text, as API-247 reads it (reads.js, TASK-436).
//
// - Where it goes. Only a drawn picture of stage 01, 03, 05, 07 or 08 takes a proposal (the contract's ProposalStage);
//   stage 09 and any other stage get invalid_request on stage. The diagram is the comment's thread's, the one diagram
//   names, or the one diagram of the stage and part that holds every item. An item is held by a readable element of
//   the diagram's current drawing with that trace ID (one drawn as unreadable counts as gone, SPEC-027), or, when no
//   element of the stage's drawings holds it, by the file
//   diagram it names (drawing.js's diagramTraceId), as a comment's item is (comments.js): then the proposal lays over
//   that diagram as a whole, its items keep the ID and mark no element. Items no diagram holds get item_not_found,
//   naming each; items that no single diagram holds all of, or that several hold, get diagram_ambiguous with those
//   diagrams in the stage's order. An item table, a diagram that never drew and a stage and part with no drawn picture
//   get not_drawn. A removed diagram is none of its stage's diagrams (SPEC-027, note 6 of the WBS): named by diagram or
//   reached through the comment's thread, it gets diagram_not_found, and an item only it held is not found.
// - The drawing it is against is the diagram's current one, its last drawn drawing (SPEC-001). A commit other than that
//   drawing's version is refused as document_changed, naming the drawing and its version, unless NEXUS holds the commit
//   and the diagram showed that same drawing at it: a push that left the diagram unchanged did not change its document.
// - Changes. With source_text on stage 03 or 08, whose diagram is one file, NEXUS draws the text with that diagram's own
//   drawer as the file at the diagram's key (drawing.js's drawProposed); a source_path other than that key names no
//   file the drawing reads. On stage 01, 05 or 07 (TASK-466, TASK-470) it reads the text as Markdown, SQL or YAML into
//   the picture the pinned hub would send (domain-picture.js, sql-picture.js, sitemap-picture.js), with the hub's ID
//   prefixes and those of the drawing's own trace IDs, as the file source_path names, and puts it in place of what that
//   file gave the drawing's picture, the one its push sent (picture-merge.js). The files the drawing reads are those
//   its elements name in their where: when they are several, source_path is needed; with one, it may be left out and
//   names that one when sent; with none, the text is the whole picture and source_path is left out. A source_path
//   missing where it is needed, or naming no file the drawing reads, gets invalid_request on source_path, and it is
//   not kept. NEXUS then draws that picture with the diagram's drawer as a push draws it, with the warnings the push
//   kept of the other files and those of the reading. It then compares the two drawings by element key: in the
//   proposed drawing's order, an element only it has is a connect from its detail.from to its detail.to when it is a
//   line or an arrow between two of its elements, and an add otherwise; a line or an arrow that both have but that
//   joins other elements is a remove and then the connect (or add) of the new one; an element with another name is a
//   rename; then each element only the current drawing has, in its order, is a remove. Every other difference, a
//   position or a column among them, makes no change. A text that does not draw gets invalid_request on source_text,
//   naming the line it fails at, and so do Markdown that reads no context, SQL that reads no table, YAML that reads no
//   screen and more than 500 changes. A text's leading byte order mark is not read, as the hub reads a file without it.
// - The thread. Every proposal adds one agent entry to its thread, its change text, and the thread then waits on the
//   owner. With comment, it is that thread, of the stage and part, as a reply's (comments.js's writeOnThread): a closed
//   thread gets thread_closed, and while it waits on the agent, the proposal keeps the claim of its comment entry
//   (claims.js: another session's claim gets claimed) and releases it as done once written. Without comment, the
//   agent's own thread opens on the diagram as a whole at the proposal's drawing. The owner's to-do then holds the
//   thread's question and the proposal (entries.js's threadChanged and changeSetsChanged).
// - Withdrawing (API-257) cancels a proposal that is still proposed and closes the owner's proposal entry as withdrawn;
//   one withdrawn already answers changed false, and one accepted, rejected or reflected gets change_set_state with its
//   state. While the proposal's thread waits on the agent, the withdrawal is a write on its comment entry and keeps its
//   claim. The thread is kept as it is. A proposal on a diagram removed since can still be withdrawn.
//
// Nothing here logs; a proposal's text, its source_text and a session's label are in the store and the answers only
// (rule 5).

import { writeSteps } from './changes.js';
import { keepClaim, sessionOf } from './claims.js';
import { addAgentEntry, boundedText, emptyOf, formOf, onlyFields, openOwnThread, textOf, writeOnThread } from './comments.js';
import { MAX_TRACE_ID, TRACE_ID } from './drawer.js';
import { diagramTraceId, drawProposed, pictureWarnings } from './drawing.js';
import { changeSetsChanged, openAgentEntry, threadChanged } from './entries.js';
import { idOf, keyOf } from './ids.js';
import { fileOf, keepsListLimit, LIST_LIMITS, mergePicture } from './picture-merge.js';
import { idFormat } from './picture-text.js';
import { invalidRequest, Problem } from './problem.js';
import { DIAGRAM_ORDER, projectHead } from './project.js';
import { changeSetOf } from './reads.js';
import { diagramPart } from './todo.js';
import { canonicalStage, oldScreenScope, matchesScreenScope } from '../web/stage-keys.js';

// The contract's ProposalStage; the stages of it whose diagram is one file, which source_text draws; and those whose
// source_text NEXUS reads into the hub's picture (TASK-466, TASK-470; picture-merge.js): the kind of entry the
// picture must hold one of, and the kind of trace ID that the drawing's elements of each kind hold.
const PROPOSAL_STAGES = Object.freeze(['domain', 'user-flow', 'erd', 'wireframe']);
const DRAWN_FROM_TEXT = new Set(['user_flow', 'screen_states']);
const PROPOSAL_KINDS = new Set(['ddd_board', 'erd', 'sitemap', ...DRAWN_FROM_TEXT]);
const READ_FROM_TEXT = new Map([
  ['domain', Object.freeze({ kind: 'context', ids: Object.freeze({ context: 'context', aggregate: 'term', read_model: 'term' }) })],
  ['erd', Object.freeze({ kind: 'table', ids: Object.freeze({ table: 'table' }) })],
  ['wireframe', Object.freeze({ kind: 'screen', ids: Object.freeze({ screen: 'screen' }) })],
]);
const ITEM_TABLE = 'item_table';
// Elements that join two others: a connect when the proposed drawing adds one.
const JOINING = new Set(['line', 'arrow']);
// The contract's limits and forms: ProposalRequest's items, adds and source_text, ChangeSet.changes, Problem.diagrams.
const ITEMS = 50;
const SOURCE_TEXT_LIMIT = 1_000_000;
const SOURCE_PATH = /./su;
const SOURCE_PATH_LIMIT = 300;
const CHANGES = 500;
const AMBIGUOUS_LISTED = 500;
const PART = /^(?:[a-z0-9]+(?:-[a-z0-9]+)*)?$/;
const PART_LENGTH = 100;
const COMMIT = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
const DIAGRAM = /^dg_[0-9a-hjkmnp-tv-z]{12}$/;
const DISCREPANCY = /^nd_[0-9a-hjkmnp-tv-z]{12}$/;
const COMMENT = /^nc_[0-9a-hjkmnp-tv-z]{12}$/;
const FIELDS = new Set([
  'part', 'stage', 'diagram', 'commit', 'discrepancy', 'items', 'reason', 'change', 'adds', 'source_text', 'source_path', 'comment',
]);
// The refusals of source_path, as the contract's examples of API-256 word them.
const PATH_NEEDED = 'source_path is needed: the drawing reads several files';
const PATH_UNKNOWN = 'source_path names no file the drawing reads';

// The statements of each store, prepared on first use (see credentials.js).
const prepared = new WeakMap();

const DIAGRAM_COLUMNS = 'd.id, d.stage, d.source_key, d.legacy_source_key, d.kind, d.name, d.removed_at';

function statementsOf(store) {
  let statements = prepared.get(store);
  if (statements === undefined) {
    statements = {
      project: store.prepare('SELECT id, name, held_commit, repository FROM project_spaces WHERE name = ?'),
      held: store.prepare('SELECT revision FROM snapshots WHERE project_id = ? AND commit_sha = ?'),
      // The stage's diagrams that are not removed, in DIAGRAM_ORDER, as a comment finds them (comments.js).
      stage: store.prepare(
        `SELECT ${DIAGRAM_COLUMNS} FROM diagrams d
         WHERE d.project_id = ? AND d.stage = ? AND d.removed_at IS NULL ORDER BY ${DIAGRAM_ORDER}`,
      ),
      diagram: store.prepare(`SELECT ${DIAGRAM_COLUMNS} FROM diagrams d WHERE d.id = ? AND d.project_id = ?`),
      // The thread with its diagram's columns; id is the diagram's, as in the statements above.
      thread: store.prepare(
        `SELECT h.state, h.waits_on, ${DIAGRAM_COLUMNS} FROM comment_threads h JOIN diagrams d ON d.id = h.diagram_id
         WHERE h.id = ? AND d.project_id = ?`,
      ),
      // The drawing a diagram shows: its last drawn one (SPEC-001). And the one it showed at a revision.
      current: store.prepare("SELECT id, document_version FROM drawings WHERE diagram_id = ? AND status = 'drawn' ORDER BY id DESC LIMIT 1"),
      shownAt: store.prepare(
        `SELECT w.id FROM drawings w JOIN snapshots s ON s.id = w.snapshot_id
         WHERE w.diagram_id = ? AND w.status = 'drawn' AND s.revision <= ? ORDER BY s.revision DESC, w.id DESC LIMIT 1`,
      ),
      // An element drawn as unreadable holds no item: it counts as gone, as after-drawing.js counts it (SPEC-027).
      holds: store.prepare(
        "SELECT 1 AS held FROM elements WHERE drawing_id = ? AND trace_id = ? AND (status IS NULL OR status <> 'unreadable') LIMIT 1",
      ),
      elements: store.prepare('SELECT element_key, trace_id, kind, name, parent_key, status, detail FROM elements WHERE drawing_id = ? ORDER BY id'),
      // A document of the snapshot a drawing was drawn from: its picture, or the snapshot's rest with its checks.
      document: store.prepare(
        `SELECT b.body, f.legacy_stage FROM drawings w JOIN snapshot_files f ON f.snapshot_id = w.snapshot_id AND f.path = ?
         JOIN document_blobs b ON b.sha256 = f.blob_sha256 WHERE w.id = ?`,
      ),
      insertChangeSet: store.prepare(
        `INSERT INTO change_sets (project_id, diagram_id, drawing_id, origin, thread_id, credential_id, state, created_at, detail)
         VALUES (?, ?, ?, 'proposal', ?, ?, 'proposed', ?, ?)`,
      ),
      proposal: store.prepare('SELECT id, diagram_id, origin, thread_id, state FROM change_sets WHERE id = ? AND project_id = ?'),
      withdraw: store.prepare("UPDATE change_sets SET state = 'cancelled', decided_at = ? WHERE id = ? AND state = 'proposed'"),
    };
    prepared.set(store, statements);
  }
  return statements;
}

// The request's fields. Each refusal names the field and never repeats its value (rule 5).

// A list of 1 to 50 different trace IDs (ProposalRequest's items and adds).
function traceIdsOf(body, field, { required = false } = {}) {
  if (!Object.hasOwn(body, field)) {
    if (required) throw invalidRequest(field, `${field} is required`);
    return undefined;
  }
  const value = body[field];
  if (!Array.isArray(value) || value.length < 1 || value.length > ITEMS) {
    throw invalidRequest(field, `${field} is a list of 1 to ${ITEMS} trace IDs`);
  }
  if (!value.every((each) => typeof each === 'string' && each.length <= MAX_TRACE_ID && TRACE_ID.test(each))) {
    throw invalidRequest(field, `${field} holds trace IDs only`);
  }
  if (new Set(value).size !== value.length) throw invalidRequest(field, `${field} names each trace ID once`);
  return value;
}

// API-256's ProposalRequest.
function proposalOf(body) {
  onlyFields(body, FIELDS);
  // source_path comes only with source_text (the contract's if and then).
  if (Object.hasOwn(body, 'source_path') && !Object.hasOwn(body, 'source_text')) {
    throw invalidRequest('source_text', 'source_text is required with source_path');
  }
  const part = formOf(body, 'part', { pattern: PART, length: PART_LENGTH, required: true });
  if (!Object.hasOwn(body, 'stage')) throw invalidRequest('stage', 'stage is required');
  const stage = canonicalStage(body.stage);
  if (!PROPOSAL_STAGES.includes(stage)) {
    throw invalidRequest('stage', `stage is one of ${PROPOSAL_STAGES.join(', ')}; comment on any other stage instead`);
  }
  return {
    part,
    stage,
    screenScope: oldScreenScope(body.stage),
    diagram: formOf(body, 'diagram', { pattern: DIAGRAM, length: 15 }),
    commit: formOf(body, 'commit', { pattern: COMMIT, length: 64 }),
    discrepancy: formOf(body, 'discrepancy', { pattern: DISCREPANCY, length: 15 }),
    comment: formOf(body, 'comment', { pattern: COMMENT, length: 15 }),
    items: traceIdsOf(body, 'items', { required: true }),
    adds: traceIdsOf(body, 'adds'),
    reason: textOf(body, 'reason'),
    change: textOf(body, 'change'),
    sourceText: Object.hasOwn(body, 'source_text') ? sourceTextOf(body.source_text) : undefined,
    sourcePath: formOf(body, 'source_path', { pattern: SOURCE_PATH, length: SOURCE_PATH_LIMIT }),
  };
}

// The proposed document: text of 1 to 1,000,000 characters.
function sourceTextOf(value) {
  const text = boundedText(value, 'source_text', SOURCE_TEXT_LIMIT, { empty: true });
  if (text === '') throw invalidRequest('source_text', 'source_text must not be empty');
  return text;
}

// What TBL-158's detail keeps of a proposal, under ProposalRequest's own names (see the top of this file).
function detailOf(request) {
  return {
    items: request.items,
    ...(request.adds === undefined ? {} : { adds: request.adds }),
    reason: request.reason,
    change: request.change,
    ...(request.sourceText === undefined ? {} : { source_text: request.sourceText }),
  };
}

function projectOf(statements, name) {
  const row = statements.project.get(name);
  if (row === undefined) throw new Problem('project_not_found');
  return { id: Number(row.id), name: row.name, held_commit: row.held_commit, repository: row.repository };
}

const timeNow = (now) => new Date(now()).toISOString();

const itemNotFound = (items) => new Problem('item_not_found', undefined, {}, { items });

// diagram_ambiguous, naming the diagrams in the stage's order.
const ambiguous = (found) => new Problem('diagram_ambiguous', undefined, {}, {
  diagrams: found.slice(0, AMBIGUOUS_LISTED).map(({ row }) => idOf('dg', Number(row.id))),
});

// The comment's thread, of the stage and part, open and on a diagram that is not removed (see the top of this file):
// { id, diagram }, keys.
function threadOf(statements, project, request, inPart) {
  const key = keyOf('nc', request.comment);
  const row = key === null ? undefined : statements.thread.get(key, project.id);
  if (row === undefined || row.stage !== request.stage || !inPart(row)) throw new Problem('comment_not_found');
  if (row.removed_at !== null) throw new Problem('diagram_not_found');
  if (row.state === 'closed') throw new Problem('thread_closed');
  const diagram = Number(row.id);
  if (request.diagram !== undefined && keyOf('dg', request.diagram) !== diagram) {
    throw invalidRequest('diagram', 'diagram names another diagram than the comment\'s thread is on');
  }
  return { id: key, diagram };
}

// The diagram the proposal lays over and the drawing it is against (see the top of this file): { diagram, drawing },
// diagram a row of TBL-151 and drawing { id, document_version }.
function placeOf(statements, project, request, thread, inPart) {
  const holds = (drawing, item) => statements.holds.get(Number(drawing.id), item) !== undefined;
  let row;
  if (thread !== null) {
    row = statements.diagram.get(thread.diagram, project.id);
  } else if (request.diagram !== undefined) {
    const key = keyOf('dg', request.diagram);
    row = key === null ? undefined : statements.diagram.get(key, project.id);
    if (row === undefined || row.removed_at !== null || row.stage !== request.stage || !inPart(row)) {
      throw new Problem('diagram_not_found');
    }
  }
  if (row !== undefined) {
    const drawing = !PROPOSAL_KINDS.has(row.kind) ? null : statements.current.get(Number(row.id)) ?? null;
    if (drawing === null) throw new Problem('not_drawn');
    const missing = request.items.filter((item) => !holds(drawing, item) && diagramTraceId(row) !== item);
    if (missing.length > 0) throw itemNotFound(missing);
    return { diagram: row, drawing };
  }

  // The items pick the one drawn picture of the stage and part that holds them all.
  let drawn = statements.stage.all(project.id, request.stage)
    .filter((each) => PROPOSAL_KINDS.has(each.kind) && inPart(each))
    .map((each) => ({ row: each, drawing: statements.current.get(Number(each.id)) ?? null }))
    .filter(({ drawing }) => drawing !== null);
  if (drawn.length === 0) throw new Problem('not_drawn');
  // Current wireframe merges two old scopes. The same SCR may appear in
  // both the sitemap and its Markdown definition. The hub supplies the
  // proposed repository path, not a diagram ID, so intersect by source
  // before looking up the items. The path never overrides an explicit
  // diagram, comment thread, part or old screen scope.
  if (request.stage === 'wireframe' && request.screenScope === null && request.sourcePath !== undefined) {
    const exact = drawn.filter(({ row }) => row.kind === 'screen_states' && row.source_key === request.sourcePath);
    drawn = exact.length ? exact : drawn.filter(({ row, drawing }) => {
      if (row.kind !== 'sitemap') return false;
      try {
        return readFiles(statements.elements.all(Number(drawing.id)).map((element) => ({
          ...element, detail: parseDetail(element.detail),
        }))).has(request.sourcePath);
      } catch (error) {
        // Corrupt historical detail cannot establish that a source belongs
        // to this drawing. Do not route a proposal through that evidence.
        if (!(error instanceof SyntaxError)) throw error;
        return false;
      }
    });
    if (!drawn.length) throw invalidRequest('source_path', PATH_UNKNOWN);
  }
  const holders = new Map(request.items.map((item) => {
    const holding = drawn.filter(({ drawing }) => holds(drawing, item));
    return [item, holding.length > 0 ? holding : drawn.filter(({ row: each }) => diagramTraceId(each) === item)];
  }));
  const missing = request.items.filter((item) => holders.get(item).length === 0);
  if (missing.length > 0) throw itemNotFound(missing);
  const all = drawn.filter((each) => request.items.every((item) => holders.get(item).includes(each)));
  if (all.length === 1) return { diagram: all[0].row, drawing: all[0].drawing };
  throw ambiguous(all.length > 1 ? all : drawn.filter((each) => request.items.some((item) => holders.get(item).includes(each))));
}

// A commit the proposal is drawn against: the drawing's version, or a commit NEXUS holds at which the diagram showed the
// same drawing. Any other is document_changed.
function checkCommit(statements, project, diagram, drawing, commit) {
  if (commit === undefined || commit === drawing.document_version) return;
  const held = statements.held.get(project.id, commit);
  const shown = held === undefined ? undefined : statements.shownAt.get(Number(diagram.id), Number(held.revision));
  if (shown !== undefined && Number(shown.id) === Number(drawing.id)) return;
  throw new Problem('document_changed', undefined, {}, { drawing: idOf('dw', Number(drawing.id)), version: drawing.document_version });
}

const nameOrNone = (name) => (name === '' ? null : name);
const BYTE_ORDER_MARK = /^\uFEFF/u;
// The snapshot's rest, which keeps its checks (snapshot.js), and as many warnings as a drawer gets (drawing.js).
const REST = '/snapshot';
const CURRENT_REST = '/snapshot/0.4';
const MAX_WARNINGS = 500;

// A JSON document of the snapshot the drawing was drawn from, or null when it holds none.
function documentOf(statements, drawing, path) {
  return parseDocument(statements.document.get(path, Number(drawing.id)));
}

function parseDocument(row) {
  if (row === undefined) return null;
  try {
    return JSON.parse(row.body);
  } catch {
    return null;
  }
}

// What the hub says of a file it did not read: one past its limit of files, or an object it could not read. Such a
// file's warning is a left_out element of the drawing, but the drawing does not read the file.
const NOT_READ = /^(?:first of [0-9]+ (?:supported sources omitted|files not read) after |source object is unreadable)/u;

function parseDetail(text) {
  const detail = text === null ? null : JSON.parse(text);
  return detail !== null && typeof detail === 'object' && !Array.isArray(detail) ? detail : {};
}

function readFiles(elements) {
  return new Set(elements
    .filter((element) => !(element.status === 'left_out' && NOT_READ.test(element.name)))
    .map(({ detail }) => fileOf(detail.where))
    .filter((file) => file !== null));
}

// The proposed drawing of a text on stage 01, 05 or 07 (see the top of this file), as drawProposed gives it, or
// { failure: { line, says } } for a text that does not read, or that leaves the picture no context, table or screen.
// Refuses source_path when the drawing's elements name several files and it is missing, and when it names none of
// the files they name.
function readProposed(statements, request, diagram, drawing, current) {
  const reader = READ_FROM_TEXT.get(diagram.stage);
  const files = readFiles(current);
  if (request.sourcePath === undefined && files.size > 1) throw invalidRequest('source_path', PATH_NEEDED);
  if (request.sourcePath !== undefined && !files.has(request.sourcePath)) throw invalidRequest('source_path', PATH_UNKNOWN);
  const [named = diagram.source_key] = files;
  const file = request.sourcePath ?? named;
  // The prefixes of the drawing's own trace IDs, which the project's ID formats may name, by the kind each holds.
  const prefixes = current
    .filter((element) => Object.hasOwn(reader.ids, element.kind) && typeof element.trace_id === 'string')
    .map((element) => [element.trace_id.split('-')[0], reader.ids[element.kind]]);
  // The drawing's picture and what the hub left out of it, as the push gave them; with no file named, the text is all.
  // The merge checks a whole list's limit again, so the push's check of one stays only when the hub's cut may lie in a
  // file the text does not replace (picture-merge.js's keepsListLimit).
  const limits = LIST_LIMITS.get(diagram.stage);
  const source = files.size > 0 ? statements.document.get(diagram.source_key, Number(drawing.id)) : undefined;
  const picture = parseDocument(source);
  // New pictures added to a completed revision use its current warnings.
  // An interpreted picture retained from the earlier format still describes
  // the original drawing, so its original checks must also stay with it.
  const rest = source?.legacy_stage ? documentOf(statements, drawing, REST)
    : documentOf(statements, drawing, CURRENT_REST) ?? documentOf(statements, drawing, REST);
  const kept = picture === null ? [] : pictureWarnings(rest?.checks, diagram.stage, request.part)
    .filter((warning) => (limits.has(warning.detail) ? keepsListLimit(picture, file, warning) : warning.path !== file));
  // A push reads a file without its byte order mark: the hub decodes it as utf-8-sig.
  const text = request.sourceText.replace(BYTE_ORDER_MARK, '');
  const read = mergePicture(diagram.stage, picture, file, text, { ids: idFormat(prefixes), part: request.part });
  if (read.failure !== null && read.failure !== undefined) return { failure: { line: read.failure.line } };
  if (read.empty) return { failure: { line: null, says: `source_text reads no ${reader.kind}` } };
  // A table's limit that the merge checks again, as the push did for a table of another file, comes once, and a whole
  // list's limit that the push's check keeps comes as the push gave it.
  const keptLimits = new Set(kept.filter((warning) => limits.has(warning.detail)).map((warning) => warning.detail));
  const fresh = pictureWarnings(read.checks, diagram.stage, request.part).filter((warning) => !keptLimits.has(warning.detail));
  const same = (a, b) => a.path === b.path && a.line === b.line && a.detail === b.detail;
  return drawProposed({
    stage: diagram.stage, part: request.part, kind: diagram.kind, key: null, source: file, text: JSON.stringify(read.picture),
    warnings: [...kept.filter((warning) => !fresh.some((each) => same(each, warning))), ...fresh].slice(0, MAX_WARNINGS),
  });
}

// The changes a proposed document makes to the drawing (see the top of this file): each { op, element, name, target }.
function changesOf(statements, request, diagram, drawing) {
  if (request.sourceText === undefined) return [];
  if (!DRAWN_FROM_TEXT.has(diagram.kind) && !READ_FROM_TEXT.has(diagram.stage)) return [];
  const current = statements.elements.all(Number(drawing.id)).map((element) => ({
    ...element, detail: parseDetail(element.detail),
  }));
  if (DRAWN_FROM_TEXT.has(diagram.kind) && request.sourcePath !== undefined && request.sourcePath !== diagram.source_key) {
    throw invalidRequest('source_path', PATH_UNKNOWN);
  }
  const proposed = DRAWN_FROM_TEXT.has(diagram.kind)
    ? drawProposed({
      stage: diagram.stage, part: request.part, kind: diagram.kind, key: diagram.source_key, text: request.sourceText.replace(BYTE_ORDER_MARK, ''),
    })
    : readProposed(statements, request, diagram, drawing, current);
  if (proposed === null) return [];
  if (proposed.failure !== undefined) {
    const { line, says = 'source_text does not draw' } = proposed.failure;
    throw invalidRequest('source_text', line === null ? says : `${says} at its line ${line}`);
  }
  // The context view replaces old per-command aggregate keys. A proposal against an older, persisted drawing
  // must not propose these layout-only key changes, nor treat a derived policy candidate as a confirmed dependency.
  const sourceElement = (element) => element.kind !== 'dependency' || element.detail.kind !== 'candidate';
  const comparable = proposed.elements.filter(sourceElement);
  const aggregateKey = (parent, name) => JSON.stringify([parent, name.normalize('NFC').replace(/\s+/g, '').toUpperCase().toLowerCase()]);
  const aggregateByName = new Map(comparable.filter((element) => element.kind === 'aggregate')
    .map((element) => [aggregateKey(element.parent, element.name), element]));
  const before = new Map();
  for (const element of current.filter(sourceElement)) {
    const group = element.kind === 'aggregate' && element.detail.card !== true
      ? aggregateByName.get(aggregateKey(element.parent_key, element.name)) : undefined;
    const key = group?.key ?? element.element_key;
    if (!before.has(key)) before.set(key, group ? { ...element, element_key: key, name: group.name } : element);
  }
  const after = new Set(comparable.map((element) => element.key));
  const changes = [];
  for (const element of comparable) {
    const was = before.get(element.key);
    const { from, to } = element.detail;
    const joining = JOINING.has(element.kind);
    const made = joining && after.has(from) && after.has(to) && from !== to
      ? { op: 'connect', element: from, name: nameOrNone(element.name), target: to }
      : { op: 'add', element: element.key, name: nameOrNone(element.name), target: null };
    if (was === undefined) {
      changes.push(made);
    } else if (joining && JOINING.has(was.kind) && (was.detail.from !== from || was.detail.to !== to)) {
      // A line that now joins other elements under the same key, as an ERD line keyed by its table and columns whose
      // foreign key references another table: the old line goes, and then the new one comes.
      changes.push({ op: 'remove', element: element.key, name: null, target: null }, made);
    } else if (was.name !== element.name) {
      changes.push({ op: 'rename', element: element.key, name: element.name, target: null });
    }
  }
  for (const element of before.values()) {
    if (!after.has(element.element_key)) changes.push({ op: 'remove', element: element.element_key, name: null, target: null });
  }
  if (changes.length > CHANGES) throw invalidRequest('source_text', `source_text makes more than ${CHANGES} changes`);
  return changes;
}

// API-256: an agent's proposal, laid over a drawn picture and put on the owner's to-do (SPEC-018).
function makeProposal({ store, params, request: incoming, body, credential, now }) {
  const session = sessionOf(incoming.headers, { required: true });
  const request = proposalOf(body);
  const statements = statementsOf(store);
  const project = projectOf(statements, params.project);
  if (request.part !== '' && !projectHead(store, project).parts.includes(request.part)) throw new Problem('part_not_found');
  // NEXUS v3 opens no discrepancies, so none is ever found.
  if (request.discrepancy !== undefined) throw new Problem('discrepancy_not_found');
  const parts = new Map();
  const inPart = (row) => matchesScreenScope(row, request.screenScope) && diagramPart(store, { id: Number(row.id), stage: row.stage, kind: row.kind, source_key: row.source_key }, parts)
    === request.part;
  const thread = request.comment === undefined ? null : threadOf(statements, project, request, inPart);
  const { diagram, drawing } = placeOf(statements, project, request, thread, inPart);
  checkCommit(statements, project, diagram, drawing, request.commit);
  const changes = changesOf(statements, request, diagram, drawing);
  const time = timeNow(now);
  const detail = JSON.stringify(detailOf(request));
  const write = (threadKey) => {
    const { lastInsertRowid } = statements.insertChangeSet.run(
      project.id, Number(diagram.id), Number(drawing.id), threadKey, credential.key, time, detail,
    );
    const key = Number(lastInsertRowid);
    writeSteps(store, { changeSet: key, steps: changes });
    addAgentEntry(store, { thread: threadKey, credential: credential.key, text: request.change, detail: {}, time });
    changeSetsChanged(store, { project: project.id, diagram: Number(diagram.id), time });
    return key;
  };
  let key;
  if (thread === null) {
    const own = openOwnThread(store, { diagram: Number(diagram.id), drawing: Number(drawing.id), time });
    key = write(own);
    threadChanged(store, { project: project.id, thread: own, time });
  } else {
    key = writeOnThread(store, { project, thread, session, credential, time }, () => write(thread.id));
  }
  return { status: 201, body: changeSetOf(store, project, key) };
}

// API-257: the agent withdraws its proposal while it is proposed (SPEC-018); withdrawn again, changed false.
function withdrawProposal({ store, params, request, body, credential, now }) {
  const session = sessionOf(request.headers, { required: true });
  emptyOf(body);
  const statements = statementsOf(store);
  const project = projectOf(statements, params.project);
  const key = keyOf('np', params.proposal);
  const row = key === null ? undefined : statements.proposal.get(key, project.id);
  if (row === undefined || row.origin !== 'proposal') throw new Problem('proposal_not_found');
  if (row.state === 'cancelled') return { body: { proposal: changeSetOf(store, project, key), changed: false } };
  if (row.state !== 'proposed') {
    throw new Problem('change_set_state', `the change set is ${row.state}; only a proposed one can be withdrawn`, {}, { state: row.state });
  }
  const time = timeNow(now);
  // While the thread waits on the agent, the withdrawal is a write on its comment entry.
  const open = openAgentEntry(store, { project: project.id, prefix: 'nc', key: Number(row.thread_id) });
  if (open !== null) keepClaim(store, { project: project.id, entry: Number(open.id), session, credential: credential.key, time });
  statements.withdraw.run(time, key);
  changeSetsChanged(store, { project: project.id, diagram: Number(row.diagram_id), time });
  return { body: { proposal: changeSetOf(store, project, key), changed: true } };
}

// The routes of API-256 and API-257 (see router.js), of the agent family, each with its JSON body and request key
// (rule 3).
const WRITE = Object.freeze({ method: 'POST', body: 'json', requestKey: true });

export const PROPOSAL_ROUTES = Object.freeze([
  { ...WRITE, path: '/api/spaces/{project}/proposals', action: 'makeProposal', params: { project: 'project_not_found' }, handle: makeProposal },
  {
    ...WRITE,
    path: '/api/spaces/{project}/proposals/{proposal}/withdraw',
    action: 'withdrawProposal',
    params: { project: 'project_not_found', proposal: 'proposal_not_found' },
    handle: withdrawProposal,
  },
]);
