// The stage-01 picture of a proposal's Markdown (TASK-470; SPEC-003, SPEC-018): NEXUS reads source_text as the pinned
// hub reads a domain document, so that the DDD board drawer (ddd-board.js) draws a proposal's domain as it draws the
// hub's picture of the project's. It is a port of domain.py, supporting both the pinned reader and the agreed optional
// context-card fields; context-view-picture.json records the new reader's source hash and synthetic output, with
// picture-text.js's helpers (hub.py's plain, norm, one_line, cells and IdFormat). server/test/ddd-board-picture.json
// holds the hub's picture of docs/01-domain, and server/test/picture-cases.json its pictures of the cases this
// repository's document does not show; test/picture-readers.test.js reads both here.
//
// readDomainPicture(documents, { ids, part }) takes [file, text] pairs and returns { picture, checks }:
// - picture is the hub's format 1, { format: 1, contexts, aggregates, read_models, dependencies, hotspots, timeline? },
//   as ddd-board.js reads it, or null when no document has a context heading, as the hub sends none;
// - checks are the hub's checks of the reading: picture-partial, { rule, level, message, by, stage, part? }, for what it
//   leaves out, which drawing.js's pictureWarnings turns into the drawer's warnings, and board-term-missing, with its
//   refs and args, for an aggregate or read model with no glossary term or several.
// - ids is picture-text.js's idFormat.
//
// It reads what the hub reads, each document on its own: a heading that starts with a CTX ID opens that context, and a
// heading at its level or above closes it; Purpose: and External systems: lines under it; and the tables by their
// headers, in English or Korean: the context map (context, type, aggregates), the command tables (given by, read model,
// command, aggregate, events) under their context, read models (read model, shows), dependencies (from, to, kind, why,
// data), hotspots (hotspot, context, state, answer), the event timeline (lane, events) and the glossary (ID, term,
// status). Struck-out text and fenced code are passed over. Each document's contexts, glossary and removed IDs are its
// own, so a document reads the same beside any other; rule labels and board checks are resolved across the whole picture, then its limits apply.
//
// Python's regular expressions that would take time that grows with the square of a long run of white space, the
// splits of a cell at commas, <br>, arrows and "or", are written out as scans with the same result. A hotspot's number
// is read from any decimal digits, as Python's \d and int() read them; one too large for JavaScript to hold exactly is
// past any number the drawer takes, as the hub's is.
//
// Nothing here logs; the text is read and never kept (rule 5).

import { casefold, idFormat, isRemovedStatus, isSpace, lstrip, norm, oneLine, plain, SPACE, splitLines, strip, WORD } from './picture-text.js';

const STAGE = '01-domain';

// The hub's HEADERS: each key a table's column may stand for, and the header names it takes, normalized.
const HEADERS = Object.freeze([
  ['context', ['context', '컨텍스트']], ['type', ['type', '종류']], ['aggregates', ['aggregates', '애그리거트']],
  ['given_by', ['given by', '주는 쪽']], ['read_model', ['read model', '읽기 모델', '리드 모델']], ['command', ['command', '명령', '커맨드']],
  ['aggregate', ['aggregate', '애그리거트']], ['events', ['events', '사건', '이벤트']], ['shows', ['shows', '보여 주는 것']],
  ['from', ['from', '어디서']], ['to', ['to', '어디로']], ['kind', ['kind', '종류']], ['why', ['why', '까닭']],
  ['data', ['data', '오가는 것', '데이터']], ['pattern', ['pattern', '패턴']], ['hotspot', ['hotspot', '핫스팟']], ['state', ['state', '상태']],
  ['answer', ['answer or next step', '답이나 다음 할 일']], ['id', ['id']], ['term', ['term', '용어']],
  ['status', ['status', '상태']], ['definition', ['definition', '정의']], ['lane', ['lane', '흐름']],
]);
// The hub's EMPTY values, normalized.
const NEW_ALIASES = new Set(['리드 모델', '커맨드', '이벤트', '데이터']);
const NEW_HEADERS = new Set(['pattern', 'definition']);
const EMPTY = new Set(['', '-', 'none', 'null', 'n a', 'na', 'tbd', '없음', '비어 있음', '미정']);
// The hub's picture limits, in its order, and a context's rows.
const LIMITS = Object.freeze([['contexts', 200], ['aggregates', 500], ['read_models', 500], ['dependencies', 500], ['hotspots', 500], ['timeline', 50], ['glossary', 500]]);
const MAX_ROWS = 200;

