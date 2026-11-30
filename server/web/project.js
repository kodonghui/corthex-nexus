// SCR-144, a project (TASK-457; SPEC-013, SPEC-035, SPEC-046, SPEC-047), the body the shell runs at /p/{project}: the
// stages grouped by part with their state and last checkpoint (API-264), the tool links with the form that links one
// (API-282) and the button that removes one (API-283), and at #data the deletion of the space with what it removes
// (API-277, API-278). The server README's "Project screen" section says what each state shows.
//
// A tool link's address goes only into an href and into text, never into markup, and opens in a new tab with
// rel="noopener noreferrer" (TASK-451). Its status shows "아직 안 읽음" until TASK-467 first reads it, and "읽음" with
// the time for a read that found no status.
//
// What the page holds between its draws is in `held`, for the page's shell and project only: the writes under way and
// what they answered, the chosen scope, and the delete panel. A draw of new data keeps it, and nothing of it outlives
// the page. The address typed into the link form is unsent text (shell.keepDraft), so it comes back after the gate;
// the name typed into the delete panel is not kept anywhere, so closing the panel or leaving the page forgets it.
//
// A button whose write runs is busy (aria-disabled), not disabled, so it keeps the focus. Each draw keeps the focus
// on the element of the same id, with the caret where it was in a field (see redraw).

import { reviewText } from './review-text.js';
import { stageGrid } from './stage-panel.js';
import { projectApi, PROJECTS_HREF, projectHref, stageHref } from './address.js';
import { newRequestKey, read, write } from './api.js';
import { fill, h, icon } from './dom.js';
import { objectParticle } from './korean.js';
import { clockOf, sentWords } from './states.js';
import { STAGES, stageOf } from './stages.js';

const TOOL_NAMES = Object.freeze({ notion: 'Notion', jira: 'Jira' });
const toolName = (tool) => (Object.hasOwn(TOOL_NAMES, tool) ? TOOL_NAMES[tool] : String(tool));
const NOT_READ = '아직 안 읽음';
const READ = '읽음';
const PC_ONLY = '도구 잇기와 링크 지우기, 공간 지우기는 PC에서 하세요.';
const DELETE = '이 프로젝트 공간 지우기';
// The counts the delete panel shows (SCR-144#delete), of the eleven API-277 gives.
const DELETES = Object.freeze([
  ['snapshots', '스냅숏'], ['diagrams', '그림'], ['comments', '댓글'], ['confirmations', '확정'], ['positions', '레이아웃'],
]);
// Failures after which the server may or may not have written: the same input goes again with the same request key.
const UNANSWERED = new Set(['timeout', 'network']);

let held = null;

function heldFor(ctx) {
  const { shell, address } = ctx;
  if (held === null || held.shell !== shell || held.project !== address.project) {
    held = {
      shell,
      project: address.project,
      ctx,
      links: null,
      panel: null,
      toggle: null,
      link: { sending: false, attempt: null, error: null, scope: 'project' },
      removals: new Map(),
      stageGrid: null,
      deletion: { open: false, round: 0, typed: '', preview: null, previewError: null, sending: false, attempt: null, error: null },
    };
    const page = held;
    shell.onLeave?.(() => page.stageGrid?.end());
  }
  held.ctx = ctx;
  return held;
}

const linkDraft = (project) => `${projectHref(project)} link`;
// The request key to send the same input with again, or null for a new one: only when no answer came.
const keyAfter = (answer, kept) => (UNANSWERED.has(answer.failure) ? kept : null);
const turn = (button, on) => (on ? button.removeAttribute('disabled') : button.setAttribute('disabled', ''));
const busy = (sending) => (sending ? 'true' : null);

// What has the focus, inside within when it is given, as a function that puts it back after a draw: on the element of
// the same id, with the caret where it was in a field, or on the element of the id instead when that one is gone or
// off or had no id, such as a notice's 다시 시도.
function focusNow(within = null) {
  const doc = globalThis.document;
  const active = doc?.activeElement ?? null;
  if (active === null || active === doc.body || (within !== null && !within.contains(active))) return () => {};
  const id = active.getAttribute?.('id') ?? null;
  const caret = id !== null && typeof active.selectionStart === 'number' ? [active.selectionStart, active.selectionEnd] : null;
  return (instead = null) => {
    const usable = (element) => element !== null && element.getAttribute('disabled') === null;
    let next = id === null ? null : doc.getElementById(id);
    if (!usable(next)) next = instead === null ? null : doc.getElementById(instead);
    if (!usable(next)) return;
    next.focus({ preventScroll: true });
    if (caret !== null && next.getAttribute('id') === id) next.setSelectionRange?.(...caret);
  };
}

