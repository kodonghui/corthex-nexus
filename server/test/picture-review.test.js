import assert from 'node:assert/strict';
import { test } from 'node:test';
import { confirmationsChanged } from '../src/entries.js';
import { idOf } from '../src/ids.js';
import { ROUTES } from '../src/routes.js';
import { seed } from './seed.js';
import { localGate, newId, startServer, testStore } from './support.js';
import { checkTables, recordTables } from './tables.js';

const TIME = '2026-11-29T12:00:00.000Z';
const BOARD = { stage: '01-domain', kind: 'ddd_board', sourceKey: '/pictures/01-domain', name: 'DDD board' };

test('the picture review holds pinned notes, enforces actor transitions and makes cancellation durable', async (t) => {
  const db = testStore(t);
  const recorder = recordTables(db);
  const s = seed(db, { time: TIME });
  const project = s.project('review');
  const board = s.diagram(project, BOARD);
  const table = s.diagram(project, { stage: BOARD.stage, kind: 'item_table', sourceKey: '/items/01-domain' });
  const mockup = s.diagram(project, { stage: '09-mockup', kind: 'mockup', sourceKey: 'mockup.html' });
  for (const picture of [board, table, mockup]) confirmationsChanged(db, { project: project.id, diagram: picture.id, time: TIME });
  const gate = localGate();
  const owner = { 'Cf-Access-Jwt-Assertion': gate.token(), 'Sec-Fetch-Site': 'same-origin' };
  const agent = s.agent.headers;
  const server = await startServer({ store: recorder.store, gate: gate.gate, routes: ROUTES });
  t.after(() => server.close());
  const ownerProject = '/api/projects/review';
  const agentProject = '/api/spaces/review';
  const diagram = (root, picture) => `${root}/diagrams/${idOf('dg', picture.id)}`;
  const pins = `${diagram(ownerProject, board)}/pins`;
  const agentPins = `${diagram(agentProject, board)}/pins`;
  const agentTodo = async () => (await server.send({ path: `${agentProject}/todo`, headers: agent })).json;
  const get = async (path) => (await server.send({ path, headers: owner })).json;
  const post = (path, body, headers = owner, key = newId('nw')) => server.send({
    method: 'POST', path, headers: { ...headers, 'Content-Type': 'application/json', 'Idempotency-Key': `"${key}"` },
    body: JSON.stringify(body),
  });
  const addBody = { action: 'add', drawing: idOf('dw', board.drawing), x: 42.5, y: -19, note: 'Clarify this label.' };

  assert.equal((await post(pins, { ...addBody, drawing: idOf('dw', mockup.drawing) })).status, 409);
  for (const drawing of [undefined, 'invalid']) {
    const invalid = await post(pins, { ...addBody, drawing });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.json.code, 'invalid_request');
  }
  assert.equal((await post(pins, addBody, agent)).status, 403);
  const request = newId('nw');
  const added = await post(pins, addBody, owner, request);
  assert.equal(added.status, 201);
  assert.deepEqual((await post(pins, addBody, owner, request)).json, added.json);
  const pin = added.json.pin;
  assert.deepEqual(pin, {
    id: pin.id, drawing: addBody.drawing, x: addBody.x, y: addBody.y, screen: null,
    note: addBody.note, author: 'owner', state: 'open', created_at: pin.created_at,
    fixed_at: null, closed_at: null, fix_note: null, pull_request: null,
  });
  const claude = await post(`${diagram(agentProject, mockup)}/pins`, {
    ...addBody, drawing: idOf('dw', mockup.drawing), screen: 'Settings',
  }, agent);
  assert.equal(claude.status, 201);
  assert.equal(claude.json.pin.author, 'claude');
  assert.equal(claude.json.pin.screen, 'Settings');
  assert.deepEqual((await agentTodo()).pins.map(({ id }) => id), [pin.id, claude.json.pin.id]);

  assert.equal((await post(pins, { action: 'close', pin: pin.id })).status, 400);
  const fix = { action: 'fix', pin: pin.id, note: 'Clarified the label.', pull_request: 7 };
  assert.equal((await post(pins, fix)).status, 400);
  const fixed = await post(agentPins, fix, agent);
  assert.equal(fixed.json.pin.state, 'fixed');
  assert.equal((await post(agentPins, fix, agent)).json.changed, false);
  assert.equal((await post(agentPins, { action: 'close', pin: pin.id }, agent)).status, 400);
  assert.equal((await post(pins, { action: 'close', pin: pin.id })).json.pin.state, 'closed');
  assert.equal((await get(pins)).pins[0].state, 'closed');
  assert.equal((await post(agentPins, { ...fix, pin: idOf('pi', 999999), extra: 1 }, agent)).status, 400);
  assert.equal((await post(agentPins, { ...fix, pin: idOf('pi', 999999) }, agent)).status, 400);
  s.snapshot(project);
  const failed = s.drawing(project, mockup.id, { status: 'failed' });
  confirmationsChanged(db, { project: project.id, diagram: mockup.id, time: TIME });
  assert.equal((await get(ownerProject)).stages.find((row) => row.stage === '09-mockup')?.review, undefined);
  const fallbackPin = await post(`${diagram(ownerProject, mockup)}/pins`, {
    ...addBody, drawing: idOf('dw', mockup.drawing), note: 'Last visible drawing',
  });
  assert.equal(fallbackPin.status, 201);
  assert.equal((await post(`${diagram(ownerProject, mockup)}/pins`, { ...addBody, drawing: idOf('dw', failed) })).status, 409);
  assert.equal((await agentTodo()).pins_total, 2);
  assert.deepEqual((await agentTodo()).pins.map(({ id }) => id), [claude.json.pin.id, fallbackPin.json.pin.id]);

  const ownerTurn = async () => (await get(ownerProject)).stages.find((row) => row.stage === BOARD.stage)?.review;
  assert.equal(await ownerTurn(), 'owner_turn');
  assert.deepEqual((await get('/api/todo')).entries.filter((entry) => entry.kind === 'confirm')
    .map((entry) => entry.diagram), [idOf('dg', board.id)]);
  assert.equal((await post(`${diagram(ownerProject, table)}/confirmation`, { drawing: idOf('dw', table.drawing) })).status, 400);
  const confirm = () => post(`${diagram(ownerProject, board)}/confirmation`, { drawing: addBody.drawing });
  const confirmed = await confirm();
  assert.equal(confirmed.status, 201);
  const confirmation = confirmed.json.confirmation.id;
  assert.equal(await ownerTurn(), undefined);
  assert.equal((await post(`${ownerProject}/confirmations/${confirmation}/cancel`, {})).status, 200);
  assert.equal(await ownerTurn(), 'paused');
  assert.deepEqual((await agentTodo()).paused_confirmations.map(({ id, action }) => [id, action]), [
    [confirmation, 'stop_next_stage_and_return'],
  ]);
  assert.equal((await confirm()).status, 201);
  assert.equal((await agentTodo()).paused_confirmations, undefined);

  // The same drawing can have pins in either reading view, while an older null screen remains valid.
  for (const screen of ['flow']) {
    const added = await post(pins, { ...addBody, screen });
    assert.equal(added.status, 201);
    assert.equal(added.json.pin.screen, screen);
  }
  assert.equal((await post(pins, { ...addBody, screen: 'contexts' })).status, 400);
  const anchored = await post(pins, { ...addBody, screen: 'contexts:12', x: 0.4, y: 0.6 });
  assert.deepEqual([anchored.status, anchored.json.pin.screen, anchored.json.pin.x, anchored.json.pin.y], [201, 'contexts:12', 0.4, 0.6]);
  assert.equal((await post(pins, { ...addBody, screen: 'contexts:12' })).status, 400);
  assert.equal((await post(pins, { ...addBody, screen: 'unknown-view' })).status, 400);
  assert.deepEqual(new Set((await get(pins)).pins.map((entry) => entry.screen)), new Set(['contexts:12', 'flow', null]));

  checkTables(recorder, 'listPicturePins');
  checkTables(recorder, 'changeOwnerPin');
  checkTables(recorder, 'changeAgentPin');
});
