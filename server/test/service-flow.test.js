import assert from 'node:assert/strict';
import { test } from 'node:test';
import { serviceExamples } from '../browser/service-examples.js';
import { userFlow } from '../src/user-flow.js';
import { serviceModel, serviceLayout, fallbackServicePoint, servicePinAnchor } from '../web/service-flow.js';

const modelOf = (text, stage = 'service-flow') => serviceModel({
  ...userFlow({ text, stage, key: 'flow.md' }), stage, kind: 'user_flow',
});

test('service lanes follow graph order, not actor declaration order (SPEC-006)', () => {
  const model = modelOf(serviceExamples[0][2]);
  assert.deepEqual(model.steps.map(s => s.element.key), ['A', 'B', 'C', 'D']);
  assert.deepEqual(model.steps.map(s => s.lane), [0, 1, 2, 0]);
  assert.deepEqual(model.steps.map(s => s.role), ['사람', '사람', '자동', '사람']);
  assert.deepEqual(model.steps[0].lines, ['대출 신청']);
  assert.deepEqual(model.steps[0].ids, ['REQ-001']);
  assert.equal(modelOf(serviceExamples[0][2], 'user-flow'), null);
  const old = userFlow({ text: serviceExamples[0][2], stage: 'service-flow', key: 'flow.md' });
  for (const e of old.elements) { delete e.detail.role; delete e.detail.action_lines; }
  const original = serviceModel({ ...old, stage: 'service-flow', kind: 'user_flow' });
  assert.deepEqual(original.steps.map(s => s.role), model.steps.map(s => s.role));
});

test('a role sticker before the trace ID preserves its spelling and comparison text', () => {
  const model = modelOf('\x60\x60\x60mermaid\nflowchart LR\nsubgraph L\nA{"점수 &gt; 80?<br/><span>ai</span><br/>REQ-001"}\nend\n\x60\x60\x60');
  assert.deepEqual(model.steps[0].lines, ['점수 > 80?']);
  assert.deepEqual(model.steps[0].ids, ['REQ-001']);
  assert.equal(model.steps[0].role, 'ai');
  assert.ok(serviceLayout(model));
});

test('literal angle-bracket text is not mistaken for unsupported markup', () => {
  const text = '\x60\x60\x60mermaid\nflowchart LR\nsubgraph L\nA["List&lt;Item&gt; 반환"]\nend\n\x60\x60\x60';
  assert.deepEqual(modelOf(text).steps[0].lines, ['List<Item> 반환']);
  const raw = userFlow({ text, stage: 'service-flow', key: 'flow.md' });
  const step = raw.elements.find(e => e.kind === 'step');
  step.detail.lines = ['<b>unsupported</b>'];
  assert.equal(serviceModel({ ...raw, stage: 'service-flow', kind: 'user_flow' }), null);
});

test('the three library examples have orthogonal routes with no connector crossings', () => {
  for (const [name, , text] of serviceExamples) {
    const layout = serviceLayout(modelOf(text));
    assert.ok(layout, name);
    for (const route of layout.routes) {
      assert.ok(route.cost < 100000, name + ': ' + route.element.key);
      assert.ok(route.points.slice(1).every((b, i) => b.x === route.points[i].x || b.y === route.points[i].y));
    }
  }
});

test('five lanes scroll at reading size; missing or nested lanes fall back', () => {
  const text = '\x60\x60\x60mermaid\nflowchart LR\n' + Array.from({length: 5}, (_,i) => `subgraph L${i}["Actor ${i}"]\nA${i}["Step ${i}"]\nend`).join('\n')
    + '\nA0 --> A1 --> A2 --> A3 --> A4\n\x60\x60\x60';
  const layout = serviceLayout(modelOf(text));
  assert.ok(layout.width > 720);
  assert.equal(layout.boxes.length, 5);
  assert.equal(modelOf('\x60\x60\x60mermaid\nflowchart LR\nA --> B\n\x60\x60\x60'), null);
  assert.equal(modelOf('\x60\x60\x60mermaid\nflowchart LR\nsubgraph L\nsubgraph M\nA --> B\nend\nend\n\x60\x60\x60'), null);
  assert.equal(modelOf('\x60\x60\x60mermaid\nflowchart LR\nsubgraph L\nA\nend\nA --> B\n\x60\x60\x60'), null);
});