// Fills container with nodes as fill does, keeping the focus (focusNow).
function redraw(container, nodes, instead = null) {
  const back = focusNow(container);
  fill(container, ...nodes);
  back(instead);
}
const refused = (found, answer) => ({ kind: found.kind === 'input' ? 'input' : 'retry', outcome: answer });

// The line under the title: the project's name, its revision and when it was last sent, as "12분 전에 보냄".
export function projectDescription({ data, shell }) {
  const { revision, pushed_at: pushedAt } = data.project;
  return [
    revision === null || revision === undefined ? null : `버전 ${revision}`,
    pushedAt ? [revision == null ? null : ' · ', shell.since(pushedAt, sentWords)] : null,
  ];
}

// SCR-144#loading: thirteen grey rows in the stage list's places, a grey link, and a grey line at #data. The link
// form is there already and keeps what is typed into it; it sends once the project is read.
export function projectSkeleton(ctx) {
  const state = heldFor(ctx);
  return [
    h('section', { class: 'group', 'aria-hidden': 'true' },
      h('div', { class: 'gh' }, h('h2', {}, '단계'), h('span', { class: 'sk line w160' })),
      h('div', { class: 'cards' }, Array.from({ length: STAGES.length }, () => h('span', { class: 'sk mid full' })))),
    h('section', { class: 'group' },
      h('div', { class: 'gh' }, h('h2', {}, '도구 링크')),
      h('div', { class: 'cards', 'aria-hidden': 'true' }, h('span', { class: 'sk row full' })),
      linkForm(state, false),
      phoneNotice()),
    h('section', { class: 'group', 'aria-hidden': 'true', 'data-pc-only': true },
      h('h2', {}, '데이터'),
      h('div', { class: 'cards' }, h('span', { class: 'sk line w240' }))),
  ];
}

// SCR-144#normal and #empty, and #delete while the panel is open.
export function projectBody(ctx) {
  const project = ctx.data.project;
  const state = heldFor(ctx);
  // The shell puts the body on the page right after this returns; the focus comes back then.
  queueMicrotask(focusNow());
  state.links = h('section', { class: 'group', 'aria-labelledby': 'links-h' });
  drawLinks(state);
  if (state.stageGrid?.project !== project && !state.stageGrid?.open()) {
    state.stageGrid = stageGrid(project, ctx.shell);
  }
  ctx.shell.setStageRoute?.(state.stageGrid.showRoute);
  return [...state.stageGrid.nodes, projectQuestions(ctx), state.links, dataSection(state)];
}

// Preserve entry points to questions and proposals while their discussion stays in the workbench.
function projectQuestions({ data, shell }) {
  const discussions = (data.todo?.entries ?? []).filter((entry) =>
    entry.project === data.project.name && ['question', 'proposal'].includes(entry.kind));
  if (!discussions.length && !shell.missed('todo')) return null;
  return h('section', { class: 'group' }, h('h2', {}, '지금 할 일'),
    shell.missed('todo') ? h('div', { role: 'status', class: 'nt warn' }, '최신 할 일을 불러오지 못했어요.',
      h('button', { type: 'button', class: 'btn tertiary', on: { click: () => shell.reload() } }, '다시 시도')) : null,
    h('div', { class: 'list' }, discussions.map((entry) => h('a', { class: 'li',
      href: stageHref(entry.project, entry.part, entry.stage, { diagram: entry.diagram, thread: entry.thread }),
    }, h('span', { class: 'grow' }, h('b', {}, entry.kind === 'question' ? '질문에 답하기' : 'AI가 제안한 내용 보기'),
      h('span', { class: 'sec' }, reviewText(entry.diagram_name, stageOf(entry.stage)?.name ?? '그림'))), icon('next', 'ic chev')))));
}