const STRUCK = /~~[^~\n]+~~/gu;
const FENCE = new RegExp(`^[${SPACE}]*(?:\`{3,}|~{3,})`, 'u');
const DIVIDER = /^:?-{3,}:?$/u;
const CELL_SPLIT = /(?<!\\)\|/u;
const HEADING = new RegExp(`^(#{1,6})[${SPACE}]+(.+)`, 'u');
const PURPOSE = new RegExp(`^[${SPACE}]*(?:Purpose|목적)[${SPACE}]*:[${SPACE}]*(.*)`, 'iu');
const LEGACY_EXTERNAL = new RegExp(`^[${SPACE}]*[-*][${SPACE}]*(?:External systems|바깥 시스템)[${SPACE}]*:[${SPACE}]*(.*)`, 'iu');
const EXTERNAL = new RegExp(`^[${SPACE}]*[-*][${SPACE}]*(?:External systems|바깥 시스템|외부 시스템)[${SPACE}]*:[${SPACE}]*(.*)`, 'iu');
// Python's re.IGNORECASE also takes İ and ı for i, which JavaScript's does not; \b is between a word character and
// another, as Python's \w takes them.
const POLICY = new RegExp(`(?:(?<![${WORD}])Pol[iİı]cy[${SPACE}]*:|정책[${SPACE}]*:)`, 'iu');
const OR_LEAD = new RegExp(`^(?:or|또는)[${SPACE}]+`, 'iu');
const NOT_NEEDED = new Set(['not needed', '필요 없음']);
const STATUS = /^\s*(?:Status|상태)\s*:\s*(.*)/iu;
const RULES = /^\s*[-*]\s*(?:Aggregate rules|애그리거트 규칙)\s*:\s*(.*)/iu;
const RULE_LINE = /^(?: {2,}|\t)[-*]\s+(.+)/u;
const NUMBERED = new RegExp(`^(\\p{Nd}+)[${SPACE}]*[.)]?[${SPACE}]+`, 'u');
const EMPTY_PARENS = new RegExp(`\\([${SPACE}]*\\)`, 'gu');
const SPACES = new RegExp(`[${SPACE}]+`, 'gu');
const DIGIT = /\p{Nd}/u;

// The hub's word: a name without white space, composed and case-folded, for comparing.
const wordOf = (text) => casefold(text.normalize('NFC').replace(SPACES, ''));

// The hub's cells and is_table.
function cells(line) {
  let text = strip(line);
  if (text.startsWith('|')) text = text.slice(1);
  if (text.endsWith('|') && !text.endsWith('\\|')) text = text.slice(0, -1);
  return text.split(CELL_SPLIT).map(strip);
}
const isTable = (line) => lstrip(line).startsWith('|');

// The hub's tables: each row of each table outside fenced code, as [its line from 1, { key: cell }] by HEADERS.
function tablesOf(lines, legacy) {
  const rows = [];
  let index = 0;
  let fenced = false;
  while (index < lines.length) {
    if (FENCE.test(lines[index])) fenced = !fenced;
    if (fenced || index + 1 >= lines.length || !isTable(lines[index])) {
      index += 1;
      continue;
    }
    const divider = cells(lines[index + 1]);
    if (!divider.every((cell) => DIVIDER.test(strip(cell)))) {
      index += 1;
      continue;
    }
    const header = cells(lines[index]).map((cell) => norm(plain(cell)));
    const columns = HEADERS.filter(([key]) => !legacy || !NEW_HEADERS.has(key)).map(([key, aliases]) => [key, header.findIndex((name) => aliases.includes(name) && !(legacy && NEW_ALIASES.has(name)))]).filter(([, column]) => column !== -1);
    index += 2;
    while (index < lines.length && isTable(lines[index])) {
      const values = cells(lines[index]);
      rows.push([index + 1, Object.fromEntries(columns.map(([key, column]) => [key, column < values.length ? values[column] : '']))]);
      index += 1;
    }
  }
  return rows;
}

const has = (row, keys) => keys.every((key) => Object.hasOwn(row, key));

// Python's re.split of text by a separator whose leftmost match at or after a place the separator's finder gives as
// [start, end], or null when there is none. A finder is made for each split, since it keeps where it found each
// word last: the places it is asked from only grow, so each word is searched for across the text once, and a split
// takes time that grows with the text's length.
function splitBy(text, finder) {
  const next = finder();
  const parts = [];
  let last = 0;
  for (let found = next(text, 0); found !== null; found = next(text, found[1])) {
    parts.push(text.slice(last, found[0]));
    last = found[1];
  }
  parts.push(text.slice(last));
  return parts;
}

// The place of word in text at or after at, found again only when the place last found is before at; -1 for none.
function searcher(word) {
  let found = -2;
  return (text, at) => {
    if (found !== -1 && found < at) found = text.indexOf(word, at);
    return found;
  };
}

// The white space before a separator's core, from no earlier than from, and after it.
function spaced(text, from, start, end) {
  let first = start;
  while (first > from && isSpace(text[first - 1])) first -= 1;
  let last = end;
  while (last < text.length && isSpace(text[last])) last += 1;
  return [first, last];
}

