// A read-only projection of service-flow subgraphs. It does not write positions
// or change the original drawing. User-flow diagrams use their existing layout.
import { h, s } from './dom.js';
import { reviewText } from './review-text.js';

const KINDS = new Set(['terminal', 'step', 'decision', 'document', 'store', 'llm', 'grading']);
const ROLES = new Map([
  ['사람', 'person'], ['person', 'person'], ['ai', 'ai'],
  ['자동', 'automatic'], ['automatic', 'automatic'], ['시스템', 'system'], ['system', 'system'],
]);
const roleClass = role => typeof role === 'string' ? ROLES.get(role.toLowerCase()) : undefined;
const FONT = 14;
const LINE = 20;
const clamp = n => Math.max(0, Math.min(1, n));
const inside = (p, b) => p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height;
const segments = points => points.slice(1).map((p, i) => [points[i], p]);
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

const idealLabelWidth = name => Math.max(44, [...name].length*FONT + 8);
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
    if (e.kind === 'arrow') { edges.push({ slot, element: e, from: e.detail?.from, to: e.detail?.to, name: reviewText(e.name), label: null }); continue; }
    const lane = laneByKey.get(e.parent);
    if (!KINDS.has(e.kind) || lane === undefined || !e.detail?.box || !Array.isArray(e.detail.lines)
        || (e.detail.action_lines !== undefined && !Array.isArray(e.detail.action_lines))) return null;
    const lines = [...(e.detail.action_lines ?? e.detail.lines)];
    if (!e.detail.action_lines && lines[0] === lanes[lane].name) lines.shift();
    const role = e.detail.role === undefined ? (roleClass(lines.at(-1)) ? lines.at(-1) : null) : e.detail.role;
    if (!e.detail.action_lines && role && lines.at(-1) === role) lines.pop();
    // Check the source lines, not the decoded action text: an escaped
    // comparison or type name is ordinary text, not an unsupported tag.
    if (!lines.length || lines.some(line => typeof line !== 'string') ||
        e.detail.lines.some(line => typeof line !== 'string' || /<\/?[a-z][^>]*>/iu.test(line)) ||
        (role && !roleClass(role))) return null;
    const readable = lines.map(line => reviewText(line)).filter(Boolean);
    steps.push({ slot, element: e, lane, lines: readable.length ? readable : ['이름 없는 항목'], role, ids: Array.isArray(e.detail.ids) ? e.detail.ids : [] });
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
  return { lanes: lanes.map(lane => ({ ...lane, name: reviewText(lane.name, '이름 없는 항목') })), steps: ordered, edges, byKey };
}

// At reading size lanes fill the available width up to 280px each. Keep
// the existing minimum so five columns scroll inside a narrow stage panel.
export const serviceColumn = (model, available = 0) =>
  Math.max(152, Math.min(280, Math.floor(available / model.lanes.length)));

const CLEAR = 16; // 12px clear even with the widest connector strokes
const CARD_MARGIN = 26;
const rectOf = ([a,b]) => ({ x: Math.min(a.x,b.x), y: Math.min(a.y,b.y),
  width: Math.abs(a.x-b.x), height: Math.abs(a.y-b.y) });
const distance = (a,b) => Math.hypot(
  Math.max(0, a.x-b.x-b.width, b.x-a.x-a.width),
  Math.max(0, a.y-b.y-b.height, b.y-a.y-a.height));
const simplify = raw => {
  const points = raw.filter((p,i) => !i || p.x !== raw[i-1].x || p.y !== raw[i-1].y);
  return points.filter((p,i) => !i || i === points.length-1 ||
    !(points[i-1].x === p.x && p.x === points[i+1].x || points[i-1].y === p.y && p.y === points[i+1].y));
};

