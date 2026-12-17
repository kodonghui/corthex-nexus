import { domainFragment, changesHref, diagramApi, pictureHref, projectApi, stageHref } from './address.js';
import { isRetryableOutcome, newRequestKey } from './api.js';
import { reportPicture } from './current-view.js';
import { CHANGE_WORDS } from './changes.js';
import { CONFIRM_WORDS, reviewKind } from './confirm.js';
import { domainTabs, initialDomainView, scrollToContext, setDomainFragment } from './context-view.js';
import { fill, h, s } from './dom.js';
import { mockupFrame } from './mockup-frame.js';
import { overlayModel } from './overlays.js';
import { pictureOf, refreshBoardFonts, scrollFlowStart, updateContextHeads } from './picture.js';
import { placement } from './relayout.js';
import { cleanReviewTree, contextNamesOf, DDD_REFERENCE_KINDS, documentReferences, documentText, reviewContextText, reviewName, reviewText } from './review-text.js';
import { stageOf, STAGES } from './stages.js';
import { hasLegacyApproval, stageEvidence } from './stage-evidence.js';
import { matchesScreenScope } from './stage-keys.js';
import { serviceModel, serviceLayout, serviceColumn, servicePicture, servicePinPoint, servicePinAnchor, servicePoint, serviceLegend, fallbackServicePoint } from './service-flow.js';
import { boxMetrics, canvasFit, centerCanvas, clampZoom, dragCanvas, MAX_ZOOM, MIN_ZOOM, viewerZoomControls, wheelZoom, zoomScroll, zoomStep } from './zoom.js';

// Stable DOM slots within one drawing; a viewport change does not change their order.
const CARD_ANCHOR = '.domain-card,.domain-card-head,.domain-purpose,.domain-metadata section,.domain-cell,.domain-sticky,.domain-questions';
const cardAnchors = (box) => [box, ...box.querySelectorAll(CARD_ANCHOR)];
const CARD_SCREEN = /^contexts:(0|[1-9]\d{0,5})$/u;
function cardPoint(box, pin) {
  const matched = CARD_SCREEN.exec(pin.screen);
  if (!matched) return null;
  const anchor = cardAnchors(box)[Number(matched[1])];
  if (!anchor) return null;
  const at = anchor.getBoundingClientRect(), base = box.getBoundingClientRect();
  return { x: at.left - base.left + pin.x * at.width, y: at.top - base.top + pin.y * at.height };
}
const unit = (value) => Math.max(0, Math.min(1, value));

const SVG_KINDS = new Set(['ddd_board', 'erd', 'sitemap', 'user_flow']);
const PIN_WORDS = { open: '봇이 고치기를 기다려요', fixed: '봇이 고쳤어요', closed: '확인 완료' };
const noop = () => {};
const FIT_TOO_LARGE = '그림이 너무 커서 전체를 한 화면에 담지 못했어요.';
const QA_STATUS = /^#[\da-z][\w-]*$/i;
const API_ROUTE_NAME = /^(?:GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS|TRACE)\s+\//i;

export function firstPicture(row, scope = null) {
  const diagrams = (row?.diagrams ?? []).filter((diagram) => !scope || matchesScreenScope(diagram, scope));
  const active = diagrams.filter((diagram) => !diagram.removed);
  return active.find((diagram) => reviewKind(diagram.kind))
    ?? (row?.stage === 'wireframe' ? active.find((diagram) => diagram.kind === 'sitemap') : null)
    ?? active[0] ?? diagrams[0] ?? null;
}

export function reviewStatus(diagram) {
  const state = diagram?.confirmation?.state;
  if (state === 'confirmed') return '확정됨';
  if (state === 'cancelled') return '확정 취소됨 · 봇 멈춤';
  if (state === 'invalidated') return '확정 후 바뀜';
  return '확정 전';
}

export function stageReviewLabel(row) {
  if (row.legacy_unsupplied && row.state === 'not_sent') return '이전 형식에는 없음';
  if (row.review === 'paused') return '확정 취소됨 · 봇 멈춤';
  if (row.review === 'owner_turn') return row.diagrams?.some((item) => reviewKind(item.kind) && item.confirmation === 'invalidated')
    ? '확정 후 바뀜 · 사용자님 차례' : '사용자님 차례';
  if (hasLegacyApproval(row) && row.state === 'passed') return '통과 · 옛 단계 승인';
  if (hasLegacyApproval(row) && row.state !== 'changed_since_pass') return '옛 단계 승인 · 미통과';
  const review = firstPicture(row);
  if (!review) return { passed: '통과', changed_since_pass: '통과 뒤 바뀜', open: '진행 중' }[row.state] ?? '아직 없어요';
  if (reviewKind(review.kind) && ['confirmed', 'recorded'].includes(review.confirmation)) return '확정됨';
  if (reviewKind(review.kind) && !review.removed) return '확정 전';
  return { passed: '통과', changed_since_pass: '통과 뒤 바뀜', open: '진행 중' }[row.state] ?? '보기';
}

function button(text, click, attrs = {}) {
  return h('button', { class: 'btn review-control', type: 'button', ...attrs, on: { click } }, text);
}

function date(time) {
  return time ? new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(time)) : '';
}

function safePicture(diagram) {
  const contextNames = diagram.kind === 'ddd_board' ? contextNamesOf(diagram.elements) : null;
  return {
    ...diagram,
    name: reviewName(diagram),
    threads: [],
    overlays: [],
    elements: (diagram.elements ?? []).map((element) => {
      const detail = { ...element.detail };
      for (const field of ['description', 'label', 'where', 'reason', 'text', 'status', 'title']) {
        if (typeof detail[field] === 'string') detail[field] = reviewText(detail[field]);
      }
      if (Array.isArray(detail.links)) detail.links = detail.links.map((link) => reviewText(link?.name ?? link)).filter(Boolean);
      if (Array.isArray(detail.responses)) detail.responses = detail.responses.map((item) => reviewText(item)).filter(Boolean);
      const name = contextNames && DDD_REFERENCE_KINDS.has(element.kind)
        ? reviewContextText(element.name, contextNames, '이름 없는 항목')
        : reviewText(element.name, '이름 없는 항목');
      return { ...element, name, detail };
    }),
  };
}

