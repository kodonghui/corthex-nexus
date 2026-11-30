let device;
try {
  device = sessionStorage.getItem('nexus-view-device');
  if (!device) { device = crypto.randomUUID(); sessionStorage.setItem('nexus-view-device', device); }
} catch { device = crypto.randomUUID(); }
let selection = null;
let picture = null;
let timer;
let started = false;
function path() {
  const query = new URLSearchParams(location.search);
  const safe = new URLSearchParams();
  for (const key of ['panel', 'part', 'd', 'thread', 'view', 'preview']) {
    const value = query.get(key);
    if (value && value.length <= 100) safe.set(key, value);
  }
  return location.pathname + (safe.size ? `?${safe}` : '');
}
function report() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    fetch('/api/current-view', {
      method: 'POST', credentials: 'same-origin', keepalive: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ device, path: path(), selection, picture, visible: !document.hidden }),
    }).catch(() => {});
  }, 100);
}
export function reportSelection(value) {
  selection = typeof value === 'string' ? value.slice(0, 200) : null;
  if (started) report();
}
export function reportPicture(diagram) {
  const next = diagram ? { diagram: diagram.id, drawing: (diagram.drawing?.status === 'drawn' ? diagram.drawing : diagram.last_drawn)?.id ?? null } : null;
  if (JSON.stringify(picture) === JSON.stringify(next)) return;
  picture = next;
  if (started) report();
}
export function startCurrentView() {
  if (started) return;
  started = true;
  for (const method of ['pushState', 'replaceState']) {
    const original = history[method];
    history[method] = function (...args) { const result = original.apply(this, args); selection = null; picture = null; report(); return result; };
  }
  addEventListener('popstate', () => { selection = null; picture = null; report(); });
  document.addEventListener('visibilitychange', report);
  setInterval(report, 30_000);
  report();
}
