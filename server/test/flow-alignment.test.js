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
      assert.equal(shape.detail.box.x + alignment.offsetForBox(shape.detail.box), 4828);
    }
    assert.equal(alignment.offsetForBox(event.detail.box), 0);
    assert.equal(alignment.offsetForBox(box(5100, 1200)), null, 'a box spanning distinct offsets cannot be projected as a rectangle');
    const summary = diagram.elements.find(e => e.kind === 'context').detail.box;
    assert.equal(alignment.offsetForBox(box(summary.x, summary.y + 10, 100, 80)), 4828 - summary.x);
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
  const loose = element('loose', 'event', box(20, 250));
  const alignment = flowAlignment({ elements: [lane, element('map', 'context', box(0, 180)), loose] });
  assert.equal(alignment.offsetForBox(loose.detail.box), 30);
  assert.equal(alignment.offsetForBox(box(20, 120, 100, 30)), 0);
  assert.equal(alignment.offsetForBox(box(20, 120, 100, 50)), null);
});

test('invalid box placeholders do not supply alignment extents', () => {
  const lane = element('lane', 'lane', box(4828, 0, 3092, 1184));
  const context = element('context', 'context', box(120, 1232, 260, 132));
  const invalid = [
    element('missing-x', 'context', { y: 1232, width: 260, height: 132 }),
    element('zero-width', 'context', box(-10000, 1232, 0, 132)),
    element('bad-width', 'context', { x: -10000, y: 1232, width: '260', height: 132 }),
  ];
  const alignment = flowAlignment({ elements: [lane, context, ...invalid] });
  assert.equal(alignment.project(context.detail.box.x, context.detail.box.y), 4828);
  assert.equal(alignment.offsetForBox(context.detail.box), 4708);
  assert.equal(flowAlignment({ elements: [lane, ...invalid] }), null);
});
