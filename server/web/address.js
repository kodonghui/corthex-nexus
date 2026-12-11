// The pages' addresses (docs/07-sitemap, section 5): which screen an address names, and the addresses of the screens.
// The server serves the shell for exactly the addresses parseAddress names a screen for (see src/pages.js), and the
// page reads its screen from the same function, so the two never disagree.
//
//   /                                          SCR-142, project home; ?view=todo opens the owner's to-do
//   /p                                         SCR-143, the projects
//   /p/{project}                               SCR-144, a project with an optional ?panel={stage}&part={part}&d={diagram}
//   /p/{project}/{part or _}/{stage}           SCR-145, the stage workbench, with ?d={diagram} and ?thread={thread}
//   /p/{project}/{part or _}/{stage}/changes   SCR-146, the changes since the last confirmation, with ?d={diagram}
//
// `_` is the project as a whole, whose part is the empty string in the API. A project and a part are named as the
// contract's ProjectName and Part are, so an address never needs escaping; any other form names no screen. ?d= and
// ?thread= are read as they are given: whether one is a diagram or a thread of the project is the screen's to say.
// On stage 01, #step= selects a reading view and #item=CTX-### selects a card, not a workshop step.

import { STAGES } from './stages.js';
import { canonicalStage, oldScreenScope } from './stage-keys.js';

const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DIAGRAM = /^dg_[0-9a-hjkmnp-tv-z]{12}$/;
const THREAD = /^nc_[0-9a-hjkmnp-tv-z]{12}$/;
const STAGE_IDS = new Set(STAGES.map((stage) => stage.id));
const sourceScope = (value) => ['sitemap', 'screens'].includes(value) ? value : null;

// Redirect only a recognized same-site screen. Preserve the query, the
// diagram/thread ids and, in the browser, the full fragment.
export function canonicalPageHref(pathname, search = '', hash = '') {
  const parts = pathname.split('/');
  if (parts[0] !== '' || parts[1] !== 'p' || !isProjectName(parts[2])) return null;
  const params = new URLSearchParams(search);
  let changed = false;
  const convert = (stage) => {
    const next = canonicalStage(stage);
    if (!next || next === stage) return stage;
    changed = true;
    const oldScope = oldScreenScope(stage);
    if (oldScope && !params.has('d') && !params.has('source')) params.set('source', oldScope);
    return next;
  };
  if (parts.length === 3 && params.has('panel')) {
    const old = params.get('panel');
    const next = convert(old);
    if (next !== old) params.set('panel', next);
  } else if ((parts.length === 5 || (parts.length === 6 && parts[5] === 'changes')) &&
      (parts[3] === '_' || isPartName(parts[3]))) {
    parts[4] = convert(parts[4]);
  }
  return changed ? parts.join('/') + (params.size ? `?${params}` : '') + hash : null;
}

export const HOME_HREF = '/';
export const TODO_HREF = '/?view=todo';
export const PROJECTS_HREF = '/p';

export const isProjectName = (value) => typeof value === 'string' && value.length <= 64 && NAME.test(value);
export const isPartName = (value) => typeof value === 'string' && value.length <= 100 && NAME.test(value);
// A diagram's and a comment thread's ID (DiagramId and CommentId of the contract).
export const isDiagramId = (value) => typeof value === 'string' && DIAGRAM.test(value);
export const isThreadId = (value) => typeof value === 'string' && THREAD.test(value);

