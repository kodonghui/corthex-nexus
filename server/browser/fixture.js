import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/app.js';
import { currentViews } from '../src/current-view.js';
import { idOf } from '../src/ids.js';
import { jsonLines } from '../src/log.js';
import { createPages } from '../src/pages.js';
import { ROUTES } from '../src/routes.js';
import { openStore } from '../src/store.js';
import { dddBoard } from '../src/ddd-board.js';
import { readDomainPicture } from '../src/domain-picture.js';
import { serviceExamples, serviceExtraExamples } from './service-examples.js';
import { seed } from '../test/seed.js';
import { localGate, newId } from '../test/support.js';

export const project = '/p/interaction-demo';
export const domain = project + '/_/domain';
export const contextDemo = '/p/context-demo/_/domain';
export const contextReview = '/p/context-map-review/_/domain';
export const contextLegacy = '/p/context-legacy/_/domain';
export const wideLegacy = '/p/wide-legacy/_/domain';
export const looseFlow = '/p/loose-flow/_/domain';
export const fallbackFlow = '/p/fallback-flow/_/domain';
export const savedCrossFlow = '/p/saved-cross-flow/_/domain';
export const sideBySideFlow = '/p/side-by-side-flow/_/domain';
export const contextMove = '/p/context-move/_/domain';
export const contextLegacyRemoved = '/p/context-legacy-removed/_/domain';
export const document = project + '/_/requirements';
export const flow = project + '/_/user-flow';
export const erd = project + '/_/erd';
export const mockup = project + '/_/mockup';
export const qa = project + '/_/qa';
export const question = '그림에서 사용자가 처음 누르는 곳은 어디인가요?';
export const qaReference = 'REQ-071, SPEC-032·040·041·042';
export const qaTitle = '읽기 전용 요청만';
export const projectTitle = '단계별 그림과 문서를 확인하는 긴 이름의 검증 프로젝트';
const qaRows = [
  { name: qaReference, links: ['SPEC-032', 'SPEC-040'] },
  { name: 'TC-042, 업그레이드', links: ['SPEC-040'] },
  { name: 'TC-042 · 2회 실패' },
  { name: 'REQ-071 – 20% 증가' },
  { name: 'API-001#200 (SPEC-001·SPEC-002)', links: ['API-001', 'BUG-001', 'SPEC-001', 'SPEC-002'] },
  { name: 'API-001#421 (SPEC-001·SPEC-002)', links: ['API-001', 'SPEC-001', 'SPEC-002'] },
  { name: 'SCR-001#stale', links: ['SCR-001', 'SPEC-001'] },
  { name: 'API-007#default' },
  { name: 'URI에서 #tab 조각 검사', links: ['SPEC-001'] },
  { name: 'API-001#503', links: ['API-001'] },
  { name: 'TC-042 #skipped' },
];

// A small, invented reservation board for the review-label regression.
export const contextReferenceRows = [
  { kind: 'policy', name: '예약됨이면 (CTX-001)' },
  { kind: 'policy', name: '요금 확정됨이면 (CTX-002, 한 트랜잭션)' },
  { kind: 'policy', name: '검토됨이면 (CTX-001, CTX-002)' },
  { kind: 'policy', name: '선택됨이면 (자동 승인)' },
  { kind: 'policy', name: 'CTX-001에서 요청됨이면 안내' },
  { kind: 'policy', name: '승인됨이면 (CTX-999, 한 트랜잭션)' },
  { kind: 'policy', name: '완료됨이면 (CTX-998)' },
  { kind: 'hotspot', name: 'CTX-001·CTX-999의 규칙은 같은가?' },
  { kind: 'command', name: 'CTX-002에 요청 보내기' },
  { kind: 'event', name: 'CTX-001에 요청 전달됨' },
  { kind: 'aggregate', name: 'CTX-001 예약 건' },
  { kind: 'policy', name: '요청됨이면 (CTX-001, SPEC-001, CTX-002)' },
  { kind: 'policy', name: '요청됨이면 [SPEC-001, CTX-001]' },
  { kind: 'hotspot', name: 'CTX-001·SPEC-003의 규칙은 같은가?' },
  { kind: 'command', name: 'SPEC-003, CTX-002에 요청' },
  { kind: 'hotspot', name: 'CTX-999에 대해 여러 담당자가 각각 검토할 수 있는 조건을 어떻게 정하나요?' },
];