// A link to an address outside NEXUS: the address only as the href, in a new tab that cannot reach this page. An
// address that is not https, which the server never keeps, shows as text.
function outside(url, text, className = null) {
  if (typeof url !== 'string' || !url.startsWith('https://')) return h('span', { class: className }, text);
  return h('a', { class: className, href: url, target: '_blank', rel: 'noopener noreferrer' }, text);
}

function scopeName(scope) {
  if (scope === 'project') return '프로젝트';
  const stage = stageOf(scope);
  return stage === undefined ? scope : `${stage.number} ${stage.name}`;
}

// The status last read and the time it was read (SPEC-046; TASK-467 reads it). A read that found no status, such as a
// Notion page with no status property or with its status empty, shows "읽음" with its time; a link not read yet shows
// "아직 안 읽음".
function statusOf(link) {
  if (!link.status_read_at) return link.status ?? NOT_READ;
  return `${link.status ?? READ} · ${clockOf(link.status_read_at)}`;
}

// The tool links: a card each, oldest first, with 지우기 on a PC; the form; and on a phone the line that says these are
// done on a PC.
function drawLinks(state, instead = null) {
  const links = state.ctx.data.project.tool_links;
  redraw(state.links, [
    h('div', { class: 'gh' }, h('h2', { id: 'links-h' }, '도구 링크')),
    links.length === 0 ? h('p', { class: 'sec' }, '아직 이은 도구가 없어요.') : links.map((link) => linkCard(state, link)),
    linkForm(state, true),
    phoneNotice(),
  ], instead);
}

function phoneNotice() {
  return h('div', { class: 'nt info', role: 'status', 'data-phone-only': true }, h('div', { class: 'b' }, h('b', {}, PC_ONLY)));
}

function linkCard(state, link) {
  const removal = state.removals.get(link.id) ?? null;
  const title = `tl-${link.id}`;
  return h('div', { class: 'card' },
    h('div', { class: 'top' },
      h('b', { class: 'tl', id: title }, `${toolName(link.tool)} · `, outside(link.url, '도구 열기 ↗')),
      h('button', {
        type: 'button', id: `rm-${link.id}`, class: 'btn ghost sm', 'data-pc-only': true, 'aria-describedby': title,
        'aria-disabled': busy(removal?.sending === true), on: { click: () => removeLink(state, link) },
      }, '지우기')),
    h('span', { class: 'small' }, `${scopeName(link.scope)} · ${statusOf(link)}`),
    removal?.error ? refusal(state, removal.error, () => removeLink(state, link)) : null);
}

// What a write answered that the page shows where it was sent: an input error's message, or a failure's notice with
// 다시 시도 and the request's traceId.
function refusal(state, { kind, outcome }, retry) {
  if (kind === 'input') return h('p', { class: 'err-text', role: 'alert' }, state.ctx.shell.message(outcome.code));
  return h('div', { class: 'cards' }, state.ctx.shell.errorNotice(outcome, retry));
}

// The form that links a Notion page or a Jira project to the project or a stage (SPEC-046). A refused address keeps
// its text, with the registry's message under it.
function linkForm(state, ready) {
  const { shell, address } = state.ctx;
  const link = state.link;
  const input = link.error?.kind === 'input' ? link.error : null;
  const field = h('input', {
    id: 'ln', class: input ? 'field bad' : 'field', type: 'url', placeholder: 'https://', autocomplete: 'off',
    spellcheck: 'false', 'aria-invalid': input ? 'true' : null, 'aria-describedby': input ? 'ln-err' : null,
    on: { input: () => shell.keepDraft(linkDraft(address.project), field.value ?? '') },
  });
  field.value = shell.draftOf(linkDraft(address.project));
  const select = h('select', { id: 'lt', class: 'field', on: { change: () => { link.scope = select.value || 'project'; } } },
    h('option', { value: 'project' }, '프로젝트 전체'),
    STAGES.map((stage) => h('option', { value: stage.id }, `${stage.number} ${stage.name}`)));
  select.value = link.scope;
  const button = h('button', {
    type: 'button', id: 'ln-go', class: 'btn primary', disabled: !ready, 'aria-disabled': busy(link.sending),
    on: { click: () => addLink(state, field, select) },
  }, '잇기');
  return h('div', { class: 'linking', 'data-pc-only': true },
    h('div', { class: 'form' },
      h('div', {},
        h('label', { class: 'l', for: 'ln' }, 'Notion 페이지나 Jira 프로젝트 주소'),
        field,
        input ? h('p', { class: 'err-text', id: 'ln-err' }, shell.message(input.outcome.code)) : null),
      h('div', { class: 'scope' }, h('label', { class: 'l', for: 'lt' }, '어디에'), select),
      button),
    link.error?.kind === 'retry' ? refusal(state, link.error, () => addLink(state, field, select)) : null);
}

