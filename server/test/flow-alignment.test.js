import assert from 'node:assert/strict';
import { test } from 'node:test';
import './screen-page.js'; // Resolve the shared web layout module as the server does.
const { flowAlignment, flowDiagram } = await import('../web/picture.js');

const box = (x, y, width = 100, height = 80) => ({ x, y, width, height });
const element = (key, kind, shape, parent) => ({ key, kind, parent, detail: { box: shape } });

test('flow alignment uses the same reversible display transform for historical and current regions', () => {
  const timeline = element('lane', 'lane', box(4828, 0, 3092, 1184));
  const context = element('context', 'context', box(0, 1232, 1804, 460));
  const event = element('event', 'event', box(5100, 40), timeline.key);
  const hotspotLane = element('hotspots', 'hotspot_lane', box(5000, 1740, 400, 100));
  const hotspot = { ...element('hotspot', 'hotspot', box(5200, 1750), hotspotLane.key), position: { x: 5300, y: 1750 } };
  const row = element('command', 'command', box(50, 1400), context.key);
  const source = { kind: 'ddd_board', elements: [timeline, event, context, row, hotspotLane, hotspot] };
  const original = structuredClone(source);
  const legacy = flowDiagram(source);
  assert.equal(legacy.legacyFlowLayout, true);
  assert.equal(legacy.elements.find(e => e.key === hotspot.key).position, null);
  assert.equal(legacy.elements.find(e => e.key === context.key).detail.box.x, 0);
  assert.deepEqual(source, original);

  for (const diagram of [legacy, { kind: 'ddd_board', elements: [timeline, event,
    element('context', 'context', box(3000, 1232, 260, 132)),
    element('hotspots', 'hotspot_lane', box(5000, 1412, 400, 100)),
    element('hotspot', 'hotspot', box(5200, 1422), 'hotspots')] }]) {
    const stored = structuredClone(diagram);
    const alignment = flowAlignment(diagram);
    for (const shape of diagram.elements.filter(e => ['lane', 'context', 'hotspot_lane'].includes(e.kind))) {
      assert.equal(alignment.project(shape.detail.box.x, shape.detail.box.y), 4828);
      assert.equal(shape.detail.box.x + alignment.offsetOf(shape.key), 4828);
    }
    assert.equal(alignment.offsetOf('event'), 0);
    const moved = { ...diagram, elements: diagram.elements.map(e => e.key === 'event' ? { ...e, position: { x: 5100, y: 1200 } } : e) };
    assert.equal(flowAlignment(moved).offsetOf('event'), alignment.offsetOf('event'), 'a moved event in the gap retains its source-region translation');
    // Include empty canvas, the gaps, the boxes, and deliberately off-board positions.
    for (const y of [-30, 0, 20, 1184, 1200, 1232, 1300, 1370, 1430, 2000]) {
      const at = alignment.project(25, y);
      assert.ok(Math.abs(alignment.unproject(at, y) - 25) < 1e-8);
    }
    assert.deepEqual(diagram, stored);
  }
});

test('a board without separate known regions is not interpreted as a stacked flow layout', () => {
  const lane = element('lane', 'lane', box(30, 30, 400, 100));
  const context = element('context', 'context', box(0, 60, 200, 100));
  assert.equal(flowAlignment({ elements: [lane, context] }), null);
  assert.equal(flowAlignment({ elements: [context] }), null);
  assert.equal(flowAlignment({ elements: [lane, element('map', 'context', box(0, 180)),
    element('loose', 'event', box(20, 250))] }), null);
  assert.equal(flowAlignment({ elements: [lane, element('map', 'context', box(0, 180)),
    { key: 'cross', kind: 'dependency', detail: { from: 'lane', to: 'map', points: [{ x: 40, y: 130 }, { x: 40, y: 180 }] } }] }), null);
});
