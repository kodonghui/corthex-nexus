// The pictures of the stage workbench (SCR-145, TASK-458; SPEC-003 to SPEC-010): each kind of diagram drawn from
// API-265's elements, by name and never by trace ID (SPEC-010).
//
// - The DDD board, the ERD, the sitemap and the user flows are SVG: each box at the place relayout.js gives it, an
//   HTML button inside a foreignObject so that its text wraps and it is chosen by pointer or keyboard; each line a path
//   with its head, and an invisible wider path over it that is chosen too. Colours come from nexus.css classes, never
//   from a style.
// - Screen states are the mockup's grid of panels, and an item table the mockup's table, both HTML.
// - A mockup is its frame (mockup-frame.js).
// What lies over the picture, proposals, waiting change sets and the marks since the confirmation, comes from
// overlays.js.
//
// view is what the workbench gives: { diagram, place (relayout.js placement), model (overlays.js overlayModel),
// selected (an element key or null), select(key), keydown(element, event), pointerdown(element, event), names (a Map
// of element key to the name it is shown by), nodes (a Map that each chosen thing's node goes into, by key) }.

import { h, s } from './dom.js';
import { stageHref } from './address.js';
import { emptyStageGuidance } from './guidance.js';
import { aiBadge, ghostCap, KIND_WORDS, markChips, nameWith, overClasses } from './overlays.js';
import { contextView } from './context-view.js';
import { layout } from './layout.js';
import { boundsOf, boxOf as logicalBoxOf, endsOf, placement, straight } from './relayout.js';

// Room round each box for its ring, so that the foreignObject does not cut it.
export const PAD = 6;
const MARGIN = 16;
const graphemes = new Intl.Segmenter('ko', { granularity: 'grapheme' });
const GHOST = Object.freeze({ board: { width: 148, height: 80 }, other: { width: 168, height: 64 }, gap: 24, below: 48 });
const HEAD = Object.freeze({ length: 9, half: 5 });

// Words no approved document gives, listed as new in the pull request (TASK-458's questions 5 and 6).
export const WORDS = Object.freeze({
  removed: '지움',
  unreadable: '읽을 수 없음',
  missing: '없는 테이블',
  parentMissing: '부모 없음',
  answered: '답함',
  leftOut: '그리지 못한 부분',
  noDescription: '설명 없음',
  noDescriptionNote: '이 상태의 설명이 문서에 없어요.',
  noItems: '이 단계에는 아직 항목이 없어요',
});
// The words of a kind in the Selected panel's tag (question 6).
export const TAG_WORDS = Object.freeze({
  ...KIND_WORDS,
  lane: '레인',
  hotspot_lane: '핫스팟',
  dependency: '의존',
  terminal: '시작·끝',
  step: '단계',
  decision: '결정',
  document: '문서',
  store: '저장소',
  llm: 'LLM',
  grading: '채점',
  arrow: '화살표',
  table: '테이블',
  line: '선',
  screen: '화면',
  state: '상태',
  token: '토큰',
  row: '항목',
  statement: '문장',
  source: '소스',
});

// The words of a line in the Selected panel's tag, by the kind of its diagram (question 6): an ERD's line is a foreign
// key, a sitemap's joins two screens.
export const LINE_WORDS = Object.freeze({ erd: '외래 키', sitemap: '화면 사이 선' });

// The word of an element's kind in the Selected panel's tag.
export function tagWord(diagram, element) {
  if (element.kind === 'line' && LINE_WORDS[diagram.kind] !== undefined) return LINE_WORDS[diagram.kind];
  return TAG_WORDS[element.kind] ?? element.kind;
}

// The kinds a DDD board draws as stickies, in the mockup's colours.
export const STICKIES = new Set(['event', 'command', 'aggregate', 'policy', 'read_model', 'hotspot', 'external']);
const FRAMES = new Set(['context']);
const LANES = new Set(['lane', 'hotspot_lane']);
const FLOW_BOXES = new Set(['terminal', 'step', 'decision', 'document', 'store', 'llm', 'grading']);

// The text an element is shown by: its name, or its trace ID or key when it has none (SPEC-010).
export function shownName(element) {
  return element.name !== '' ? element.name : element.trace_id ?? element.key;
}

// The picture of view.diagram, as nodes for the board column.
export function pictureOf(view) {
  const { diagram } = view;
  switch (diagram.kind) {
    case 'screen_states':
      return [statePanels(view), leftOutList(diagram)];
    case 'integration_document':
      return [h('pre', { class: 'integration-text' }, (diagram.elements ?? []).map((element) => element.detail?.text ?? '').join(''))];
    case 'item_table':
      return [itemTable(view), leftOutList(diagram)];
    case 'ddd_board': {
      if (view.domainView !== 'flow') return [contextView(view), leftOutList(view.reviewDisplay ?? diagram)];
      view.diagram = flowDiagram(diagram);
      view.place = placement(view.diagram, view.moves);
      const picture = svgPicture(view);
      return [h('section', { id: 'domain-panel-flow', class: 'domain-flow-panel', role: 'tabpanel', 'aria-labelledby': 'domain-tab-flow' },
        view.flowStart ? h('p', { class: 'small domain-flow-help' },
            view.alignment ? '왼쪽 위부터 읽으세요. ' : view.unprojectableBoxes
            ? '기존 위치와 핀을 지키기 위해 원래 배치로 표시했어요. 첫 레인부터 읽으세요. '
            : '영역을 안전하게 구분할 수 없어 원래 배치로 표시했어요. 첫 레인부터 읽으세요. ',
            '큰 그림은 가로·세로로 스크롤하고, 전체를 보려면 위의 크기 조절 버튼을 누르세요.') : null,
        picture, flowRelations(view, diagram), leftOutList(diagram))];
    }
    case 'erd':
    case 'sitemap':
    case 'user_flow':
      return [svgPicture(view), leftOutList(diagram)];
    default:
      return [];
  }
}

