import { diagramApi, pictureHref, projectApi, stageHref } from './address.js';
import { reviewKind } from './confirm.js';
import { fill, h } from './dom.js';
import { firstPicture, pictureViewer, plainClick, stageReviewLabel } from './review-viewer.js';
import { reviewText } from './review-text.js';
import { stageOf } from './stages.js';

export function stageGrid(project, shell) {
  const groups = new Map();
  for (const row of project.stages) {
    if (!groups.has(row.part)) groups.set(row.part, []);
    groups.get(row.part).push({ ...row, diagrams: row.diagrams.map((diagram) => ({ ...diagram })) });
  }
  const panel = h('dialog', { class: 'stage-panel', 'aria-label': '단계 보기' });
  const cells = new Map();
  const updatedRows = new WeakMap();
  let opener = null;
  let active = null;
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
  panel.addEventListener('click', (event) => {
    if (event.target !== panel || panel.getAttribute('aria-modal') !== 'true') return;
    const box = panel.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) hide();
  });

  function hide() {
    const restore = opener;
    end();
    restore?.focus();
    if (shell.fresh('project') && shell.fresh('project') !== project) shell.redraw();
  }

  function end() {
    if (active === null) return;
    arrival += 1;
    active = null;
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
    if (trigger) opener = trigger;
    const ticket = ++arrival;
    viewer?.end();
    viewer = null;
    const stage = stageOf(row.stage);
    shell.setStageCrumb?.({ text: `${stage.number} ${stage.name}`, close: hide, project: project.title });
    if (!previouslyOpen) shell.setStagePanel?.(panel, end);
    if (!previouslyOpen) globalThis.addEventListener?.('keydown', escape);
    fill(panel, h('div', { class: 'review-panel-loading' }, h('h1', { tabindex: '-1' }, stage.name),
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
      onPick: (pick) => show(row, pick), onRefresh: () => show(row, id),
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
    row.diagrams = saved.diagrams;
    refresh(row);
  }

  const decisions = new Map();
  const mainGroups = project.parts?.length === 1 ? new Map([[project.parts[0], groups.get(project.parts[0]) ?? []]]) : groups;
  // A one-part project can still receive project-wide document tables. Keep their original part in each link.
  if (mainGroups !== groups) {
    const [part, primary] = mainGroups.entries().next().value;
    const common = groups.get('') ?? [];
    const combined = primary.map((row) => {
      const shared = common.find((each) => each.stage === row.stage && each.diagrams.length);
      if (shared && (!row.diagrams.length || reviewKind(firstPicture(shared)?.kind) && !reviewKind(firstPicture(row)?.kind))) return shared;
      return row;
    });
    mainGroups.set(part, combined);
    for (const [other, rows] of groups) {
      if (other !== part && other !== '') mainGroups.set(other, rows);
    }
  }
  function stageLink(row, className, ...text) {
    const chosen = firstPicture(row);
    const workshopOnly = !chosen && row.stage === '01-domain' && project.workshop?.state === 'open';
    const href = workshopOnly ? stageHref(project.name, row.part, row.stage) : pictureHref(project.name, row.part, row.stage, chosen?.id);
    return h('a', { class: className, href, 'data-stage': row.stage, on: { click: (event) => {
      if (!plainClick(event)) return;
      if (workshopOnly) return;
      event.preventDefault();
      show(row, chosen?.id ?? null, event.currentTarget);
    } } }, ...text);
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
      return stageLink(row, 'review-summary-link', row.stage === '01-domain' ? 'DDD 보드 ' : '목업 ', label);
    })) : null;
  return { project, nodes: [summary, ...sections], open: () => active !== null, end };
}
