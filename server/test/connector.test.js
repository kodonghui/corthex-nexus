import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { PassThrough } from 'node:stream';
import { createMcp } from '../src/mcp.js';
import { internal } from '../src/problem.js';
import { startFixture } from '../browser/fixture.js';
import { ROUTES } from '../src/routes.js';
import { createRouter } from '../src/router.js';
import { readDiagram } from '../src/diagram.js';
import { isWrite } from '../src/writes.js';
import { idOf } from '../src/ids.js';
import { localGate, newId, startServer, testStore } from './support.js';
import { checkTables, recordTables } from './tables.js';
import { seed } from './seed.js';

test('connector credential and stateless MCP lifecycle', async (t) => {
  const server = await startFixture();
  t.after(() => server.close());
  const key = () => `"nw_${Array.from(randomBytes(12), b => '0123456789abcdefghjkmnpqrstvwxyz'[b % 32]).join('')}"`;
  const issue = await fetch(`${server.url}/api/connector-credentials`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': key() },
    body: JSON.stringify({ name: 'test connector' }),
  });
  assert.equal(issue.status, 201);
  const { credential, secret } = await issue.json();
  const duplicateName = await fetch(`${server.url}/api/connector-credentials`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': key() }, body: JSON.stringify({ name: ' test connector ' }),
  });
  assert.equal(duplicateName.status, 409);

  assert.match(credential.id, /^cc_/);
  assert.equal(Object.hasOwn(credential, 'last_used_at'), false);
  assert.equal(isWrite(ROUTES.find(route => route.action === 'recordCurrentView')), false);
  assert.equal(isWrite(createRouter(ROUTES)('POST', '/api/current-view').route), false);
  const send = (body, extra = {}) => fetch(`${server.url}/mcp`, {
    method: 'POST', headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-03-26', ...extra },
    body: JSON.stringify(body),
  });
  const initialize = await send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1' } } });
  assert.equal(initialize.status, 200);
  const init = (await initialize.json()).result;
  assert.ok(init.protocolVersion);
  assert.match(init.instructions, /browser tool/i);
  const listing = await send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
  const tools = (await listing.json()).result.tools;
  assert.deepEqual(tools.map(tool => tool.name).sort(), ['add_pin', 'get_current_view', 'get_document', 'get_picture', 'get_project', 'list_pins', 'list_projects'].sort());
  assert.ok(tools.every(tool => /browser tool/i.test(tool.description)));
  assert.ok(tools.every(tool => tool.title && typeof tool.annotations.readOnlyHint === 'boolean' && tool.annotations.destructiveHint === false));
  const result = await send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_projects', arguments: {} } });
  assert.equal(result.status, 200);
  const projects = JSON.parse((await result.json()).result.content[0].text);
  assert.equal(projects.url, 'https://nexus.example.test/p');
  assert.equal(projects.projects.find(item => item.name === 'interaction-demo').url, 'https://nexus.example.test/p/interaction-demo');
  const invoke = async (name, args) => {
    const reply = await send({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name, arguments: args } });
    assert.equal(reply.status, 200);
    return (await reply.json()).result;
  };
  assert.equal((await fetch(`${server.url}/api/current-view`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ device: randomUUID(), path: '/p/interaction-demo', selection: null, visible: true }) })).status, 200);
  const view = JSON.parse((await invoke('get_current_view', {})).content[0].text);
  assert.equal(view.most_recent_visible.url, 'https://nexus.example.test/p/interaction-demo');
  const project = JSON.parse((await invoke('get_project', { project: 'interaction-demo' })).content[0].text);
  assert.equal(project.name, 'interaction-demo');
  assert.equal(project.url, 'https://nexus.example.test/p/interaction-demo');
  assert.equal(project.next_offset, 1);
  assert.equal(project.next_diagram_offset, 0);
  const document = JSON.parse((await invoke('get_document', { project: 'interaction-demo', path: '/items/api' })).content[0].text);
  assert.ok(document.text.includes('API-001'));
  assert.equal(document.url, 'https://nexus.example.test/p/interaction-demo/_/api');
  assert.equal(document.next_offset, null);
  const documents = JSON.parse((await invoke('get_document', { project: 'interaction-demo', stage: 'api' })).content[0].text);
  assert.ok(documents.paths.includes('/items/api'));
  assert.equal(documents.url, document.url);
  assert.equal((await invoke('get_document', { project: 'interaction-demo', path: '/missing' })).isError, true);
  const picture = JSON.parse((await invoke('get_picture', { project: 'interaction-demo', diagram: server.diagram })).content[0].text);
  assert.equal(picture.url, `https://nexus.example.test/p/interaction-demo/_/domain?d=${server.diagram}`);
  assert.ok(picture.elements.some(element => element.key === 'node-0'));
  assert.equal(picture.pin_drawing, picture.drawing.id);
  assert.equal(picture.next_offset, null);
  const pin = { project: 'interaction-demo', diagram: server.diagram, drawing: picture.drawing.id, x: 12, y: 13, note: 'test pin', idempotency_key: key().slice(1, -1) };
  const stale = await invoke('add_pin', { ...pin, drawing: 'dw_00000000000z' });
  assert.equal(stale.isError, true);
  assert.equal(JSON.parse(stale.content[0].text).code, 'document_changed');
  const first = await invoke('add_pin', pin);
  const repeated = await invoke('add_pin', pin);
  assert.deepEqual(first, repeated);
  assert.equal(JSON.parse(first.content[0].text).url, picture.url);
  const pins = JSON.parse((await invoke('list_pins', { project: 'interaction-demo', diagram: server.diagram })).content[0].text);
  assert.equal(pins.url, picture.url);
  assert.equal(pins.pins.filter(item => item.note === 'test pin' && item.author === 'claude').length, 1);
  assert.equal((await send({ jsonrpc: '2.0', id: 4, method: 'tools/list' }, { origin: 'https://example.invalid' })).status, 403);
  assert.equal((await send({ jsonrpc: '2.0', id: 4, method: 'tools/list' }, { 'mcp-protocol-version': '2099-01-01' })).status, 400);
  const malformed = await fetch(`${server.url}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' }, body: '{' });
  assert.equal(malformed.status, 400);
  assert.equal((await malformed.json()).error.code, -32700);
  const wrongType = await fetch(`${server.url}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${secret}`, 'content-type': 'text/plain' }, body: '{}' });
  assert.equal(wrongType.status, 415);
  const tooLarge = await fetch(`${server.url}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' }, body: ' '.repeat(2_097_153) });
  assert.equal(tooLarge.status, 413);
  const wrongCredentialFamily = await fetch(`${server.url}/api/credentials/${credential.id}/revoke`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
  });
  assert.equal(wrongCredentialFamily.status, 404);
  const get = await fetch(`${server.url}/mcp`, { headers: { authorization: `Bearer ${secret}`, accept: 'text/event-stream' } });
  assert.equal(get.status, 405);
  assert.equal(get.headers.get('allow'), 'POST');
  assert.equal((await send({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
  assert.equal((await invoke('confirm_picture', {})).isError, true);
  const revoked = await fetch(`${server.url}/api/connector-credentials/${credential.id}/revoke`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': key() }, body: '{}',
  });
  assert.equal(revoked.status, 200);
  assert.equal((await send({ jsonrpc: '2.0', id: 5, method: 'tools/list' })).status, 401);
});

test('connector credentials stay isolated, expire when revoked, and views stay in memory', async (t) => {
  const db = testStore(t);
  const data = seed(db);
  const space = data.project('demo');
  const diagram = data.diagram(space, { stage: 'domain', kind: 'ddd_board' });
  for (let i = 0; i < 20; i += 1) data.diagram(space, { stage: 'domain', sourceKey: `/pictures/domain-${i}`, kind: 'ddd_board' });
  data.elements(diagram.drawing, [{ key: 'oversize', kind: 'event', name: 'SENTINEL' }, { key: 'after', kind: 'event', name: 'after oversized element' }]);
  const element = readDiagram(db, 'demo', idOf('dg', diagram.id)).elements.find(row => row.key === 'oversize');
  const prefix = JSON.stringify(element).indexOf('SENTINEL');
  const longName = 'a'.repeat((9_999 - prefix % 10_000 + 10_000) % 10_000) + '😀' + 'a'.repeat(19_998) + '😀' + '"'.repeat(80_000);
  db.prepare('UPDATE elements SET name = ? WHERE drawing_id = ? AND element_key = ?').run(longName, diagram.drawing, 'oversize');
  const insertPin = db.prepare('INSERT INTO picture_pins (diagram_id, drawing_id, x, y, note, author, created_at) VALUES (?, ?, 0, 0, ?, ?, ?)');
  for (let i = 0; i < 30; i += 1) insertPin.run(diagram.id, diagram.drawing, '"'.repeat(2000), 'claude', new Date().toISOString());
  const source = '한'.repeat(9_999) + '😀' + '글\n'.repeat(12_000);
  data.document(space, '/source/example.md', 'requirements', source);
  data.document(space, 'docs/03-user-flow/example.md', 'user-flow', 'A real source document');
  const recorder = recordTables(db);
  const local = localGate();
  let time = Date.now();
  const server = await startServer({ store: recorder.store, gate: local.gate, routes: ROUTES, now: () => time, mcpHost: 'example.test' });
  t.after(() => server.close());
  const owner = { 'cf-access-jwt-assertion': local.token(), 'content-type': 'application/json' };
  const key = `"${newId('nw')}"`;
  const request = (method, path, headers, body) => server.send({ method, path, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const issued = await request('POST', '/api/connector-credentials', { ...owner, 'idempotency-key': key }, { name: 'example connector' });
  assert.equal(issued.status, 201);
  const { credential, secret } = issued.json;
  const digest = createHash('sha256').update(secret).digest('hex');
  assert.ok(db.prepare('SELECT secret_digest FROM connector_credentials').get().secret_digest === digest);
  const repeated = await request('POST', '/api/connector-credentials', { ...owner, 'idempotency-key': key }, { name: 'example connector' });
  assert.equal(repeated.status, 200);
  assert.ok(repeated.json.secret === null);
  assert.equal(JSON.stringify(db.prepare('SELECT answer FROM request_keys').all()).includes(secret), false);
  assert.equal((await request('GET', '/api/connector-credentials', owner)).status, 200);
  assert.equal((await request('GET', '/api/projects', { authorization: `Bearer ${secret}` })).status, 401);
  assert.equal((await request('GET', '/api/spaces/interaction-demo/todo', { authorization: `Bearer ${secret}` })).status, 401);
  const rpc = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_current_view', arguments: {} } };
  const headers = { host: 'example.test', authorization: `Bearer ${secret}`, 'content-type': 'application/json' };
  assert.equal((await request('POST', '/mcp', { ...headers, host: 'wrong.example.test' }, rpc)).status, 403);
  assert.equal((await request('POST', '/mcp', { ...headers, origin: 'https://example.test' }, rpc)).status, 403);
  assert.equal((await request('POST', '/mcp', { ...headers, authorization: 'Bearer invalid' }, rpc)).status, 401);
  const unsupported = data.diagram(space, { stage: 'requirements', sourceKey: '/items/requirements', kind: 'item_table' });
  const unsupportedReply = await request('POST', '/mcp', headers, { jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'get_picture', arguments: { project: 'demo', diagram: idOf('dg', unsupported.id) } } });
  const unsupportedPicture = JSON.parse(unsupportedReply.json.result.content[0].text);
  assert.equal(unsupportedPicture.pin_drawing, null);
  const unsupportedPin = await request('POST', '/mcp', headers, { jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'add_pin', arguments: { project: 'demo', diagram: idOf('dg', unsupported.id), drawing: idOf('dw', unsupported.drawing), x: 1, y: 1, note: 'pin', idempotency_key: newId('nw') } } });
  assert.equal(JSON.parse(unsupportedPin.json.result.content[0].text).code, 'diagram_not_found');
  const service = data.diagram(space, { stage: 'service-flow', kind: 'user_flow', sourceKey: 'service.md' });
  data.elements(service.drawing, [{key:'lane',kind:'lane'}, {key:'step',kind:'step',parent:'lane'}]);
  const serviceArgs = {project:'demo',diagram:idOf('dg',service.id)};
  const call = async (name, args) => {
    const response = await request('POST', '/mcp', headers, {jsonrpc:'2.0',id:15,method:'tools/call',params:{name,arguments:args}});
    assert.equal(response.status,200);
    assert.notEqual(response.json.result.isError,true);
    return JSON.parse(response.json.result.content[0].text);
  };
  const servicePicture = await call('get_picture',serviceArgs);
  assert.equal(servicePicture.pin_drawing,idOf('dw',service.drawing));
  await call('add_pin',{...serviceArgs,drawing:servicePicture.pin_drawing,screen:'service:1',x:.5,y:.5,note:'Service action',idempotency_key:newId('nw')});
  const servicePins = await call('list_pins',serviceArgs);
  assert.equal(servicePins.pins[0].screen,'service:1');
  const projectPage = async (offset, diagram_offset) => {
    const response = await request('POST', '/mcp', headers, { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'get_project', arguments: { project: 'demo', offset, diagram_offset } } });
    assert.equal(response.status, 200);
    return JSON.parse(response.json.result.content[0].text);
  };
  const stageFirst = await projectPage(1, 0);
  assert.equal(stageFirst.stages[0].diagrams.length, 20);
  assert.deepEqual([stageFirst.next_offset, stageFirst.next_diagram_offset], [1, 20]);
  const stageLast = await projectPage(stageFirst.next_offset, stageFirst.next_diagram_offset);
  assert.equal(stageLast.stages[0].diagrams.length, 1);
  assert.deepEqual([stageLast.next_offset, stageLast.next_diagram_offset], [2, 0]);
  const removed = data.diagram(space, { stage: 'domain', sourceKey: '/pictures/domain/removed', kind: 'ddd_board', removed: true });
  data.thread(removed, { target: 'diagram' });
  const removedReply = await request('POST', '/mcp', headers, { jsonrpc: '2.0', id: 12, method: 'tools/call', params: { name: 'get_picture', arguments: { project: 'demo', diagram: idOf('dg', removed.id) } } });
  assert.equal(JSON.parse(removedReply.json.result.content[0].text).pin_drawing, null);

  let elementOffset = 0;
  let elementJson = '';
  let pictureOffset = 0;
  let foundAfter = false;
  do {
    const args = { project: 'demo', diagram: idOf('dg', diagram.id), offset: pictureOffset };
    if (elementOffset !== null) args.element_offset = elementOffset;
    const reply = await request('POST', '/mcp', headers, { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'get_picture', arguments: args } });
    assert.equal(reply.status, 200);
    assert.ok(reply.text.length < 150_000);
    assert.notEqual(reply.json.result.isError, true);
    const part = JSON.parse(reply.json.result.content[0].text);
    if (part.element_fragment !== undefined) assert.ok(part.element_fragment.isWellFormed());
    elementJson += part.element_fragment ?? '';
    elementOffset = part.next_element_offset ?? null;
    foundAfter ||= part.elements.some(element => element.key === 'after');
    pictureOffset = part.next_offset;
  } while (pictureOffset !== null);
  assert.ok(JSON.parse(elementJson).name === longName);
  assert.equal(foundAfter, true);
  const listed = await request('POST', '/mcp', headers, { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'get_document', arguments: { project: 'demo', stage: 'user-flow' } } });
  const listedPath = JSON.parse(listed.json.result.content[0].text).paths[0];
  assert.equal(listedPath, 'docs/03-user-flow/example.md');
  const sourceReply = await request('POST', '/mcp', headers, { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'get_document', arguments: { project: 'demo', path: listedPath } } });
  assert.equal(JSON.parse(sourceReply.json.result.content[0].text).text, 'A real source document');
  let offset = 0;
  let joined = '';
  do {
    const body = { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_document', arguments: { project: 'demo', path: '/source/example.md', offset } } };
    const response = await request('POST', '/mcp', headers, body);
    assert.equal(response.status, 200);
    assert.ok(response.text.length < 150_000);
    const part = JSON.parse(response.json.result.content[0].text);
    assert.ok(part.text.isWellFormed());
    joined += part.text;
    offset = part.next_offset;
  } while (offset !== null);
  assert.equal(joined, source);
  offset = 0;
  let pinCount = 0;
  do {
    const body = { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'list_pins', arguments: { project: 'demo', diagram: idOf('dg', diagram.id), offset } } };
    const response = await request('POST', '/mcp', headers, body);
    assert.equal(response.status, 200);
    assert.ok(response.text.length < 150_000);
    const part = JSON.parse(response.json.result.content[0].text);
    pinCount += part.pins.length;
    offset = part.next_offset;
  } while (offset !== null);
  assert.equal(pinCount, 30);
  data.snapshot(space);
  data.drawing(space, diagram.id, { status: 'failed' });
  const failedDrawingReply = await request('POST', '/mcp', headers, { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'get_picture', arguments: { project: 'demo', diagram: idOf('dg', diagram.id) } } });
  const failedPicture = JSON.parse(failedDrawingReply.json.result.content[0].text);
  assert.equal(failedPicture.drawing.status, 'failed');
  assert.equal(failedPicture.pin_drawing, idOf('dw', diagram.drawing));

  const picture = { diagram: 'dg_000000000001', drawing: 'dw_000000000001' };
  const first = { device: randomUUID(), path: '/p/demo/_/domain?view=picture', selection: 'CTX-001', picture, visible: true };
  const second = { device: randomUUID(), path: '/p/demo', selection: null, visible: false };
  assert.equal((await request('POST', '/api/current-view', owner, { ...second, path: '/p/demo/../other' })).status, 400);
  const webDiagram = data.diagram(space, { stage: 'domain', sourceKey: '/pictures/domain/web', kind: 'ddd_board' });
  const webPicture = { diagram: idOf('dg', webDiagram.id), drawing: idOf('dw', webDiagram.drawing) };
  assert.equal((await request('POST', '/api/current-view', owner, { ...first, path: '/p/demo/api/01-domain', picture: webPicture })).status, 400);
  const parts = data.project('parts', { pictures: [{ stage: 'user-flow', key: 'docs/flow.md', part: 'web' }] });
  const keyed = data.diagram(parts, { stage: 'user-flow', sourceKey: 'docs/flow.md', kind: 'user_flow' });
  assert.equal((await request('POST', '/api/current-view', owner, { ...first, path: '/p/parts/web/03-user-flow', picture: { diagram: idOf('dg', keyed.id), drawing: idOf('dw', keyed.drawing) } })).status, 200);
  const staleAddress = { ...first, path: '/p/demo?panel=domain&d=dg_00000000000z' };
  assert.equal((await request('POST', '/api/current-view', owner, staleAddress)).status, 200);
  const staleView = await request('POST', '/mcp', headers, rpc);
  assert.equal(JSON.parse(staleView.json.result.content[0].text).most_recent_visible.url, `https://nexus.example.test/p/demo?panel=domain&d=${picture.diagram}`);
  assert.equal((await request('POST', '/api/current-view', owner, { ...staleAddress, picture: { ...picture, drawing: null } })).status, 200);
  const undrawnView = await request('POST', '/mcp', headers, rpc);
  assert.equal(JSON.parse(undrawnView.json.result.content[0].text).most_recent_visible.url, `https://nexus.example.test/p/demo?panel=domain&d=${picture.diagram}`);
  assert.equal((await request('POST', '/api/current-view', owner, { ...first, path: '/p/demo/_/domain/changes?d=dg_00000000000z', picture })).status, 200);
  const changesView = await request('POST', '/mcp', headers, rpc);
  assert.equal(JSON.parse(changesView.json.result.content[0].text).most_recent_visible.url, `https://nexus.example.test/p/demo/_/domain/changes?d=${picture.diagram}`);
  const multi = data.project('multi', { parts: ['web', 'api'] });
  data.document(multi, '/parts/api/06-api.md', 'api', 'API document');
  data.document(multi, '/items/api', 'api', 'Items');
  const sharedDoc = await request('POST', '/mcp', headers, { jsonrpc: '2.0', id: 22, method: 'tools/call', params: { name: 'get_document', arguments: { project: 'multi', path: '/items/api' } } });
  assert.equal(JSON.parse(sharedDoc.json.result.content[0].text).url, 'https://nexus.example.test/p/multi/_/api');
  const multiDoc = await request('POST', '/mcp', headers, { jsonrpc: '2.0', id: 20, method: 'tools/call', params: { name: 'get_document', arguments: { project: 'multi', path: '/parts/api/06-api.md' } } });
  assert.equal(JSON.parse(multiDoc.json.result.content[0].text).url, 'https://nexus.example.test/p/multi/api/api');
  const missingDoc = await request('POST', '/mcp', headers, { jsonrpc: '2.0', id: 21, method: 'tools/call', params: { name: 'get_document', arguments: { project: 'missing', stage: 'api' } } });
  assert.equal(missingDoc.json.result.isError, true);
  data.project('other');
  assert.equal((await request('POST', '/api/current-view', owner, { ...first, path: '/p/other/_/domain' })).status, 400);
  assert.equal((await request('POST', '/api/current-view', owner, first)).status, 200);
  time += 10_000;
  assert.equal((await request('POST', '/api/current-view', owner, second)).status, 200);
  for (let i = 0; i < 98; i += 1) {
    assert.equal((await request('POST', '/api/current-view', owner, { device: randomUUID(), path: '/p/demo', selection: '\u0000'.repeat(200), visible: false })).status, 200);
  }
  let cursor = null;
  const devices = new Set();
  do {
    const args = cursor === null ? {} : { after: cursor };
    const page = await request('POST', '/mcp', headers, { ...rpc, params: { ...rpc.params, arguments: args } });
    assert.equal(page.status, 200);
    assert.notEqual(page.json.result.isError, true);
    assert.ok(page.text.length < 150_000);
    const data = JSON.parse(page.json.result.content[0].text);
    assert.equal(data.most_recent_visible.device, first.device);
    data.views.forEach(view => devices.add(view.device));
    cursor = data.next_after;
    if (devices.size === 20) assert.equal((await request('POST', '/api/current-view', owner, first)).status, 200);
  } while (cursor !== null && cursor !== undefined);
  assert.equal(devices.size, 100);
  time += 91_000;
  assert.equal((await request('POST', '/api/current-view', owner, first)).status, 200);
  time += 10_000;
  assert.equal((await request('POST', '/api/current-view', owner, second)).status, 200);
  const result = await request('POST', '/mcp', headers, rpc);
  const views = JSON.parse(result.json.result.content[0].text).views;
  assert.equal(views.length, 2);
  assert.equal(views.find(view => view.device === first.device).age_seconds, 10);
  assert.equal(views.find(view => view.device === first.device).drawing, picture.drawing);
  assert.equal(views.find(view => view.device === first.device).stage, 'domain');
  assert.equal(views.find(view => view.device === first.device).screen, 'SCR-145');
  assert.equal(views.find(view => view.device === second.device).visible, false);
  time += 81_000;
  const later = await request('POST', '/mcp', headers, rpc);
  assert.deepEqual(JSON.parse(later.json.result.content[0].text).views.map(view => view.device), [second.device]);
  for (let i = 0; i < 120; i += 1) await request('POST', '/mcp', { ...headers, authorization: 'Bearer invalid' }, rpc);
  assert.equal((await request('POST', '/mcp', { ...headers, authorization: 'Bearer invalid' }, rpc)).status, 429);
  assert.equal((await request('POST', '/mcp', headers, rpc)).status, 200);
  time += 60_000;
  const revoke = await request('POST', `/api/connector-credentials/${credential.id}/revoke`, { ...owner, 'idempotency-key': `"${newId('nw')}"` }, {});
  assert.equal(revoke.status, 200);
  assert.equal((await request('POST', '/mcp', headers, rpc)).status, 401);
  assert.equal(server.logText().includes(secret), false);
  assert.equal(server.logText().includes('CTX-001'), false);
  const connectorLogs = server.logText().trim().split('\n').map(line => JSON.parse(line)).filter(line => Object.hasOwn(line, 'tool'));
  assert.ok(connectorLogs.length > 0 && connectorLogs.every(line => Object.keys(line).sort().join(',') === 'code,tool'));
  checkTables(recorder, 'listConnectorCredentials');
  checkTables(recorder, 'issueConnectorCredential');
  checkTables(recorder, 'revokeConnectorCredential');
  checkTables(recorder, 'recordCurrentView');
});