// Try the shortest, simplest shape first: center-to-center vertical within
// one actor, then side-to-top with one turn for a handoff. Only obstructed
// paths use a reserved gutter, with independent 16px clearance checks.
export function serviceLayout(model, available = 0) {
  const { lanes, steps, edges, byKey } = model;
  const column = serviceColumn(model, available), width = lanes.length * column;
  const card = column - 2*CARD_MARGIN;
  const routes = edges.map(edge => ({ ...edge, from: byKey.get(edge.from), to: byKey.get(edge.to) }));
  // Prioritize nearby direct links, including the straight decision outcome.
  const order = [...routes].sort((a,b) => Math.abs(a.from.row-a.to.row)-Math.abs(b.from.row-b.to.row)
    || Number(a.from.lane !== a.to.lane)-Number(b.from.lane !== b.to.lane));
  // Reserve just enough gap for a named straight connection. The finite
  // routing budget also keeps pathological diagrams responsive.
  const straightGaps = new Map();
  for (const route of routes) {
    if (!route.name || route.from.lane!==route.to.lane || route.to.row!==route.from.row+1) continue;
    const x=route.from.lane*column+column/2;
    const w=Math.min(132,idealLabelWidth(route.name),Math.max(x,width-x)-12);
    const needed=rows(route.name,w-4)*LINE+4;
    straightGaps.set(route.from.row,Math.max(straightGaps.get(route.from.row)??0,needed));
  }
  let budget=20000;
  for (const gap of [32, 46, 66]) {
    let y = 24;
    for (const step of steps) {
      const textRows = step.lines.reduce((sum,line) => sum + rows(line,card-16),0);
      const idRows = step.ids.length ? rows(step.ids.join(', '),card-16) : 0;
      const height = Math.max(82,16 + LINE*(textRows+idRows+1)+12);
      step.box = {x:step.lane*column+CARD_MARGIN,y,width:card,height};
      y += height+Math.max(gap,straightGaps.get(step.row)??0);
    }
    const height = y+12;
    const boxes = steps.map(step => step.box), previous = [];
    const gutters = Array.from({length: lanes.length+1}, (_,i) => i*column)
      .flatMap(x => [x-8,x+8]).filter(x => x>=8 && x<=width-8);

    function valid(route, points, label) {
      const parts = segments(points).map(rectOf);
      if (parts.some((part,i) => boxes.some(box => {
        // A connector touches only its own source and destination ports.
        if (i===0 && box===route.from.box || i===parts.length-1 && box===route.to.box) return false;
        return distance(part,box)<CLEAR;
      }))) return false;
      if (label && (label.x<0 || label.y<0 || label.x+label.width>width || label.y+label.height>height ||
          boxes.some(box => distance(box,label)<2) || parts.some(part => distance(part,label)<3))) return false;
      return previous.every(prev => {
        const old = segments(prev.points).map(rectOf);
        return parts.every(part => old.every(other => distance(part,other)>=CLEAR) &&
          (!prev.label || distance(part,prev.label)>=3)) &&
          (!label || (!prev.label || distance(label,prev.label)>=2) && old.every(part => distance(part,label)>=3));
      });
    }

    function labelsFor(route, points) {
      if (!route.name) return [null];
      const labels = [];
      // Each handoff name sits centered above its own horizontal segment.
      for (const [a,b] of segments(points)) {
        if (a.y !== b.y || Math.abs(a.x-b.x)<56) continue;
        const w = labelWidthFor(route.name,Math.abs(a.x-b.x));
        const h = rows(route.name,w-4)*LINE;
        labels.push({x:(a.x+b.x-w)/2,y:a.y-h-5,width:w,height:h});
      }
      // A straight same-lane transition has its name next to the vertical line.
      if (points.length===2 && points[0].x===points[1].x) {
        const [a,b] = points;
        for (const side of [1,-1]) {
          const room = side===1 ? width-a.x-12 : a.x-12;
          const w = Math.min(132,idealLabelWidth(route.name),room);
          if (w<44) continue;
          const h = rows(route.name,w-4)*LINE;
          for (const fraction of [.5,.25,.75]) labels.push({x:side===1?a.x+8:a.x-w-8,
            y:a.y+(b.y-a.y)*fraction-h/2,width:w,height:h});
        }
      }
      return labels;
    }

    function routeOne(route) {
      const {from,to} = route, f=from.box,t=to.box;
      const fx=f.x+f.width/2, fy=f.y+f.height/2, tx=t.x+t.width/2;
      const side = to.lane>=from.lane ? 1 : -1;
      const forward = to.row>from.row;
      const start = (side,offset=0) => ({x:side===1?f.x+f.width:f.x,y:fy+offset});
      const end = (offset=0) => ({x:tx+offset,y:t.y});
      let best = null;
      function consider(raw, penalty=0) {
        if (--budget<0) return;
        const points = simplify(raw);
        if (points.length<2 || points.some((p,i) => i && p.x!==points[i-1].x && p.y!==points[i-1].y)) return;
        for (const label of labelsFor(route,points)) {
          if (!valid(route,points,label)) continue;
          const length = segments(points).reduce((sum,[a,b]) => sum+Math.abs(a.x-b.x)+Math.abs(a.y-b.y),0);
          const bends = points.length-2;
          if (!best || bends<best.bends || bends===best.bends &&
              (penalty<best.penalty || penalty===best.penalty && length<best.cost)) best={points,label,bends,penalty,cost:length};
        }
      }
      if (forward && from.lane===to.lane) consider([{x:fx,y:f.y+f.height},end()]);
      if (forward && from.lane!==to.lane) {
        const a=start(side), b=end();
        consider([a,{x:b.x,y:a.y},b]);
      }
      if (best) return best;
      // A blocked path may leave either side and use a vertical corridor.
      // Alternate ports are necessary only if a center port is occupied.
      const offsets = [0,-20,20];
      for (const offset of offsets) for (const endOffset of offsets) {
        if (Math.abs(offset)>f.height/2-12 || Math.abs(endOffset)>t.width/2-12) continue;
        const b=end(endOffset);
        for (const sourceSide of [side,-side]) {
          const a=start(sourceSide,offset);
          for (const gx of gutters) {
            if ((gx-a.x)*sourceSide<CLEAR) continue;
            for (const approach of [16,Math.floor(gap/2),gap-16]) {
              const gy=t.y-approach;
              consider([a,{x:gx,y:a.y},{x:gx,y:gy},{x:b.x,y:gy},b],Math.abs(offset)+Math.abs(endOffset));
            }
          }
        }
        // When the same actor has an intervening box, preserve the lower
        // exit and use a free gutter after it.
        if (from.lane===to.lane && forward) {
          const a={x:fx+offset,y:f.y+f.height};
          if (Math.abs(offset)<=f.width/2-12) for (const gx of gutters) {
            const sy=a.y+16, gy=t.y-16;
            if (sy>gy) continue;
            consider([a,{x:a.x,y:sy},{x:gx,y:sy},{x:gx,y:gy},{x:b.x,y:gy},b],Math.abs(offset)+Math.abs(endOffset));
          }
        }
        // With a free alternate port, a direct handoff still needs one bend.
        if (forward && from.lane!==to.lane) {
          const a=start(side,offset);
          consider([a,{x:b.x,y:a.y},b],Math.abs(offset)+Math.abs(endOffset));
        }
      }
      return best;
    }

    let success=true;
    for (const route of order) {
      const best=routeOne(route);
      if (!best) { success=false; break; }
      Object.assign(route,best);
      previous.push(route);
    }
    if (success) return {width,height,column,routes,boxes};
    if (budget<0) break;
  }
  // When no non-overlapping route can be found, preserve the original drawing
  // rather than displaying an ambiguous crossing.
  return null;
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

export function servicePicture(view, model, layout, phone) {
  const { width, height, routes, column } = layout ?? {};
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
    const headerHeight = Math.max(40, ...model.lanes.map(lane => 16 + rows(lane.name, column-20)*LINE));
    const header = s('svg', { class: 'service-lane-header', width: width*zoom, height: headerHeight*zoom, viewBox: `0 0 ${width} ${headerHeight}`, 'aria-label': '행위자' },
      model.lanes.map((lane, col) => foreign({ x: col*column, y: 0, width: column, height: headerHeight }, h('div', { class: 'service-lane-name', 'data-alternate': col%2 ? '' : null }, lane.name))));
    const svg = s('svg', { class: 'pic service-lane-svg', width: width*zoom, height: height*zoom, viewBox: `0 0 ${width} ${height}`, 'aria-label': '서비스 흐름, 위에서 아래로' },
      model.lanes.map((_, col) => s('rect', { class: 'service-lane-bg', x: col*column, y: 0, width: column, height, 'data-alternate': col%2 ? '' : null })),
      routes.map(route => s('g', { class: 'service-connector', 'data-service-edge': route.slot, 'data-from': route.from.slot, 'data-to': route.to.slot, 'data-same-lane': route.from.lane===route.to.lane ? '' : null },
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
  // Absolute pins use the same placement as the original drawing view,
  // including saved moves and rerouted lines. Only locate actual anchors.
  const place = view.displayPlace ?? view.place;
  if (!place) return null;
  for (const step of model.steps) {
    const b = place.boxes.get(step.element.key);
    if (b && inside(pin, b)) return { anchor: anchors.get(step.slot), x: clamp((pin.x-b.x)/b.width), y: clamp((pin.y-b.y)/b.height) };
  }
  for (const edge of model.edges) {
    const b = place.labels.get(edge.element.key);
    if (b && inside(pin, b)) return { anchor: anchors.get(edge.slot), x: clamp((pin.x-b.x)/b.width), y: clamp((pin.y-b.y)/b.height) };
  }
  const nearest = model.edges.map(edge => ({
    edge, ...nearestPathPoint(pin, place.lines.get(edge.element.key) ?? []),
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