// The screen pathname and search name: { screen, project, part, stage, diagram, thread } with only the members of
// that screen, diagram and thread being the query's text or null; or null when the address names no screen.
export function parseAddress(pathname, search = '', hash = '') {
  if (pathname === '/') return new URLSearchParams(search).get('view') === 'todo' ? { screen: 'SCR-142', view: 'todo' } : { screen: 'SCR-142' };
  if (pathname === '/p') return { screen: 'SCR-143' };
  const parts = pathname.split('/');
  if (parts[0] !== '' || parts[1] !== 'p' || !isProjectName(parts[2])) return null;
  const project = parts[2];
  if (parts.length === 3) {
    const query = new URLSearchParams(search);
    const named = query.get('panel');
    const stage = canonicalStage(named);
    const part = query.get('part') ?? '';
    const diagram = query.get('d');
    const panel = STAGE_IDS.has(stage) && (part === '' || isPartName(part)) && (diagram === null || isDiagramId(diagram));
    const scope = sourceScope(query.get('source')) ?? oldScreenScope(named);
    return { screen: 'SCR-144', project, ...(panel ? { panel: { stage, part, diagram, ...(scope ? { source: scope } : {}) } } : {}) };
  }
  if (parts.length !== 5 && parts.length !== 6) return null;
  if (parts[3] !== '_' && !isPartName(parts[3])) return null;
  const stage = canonicalStage(parts[4]);
  if (!STAGE_IDS.has(stage)) return null;
  const query = new URLSearchParams(search);
  const scope = sourceScope(query.get('source')) ?? oldScreenScope(parts[4]);
  const place = { project, part: parts[3] === '_' ? '' : parts[3], stage, diagram: query.get('d'), ...(scope ? { source: scope } : {}) };
  const domain = stage === 'domain' ? domainFragment(hash) : {};
  if (parts.length === 5) return {
    ...domain,
    screen: 'SCR-145', ...place, thread: query.get('thread'),
    ...(query.get('view') === 'picture' ? { view: 'picture', ...(query.get('preview') === 'large' ? { large: true } : {}) } : {}),
  };
  return parts[5] === 'changes' ? { screen: 'SCR-146', ...place, ...domain } : null;
}

export function projectHref(project) {
  return `/p/${encodeURIComponent(project)}`;
}

export function projectPanelHref(project, { stage, part, diagram, source }) {
  return `${projectHref(project)}${query({ panel: canonicalStage(stage) ?? stage, part: part || null, d: diagram, source: diagram ? null : source ?? oldScreenScope(stage) })}`;
}

// A project's path in the API (API-264), which its other operations extend.
export function projectApi(project) {
  return `/api/projects/${encodeURIComponent(project)}`;
}

// A diagram's API path (API-265), under which its mockup page (API-293) and its positions (API-274) are.
export function diagramApi(project, diagram) {
  return `${projectApi(project)}/diagrams/${encodeURIComponent(diagram)}`;
}

// The workbench of a stage, at a diagram and a thread when they are given.
export function stageHref(project, part, stage, { diagram = null, thread = null } = {}) {
  return `${stagePath(project, part, stage)}${query({ d: diagram, thread, source: diagram ? null : oldScreenScope(stage) })}`;
}

// A link from the project grid opens the viewer in a standalone tab when not intercepted by the panel.
export function pictureHref(project, part, stage, diagram = null) {
  return `${stagePath(project, part, stage)}${query({ d: diagram, view: 'picture', source: diagram ? null : oldScreenScope(stage) })}`;
}

// The changes page of a stage, for a diagram when it is given.
export function changesHref(project, part, stage, { diagram = null } = {}) {
  return `${stagePath(project, part, stage)}/changes${query({ d: diagram, source: diagram ? null : oldScreenScope(stage) })}`;
}

function stagePath(project, part, stage) {
  return `${projectHref(project)}/${part === '' ? '_' : encodeURIComponent(part)}/${encodeURIComponent(canonicalStage(stage) ?? stage)}`;
}

function query(values) {
  const entries = Object.entries(values).filter(([, value]) => value !== null && value !== undefined);
  return entries.length === 0 ? '' : `?${new URLSearchParams(entries)}`;
}

// Reading views only; these are not persistent workshop steps.
export function domainFragment(hash = '') {
  const query = new URLSearchParams(hash.replace(/^#/, ''));
  const item = query.get('item');
  const step = query.get('step');
  if (item && /^CTX-\d{1,6}$/.test(item)) return { domainView: 'contexts', item, step: null };
  if (/^(?:1-b|[2-7])$/.test(step)) return { domainView: 'flow', step, item: null };
  if (/^(?:7-b|8|9|8-a|8-b[–-]9|8-b)$/.test(step)) return { domainView: 'contexts', step, item: null };
  const view = query.get('view');
  if (view === 'flow' || view === 'contexts') return { domainView: view, step: null, item: null };
  return {};
}