function populate(db, contextReferences) {
  const data = seed(db);
  const space = data.project('interaction-demo', { title: projectTitle });
  for (const [stage, kind, node] of [
    ['domain', 'ddd_board', 'event'], ['requirements', 'item_table', 'row'],
    ['user-flow', 'user_flow', 'step'], ['erd', 'erd', 'table'],
    ['mockup', 'mockup', 'token'], ['qa', 'item_table', 'row'],
  ]) {
    const sourceKey = '/pictures/' + stage;
    const name = contextReferences && kind === 'ddd_board' ? '예약 정책 CTX-001' : kind === 'item_table' ? 'Item table' : stage;
    const diagram = data.diagram(space, { stage, kind, sourceKey, name });
    if (contextReferences && kind === 'ddd_board') {
      data.elements(diagram.drawing, contextReferenceRows.map((row, index) => ({
        ...row, key: 'reference-' + String(index).padStart(2, '0'),
        detail: { box: { x: 30 + 180 * (index % 4), y: 30 + 160 * Math.floor(index / 4), width: 148, height: 80 } },
      })));
      data.elements(diagram.drawing, [{ key: 'reference-left-out', kind: 'policy', name: '실패됨이면 (CTX-999), REQ-012', status: 'left_out', detail: { where: 'docs/01-domain/example.md:2 REQ-012' } }]);
    } else data.elements(diagram.drawing, Array.from({ length: 40 }, (_, index) => ({
      key: 'node-' + index, kind: index === 39 && kind === 'ddd_board' ? 'hotspot' : node,
      name: (stage === 'qa' ? qaRows[index]?.name : undefined)
        ?? (kind === 'ddd_board' || kind === 'item_table'
          ? 'A detailed description of a user action and its expected result '.repeat(4) + index
          : contextReferences && kind === 'user_flow' && index === 0 ? 'CTX-001 REQ-001 Sample step' : node + '_' + index),
      detail: { links: stage === 'qa' ? qaRows[index]?.links : undefined, box: {
        // Leave background space where a reader can drag without moving an editable card.
        x: 30 + 220 * (index % 8) + (index % 8 && kind === 'ddd_board' ? 375 : 0),
        y: 30 + 230 * Math.floor(index / 8), width: 148, height: 80,
      } },
    })));
    if (kind === 'ddd_board') {
      data.elements(diagram.drawing, contextReferences ? [
        { key: 'context-a', kind: 'context', trace_id: 'CTX-001', name: 'CTX-001 예약', detail: { box: { x: 30, y: 700, width: 300, height: 160 } } },
        { key: 'context-b', kind: 'context', trace_id: 'CTX-002', name: '정산', detail: { box: { x: 390, y: 700, width: 300, height: 160 } } },
      ] : [
        { key: 'context-a', kind: 'context', name: 'Context A · 대여 기록 확인과 등록을 맡는 컨텍스트', detail: { type: 'core', box: { x: 30, y: 1240, width: 360, height: 220 } } },
        { key: 'context-b', kind: 'context', status: 'removed', name: 'Context B', detail: { purpose: '이전 회원 기록의 정리 여부와 작성 날짜를 확인한다. '.repeat(9), box: { x: 454, y: 1240, width: 360, height: 220 } } },
        { key: 'context-i', kind: 'context', name: '접속 통제 및 여러 기기와 계정의 연결을 확인하는 매우 긴 컨텍스트 이름', detail: { type: 'supporting', purpose: '회원의 기기 연결을 확인하고 필요한 확인 결과를 보관한다. '.repeat(8), box: { x: 878, y: 1240, width: 180, height: 220 } } },
      ]);
      const discussion = data.thread(diagram, { target: 'diagram', body: question });
      data.comment(discussion, { body: '첫 단계 카드에서 열 수 있어요.' });
      data.thread(diagram, { elementKey: 'context-a', author: 'agent', body: '이 컨텍스트를 확인해 주세요.' });
      data.confirm(space, diagram);
      data.snapshot(space, { title: projectTitle });
      const newDrawing = data.drawing(space, diagram.id);
      db.prepare(`INSERT INTO elements (drawing_id, element_key, trace_id, kind, name, parent_key, status, detail)
        SELECT ?, element_key, trace_id, kind, name, parent_key, status, detail FROM elements WHERE drawing_id = ?`).run(newDrawing, diagram.drawing);
    }
    if (kind === 'mockup') data.document(space, sourceKey, stage,
      '<!doctype html><meta name="viewport" content="width=device-width"><title>Mockup</title><main style="height:3000px">Preview</main>');
  }
  data.document(space, '/items/functional-spec', 'functional-spec', JSON.stringify([
    { id: 'SPEC-001', title: '상태 요약' },
    { id: 'SPEC-002', title: '현재값 카드' },
    { id: 'SPEC-032', title: qaTitle },
    { id: 'SPEC-040', title: '차단 · REQ-012 · 검사 (SPEC-001 · SPEC-002)' },
  ]));
  data.document(space, '/items/api', 'api', JSON.stringify([{ id: 'API-001', title: 'GET /api/summary' }]));
  data.document(space, '/items/wireframe', 'wireframe', JSON.stringify([{ id: 'SCR-001', title: '서비스 현황 화면' }]));
  data.document(space, '/items/qa', 'qa', JSON.stringify([{ id: 'BUG-001', title: '예전 응답 혼입' }]));
  const library = data.project('context-demo', { title: '동네 도서관 예시' });
  const board = data.diagram(library, { stage: 'domain', kind: 'ddd_board', sourceKey: '/pictures/domain', name: 'DDD board' });
  const { picture } = readDomainPicture([['docs/01-domain/domain.md', readFileSync(new URL('../test/context-view-domain.md', import.meta.url), 'utf8')]]);
  const drawing = dddBoard({ text: JSON.stringify(picture), warnings: [] });
  data.elements(board.drawing, drawing.elements);

  // Synthetic historical geometry: the old drawer centred eight timeline lanes over seven
  // wide, disconnected context frames. Stripping the row stickies must not leave the timeline
  // thousands of units to the right of the newly compact context map.
  const wide = data.project('wide-legacy', { title: '공원 관리 예시' });
  const oldBoard = data.diagram(wide, { stage: 'domain', kind: 'ddd_board', sourceKey: '/pictures/domain', name: 'DDD board' });
  for (const [i, name] of ['산책로', '시설', '정원', '분리수거', '안내', '조명', '청소', '점검'].entries()) {
    const y = i * 152;
    data.elements(oldBoard.drawing, [
      { key: 'lane-' + i, kind: 'lane', name, detail: { box: { x: 4828, y, width: 3092, height: 120 } } },
      ...Array.from({ length: 16 }, (_, j) => ({
        key: 'event-' + i + '-' + j, kind: 'event', parent: 'lane-' + i, name: name + ' 확인 ' + (j + 1),
        detail: { box: { x: 4828 + 260 + j * 176, y: y + 20, width: 148, height: 80 } },
      })),
    ]);
  }
  for (const [i, name] of ['방문객', '시설 운영', '수목 관리', '폐기물', '안내 센터', '전기 관리', '안전'].entries()) {
    const key = 'CTX-00' + (i + 1);
    data.elements(oldBoard.drawing, [
      { key, kind: 'context', trace_id: key, name, detail: { type: 'supporting', purpose: name + ' 업무의 진행 상황을 확인한다.',
        box: { x: i * 1824, y: 1232, width: 1804, height: 460 } } },
      { key: 'command-' + i, kind: 'command', parent: key, name: '확인하기',
        detail: { box: { x: i * 1824 + 250, y: 1320, width: 148, height: 80 } } },
    ]);
  }

  // Older hand-laid geometry can have a loose sticky and a cross-region line.
  // A saved box straddling distinct offsets cannot safely be translated.
  for (const name of ['loose-flow', 'fallback-flow', 'saved-cross-flow']) {
    const space = data.project(name, { title: '이전 배치 예시' });
    const diagram = data.diagram(space, { stage: 'domain', kind: 'ddd_board', sourceKey: '/pictures/domain', name: 'DDD board' });
    data.elements(diagram.drawing, [
      { key: 'lane', kind: 'lane', name: '예약', detail: { box: { x: 4828, y: 0, width: 600, height: 100 } } },
      { key: 'event', kind: 'event', parent: 'lane', name: '예약됨', detail: { box: { x: 4950, y: 10, width: 148, height: 80 } } },
      { key: 'loose', kind: 'policy', name: '예약 확인', detail: { box: { x: 5170, y: 10, width: 148, height: 80 } } },
      { key: 'CTX-001', kind: 'context', trace_id: 'CTX-001', name: '예약 관리', detail: { box: { x: 0, y: 148, width: 820, height: 360 } } },
      { key: 'command', kind: 'command', parent: 'CTX-001', name: '예약하기', detail: { box: { x: 50, y: 280, width: 148, height: 80 } } },
      { key: 'cross', kind: 'dependency', name: '예약 알림', detail: { from: 'loose', to: 'CTX-001', kind: 'event',
        points: [{ x: 5244, y: 90 }, { x: 820, y: 300 }] } },
    ]);
    if (name === 'loose-flow') data.elements(diagram.drawing, [
      { key: 'hidden-end', kind: 'dependency', name: '확인 요청', detail: { from: 'command', to: 'CTX-001', kind: 'call',
        points: [{ x: 50, y: 280 }, { x: 130, y: 148 }] } },
    ]);
    if (name === 'fallback-flow') data.position(diagram.id, 'event', { x: 4950, y: 90 });
    if (name === 'saved-cross-flow') data.position(diagram.id, 'event', { x: 400, y: 180 });
  }

  // A hand-placed current drawing without vertically separate bands.
  const side = data.project('side-by-side-flow', { title: '나란한 영역 예시' });
  const sideBoard = data.diagram(side, { stage: 'domain', kind: 'ddd_board', sourceKey: '/pictures/domain', name: 'DDD board' });
  data.elements(sideBoard.drawing, [
    { key: 'lane', kind: 'lane', name: '예약', detail: { box: { x: 4828, y: 0, width: 600, height: 100 } } },
    { key: 'event', kind: 'event', parent: 'lane', name: '예약됨', detail: { box: { x: 4950, y: 10, width: 148, height: 80 } } },
    { key: 'CTX-001', kind: 'context', name: '예약 관리', detail: { box: { x: 0, y: 0, width: 260, height: 132 } } },
  ]);

  // A compact historical frame with a long source purpose, a pending rename and an owner question.
  const review = data.project('context-map-review', { title: '컨텍스트 맵 검증 예시' });
  const map = data.diagram(review, { stage: 'domain', kind: 'ddd_board', sourceKey: '/pictures/domain', name: 'Context map' });
  data.elements(map.drawing, [{ key: 'context-review', kind: 'context', name: '대여 기록', detail: {
    type: 'core', purpose: '대여 기간과 반환 날짜를 기록하고 늦게 반환한 경우 확인이 필요한 이유를 보관한다. '.repeat(5),
    box: { x: 30, y: 30, width: 260, height: 132 },
  } }]);
  data.thread(map, { elementKey: 'context-review', author: 'agent', body: '이 이름을 사용할까요?' });
  const edit = data.changeSet(review, map);
  data.change(edit, { element: 'context-review', name: '도서 대여 기록과 반환 날짜 확인' });

  // The old drawing uses row boxes in the context. The new one has only flow geometry.
  // Both have an external summary and an unassigned hotspot; old coordinates are historical.
  for (const [legacy, removed] of [[true,false], [false,false], [true,true]]) {
    const name = removed ? 'context-legacy-removed' : legacy ? 'context-legacy' : 'context-move';
    const space = data.project(name, { title: removed ? '지운 흐름 보드 예시' : legacy ? '이전 흐름 보드 예시' : '새 흐름 보드 예시' });
    const diagram = data.diagram(space, { stage: 'domain', kind: 'ddd_board', sourceKey: '/pictures/domain', name: '이동 검증', removed });
    data.elements(diagram.drawing, [
      { key: 'move-lane', kind: 'lane', name: '예약', detail: { box: { x: 30, y: 30, width: 400, height: 100 } } },
      { key: 'move-event', kind: 'event', parent: 'move-lane', name: '예약됨', detail: { box: { x: 150, y: 40, width: 148, height: 80 } } },
      { key: 'CTX-001', kind: 'context', trace_id: 'CTX-001', name: '예약', detail: { rows: [['move-command']],
        box: { x: legacy ? 30 : 330, y: 180, width: legacy ? 820 : 260, height: legacy ? 360 : 132 } } },
      { key: 'move-command', kind: 'command', parent: 'CTX-001', name: '예약하기',
        detail: legacy ? { box: { x: 200, y: 250, width: 148, height: 80 } } : { card: true } },
      { key: 'move-external', kind: 'external', name: '예약 서비스', detail: {
        box: { x: legacy ? 920 : 650, y: 180, width: 260, height: 132 } } },
      { key: 'move-questions', kind: 'hotspot_lane', name: '핫스팟', detail: {
        box: { x: legacy ? 30 : 190, y: legacy ? 590 : 370, width: 450, height: 100 } } },
      { key: 'move-hotspot', kind: 'hotspot', parent: 'move-questions', name: '휴관일은?', detail: {
        box: { x: legacy ? 150 : 310, y: legacy ? 600 : 380, width: 148, height: 80 } } },
    ]);
    if (!legacy) data.elements(diagram.drawing, [
      { key: 'move-dependency', kind: 'dependency', name: '예약 확인', parent: 'CTX-001', detail: {
        from: 'CTX-001', to: 'move-external', kind: 'call',
        points: [{ x: 590, y: 246 }, { x: 650, y: 246 }],
      } },
    ]);
    if (legacy) {
      data.position(diagram.id, 'move-external', { x: 1200, y: 410 });
      data.position(diagram.id, 'move-hotspot', { x: 430, y: 700 });
    }
    if (removed) data.thread(diagram, { elementKey: 'move-external', body: '이전 기록을 확인해 주세요.' });
  }
}