// \s*,\s*|\s*<br\s*/?>\s*: a comma or a <br> tag, with the white space around it.
function termSeparators() {
  const commas = searcher(',');
  const tags = searcher('<br');
  return (text, from) => {
    for (let at = from; ;) {
      const comma = commas(text, at);
      const tag = tags(text, at);
      if (comma === -1 && tag === -1) return null;
      if (comma !== -1 && (tag === -1 || comma < tag)) return spaced(text, from, comma, comma + 1);
      let end = tag + 3;
      while (end < text.length && isSpace(text[end])) end += 1;
      if (text[end] === '/') end += 1;
      if (text[end] === '>') return spaced(text, from, tag, end + 1);
      at = tag + 1;
    }
  };
}

// \s*→\s*: an arrow with the white space around it.
function arrows() {
  const found = searcher('→');
  return (text, from) => {
    const arrow = found(text, from);
    return arrow === -1 ? null : spaced(text, from, arrow, arrow + 1);
  };
}

// ,?\s+(?:or|또는)\s+: "or" between white space, with a comma before it.
function ors() {
  const englishes = searcher('or');
  const koreans = searcher('또는');
  return (text, from) => {
    for (let at = from; ;) {
      const english = englishes(text, at);
      const korean = koreans(text, at);
      if (english === -1 && korean === -1) return null;
      const word = english !== -1 && (korean === -1 || english < korean) ? english : korean;
      const end = word + 2;
      if (word - 1 >= from && isSpace(text[word - 1]) && end < text.length && isSpace(text[end])) {
        let [start, last] = spaced(text, from, word, end);
        if (start > from && text[start - 1] === ',') start -= 1;
        return [start, last];
      }
      at = word + 1;
    }
  };
}

// A decimal digit's value: Unicode puts every set of decimal digits in a run of ten from 0 to 9.
function digitValue(character) {
  const code = character.codePointAt(0);
  if (code < 128) return code - 48;
  let start = code;
  while (start > 0 && DIGIT.test(String.fromCodePoint(start - 1))) start -= 1;
  return (code - start) % 10;
}

// A hotspot's number, as Python's int() reads its digits; past any safe integer, the largest number JavaScript holds.
function numberOf(digits) {
  const value = Number([...digits].map(digitValue).join(''));
  return Number.isFinite(value) ? value : Number.MAX_VALUE;
}

// The hub's optional format-1 fields. No event is inferred from policy prose or from a command.
const textTrigger = (given) => ({ kind: 'text', event: '', contexts: [], condition: '', note: given });
const refsOf = (id) => id ? [id] : [];
function triggerOf(given, traceIds) {
  const result = textTrigger(given);
  const found = /^(?:Policy|정책)\s*:\s*(.*)$/iu.exec(given);
  if (!found) return result;
  let body = found[1];
  const time = /^(?:at\s+|시간\s*:\s*)(.+)$/iu.exec(body);
  if (time) return { ...result, kind: 'time', note: time[1] };
  let contexts = [], note = '';
  const transaction = /,\s*(one transaction|한 트랜잭션)\s*$/iu.exec(body);
  if (transaction) { note = transaction[1]; body = body.slice(0, transaction.index).trimEnd(); }
  const condition = /,\s*(?:if\s+|조건\s*:\s*)(.+)$/iu.exec(body);
  let eventBody = condition ? body.slice(0, condition.index).trimEnd() : body.trim();
  const joinNotes = (first, second) => [...new Set([first, second].filter(Boolean))].join(', ');
  const preceding = /,\s*(one transaction|한 트랜잭션)\s*$/iu.exec(eventBody);
  if (preceding) { note = joinNotes(preceding[1], note); eventBody = eventBody.slice(0, preceding.index).trimEnd(); }
  const context = /\(([^()]*)\)$/u.exec(eventBody);
  if (context) {
    contexts = traceIds(context[1], 'context').slice(0, 20);
    if (contexts.length) {
      let extra = context[1];
      for (const id of contexts) extra = extra.replaceAll(id, '');
      note = joinNotes(extra.replace(/^[ ,·]+|[ ,·]+$/gu, ''), note);
      eventBody = eventBody.slice(0, context.index).trimEnd();
      result.contexts = contexts;
    }
  }
  const event = /^(?:when\s+(.+)|(.+)이면)$/iu.exec(eventBody);
  if (event) return { kind: 'event', event: plain(event[1] ?? event[2], 120), contexts,
    condition: condition ? plain(condition[1], 300) : '', note: plain(note, 300) };
  return result;
}