test('return paths keep their direction in a cyclic service flow', () => {
  const m = modelOf('\x60\x60\x60mermaid\nflowchart LR\nsubgraph L\nA\nend\nsubgraph M\nB\nend\nA -->|request| B\nB -->|retry| A\n\x60\x60\x60');
  const l = serviceLayout(m);
  assert.ok(l);
  const retry = l.routes.find(r => r.name === 'retry');
  assert.ok(retry.points[0].y > retry.points.at(-1).y);
  assert.ok(retry.cost < 100000);
});

test('a service slot can still locate its original drawing anchor in the fallback view', () => {
  const diagram = { elements: [{ key: 'action' }, { key: 'handoff' }, { key: 'unlabelled' }] };
  const place = {
    boxes: new Map([['action', { x: 100, y: 200, width: 100, height: 80 }]]),
    labels: new Map([['handoff', { x: 250, y: 240, width: 50, height: 20 }]]),
    lines: new Map([['unlabelled', [{x:0,y:0},{x:10,y:0},{x:10,y:30}]]]),
  };
  const at = slot => fallbackServicePoint({ diagram, place }, { screen: 'service:'+slot, x: 0.5, y: 0.5 });
  assert.deepEqual(at(0), { x:150, y:240 });
  assert.deepEqual(at(1), { x:275, y:250 });
  assert.deepEqual(at(2), { x:10, y:10 });
  assert.equal(at(3), null);
});


test('service lane text follows review cleanup while retaining explicit trace IDs', () => {
  const diagram = userFlow({ text: serviceExamples[0][2], stage: 'service-flow', key: 'flow.md' });
  const lane = diagram.elements.find(e => e.kind === 'lane');
  lane.name += ' https://example.invalid/path';
  const step = diagram.elements.find(e => e.kind === 'step');
  step.detail.action_lines = ['대출 신청 REQ-999 https://example.invalid/path 38a1234 dg_000000000001'];
  const arrow = diagram.elements.find(e => e.kind === 'arrow');
  arrow.name = '전달 38a1234';
  const model = serviceModel({ ...diagram, stage: 'service-flow', kind: 'user_flow' });
  assert.equal(model.lanes[0].name, '고객');
  assert.deepEqual(model.steps.find(s => s.element === step).lines, ['대출 신청']);
  assert.deepEqual(model.steps.find(s => s.element === step).ids, ['REQ-001']);
  assert.equal(model.edges.find(e => e.element === arrow).name, '전달');
});

test('absolute service pins use actual fallback boxes and rerouted labels and lines', () => {
  const action = { key: 'action', detail: { box: {x:0,y:0,width:100,height:80} } };
  const handoff = { key: 'handoff', detail: { label_box: {x:0,y:100,width:50,height:20} } };
  const edge = { key: 'edge', detail: { points: [{x:0,y:200},{x:10,y:200}] } };
  const place = {
    boxes: new Map([['action', {x:100,y:200,width:100,height:80}]]),
    labels: new Map([['handoff', {x:250,y:240,width:50,height:20}]]),
    lines: new Map([['edge', [{x:350,y:260},{x:390,y:260}]]]),
  };
  const view = { place, service: {
    model: { steps: [{slot:1,element:action}], edges:[{slot:2,element:handoff},{slot:3,element:edge}] },
    anchors: new Map([[1,'action'],[2,'handoff'],[3,'line']]),
  } };
  const at = (x,y) => servicePinAnchor(view, {screen:null,x,y});
  assert.deepEqual(at(150,240), {anchor:'action',x:0.5,y:0.5});
  assert.deepEqual(at(275,250), {anchor:'handoff',x:0.5,y:0.5});
  assert.deepEqual(at(370,260), {anchor:'line',x:0.5,y:0.5});
  assert.equal(at(50,40), null);
});