// Filter card-only elements before computing flow geometry. Old stored drawings may still contain enormous
// row frames. Re-layout those context summaries without changing any persisted element or position.
export function flowDiagram(diagram) {
  const all = diagram.elements ?? [];
  const contexts = new Set(all.filter((element) => element.kind === 'context').map((element) => element.key));
  const cardOnly = (element) => contexts.has(element.parent) && STICKIES.has(element.kind);
  const elements = all.filter((element) => !cardOnly(element));
  const old = all.some((element) => cardOnly(element) && element.detail?.box);
  if (!old) return { ...diagram, elements };
  const summaries = elements.filter((element) => element.kind === 'context' || element.kind === 'external');
  const ids = new Set(summaries.map((element) => element.key));
  const dependencies = elements.filter((element) => element.kind === 'dependency' && ids.has(element.detail?.from) && ids.has(element.detail?.to));
  const laid = layout({
    nodes: summaries.map((element) => ({ id: element.key, width: 260, height: 132 })),
    edges: dependencies.map((element) => ({ from: element.detail.from, to: element.detail.to })),
  });
  const others = elements.filter((element) => !ids.has(element.key) && element.kind !== 'dependency' && element.kind !== 'hotspot_lane' && element.kind !== 'hotspot');
  const bottom = Math.max(0, ...others.map(logicalBoxOf).filter(Boolean).map(box => box.y + box.height)) + 48;
  const boxes = new Map(laid.nodes.map(({ id, x, y, width, height }) => [id, { x, y: y + bottom, width, height }]));
  const lines = new Map(dependencies.map((element, index) => [element.key, laid.edges[index].points.map(({ x, y }) => ({ x, y: y + bottom }))]));
  const oldBottom = Math.max(0, ...summaries.map(logicalBoxOf).filter(Boolean).map(box => box.y + box.height));
  const shift = bottom + laid.bounds.height - oldBottom;
  return { ...diagram, legacyFlowLayout: true, elements: elements.map((element) => {
    const box = boxes.get(element.key);
    const points = lines.get(element.key);
    if (box) return { ...element, position: null, detail: { ...element.detail, box } };
    if (points) return { ...element, detail: { ...element.detail, points } };
    if (['hotspot_lane', 'hotspot'].includes(element.kind) && element.detail?.box) return { ...element, position: null, detail: { ...element.detail, box: { ...element.detail.box, y: element.detail.box.y + shift } } };
    return element;
  }) };
}

// Both drawers stack regions by their centres. Translate their separated Y bands
// horizontally, keeping the exact drawing coordinates of every point. A whole box
// must fit within one constant offset; otherwise its corners and absolute pins could
// not all be projected exactly. Loose historical boxes are placed by their actual Y.
export function flowAlignment(diagram) {
  const regions = [[], [], []];
  const elements = diagram.elements ?? [];
  const lanes = new Set(elements.filter(e => e.kind === 'lane').map(e => e.key));
  const hotspots = new Set(elements.filter(e => e.kind === 'hotspot_lane').map(e => e.key));
  for (const element of elements) {
    const box = logicalBoxOf(element);
    if (!box) continue;
    if (element.kind === 'lane' || lanes.has(element.parent)) regions[0].push(box);
    else if (['context', 'external'].includes(element.kind)) regions[1].push(box);
    else if (element.kind === 'hotspot_lane' || hotspots.has(element.parent)) regions[2].push(box);
  }
  if (!regions[0].length || !regions[1].length) return null;
  const bands = regions.filter(region => region.length).map(region => ({
    left: Math.min(...region.map(box => box.x)),
    top: Math.min(...region.map(box => box.y)),
    bottom: Math.max(...region.map(box => box.y + box.height)),
  }));
  if (bands.some((band, index) => ![band.left, band.top, band.bottom].every(Number.isFinite)
    || (index && band.top <= bands[index - 1].bottom))) return null;
  const offsets = bands.map(band => bands[0].left - band.left);
  if (!offsets.every(Number.isFinite)) return null;
  const cuts = bands.slice(1).map((band, index) => (bands[index].bottom + band.top) / 2);
  function offsetAt(y) {
    const index = cuts.findIndex(cut => y < cut);
    return offsets[index < 0 ? offsets.length - 1 : index];
  }
  function offsetForBox(box) {
    const offset = offsetAt(box.y);
    for (let i = 0; i < cuts.length; i++) {
      if (box.y < cuts[i] && box.y + box.height >= cuts[i] && offsets[i + 1] !== offset) return null;
    }
    return offset;
  }
  return {
    offsetForBox,
    project: (x, y) => x + offsetAt(y),
    unproject: (x, y) => x - offsetAt(y),
  };
}

// Reading always starts at the first timeline lane, even for a historical picture
// whose existing saved coordinates cannot safely be realigned.
export function scrollFlowStart(view) {
  const lanes = (view.diagram.elements ?? []).filter(e => e.kind === 'lane')
    .map(e => view.displayPlace.boxes.get(e.key)).filter(Boolean);
  if (!lanes.length) return;
  const first = lanes.reduce((a, b) => a.y < b.y || a.y === b.y && a.x <= b.x ? a : b);
  const zoom = view.zoom ?? 1;
  view.box.scrollLeft = Math.max(0, (first.x - view.origin.x - MARGIN) * zoom);
  view.box.scrollTop = Math.max(0, (first.y - view.origin.y - MARGIN) * zoom);
}

// These boxes are rebuilt from the old drawing in a different coordinate system. A new
// move cannot be stored in the old coordinates without losing it on the next redraw.
export const legacyFlowFixed = (diagram, element) => diagram?.legacyFlowLayout === true
  && ['external', 'hotspot'].includes(element.kind);
export const LEGACY_FLOW_MOVE_NOTICE = '이전 그림의 이 요소는 위치를 옮길 수 없어요. 새 그림을 받은 뒤 옮겨 주세요.';

// The same source facts remain readable outside the zoomed overview, including on a phone.
const contextTypeNames = new Map([['core', '핵심'], ['supporting', '지원'], ['generic', '일반']]);
const contextText = (value) => typeof value === 'string' ? value.trim() : '';
function contextType(element) {
  const type = contextText(element.detail?.type);
  return contextTypeNames.get(type.toLowerCase()) ?? (type || '종류 미작성');
}

const contextMapName = (element, over) => over?.rename ? over.rename.name : shownName(element);

