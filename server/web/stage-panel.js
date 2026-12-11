import { diagramApi, pictureHref, projectApi, stageHref } from './address.js';
import { reviewKind } from './confirm.js';
import { fill, h } from './dom.js';
import { firstPicture, pictureViewer, plainClick, stageReviewLabel } from './review-viewer.js';
import { reviewText } from './review-text.js';
import { stageOf } from './stages.js';

const evidenceFields = ['record_state', 'source', 'screens', 'screen_source', 'checkpoints', 'legacy_passes', 'legacy_unsupplied'];

// One declared part and the common drawings share a single grid. The two
// records still have their original scopes; neither empty record may erase
// the other's evidence, including after a fresh API read.
function carryEvidence(row, other) {
  for (const field of ['source', 'screens', 'screen_source', 'legacy_passes', 'legacy_unsupplied']) {
    if (row[field] === undefined && other[field] !== undefined) row[field] = other[field];
  }
  if (other.checkpoints?.length) row.checkpoints = [...(row.checkpoints ?? []), ...other.checkpoints];
  if ((!row.record_state || row.record_state === 'unknown') && other.record_state !== undefined) row.record_state = other.record_state;
  if (other.state === 'changed_since_pass') row.state = 'changed_since_pass';
  else if (other.state === 'passed' && row.state !== 'changed_since_pass') row.state = 'passed';
}

