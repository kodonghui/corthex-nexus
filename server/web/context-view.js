// Two reading views of the same DDD drawing. Cards use element keys, not copies of review targets.
import { domainFragment } from './address.js';
import { h } from './dom.js';
import { contextNamesOf, reviewContextText, reviewText } from './review-text.js';
import { aiBadge, ghostCap, markChips, nameWith, overClasses } from './overlays.js';

const UNWRITTEN = '미작성';
const OLD = '이 자료에는 없어요 (hub를 올리면 보여요)';
const TYPES = new Map([['core', 0], ['핵심', 0], ['supporting', 1], ['지원', 1], ['generic', 2], ['일반', 2]]);
const TYPE_NAMES = ['핵심', '지원', '일반', '종류 미작성'];
const LABELS = ['애그리거트', '리드 모델', '누가 또는 어떤 정책이', '커맨드', '이벤트', '그다음 (정책)'];
const list = (value) => Array.isArray(value) ? value : [];
const text = (value, fallback = UNWRITTEN) => typeof value === 'string' && value.trim() ? value : fallback;
const norm = (value) => text(value, '').normalize('NFC').replace(/\s+/g, '').toUpperCase().toLowerCase();
const rank = (context) => TYPES.get(text(context.detail?.type, '').trim().toLowerCase()) ?? 3;
const shortTerm = (term) => norm(term.replace(/\s*\([^()]*\)\s*$/, ''));

export function initialDomainView(address = domainFragment(globalThis.location?.hash ?? '')) {
  return address.domainView ?? 'contexts';
}

export function setDomainFragment(view, item = null) {
  // A view switch changes neither diagram nor workshop. Replace the current history entry so it is shareable.
  const fragment = item ? `#item=${encodeURIComponent(item)}` : view === 'flow' ? '#view=flow' : '#view=contexts';
  globalThis.history?.replaceState(globalThis.history.state, '', globalThis.location.pathname + globalThis.location.search + fragment);
}

export function domainTabs(view, choose, step = null) {
  const names = [['contexts', '컨텍스트별'], ['flow', '흐름 보드']];
  return h('div', { class: 'domain-switch' },
    h('div', { role: 'tablist', class: 'domain-tabs', 'aria-label': 'DDD 보드 보기' },
      names.map(([key, name]) => h('button', {
        type: 'button', role: 'tab', id: 'domain-tab-' + key, 'aria-controls': 'domain-panel-' + key, 'data-domain-tab': key, 'aria-selected': String(key === view), tabindex: key === view ? 0 : -1,
        on: { click: () => choose(key), keydown: (event) => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();
          choose(event.key === 'Home' ? 'contexts' : event.key === 'End' ? 'flow' : key === 'contexts' ? 'flow' : 'contexts');
        } },
      }, name))),
    h('p', {}, view === 'contexts' ? '컨텍스트별 · Step 7-b–9' : '흐름 보드 · Step 1-b–7 시간 순서, Step 8 컨텍스트 맵'),
    view === 'contexts' && step === '8' ? h('p', {}, 'Step 8 · 정책, 리드 모델, 들어옴과 나감을 확인하세요.') : null,
    view === 'contexts' && step === '7-b' ? h('p', {}, 'Step 7-b · 카드마다 컨텍스트 경계와 책임을 확인하세요.') : null,
    view === 'flow' && step ? h('p', { role: 'status' }, `Step ${step} · 단계별 보기는 준비 중이에요. 전체 흐름을 보여 드려요.`) : null);
}

// Older drawings contain one aggregate per command and have no row-key list. The original file/line is a row key.
// Keep their selectable elements; hide only duplicate aggregate stickies in the cards.
function rowsOf(context, children, byKey) {
  if (Array.isArray(context.detail?.rows)) {
    const rows = context.detail.rows.map((keys) => list(keys).map((key) => byKey.get(key)).filter(Boolean));
    const used = new Set(rows.flat().map((element) => element.key));
    // Declared aggregates may have no command row yet. Render their actual aggregate and empty cells.
    return [...rows, ...children.filter((element) => element.kind === 'aggregate' && !used.has(element.key)).map((element) => [element])];
  }
  const rows = new Map();
  for (const element of children) {
    if (!['command', 'read_model', 'aggregate', 'event', 'policy'].includes(element.kind)) continue;
    const row = element.detail?.where ?? element.key.split(/\/(?:read_model|aggregate|event|policy):/)[0];
    if (!rows.has(row)) rows.set(row, []);
    rows.get(row).push(element);
  }
  return [...rows.values()];
}