// API-282. The same link again answers 200 with the link kept, so a link added twice is one link.
async function addLink(state, field, select) {
  const link = state.link;
  if (link.sending) return;
  const { shell, address } = state.ctx;
  const sent = { scope: select.value || 'project', url: field.value ?? '' };
  if (link.attempt === null || link.attempt.scope !== sent.scope || link.attempt.url !== sent.url) {
    link.attempt = { ...sent, key: newRequestKey() };
  }
  // What the last attempt answered goes while this one runs.
  link.sending = true;
  link.error = null;
  drawLinks(state, 'ln-go');
  const answer = await write('POST', `${projectApi(address.project)}/tool-links`, sent, link.attempt.key);
  link.sending = false;
  link.attempt = keyAfter(answer, link.attempt);
  const found = shell.outcome(answer);
  if (found === null || state !== held) return;
  if (found.state === 'normal') {
    shell.keepDraft(linkDraft(address.project), '');
    drawLinks(state);
    shell.reload();
    return;
  }
  link.error = refused(found, answer);
  drawLinks(state);
  if (link.error.kind === 'input') state.links.querySelector('input')?.focus();
}

// API-283. A link already gone (404 tool_link_not_found) is the normal state: the list read again leaves it out.
async function removeLink(state, link) {
  const removal = state.removals.get(link.id) ?? { sending: false, key: null, error: null };
  if (removal.sending) return;
  const { shell, address } = state.ctx;
  removal.key ??= newRequestKey();
  removal.sending = true;
  removal.error = null;
  state.removals.set(link.id, removal);
  drawLinks(state, `rm-${link.id}`);
  const answer = await write('DELETE', `${projectApi(address.project)}/tool-links/${encodeURIComponent(link.id)}`, null, removal.key);
  removal.key = keyAfter(answer, removal.key);
  const found = shell.outcome(answer);
  if (found === null || state !== held) return;
  if (found.state === 'normal') {
    // The button stays busy until the list read again leaves the link out; a read that fails shows it again.
    state.removals.delete(link.id);
    shell.reload();
    return;
  }
  removal.sending = false;
  removal.error = refused(found, answer);
  drawLinks(state, `rm-${link.id}`);
}

// #data: the button that opens and closes the delete panel (SCR-144#delete), and the panel. On a phone neither shows.
function dataSection(state) {
  const deletion = state.deletion;
  state.toggle = h('button', {
    type: 'button', id: 'dn-open', class: 'btn ghost start',
    on: { click: () => (deletion.open ? closeDeletion(state) : openDeletion(state)) },
  }, DELETE);
  state.panel = h('div', { class: 'cards' });
  drawPanel(state);
  return h('section', { class: 'group', id: 'data', 'aria-labelledby': 'data-h', 'data-pc-only': true },
    h('div', { class: 'gh' }, h('h2', { id: 'data-h' }, '데이터')),
    state.toggle,
    state.panel);
}

function drawPanel(state, instead = null) {
  const open = state.deletion.open;
  state.toggle.setAttribute('aria-expanded', String(open));
  if (open) state.toggle.setAttribute('aria-controls', 'delete-panel');
  else state.toggle.removeAttribute('aria-controls');
  state.panel.hidden = !open;
  redraw(state.panel, [open ? deletePanel(state) : null], instead);
}

// Opening reads API-277 again, with grey counts until it answers.
async function openDeletion(state) {
  const deletion = state.deletion;
  const round = deletion.round + 1;
  Object.assign(deletion, { open: true, round, preview: null, previewError: null, error: null });
  drawPanel(state);
  const { shell, address } = state.ctx;
  const answer = await read(`${projectApi(address.project)}/removal`);
  if (state !== held || deletion.round !== round || !deletion.open) return;
  const found = shell.outcome(answer);
  if (found === null) return;
  if (found.state === 'normal') deletion.preview = answer.body;
  else deletion.previewError = answer;
  drawPanel(state);
}