export function stageGrid(project, shell) {
  const groups = new Map();
  for (const row of project.stages) {
    if (!groups.has(row.part)) groups.set(row.part, []);
    groups.get(row.part).push({ ...row, diagrams: row.diagrams.map((diagram) => ({ ...diagram })) });
  }
  const panel = h('dialog', { class: 'stage-panel', 'aria-label': '단계 보기' });
  const cells = new Map();
  const triggers = new Map();
  const updatedRows = new WeakMap();
  const combinedWith = new Map();
  let opener = null;
  let active = null;
  let activeId = null;
  let arrival = 0;
  let viewer = null;
  const editing = (node) => node?.isContentEditable ||
    node?.closest?.('textarea, select, input:not([type]), input:is([type="text"], [type="search"], [type="password"], [type="email"], [type="tel"], [type="url"], [type="number"])');
  const escape = (event) => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || panel.querySelector('dialog[open]')) return;
    if (event.key === 'Escape' && !editing(event.target)) {
      event.preventDefault();
      hide();
    }
  };
  panel.addEventListener('cancel', (event) => {
    event.preventDefault();
    if (!editing(document.activeElement)) hide();
  });
  panel.addEventListener('close', () => {
    // A browser can close a native modal without a cancellable request.
    if (active !== null && !panel.open) hide();
  });
  function backdrop(event) {
    if (event.target !== panel || panel.getAttribute('aria-modal') !== 'true') return false;
    const box = panel.getBoundingClientRect();
    return event.clientX < box.left || event.clientX >= box.right || event.clientY < box.top || event.clientY >= box.bottom;
  }
  let downOnBackdrop = false;
  panel.addEventListener('pointerdown', (event) => { downOnBackdrop = event.button === 0 && backdrop(event); });
  panel.addEventListener('click', (event) => {
    if (downOnBackdrop && backdrop(event)) hide();
    downOnBackdrop = false;
  });

  function hide() {
    shell.goStagePanel(null);
  }

  // A one-part project can display a common drawing instead of the named
  // part's row. A bookmark to either scope still selects that one grid card.
  function triggerFor(row) {
    if (!row || triggers.has(row)) return triggers.get(row);
    for (const [shown, link] of triggers) {
      if (shown.stage === row.stage && combinedWith.get(shown) === row.part) return link;
    }
  }

  function markCurrent(row) {
    const current = triggerFor(row);
    for (const link of triggers.values()) {
      if (link === current) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    }
  }

  function showRoute(selection, trigger) {
    const row = selection ? groups.get(selection.part)?.find((item) => item.stage === selection.stage) : null;
    if (row) {
      const { diagram } = selection;
      const id = diagram && row.diagrams.some((item) => item.id === diagram) ? diagram : firstPicture(row, selection.source)?.id ?? null;
      if (row !== active || id !== activeId) show(row, id, trigger ?? triggerFor(row));
      else if (trigger) panel.querySelector('h1')?.focus({ preventScroll: true });
      return;
    }
    if (!active) return;
    const restore = opener;
    end();
    restore?.focus({ preventScroll: true });
    if (shell.fresh('project') && shell.fresh('project') !== project) shell.redraw();
  }

  function end() {
    if (active === null) return;
    arrival += 1;
    active = null;
    activeId = null;
    markCurrent(null);
    downOnBackdrop = false;
    viewer?.end();
    viewer = null;
    panel.close?.();
    panel.removeAttribute('open');
    fill(panel);
    globalThis.removeEventListener?.('keydown', escape);
    shell.setStageCrumb?.(null);
    shell.setStagePanel?.(null, null);
    opener = null;
  }

  async function show(row, id, trigger) {
    const previouslyOpen = active !== null;
    active = row;
    activeId = id;
    markCurrent(row);
    if (trigger) opener = trigger;
    const ticket = ++arrival;
    viewer?.end();
    viewer = null;
    const stage = stageOf(row.stage);
    shell.setStageCrumb?.({ text: `${stage.number} ${stage.name}`, close: hide, project: project.title });
    if (!previouslyOpen) shell.setStagePanel?.(panel, end);
    if (!previouslyOpen) globalThis.addEventListener?.('keydown', escape);
    fill(panel, h('div', { class: 'review-panel-loading' }, h('h1', { tabindex: '-1' }, stage.title),
      h('button', { class: 'btn review-control', type: 'button', on: { click: hide } }, '닫기'),
      h('p', { role: 'status' }, '불러오는 중이에요.')));
    panel.scrollTop = 0;
    panel.querySelector('h1')?.focus();
    let diagram = null;
    if (id !== null) {
      const result = await shell.readFresh(diagramApi(project.name, id));
      if (arrival !== ticket || panel.isConnected === false) return;
      if (result.status !== 200) {
        fill(panel, h('div', { class: 'review-panel-loading' },
          h('button', { class: 'btn review-control', type: 'button', on: { click: hide } }, '닫기'),
          shell.errorNotice(result, () => show(row, id))));
        return;
      }
      diagram = result.body.diagram ?? result.body;
    }
    viewer = pictureViewer({
      project: project.name, row, diagram, shell, onClose: hide, workshopOpen: project.workshop?.state === 'open',
      onPick: (pick) => select(row, pick, opener), onRefresh: () => show(row, id),
      onChange(updated) {
        const state = updated.confirmation.state;
        const summary = row.diagrams.find((each) => each.id === updated.id);
        if (summary) summary.confirmation = state === 'confirmed' ? 'confirmed' : 'none';
        row.review = row.diagrams.some((each) => reviewKind(each.kind) && !each.removed &&
          each.drawn && !['confirmed', 'recorded'].includes(each.confirmation))
          ? state === 'cancelled' ? 'paused' : 'owner_turn' : undefined;
        refresh(row);
        reconcile(row);
      },
    });
    fill(panel, viewer.element);
    panel.querySelector('h1')?.focus();
  }

  const refresh = (row) => {
    const element = cells.get(row);
    if (element) element.textContent = stageReviewLabel(row);
    const decision = decisions.get(row);
    if (decision) decision.textContent = stageReviewLabel(row);
  };

  async function reconcile(row) {
    const version = (updatedRows.get(row) ?? 0) + 1;
    updatedRows.set(row, version);
    const result = await shell.readFresh(projectApi(project.name));
    if (result.status !== 200 || version !== updatedRows.get(row)) return;
    const saved = result.body.stages?.find((item) => item.stage === row.stage && item.part === row.part);
    if (!saved) return;
    row.review = saved.review;
    row.state = saved.state;
    for (const field of evidenceFields) row[field] = saved[field];
    row.diagrams = saved.diagrams;
    const otherPart = combinedWith.get(row);
    const other = otherPart === undefined ? null : result.body.stages.find((item) => item.stage === row.stage && item.part === otherPart);
    if (other) carryEvidence(row, other);
    refresh(row);
  }

  const decisions = new Map();
  const mainGroups = project.parts?.length === 1 ? new Map([[project.parts[0], groups.get(project.parts[0]) ?? []]]) : groups;
  // A one-part project can still receive project-wide document tables. Keep their original part in each link.
  if (mainGroups !== groups) {
    const [part, primary] = mainGroups.entries().next().value;
    const common = groups.get('') ?? [];
    const combined = primary.map((row) => {
      const shared = common.find((each) => each.stage === row.stage);
      if (!shared) return row;
      const useShared = shared.diagrams.length && (!row.diagrams.length ||
        reviewKind(firstPicture(shared)?.kind) && !reviewKind(firstPicture(row)?.kind));
      const [shown, other] = useShared ? [shared, row] : [row, shared];
      combinedWith.set(shown, other.part);
      carryEvidence(shown, other);
      return shown;
    });
    mainGroups.set(part, combined);
    for (const [other, rows] of groups) {
      if (other !== part && other !== '') mainGroups.set(other, rows);
    }
  }
  function select(row, diagram, trigger) {
    shell.goStagePanel({ stage: row.stage, part: row.part, diagram }, trigger);
  }

  function stageLink(row, className, ...text) {
    const chosen = firstPicture(row);
    const workshopOnly = !chosen && row.stage === 'domain' && project.workshop?.state === 'open';
    const href = workshopOnly ? stageHref(project.name, row.part, row.stage) : pictureHref(project.name, row.part, row.stage, chosen?.id);
    const link = h('a', { class: className, href, 'data-stage': row.stage, title: stageOf(row.stage).title, on: { click: (event) => {
      if (!plainClick(event)) return;
      if (workshopOnly) return;
      event.preventDefault();
      select(row, chosen?.id ?? null, event.currentTarget);
    } } }, ...text);
    if (className.startsWith('review-stage')) triggers.set(row, link);
    return link;
  }

  const boards = [...mainGroups.values()].flat().filter((row) =>
    row.diagrams.some((diagram) => reviewKind(diagram.kind) && !diagram.removed));
  const sections = [...mainGroups].map(([part, rows]) => h('section', { class: 'review-stage-section' },
    mainGroups.size > 1 ? h('h2', {}, reviewText(part, '공통 단계')) : null,
    h('div', { class: 'review-stage-grid' }, rows.map((row) => {
      const stage = stageOf(row.stage);
      const reviewable = boards.includes(row);
      const label = h('span', { class: 'review-stage-state' }, stageReviewLabel(row));
      cells.set(row, label);
      const chosen = firstPicture(row);
      return stageLink(row, `review-stage${reviewable ? ' review-stage-priority' : ''}${chosen ? '' : ' review-stage-empty'}`,
        h('span', { class: 'review-stage-title' }, h('span', { class: 'review-stage-number' }, stage.number), stage.name), label);
    }))));
  const summary = boards.length ? h('section', { class: 'review-summary', 'aria-label': '확정할 그림' },
    h('strong', {}, '확정할 그림'),
    ...boards.map((row) => {
      const label = h('span', {}, stageReviewLabel(row));
      decisions.set(row, label);
      return stageLink(row, 'review-summary-link', row.stage === 'domain' ? 'DDD 보드 ' : `${stageOf(row.stage).name} `, label);
    })) : null;
  return { project, nodes: [summary, ...sections], open: () => active !== null, showRoute, end };
}