export async function startFixture({ folder, port = 0, contextReferences = false, stageKeys = false, serviceLanes = false } = {}) {
  const temporary = folder === undefined;
  if (stageKeys && !temporary) throw new Error('stage key examples require a temporary store');
  folder ??= mkdtempSync(join(tmpdir(), 'nexus-interaction-'));
  const { db } = openStore(folder);
  if (temporary) populate(db, contextReferences);
  const local = localGate();
  const signIn = local.token();
  const settings = Object.freeze({ host: '127.0.0.1', port, allowLocalMcp: true, publicHost: 'nexus.example.test' });
  const app = createApp({ settings, routes: ROUTES, log: jsonLines({ write() {} }), store: db, gate: local.gate, pages: createPages() });
  const server = createServer((request, response) => {
    if (request.headers.host !== `${settings.host}:${server.address().port}`) {
      response.writeHead(421).end();
      return;
    }
    request.headers['cf-access-jwt-assertion'] = signIn;
    app(request, response);
  });
  server.listen(port, settings.host);
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}`;
  let stageExamples;
  const close = async () => {
    const closed = new Promise((resolve) => server.close(resolve));
    server.closeAllConnections();
    await closed;
    db.close();
    if (temporary) rmSync(folder, { force: true, recursive: true });
  };
  try {
    if (serviceLanes) {
      const data = seed(db);
      for (const [name, title, text] of [...serviceExamples, ...serviceExtraExamples]) {
        const snapshot = JSON.parse(readFileSync(new URL('../test/fixtures/hub04/current-0.4.json', import.meta.url)));
        Object.assign(snapshot.project, { name, title });
        snapshot.pictures.find(picture => picture.stage === 'service-flow').source.text = text;
        const pushed = await fetch(url + '/api/snapshots', {
          method: 'POST', headers: { ...data.agent.headers, 'Content-Type': 'application/json' }, body: JSON.stringify(snapshot),
        });
        if (pushed.status !== 201) throw new Error('service lane fixture was refused');
      }
    }
    if (stageKeys) {
      const data = seed(db);
      for (const [file, name, title] of [
        ['legacy-0.2', 'library-legacy-02', '도서 열람 서비스'],
        ['legacy-0.3', 'library-legacy', '도서 대여 서비스'],
        ['current-0.4', 'library-current', '도서 예약 서비스'],
        ['current-0.4', 'library-one-part', '도서 반납 서비스'],
      ]) {
        const snapshot = JSON.parse(readFileSync(new URL(`../test/fixtures/hub04/${file}.json`, import.meta.url)));
        Object.assign(snapshot.project, { name, title });
        if (file !== 'current-0.4') {
          Object.assign(snapshot.stages['06-api'], { source_state: 'found', read: true, items: 1, files: 1 });
          snapshot.items.push({ id: 'API-001', kind: 'api', stage: '06-api', title: 'API-001 GET /books',
            where: 'api/openapi.yaml:4', links: ['REQ-001'] });
        } else {
          // A second independent service-flow document exercises the chooser.
          const copy = structuredClone(snapshot.pictures.find((picture) => picture.stage === 'service-flow'));
          copy.key = 'docs/service-flow/return.md';
          copy.source.text = copy.source.text.replace('# Borrow a book', '# Return a book')
            .replace('Request loan', 'Request return').replace('Loan request', 'Return request');
          snapshot.pictures.push(copy);
        }
        if (name === 'library-current') {
          Object.assign(snapshot.stages.api, {
            source: 'api/contracts/', default_source: false, source_state: 'found', read: true, items: 10, files: 3,
          });
          Object.assign(snapshot.ids, { IAPI: 'internal_api', JOB: 'job' });
          const spec = snapshot.items.find((item) => item.id === 'SPEC-001');
          spec.title = 'Borrow book for JOB-2026';
          snapshot.items.push(
            { id: 'API-101', kind: 'api', stage: 'api', title: 'POST /jobs/JOB-2026', status: 'Draft',
              where: 'api/contracts/public.yaml:4', links: ['SPEC-001', 'JOB-302', 'JOB-301', 'JOB-305', 'JOB-306'] },
            { id: 'IAPI-201', kind: 'internal_api', stage: 'api', title: 'IAPI-201 — PUT /reserve', status: 'Reviewed',
              where: 'api/contracts/stock.internal.yaml:4', links: ['API-101', 'SPEC-001'] },
            { id: 'JOB-301', kind: 'job', stage: 'api', title: 'JOB-301, Send receipt · 500 retries', status: 'active',
              where: 'api/contracts/jobs.md:3', links: ['API-101', 'SPEC-001'] },
            { id: 'JOB-302', kind: 'job', stage: 'api', title: 'Old delivery job', status: 'removed',
              where: 'api/contracts/jobs.md:4', links: ['SPEC-001'] },
            { id: 'JOB-303', kind: 'job', stage: 'api', title: 'JOB-303 -', status: 'active',
              where: 'api/contracts/jobs.md:5', links: ['API-101'] },
            { id: 'JOB-304', kind: 'job', stage: 'api', title: 'JOB-304 -- Retry dispatch', status: 'active',
              where: 'api/contracts/jobs.md:6', links: ['API-101'] },
            { id: 'JOB-305', kind: 'job', stage: 'api', title: '', status: 'active',
              where: 'api/contracts/jobs.md:7', links: ['API-101'] },
            { id: 'JOB-306', kind: 'job', stage: 'api', title: '.', status: 'active',
              where: 'api/contracts/jobs.md:8', links: ['API-101'] },
            { id: 'IAPI-202', kind: 'internal_api', stage: 'api', title: 'IAPI-202 →', status: 'Draft',
              where: 'api/contracts/stock.internal.yaml:10', links: ['JOB-306'] },
            { id: 'API-102', kind: 'api', stage: 'api', title: 'API-102', status: 'Draft',
              where: 'api/contracts/public.yaml:8', links: ['JOB-305', 'SPEC-001'] },
          );
        }
        if (name === 'library-one-part') {
          snapshot.project.parts = ['web'];
          // The diagram belongs to the common source, but approval was
          // recorded for the one declared part. This is a distinct scope.
          for (const record of Object.values(snapshot.stages)) {
            const entry = {};
            for (const key of ['state', 'checkpoints', 'checkpoint', 'checkpoint_date', 'next', 'updated']) {
              if (Object.hasOwn(record, key)) { entry[key] = record[key]; delete record[key]; }
            }
            record.state = 'unknown';
            record.parts = { web: entry };
          }
          snapshot.stages.domain.parts.web = { state: 'done', checkpoints: [
            { approved: '대여 업무 용어 승인', by: 'product owner', date: '2026-01-02', legacy: '01-domain' },
          ] };
        }
        const pushed = await fetch(url + '/api/snapshots', {
          method: 'POST', headers: { ...data.agent.headers, 'Content-Type': 'application/json' }, body: JSON.stringify(snapshot),
        });
        if (pushed.status !== 201) throw new Error('stage key fixture was refused');
      }
      const screen = db.prepare(`SELECT d.id, g.id AS drawing FROM diagrams d
        JOIN project_spaces p ON p.id=d.project_id JOIN drawings g ON g.diagram_id=d.id
        WHERE p.name='library-legacy' AND d.kind='screen_states' ORDER BY d.id LIMIT 1`).get();
      const picture = idOf('dg', screen.id);
      const comment = await fetch(url + '/api/spaces/library-legacy/comments', {
        method: 'POST', headers: { ...data.agent.headers, 'Content-Type': 'application/json',
          'Idempotency-Key': `"${newId('nw')}"`, 'Nexus-Session': 'browser-check' },
        body: JSON.stringify({ part: '', stage: '08-screen-states', diagram: picture, item: '',
          text: '반납 확인을 먼저 보여 주세요.', asks: 'answer' }),
      });
      if (comment.status !== 201) throw new Error('old stage comment fixture was refused');
      const thread = (await comment.json()).id;
      const sitemap = db.prepare(`SELECT d.id FROM diagrams d JOIN project_spaces p ON p.id=d.project_id
        WHERE p.name='library-legacy' AND d.kind='sitemap'`).get();
      stageExamples = { diagram: picture, thread, sitemap: idOf('dg', sitemap.id) };
    }
  } catch (error) {
    await close();
    throw error;
  }
  return {
    url, stageExamples,
    thread: idOf('nc', 1),
    diagram: idOf('dg', 1),
    views: () => currentViews(db, Date.now),
    addFlowPin: (name, { x, y, screen }) => {
      const row = db.prepare(`SELECT d.id AS diagram, g.id AS drawing FROM diagrams d
        JOIN project_spaces p ON p.id = d.project_id JOIN drawings g ON g.diagram_id = d.id
        WHERE p.name = ? AND g.status = 'drawn' ORDER BY g.id DESC LIMIT 1`).get(name);
      db.prepare(`INSERT INTO picture_pins (diagram_id,drawing_id,x,y,screen,note,author,created_at)
        VALUES (?,?,?,?,?,'가상 확인 메모','owner',?)`).run(row.diagram,row.drawing,x,y,screen,new Date().toISOString());
    },
    pinsOf: (name) => db.prepare(`SELECT pin.x, pin.y, pin.screen FROM picture_pins pin
      JOIN diagrams d ON d.id = pin.diagram_id JOIN project_spaces p ON p.id = d.project_id
      WHERE p.name = ? ORDER BY pin.id`).all(name).map(row => ({ ...row })),
    positionsOf: (name) => db.prepare(`SELECT p.element_key AS key, p.x, p.y FROM element_positions p
      JOIN diagrams d ON d.id = p.diagram_id JOIN project_spaces s ON s.id = d.project_id
      WHERE s.name = ? ORDER BY p.element_key`).all(name).map((row) => ({ ...row })),
    openWorkshop: () => {
      const project = db.prepare("SELECT id FROM project_spaces WHERE name = 'interaction-demo'").get();
      const workshop = Number(db.prepare("INSERT INTO workshops (project_id, state, opened_at) VALUES (?, 'open', ?)").run(project.id, new Date().toISOString()).lastInsertRowid);
      for (const step of ['0', '1', '1-b', '2', '3', '4', '5', '6', '7', '8', '9']) db.prepare('INSERT INTO workshop_steps (project_id, workshop_id, step) VALUES (?, ?, ?)').run(project.id, workshop, step);
    },
    closeWorkshop: () => db.prepare("UPDATE workshops SET state = 'closed', closed_at = ? WHERE state = 'open'").run(new Date().toISOString()),
    removeElement: (key) => db.prepare("DELETE FROM elements WHERE drawing_id = (SELECT max(id) FROM drawings WHERE diagram_id = 1 AND status = 'drawn') AND element_key = ?").run(key),
    close,
  };
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  const fixture = await startFixture({ folder: process.argv[2] });
  console.log(fixture.url);
  process.on('SIGTERM', () => fixture.close());
}