// Each command row belongs to one group. Rows sharing an aggregate (including multi-aggregate rows) merge into
// the same group; preserve first occurrence order and all row order within each group.
export function aggregateGroups(rows) {
  const groups = [];
  for (const [index, row] of rows.entries()) {
    const aggregates = row.filter((element) => element.kind === 'aggregate');
    const names = new Set(aggregates.map((element) => norm(element.name)));
    const matches = groups.filter((group) => names.size ? [...names].some((name) => group.names.has(name)) : group.names.size === 0);
    const group = matches[0] ?? { names: new Set(), aggregates: new Map(), rows: [] };
    if (!matches.length) groups.push(group);
    for (const other of matches.slice(1)) {
      for (const [name, element] of other.aggregates) if (!group.aggregates.has(name)) group.aggregates.set(name, element);
      for (const name of other.names) group.names.add(name);
      group.rows.push(...other.rows);
      groups.splice(groups.indexOf(other), 1);
    }
    for (const element of aggregates) {
      const name = norm(element.name);
      group.names.add(name);
      if (!group.aggregates.has(name)) group.aggregates.set(name, element);
    }
    group.rows.push({ index, row });
  }
  for (const group of groups) group.rows.sort((a, b) => a.index - b.index);
  return groups;
}

export function contextView(view) {
  const elements = view.diagram.elements ?? [];
  const byKey = new Map(elements.map((element) => [element.key, element]));
  const contexts = elements.filter((element) => element.kind === 'context').sort((a, b) => rank(a) - rank(b));
  const cardName = (context) => {
    const name = text(context.name);
    return context.trace_id && name.startsWith(context.trace_id + ' ') ? name.slice(context.trace_id.length).trimStart() : name;
  };
  const contextNames = new Map(contexts.filter((context) => context.trace_id).map((context) => [context.trace_id, cardName(context)]));
  const reviewNames = contextNamesOf(elements);
  const named = (value, fallback = UNWRITTEN) => {
    // Reuse the review's CTX reference resolver: keep unknown IDs and remove unrelated tracking
    // references without swallowing the separators in the domain statement.
    const name = text(value, fallback).replace(/(?<![A-Za-z0-9-])[A-Z][A-Z0-9]*-\d{1,6}(?![A-Za-z0-9-])/g,
      (id) => view.readOnly && /^CTX-/u.test(id) ? id : contextNames.get(id) ?? id);
    return view.readOnly ? reviewContextText(name, reviewNames, fallback) : name;
  };
  const children = new Map();
  const hotspots = elements.filter((element) => element.kind === 'hotspot');
  const dependencies = elements.filter((element) => element.kind === 'dependency');
  const glossary = new Map();
  for (const context of contexts) for (const term of list(context.detail?.glossary)) {
    if (typeof term.term !== 'string') continue;
    const key = shortTerm(term.term);
    if (!glossary.has(key)) glossary.set(key, new Set());
    glossary.get(key).add(context.key);
  }
  for (const element of elements) {
    if (!children.has(element.parent)) children.set(element.parent, []);
    children.get(element.parent).push(element);
  }
  const hotspotsOf = (context) => hotspots.filter((element) => element.parent === context.key || context.trace_id && list(element.detail?.contexts).includes(context.trace_id));
  view.cardNodes = new Map();
  const flowPositions = new Map();
  for (const element of elements) {
    const lane = byKey.get(element.parent);
    if (element.kind !== 'event' || lane?.kind !== 'lane') continue;
    const key = norm(element.name);
    if (!flowPositions.has(key)) flowPositions.set(key, []);
    const alternatives = (children.get(lane.key) ?? []).filter((other) => other !== element && other.kind === 'event' && other.detail?.place === element.detail?.place).map((other) => other.name);
    flowPositions.get(key).push({ lane: lane.name, place: element.detail?.place, alternatives });
  }
  const policyLabel = (name) => named(name).replace(/^when\s+(.+?)(\s*\(|,|$)/iu, '$1이면$2');
  const node = (element, kind = element.kind, extra = []) => {
    const mark = view.model.marks.get(element.key);
    // Keep the original policy wording, apart from the explicit structural English prefix.
    const label = kind === 'policy' ? policyLabel(element.name) : kind === 'context' ? (view.readOnly ? reviewText(cardName(element), UNWRITTEN) : cardName(element)) : named(element.name);
    const parts = [kind === 'policy' ? h('span', { class: 'domain-kind-label' }, '정책') : null, nameWith(label, mark), aiBadge(mark), markChips(mark),
      element.status === 'removed' ? h('span', { class: 'tag gray' }, '지움') : null,
      element.status === 'unreadable' ? h('span', {}, '읽을 수 없음', element.detail?.where ? ` · ${element.detail.where}` : '') : null,
      extra];
    const cls = ['domain-sticky', `k-${kind}`, element.status === 'answered' ? 'answered' : null, ...overClasses(mark)].filter(Boolean).join(' ');
    if (view.readOnly) return h('div', { class: cls, 'data-element': element.key }, parts);
    const button = h('button', { type: 'button', class: cls, 'data-element': element.key, 'aria-pressed': String(view.selected === element.key),
      on: {
        click: () => view.select(element.key), dblclick: () => view.dblclick?.(element),
        keydown: (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            view.select(element.key);
          } else if (event.key === 'F2') view.keydown?.(element, event);
        },
      } }, parts);
    if (!view.nodes.has(element.key)) view.nodes.set(element.key, button);
    if (!view.cardNodes.has(element.key)) view.cardNodes.set(element.key, []);
    view.cardNodes.get(element.key).push(button);
    return button;
  };
  const cell = (column, parts, span = 1) => h(column === 0 ? 'th' : 'td', { scope: column === 0 ? 'rowgroup' : null, rowspan: column === 0 ? span : null, class: `domain-cell cell-${column}`, 'data-column': LABELS[column] },
    h('span', { class: 'domain-cell-label' }, LABELS[column]), parts);
  const placeholder = (value = UNWRITTEN) => h('span', { class: 'domain-muted' }, value);
  const source = (value) => value ? h('span', { class: 'domain-muted' }, value) : null;
  const eventNode = (event) => node(event, 'event', (Array.isArray(event.detail?.places) ? event.detail.places : flowPositions.get(norm(event.name)) ?? []).map((at) =>
    h('span', { class: 'domain-flow-position' }, `흐름: ${named(at.lane)} ${at.place}번째`, list(at.alternatives).length ? ` · ${at.alternatives.map((name) => named(name)).join(', ')}와 대안` : '')));
  const rowOf = (row, aggregate = null) => {
    const command = row.find((element) => element.kind === 'command');
    const models = row.filter((element) => element.kind === 'read_model');
    const policies = row.filter((element) => element.kind === 'policy');
    const events = row.filter((element) => element.kind === 'event');
    const detail = command?.detail ?? {};
    const openModel = ['없음', 'none'].includes(norm(detail.read_model)) ? named(detail.read_model) : UNWRITTEN;
    const next = [...new Map(events.flatMap((event) => list(event.detail?.next)).map((entry) => [entry.policy, entry])).values()];
    return h('tr', { class: 'domain-row' }, aggregate,
      cell(1, detail.read_model_state === 'not_needed' ? placeholder(named(detail.read_model, '필요 없음')) : models.length ? models.map((model) => node(model)) : placeholder(detail.read_model_state === 'open' ? openModel : named(detail.read_model))),
      cell(2, [detail.actor ? h('div', { class: 'domain-actor' }, named(detail.actor)) : null,
        policies.map((policy) => node(policy, 'policy', policy.detail?.unmatched ? h('span', { class: 'domain-muted' }, '트리거 이벤트 이름이 문서에 없어요.') : null)),
        !detail.actor && !policies.length ? placeholder(named(detail.given_by)) : null]),
      cell(3, command ? node(command) : placeholder()),
      cell(4, events.length ? h('div', { class: `domain-outcomes ${events.length > 1 ? detail.outcome ?? '' : ''}` }, events.length > 1 && detail.outcome === 'together' ? h('strong', {}, '한 번에') : null,
        events.map((event, index) => [index > 0 && detail.outcome === 'one_of' ? h('span', { class: 'domain-or' }, '또는') : null, eventNode(event)])) : placeholder()),
      cell(5, next.map((entry) => {
        const policy = byKey.get(entry.policy);
        const target = byKey.get(entry.command);
        const context = byKey.get(entry.context);
        return policy ? node(policy, 'policy', [target ? h('span', {}, `→ ${named(target.name)}`) : null,
          context && context.key !== command?.parent ? h('span', {}, `다른 컨텍스트: ${named(context.name)}`) : null]) : null;
      })));
  };
  const groupOf = (group) => {
    const aggregate = cell(0, group.aggregates.size ? [...group.aggregates.values()].map((aggregate) => h('div', { class: 'domain-aggregate' },
      node(aggregate),
      view.readOnly ? null : [...new Map(group.rows.flatMap(({ row }) => row.filter((element) => element.kind === 'aggregate' && norm(element.name) === norm(aggregate.name) && element.key !== aggregate.key)).map((element) => [element.key, element])).values()]
        .filter((element) => (view.diagram.threads ?? []).some((thread) => thread.element === element.key && thread.state === 'open'))
        .map((element) => h('button', { type: 'button', class: 'domain-flow-link', on: { click: () => view.select(element.key) } }, '이전 스티커 댓글 보기')),
      h('p', {}, '정의: ', aggregate.detail?.definition === undefined ? OLD : named(aggregate.detail.definition)),
      h('p', { class: 'domain-muted' }, '규칙'),
      Array.isArray(aggregate.detail?.rules)
        ? aggregate.detail.rules.length ? h('ul', {}, aggregate.detail.rules.map((rule) => h('li', {}, named(rule.text), rule.source ? source(` (${named(rule.source)})`) : null))) : placeholder()
        : placeholder(OLD))) : placeholder(), group.rows.length);
    return h('tbody', { class: 'domain-group' }, group.rows.map(({ row }, index) => rowOf(row, index === 0 ? aggregate : null)));
  };
  const relations = (context, member) => {
    const found = dependencies.filter((edge) => edge.detail?.[member] === context.key);
    return found.length ? h('ul', {}, found.map((edge) => {
      const other = byKey.get(edge.detail[member === 'from' ? 'to' : 'from']);
      const candidate = edge.detail.kind === 'candidate';
      const label = candidate ? '후보, 종류 미정' : edge.detail.kind === 'call' ? '호출' : edge.detail.kind === 'event' ? '이벤트' : '종류 미작성';
      return h('li', { class: candidate ? 'domain-candidate' : 'domain-relation' }, `${named(other?.name)} · ${label}`,
        candidate ? list(edge.detail.policies).map((entry) => {
          const policy = byKey.get(entry.policy), command = byKey.get(entry.command);
          return policy ? h('span', {}, `정책: ${policyLabel(policy.name)}${command ? ' → ' + named(command.name) : ''}`) : null;
        }) : [h('span', {}, `패턴: ${named(edge.detail.pattern)}`), h('span', {}, `오가는 데이터: ${named(edge.detail.data)}`),
          edge.name ? h('span', {}, '연결 이유: ', node(edge, 'dependency')) : null]);
    })) : placeholder('의존 관계 표 미작성');
  };
  const card = (context) => {
    const own = children.get(context.key) ?? [];
    const rows = rowsOf(context, own, byKey);
    const questions = hotspotsOf(context);
    const same = list(context.detail?.glossary).filter((term) => typeof term.term === 'string' && glossary.get(shortTerm(term.term))?.size > 1);
    return h('article', { class: 'domain-card', id: context.trace_id ?? undefined, 'data-context-key': context.key },
      h('header', { class: 'domain-card-head' }, h('div', { class: 'domain-card-title' },
        h('h2', {}, node(context)), h('span', { class: 'domain-type' }, TYPE_NAMES[rank(context)]), context.trace_id ? h('span', { class: 'domain-id' }, context.trace_id) : null),
        h('p', { class: 'domain-purpose' }, named(context.detail?.purpose)),
        view.showFlow ? h('button', { type: 'button', class: 'domain-flow-link', on: { click: () => view.showFlow(context.key) } }, '흐름 보드에서 이 컨텍스트 보기') : null,
        h('div', { class: 'domain-metadata' },
          h('section', {}, h('h3', {}, '외부 시스템'), h('p', {}, named(context.detail?.external))),
          h('section', {}, h('h3', {}, '같은 말, 이 안의 뜻'), context.detail?.glossary === undefined ? placeholder(OLD) : same.length ? h('ul', {}, same.map((term) => h('li', {}, named(term.term), ': ', named(term.definition)))) : placeholder('없음 (용어집 기준)')),
          h('section', {}, h('h3', {}, '들어옴'), relations(context, 'to')),
          h('section', {}, h('h3', {}, '나감'), relations(context, 'from')))),
      rows.length ? h('table', { class: 'domain-table', 'aria-label': `${named(context.name)} 커맨드 표` },
        h('colgroup', {}, LABELS.map(() => h('col', {}))),
        h('thead', {}, h('tr', { class: 'domain-columns' }, LABELS.map((label) => h('th', { scope: 'col' }, label)))),
        aggregateGroups(rows).map(groupOf)) : h('p', { class: 'domain-empty' }, '커맨드 표 미작성'),
      h('section', { class: 'domain-questions' }, h('h3', {}, '핫스팟 · 확인할 질문'),
        questions.length ? questions.map((question) => node(question, 'hotspot', [
          h('strong', {}, question.status === 'answered' ? '✓ 답한 질문' : '열린 질문'),
          question.status === 'answered' ? h('span', {}, named(question.detail?.answer)) : null,
          list(question.detail?.contexts).filter((id) => contextNames.has(id)).length > 1 ? h('span', {}, '다른 컨텍스트에도 있어요') : null,
          source(question.detail?.where ? named(question.detail.where, '') : ''),
        ])) : placeholder('기록된 질문 없음')));
  };
  const status = contexts.find((context) => context.detail?.document_status)?.detail.document_status;
  const section = h('section', { id: 'domain-panel-contexts', class: 'domain-contexts', role: 'tabpanel', 'aria-labelledby': 'domain-tab-contexts' },
    status ? h('p', { class: 'domain-status' }, h('strong', {}, '문서 상태: '), named(status)) : null,
    h('p', { class: 'domain-read-help' }, '한 줄씩 읽으세요. 누가 어떤 정보를 보고 커맨드(하려는 일)를 내리면 이벤트(일어난 일)가 생기고, 그다음 정책(이어 할 일)이 무엇인지 보여 드려요.'),
    h('nav', { class: 'domain-index', 'aria-label': '컨텍스트 목록' }, contexts.map((context) =>
      h('button', { type: 'button', on: { click: () => {
        if (context.trace_id) setDomainFragment('contexts', context.trace_id);
        scrollToContext(section, context.key);
      } } }, `${TYPE_NAMES[rank(context)]} · ${named(context.name)} · 열린 질문 ${hotspotsOf(context).filter((question) => question.status !== 'answered').length}개`))),
    contexts.map(card),
    view.model.ghosts.length || view.model.links.length ? h('section', { class: 'domain-status' },
      h('h3', {}, 'AI 제안과 반영 대기 변경'),
      view.model.ghosts.map((ghost) => h('div', { class: `domain-sticky ghost ${ghost.waiting ? 'waiting' : 'ov-prop'}` }, h('span', { class: 'cap' }, ghostCap(ghost)), h('b', {}, named(ghost.name)))),
      view.model.links.map((link) => h('p', { class: 'domain-overlay-link' }, `${named(byKey.get(link.from)?.name ?? view.model.ghosts.find((ghost) => ghost.key === link.from)?.name)} → ${named(byKey.get(link.to)?.name ?? view.model.ghosts.find((ghost) => ghost.key === link.to)?.name)}`))) : null,
    !contexts.length ? h('p', { class: 'domain-empty' }, '아직 작성된 컨텍스트가 없어요.') : null);
  view.box = section;
  return section;
}

export function scrollToContext(root, key) {
  const card = [...root.querySelectorAll('[data-context-key]')].find((item) => item.dataset.contextKey === key || item.id === key);
  card?.scrollIntoView({ block: 'start' });
  card?.querySelector('button')?.focus({ preventScroll: true });
}