function outcomeOf(value) {
  const cells = value.split(',').map(strip).filter((cell) => plain(cell));
  if (cells.length < 2) return null;
  const alternatives = cells.map((cell) => OR_LEAD.test(cell));
  if (!alternatives.some(Boolean)) return 'together';
  if (!alternatives[0] && alternatives.slice(1).every(Boolean)) return 'one_of';
  return 'mixed';
}

const regexEscape = (text) => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
const longestFirst = (a, b) => [...b].length - [...a].length;
function aggregateRules(records, names, warn) {
  if (!records.length) return [];
  const pattern = names.length ? new RegExp(`(?:^|(?<=[.;])\\s+)(${[...names].sort(longestFirst).map(regexEscape).join('|')})\\s*:\\s*`, 'giu') : null;
  const rules = [];
  for (const [raw, where, inline] of records) {
    const text = plain(raw, 1_000_000);
    const starts = pattern ? [...text.matchAll(pattern)].filter((match) => match.index === 0 ||
      inline && !/\b(?:[A-Za-z]\.){2,}$|\b(?:etc|vs|Mr|Mrs|Dr)\.$/iu.test(text.slice(Math.max(0, match.index - 16), match.index))) : [];
    if (text && (!starts.length || text.slice(0, starts[0].index).trim())) warn('picture-partial', where, 'aggregate rule does not start with a known aggregate name');
    for (const [index, match] of starts.entries()) {
      const aggregate = names.find((name) => wordOf(name) === wordOf(match[1])) ?? match[1];
      const value = text.slice(match.index + match[0].length, starts[index + 1]?.index ?? text.length).trim();
      let end = 0;
      // Leading whitespace has no effect on the trimmed text, so start the scan at the literal parenthesis.
      for (const source of value.matchAll(/\(([^()]*)\)(?:\.?\s*(\[(?:sure|inferred|guess|확실|추론|추측)\]))?(?:[.;](?=\s|$)|$)/giu)) {
        let clean = value.slice(end, source.index).trim();
        if (source[2]) clean += ' ' + source[2];
        if (oneLine(clean)) rules.push({ aggregate, text: oneLine(clean, 300), source: oneLine(source[1], 300), where });
        end = source.index + source[0].length;
      }
      if (oneLine(value.slice(end))) rules.push({ aggregate, text: oneLine(value.slice(end), 300), source: '', where });
    }
  }
  return rules;
}

function setFor(map, key) {
  if (!map.has(key)) map.set(key, new Set());
  return map.get(key);
}

// Check the whole picture, not just the document that names a source context.
function boardChecks(picture, warn) {
  const events = new Map(), knownRules = new Map(), aggregates = new Map(), unknownRules = new Map();
  for (const aggregate of picture.aggregates.slice(0, 500)) {
    if (!aggregates.has(aggregate.context)) aggregates.set(aggregate.context, []);
    aggregates.get(aggregate.context).push(aggregate);
  }
  const namePatterns = new Map();
  for (const [id, items] of aggregates) {
    const names = [...new Set(items.map((item) => item.name).filter(Boolean))].sort().sort(longestFirst);
    if (names.length) namePatterns.set(id, new RegExp(`(?<![${WORD}])(${names.map(regexEscape).join('|')})`, 'giu'));
  }
  const unknown = '\\b(?:unknown|not (?:yet )?known|open|tbd)\\b';
  const unknownKo = '(?:미정|모름|정해지지 않|아직\\s*(?:정해지지|모르|알려지지))';
  const unknownRule = new RegExp(`\\brules?\\b.*${unknown}|${unknown}.*\\brules?\\b|규칙.*${unknownKo}|${unknownKo}.*규칙`, 'iu');
  const suffix = new RegExp(`^(?:[^${WORD}]|$|(?:s|es|(?:에서|에게|으로|부터|까지|이나|이랑|은|는|이|가|의|에|을|를|과|와|로|도|만|들|랑){1,3})(?=[^${WORD}]|$))`, 'iu');
  const closed = new Set(['answered', 'closed', 'resolved', 'done', '답함', '답변 완료', '닫힘', '해결', '해결됨', '완료']);
  for (const hotspot of picture.hotspots) {
    if (closed.has(norm(hotspot.state)) || !unknownRule.test(hotspot.text)) continue;
    for (const id of hotspot.contexts) {
      const pattern = namePatterns.get(id);
      if (!pattern) continue;
      for (const match of hotspot.text.matchAll(pattern)) {
        if (suffix.test(hotspot.text.slice(match.index + match[0].length))) setFor(unknownRules, id).add(wordOf(match[1]));
      }
    }
  }
  for (const context of picture.contexts) {
    if (context.removed) continue;
    const names = setFor(events, context.id), rules = setFor(knownRules, context.id);
    for (const row of context.rows) for (const name of row.events) if (name) names.add(wordOf(name));
    for (const rule of context.rules) rules.add(wordOf(rule.aggregate));
  }
  const allEvents = new Set([...events.values()].flatMap((names) => [...names]));
  const checked = new Set();
  for (const context of picture.contexts.slice(0, 200)) {
    if (context.removed) continue;
    const id = context.id;
    for (const row of context.rows.slice(0, MAX_ROWS)) {
      const trigger = row.trigger;
      if (trigger?.kind !== 'event') continue;
      const sources = trigger.contexts.length ? trigger.contexts : [id];
      if (sources.some((source) => events.get(source)?.has(wordOf(trigger.event)))) continue;
      if (!trigger.contexts.length && /\([^()]*\)$/u.test(trigger.event)) row.trigger = textTrigger(row.given_by);
      else warn('board-trigger-unmatched', row.where, 'policy trigger has no matching event: ' + trigger.event, refsOf(id));
    }
    if (checked.has(id)) continue;
    checked.add(id);
    const checkedNames = new Set();
    for (const aggregate of aggregates.get(id) ?? []) {
      const name = wordOf(aggregate.name);
      if (aggregate.removed || knownRules.get(id)?.has(name) || checkedNames.has(name)) continue;
      checkedNames.add(name);
      if (!unknownRules.get(id)?.has(name)) warn('board-rule-missing', aggregate.where,
        aggregate.name + ' has no aggregate rule or rules-unknown hotspot', refsOf(id));
    }
  }
  if (picture.contexts.some((context) => context.rows.length)) {
    const unmatched = new Set();
    for (const lane of (picture.timeline ?? []).slice(0, 50)) for (const event of lane.places.flat()) {
      const name = wordOf(event);
      if (!allEvents.has(name) && !unmatched.has(name)) {
        unmatched.add(name);
        warn('board-event-unmatched', lane.where, 'timeline event has no command row: ' + event);
      }
    }
  }
}