function qaStatusHeading(name, subjects) {
  const [, reference, kind] = name.match(/^\s*((API|SCR)-\d+)\s*#/) ?? [];
  const readable = subjects.filter(({ name }) => !QA_STATUS.test(name) && !API_ROUTE_NAME.test(name));
  const relevant = readable.filter(({ id }) => typeof id === 'string' && (id === reference || /^SPEC-\d+$/.test(id)));
  const selected = [...new Set((relevant.length ? relevant : readable).map(({ name }) => name))].slice(0, 2);
  if (selected.length) return { title: selected.join(' · '), subjects: selected };
  if (kind === 'API') {
    const route = subjects.find(({ id, name }) => id === reference && API_ROUTE_NAME.test(name))?.name;
    if (route) return { title: route + ' 응답 확인', subjects: [route] };
    return { title: 'API 응답 확인', subjects: [] };
  }
  return { title: kind === 'SCR' ? '화면 상태 확인' : '검증 상태 확인', subjects: [] };
}

// The API document view formats the default server ID prefixes.
const isServerContractId = (value) => typeof value === 'string' && /^(?:IAPI|JOB)-\d{1,6}$/.test(value);

function contractTitle(name, id) {
  if (!isServerContractId(id)) return documentText(name);
  const text = typeof name === 'string' ? name.trimStart() : '';
  const remainder = text.startsWith(id) ? text.slice(id.length) : '';
  const separator = /^(?:[\s,·~–—:]|-+(?=\s|$))+/.exec(remainder);
  const title = documentText(separator ? remainder.slice(separator[0].length) : text);
  return /[\p{L}\p{N}]/u.test(title) ? title : id;
}

function documentView(diagram, stage) {
  if (!diagram.elements?.length) return h('p', { class: 'empty' }, '아직 표시할 내용이 없어요.');
  const api = stage === 'api';
  const displayTitle = (name, id) => api ? contractTitle(name, id) : documentText(name);
  const traceForId = (value) => api && isServerContractId(value) ? [value] : documentReferences(value);
  return h('section', { class: 'review-document' }, diagram.elements
    .filter((element) => element.kind === 'row' && element.status !== 'removed')
    .map((element) => {
      const links = Array.isArray(element.detail?.links) ? element.detail.links : [];
      const named = links.map((link) => ({
        id: link?.id ?? link,
        name: displayTitle(link?.name ?? link, link?.id ?? link),
      })).filter(({ name }) => name);
      const subjects = [...new Set(named.map(({ name }) => name))];
      const heading = displayTitle(element.name, element.trace_id);
      const status = stage === 'qa' && QA_STATUS.test(heading) ? heading : '';
      const explained = status ? qaStatusHeading(element.name, named) : null;
      const linkedHeading = named.find(({ id, name }) => !api || !isServerContractId(id) || name !== id)?.name;
      const title = explained?.title ?? (heading || linkedHeading || '제목 없는 항목');
      const description = subjects.filter((subject) => subject !== title && !explained?.subjects.includes(subject));
      const linkIds = links.map((link) => link?.id ?? link);
      const trace = [...new Set([
        ...traceForId(element.trace_id), ...documentReferences(element.name), ...linkIds.flatMap(traceForId),
      ])];
      return h('article', {}, h('p', {}, title, status ? h('span', { class: 'small' }, ' ', status) : null),
        description.length ? h('p', { class: 'small' }, description.join(' · ')) : null,
        trace.length ? h('details', { class: 'small review-trace' }, h('summary', {}, '추적 정보'), h('span', {}, trace.join(', '))) : null);
    }));
}

export function viewerHeading(stage, title, links, level = 'h1', tags = null, close = null) {
  return h('div', { class: 'review-head' },
    h('div', {}, h('p', { class: 'review-overline' }, `${stage.number} ${stage.name}`), h(level, { tabindex: '-1' }, title), tags),
    h('div', { class: 'review-head-links' }, links), close);
}

function variantNames(row) {
  const variants = (row.diagrams ?? []).map((item) => [item.id, reviewName(item, row.stage)]);
  const totals = new Map();
  for (const [, name] of variants) totals.set(name, (totals.get(name) ?? 0) + 1);
  const order = new Map();
  return new Map(variants.map(([id, name]) => {
    const number = (order.get(name) ?? 0) + 1;
    order.set(name, number);
    return [id, totals.get(name) > 1 ? `${name} ${number}` : name];
  }));
}

export function pictureViewer({ project, row, diagram, shell, onClose, onChange = noop, onPick, onRefresh = () => shell.reload(), workshopOpen = false, comparison = false, large = false, domainAddress = domainFragment(globalThis.location.hash) }) {
  reportPicture(diagram);
  const target = pictureHref(project, row.part, row.stage, diagram?.id);
  const stage = stageOf(row.stage);
  const labels = variantNames(row);
  const title = comparison ? CONFIRM_WORDS.title : diagram ? labels.get(diagram.id) ?? reviewName(diagram, row.stage) : stage.title;
  const path = diagram ? diagramApi(project, diagram.id) : null;
  const discussion = diagram?.threads?.find((thread) => thread.state === 'open');
  const hasChanges = diagram?.since_confirmation || diagram?.overlays?.some((change) => change.state === 'accepted');
  const reviewed = !comparison && diagram && reviewKind(diagram.kind) && !diagram.removed;
  const pinReview = reviewed || (!comparison && diagram?.kind === 'user_flow' && row.stage === 'service-flow' && !diagram.removed);
  const visual = diagram && (SVG_KINDS.has(diagram.kind) || ['screen_states', 'mockup', 'wireframe_page'].includes(diagram.kind));
  const drawable = diagram?.drawing?.status === 'drawn' && !diagram.removed;
  const shownDrawing = drawable ? diagram.drawing.id : diagram?.last_drawn?.id;
  const mayPin = pinReview && Boolean(shownDrawing);
  const actions = h('div', { class: 'review-actions' });
  const notice = h('div', { class: 'review-notice', role: 'status' });
  const drawingNotice = diagram?.drawing?.status === 'failed' ? h('p', { class: 'review-notice', role: 'status' }, diagram.last_drawn
    ? '그림을 새로 그리지 못했어요. 마지막으로 그린 그림을 보여 드려요.'
    : '이 그림을 아직 그리지 못했어요. 봇이 문서를 확인해야 해요.') : null;
  const pictureSlot = h('div', { class: 'review-picture' });
  const controls = h('div', { class: 'review-tools' });
  const domainSwitch = h('div', {});
  const fitNotice = h('span', { class: 'small', role: 'status', hidden: true });
  const side = h('aside', { class: 'review-pins', 'aria-label': '핀과 기록' });
  const comparisonDetail = comparison ? h('aside', { class: 'panel-col comparison-detail', id: 'comparison-detail', tabindex: '-1', 'aria-label': '확정 이후 변경 내역' }) : null;
  const comparisonMeta = comparison ? h('div', { class: 'comparison-meta' }) : null;
  const close = onClose ? button('닫기', onClose, { class: 'btn tertiary review-control review-close' }) : null;
  const root = h('section', { class: 'picture-viewer', 'aria-label': title, 'data-picture-kind': diagram?.kind, 'data-picture-stage': row.stage },
    viewerHeading(stage, title, [
        discussion ? h('a', { class: 'btn tertiary review-control',
          href: stageHref(project, row.part, row.stage, { diagram: diagram.id, thread: discussion.id }) }, '이 그림의 미해결 댓글과 답글 보기') : null,
        hasChanges && !comparison ? h('a', { class: 'btn tertiary review-control',
          href: changesHref(project, row.part, row.stage, { diagram: diagram.id }) },
        diagram.since_confirmation ? '그림 확정 이후 변경 내역 보기' : '반영 대기 변경 내역 보기') : null,
      row.stage === 'domain' && workshopOpen ? h('a', { class: 'btn tertiary review-control', href: stageHref(project, row.part, row.stage) }, '도메인 워크숍') : null,
        comparison ? h('a', { class: 'btn tertiary review-control', href: target }, '그림으로') : null,
        onClose ? h('a', { class: 'btn tertiary review-control', href: target, target: '_blank', rel: 'noopener', 'aria-label': '크게 보기 (새 탭)' }, '크게 보기') : null], 'h1', null, close),
    stageEvidence(row), controls, domainSwitch,
    comparisonMeta,
    row.diagrams?.length > 1 ? h('nav', { class: 'review-variants', 'aria-label': '이 단계의 그림' },
      row.diagrams.map((other) => h('a', {
        class: 'btn tertiary review-control',
        href: comparison ? changesHref(project, row.part, row.stage, { diagram: other.id }) : pictureHref(project, row.part, row.stage, other.id),
        'aria-current': other.id === diagram?.id ? 'page' : null,
        on: { click: (event) => {
          if (!onPick || !plainClick(event)) return;
          event.preventDefault();
          if (other.id !== diagram?.id) onPick(other.id);
        } },
      }, labels.get(other.id)))) : null,
    actions, drawingNotice, notice,
    h('div', { class: pinReview || comparison ? 'review-content with-pins' : 'review-content' },
      h('div', { class: 'review-media' }, pictureSlot), pinReview ? side : comparisonDetail));
  if (!diagram) {
    if (!(row.stage === 'service-flow' && row.legacy_unsupplied)) {
      fill(pictureSlot, h('p', { class: 'empty' }, '아직 보낸 것이 없어요.'));
    }
    return { element: root, end: noop };
  }

  let activeDomainView = initialDomainView(domainAddress);
  let activeStep = domainAddress.step;
  const isDomain = diagram.kind === 'ddd_board';
  let current = diagram;
  let lastRead = diagram;
  const display = visual ? safePicture(diagram) : diagram;
  const service = serviceModel({ ...diagram, stage: row.stage });
  let lanesLayout = service && serviceLayout(service);
  let laneColumn = service && serviceColumn(service);
  const servicePhone = globalThis.matchMedia?.('(max-width: 671px)') ?? { matches: false };
  const model = visual ? overlayModel(display) : null;
  let ended = false;
  let zoom = 1;
  let minimum = MIN_ZOOM;
  let fit = !lanesLayout;
  let startAtLane = false;
  let view = null;
  const sizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
    if (service && !servicePhone.matches && view?.svg) {
      // Both boards reserve a stable gutter. Measure the actual board,
      // including on the first observer callback after changing views.
      const available = view.box.clientWidth;
      const column = serviceColumn(service, available);
      if (available>0 && column!==laneColumn) {
        laneColumn=column;
        const old=view.box, left=old.scrollLeft, top=old.scrollTop;
        const oldHeight=view.size.height, wasLanes=Boolean(view.service);
        lanesLayout=serviceLayout(service,available);
        if (!lanesLayout) fit=true;
        else if (!view.service) { fit=false; zoom=1; }
        drawPicture();
        // A lane projection and the original drawing have unrelated coordinates.
        // Preserve the scroll only within the same non-fitted view.
        if (!fit && wasLanes===Boolean(view.service)) {
          view.box.scrollLeft=left;
          view.box.scrollTop=top*view.size.height/oldHeight;
        }
        drawSide();
        return;
      }
    }
    if (view?.service || isDomain && activeDomainView === 'contexts') drawMarkers();
    if (view?.svg) refit();
  }) : null;
  let frame = null;
  let frameReady = false;
  let placing = false;
  let point = null;
  let pins = [];
  let pinLoad = pinReview ? 'loading' : 'ready';
  let pinsExpanded = false;
  let tab = 'pins';
  let busy = false;
  const retries = new Map();
  const draftKey = `picture-pin:${project}:${diagram.id}`;
  let note = shell.draftOf(draftKey);
  const keepNote = (text) => {
    note = text;
    shell.keepDraft(draftKey, text);
  };
  const historyEntries = new Map();
  let historyStatus = 'idle';

  const viewOfPin = (pin) => CARD_SCREEN.test(pin.screen) ? 'contexts' : 'flow';
  const inView = (pin) => !isDomain || (viewOfPin(pin) === activeDomainView && !(pin.screen === null && view?.diagram.legacyFlowLayout));
  const currentPins = () => pins.flatMap((pin, index) => pin.drawing === shownDrawing && pin.state !== 'closed' && inView(pin)
    ? [{ ...pin, label: String(index + 1) }] : []);
  const absolutePin = pin => row.stage === 'service-flow' ? fallbackServicePoint(view, pin) : pin;
  const servicePinLocated = pin => row.stage !== 'service-flow' || (view?.service ? Boolean(servicePinAnchor(view, pin)?.anchor) : Boolean(view && absolutePin(pin)));

  function drawMarkers() {
    const marks = point ? [...currentPins(), { ...point, label: '+', author: 'owner', state: 'open' }] : currentPins();
    if (frame) { frame.review(placing, marks); return; }
    const layer = view?.markerLayer;
    if (!layer) return;
    if (view.service) {
      fill(layer, marks.flatMap(pin => {
        const at = servicePinPoint(view, pin);
        return at ? [s('foreignObject', { x: at.x - 16, y: at.y - 16, width: 32, height: 32 },
          button(pin.label, () => focusPin(pin.id), { class: `review-marker ${pin.author} ${pin.state}`, 'aria-label': `핀 ${pin.label}`, tabindex: pin.id ? 0 : -1 }))] : [];
      }));
      return;
    }
    if (isDomain && activeDomainView === 'contexts') {
      fill(layer, marks.flatMap((pin) => {
        const at = cardPoint(view.box, pin);
        return at ? [s('foreignObject', { x: at.x - 16, y: at.y - 16, width: 32, height: 32 },
          button(pin.label, () => focusPin(pin.id), { class: `review-marker ${pin.author} ${pin.state}`, 'aria-label': `핀 ${pin.label}`, tabindex: pin.id ? 0 : -1 }))] : [];
      }));
      return;
    }
    const origin = view.origin ?? { x: 0, y: 0 };
    fill(layer, marks.flatMap((pin) => {
      const at = absolutePin(pin);
      if (!at) return [];
      const left = ((view.projectX?.(at.x, at.y) ?? at.x) - origin.x) * zoom;
      const top = ((view.projectY?.(at.y) ?? at.y) - origin.y) * zoom;
      const marker = button(pin.label, () => focusPin(pin.id), {
        class: `review-marker ${pin.author} ${pin.state}`, 'aria-label': `핀 ${pin.label}`, tabindex: pin.id ? '0' : '-1',
      });
      return [s('foreignObject', { x: left - 16, y: top - 16, width: 32, height: 32 }, marker)];
    }));
  }

  function focusPin(id) {
    if (!id) return;
    tab = 'pins';
    drawSide();
    side.querySelector(`[data-pin="${id}"] button`)?.focus();
  }

  function locatePin(pin) {
    if (pin.drawing !== shownDrawing) return;
    if (frame) { frame.locate(pin); return; }
    if (isDomain && activeDomainView !== viewOfPin(pin)) chooseDomainView(viewOfPin(pin));
    if (!inView(pin)) return;
    if (view?.service) {
      const found = servicePinAnchor(view, pin);
      if (!found?.anchor) return;
      found.anchor.scrollIntoView({ block: 'center', inline: 'center' });
      return;
    }
    if (isDomain && activeDomainView === 'contexts' && view?.box) {
      const at = cardPoint(view.box, pin);
      if (!at) return;
      const top = view.box.getBoundingClientRect().top + at.y;
      // The fixed stage panel (including its phone modal) scrolls independently of the page.
      const panel = view.box.closest('.stage-panel');
      if (panel) panel.scrollBy({ top: top - panel.getBoundingClientRect().top - panel.clientHeight / 2 });
      else globalThis.scrollBy({ top: top - globalThis.innerHeight / 2 });
      return;
    }
    const board = view?.box;
    if (!board) return;
    const at = absolutePin(pin);
    if (!at) return;
    startAtLane = false;
    const origin = view.origin ?? { x: 0, y: 0 };
    board.scrollTo({
      left: ((view.projectX?.(at.x, at.y) ?? at.x) - origin.x) * zoom - board.clientWidth / 2,
      top: ((view.projectY?.(at.y) ?? at.y) - origin.y) * zoom - board.clientHeight / 2,
    });
  }

  function drawControls() {
    const hidePins = isDomain && activeDomainView === 'contexts' && pinLoad === 'ready' && !pinsExpanded && pins.length === 0 && !placing && !point;
    root.setAttribute('class', hidePins ? 'picture-viewer domain-no-pins' : 'picture-viewer');
    if (isDomain) root.setAttribute('data-domain-view', activeDomainView);
    const phone = view?.service?.phone;
    const tools = view?.svg || phone ? viewerZoomControls({
      decrease: () => changeZoom(phone ? zoom - 0.25 : zoomStep(zoom, -1)),
      increase: () => changeZoom(phone ? zoom + 0.25 : zoomStep(zoom, 1)),
      fit: () => { controls.scrollIntoView?.({ block: 'nearest' }); refit(true); },
      original: () => changeZoom(1, undefined, undefined, true),
    }) : null;
    if (tools) {
      tools.decrease.disabled = zoom <= (phone ? 1 : minimum);
      tools.increase.disabled = zoom >= MAX_ZOOM;
      tools.value.textContent = `${Math.round(zoom * 1000) / 10}%`;
      tools.fit.hidden = Boolean(phone);
    }
    if (view?.service) for (const anchor of view.service.anchors.values()) {
      if (placing) {
        anchor.setAttribute('tabindex', '0');
        anchor.setAttribute('role', 'button');
      } else {
        anchor.removeAttribute('tabindex');
        anchor.removeAttribute('role');
      }
    }
    const zoomButtons = tools ? [...Object.values(tools), fitNotice] : [];
    fill(controls, zoomButtons, isDomain && reviewed && activeDomainView === 'contexts' ? button(hidePins ? '핀과 기록 보기' : '핀과 기록 접기', () => { pinsExpanded = hidePins; drawControls(); }, { disabled: pins.length > 0 || placing || !!point, 'aria-expanded': String(!hidePins) }) : null, mayPin ? button(placing ? '핀 남기는 중 · 그만두기' : '핀 남기기', () => {
      placing = !placing;
      point = null;
      tab = 'pins';
      drawControls();
      drawMarkers();
      drawSide();
    }, { 'aria-pressed': String(placing), class: 'btn primary review-control pin-toggle', disabled: busy || pinLoad !== 'ready' || (diagram.kind === 'mockup' && !frameReady) }) : null,
    placing ? h('span', { class: 'review-point-help', role: 'status' }, view?.service ? '고칠 동작이나 전달 항목을 선택하세요.' : '그림에서 고칠 곳을 누르세요.') : null);
  }

  function refit(requested = false) {
    if (!view?.svg || ended) return;
    const { box, size } = view;
    if (!(box.offsetHeight > 0)) return;
    const bottom = box.closest('dialog')?.getBoundingClientRect().bottom ?? globalThis.innerHeight;
    const room = bottom - Math.max(0, box.getBoundingClientRect().top);
    const height = room >= 180 ? Math.min(box.offsetHeight, room) : box.offsetHeight;
    const measured = canvasFit(box, view.serviceHeaderHeight ? { width: size.width, height: size.height + view.serviceHeaderHeight } : size, height);
    if (measured === null) return;
    if (startAtLane) {
      startAtLane = false;
      scrollFlowStart(view);
    }
    const previous = minimum;
    const before = zoom;
    minimum = measured.zoom;
    if (requested || fit || zoom < minimum) changeZoom(minimum, undefined, undefined, true);
    fitNotice.hidden = measured.complete || !fit;
    fitNotice.textContent = fitNotice.hidden ? '' : FIT_TOO_LARGE;
    if (previous !== minimum && before === zoom) drawControls();
  }

  function changeZoom(wanted, x, y, center = false) {
    if (view?.service?.phone) {
      const label = controls.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') : null;
      zoom = Math.min(MAX_ZOOM, Math.max(1, Math.round(wanted * 4) / 4));
      view.box.setAttribute('data-service-zoom', String(zoom));
      drawMarkers();
      drawControls();
      if (label) {
        const replacement = controls.querySelector(`[aria-label="${label}"]`);
        (replacement?.disabled ? controls.querySelector('[aria-label="원래 크기"]') : replacement)?.focus();
      }
      return;
    }
    startAtLane = false;
    const next = Math.max(minimum, clampZoom(wanted));
    fit = next === minimum;
    if (!fit) { fitNotice.hidden = true; fitNotice.textContent = ''; }
    const { box, size, svg } = view;
    if (next === zoom) {
      if (center) centerCanvas(box);
      return;
    }
    const { insetX, insetY } = boxMetrics(box);
    const centerX = (x ?? (box.clientWidth / 2 + box.clientLeft)) - insetX;
    const centerY = (y ?? (box.clientHeight / 2 + box.clientTop)) - insetY;
    const left = zoomScroll(box.scrollLeft, centerX, zoom, next);
    const top = zoomScroll(box.scrollTop, centerY, zoom, next);
    const focus = document.activeElement;
    zoom = next;
    view.zoom = next;
    svg.setAttribute('width', size.width * zoom);
    svg.setAttribute('height', size.height * zoom);
    view.serviceZoom?.(zoom);
    if (zoom < 0.64) svg.setAttribute('data-title-only', '');
    else svg.removeAttribute('data-title-only');
    updateContextHeads(svg, zoom);
    if (fit || center) centerCanvas(box);
    else { box.scrollLeft = left; box.scrollTop = top; }
    drawMarkers();
    const label = controls.contains(focus) ? focus.getAttribute('aria-label') : null;
    drawControls();
    if (label) {
      const replacement = controls.querySelector(`[aria-label="${label}"]`);
      (replacement?.disabled ? controls.querySelector('[aria-label="원래 크기"]') : replacement)?.focus();
    }
  }

  function choosePoint(next) {
    if (!placing || busy || !Number.isFinite(next.x) || !Number.isFinite(next.y) || Math.abs(next.x) > 1_000_000 || Math.abs(next.y) > 1_000_000) return;
    point = { x: next.x, y: next.y, screen: typeof next.screen === 'string' ? [...next.screen].slice(0, 200).join('') || null : null };
    placing = false;
    drawControls();
    drawMarkers();
    drawSide();
    side.querySelector('textarea')?.focus();
  }

  function chooseDomainView(next) {
    if (next === activeDomainView) return;
    activeDomainView = next;
    activeStep = null;
    setDomainFragment(next);
    placing = false;
    point = null;
    fit = true;
    startAtLane = false;
    zoom = 1;
    drawPicture();
    drawSide();
    domainSwitch.querySelector(`[data-domain-tab="${next}"]`)?.focus();
  }

  function drawPicture() {
    const initial = view === null;
    const viewReadBefore = Boolean(view?.svg);
    if (!visual) {
      fill(pictureSlot, diagram.kind === 'integration_document'
        ? h('pre', { class: 'integration-text' }, (display.elements ?? []).map((element) => element.detail?.text ?? '').join(''))
        : documentView(display, row.stage));
      return;
    }
    if (diagram.kind === 'mockup' || diagram.kind === 'wireframe_page') {
      frame = mockupFrame({ diagram: display, shell, large, onEscape: onClose, review: reviewed ? {
        choosePoint, onReady(ready) { frameReady = ready; drawControls(); },
      } : null });
      fill(pictureSlot, frame.element);
      return;
    }
    if (isDomain) fill(domainSwitch, domainTabs(activeDomainView, chooseDomainView, activeStep));
    const next = {
      diagram: isDomain && activeDomainView === 'contexts' ? { ...diagram, threads: [], overlays: [] } : display,
      domainView: activeDomainView, reviewDisplay: display,
      showFlow: (key) => {
        chooseDomainView('flow');
        startAtLane = false;
        [...root.querySelectorAll('[data-context-map-key]')].find((node) => node.getAttribute('data-context-map-key') === key)?.scrollIntoView({ block: 'center', inline: 'center' });
      }, place: placement(display, new Map()), model,
      selected: null, readOnly: true, zoom, nodes: new Map(), shapes: new Map(), select: noop, keydown: noop, pointerdown: noop,
    };
    const nodes = service && (lanesLayout || servicePhone.matches) ? [servicePicture(next, service, lanesLayout, servicePhone.matches), serviceLegend(service)] : pictureOf(next);
    for (const node of nodes) {
      // Cards retain their explicit context IDs and use the context-aware text function. The
      // separate left-out list still uses the review's existing tracking cleanup.
      if (node && !next.service && !(isDomain && activeDomainView === 'contexts' && node === next.box)) cleanReviewTree(node, display.kind === 'ddd_board');
    }
    const cards = isDomain && activeDomainView === 'contexts';
    const canvas = cards || next.service ? next.box : next.svg?.parentElement ?? h('div', { class: 'boardbox review-state-board' }, nodes);
    if (cards && mayPin) {
      next.markerLayer = s('svg', { class: 'domain-pin-layer', width: '100%', height: '100%' });
      canvas.append(next.markerLayer);
      canvas.addEventListener('click', (event) => {
        if (!placing) return;
        event.preventDefault();
        event.stopPropagation();
        const anchor = event.target.closest(CARD_ANCHOR) ?? canvas;
        const index = cardAnchors(canvas).indexOf(anchor);
        const rect = anchor.getBoundingClientRect();
        if (index < 0 || !rect.width || !rect.height) return;
        choosePoint({ x: unit((event.clientX - rect.left) / rect.width), y: unit((event.clientY - rect.top) / rect.height), screen: `contexts:${index}` });
      }, true);
    }
    if (!next.box) next.box = canvas;
    if (next.svg) {
      // User input takes precedence over an initial scroll deferred until layout.
      for (const event of ['pointerdown', 'wheel', 'keydown', 'touchstart']) next.box.addEventListener(event, () => { startAtLane = false; }, { passive: true });
      wheelZoom(next.box, (factor, x, y) => changeZoom(zoom * factor, x, y));
      dragCanvas(next.box);
      next.box.setAttribute('tabindex', '0');
      next.box.addEventListener('keydown', (event) => {
        if (event.target !== next.box || event.ctrlKey || event.metaKey || event.altKey) return;
        if (['+', '=', '-'].includes(event.key)) {
          event.preventDefault();
          changeZoom(zoomStep(zoom, event.key === '-' ? -1 : 1));
        }
      });
    }
    if (mayPin && next.service) {
      next.markerLayer = s('svg', { class: 'review-marker-layer service-marker-layer', width: '100%', height: '100%' });
      next.service.wrap.append(next.markerLayer);
      const selectServicePoint = event => {
        if (!placing || (event.type === 'keydown' && !['Enter', ' '].includes(event.key))) return;
        const anchor = event.target.closest('[data-service-slot]');
        if (!anchor) return;
        event.preventDefault();
        event.stopPropagation();
        choosePoint(servicePoint(event, anchor));
      };
      canvas.addEventListener('click', selectServicePoint, true);
      canvas.addEventListener('keydown', selectServicePoint, true);
    } else if (mayPin && next.svg) {
      next.markerLayer = s('svg', { class: 'review-marker-layer', width: '100%', height: '100%' });
      canvas.append(next.markerLayer);
      canvas.addEventListener('click', (event) => {
        if (!placing) return;
        event.preventDefault();
        event.stopPropagation();
        const rect = next.svg.getBoundingClientRect();
        const displayY = (event.clientY - rect.top) / zoom + (next.origin?.y ?? 0);
        const displayX = (event.clientX - rect.left) / zoom + (next.origin?.x ?? 0);
        const y = next.unprojectY?.(displayY) ?? displayY;
        choosePoint({
          x: next.unprojectX?.(displayX, y) ?? displayX,
          y, screen: isDomain ? 'flow' : null,
        });
      }, true);
    }
    for (const node of next.nodes.values()) node.setAttribute('tabindex', '-1');
    sizeObserver?.disconnect();
    view = next;
    fill(pictureSlot, next.svg || cards || next.service ? nodes : canvas);
    if (next.service?.phone) sizeObserver?.observe(next.service.wrap, { box: 'border-box' });
    if (cards) sizeObserver?.observe(next.box, { box: 'border-box' });
    if (cards && initial && domainAddress.item) queueMicrotask(() => scrollToContext(canvas, domainAddress.item));
    if (next.svg) {
      if (next.flowStart && (initial || !viewReadBefore)) {
        fit = false;
        startAtLane = true;
      }
      updateContextHeads(next.svg, zoom);
      sizeObserver?.observe(next.box, { box: 'border-box' });
      refit();
      if (initial && !sizeObserver) queueMicrotask(refit);
    }
    if (initial) refreshBoardFonts(() => view, drawPicture, () => !ended);
    drawMarkers();
    drawControls();
  }

  function drawActions() {
    if (!reviewed) return;
    const confirmed = current.confirmation?.state === 'confirmed';
    const waiting = current.overlays?.some((change) => change.state === 'accepted');
    const next = STAGES[STAGES.findIndex((item) => item.id === row.stage) + 1]?.name ?? '다음 단계';
    const status = reviewStatus(current);
    const paused = current.confirmation?.state === 'cancelled';
    fill(actions,
      h('div', { class: `review-status${paused ? ' paused' : ''}` },
        h('strong', {}, status),
        paused ? h('span', {}, `봇에 ${next} 단계를 멈추고 이 그림으로 돌아오라는 신호를 보냈어요.`)
          : confirmed ? h('span', {}, '언제든 취소할 수 있어요.')
          : current.since_confirmation && current.confirmation?.state === 'invalidated'
            ? h('span', {}, `바뀐 곳 ${['added', 'changed', 'removed'].reduce((sum, key) => sum + (current.since_confirmation[key]?.length ?? 0), 0)}개`)
            : null),
      confirmed ? button(CONFIRM_WORDS.cancelConfirmation, () => writeConfirmation(true), { class: 'btn review-control review-cancel', disabled: busy })
        : button(CHANGE_WORDS.confirm, ask, {
          class: 'btn primary review-control', disabled: busy || waiting || !drawable,
        }),
      waiting && !confirmed ? h('span', {}, '반영 대기 중인 변경을 먼저 처리해 주세요.') : null);
  }

  function ask() {
    const dialog = h('dialog', { class: 'review-confirm-dialog', 'aria-labelledby': 'review-confirm-title' },
      h('h2', { id: 'review-confirm-title' }, CONFIRM_WORDS.askConfirm),
      h('p', {}, CONFIRM_WORDS.beforeConfirm),
      h('div', { class: 'review-dialog-actions' },
        button(CONFIRM_WORDS.stop, () => dialog.close()),
        button(CONFIRM_WORDS.yes, () => { dialog.close(); writeConfirmation(false); }, { class: 'btn primary review-control' })));
    root.append(dialog);
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    dialog.showModal();
  }

  async function perform(url, body, success, redraw) {
    if (busy || ended) return;
    const action = JSON.stringify([url, body.action ?? '', body.pin ?? '']);
    const signature = JSON.stringify(body);
    const retry = retries.get(action);
    const key = retry?.signature === signature ? retry.key : newRequestKey();
    retries.set(action, { signature, key });
    busy = true;
    fill(notice);
    redraw();
    const result = await shell.write('POST', url, body, key);
    if (ended) return;
    busy = false;
    if (!isRetryableOutcome(result)) retries.delete(action);
    if (result.status === 200 || result.status === 201) success(result.body);
    else {
      const text = result.code ? shell.message(result.code) : '저장 결과를 확인하지 못했어요. 다시 시도해 주세요.';
      fill(notice, h('span', {}, text), result.code === 'document_changed'
        ? [note ? h('span', {}, '쓰던 메모는 남아 있어요. 새 그림에서 위치를 다시 골라 주세요.') : null,
          button('새로 고침', onRefresh)] : null);
    }
    redraw();
  }

  function writeConfirmation(cancel) {
    const url = cancel ? `${projectApi(project)}/confirmations/${encodeURIComponent(current.confirmation.id)}/cancel` : `${path}/confirmation`;
    perform(url, cancel ? {} : { drawing: shownDrawing }, ({ confirmation }) => {
      current = { ...current, confirmation };
      onChange(current);
      drawSide();
    }, drawActions);
  }

  function drawSide() {
    if (!pinReview) return;
    const tabs = h('div', { class: 'review-side-tabs', 'aria-label': '핀과 기록 선택' },
      ...[['pins', `핀 ${pins.length}`], ['history', '기록']].map(([key, text]) =>
        button(text, () => { tab = key; drawSide(); side.querySelector(`[data-tab="${key}"]`)?.focus(); },
          { 'aria-pressed': String(tab === key), 'data-tab': key })));
    if (tab === 'history') {
      const history = [
        ...(current.confirmation ? [h('li', {}, h('strong', {}, reviewStatus(current)), h('span', {}, date(current.confirmation.ended_at ?? current.confirmation.confirmed_at)))] : []),
        ...[...historyEntries.values()].flatMap((entries) => entries.filter(({ kind }) => kind === 'decision')
          .map((entry) => h('li', {}, reviewText(entry.text, '검토 기록'),
            entry.link?.startsWith('https://') ? h('a', { href: entry.link, target: '_blank', rel: 'noopener noreferrer' }, '결정 근거 보기') : null))),
      ];
      if (historyStatus === 'idle') loadHistory();
      fill(side, tabs,
        history.length ? h('ul', { class: 'review-history' }, history) : null,
        historyStatus === 'loading' ? h('p', { role: 'status' }, '기록을 불러오고 있어요.') : null,
        historyStatus === 'failed' ? button('기록 다시 불러오기', () => { loadHistory(); drawSide(); }) : null,
        historyStatus === 'ready' && !history.length ? h('p', {}, '아직 기록이 없어요.') : null);
      return;
    }
    const draft = point ? h('form', { class: 'review-pin-draft', on: { submit: (event) => {
      event.preventDefault();
      if (!note.trim()) { side.querySelector('textarea')?.focus(); return; }
      perform(`${path}/pins`, { action: 'add', drawing: shownDrawing, ...point, note },
        ({ pin }) => { pins = [...pins, pin]; point = null; keepNote(''); drawMarkers(); }, drawPinControls);
    } } },
    h('label', {}, '고칠 점', h('textarea', { required: true, maxlength: 2000, rows: 3, on: { input: (event) => keepNote(event.target.value) } }, note)),
    h('button', { class: 'btn primary review-control', type: 'submit', disabled: busy }, '남기기'),
    button('메모 지우기', () => { point = null; keepNote(''); drawMarkers(); drawSide(); }, { disabled: busy })) : null;
    const cards = (state) => pins.flatMap((pin, index) => pin.state !== state ? [] : [
      h('li', { class: 'review-pin-card', 'data-pin': pin.id },
        h('div', {}, button(`핀 ${index + 1}`, () => locatePin(pin), { disabled: pin.drawing !== shownDrawing || !servicePinLocated(pin) }),
          h('strong', {}, pin.author === 'claude' ? 'Claude' : '사용자님')),
        h('p', {}, reviewText(pin.note, '핀 메모')),
        h('p', { class: 'review-pin-state' }, PIN_WORDS[pin.state], pin.drawing !== shownDrawing ? ' · 이전 그림에 남긴 핀이에요.' : isDomain ? ` · ${viewOfPin(pin) === 'contexts' ? '컨텍스트별' : '흐름 보드'}${(pin.screen === null && view?.diagram.legacyFlowLayout) ? ' · 이전 배치의 좌표예요. 메모는 보존됩니다.' : ''}` : !servicePinLocated(pin) ? ' · 원래 배치의 좌표예요. 메모는 보존됩니다.' : null),
        pin.fix_note ? h('p', {}, reviewText(pin.fix_note, '수정 기록')) : null,
        pin.pull_request?.startsWith('https://') ? h('a', { href: pin.pull_request, target: '_blank', rel: 'noopener noreferrer' }, '수정 근거 보기') : null,
        state === 'fixed' ? button('확인하고 닫기', () => perform(`${path}/pins`, { action: 'close', pin: pin.id },
          (result) => { pins = pins.map((entry) => entry.id === pin.id ? result.pin : entry); drawMarkers(); }, drawPinControls), { disabled: busy }) : null),
    ]);
    fill(side, tabs, draft,
      note && !point ? h('p', { role: 'status' }, '쓰던 메모가 있어요. 핀을 남길 위치를 고르면 이어 쓸 수 있어요.') : null,
      pinLoad === 'loading' ? h('p', { role: 'status' }, '핀을 불러오고 있어요.') : null,
      pinLoad === 'failed' ? button('핀 다시 불러오기', loadPins) : null,
      pinLoad === 'ready' && !pins.length && !point ? h('p', {}, '남긴 핀이 없어요. 고칠 곳을 표시하면 봇이 확인해요.') : null,
      ...[['open', '열린 핀'], ['fixed', '확인할 핀'], ['closed', '닫힌 핀']].flatMap(([state, label]) => {
        const list = cards(state);
        return list.length ? [h('h2', {}, label), h('ul', {}, list)] : [];
      }));
  }

  function drawPinControls() {
    drawControls();
    drawActions();
    drawSide();
  }

  async function loadHistory() {
    historyStatus = 'loading';
    const closed = (current.threads ?? []).filter((thread) => thread.state === 'closed').slice(-20)
      .filter((thread) => !historyEntries.has(thread.id));
    const results = await Promise.all(closed.map((thread) => shell.readFresh(`${projectApi(project)}/threads/${encodeURIComponent(thread.id)}`)));
    if (ended) return;
    for (const [index, result] of results.entries()) {
      if (result.status === 200) historyEntries.set(closed[index].id, result.body.entries ?? []);
    }
    historyStatus = results.some((result) => result.status !== 200) ? 'failed' : 'ready';
    if (tab === 'history') drawSide();
  }

  async function loadPins() {
    pinLoad = 'loading';
    drawSide();
    const result = await shell.readFresh(`${path}/pins`);
    if (ended) return;
    pinLoad = result.status === 200 ? 'ready' : 'failed';
    if (result.status === 200) pins = [...result.body.pins].reverse();
    drawSide();
    drawMarkers();
    drawControls();
  }

  const onServiceViewport = () => {
    zoom = 1;
    fit = !lanesLayout;
    fitNotice.hidden = true;
    fitNotice.textContent = '';
    drawPicture();
    drawSide();
  };
  if (service) {
    if (servicePhone.addEventListener) servicePhone.addEventListener('change', onServiceViewport);
    else servicePhone.addListener?.(onServiceViewport);
  }
  drawActions();
  drawPicture();
  drawControls();
  if (pinReview) loadPins();
  return {
    element: root,
    comparison: comparison ? (meta, panel) => {
      fill(comparisonDetail, panel);
      fill(comparisonMeta, meta(comparisonDetail));
    } : null,
    update(next) {
      if (next === lastRead) return;
      const confirmation = JSON.stringify(next.confirmation) === JSON.stringify(lastRead.confirmation)
        ? current.confirmation : next.confirmation;
      current = { ...next, confirmation };
      lastRead = next;
      drawActions();
      if (tab === 'history') drawSide();
    },
    end() {
      ended = true; frame?.end(); sizeObserver?.disconnect();
      if (service) {
        if (servicePhone.removeEventListener) servicePhone.removeEventListener('change', onServiceViewport);
        else servicePhone.removeListener?.(onServiceViewport);
      }
    },
  };
}

export function plainClick(event) {
  return (event.button === undefined || event.button === 0) && !event.ctrlKey && !event.shiftKey && !event.metaKey && !event.altKey;
}
