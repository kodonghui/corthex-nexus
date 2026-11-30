function newDevice() {
  try {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  } catch { return null; }
}
const device = newDevice();
let selection = null;
let picture = null;
let timer;
let started = false;
let currentPlace;
function path() {
  const query = new URLSearchParams(location.search);
  const safe = new URLSearchParams();
  for (const key of ['panel', 'part', 'd', 'thread', 'view', 'preview']) {
    const value = query.get(key);
    if (value && value.length <= 100) safe.set(key, value);
  }
  return location.pathname + (safe.size ? `?${safe}` : '');
}
function send(visible = !document.hidden) {
  if (!device) return;
  fetch('/api/current-view', {
    method: 'POST', credentials: 'same-origin', keepalive: true,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ device, path: path(), selection, picture, visible }),
  }).catch(() => {});
}
function place() {
  const query = new URLSearchParams(location.search);
  return { path: location.pathname, panel: query.get('panel'), part: query.get('part'), diagram: query.get('d'),
    view: query.get('view'), preview: query.get('preview') };
}
function addressChanged() {
  const next = place();
  const samePlace = ['path', 'panel', 'part', 'view', 'preview'].every(key => next[key] === currentPlace[key]);
  const sameDiagram = next.diagram === currentPlace.diagram ||
    (picture && currentPlace.diagram === null && next.diagram === picture.diagram);
  if (!samePlace || !sameDiagram) { selection = null; picture = null; }
  currentPlace = next;
  report();
}
function report() {
  clearTimeout(timer);
  timer = setTimeout(send, 100);
}
export function reportSelection(value) {
  const next = typeof value === 'string' ? value.slice(0, 200) : null;
  if (selection === next) return;
  selection = next;
  if (started) report();
}
export function reportPicture(diagram) {
  const next = diagram ? { diagram: diagram.id, drawing: (diagram.drawing?.status === 'drawn' ? diagram.drawing : diagram.last_drawn)?.id ?? null } : null;
  if (JSON.stringify(picture) === JSON.stringify(next)) return;
  if (picture && picture.diagram !== next?.diagram) selection = null;
  picture = next;
  if (started) report();
}
export function startCurrentView() {
  if (started || !device) return;
  started = true;
  currentPlace = place();
  for (const method of ['pushState', 'replaceState']) {
    const original = history[method];
    history[method] = function (...args) { const result = original.apply(this, args); addressChanged(); return result; };
  }
  addEventListener('popstate', addressChanged);
  addEventListener('pagehide', () => { clearTimeout(timer); send(false); });
  document.addEventListener('visibilitychange', report);
  setInterval(report, 30_000);
  report();
}
