import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { migrate, readMigrations } from '../src/store.js';
import { readProject } from '../src/project.js';
import { ROUTES } from '../src/routes.js';
import { createPages } from '../src/pages.js';
import { diagramTraceId } from '../src/drawing.js';
import { readSnapshot, STAGES, FORMATS } from '../src/snapshot.js';
import { LEGACY_STAGES } from '../web/stage-keys.js';
import { canonicalPageHref, parseAddress } from '../web/address.js';
import { STAGES as WEB_STAGES } from '../web/stages.js';
import { rollbackStageKeys, stageKeyConflicts } from '../../tools/stage_keys.mjs';
import { seed } from './seed.js';
import { localGate, newId, startServer } from './support.js';
import { contract, validate } from './contract.js';

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/hub04/${name}.json`, import.meta.url)));
const currentKeys = ['brief', 'domain', 'requirements', 'user-flow', 'service-flow', 'wireframe', 'functional-spec', 'erd', 'api',
  'integration', 'wbs', 'mockup', 'development', 'qa', 'presentation'];
const schema = { $ref: '#/components/schemas/Snapshot' };
const migrations = readMigrations();
const tables = (db) => Object.fromEntries(db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name <> 'sqlite_sequence' ORDER BY name").all()
  .map(({ name }) => [name, db.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all()]));
const row = (project, stage, part = '') => project.stages.find((item) => item.stage === stage && item.part === part);

test('all fifteen server, browser and API keys have the same order', () => {
  assert.deepEqual(STAGES, currentKeys);
  assert.deepEqual(WEB_STAGES.map((stage) => stage.id), currentKeys);
  assert.deepEqual(WEB_STAGES.map((stage) => Number(stage.number)), currentKeys.map((_, i) => i + 1));
  assert.deepEqual(contract.components.schemas.Stage.enum, currentKeys);
  assert.deepEqual(Object.values(LEGACY_STAGES), ['domain', 'requirements', 'user-flow', 'functional-spec',
    'erd', 'api', 'wireframe', 'wireframe', 'mockup', 'wbs', 'development', 'qa', 'presentation']);
});

test('stage labels keep the standard names separate from their explanations', () => {
  assert.deepEqual(WEB_STAGES.map((stage) => stage.name), [
    '기획서', '도메인 탐색', '요구사항·정책', '사용자 흐름', '서비스 흐름', '와이어프레임', '기능 명세', 'ERD',
    'API', '통합 명세', 'WBS', '목업', '개발', 'QA', '발표',
  ]);
  assert.deepEqual(WEB_STAGES.map((stage) => stage.title), [
    '제품 기획서', '업무 흐름과 용어', '요구사항과 정책', '사용 순서', '고객·직원·시스템이 하는 일', '화면 구조와 화면 설계서', '기능별 동작',
    '데이터 관계도', 'API 계약', '기능·데이터·화면 연결', '작업 계획', '화면 시안', '개발 결과', '품질 검증', '발표 자료',
  ]);
});

test('migration and rollback are atomic, repeatable and preserve related rows and both screen scopes', () => {
  const db = new DatabaseSync(':memory:');
  try {
    migrate(db, migrations.slice(0, 4));
    const s = seed(db);
    const p = s.project('library-migration');
    for (const [stage, sourceKey, kind] of [
      ['07-sitemap', '/pictures/07-sitemap', 'sitemap'],
      ['08-screen-states', 'docs/SCR-001.md', 'screen_states'],
      ['08-screen-states', '/items/08-screen-states', 'item_table'],
      ['02-prd', '/items/02-prd', 'item_table'],
    ]) {
      const d = s.diagram(p, { stage, sourceKey, kind });
      s.document(p, sourceKey, stage, 'Source ' + stage);
      s.thread(d, { target: 'diagram' });
      s.position(d.id, 'element', { x: 1, y: 2 });
    }
    const first = s.pass(p, '07-sitemap');
    const second = s.pass(p, '08-screen-states');
    s.pass(p, '02-prd');
    s.toolLink(p, { scope: '07-sitemap' });
    s.toolLink(p, { scope: '08-screen-states' });
    // Keep gaps in AUTOINCREMENT as well as all rows.
    const removed = s.diagram(p, { stage: '05-erd', sourceKey: '/pictures/05-erd' });
    db.prepare('DELETE FROM diagrams WHERE id = ?').run(removed.id);
    const sequence = db.prepare("SELECT seq FROM sqlite_sequence WHERE name='diagrams'").get().seq;
    const before = tables(db);
    assert.deepEqual({ ...stageKeyConflicts(db) }, { diagrams: 0, snapshot_files: 0, tool_links: 0 });
    assert.deepEqual(migrate(db, migrations).applied, [5]);
    assert.deepEqual(migrate(db, migrations).applied, []);
    const migrated = readProject(db, p.name);
    assert.equal(row(migrated, 'wireframe').state, 'passed');
    assert.equal(row(migrated, 'brief').state, 'not_sent');
    assert.equal(row(migrated, 'integration').state, 'not_sent');
    assert.equal(row(migrated, 'service-flow').state, 'not_sent');
    assert.equal(db.prepare("SELECT count(*) AS n FROM diagrams WHERE stage='service-flow'").get().n, 0);
    assert.deepEqual(row(migrated, 'wireframe').legacy_passes.map((pass) => pass.legacy), ['07-sitemap', '08-screen-states']);
    assert.deepEqual(db.prepare("SELECT source_key FROM diagrams WHERE stage='wireframe' ORDER BY id").all().map((d) => d.source_key),
      ['/pictures/wireframe', 'docs/SCR-001.md', '/items/wireframe/screens']);
    s.changePass(second);
    assert.equal(row(readProject(db, p.name), 'wireframe').state, 'changed_since_pass');
    db.prepare('UPDATE stage_passes SET changed_at=NULL WHERE id=?').run(second);
    db.prepare('DELETE FROM stage_passes WHERE id=?').run(second);
    assert.notEqual(row(readProject(db, p.name), 'wireframe').state, 'passed');
    db.prepare('INSERT INTO stage_passes (id,project_id,stage,passed_at,legacy_stage) VALUES (?,?,?,?,?)')
      .run(second, p.id, 'wireframe', before.stage_passes.find((pass) => pass.id === second).passed_at, '08-screen-states');
    assert.ok(first);
    assert.equal(rollbackStageKeys(db), true);
    assert.equal(rollbackStageKeys(db), false);
    assert.deepEqual(tables(db), before);
    assert.equal(db.prepare("SELECT seq FROM sqlite_sequence WHERE name='diagrams'").get().seq, sequence);
    assert.equal(db.prepare('PRAGMA foreign_key_check').get(), undefined);
  } finally { db.close(); }
});

test('rollback refuses native service-flow rows even when the only snapshot is legacy', () => {
  for (const add of [
    (s, p) => s.diagram(p, { stage: 'service-flow', sourceKey: 'docs/service-flow/borrow.md', kind: 'user_flow' }),
    (s, p) => s.document(p, '/items/service-flow', 'service-flow', '[]'),
    (s, p) => s.pass(p, 'service-flow'),
    (s, p) => s.toolLink(p, { scope: 'service-flow' }),
  ]) {
    const db = new DatabaseSync(':memory:');
    try {
      migrate(db, migrations);
      const s = seed(db);
      const p = s.project('library-native-service');
      add(s, p);
      const before = tables(db);
      assert.throws(() => rollbackStageKeys(db));
      assert.deepEqual(tables(db), before);
      assert.equal(db.prepare('PRAGMA user_version').get().user_version, 5);
    } finally { db.close(); }
  }
});

test('projected uniqueness conflicts stop migration without changing rows or schema', () => {
  const db = new DatabaseSync(':memory:');
  try {
    migrate(db, migrations.slice(0, 4));
    const s = seed(db);
    const p = s.project('collision-demo');
    s.diagram(p, { stage: '07-sitemap', sourceKey: 'docs/shared.md', kind: 'sitemap' });
    s.diagram(p, { stage: '08-screen-states', sourceKey: 'docs/shared.md', kind: 'screen_states' });
    const before = tables(db);
    assert.equal(stageKeyConflicts(db).diagrams, 1);
    assert.throws(() => migrate(db, migrations));
    assert.deepEqual(tables(db), before);
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, 4);
    assert.ok(!db.prepare("PRAGMA table_info(diagrams)").all().some((column) => column.name === 'legacy_stage'));
  } finally { db.close(); }
});

test('pinned 0.2, 0.3 and 0.4 inputs actually reach the authenticated server and preserve approvals', async (t) => {
  const db = new DatabaseSync(':memory:');
  migrate(db, migrations);
  const s = seed(db);
  const gate = localGate();
  const server = await startServer({ store: db, gate: gate.gate, routes: ROUTES, pages: createPages() });
  t.after(async () => { await server.close(); db.close(); });
  const headers = s.agent.headers;
  const owner = { 'Cf-Access-Jwt-Assertion': gate.token() };
  const push = async (value) => server.send({ method: 'POST', path: '/api/snapshots',
    headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
  const first = await server.send({ path: '/api/snapshots/library-current/held', headers });
  assert.deepEqual([first.status, first.json.code, first.json.formats], [404, 'project_not_found', FORMATS]);
  const anonymous = await server.send({ path: '/api/snapshots/library-current/held' });
  assert.equal(anonymous.status, 401);
  assert.equal(anonymous.json.formats, undefined);
  for (const [file, name] of [['legacy-0.2', 'library-02'], ['legacy-0.3', 'library-03'], ['current-0.4', 'library-current']]) {
    const value = fixture(file);
    value.project.name = name;
    assert.deepEqual(validate(contract, value, schema), []);
    const answer = await push(value);
    assert.equal(answer.status, 201, JSON.stringify(answer.json));
    assert.deepEqual(answer.json.failures, []);
    const project = (await server.send({ path: '/api/projects/' + name, headers: owner })).json;
    assert.deepEqual(project.stages.map((item) => item.stage), STAGES);
    assert.equal(row(project, 'requirements').state, 'passed');
    assert.equal(row(project, 'brief').checkpoints?.length ?? 0, 0);
    assert.equal(row(project, 'integration').checkpoints?.length ?? 0, 0);
    const wire = row(project, 'wireframe');
    assert.equal(wire.state, 'passed');
    assert.equal(wire.screen_source.source, wire.screens);
    assert.deepEqual(wire.checkpoints.map((entry) => entry.legacy), ['07-sitemap', '08-screen-states']);
    const expected = file === 'current-0.4' ? value.stages.wireframe.checkpoints : ['07-sitemap', '08-screen-states']
      .flatMap((stage) => value.stages[stage].checkpoints.map((entry) => ({ ...entry, legacy: stage })));
    assert.deepEqual(wire.checkpoints, expected);
    assert.ok(wire.diagrams.some((diagram) => diagram.kind === 'sitemap'));
    if (file !== 'legacy-0.2') assert.ok(wire.diagrams.some((diagram) => diagram.kind === 'screen_states'));
    if (file === 'current-0.4') {
      const flows = row(project, 'user-flow').diagrams;
      assert.equal(flows.length, 2);
      assert.equal(flows[0].name, 'User flow map');
      assert.equal(flows[1].name, 'FL-001 Borrow book');
      assert.equal(diagramTraceId({ stage: 'user-flow', kind: 'user_flow', source_key: 'docs/user-flow/map.md', name: 'FL-001 Map' }), null);
      assert.equal(diagramTraceId({ stage: 'service-flow', kind: 'user_flow', name: 'FL-001 Borrow a book' }), null);
      const service = row(project, 'service-flow');
      assert.notEqual(service.legacy_unsupplied, true);
      assert.equal(service.diagrams.length, 1);
      const flow = (await server.send({ path: `/api/projects/${name}/diagrams/${service.diagrams[0].id}`, headers: owner })).json;
      assert.equal(flow.drawing.status, 'drawn');
      assert.equal(flow.elements.filter((element) => element.kind === 'lane').length, 3);
      assert.ok(flow.elements.some((element) => element.detail.lines?.includes('① Customer')));
      assert.ok(flow.elements.some((element) => element.name === 'Loan request'));
      assert.doesNotMatch(JSON.stringify(flow.elements), /<span style=/);
      const spec = row(project, 'functional-spec').diagrams[0];
      const specView = (await server.send({ path: `/api/projects/${name}/diagrams/${spec.id}`, headers: owner })).json;
      assert.deepEqual(specView.elements.map(({ trace_id, name }) => [trace_id, name]), [['SPEC-001', 'Borrow book']]);
      assert.ok(specView.elements[0].detail.links.some(({ id }) => id === 'TC-002'));
      const page = wire.diagrams.find((diagram) => diagram.kind === 'wireframe_page');
      assert.ok(page);
      const html = await server.send({ path: `/api/projects/${name}/diagrams/${page.id}/page`, headers: owner });
      assert.equal(html.status, 200);
      assert.match(html.headers['content-security-policy'], /^sandbox /);
      const doc = row(project, 'integration').diagrams.find((diagram) => diagram.kind === 'integration_document');
      assert.ok(doc);
      const diagram = (await server.send({ path: `/api/projects/${name}/diagrams/${doc.id}`, headers: owner })).json;
      assert.match(diagram.elements.map((element) => element.detail.text).join(''), /Final cases in the functional spec/);
    } else {
      assert.equal(row(project, 'integration').legacy_unsupplied, true);
      assert.equal(row(project, 'service-flow').legacy_unsupplied, true);
      assert.equal(row(project, 'service-flow').state, 'not_sent');
      assert.deepEqual(row(project, 'service-flow').diagrams, []);
    }
    assert.deepEqual((await server.send({ path: `/api/snapshots/${name}/held`, headers })).json.formats, FORMATS);
  }
  const bad = fixture('current-0.4');
  bad.project.name = 'library-partial';
  bad.stages.wireframe.checkpoints = bad.stages.wireframe.checkpoints.slice(0, 1);
  assert.equal((await push(bad)).status, 201);
  assert.notEqual(row(readProject(db, bad.project.name), 'wireframe').state, 'passed');
  const malformed = fixture('current-0.4');
  malformed.project.name = 'library-malformed-evidence';
  delete malformed.stages.wireframe.checkpoints[1].by;
  assert.equal((await push(malformed)).status, 201);
  assert.notEqual(row(readProject(db, malformed.project.name), 'wireframe').state, 'passed');
  assert.throws(() => rollbackStageKeys(db)); // Current-format content is not disposable.
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 5);
});

test('0.4 rejects incorrect keys, orders, duplicate slots and missing file text; sitemap and screen files are distinct', () => {
  for (const breakIt of [
    (s) => { delete s.stages.brief; },
    (s) => { delete s.stages['service-flow']; },
    (s) => { delete s.pictures.find((p) => p.stage === 'service-flow').key; },
    (s) => { delete s.pictures.find((p) => p.stage === 'service-flow').source.text; },
    (s) => { s.stages.wireframe.order = 7; },
    (s) => { s.items[0].stage = '01-domain'; },
    (s) => { s.stages.brief.checkpoints = [{ approved: 'Old approval', date: '2026-01-01', legacy: '02-prd' }]; },
    (s) => { s.pictures.push(structuredClone(s.pictures.find((p) => p.stage === 'wireframe' && !p.key))); },
    (s) => { delete s.pictures.find((p) => p.stage === 'wireframe' && p.key).source.text; },
    (s) => { s.pictures.find((p) => p.stage === 'erd').key = 'schema.sql'; },
    (s) => { s.stages.wireframe.screens = []; },
    (s) => { s.stages.wireframe.screen_source = 3; },
    (s) => { s.stages.wireframe.screen_source.source = 'docs/other/'; },
    (s) => { s.stages.wireframe.screen_source.files = -1; },
  ]) {
    const value = fixture('current-0.4');
    breakIt(value);
    assert.throws(() => readSnapshot(value), (error) => error.code === 'invalid_snapshot');
  }
  const read = readSnapshot(fixture('current-0.4'));
  const paths = read.documents.filter((d) => d.stage === 'wireframe' && d.kind === 'picture').map((d) => d.path);
  assert.deepEqual(paths, ['/pictures/wireframe', 'docs/screens/SCR-001.md', 'docs/screens/wireframes.html']);
});

test('legacy interpreted pictures may retain their previously ignored key; current omissions use all current stage keys', () => {
  for (const name of ['legacy-0.2', 'legacy-0.3']) {
    const old = fixture(name);
    old.pictures.find((picture) => picture.stage === '05-erd').key = 'db/schema.sql';
    assert.deepEqual(validate(contract, old, schema), []);
    const picture = readSnapshot(old).documents.find((document) => document.kind === 'picture' && document.stage === 'erd');
    assert.equal(picture.path, '/pictures/erd');
    assert.equal(picture.key, null);
  }
  const current = fixture('current-0.4');
  (current.left_out ??= []).push({ stage: 'requirements', part: '', why: 'other-repository' });
  assert.deepEqual(validate(contract, current, schema), []);
  assert.ok(!readSnapshot(current).leftOut.some((entry) => entry.stage === 'requirements'));
});

test('a project-wide legacy checkpoint in a project with parts is shown and counted in its original scope', async (t) => {
  const db = new DatabaseSync(':memory:');
  migrate(db, migrations);
  const data = seed(db);
  const gate = localGate();
  const server = await startServer({ store: db, gate: gate.gate, routes: ROUTES });
  t.after(async () => { await server.close(); db.close(); });
  const value = fixture('legacy-0.2');
  value.project.name = 'library-scoped-approvals';
  value.project.parts = ['web', 'api'];
  value.items = [];
  value.pictures = [];
  value.left_out = [];
  for (const key of Object.keys(value.stages)) value.stages[key] = { state: 'unknown' };
  const checkpoint = { approved: 'Shared scope agreed', by: 'product owner', date: '2026-01-02', where: 'https://example.invalid/approval' };
  value.stages['01-domain'] = { state: 'done', checkpoints: [checkpoint] };
  value.stages['07-sitemap'] = { state: 'done', checkpoints: [checkpoint] };
  value.stages['08-screen-states'] = { parts: Object.fromEntries(value.project.parts.map((part) => [part, { state: 'done', checkpoints: [checkpoint] }])) };
  const pushed = await server.send({ method: 'POST', path: '/api/snapshots',
    headers: { ...data.agent.headers, 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
  assert.equal(pushed.status, 201);
  const project = readProject(db, value.project.name);
  assert.equal(project.stages.length, 45);
  assert.equal(row(project, 'domain').state, 'passed');
  assert.deepEqual(row(project, 'domain').checkpoints, [{ ...checkpoint, legacy: '01-domain' }]);
  for (const part of value.project.parts) {
    assert.notEqual(row(project, 'domain', part).state, 'passed');
    assert.deepEqual(row(project, 'domain', part).checkpoints, []);
    assert.notEqual(row(project, 'wireframe', part).state, 'passed');
  }
  // Approval of one original screen scope at the project level and the
  // other at named parts does not create a merged-scope pass.
  assert.notEqual(row(project, 'wireframe').state, 'passed');
  const list = (await server.send({ path: '/api/projects', headers: { 'Cf-Access-Jwt-Assertion': gate.token() } })).json;
  assert.equal(list.projects.find((item) => item.name === value.project.name).stages_passed, 1);
});

test('format completion keeps history and independently adds the keyed wireframe and integration sources', async (t) => {
  const db = new DatabaseSync(':memory:');
  migrate(db, migrations);
  const data = seed(db);
  const server = await startServer({ store: db, gate: localGate().gate, routes: ROUTES });
  t.after(async () => { await server.close(); db.close(); });
  const push = (value) => server.send({ method: 'POST', path: '/api/snapshots',
    headers: { ...data.agent.headers, 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
  const current = fixture('current-0.4');
  current.project.name = 'library-completion';
  // The common picture bytes are identical; the older format could not
  // carry the HTML wireframe or integration file nor the current stage table.
  const old = fixture('legacy-0.3');
  old.project = current.project;
  old.repos = current.repos;
  old.checks = [];
  old.pictures = structuredClone(current.pictures).filter((picture) => !['integration', 'erd', 'service-flow'].includes(picture.stage) && !picture.key?.endsWith('wireframes.html') && !picture.key?.endsWith('/map.md'))
    .map((picture) => ({ ...picture, stage: picture.stage === 'wireframe'
      ? (picture.key ? '08-screen-states' : '07-sitemap') : Object.keys(LEGACY_STAGES).find((key) => LEGACY_STAGES[key] === picture.stage) }));
  const created = await push(old);
  assert.equal(created.status, 201);
  assert.deepEqual(created.json.failures, []);
  const history = db.prepare("SELECT d.id, d.source_key, g.id AS drawing FROM diagrams d JOIN drawings g ON g.diagram_id=d.id WHERE d.kind!='item_table'").all();
  const original = db.prepare("SELECT f.blob_sha256 FROM snapshot_files f WHERE f.path='/snapshot'").get().blob_sha256;
  const originalSitemap = db.prepare("SELECT blob_sha256 FROM snapshot_files WHERE path='/pictures/wireframe'").get().blob_sha256;
  // Parsed representations may change between scanner versions; the
  // original parsed document must stay intact. New parsed documents use
  // the current rest's warnings, retained drawings their original warnings.
  current.pictures.find((picture) => picture.stage === 'wireframe' && !picture.key).source.scanner_note = 'new scanner metadata';
  for (const [stage, path] of [['wireframe', 'docs/screens/omitted.yaml'], ['erd', 'db/omitted.sql']]) {
    current.checks.push({ rule: 'picture-partial', level: 'warn', by: 'scan', stage,
      message: path + ':1: first of 2 supported sources omitted after 500 files' });
  }
  const inconsistent = structuredClone(current);
  inconsistent.pictures.find((picture) => picture.stage === 'user-flow').source.text += '\nChanged';
  assert.equal((await push(inconsistent)).status, 400);
  assert.equal(db.prepare('SELECT format_version FROM snapshots').get().format_version, 'corthex-hub/0.3');
  const completed = await push(current);
  assert.equal(completed.status, 200, JSON.stringify(completed.json));
  assert.equal(completed.json.same_commit, true);
  assert.deepEqual(completed.json.failures, []);
  assert.equal(completed.json.revision, 1);
  assert.equal(db.prepare("SELECT f.blob_sha256 FROM snapshot_files f WHERE f.path='/snapshot'").get().blob_sha256, original);
  assert.equal(db.prepare("SELECT blob_sha256 FROM snapshot_files WHERE path='/pictures/wireframe'").get().blob_sha256, originalSitemap);
  assert.ok(db.prepare("SELECT 1 FROM snapshot_files WHERE path='/snapshot/0.4'").get());
  for (const drawing of history) {
    assert.deepEqual(db.prepare('SELECT d.id, d.source_key, g.id AS drawing FROM diagrams d JOIN drawings g ON g.diagram_id=d.id WHERE d.id=? ORDER BY g.id DESC LIMIT 1').get(drawing.id), drawing);
  }
  const project = readProject(db, current.project.name);
  assert.ok(row(project, 'wireframe').diagrams.some((item) => item.kind === 'wireframe_page'));
  assert.ok(row(project, 'integration').diagrams.some((item) => item.kind === 'integration_document'));
  assert.deepEqual(row(project, 'wireframe').checkpoints, current.stages.wireframe.checkpoints);
  assert.equal((await push(current)).json.diagrams.drawn, 0);
  const propose = (stage, item, text, path) => server.send({
    method: 'POST', path: '/api/spaces/' + current.project.name + '/proposals',
    headers: { ...data.agent.headers, 'Content-Type': 'application/json',
      'Nexus-Session': 'fixture-proposal', 'Idempotency-Key': `"${newId('nw')}"` },
    body: JSON.stringify({ part: '', stage, items: [item], reason: 'Review the same source', change: 'Keep it',
      source_text: text, source_path: path }),
  });
  const sitemap = await propose('07-sitemap', 'SCR-001', '- id: SCR-001\n  name: Books\n  path: /books\n  flows: [FL-001]\n  terms: none\n', 'docs/screens/sitemap.yaml');
  assert.equal(sitemap.status, 201, JSON.stringify(sitemap.json));
  assert.deepEqual(sitemap.json.changes, []);
  const erd = await propose('erd', 'TBL-001', '-- TBL-001 original | CTX-001 | terms: TERM-001\nCREATE TABLE original (id INTEGER PRIMARY KEY);\n', 'db/schema.sql');
  assert.equal(erd.status, 201, JSON.stringify(erd.json));
  assert.deepEqual(erd.json.changes, []);

  // An older wire format may still arrive at a later revision during the
  // transition. Absence of the newly carried files is not a removal.
  const later = structuredClone(old);
  const replaced = old.repos['.'].default.commit;
  const next = 'b'.repeat(40);
  later.repos['.'].default.commit = next;
  later.replaces = replaced;
  later.pictures = later.pictures.map((picture) => ({ ...picture, commit: next }));
  const received = await push(later);
  assert.equal(received.status, 200);
  const stillThere = readProject(db, current.project.name);
  assert.ok(row(stillThere, 'wireframe').diagrams.some((item) => item.kind === 'wireframe_page' && !item.removed));
  assert.ok(row(stillThere, 'integration').diagrams.some((item) => item.kind === 'integration_document' && !item.removed));
  assert.ok(row(stillThere, 'service-flow').diagrams.some((item) => item.kind === 'user_flow' && !item.removed));
  assert.equal(row(stillThere, 'user-flow').diagrams[0].name, 'User flow map');
  assert.equal(row(stillThere, 'user-flow').diagrams[0].removed, false);
});

test('current wireframe proposals use the exact source within the requested scope', async (t) => {
  const db = new DatabaseSync(':memory:');
  migrate(db, migrations);
  const data = seed(db);
  const server = await startServer({ store: db, gate: localGate().gate, routes: ROUTES });
  t.after(async () => { await server.close(); db.close(); });
  const headers = { ...data.agent.headers, 'Content-Type': 'application/json' };
  const value = fixture('current-0.4');
  value.project.name = 'library-wireframe-path';
  value.project.parts = ['web'];
  assert.equal((await server.send({ method: 'POST', path: '/api/snapshots',
    headers, body: JSON.stringify(value) })).status, 201);
  const wire = row(readProject(db, value.project.name), 'wireframe').diagrams;
  const sitemap = wire.find((item) => item.kind === 'sitemap').id;
  const screen = wire.find((item) => item.kind === 'screen_states').id;
  const propose = (fields) => server.send({
    method: 'POST', path: '/api/spaces/' + value.project.name + '/proposals',
    headers: { ...headers, 'Nexus-Session': 'fixture-proposal', 'Idempotency-Key': `"${newId('nw')}"` },
    body: JSON.stringify({ part: '', stage: 'wireframe', items: ['SCR-001'], reason: 'Review source',
      change: 'Keep it', ...fields }),
  });
  // No new path hint: retain the existing element-holder precedence.
  const defaultProposal = await propose({});
  assert.equal(defaultProposal.status, 201);
  assert.equal(defaultProposal.json.diagram, sitemap);
  const yaml = '- id: SCR-001\n  name: Books\n  path: /books\n  flows: [FL-001]\n  terms: none\n';
  const markdown = value.pictures.find((picture) => picture.key === 'docs/screens/SCR-001.md').source.text;
  for (const [source_path, source_text, diagram] of [
    ['docs/screens/sitemap.yaml', yaml, sitemap],
    ['docs/screens/SCR-001.md', markdown, screen],
  ]) {
    const answer = await propose({ source_path, source_text });
    assert.equal(answer.status, 201);
    assert.equal(answer.json.diagram, diagram);
    assert.deepEqual(answer.json.changes, []);
  }
  for (const fields of [
    { source_path: 'docs/screens/not-read.md', source_text: markdown },
    { source_path: 'docs/screens/wireframes.html', source_text: markdown },
    { diagram: sitemap, source_path: 'docs/screens/SCR-001.md', source_text: markdown },
    { stage: '07-sitemap', source_path: 'docs/screens/SCR-001.md', source_text: markdown },
    { stage: '08-screen-states', source_path: 'docs/screens/sitemap.yaml', source_text: yaml },
    { comment: defaultProposal.json.thread, source_path: 'docs/screens/SCR-001.md', source_text: markdown },
  ]) {
    const refusal = await propose(fields);
    assert.equal(refusal.status, 400);
    assert.equal(refusal.json.field, 'source_path');
  }
  assert.equal((await propose({ part: 'web', source_path: 'docs/screens/SCR-001.md', source_text: markdown })).json.code, 'not_drawn');
  const wrongItem = await propose({ items: ['SCR-999'], source_path: 'docs/screens/SCR-001.md', source_text: markdown });
  assert.equal(wrongItem.json.code, 'item_not_found');
  // The normal database enforces json_valid(detail). Simulate damaged
  // historical evidence in this disposable in-memory store only.
  db.exec('PRAGMA ignore_check_constraints=ON');
  db.exec("UPDATE elements SET detail='not-json' WHERE drawing_id IN (SELECT w.id FROM drawings w JOIN diagrams d ON d.id=w.diagram_id WHERE d.kind='sitemap')");
  db.exec('PRAGMA ignore_check_constraints=OFF');
  const exact = await propose({ source_path: 'docs/screens/SCR-001.md', source_text: markdown });
  assert.equal(exact.status, 201);
  assert.equal(exact.json.diagram, screen);
  const damaged = await propose({ source_path: 'docs/screens/sitemap.yaml', source_text: yaml });
  assert.equal(damaged.status, 400);
  assert.equal(damaged.json.field, 'source_path');
});

test('a newly carried map can replace the old item-table fallback on the same revision', async (t) => {
  const db = new DatabaseSync(':memory:');
  migrate(db, migrations);
  const data = seed(db);
  const server = await startServer({ store: db, gate: localGate().gate, routes: ROUTES });
  t.after(async () => { await server.close(); db.close(); });
  const push = (value) => server.send({ method: 'POST', path: '/api/snapshots',
    headers: { ...data.agent.headers, 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
  const current = fixture('current-0.4');
  current.project.name = 'library-map-only';
  const old = fixture('legacy-0.3');
  old.project = current.project;
  old.repos = current.repos;
  old.pictures = [];
  assert.equal((await push(old)).status, 201);
  assert.equal(row(readProject(db, current.project.name), 'user-flow').diagrams[0].kind, 'item_table');
  current.pictures = current.pictures.filter((picture) => picture.key?.endsWith('/map.md'));
  const answer = await push(current);
  assert.equal(answer.status, 200);
  assert.deepEqual(row(readProject(db, current.project.name), 'user-flow').diagrams.map(({ kind, name }) => [kind, name]),
    [['user_flow', 'User flow map']]);
});

test('a stage-wide omission keeps both the current user-flow map and its individual files', async (t) => {
  const db = new DatabaseSync(':memory:');
  migrate(db, migrations);
  const data = seed(db);
  const server = await startServer({ store: db, gate: localGate().gate, routes: ROUTES });
  t.after(async () => { await server.close(); db.close(); });
  const push = (value) => server.send({ method: 'POST', path: '/api/snapshots',
    headers: { ...data.agent.headers, 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
  const first = fixture('current-0.4');
  first.project.name = 'library-map-omission';
  const map = first.pictures.find((picture) => picture.key?.endsWith('/map.md'));
  map.key = 'Map.md';
  assert.equal((await push(first)).status, 201);
  const before = row(readProject(db, first.project.name), 'user-flow').diagrams;
  assert.deepEqual(before.map((diagram) => diagram.name), ['User flow map', 'FL-001 Borrow book']);
  const omitted = structuredClone(first);
  omitted.replaces = first.repos['.'].default.commit;
  omitted.repos['.'].default.commit = 'b'.repeat(40);
  omitted.pictures = omitted.pictures.filter((picture) => picture.stage !== 'user-flow')
    .map((picture) => ({ ...picture, commit: omitted.repos['.'].default.commit }));
  omitted.left_out = [{ part: '', stage: 'user-flow', why: 'size' }];
  const answer = await push(omitted);
  assert.equal(answer.status, 200);
  const after = row(readProject(db, first.project.name), 'user-flow').diagrams;
  assert.deepEqual(after.map((diagram) => [diagram.id, diagram.removed]), before.map((diagram) => [diagram.id, false]));
  assert.deepEqual(new Set(answer.json.failures.filter((failure) => failure.stage === 'user-flow').map((failure) => failure.diagram)),
    new Set(before.map((diagram) => diagram.id)));
  assert.equal(diagramTraceId({ stage: 'user-flow', kind: 'user_flow', source_key: 'Map.md', name: 'FL-001 Map' }), null);
  assert.equal(diagramTraceId({ stage: 'user-flow', kind: 'user_flow', source_key: 'Map.md', legacy_source_key: 'Map.md', name: 'FL-001 Flow' }), 'FL-001');
});

test('old bookmarks, notification/comment links, changes and panel links retain their target', () => {
  for (const [legacy, stage] of Object.entries(LEGACY_STAGES)) {
    const path = '/p/library-demo/_/' + legacy;
    const search = '?d=dg_000000000001&thread=nc_000000000001&view=picture';
    const target = '/p/library-demo/_/' + stage + search;
    assert.equal(canonicalPageHref(path, search), target);
    assert.equal(canonicalPageHref(path + '/changes', search), '/p/library-demo/_/' + stage + '/changes' + search);
    assert.equal(canonicalPageHref('/p/library-demo', '?panel=' + legacy + '&d=dg_000000000001'),
      '/p/library-demo?panel=' + stage + '&d=dg_000000000001');
    assert.equal(parseAddress(path, search).stage, stage);
  }
  assert.equal(canonicalPageHref('/p/library-demo/_/08-screen-states'), '/p/library-demo/_/wireframe?source=screens');
  assert.equal(canonicalPageHref('/p/library-demo/_/07-sitemap'), '/p/library-demo/_/wireframe?source=sitemap');
  assert.equal(canonicalPageHref('/p/library-demo/_/01-domain', '', '#item=CTX-001'), '/p/library-demo/_/domain#item=CTX-001');
});