// The hub's domain.parse (see the top of this file).
export function readDomainPicture(documents, { ids = idFormat(), part = '', legacy = false, knownAggregates = [], deferBoardChecks = false } = {}) {
  const picture = { format: 1, contexts: [], aggregates: [], read_models: [], dependencies: [], hotspots: [], glossary: [] };
  const checks = [];
  const pendingRules = [], warningCounts = new Map();
  const partial = (file, line, why) => {
    const row = { rule: 'picture-partial', level: 'warn', message: oneLine(`${file}:${line}: ${why}`, 600), by: 'scan', stage: STAGE };
    if (part) row.part = part;
    checks.push(row);
  };
  const warn = (rule, where, message, refs = []) => {
    if (legacy) return;
    const count = (warningCounts.get(rule) ?? 0) + 1;
    warningCounts.set(rule, count);
    if (count > 50) return;
    const row = { rule, level: 'warn', message: oneLine(`${where}: ${message}`, 600), by: 'scan', stage: STAGE };
    if (part) row.part = part;
    if (refs.length) row.refs = refs;
    checks.push(row);
  };
  const traceIds = (text, kind = null) => ids.find(text).filter(([, found]) => kind === null || found === kind).map(([id]) => id);

  for (const [file, whole] of documents) {
    const text = whole.replace(STRUCK, ' ');
    const lines = splitLines(text);
    const rows = tablesOf(lines, legacy);
    const glossary = new Map();
    const removed = new Set();
    for (const [, row] of rows) {
      const found = traceIds(row.id ?? '');
      if (found.length > 0 && Object.hasOwn(row, 'status') && isRemovedStatus(row.status)) for (const id of found) removed.add(id);
      if (Object.hasOwn(row, 'term')) {
        for (const id of found.filter((each) => ids.kind(each) === 'term')) {
          const word = wordOf(plain(row.term, 120));
          if (!glossary.has(word)) glossary.set(word, []);
          glossary.get(word).push(id);
        }
      }
    }

    const contexts = new Map();
    const positions = [];
    let current = null;
    let nearest = null;
    let contextLevel = 0;
    let fenced = false;
    let readingRules = false, inHeader = true, status;
    const closeFrontmatter = strip(lines[0] ?? '') === '---' ? lines.slice(1).findIndex((line) => ['---', '...'].includes(strip(line))) : -1;
    const headerStart = closeFrontmatter < 0 ? 0 : closeFrontmatter + 2;
    const ruleLines = new Map();
    for (const [at, line] of lines.entries()) {
      const index = at + 1;
      if (FENCE.test(line)) { fenced = !fenced; readingRules = false; }
      if (fenced) continue;
      if (inHeader && index > headerStart) {
        const found = STATUS.exec(line);
        if (found && status === undefined) status = plain(found[1], 300);
        if (/^#{2,6}\s+/u.test(line)) inHeader = false;
      }
      const heading = HEADING.exec(line);
      if (heading !== null) {
        readingRules = false;
        const lead = ids.lead(plain(heading[2], 300));
        if (lead !== null && lead[1] === 'context') {
          inHeader = false;
          const [id, , , name] = lead;
          if (!contexts.has(id)) {
            contexts.set(id, {
              id, name: plain(name, 120), type: '', purpose: '', removed: removed.has(id), external: '', rows: [], rules: [], where: `${file}:${index}`,
            });
          }
          current = contexts.get(id);
          nearest = current;
          contextLevel = heading[1].length;
          positions.push([index, current, nearest]);
        } else if (current !== null && heading[1].length <= contextLevel) {
          current = null;
          positions.push([index, null, nearest]);
        }
      }
      if (current !== null) {
        const rules = RULES.exec(line);
        if (rules) {
          readingRules = true;
          if (!ruleLines.has(current)) ruleLines.set(current, []);
          ruleLines.get(current).push([rules[1], `${file}:${index}`, true]);
        } else if (readingRules) {
          const sub = RULE_LINE.exec(line);
          if (sub) ruleLines.get(current).push([sub[1], `${file}:${index}`, false]);
          else if (line.trim()) readingRules = false;
        }
        const purpose = PURPOSE.exec(line);
        const external = (legacy ? LEGACY_EXTERNAL : EXTERNAL).exec(line);
        if (purpose !== null) current.purpose = plain(purpose[1], 300);
        if (external !== null) current.external = plain(external[1], 300);
      }
    }
    if (contexts.size === 0) {
      if (strip(text) !== '') partial(file, 1, 'document has no context heading');
      continue;
    }

    if (status !== undefined && !Object.hasOwn(picture, 'status')) picture.status = status;
    const aggregateDefinitions = [];
    const modelDefinitions = [];
    // The context and nearest context of the last heading at or before line. positions are in line order, so a binary
    // search finds it, and a document of many headings and many rows reads in time that grows with its length.
    const located = (line) => {
      let [low, high] = [0, positions.length];
      while (low < high) {
        const middle = (low + high) >>> 1;
        if (positions[middle][0] <= line) low = middle + 1;
        else high = middle;
      }
      return low === 0 ? [null, null] : [positions[low - 1][1], positions[low - 1][2]];
    };
    const addTerms = (target, value, context, where) => {
      // A TERM ID in parentheses belongs to the name before it, not to the next comma-separated aggregate.
      for (const name of splitBy(value, termSeparators)) {
        let clean = plain(name, 300);
        if (clean === '' || EMPTY.has(norm(clean)) || norm(clean) === 'not drawn') continue;
        const explicit = traceIds(clean, 'term');
        for (const id of explicit) clean = clean.replaceAll(id, '');
        clean = oneLine(clean.replace(EMPTY_PARENS, ''), 120);
        target.push([clean, context, explicit[0] ?? null, where]);
      }
    };

    // The contexts whose command rows name each read model, by its word, in the order of contexts: kept as rows are read,
    // so that a read model's own row finds them without scanning every command row.
    const order = new Map([...contexts.values()].map((context, index) => [context, index]));
    const usedBy = new Map();
    for (const [line, row] of rows) {
      const where = `${file}:${line}`;
      if (has(row, ['id', 'term'])) {
        for (const id of traceIds(row.id, 'term')) picture.glossary.push({
          id, term: plain(row.term, 120), definition: plain(row.definition ?? '', 300), context: plain(row.context ?? '', 120),
          removed: removed.has(id), where,
        });
      }
      if (has(row, ['context', 'type', 'aggregates'])) {
        for (const id of traceIds(row.context, 'context')) {
          const context = contexts.get(id);
          if (context !== undefined) context.type = plain(row.type, 120);
          addTerms(aggregateDefinitions, row.aggregates, id, where);
        }
      }
      if (has(row, ['given_by', 'read_model', 'command', 'aggregate', 'events'])) {
        let [context, previous] = located(line);
        if (context === null) {
          partial(file, line, 'command table is under no context heading');
          context = previous;
          if (context === null) {
            if (!contexts.has('')) {
              contexts.set('', { id: '', name: '', type: '', purpose: '', removed: false, external: '', rows: [], rules: [], where });
              order.set(contexts.get(''), order.size);
            }
            context = contexts.get('');
          }
        }
        const given = plain(row.given_by, 300);
        const events = row.events.split(',').filter((each) => strip(each) !== '').map((each) => plain(strip(each).replace(OR_LEAD, ''), 120)).slice(0, 20);
        const readModel = plain(row.read_model, 120);
        const normalized = norm(readModel);
        const readModelState = NOT_NEEDED.has(normalized) ? 'not_needed' : EMPTY.has(normalized) || ['not drawn', '아직 미정'].includes(normalized) ? 'open' : 'named';
        const policy = POLICY.test(given);
        const relation = legacy ? null : outcomeOf(row.events);
        if (relation === 'mixed') warn('board-events-mixed', where, 'event cell mixes together and alternative events', refsOf(context.id));
        context.rows.push({
          given_by: given, policy, read_model: readModel, command: plain(row.command, 120),
          aggregate: plain(row.aggregate, 120), events, where, read_model_state: readModelState,
          ...(relation && relation !== 'mixed' ? { outcome: relation } : {}),
          ...(!legacy && policy ? { trigger: triggerOf(given, traceIds) } : {}),
        });
        if (legacy || readModelState === 'named') setFor(usedBy, wordOf(readModel)).add(context);
        addTerms(aggregateDefinitions, row.aggregate, context.id, where);
        if (legacy || readModelState === 'named') addTerms(modelDefinitions, row.read_model, context.id, where);
      }
      if (has(row, ['read_model', 'shows'])) {
        const name = wordOf(plain(row.read_model, 120));
        const used = [...(usedBy.get(name) ?? [])].sort((a, b) => order.get(a) - order.get(b));
        for (const context of used) addTerms(modelDefinitions, row.read_model, context.id, where);
      }
      if (has(row, ['from', 'to', 'kind', 'why', 'data'])) {
        const kind = casefold(plain(row.kind, 120));
        picture.dependencies.push({
          from: plain(row.from, 120), to: plain(row.to, 120),
          kind: (legacy ? ['call', '바로 묻기'] : ['call', '바로 묻기', '호출']).some((start) => kind.startsWith(start)) ? 'call' : (legacy ? ['event', '사건 알림'] : ['event', '사건 알림', '이벤트']).some((start) => kind.startsWith(start)) ? 'event' : '',
          why: plain(row.why, 300), data: plain(row.data, 300), ...(has(row, ['pattern']) ? { pattern: plain(row.pattern, 300) } : {}), where,
        });
      }
      if (has(row, ['hotspot', 'context', 'state', 'answer'])) {
        const words = plain(row.hotspot, 300);
        const hotspot = {
          text: words, contexts: traceIds(row.context, 'context').slice(0, 20), state: plain(row.state, 120), answer: plain(row.answer, 300), where,
        };
        const numbered = NUMBERED.exec(words);
        if (numbered !== null) {
          const number = numberOf(numbered[1]);
          if (number > 0) hotspot.number = number;
        }
        picture.hotspots.push(hotspot);
      }
      if (has(row, ['lane', 'events'])) {
        const places = [];
        for (const place of splitBy(row.events, arrows).slice(0, 200)) {
          const cleaned = splitBy(place, ors).map((each) => plain(each, 120)).filter((each) => each !== '').slice(0, 10);
          if (cleaned.length > 0) places.push(cleaned);
        }
        picture.timeline ??= [];
        picture.timeline.push({ lane: plain(row.lane, 120), places, where });
      }
    }

    for (const context of contexts.values()) pendingRules.push([context, ruleLines.get(context) ?? []]);
    picture.contexts.push(...contexts.values());
    for (const [target, definitions] of [['aggregates', aggregateDefinitions], ['read_models', modelDefinitions]]) {
      const seen = new Set();
      for (const [name, context, explicit, where] of definitions) {
        const key = JSON.stringify([context, wordOf(name)]);
        if (seen.has(key)) continue;
        seen.add(key);
        const candidates = explicit !== null ? [explicit] : glossary.get(wordOf(name)) ?? [];
        const row = { name, context, removed: candidates.length > 0 && removed.has(candidates[0]), where };
        if (candidates.length > 0) row.term = candidates[0];
        if (candidates.length !== 1) {
          const warning = {
            rule: 'board-term-missing', level: 'warn', message: oneLine(`${name} has ${candidates.length > 0 ? 'multiple' : 'no'} glossary terms`, 600),
            by: 'scan', stage: STAGE,
          };
          if (context) warning.refs = [context];
          warning.args = { name, context };
          if (part) warning.part = part;
          checks.push(warning);
        }
        picture[target].push(row);
      }
    }
  }

  if (!legacy) {
    const namesByContext = new Map();
    for (const aggregate of [...picture.aggregates, ...knownAggregates]) {
      if (typeof aggregate?.context === 'string' && typeof aggregate.name === 'string') setFor(namesByContext, aggregate.context).add(aggregate.name);
    }
    for (const [context, records] of pendingRules) context.rules = aggregateRules(records, [...(namesByContext.get(context.id) ?? [])].sort(), warn);
    if (!deferBoardChecks) boardChecks(picture, warn);
    const omitted = [...warningCounts.values()].reduce((sum, count) => sum + Math.max(0, count - 50), 0);
    if (omitted) partial(documents.at(-1)[0], 1, `${omitted} additional board warnings exceed the picture's per-rule check limit`);
  }

  for (const [key, limit] of LIMITS) {
    if (!(legacy && key === 'glossary') && Object.hasOwn(picture, key) && picture[key].length > limit) {
      picture[key] = picture[key].slice(0, limit);
      partial(documents.at(-1)[0], 1, `${key} exceeds its picture limit`);
    }
  }
  for (const context of picture.contexts) {
    if (context.rows.length > MAX_ROWS) partial(context.where.slice(0, context.where.lastIndexOf(':')), 1, 'context rows exceed their picture limit');
    context.rows = context.rows.slice(0, MAX_ROWS);
    if (context.rules.length > 500) partial(context.where.slice(0, context.where.lastIndexOf(':')), 1, 'aggregate rules exceed their picture limit');
    context.rules = context.rules.slice(0, 500);
  }
  if (legacy) {
    delete picture.glossary;
    delete picture.status;
    for (const context of picture.contexts) {
      delete context.rules;
      for (const row of context.rows) {
        delete row.read_model_state;
        delete row.outcome;
        delete row.trigger;
      }
    }
    for (const dependency of picture.dependencies) delete dependency.pattern;
  }
  return { picture: picture.contexts.length > 0 ? picture : null, checks };
}

// A proposal replaces one file while NEXUS keeps only the other files' parsed entries. Re-evaluate known
// policy sources and aggregate checks across that merged picture without fabricating any lost source text.
export function recheckDomainBoard(picture, { ids = idFormat(), part = '', file } = {}) {
  const strings = (value) => Array.isArray(value) && value.every((item) => typeof item === 'string');
  // A stored picture may contain unreadable entries. Let the drawer's existing partial-entry rules
  // handle them; a proposal may not reinterpret their fields as valid domain facts.
  const unreadable = [];
  if (!Array.isArray(picture.glossary)) unreadable.push(null);
  for (const context of picture.contexts) {
    if (typeof context?.id !== 'string' || !Array.isArray(context.rows) || !Array.isArray(context.rules)) {
      unreadable.push(context);
      continue;
    }
    for (const rule of context.rules) if (typeof rule?.aggregate !== 'string') unreadable.push(typeof rule?.where === 'string' && rule.where ? rule : context);
    for (const row of context.rows) if (!strings(row?.events) || typeof row.given_by !== 'string' ||
      (row.trigger !== undefined && !(row.policy === true && typeof row.trigger?.kind === 'string'))) unreadable.push(typeof row?.where === 'string' && row.where ? row : context);
  }
  for (const aggregate of picture.aggregates) if (typeof aggregate?.name !== 'string' || typeof aggregate.context !== 'string') unreadable.push(aggregate);
  for (const hotspot of picture.hotspots) if (!strings(hotspot?.contexts) || typeof hotspot.text !== 'string' || typeof hotspot.state !== 'string') unreadable.push(hotspot);
  for (const lane of picture.timeline ?? []) if (!Array.isArray(lane?.places) || !lane.places.every(strings)) unreadable.push(lane);
  if (unreadable.length) {
    const where = unreadable.find((entry) => typeof entry?.where === 'string' && entry.where)?.where;
    const message = 'board checks skipped because retained picture entries are unreadable';
    return [{ rule: 'picture-partial', level: 'warn', message: oneLine(where ? `${where}: ${message}` : message, 600),
      by: 'scan', stage: STAGE, ...(part ? { part } : {}) }];
  }
  const traceIds = (text, kind) => ids.find(text).filter(([, found]) => found === kind).map(([id]) => id);
  for (const context of picture.contexts) for (const row of context.rows) {
    if (row.policy === true && row.trigger) row.trigger = triggerOf(row.given_by, traceIds);
  }
  const checks = [], counts = new Map();
  const warn = (rule, where, message, refs = []) => {
    const count = (counts.get(rule) ?? 0) + 1;
    counts.set(rule, count);
    if (count > 50) return;
    checks.push({ rule, level: 'warn', message: oneLine(`${where}: ${message}`, 600), by: 'scan', stage: STAGE,
      ...(refs.length ? { refs } : {}), ...(part ? { part } : {}) });
  };
  boardChecks(picture, warn);
  const omitted = [...counts.values()].reduce((sum, count) => sum + Math.max(0, count - 50), 0);
  if (omitted) checks.push({ rule: 'picture-partial', level: 'warn',
    message: oneLine(`${file}:1: ${omitted} additional board warnings exceed the picture's per-rule check limit`, 600),
    by: 'scan', stage: STAGE, ...(part ? { part } : {}) });
  return checks;
}
