// A read-only projection of service-flow subgraphs. It does not write positions
// or change the original drawing. User-flow diagrams use their existing layout.
import { h, s } from './dom.js';

const KINDS = new Set(['terminal', 'step', 'decision', 'document', 'store', 'llm', 'grading']);
const ROLES = new Map([
  ['사람', 'person'], ['person', 'person'], ['ai', 'ai'],
  ['자동', 'automatic'], ['automatic', 'automatic'], ['시스템', 'system'], ['system', 'system'],
]);
const roleClass = role => typeof role === 'string' ? ROLES.get(role.toLowerCase()) : undefined;
// The 1440px panel has two scrollbar gutters and 48px of page padding.
// Four 152px columns fit even there at their original scale.
const COLUMN = 152;
const CARD = 116;
const FONT = 14;
const LINE = 20;
const clamp = n => Math.max(0, Math.min(1, n));
const inside = (p, b) => p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height;
const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const segments = points => points.slice(1).map((p, i) => [points[i], p]);
const hits = ([a, b], r) => a.x === b.x
  ? a.x > r.x && a.x < r.x + r.width && Math.max(a.y, b.y) > r.y && Math.min(a.y, b.y) < r.y + r.height
  : a.y > r.y && a.y < r.y + r.height && Math.max(a.x, b.x) > r.x && Math.min(a.x, b.x) < r.x + r.width;