function flowRelations(view, source) {
  const byKey = new Map((view.diagram.elements ?? []).map((element) => [element.key, element]));
  const sourceByKey = new Map((source.elements ?? []).map(element => [element.key, element]));
  const edges = [...byKey.values()].filter((element) => element.kind === 'dependency' && element.status !== 'unreadable');
  const contexts = [...byKey.values()].filter((element) => element.kind === 'context');
  const endpointName = (key) => {
    const element = sourceByKey.get(key);
    return element ? contextMapName(element, view.model.marks.get(key)) : '미작성';
  };
  return h('section', { class: 'domain-flow-relations' },
    h('h3', {}, '컨텍스트 맵 · 요약'),
    h('p', {}, '전체 보기에서는 이름을, 100%에서는 종류와 목적을 읽을 수 있어요. 아래에서도 내용을 읽을 수 있어요.'),
    contexts.length ? h('ul', { class: 'domain-flow-summaries' }, contexts.map((context) => {
      const over = view.model.marks.get(context.key);
      return h('li', {}, h('strong', {}, contextMapName(context, over)), h('span', { class: 'domain-map-type' }, ' · ', contextType(context)),
        ' ', aiBadge(over), ' ', stateChips(context), ' ', markChips(over),
        h('p', {}, '목적: ', contextText(context.detail?.purpose) || '미작성'));
    })) : h('p', {}, '컨텍스트 미작성'),
    h('h3', {}, '관계'),
    view.missingLineEnds ? h('p', {}, '그림에 표시할 상자가 없는 관계는 아래 목록에서 확인하세요.') : null,
    h('p', {}, '실선: 호출 · 파선: 이벤트 · 점선: 정책 후보 (종류 미정)'),
    edges.length ? h('ul', {}, edges.map((edge) => {
      const { from, to, kind, pattern, data, why } = edge.detail;
      const label = kind === 'candidate' ? '후보, 종류 미정' : kind === 'call' ? '호출' : kind === 'event' ? '이벤트' : '종류 미작성';
      return h('li', {}, `${endpointName(from)} → ${endpointName(to)} · ${label}`,
        kind === 'candidate' ? null : h('span', {}, ` · 패턴: ${pattern || '미작성'} · 오가는 데이터: ${data || '미작성'}`, why ? ` · 연결 이유: ${why}` : null));
    })) : h('p', {}, '의존 관계 표 미작성'));
}

// What the drawing leaves out (SPEC-003): each with what the hub says of it and its file and line.
function leftOutList(diagram) {
  const left = (diagram.elements ?? []).filter((element) => element.status === 'left_out');
  if (left.length === 0) return null;
  return h('section', { class: 'leftout' },
    h('h3', {}, WORDS.leftOut),
    h('ul', {}, left.map((element) => h('li', {},
      h('span', {}, shownName(element)),
      element.detail?.where ? h('span', { class: 'small mono' }, element.detail.where) : null))));
}

// The SVG of a board, an ERD, a sitemap or a user flow, in its scrolling box, with the boxes change sets add in a row
// under it.
function svgPicture(view) {
  const { diagram, model } = view;
  const board = diagram.kind === 'ddd_board';
  // Reserve the upper strip only in frames that have an owner-question pin.
  const questions = (diagram.threads ?? []).filter((thread) => thread.state === 'open' && thread.waits_on === 'owner');
  view.contextQuestions = new Set(questions.map((thread) => thread.element));
  const place = board ? expandBoard(view) : view.place;
  view.displayPlace = place;
  const rendered = { ...view, place };
  const ghostSize = board ? GHOST.board : GHOST.other;
  const ghostBoxes = new Map();
  model.ghosts.forEach((ghost, index) => ghostBoxes.set(ghost.key, {
    x: place.bounds.x + index * (ghostSize.width + GHOST.gap),
    y: place.bounds.y + place.bounds.height + GHOST.below,
    ...ghostSize,
  }));
  const bounds = grow(place.bounds, [...ghostBoxes.values()]);
  const x = bounds.x - MARGIN;
  const y = bounds.y - MARGIN;
  const width = Math.max(1, bounds.width + 2 * MARGIN);
  const height = Math.max(1, bounds.height + 2 * MARGIN);
  // A moved box is painted after the others, so that where it lies over one it shows whole (relayout.js's 'over').
  const layers = { back: [], lines: [], boxes: [], moved: [], over: [], heads: [] };
  // Give every placed context a different tone until the palette repeats. Sorting keys keeps the same drawing stable.
  const contextTones = new Map((diagram.elements ?? []).filter(e => FRAMES.has(e.kind) && place.boxes.has(e.key))
    .map(e => e.key).sort().map((key, index) => [key, index % 8]));
  for (const element of diagram.elements ?? []) {
    if (LANES.has(element.kind)) laneOf(rendered, element, layers);
    else if (FRAMES.has(element.kind)) frameOf(rendered, element, layers, contextTones.get(element.key));
    else if (STICKIES.has(element.kind)) boxOf(rendered, element, layers, stickyContent(view, element), `stk k-${element.kind}${element.status === 'answered' ? ' answered' : ''}`);
    else if (element.kind === 'table') boxOf(rendered, element, layers, tableContent(view, element), 'pbox tbl');
    else if (element.kind === 'screen') boxOf(rendered, element, layers, screenContent(view, element), 'pbox scr');
    else if (FLOW_BOXES.has(element.kind)) flowBoxOf(rendered, element, layers);
    else if (endsOf(element) !== null) lineOf(rendered, element, layers);
  }
  for (const ghost of model.ghosts) layers.over.push(ghostOf(ghost, ghostBoxes.get(ghost.key), board));
  for (const link of model.links) {
    const from = place.boxes.get(link.from) ?? ghostBoxes.get(link.from);
    const to = place.boxes.get(link.to) ?? ghostBoxes.get(link.to);
    if (from === undefined || to === undefined) continue;
    const points = straight(from, to);
    layers.over.push(s('path', { class: link.waiting ? 'ov-link wait' : 'ov-link', d: pathOf(points) }), s('path', { class: 'ov-head', d: headOf(points) }));
  }
  const used = new Map();
  questions.filter((thread) => place.boxes.has(thread.element)).forEach((thread, index) => {
    const box = place.boxes.get(thread.element);
    const offset = used.get(thread.element) ?? 0;
    used.set(thread.element, offset + 1);
    layers.over.push(s('foreignObject', { x: box.x + box.width - 40 - offset * 48, y: box.y - 16, width: 48, height: 48 },
      h('a', { class: 'question-pin', href: stageHref(diagram.project, diagram.part ?? '', diagram.stage, { diagram: diagram.id, thread: thread.id }),
        'aria-label': `질문 ${index + 1} 열기` }, String(index + 1))));
  });
  const svg = s('svg', {
    class: `pic k-${diagram.kind}`, width: width * (view.zoom ?? 1), height: height * (view.zoom ?? 1), viewBox: `${x} ${y} ${width} ${height}`,
    'data-title-only': view.zoom < 0.64 ? '' : null,
  }, layers.back, layers.lines, layers.boxes, layers.moved, layers.heads, layers.over);
  // The workbench keeps the box's scroll across redraws and opens a picture at its first box (workbench.js).
  view.box = h('div', { class: 'boardbox' }, h('div', { class: 'pic-wrap', role: 'group', 'aria-label': labelOf(diagram, place) }, svg));
  view.origin = { x, y };
  view.svg = svg;
  updateContextHeads(svg, view.zoom ?? 1);
  view.size = { width, height };
  return view.box;
}

