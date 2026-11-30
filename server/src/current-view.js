import { invalidRequest } from './problem.js';
import { keyOf } from './ids.js';
import { diagramPart } from './todo.js';
import { parseAddress } from '../web/address.js';

const viewsByStore = new WeakMap();
const TTL = 90_000;
const MAX = 100;
function views(store) {
  if (!viewsByStore.has(store)) viewsByStore.set(store, new Map());
  return viewsByStore.get(store);
}
export function currentViews(store, now) {
  const map = views(store);
  const at = now();
  for (const [id, value] of map) if (at - value.at > TTL) { clearTimeout(value.timer); map.delete(id); }
  return [...map.values()].sort((a, b) => b.at - a.at).map(({ at: time, timer, ...view }) => ({ ...view, age_seconds: Math.max(0, Math.floor((at - time) / 1000)) }));
}
function record({ store, body, now }) {
  const { device, path, selection, visible, picture = null } = body;
  const diagramId = /^dg_[0-9a-hjkmnp-tv-z]{12}$/;
  const drawingId = /^dw_[0-9a-hjkmnp-tv-z]{12}$/;
  const validPicture = picture === null || (typeof picture === 'object' && !Array.isArray(picture) &&
    Object.keys(picture).every(k => ['diagram', 'drawing'].includes(k)) && typeof picture.diagram === 'string' &&
    diagramId.test(picture.diagram) && (picture.drawing === null || (typeof picture.drawing === 'string' && drawingId.test(picture.drawing))));
  if (Object.keys(body).some(k => !['device', 'path', 'selection', 'picture', 'visible'].includes(k)) ||
      typeof device !== 'string' || !/^[0-9a-f-]{36}$/i.test(device) ||
      typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//') || path.length > 1000 ||
      !(selection === null || (typeof selection === 'string' && selection.length <= 200)) || typeof visible !== 'boolean' || !validPicture) {
    throw invalidRequest('body', 'invalid current view');
  }
  const url = new URL(path, 'http://localhost');
  const address = parseAddress(url.pathname, url.search);
  const allowed = new Set(['panel', 'part', 'd', 'thread', 'view', 'preview']);
  if (url.origin !== 'http://localhost' || url.pathname + url.search !== path || !address || url.hash || [...url.searchParams].some(([key, value]) => !allowed.has(key) || value.length > 100)) {
    throw invalidRequest('path', 'invalid screen address');
  }
  if (picture !== null) {
    const stage = address.panel?.stage ?? address.stage ?? null;
    const drawing = picture.drawing === null ? null : keyOf('dw', picture.drawing);
    const belongs = store.prepare(`SELECT d.id, d.stage, d.kind, d.source_key FROM project_spaces p JOIN diagrams d ON d.project_id = p.id
      LEFT JOIN drawings w ON w.id = ? AND w.diagram_id = d.id
      WHERE p.name = ? AND d.id = ? AND d.stage = ? AND (? IS NULL OR w.id IS NOT NULL)`)
      .get(drawing, address.project ?? null, keyOf('dg', picture.diagram), stage, drawing);
    const part = address.panel?.part ?? address.part ?? '';
    if (!belongs || diagramPart(store, belongs) !== part) throw invalidRequest('picture', 'picture does not match the view');
  }
  currentViews(store, now);
  const map = views(store);
  if (!map.has(device) && map.size >= MAX) {
    const oldest = map.keys().next().value;
    clearTimeout(map.get(oldest).timer);
    map.delete(oldest);
  }
  clearTimeout(map.get(device)?.timer);
  map.delete(device);
  const entry = { device, path, screen: address.screen, project: address.project ?? null,
    part: address.panel?.part ?? address.part ?? null, stage: address.panel?.stage ?? address.stage ?? null,
    diagram: picture?.diagram ?? address.panel?.diagram ?? address.diagram ?? null, drawing: picture?.drawing ?? null,
    view: address.view ?? (address.panel ? 'panel' : null), selection, visible, at: now(), timer: null };
  entry.timer = setTimeout(() => { if (map.get(device) === entry) map.delete(device); }, TTL + 1);
  entry.timer.unref?.();
  map.set(device, entry);
  return { body: { recorded: true } };
}
export const CURRENT_VIEW_ROUTES = Object.freeze([
  { method: 'POST', path: '/api/current-view', action: 'recordCurrentView', body: 'json', memoryOnly: true, handle: record },
]);