test('a busy connector cannot spend another connector credential allowance', async (t) => {
  const server = await startFixture();
  t.after(() => server.close());
  async function issue(name) {
    const reply = await fetch(`${server.url}/api/connector-credentials`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': `"${newId('nw')}"` }, body: JSON.stringify({ name }),
    });
    assert.equal(reply.status, 201);
    return reply.json();
  }
  const first = await issue('one');
  const second = await issue('two');
  const send = credential => fetch(`${server.url}/mcp`, {
    method: 'POST', headers: { authorization: `Bearer ${credential.secret}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
  });
  for (let i = 0; i < 120; i += 1) assert.equal((await send(first)).status, 200);
  assert.equal((await send(first)).status, 429);
  assert.equal((await send(second)).status, 200);
  const wrongFamily = await fetch(`${server.url}/api/credentials/${first.credential.id}/revoke`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': `"${newId('nw')}"` }, body: '{}',
  });
  assert.equal(wrongFamily.status, 404);
});

test('connector reports a credential-store outage as a server error without exposing it', async (t) => {
  const db = testStore(t);
  const store = new Proxy(db, { get(target, key) {
    if (key === 'prepare') return sql => {
      if (sql.includes('FROM connector_credentials')) throw new Error('private database failure');
      return target.prepare(sql);
    };
    const value = Reflect.get(target, key, target);
    return typeof value === 'function' ? value.bind(target) : value;
  } });
  const server = await startServer({ store, mcpHost: 'example.test' });
  t.after(() => server.close());
  const response = await server.send({ method: 'POST', path: '/mcp', headers: {
    host: 'example.test', authorization: 'Bearer ' + randomBytes(32).toString('base64url'), 'content-type': 'application/json',
  }, body: '{}' });
  assert.equal(response.status, 500);
  assert.equal(response.text.includes('private database failure'), false);
  const logs = server.logText();
  assert.equal(logs.includes('private database failure'), false);
});

test('connector distinguishes a tool outage from invalid arguments without exposing details', async (t) => {
  const db = testStore(t);
  let failQueries = false;
  let failure = new Error('private database failure');
  const store = new Proxy(db, { get(target, key) {
    if (key === 'prepare') return sql => {
      if (failQueries && sql.includes('FROM connector_credentials')) return { get: () => ({ id: 1, name: 'test', issued_at: '2026-01-01T00:00:00Z', revoked_at: null }) };
      if (failQueries) throw failure;
      return target.prepare(sql);
    };
    const value = Reflect.get(target, key, target);
    return typeof value === 'function' ? value.bind(target) : value;
  } });
  const server = await startServer({ store, mcpHost: 'example.test' });
  t.after(() => server.close());
  failQueries = true;
  const response = await server.send({ method: 'POST', path: '/mcp', headers: {
    host: 'example.test', authorization: 'Bearer ' + randomBytes(32).toString('base64url'), 'content-type': 'application/json',
  }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_projects', arguments: {} } }) });
  assert.equal(response.status, 200);
  assert.equal(JSON.parse(response.json.result.content[0].text).code, 'internal');
  assert.equal(response.text.includes('private database failure'), false);
  assert.equal(server.logText().includes('private database failure'), false);
  assert.equal(JSON.parse(server.logText().trim().split('\n').at(-1)).code, 'internal');
  failure = internal();
  const problemResponse = await server.send({ method: 'POST', path: '/mcp', headers: {
    host: 'example.test', authorization: 'Bearer ' + randomBytes(32).toString('base64url'), 'content-type': 'application/json',
  }, body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_projects', arguments: {} } }) });
  assert.equal(JSON.parse(problemResponse.json.result.content[0].text).code, 'internal');
  assert.equal(JSON.parse(server.logText().trim().split('\n').at(-1)).code, 'internal');
});

test('connector records a disconnected request as aborted without answering', async () => {
  const request = new PassThrough();
  request.headers = { host: 'example.test', authorization: 'Bearer ' + randomBytes(32).toString('base64url'), 'content-type': 'application/json' };
  request.method = 'POST';
  request.socket = {};
  const logs = [];
  let destroyed = false;
  const response = { destroy() { destroyed = true; }, setHeader() {}, writeHead() { throw new Error('must not answer a disconnected client'); } };
  const store = { prepare() { return { get: () => ({ id: 1, name: 'test', issued_at: '2026-01-01T00:00:00Z', revoked_at: null }) }; } };
  const handler = createMcp({ store, settings: { mcpHost: 'example.test' }, now: () => Date.now(), log: item => logs.push(item) });
  const pending = handler(request, response);
  request.emit('close');
  await pending;
  assert.equal(destroyed, true);
  assert.deepEqual(logs, [{ tool: null, code: 'aborted' }]);
});