// Closing forgets the typed name and what the panel showed.
function closeDeletion(state) {
  const deletion = state.deletion;
  Object.assign(deletion, { open: false, round: deletion.round + 1, typed: '', preview: null, previewError: null, error: null, attempt: null });
  drawPanel(state);
}

function deletePanel(state) {
  const { shell, address } = state.ctx;
  const deletion = state.deletion;
  const name = address.project;
  const input = deletion.error?.kind === 'input' ? deletion.error : null;
  // What goes shows before the owner confirms (SPEC-013): the button waits for the counts and the exact name.
  const ready = () => deletion.preview !== null && deletion.typed === name;
  const field = h('input', {
    id: 'dn', class: input ? 'field bad' : 'field', autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off',
    'aria-invalid': input ? 'true' : null, 'aria-describedby': input ? 'dn-err' : null,
    on: {
      input: () => {
        deletion.typed = field.value ?? '';
        turn(button, ready());
      },
    },
  });
  field.value = deletion.typed;
  const button = h('button', {
    type: 'button', id: 'dn-go', class: 'btn danger', disabled: !ready(), 'aria-disabled': busy(deletion.sending),
    on: { click: () => deleteSpace(state) },
  }, '공간 지우기');
  let counts;
  if (deletion.previewError !== null) {
    counts = h('div', { class: 'cards' }, shell.errorNotice(deletion.previewError, () => openDeletion(state)));
  } else {
    counts = h('ul', { class: 'chg', 'aria-busy': deletion.preview === null ? 'true' : null }, DELETES.map(([key, label]) => h('li', {},
      h('span', { class: 'grow' }, label),
      deletion.preview === null
        ? h('span', { class: 'sk line w40', 'aria-hidden': 'true' })
        : h('b', {}, `${deletion.preview.deletes?.[key] ?? 0}개`))));
  }
  return h('section', { class: 'panel', id: 'delete-panel', 'aria-labelledby': 'dh' },
    h('h2', { id: 'dh' }, DELETE),
    h('p', {}, '지우면 NEXUS에서 아래 것이 모두 사라지고 되돌릴 수 없어요. Git 저장소의 문서는 그대로예요.'),
    counts,
    h('div', { class: 'form' },
      h('div', {},
        h('label', { class: 'l', for: 'dn' }, '지우려면 프로젝트 이름 ', h('span', { class: 'mono' }, name), `${objectParticle(name)} 적으세요`),
        field,
        input ? h('p', { class: 'err-text', id: 'dn-err' }, shell.message(input.outcome.code)) : null),
      button),
    deletion.error?.kind === 'retry' ? refusal(state, deletion.error, () => deleteSpace(state)) : null);
}

// API-278, once the counts came and the typed name is the project's (SPEC-013). The button is busy while it runs, and
// what the last attempt answered goes; once the space is removed, the projects list opens, where TASK-456's SCR-143
// says so once.
async function deleteSpace(state) {
  const deletion = state.deletion;
  const { shell, address } = state.ctx;
  const name = deletion.typed;
  if (deletion.sending || deletion.preview === null || name !== address.project) return;
  if (deletion.attempt === null || deletion.attempt.name !== name) deletion.attempt = { name, key: newRequestKey() };
  deletion.sending = true;
  deletion.error = null;
  drawPanel(state, 'dn-go');
  const answer = await write('POST', `${projectApi(address.project)}/removal`, { name }, deletion.attempt.key);
  deletion.attempt = keyAfter(answer, deletion.attempt);
  const found = shell.outcome(answer);
  if (found === null || state !== held) return;
  if (found.state === 'normal') {
    globalThis.location.assign(`${PROJECTS_HREF}?deleted=${encodeURIComponent(address.project)}`);
    return;
  }
  deletion.sending = false;
  deletion.error = refused(found, answer);
  drawPanel(state, 'dn-go');
  if (deletion.error.kind === 'input') state.panel.querySelector('input')?.focus();
}