// What a screen reader is told the picture is: the mockup's words for the board and a flow.
function labelOf(diagram, place) {
  if (diagram.kind === 'ddd_board') return '도메인 보드 그림. 왼쪽에서 오른쪽으로 시간이 흘러요.';
  if (diagram.kind === 'user_flow') return `${diagram.name} 흐름 그림. ${across(diagram, place) ? '왼쪽에서 오른쪽으로' : '위에서 아래로'} 읽어요.`;
  return `${diagram.name} 그림.`;
}

// Whether a flow runs left to right: its arrows end on a box's side more often than on its top.
function across(diagram, place) {
  let sideways = 0;
  let down = 0;
  for (const element of diagram.elements ?? []) {
    const points = element.kind === 'arrow' ? place.lines.get(element.key) : null;
    if (!points || points.length < 2) continue;
    const [a, b] = points.slice(-2);
    if (a.y === b.y) sideways += 1;
    else if (a.x === b.x) down += 1;
  }
  return sideways > down;
}

// A box that holds the given ones too.
function grow(bounds, boxes) {
  if (boxes.length === 0) return bounds;
  const left = Math.min(bounds.x, ...boxes.map((box) => box.x));
  const top = Math.min(bounds.y, ...boxes.map((box) => box.y));
  const right = Math.max(bounds.x + bounds.width, ...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(bounds.y + bounds.height, ...boxes.map((box) => box.y + box.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

// A button inside a foreignObject over a box, with room for its ring.
function boxed(box, child) {
  return s('foreignObject', { x: box.x - PAD, y: box.y - PAD, width: box.width + 2 * PAD, height: box.height + 2 * PAD }, h('div', { class: 'fo' }, child));
}

// The button that chooses element: pressed while it is the chosen one, with the classes of what lies over it.
export function chooser(view, element, className, content, extra = {}) {
  const over = view.model.marks.get(element.key);
  const on = view.selected === element.key;
  if (view.readOnly) return h('span', { class: className, ...extra }, content);
  const button = h('button', {
    type: 'button',
    class: [className, on ? 'sel' : null, ...overClasses(over)].filter(Boolean).join(' '),
    'aria-pressed': on ? 'true' : 'false',
    ...extra,
    on: {
      click: () => view.select(element.key),
      keydown: (event) => view.keydown(element, event),
      pointerdown: (event) => view.pointerdown(element, event),
      // A double click renames (TASK-460).
      dblclick: () => view.dblclick?.(element),
    },
  }, content);
  view.nodes.set(element.key, button);
  return button;
}

// The marks of an element's state that are not overlays: removed, unreadable and the like, as tags in its cap.
function stateChips(element) {
  const word = {
    removed: WORDS.removed,
    unreadable: WORDS.unreadable,
    missing: WORDS.missing,
    parent_missing: WORDS.parentMissing,
  }[element.status ?? ''];
  return word === undefined ? null : h('span', { class: `mk st ${element.status}` }, word);
}

// The file and line of an element drawn as unreadable, under its name.
function whereLine(element) {
  return element.status === 'unreadable' && element.detail?.where ? h('span', { class: 'sub mono' }, element.detail.where) : null;
}

function boxOf(view, element, layers, content, className) {
  const box = view.place.boxes.get(element.key);
  if (box === undefined) return;
  boxLayer(view, element, layers).push(boxed(box, chooser(view, element, className, content)));
}

// The layer a box is painted in: the moved boxes' own, over the others, or the boxes'.
function boxLayer(view, element, layers) {
  return view.place.moved?.has(element.key) ? layers.moved : layers.boxes;
}

// A DDD board's sticky: its kind as the mockup's cap (a command's actor after it), the marks, and its name.
function stickyContent(view, element) {
  const over = view.model.marks.get(element.key);
  let cap = KIND_WORDS[element.kind];
  if (element.kind === 'command' && element.detail?.actor) cap = `${cap} · ${element.detail.actor}`;
  if (element.kind === 'hotspot' && element.status === 'answered') cap = `${cap} · ${WORDS.answered}`;
  const names = nameWith(shownName(element), over);
  const full = names[0].textContent;
  let compact = null;
  const letters = full.length > 32 ? [...graphemes.segment(full)].map(({ segment }) => segment) : [];
  if (letters.length > 32) {
    const prefix = letters.slice(0, 28).join('');
    const boundary = prefix.lastIndexOf(' ');
    const title = boundary >= 14 ? prefix.slice(0, boundary) : prefix;
    compact = h('b', { class: 'sticky-short-name' }, `${title}…`);
  }
  return [
    h('span', { class: 'cap' }, h('span', { class: 'cw' }, cap), aiBadge(over), stateChips(element), markChips(over)),
    names, compact,
    whereLine(element),
  ];
}

// Expand each band of overlapping sticky rows enough for its longest text. An invertible
// projection keeps old pin coordinates and saved positions tied to the same logical drawing.
const boardSizes = new WeakMap();

// Web-font metrics can change wrapping. Keep the logical viewport and keyboard
// position through the one redraw, and let an in-progress gesture finish first.
export function refreshBoardFonts(getView, redraw, live, busy = () => false) {
  const first = getView();
  if (first?.diagram.kind !== 'ddd_board' || !first.svg || document.fonts?.status !== 'loading') return;
  const refresh = () => {
    const view = getView();
    if (!live() || !view?.box.isConnected) return;
    if (busy() || view.box.hasAttribute('data-canvas-pointer')) {
      const watch = new AbortController();
      const finish = () => {
        watch.abort();
        requestAnimationFrame(refresh);
      };
      for (const event of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture', 'touchend', 'touchcancel']) {
        view.box.addEventListener(event, finish, { capture: true, signal: watch.signal });
      }
      return;
    }
    const scale = Number(view.svg.getAttribute('width')) / view.size.width;
    const x = view.origin.x + view.box.scrollLeft / scale;
    const y = view.origin.y + view.box.scrollTop / scale;
    const logicalY = view.unprojectY?.(y) ?? y;
    const logicalX = view.unprojectX?.(x, logicalY) ?? x;
    const focus = document.activeElement;
    const inside = view.box.contains(focus);
    const key = inside ? [...view.nodes].find(([, node]) => node === focus)?.[0] : null;
    const pin = inside && focus.classList.contains('review-marker') ? focus.getAttribute('aria-label') : null;
    redraw();
    const next = getView();
    next.box.scrollLeft = ((next.projectX?.(logicalX, logicalY) ?? logicalX) - next.origin.x) * scale;
    next.box.scrollTop = ((next.projectY?.(logicalY) ?? logicalY) - next.origin.y) * scale;
    if (inside) {
      const marker = pin ? [...next.box.querySelectorAll('.review-marker')].find((node) => node.getAttribute('aria-label') === pin) : null;
      (next.nodes.get(key) ?? marker ?? next.box).focus({ preventScroll: true });
    }
  };
  document.fonts.ready.then(refresh);
}

function expandBoard(view) {
  const { diagram, place } = view;
  if (!document.body?.getBoundingClientRect) return place;
  const loading = document.fonts?.status === 'loading';
  let cached = boardSizes.get(diagram);
  if (!cached || cached.model !== view.model || (cached.loading && !loading)) {
    cached = { model: view.model, loading, sizing: sizeBoard(view, loading) };
    boardSizes.set(diagram, cached);
  }
  const { heights, project, unproject } = cached.sizing;
  view.projectY = project;
  view.unprojectY = unproject;
  const elements = diagram.elements ?? [];
  view.flowStart = elements.some(e => e.kind === 'lane' && place.boxes.has(e.key))
    && elements.some(e => ['context', 'external'].includes(e.kind) && place.boxes.has(e.key));
  const candidate = flowAlignment(diagram);
  const displayHeight = (key, value) => Math.max(project(value.y + value.height) - project(value.y), heights.get(key) ?? 0);
  // A measured sticky can grow after moving; include its entire rendered height
  // when testing the horizontal band, not just the saved unexpanded box.
  const offsetForPlace = (key, value) => candidate?.offsetForBox({
    ...value, height: unproject(project(value.y) + displayHeight(key, value)) - value.y,
  }) ?? null;
  const byKey = new Map(elements.map(e => [e.key, e]));
  // Keep existing positions and pins exact, even if a historical or API move left
  // a box straddling two offsets. Open such a drawing at reading size too, just
  // without the horizontal reflow. A missing line end does not affect other boxes.
  const candidateOffsets = new Map([...place.boxes].map(([key, box]) => [key, offsetForPlace(key, box)]));
  view.unprojectableBoxes = Boolean(candidate && [...candidateOffsets.values()].some(offset => offset === null));
  const alignment = view.unprojectableBoxes ? null : candidate;
  view.alignment = alignment;
  // Even in the raw fallback keep the candidate offsets for move checks. A box
  // that straddles them cannot be moved to turn on an entirely different layout.
  view.moveOffsetFor = candidate ? offsetForPlace : null;
  view.moveOffsetOf = candidate ? key => candidateOffsets.get(key) : null;
  view.projectX = alignment?.project;
  view.unprojectX = alignment?.unproject;
  view.offsetXOf = key => alignment ? candidateOffsets.get(key) ?? 0 : 0;
  const point = (value, dx) => ({ ...value, x: value.x + dx, y: project(value.y) });
  const box = (value, dx) => ({ ...point(value, dx), height: project(value.y + value.height) - project(value.y) });
  const boxes = new Map([...place.boxes].map(([key, value]) => {
    const display = box(value, view.offsetXOf(key));
    display.height = displayHeight(key, value);
    return [key, display];
  }));
  const lines = new Map();
  const labels = new Map();
  for (const [key, points] of place.lines) {
    const element = byKey.get(key);
    const ends = endsOf(element);
    if (!ends || !boxes.has(ends.from) || !boxes.has(ends.to)) {
      // The relationship still has its source facts in flowRelations. Drawing a
      // line to a hidden card or a missing box would imply a location it doesn't have.
      if (ends && element.kind === 'dependency' && element.status !== 'unreadable') view.missingLineEnds = true;
      continue;
    }
    const dx = view.offsetXOf(ends.from);
    const label = place.labels.get(key);
    // A line joining regions with different offsets is routed between the displayed
    // endpoints, not sheared. This also covers a saved box moved into another region.
    const summary = key => ['context', 'external'].includes(byKey.get(key)?.kind);
    // Legacy flowDiagram rebuilt the map; an older line to only one summary
    // retains its obsolete points and needs a new route even in raw fallback.
    const legacyCross = diagram.legacyFlowLayout && element.kind === 'dependency' && summary(ends.from) !== summary(ends.to);
    if (legacyCross || alignment && dx !== view.offsetXOf(ends.to)) {
      const routed = straight(boxes.get(ends.from), boxes.get(ends.to));
      lines.set(key, routed);
      labels.set(key, label ? { ...label, x: (routed[0].x + routed[1].x) / 2 + 4, y: (routed[0].y + routed[1].y) / 2 - label.height / 2 } : null);
    } else {
      lines.set(key, points.map(value => point(value, dx)));
      labels.set(key, label ? box(label, dx) : null);
    }
  }
  return {
    ...place,
    bounds: boundsOf(boxes, lines, labels),
    boxes,
    lines,
    labels,
  };
}

function sizeBoard(view, loading) {
  const { diagram } = view;
  const measure = s('svg', { class: 'sticky-measure', 'aria-hidden': 'true', width: 0, height: 0 });
  const cards = [];
  for (const element of diagram.elements ?? []) {
    // Build the bands from the drawing so they stay put when the owner moves a card.
    const box = logicalBoxOf(element);
    if (!box) continue;
    if (FRAMES.has(element.kind)) {
      // Measure the full reading-size summary in the same width as its frame. Include space for
      // question pins, and grow the band through the existing reversible Y projection (not stored boxes).
      const { insetX, top, bottom } = contextInsets(view, element, box);
      const content = h('div', { class: 'ctx-head' }, contextHeadContent(view, element));
      measure.append(s('foreignObject', { class: 'ctx-label', width: box.width - 2 * insetX, height: 1 },
        h('div', { class: 'fo' }, content)));
      cards.push({ key: element.key, box, content, extra: top + bottom });
    } else if (STICKIES.has(element.kind)) {
      const content = h('div', { class: 'stk' }, stickyContent(view, element));
      measure.append(s('foreignObject', { width: box.width + PAD * 2, height: 1 }, h('div', { class: 'fo' }, content)));
      cards.push({ key: element.key, box, content, extra: 0 });
    }
  }
  document.body.append(measure);
  const heights = new Map();
  const rows = cards.map(({ key, box, content, extra }) => {
    const height = Math.ceil(content.getBoundingClientRect().height) + extra + (loading ? 18 : 0);
    heights.set(key, height);
    return { start: box.y, end: box.y + box.height, scale: Math.max(1, height / box.height) };
  }).sort((a, b) => a.start - b.start);
  measure.remove();
  const bands = [];
  for (const row of rows) {
    const band = bands.at(-1);
    if (!band || row.start >= band.end) bands.push(row);
    else {
      band.end = Math.max(band.end, row.end);
      band.scale = Math.max(band.scale, row.scale);
    }
  }
  let offset = 0;
  const grown = bands.filter((band) => band.scale > 1);
  for (const band of grown) {
    band.top = band.start + offset;
    offset += (band.end - band.start) * (band.scale - 1);
    band.bottom = band.end + offset;
  }
  // Find the last band beginning at or before the point, in either coordinate space.
  const locate = (value, key) => {
    let low = 0;
    let high = grown.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (grown[mid][key] <= value) low = mid + 1;
      else high = mid;
    }
    return grown[low - 1];
  };
  function project(y) {
    const band = locate(y, 'start');
    if (!band) return y;
    return y < band.end ? band.top + (y - band.start) * band.scale : y + band.bottom - band.end;
  }
  function unproject(y) {
    const band = locate(y, 'top');
    if (!band) return y;
    return y < band.bottom ? band.start + (y - band.top) / band.scale : y - band.bottom + band.end;
  }
  return { heights, project, unproject };
}

// A lane of the timeline, or the Hotspots lane: its band, and its name at its start, which is chosen.
function laneOf(view, element, layers) {
  const box = view.place.boxes.get(element.key);
  if (box === undefined) return;
  layers.back.push(s('rect', { class: 'pic-lane', 'data-lane-kind': element.kind, x: box.x, y: box.y, width: box.width, height: box.height, rx: 8 }));
  const name = element.kind === 'hotspot_lane' ? KIND_WORDS.hotspot : shownName(element);
  // The label sits in the lane's left gutter, centred on its height as the mockup's row labels are.
  const label = { x: box.x + 8, y: box.y + Math.max(8, (box.height - 32) / 2), width: Math.min(232, Math.max(88, box.width - 16)), height: 32 };
  const over = view.model.marks.get(element.key);
  layers.boxes.push(boxed(label, chooser(view, element, 'plabel', [h('span', { class: 'nm' }, name), stateChips(element), markChips(over)])));
}

// Keep every summary inside its own frame at every zoom. At small scales, enlarge the
// name towards its normal text size only as far as the frame permits. Never move a label
// onto a different frame: the unscaled summary list supplies the full text at overview sizes.
export function updateContextHeads(svg, zoom) {
  const overview = zoom < 0.64;
  const labels = [...svg.querySelectorAll('.ctx-label')].map((label) => {
    const head = label.querySelector('.ctx-head');
    const width = Number(label.dataset.width), height = Number(label.dataset.height);
    const name = head.querySelector('.nm')?.textContent ?? '';
    const nameWidth = Math.max(28, [...name].length * 16 + 12);
    const scale = overview && zoom < 1
      ? Math.min(1 / zoom, Math.max(1, width / nameWidth), Math.max(1, height / 32))
      : 1;
    return { label, head, width, height, scale, x: Number(label.dataset.x), y: Number(label.dataset.y) };
  });
  const setSize = ({ label, width, height, x, y }, scale) => {
    label.setAttribute('width', width / scale);
    label.setAttribute('height', height / scale);
    label.setAttribute('transform', `translate(${x} ${y}) scale(${scale})`);
  };
  // Batch layout writes and reads. If wrapped text is taller than the allocated logical height,
  // reduce its scale rather than moving it. The increased logical width can only reduce wrapping.
  for (const entry of labels) setSize(entry, entry.scale);
  const measured = labels.map((entry) => {
    const contentHeight = entry.head.offsetHeight || 0;
    const available = entry.height / entry.scale;
    // The frame already fits the full reading-size text at scale 1. Do not make it
    // smaller merely because a narrower enlarged label wrapped onto more lines.
    return contentHeight > available ? Math.max(1, Math.min(entry.scale, entry.height / (contentHeight + 1))) : entry.scale;
  });
  labels.forEach((entry, index) => {
    if (measured[index] !== entry.scale) setSize(entry, measured[index]);
  });
}

// The frame and its reading-size measurement share exactly the same content and horizontal inset.
function contextInsets(view, element, box) {
  const bottom = Math.min(4, box.height / 4);
  return { insetX: Math.min(8, box.width / 4), top: view.contextQuestions.has(element.key) ? 36 : bottom, bottom };
}

function contextHeadContent(view, element) {
  const over = view.model.marks.get(element.key);
  return [h('span', { class: 'nm' }, contextMapName(element, over)), aiBadge(over), stateChips(element), markChips(over),
    h('span', { class: 'ctx-kind' }, contextType(element)),
    h('span', { class: 'ctx-summary' }, '목적: ', contextText(element.detail?.purpose) || '미작성')];
}

// Each context map frame has a selectable summary inside its own coloured surface.
function frameOf(view, element, layers, index) {
  const box = view.place.boxes.get(element.key);
  if (box === undefined) return;
  layers.back.push(s('rect', { class: `pic-frame context-tone-${index % 8}${element.status === 'removed' ? ' removed' : ''}`,
    'data-context-frame-key': element.key, x: box.x, y: box.y, width: box.width, height: box.height, rx: 8 }));
  const { insetX, top, bottom } = contextInsets(view, element, box);
  const width = box.width - insetX * 2, height = box.height - top - bottom;
  const x = box.x + insetX, y = box.y + top;
  const label = s('foreignObject', { class: 'ctx-label', 'data-context-map-key': element.key, x: 0, y: 0, width, height,
    'data-x': x, 'data-y': y, 'data-width': width, 'data-height': height, transform: `translate(${x} ${y})` },
    h('div', { class: 'fo' }, chooser(view, element, 'ctx-head', contextHeadContent(view, element))));
  layers.heads.push(label);
}

// An ERD table: its name as the header and a row for each column, with its type and its keys.
function tableContent(view, element) {
  const over = view.model.marks.get(element.key);
  const columns = Array.isArray(element.detail?.columns) ? element.detail.columns : [];
  const keyWord = { primary: 'PK', foreign: 'FK', unique: 'UQ' };
  return [
    h('span', { class: 'th' }, nameWith(shownName(element), over), aiBadge(over), stateChips(element), markChips(over)),
    columns.map((column) => h('span', { class: 'col' },
      h('span', { class: 'cn' }, column.name),
      h('span', { class: 'ct' }, column.type ?? ''),
      h('span', { class: 'ck' }, (column.keys ?? []).map((key) => keyWord[key]).filter(Boolean).join(' ')))),
    whereLine(element),
  ];
}

// A sitemap screen: its name and its path; the trace ID stays out (SPEC-010).
function screenContent(view, element) {
  const over = view.model.marks.get(element.key);
  return [
    h('span', { class: 'cap' }, aiBadge(over), stateChips(element), markChips(over)),
    nameWith(shownName(element), over),
    element.detail?.path ? h('span', { class: 'sub mono' }, element.detail.path) : null,
    whereLine(element),
  ];
}

// A user flow's box: its shape drawn in SVG, and over it the button with its lines as the author broke them and the
// trace IDs it names apart, under them (SPEC-006, SPEC-010).
function flowBoxOf(view, element, layers) {
  const box = view.place.boxes.get(element.key);
  if (box === undefined) return;
  const marks = Array.isArray(element.detail?.marks) ? element.detail.marks : [];
  const shapeClass = ['fl-shape', `k-${element.kind}`, ...marks.map((mark) => `mark-${mark}`)].join(' ');
  const moved = view.place.moved?.has(element.key) === true;
  const shape = shapeOf(element.kind, box, shapeClass);
  // A drag moves the shape with the button (workbench.js).
  view.shapes?.set(element.key, shape);
  (moved ? layers.moved : layers.back).push(shape);
  const over = view.model.marks.get(element.key);
  const lines = Array.isArray(element.detail?.lines) && element.detail.lines.length > 0 ? element.detail.lines : [shownName(element)];
  const renamed = over?.rename && over.rename.name !== element.name;
  const ids = Array.isArray(element.detail?.ids) ? element.detail.ids : [];
  boxLayer(view, element, layers).push(boxed(box, chooser(view, element, `fbox k-${element.kind}`, [
    over?.proposed || over?.waiting || over?.since || element.status ? h('span', { class: 'cap' }, aiBadge(over), stateChips(element), markChips(over)) : null,
    renamed ? [h('b', { class: 'nm' }, over.rename.name), h('s', { class: 'was' }, element.name)] : lines.map((line) => h('b', { class: 'ln1' }, line)),
    ids.length > 0 ? h('span', { class: 'id' }, ids.join(', ')) : null,
  ])));
}

// The outline of a flow box's shape: a stadium, a rectangle, a diamond, a document with a wavy foot, a cylinder, or a
// rectangle with a double border for an LLM or a grading step.
function shapeOf(kind, box, className) {
  const { x, y, width: w, height: hh } = box;
  switch (kind) {
    case 'terminal':
      return s('rect', { class: className, x, y, width: w, height: hh, rx: hh / 2 });
    case 'decision':
      return s('polygon', { class: className, points: `${x + w / 2},${y} ${x + w},${y + hh / 2} ${x + w / 2},${y + hh} ${x},${y + hh / 2}` });
    case 'document': {
      const foot = y + hh - 8;
      return s('path', { class: className, d: `M${x} ${y} H${x + w} V${foot} C${x + w * 0.75} ${foot - 8} ${x + w * 0.25} ${foot + 16} ${x} ${foot} Z` });
    }
    case 'store':
      return s('path', {
        class: className,
        d: `M${x} ${y + 8} A${w / 2} 8 0 0 1 ${x + w} ${y + 8} V${y + hh - 8} A${w / 2} 8 0 0 1 ${x} ${y + hh - 8} Z M${x} ${y + 8} A${w / 2} 8 0 0 0 ${x + w} ${y + 8}`,
      });
    case 'llm':
    case 'grading':
      return s('g', {}, s('rect', { class: className, x, y, width: w, height: hh, rx: 4 }), s('rect', { class: `${className} inner`, x: x + 8, y: y + 4, width: Math.max(1, w - 16), height: Math.max(1, hh - 8), rx: 2 }));
    default:
      return s('rect', { class: className, x, y, width: w, height: hh, rx: 4 });
  }
}

// A line between two boxes: its path and head, its label for a flow's arrow, and a wider invisible path that chooses it.
function lineOf(view, element, layers) {
  let points = view.place.lines.get(element.key);
  if (!points || points.length < 2) return;
  const { from, to } = endsOf(element);
  points = onOutline(points, view.diagram, view.place, from, to);
  const over = view.model.marks.get(element.key);
  const on = view.selected === element.key;
  const kind = element.kind === 'arrow' ? ` l-${element.detail?.line ?? 'pass'}` : element.kind === 'dependency' ? ` l-${element.detail?.kind || 'unknown'}` : '';
  const d = pathOf(points);
  layers.lines.push(s('path', { class: `pic-ln${kind}${on ? ' sel' : ''}${over?.waiting ? ' waiting' : ''}${over?.proposed ? ' ov-prop' : ''}`, d }));
  layers.lines.push(s('path', { class: `pic-hd${on ? ' sel' : ''}`, d: headOf(points) }));
  const label = view.place.labels.get(element.key);
  const text = over?.rename ? over.rename.name : element.name;
  if (label && text !== '') {
    layers.lines.push(s('foreignObject', { x: label.x, y: label.y, width: Math.max(1, label.width), height: Math.max(1, label.height) },
      h('div', { class: 'flab' }, text)));
  }
  if (view.readOnly) return;
  const names = view.names;
  const hit = s('path', {
    class: 'pic-hit',
    d,
    tabindex: 0,
    role: 'button',
    'aria-pressed': on ? 'true' : 'false',
    'aria-label': text !== '' ? text : `${names.get(from) ?? from} → ${names.get(to) ?? to}`,
    on: {
      click: () => view.select(element.key),
      dblclick: () => view.dblclick?.(element),
      keydown: (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          view.select(element.key);
        } else {
          // F2 and Escape, which the workbench's changes take (TASK-460); a line takes no arrow.
          view.keydown?.(element, event);
        }
      },
    },
  });
  view.nodes.set(element.key, hit);
  layers.lines.push(hit);
}

// A flow's line moved onto the outline of a decision's diamond at either end, as the layout leaves that to the page.
function onOutline(points, diagram, place, from, to) {
  if (diagram.kind !== 'user_flow') return points;
  const kindOf = (key) => (diagram.elements ?? []).find((element) => element.key === key)?.kind;
  const moved = points.map((point) => ({ ...point }));
  if (kindOf(from) === 'decision') moved[0] = diamondPoint(moved[0], moved[1], place.boxes.get(from));
  if (kindOf(to) === 'decision') moved[moved.length - 1] = diamondPoint(moved.at(-1), moved.at(-2), place.boxes.get(to));
  return moved;
}

// Where a line that runs straight across or down to point meets the diamond inside box, from the side of neighbour.
function diamondPoint(point, neighbour, box) {
  if (box === undefined) return point;
  const a = box.width / 2;
  const b = box.height / 2;
  const cx = box.x + a;
  const cy = box.y + b;
  if (point.x === neighbour.x && Math.abs(point.x - cx) <= a) {
    const reach = b * (1 - Math.abs(point.x - cx) / a);
    return { x: point.x, y: neighbour.y < point.y ? cy - reach : cy + reach };
  }
  if (point.y === neighbour.y && Math.abs(point.y - cy) <= b) {
    const reach = a * (1 - Math.abs(point.y - cy) / b);
    return { x: neighbour.x < point.x ? cx - reach : cx + reach, y: point.y };
  }
  return point;
}

// A box a change set adds: dashed while proposed, ringed while it waits, with its cap and its name or key.
function ghostOf(ghost, box, board) {
  return boxed(box, h('div', { class: `${board ? 'stk' : 'pbox'} ghost${ghost.waiting ? ' waiting' : ''}`, role: 'note' },
    h('span', { class: 'cap' }, board && ghost.kind !== null ? h('span', { class: `sw k-${ghost.kind}`, 'aria-hidden': 'true' }) : null, ghostCap(ghost),
      ghost.waiting ? markChips({ since: null, waiting: true }) : null),
    h('b', { class: 'nm' }, ghost.name !== '' ? ghost.name : ghost.key)));
}

export const pathOf = (points) => points.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x} ${point.y}`).join(' ');

// The head of a line at its last point, a triangle along its last part.
export function headOf(points) {
  const end = points.at(-1);
  const before = points.at(-2);
  const dx = end.x - before.x;
  const dy = end.y - before.y;
  const length = Math.hypot(dx, dy) || 1;
  const ux = dx / length;
  const uy = dy / length;
  const bx = end.x - ux * HEAD.length;
  const by = end.y - uy * HEAD.length;
  const round = (value) => Math.round(value * 100) / 100;
  return `M${end.x} ${end.y} L${round(bx - uy * HEAD.half)} ${round(by + ux * HEAD.half)} L${round(bx + uy * HEAD.half)} ${round(by - ux * HEAD.half)} Z`;
}

// Stage 08: a panel for each state of the screen, in the table's order, as the mockup's grid (SPEC-008). A state with
// no description is an empty panel with a dashed border, "설명 없음" and the note that the document has none.
function statePanels(view) {
  const states = (view.diagram.elements ?? []).filter((element) => element.kind === 'state');
  return h('div', { class: 'sgrid', role: 'group', 'aria-label': `${view.diagram.name} 그림.` }, states.map((element) => {
    const none = element.status === 'no_description';
    const over = view.model.marks.get(element.key);
    const responses = Array.isArray(element.detail?.responses) && element.detail.responses.length > 0 ? element.detail.responses.join(', ') : '-';
    return chooser(view, element, `spanel${none ? ' none' : ''}`, [
      h('span', { class: 'ph' }, h('b', { class: 'mono' }, shownName(element)),
        none ? h('span', { class: 'tag red' }, WORDS.noDescription) : null, aiBadge(over), markChips(over)),
      none ? null : h('span', { class: 'sketch', 'aria-hidden': 'true' }, h('span', { class: 's1' }), h('span', { class: 's2' }), h('span', { class: 's3' })),
      none ? h('span', { class: 'd sec' }, WORDS.noDescriptionNote) : h('span', { class: 'd' }, element.detail?.description ?? ''),
      h('span', { class: 'd small mono' }, responses),
    ]);
  }));
}

// An item table (SPEC-005): a row for each item, by its name, its status and its links by name; removed rows last,
// as drawn. Each row's name is the button that chooses it; a row has no box, so it never moves.
function itemTable(view) {
  const rows = (view.diagram.elements ?? []).filter((element) => element.kind === 'row');
  if (rows.length === 0) {
    const failed = view.diagram.drawing?.status === 'failed';
    const leftOut = (view.diagram.elements ?? []).some((element) => element.status === 'left_out');
    const advice = view.diagram.removed ? null : failed
      ? '문서가 그려지지 않았어요. 함께 일하는 AI에게 문서 수정을 요청해 주세요.' : leftOut
      ? '읽지 못한 항목이 있어요. 아래 위치를 확인하고 함께 일하는 AI에게 문서 수정을 요청해 주세요.'
      : emptyStageGuidance(view.diagram.stage);
    return h('div', { class: 'empty' }, h('h2', {}, WORDS.noItems), advice === null ? null : h('p', {}, advice));
  }
  return h('table', { class: 'tb items', 'aria-label': view.diagram.name },
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, '이름'), h('th', { scope: 'col' }, '상태'), h('th', { scope: 'col' }, '링크'))),
    h('tbody', {}, rows.map((element) => {
      const over = view.model.marks.get(element.key);
      const links = Array.isArray(element.detail?.links) ? element.detail.links : [];
      const off = element.status === 'removed' || element.status === 'unreadable';
      return h('tr', { class: off ? 'off' : null },
        h('td', {}, chooser(view, element, 'rowpick', [nameWith(shownName(element), over), aiBadge(over), markChips(over)])),
        h('td', {}, stateChips(element), element.detail?.status ? h('span', {}, element.detail.status) : null,
          element.status === 'unreadable' && element.detail?.where ? h('span', { class: 'small mono' }, ` ${element.detail.where}`) : null),
        h('td', {}, links.map((link) => (typeof link === 'object' && link !== null ? (link.name || link.id) : String(link))).join(', ')));
    })));
}
