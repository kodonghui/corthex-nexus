import { h } from './dom.js';

// SPEC-053: the geometry is kept separate from the picture so viewing never writes a saved position.
export const MIN_ZOOM = 0.01;
export const MAX_ZOOM = 2;
export const ZOOM_STEP = 0.1;

export function viewerZoomControls({ decrease, increase, fit, original }) {
  const button = (label, action, name = null) => h('button', {
    type: 'button', class: 'btn review-control', 'aria-label': name, on: { click: action },
  }, label);
  return {
    decrease: button('−', decrease, '축소'),
    value: h('output', { 'aria-label': '그림 배율' }),
    increase: button('+', increase, '확대'),
    fit: button('전체 보기', fit),
    readable: button('100%', original, '원래 크기'),
  };
}

export function clampZoom(value) {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, value));
}

// Coarse steps at normal magnifications and smaller, reversible steps for very large diagrams.
export function zoomStep(value, direction) {
  const step = (number) => clampZoom(Math.round(number * 1000) / 1000);
  if (direction < 0) {
    if (value <= 0.025) return MIN_ZOOM;
    if (Math.round(value * 1000) <= 100) return step(value / 2);
    return step(Math.max(0.1, value - ZOOM_STEP));
  }
  if (value <= MIN_ZOOM) return 0.025;
  if (value < 0.1) return step(value * 2);
  return step(value + ZOOM_STEP);
}

export function fitZoom(width, height, availableWidth, availableHeight) {
  if (width <= 0 || height <= 0 || availableWidth <= 0 || availableHeight <= 0) return 1;
  return clampZoom(Math.floor(Math.min(availableWidth / width, availableHeight / height) * 1000) / 1000);
}

export function canvasFit(box, size, height = box.offsetHeight) {
  const { horizontalPadding, vertical } = boxMetrics(box);
  const width = box.clientWidth - horizontalPadding;
  if (width <= 0 || height <= vertical) return null;
  const available = height - vertical;
  const zoom = Math.min(1, fitZoom(size.width, size.height, width, available));
  return { zoom, complete: size.width * zoom <= width && size.height * zoom <= available };
}

export function centerCanvas(box) {
  box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2;
  box.scrollTop = (box.scrollHeight - box.clientHeight) / 2;
}

// Keep the point beneath the pointer in the same place in the viewport after a scale change.
export function zoomScroll(scroll, pointer, oldScale, newScale) {
  return Math.max(0, (scroll + pointer) * newScale / oldScale - pointer);
}

export function wheelZoom(box, change) {
  box.addEventListener('wheel', (event) => {
    if ((!event.ctrlKey && !event.metaKey) || !event.deltaY) return;
    event.preventDefault();
    const rect = box.getBoundingClientRect();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? box.clientHeight : 1;
    change(Math.exp(-event.deltaY * unit * 0.002), event.clientX - rect.left, event.clientY - rect.top);
  }, { passive: false });
}

export function dragCanvas(box) {
  if (typeof box.setPointerCapture !== 'function') return;
  let drag = null;
  let dragged = false;
  box.addEventListener('pointerdown', (event) => {
    dragged = false;
    if (event.pointerType === 'touch' || event.button !== 0 || event.target.closest('a, button, path[tabindex], [role="button"]')) return;
    const rect = box.getBoundingClientRect();
    if (event.clientX >= rect.left + box.clientLeft + box.clientWidth ||
        event.clientY >= rect.top + box.clientTop + box.clientHeight) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: box.scrollLeft, top: box.scrollTop };
    box.setAttribute('data-canvas-pointer', '');
    // Capture only after movement so a click can still place a pin.
  });
  box.addEventListener('pointermove', (event) => {
    if (drag?.id !== event.pointerId) return;
    const x = drag.x - event.clientX;
    const y = drag.y - event.clientY;
    if (!dragged) {
      if (Math.hypot(x, y) < 5) return;
      dragged = true;
      box.setPointerCapture?.(event.pointerId);
      box.setAttribute('data-panning', '');
    }
    box.scrollLeft = drag.left + x;
    box.scrollTop = drag.top + y;
  });
  const stop = () => {
    drag = null;
    box.removeAttribute('data-canvas-pointer');
    box.removeAttribute('data-panning');
  };
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) box.addEventListener(event, stop);
  box.addEventListener('pointerleave', () => { if (!dragged) stop(); });
  box.addEventListener('click', (event) => {
    if (!dragged || event.detail === 0) return;
    dragged = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
}

export function boxMetrics(box) {
  const css = globalThis.getComputedStyle?.(box);
  const number = (value, fallback) => Number.isFinite(Number.parseFloat(value)) ? Number.parseFloat(value) : fallback;
  const left = number(css?.paddingLeft, 12), right = number(css?.paddingRight, 12);
  const top = number(css?.paddingTop, 12), bottom = number(css?.paddingBottom, 12);
  const borderX = number(css?.borderLeftWidth, 1), borderY = number(css?.borderTopWidth, 1);
  return { insetX: left + borderX, insetY: top + borderY, horizontalPadding: left + right,
    vertical: top + bottom + borderY + number(css?.borderBottomWidth, 1), maxHeight: number(css?.maxHeight, 650) };
}