const pathOf = points => points.map(({ x, y }, i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ');

// Nearest point on an orthogonal polyline, as a fraction of its length.
function nearestPathPoint(point, points) {
  let distance = Infinity, along = 0, total = 0;
  for (const [a, b] of segments(points)) {
    const dx = b.x-a.x, dy = b.y-a.y, length = Math.hypot(dx,dy);
    if (!length) continue;
    const fraction = clamp(((point.x-a.x)*dx+(point.y-a.y)*dy)/(length*length));
    const at = Math.hypot(point.x-a.x-dx*fraction, point.y-a.y-dy*fraction);
    if (at < distance) { distance = at; along = total + length*fraction; }
    total += length;
  }
  return { distance, fraction: total ? along/total : 0.5 };
}

// Conservative wrapping budget: all wide graphemes, including Hangul, get
// a full em; Latin glyphs get a full em too. Actual HTML wraps at word edges.
function rows(text, width) {
  const capacity = Math.max(1, Math.floor(width / FONT));
  let count = 1, used = 0;
  for (const word of String(text).split(/\s+/u)) {
    const size = [...word].length;
    if (used && used + 1 + size > capacity) { count++; used = 0; }
    else if (used) used++;
    if (size > capacity) count += Math.floor((size - 1) / capacity);
    used += size > capacity ? ((size - 1) % capacity) + 1 : size;
  }
  return count;
}

const idealLabelWidth = name => Math.max(44, [...name].reduce((n, c) => n + (c.codePointAt(0) > 127 ? 14 : 8), 8));
const labelWidthFor = (name, distance) => Math.min(132, distance-12, idealLabelWidth(name));

// Existing drawer output begins a service action with its actor and ends it
// with the role word when the source included a role sticker. New drawings
// additionally distinguish a sticker from an ordinary line of the same word.
export function serviceModel(diagram) {
  if (diagram.stage !== 'service-flow' || diagram.kind !== 'user_flow') return null;
  const elements = diagram.elements ?? [];
  const lanes = elements.filter(e => e.kind === 'lane');
  if (!lanes.length || lanes.length > 20 || lanes.some(e => e.parent || !e.name)) return null;
  const laneByKey = new Map(lanes.map((e, i) => [e.key, i]));
  const steps = [], edges = [];
  for (const [slot, e] of elements.entries()) {
    if (e.kind === 'lane') continue;
    if (['removed', 'unreadable', 'left_out'].includes(e.status)) return null;
    if (e.kind === 'arrow') { edges.push({ slot, element: e, from: e.detail?.from, to: e.detail?.to, name: e.name, label: null }); continue; }
    const lane = laneByKey.get(e.parent);
    if (!KINDS.has(e.kind) || lane === undefined || !e.detail?.box || !Array.isArray(e.detail.lines)
        || (e.detail.action_lines !== undefined && !Array.isArray(e.detail.action_lines))) return null;
    const lines = [...(e.detail.action_lines ?? e.detail.lines)];
    if (!e.detail.action_lines && lines[0] === lanes[lane].name) lines.shift();
    const role = e.detail.role === undefined ? (roleClass(lines.at(-1)) ? lines.at(-1) : null) : e.detail.role;
    if (!e.detail.action_lines && role && lines.at(-1) === role) lines.pop();
    // Do not guess at other markup/directives. The earlier drawing is still available.
    if (!lines.length || lines.some(line => typeof line !== 'string' || /<\/?[a-z][^>]*>/iu.test(line)) || (role && !roleClass(role))) return null;
    steps.push({ slot, element: e, lane, lines, role, ids: Array.isArray(e.detail.ids) ? e.detail.ids : [] });
  }
  if (!steps.length || steps.length > 100 || edges.length > 200) return null;
  const byKey = new Map(steps.map(step => [step.element.key, step]));
  if (edges.some(e => !byKey.has(e.from) || !byKey.has(e.to))) return null;
  // Source declaration order groups actions by actor. Traverse dependencies,
  // preferring the next declared arrow when branches are ready. If there is a
  // cycle, start its earliest remaining node and retain the returning arrow.
  const remaining = new Set(steps), ordered = [];
  const incoming = new Map(steps.map(step => [step, 0]));
  for (const edge of edges) incoming.set(byKey.get(edge.to), incoming.get(byKey.get(edge.to)) + 1);
  while (remaining.size) {
    const ready = [...remaining].filter(step => incoming.get(step) === 0);
    const priority = step => {
      const at = edges.findIndex(e => e.to === step.element.key);
      return at < 0 ? -1 : at;
    };
    ready.sort((a, b) => priority(a) - priority(b) || a.slot - b.slot);
    const next = ready[0] ?? remaining.values().next().value;
    next.row = ordered.length;
    ordered.push(next);
    remaining.delete(next);
    for (const edge of edges.filter(e => e.from === next.element.key)) {
      const target = byKey.get(edge.to);
      incoming.set(target, incoming.get(target) - 1);
    }
  }
  return { lanes, steps: ordered, edges, byKey };
}

// Keep all boxes in actor columns, one action per row. Each connector is given
// its own horizontal tracks in the row gaps. A connector skipping rows uses
// the vacant strips between columns, never a column occupied by actions.
export function serviceLayout(model) {
  const { lanes, steps, edges, byKey } = model;
  const width = lanes.length * COLUMN;
  const gaps = Array.from({ length: steps.length + 1 }, () => []);
  const routes = edges.map(edge => {
    const from = byKey.get(edge.from), to = byKey.get(edge.to);
    // A return goes round intervening rows via a column gutter, not back
    // through the same gap used by the forward request.
    const first = from.row + 1;
    const last = to.row;
    const route = { ...edge, from, to, first, last };
    route.startTrack = { route };
    route.endTrack = first === last ? route.startTrack : { route };
    gaps[first].push(route.startTrack);
    if (last !== first) gaps[last].push(route.endTrack);
    return route;
  });
  // Give multiple arrows different ports along the same side of a box.
  const ports = new Map();
  for (const r of routes) {
    const ends = [[r.from, true, 'startX'], [r.to, false, 'endX']];
    for (const [step, bottom, field] of ends) {
      const key = step.row + ':' + bottom;
      if (!ports.has(key)) ports.set(key, []);
      ports.get(key).push({ r, field, step });
    }
  }
  for (const group of ports.values()) {
    group.sort((a, b) => (a.field === 'startX' ? a.r.to.lane : a.r.from.lane) - (b.field === 'startX' ? b.r.to.lane : b.r.from.lane)
      || a.field.localeCompare(b.field));
    const reach = 48;
    for (const [i, p] of group.entries()) {
      const mid = p.step.lane * COLUMN + COLUMN / 2;
      const sameLane = p.r.from.lane === p.r.to.lane && p.r.first === p.r.last && p.r.name;
      p.r[p.field] = mid + (group.length === 1
        ? sameLane ? (p.field === 'startX' ? -42 : 42) : 0
        : Math.round(-reach + i * 2 * reach / (group.length - 1)));
    }
  }
  for (const route of routes) {
    if (route.from.lane !== route.to.lane || route.first !== route.last || !route.name) continue;
    const mid = route.from.lane * COLUMN + COLUMN / 2;
    const endGroup = ports.get(route.to.row + ':false');
    const startGroup = ports.get(route.from.row + ':true');
    if (endGroup.length === 1) route.endX = mid + (route.startX >= mid ? -42 : 42);
    else if (startGroup.length === 1) route.startX = mid + (route.endX >= mid ? -42 : 42);
  }
  let y = 12;
  for (const [index, tracks] of gaps.entries()) {
    // Incoming and outgoing tracks are independent; even long names get
    // vertical room to wrap over their own horizontal segment.
    for (const track of tracks) {
      const r = track.route;
      const labelWidth = r.first === r.last ? Math.max(44, labelWidthFor(r.name, Math.abs(r.startX-r.endX))) : Math.min(52, idealLabelWidth(r.name));
      y += r.name ? rows(r.name, labelWidth-4) * LINE + 10 : 12;
      track.y = y;
      y += 10;
    }
    y += 8;
    const step = steps[index];
    if (!step) break;
    const textRows = step.lines.reduce((sum, line) => sum + rows(line, CARD - 16), 0);
    const idRows = step.ids.length ? rows(step.ids.join(', '), CARD - 16) : 0;
    const height = Math.max(82, 16 + LINE * (textRows + idRows + 1) + 12);
    step.box = { x: step.lane * COLUMN + (COLUMN - CARD) / 2, y, width: CARD, height };
    y += height + 8;
  }
  const height = y + 12;
  const boxes = steps.map(step => step.box);
  const previous = [];
  const trackXs = Array.from({ length: lanes.length + 1 }, (_, i) => i * COLUMN)
    .flatMap(x => [-12, -6, 6, 12].map(dx => x + dx)).filter(x => x >= 6 && x <= width - 6);

  function score(points, label) {
    const parts = segments(points);
    if (parts.some(part => boxes.some(box => hits(part, box)))) return Infinity;
    if (label && (boxes.some(box => overlaps(box, label)) || parts.some(part => hits(part, label)))) return Infinity;
    let conflicts = 0;
    for (const prev of previous) {
      if (prev.label && parts.some(part => hits(part, prev.label))) return Infinity;
      if (label && (prev.label && overlaps(label, prev.label) || segments(prev.points).some(part => hits(part, label)))) return Infinity;
      for (const [a, b] of parts) for (const [c, d] of segments(prev.points)) {
        // Shared connector tracks or crossings are undesirable, even though
        // neither covers a box or a label. Prefer a different vacant strip.
        const min = Math.min, max = Math.max;
        if (a.x === b.x && c.x === d.x && a.x === c.x &&
          max(min(a.y,b.y), min(c.y,d.y)) < min(max(a.y,b.y), max(c.y,d.y))) conflicts += 20;
        else if (a.y === b.y && c.y === d.y && a.y === c.y &&
          max(min(a.x,b.x), min(c.x,d.x)) < min(max(a.x,b.x), max(c.x,d.x))) conflicts += 20;
        else if (a.x === b.x && c.y === d.y && a.x > min(c.x,d.x) && a.x < max(c.x,d.x) && c.y > min(a.y,b.y) && c.y < max(a.y,b.y)) conflicts++;
        else if (a.y === b.y && c.x === d.x && c.x > min(a.x,b.x) && c.x < max(a.x,b.x) && a.y > min(c.y,d.y) && a.y < max(c.y,d.y)) conflicts++;
      }
    }
    return conflicts;
  }
  for (const route of routes) {
    const { from, to, startX, endX, startTrack, endTrack, name } = route;
    const a = { x: startX, y: from.box.y + from.box.height };
    const b = { x: endX, y: to.box.y };
    const p = { x: startX, y: startTrack.y }, q = { x: endX, y: endTrack.y };
    const candidates = startTrack === endTrack ? [[a, p, q, b]] :
      trackXs.map(x => [a, p, { x, y: p.y }, { x, y: q.y }, q, b]);
    let best;
    for (const raw of candidates) {
      const points = raw.filter((point, i) => !i || point.x !== raw[i-1].x || point.y !== raw[i-1].y);
      const horizontal = segments(points).filter(([one, two]) => one.y === two.y && Math.abs(two.x-one.x) >= 64);
      const labels = name ? horizontal.map(([one, two]) => {
        const w = labelWidthFor(name, Math.abs(two.x-one.x));
        const h = rows(name, w - 4) * LINE;
        return { x: (one.x+two.x-w)/2, y: one.y-h-5, width: w, height: h };
      }) : [null];
      for (const label of labels) {
        const conflicts = score(points, label);
        if (!Number.isFinite(conflicts)) continue;
        const length = segments(points).reduce((sum, [a,b]) => sum + Math.abs(a.x-b.x) + Math.abs(a.y-b.y), 0);
        const cost = conflicts * 100000 + length;
        if (!best || cost < best.cost) best = { points, label, conflicts, cost };
      }
    }
    if (!best || best.conflicts) return null;
    Object.assign(route, best);
    previous.push(route);
  }
  return { width, height, routes, boxes };
}

const slotAttrs = slot => ({ 'data-service-slot': slot });
const roleChip = step => h('span', { class: 'service-role role-' + (roleClass(step.role) ?? 'unknown') }, step.role ?? '역할 미작성');
const action = step => [
  h('span', { class: 'service-action-role' }, step.element.kind === 'decision' ? h('span', { class: 'service-diamond', role: 'img', 'aria-label': '결정' }) : null, roleChip(step)),
  h('strong', { class: 'service-action-name' }, step.lines.map(line => h('span', {}, line))),
  step.ids.length ? h('span', { class: 'service-trace' }, step.ids.join(', ')) : null,
];

function arrowHead(points) {
  const b = points.at(-1), a = points.at(-2);
  const dx = Math.sign(b.x-a.x), dy = Math.sign(b.y-a.y);
  return `${b.x},${b.y} ${b.x-8*dx+4*dy},${b.y-8*dy-4*dx} ${b.x-8*dx-4*dy},${b.y-8*dy+4*dx}`;
}

function foreign(box, child, attrs = {}) {
  return s('foreignObject', { ...box, ...attrs }, child);
}

function laneDividers(model, layout) {
  // A header is a separate sticky strip. Break only the background divider
  // behind a handoff label so its letters never touch a lane boundary.
  const parts = [];
  for (let col = 1; col < model.lanes.length; col++) {
    const x = col * COLUMN;
    const breaks = layout.routes.map(r => r.label).filter(b => b && x >= b.x-4 && x <= b.x+b.width+4)
      .sort((a,b) => a.y-b.y);
    let y = 0;
    for (const b of breaks) {
      if (b.y-3 > y) parts.push(s('line', { x1: x, x2: x, y1: y, y2: b.y-3, class: 'service-divider' }));
      y = Math.max(y, b.y+b.height+3);
    }
    if (y < layout.height) parts.push(s('line', { x1: x, x2: x, y1: y, y2: layout.height, class: 'service-divider' }));
  }
  return parts;
}

export function servicePicture(view, model, layout, phone) {
  const { width, height, routes } = layout;
  const anchors = new Map();
  const anchorNames = new Map(model.steps.map(step => [step.slot, step.lines.join(' ')]));
  for (const edge of model.edges) anchorNames.set(edge.slot, edge.name || model.byKey.get(edge.to).lines.join(' '));
  const keep = (slot, el) => {
    el.setAttribute('aria-label', anchorNames.get(slot));
    anchors.set(slot, el);
    return el;
  };
  let canvas, wrap;
  if (phone) {
    wrap = h('div', { class: 'service-list-wrap' },
      h('ol', { class: 'service-list', 'aria-label': '서비스 흐름 단계' }, model.steps.map(step =>
        h('li', { class: 'service-list-step' },
          keep(step.slot, h('div', { class: 'service-list-action', ...slotAttrs(step.slot) },
            h('span', { class: 'service-list-actor' }, model.lanes[step.lane].name), action(step))),
          model.edges.filter(edge => edge.from === step.element.key).map(edge => {
            const to = model.byKey.get(edge.to);
            return keep(edge.slot, h('div', { class: 'service-list-handoff', ...slotAttrs(edge.slot) },
              h('span', {}, h('span', { 'aria-hidden': 'true' }, to.row <= step.row ? '↺ ' : '↓ '),
                h('span', { class: 'sr-only' }, to.row <= step.row ? '이전 단계로 전달: ' : '다음 단계로 전달: '), edge.name || '다음 단계'),
              h('span', {}, `${to.row+1}. ${model.lanes[to.lane].name} · ${to.lines.join(' ')}`)));
          })))));
    canvas = h('div', { class: 'service-phone-board', 'data-service-zoom': view.zoom ?? 1 }, wrap);
  } else {
    const zoom = view.zoom ?? 1;
    const headerHeight = Math.max(40, ...model.lanes.map(lane => 16 + rows(lane.name, COLUMN-20)*LINE));
    const header = s('svg', { class: 'service-lane-header', width: width*zoom, height: headerHeight*zoom, viewBox: `0 0 ${width} ${headerHeight}`, 'aria-label': '행위자' },
      model.lanes.map((lane, col) => foreign({ x: col*COLUMN, y: 0, width: COLUMN, height: headerHeight }, h('div', { class: 'service-lane-name' }, lane.name))));
    const svg = s('svg', { class: 'pic service-lane-svg', width: width*zoom, height: height*zoom, viewBox: `0 0 ${width} ${height}`, 'aria-label': '서비스 흐름, 위에서 아래로' },
      model.lanes.map((_, col) => s('rect', { class: 'service-lane-bg', x: col*COLUMN, y: 0, width: COLUMN, height, 'data-alternate': col%2 ? '' : null })),
      laneDividers(model, layout),
      routes.map(route => s('g', { class: 'service-connector', 'data-service-edge': route.slot },
        s('path', { d: pathOf(route.points), class: 'service-line l-' + route.element.detail.line }),
        s('polygon', { class: 'service-head l-' + route.element.detail.line, points: arrowHead(route.points) }),
        route.label ? keep(route.slot, foreign(route.label, h('div', { class: 'service-handoff' }, route.name), { ...slotAttrs(route.slot) }))
          : keep(route.slot, s('path', { d: pathOf(route.points), class: 'service-hit', ...slotAttrs(route.slot) })))),
      model.steps.map(step => keep(step.slot, foreign(step.box,
        h('div', { class: 'service-card k-' + step.element.kind }, action(step)), { ...slotAttrs(step.slot) }))));
    wrap = h('div', { class: 'pic-wrap service-lane-wrap' }, svg);
    canvas = h('div', { class: 'boardbox service-lane-board' }, header, wrap);
    view.svg = svg;
    view.size = { width, height };
    view.serviceHeaderHeight = headerHeight;
    view.serviceZoom = zoom => {
      header.setAttribute('width', width*zoom);
      header.setAttribute('height', headerHeight*zoom);
    };
  }
  view.box = canvas;
  view.service = { model, anchors, wrap, phone };
  return canvas;
}

const SERVICE_PIN = /^service:(0|[1-9]\d{0,5})$/u;
export function fallbackServicePoint(view, pin) {
  if (pin.screen === null) return pin;
  const match = SERVICE_PIN.exec(pin.screen);
  const element = match && view.diagram.elements?.[Number(match[1])];
  const place = view.displayPlace ?? view.place;
  if (!element || !place) return null;
  const box = place.boxes.get(element.key) ?? place.labels.get(element.key);
  if (box) return { x: box.x+pin.x*box.width, y: box.y+pin.y*box.height };
  const points = place.lines.get(element.key);
  if (!points?.length) return null;
  const parts = segments(points).map(([a,b]) => ({ a, b, length: Math.hypot(b.x-a.x,b.y-a.y) }));
  let left = pin.x*parts.reduce((sum,p) => sum+p.length,0);
  for (const {a,b,length} of parts) {
    if (left <= length && length > 0) return { x:a.x+(b.x-a.x)*left/length, y:a.y+(b.y-a.y)*left/length };
    left -= length;
  }
  return points.at(-1);
}

export function servicePinAnchor(view, pin) {
  const { anchors, model } = view.service;
  const match = SERVICE_PIN.exec(pin.screen);
  if (match) return { anchor: anchors.get(Number(match[1])), x: pin.x, y: pin.y };
  if (pin.screen !== null) return null;
  // Agents can place a pin using the API's original drawing coordinates.
  // Map only an actual old action or label to the corresponding anchor.
  for (const step of model.steps) {
    const b = step.element.detail.box;
    if (inside(pin, b)) return { anchor: anchors.get(step.slot), x: clamp((pin.x-b.x)/b.width), y: clamp((pin.y-b.y)/b.height) };
  }
  for (const edge of model.edges) {
    const b = edge.element.detail?.label_box;
    if (b && inside(pin, b)) return { anchor: anchors.get(edge.slot), x: clamp((pin.x-b.x)/b.width), y: clamp((pin.y-b.y)/b.height) };
  }
  const nearest = model.edges.map(edge => ({
    edge, ...nearestPathPoint(pin, edge.element.detail?.points ?? []),
  })).sort((a,b) => a.distance-b.distance)[0];
  if (nearest?.distance <= 8) return { anchor: anchors.get(nearest.edge.slot), x: nearest.fraction, y: 0.5 };
  return null;
}

export function servicePinPoint(view, pin) {
  const found = servicePinAnchor(view, pin);
  if (!found?.anchor) return null;
  const base = view.service.wrap.getBoundingClientRect(), rect = found.anchor.getBoundingClientRect();
  const inset = (n, size) => Math.min(Math.max(16, n), Math.max(16, size-16));
  if (found.anchor.localName === 'path') {
    const point = found.anchor.getPointAtLength(found.x * found.anchor.getTotalLength()).matrixTransform(found.anchor.getScreenCTM());
    return { x: inset(point.x-base.left, base.width), y: inset(point.y-base.top, base.height) };
  }
  return { x: inset(rect.left-base.left+found.x*rect.width, base.width), y: inset(rect.top-base.top+found.y*rect.height, base.height) };
}

export function serviceLegend(model) {
  const kinds = new Set(model.steps.map(step => step.element.kind));
  const lines = new Set(model.edges.map(edge => edge.element.detail.line));
  const glyph = (mark, name) => h('li', {}, h('span', { 'aria-hidden': 'true' }, mark), name);
  return h('ul', { class: 'service-legend', 'aria-label': '범례' },
    glyph('□ ', '동작'), kinds.has('decision') ? glyph('◇ ', '결정') : null,
    kinds.has('terminal') ? h('li', {}, '둥근 상자: 시작·종료') : null,
    kinds.has('store') ? h('li', {}, '이중 테두리: 저장소') : null,
    kinds.has('llm') ? h('li', {}, '이중 테두리: LLM') : null,
    kinds.has('grading') ? h('li', {}, '점선 상자: 채점') : null,
    kinds.has('document') ? h('li', {}, '문서 상자: 문서') : null,
    lines.has('pass') || lines.has('thick') ? glyph('→ ', '전달') : null,
    lines.has('read') ? h('li', {}, '파란색 화살표: 조회') : null,
    lines.has('write') ? h('li', {}, '주황색 화살표: 기록') : null,
    lines.has('grade') ? h('li', {}, '점선 화살표: 채점') : null);
}

export function servicePoint(event, anchor) {
  const rect = anchor.getBoundingClientRect();
  if (anchor.localName === 'path' && event.type !== 'keydown') {
    const point = new DOMPoint(event.clientX,event.clientY).matrixTransform(anchor.getScreenCTM().inverse());
    const points = [...anchor.getAttribute('d').matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map(m => ({ x:Number(m[1]), y:Number(m[2]) }));
    return { screen: 'service:' + anchor.getAttribute('data-service-slot'), x: nearestPathPoint(point, points).fraction, y: 0.5 };
  }
  return { screen: 'service:' + anchor.getAttribute('data-service-slot'),
    x: event.type === 'keydown' || !rect.width ? 0.5 : clamp((event.clientX-rect.left)/rect.width),
    y: event.type === 'keydown' || !rect.height ? 0.5 : clamp((event.clientY-rect.top)/rect.height) };
}
