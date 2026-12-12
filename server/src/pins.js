import { pullRequestLink } from './claims.js';
import { idOf, keyOf } from './ids.js';
import { invalidRequest, Problem } from './problem.js';
import { takesPicturePins } from './picture-review.js';

const LIMIT = 500;
const cache = new WeakMap();

function statementsOf(store) {
  if (cache.has(store)) return cache.get(store);
  const statements = {
    diagram: store.prepare(
      `SELECT d.id, d.kind, d.stage, d.removed_at, p.repository, w.id AS drawing, w.document_version
       FROM project_spaces p LEFT JOIN diagrams d ON d.project_id = p.id AND d.id = ?
       LEFT JOIN drawings w ON w.id = (SELECT max(id) FROM drawings WHERE diagram_id = d.id AND status = 'drawn')
       WHERE p.name = ?`,
    ),
    list: store.prepare(`SELECT * FROM picture_pins WHERE diagram_id = ? ORDER BY closed_at IS NOT NULL, id DESC LIMIT ${LIMIT}`),
    count: store.prepare('SELECT count(*) AS total FROM picture_pins WHERE diagram_id = ? AND closed_at IS NULL'),
    open: store.prepare(
      `SELECT i.*, d.stage, d.kind AS diagram_kind, d.source_key, count(*) OVER () AS total FROM picture_pins i
       JOIN diagrams d ON d.id = i.diagram_id
       WHERE d.project_id = ? AND d.removed_at IS NULL AND i.fixed_at IS NULL ORDER BY i.id LIMIT 5000`,
    ),
    pin: store.prepare('SELECT * FROM picture_pins WHERE id = ? AND diagram_id = ?'),
    serviceElement: store.prepare('SELECT kind, status FROM elements WHERE drawing_id = ? ORDER BY id LIMIT 1 OFFSET ?'),
    add: store.prepare(
      'INSERT INTO picture_pins (diagram_id, drawing_id, x, y, screen, note, author, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    fix: store.prepare('UPDATE picture_pins SET fix_note = ?, fix_pr = ?, fixed_at = ? WHERE id = ? AND fixed_at IS NULL'),
    close: store.prepare('UPDATE picture_pins SET closed_at = ? WHERE id = ? AND fixed_at IS NOT NULL AND closed_at IS NULL'),
  };
  cache.set(store, statements);
  return statements;
}

export function pinBody(row, repository) {
  return {
    id: idOf('pi', Number(row.id)),
    drawing: idOf('dw', Number(row.drawing_id)),
    x: row.x,
    y: row.y,
    screen: row.screen,
    note: row.note,
    author: row.author,
    state: row.closed_at ? 'closed' : row.fixed_at ? 'fixed' : 'open',
    created_at: row.created_at,
    fixed_at: row.fixed_at,
    closed_at: row.closed_at,
    fix_note: row.fix_note,
    pull_request: pullRequestLink(repository, row.fix_pr),
  };
}

function diagramOf(statements, params) {
  const id = keyOf('dg', params.diagram);
  const diagram = statements.diagram.get(id, params.project);
  if (diagram === undefined) throw new Problem('project_not_found');
  if (diagram.id === null || !takesPicturePins(diagram.kind, diagram.stage)) throw new Problem('diagram_not_found');
  return diagram;
}

function fields(body, ...allowed) {
  if (Object.keys(body).some((field) => !allowed.includes(field))) throw invalidRequest('body', 'unexpected field');
}

function note(value, field, max) {
  if (typeof value !== 'string' || value.trim() === '' || [...value].length > max) {
    throw invalidRequest(field, 'a non-empty note within the field limit is required');
  }
  return value.trim();
}

function coordinate(value, field) {
  if (!Number.isFinite(value) || Math.abs(value) > 1_000_000) throw invalidRequest(field, 'a bounded coordinate is required');
  return value;
}

function listPins({ store, params }) {
  const statements = statementsOf(store);
  const diagram = diagramOf(statements, params);
  return { body: { pins: statements.list.all(diagram.id).map((row) => pinBody(row, diagram.repository)) } };
}

function createPin(statements, diagram, body, author, time) {
  fields(body, 'action', 'drawing', 'x', 'y', 'screen', 'note');
  if (diagram.removed_at !== null) throw new Problem('diagram_not_found');
  if (diagram.drawing === null) throw new Problem('not_drawn');
  const drawing = typeof body.drawing === 'string' ? keyOf('dw', body.drawing) : null;
  if (drawing === null) throw invalidRequest('drawing', 'a drawing ID is required');
  if (drawing !== diagram.drawing) throw new Problem('document_changed', undefined, {}, {
    drawing: idOf('dw', Number(diagram.drawing)), version: diagram.document_version,
  });
  const x = coordinate(body.x, 'x');
  const y = coordinate(body.y, 'y');
  const screen = body.screen == null ? null : note(body.screen, 'screen', 200);
  const anchored = screen !== null && /^contexts:(0|[1-9]\d{0,5})$/u.test(screen);
  const serviceAnchor = diagram.stage === 'service-flow' && diagram.kind === 'user_flow'
    && screen !== null && /^service:(0|[1-9]\d{0,5})$/u.test(screen);
  if (screen !== null && diagram.kind !== 'mockup' && !(diagram.kind === 'ddd_board' && (anchored || screen === 'flow')) && !serviceAnchor) {
    throw invalidRequest('screen', 'a DDD board takes contexts:<anchor> or flow; a mockup takes a screen name; a service flow takes service:<element slot>');
  }
  if ((diagram.kind === 'ddd_board' && anchored || serviceAnchor) && (x < 0 || x > 1 || y < 0 || y > 1)) {
    throw invalidRequest('body', 'a card pin uses relative coordinates from zero to one');
  }
  if (serviceAnchor) {
    const element = statements.serviceElement.get(drawing, Number(screen.slice('service:'.length)));
    if (!element || !['step', 'terminal', 'decision', 'document', 'store', 'llm', 'grading', 'arrow'].includes(element.kind)
        || ['removed', 'unreadable', 'left_out'].includes(element.status)) throw invalidRequest('screen', 'a service pin names a displayed action or handoff');
  }
  const text = note(body.note, 'note', 2000);
  if (statements.count.get(diagram.id).total >= LIMIT) throw invalidRequest('body', 'this picture has reached its pin limit');
  return Number(statements.add.run(diagram.id, drawing, x, y, screen, text, author, time).lastInsertRowid);
}

function changePin({ store, params, body, now }, author) {
  const statements = statementsOf(store);
  const diagram = diagramOf(statements, params);
  const time = new Date(now()).toISOString();
  const answer = (id, status, changed) => ({
    status, body: { pin: pinBody(statements.pin.get(id, diagram.id), diagram.repository), changed },
  });
  if (body.action === 'add') return answer(createPin(statements, diagram, body, author, time), 201, true);
  const allowed = author === 'owner' ? 'close' : 'fix';
  if (body.action !== allowed) throw invalidRequest('action', 'this actor cannot perform that action');
  const closing = allowed === 'close';
  fields(body, ...(closing ? ['action', 'pin'] : ['action', 'pin', 'note', 'pull_request']));
  const id = typeof body.pin === 'string' ? keyOf('pi', body.pin) : null;
  const pin = id === null ? undefined : statements.pin.get(id, diagram.id);
  if (pin === undefined) throw invalidRequest('pin', 'no pin has this ID on this picture');
  if (closing) {
    if (pin.fixed_at === null) throw invalidRequest('pin', 'an agent must report a fix before the pin can be closed');
    return answer(id, 200, statements.close.run(time, id).changes === 1);
  }
  const fix = note(body.note, 'note', 2000);
  const pr = body.pull_request ?? null;
  if (pr !== null && (!Number.isSafeInteger(pr) || pr < 1)) throw invalidRequest('pull_request', 'a positive PR number is required');
  return answer(id, 200, statements.fix.run(fix, pr, time, id).changes === 1);
}

export function openPins(store, project) {
  return statementsOf(store).open.all(project);
}

const path = '/api/projects/{project}/diagrams/{diagram}/pins';
const params = { project: 'project_not_found', diagram: 'diagram_not_found' };

export const PIN_ROUTES = Object.freeze([
  { method: 'GET', path, params, action: 'listPicturePins', handle: listPins },
  {
    method: 'POST', path, params, action: 'changeOwnerPin', body: 'json', requestKey: true,
    handle: (context) => changePin(context, 'owner'),
  },
  {
    method: 'POST', path: '/api/spaces/{project}/diagrams/{diagram}/pins', params, action: 'changeAgentPin', body: 'json', requestKey: true,
    handle: (context) => changePin(context, 'claude'),
  },
]);
