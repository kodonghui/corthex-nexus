// The DDD board drawer (SPEC-003). The hub format-1 picture supplies two views of the same elements.
// Only timeline events, context summaries, dependencies and unassigned hotspots have flow-board geometry.
// Cards use the row keys in each context detail; the aggregate keys belong to the context, not to a row.
// Optional source fields remain absent when an older hub did not supply them. No inferred rule, read model,
// event order or dependency kind is added. The existing removed-element comment rule handles retired keys.

import { casefold } from "./picture-text.js";
import {
  CHARACTER, characters, elementKey, isName, isObject, isText, isTextList, keyer, leftOut, MAX_ELEMENTS, optional, PADDING, placed,
  SourceFailure, traceIdOf, whereText,
} from './drawer.js';

// The board's regions, top to bottom: the one place that orders them.
export const REGIONS = Object.freeze(['timeline', 'contexts', 'hotspots']);

const HOTSPOTS = 'Hotspots';
function hotspotFrame(contexts, frames) {
  for (const id of contexts) {
    const frame = frames.get(id);
    if (frame !== undefined) return frame;
  }
  return null;
}
// A hotspot is answered when its state starts with "answered", such as "answered, one open question", or with its
// Korean form "답함", as a Korean domain document writes it and the hub reads it.
const ANSWERED = /^(?:answered\b|답함)/i;

// Sizes, with drawer.js's CHARACTER and PADDING: a sticky as the mockup draws one, a lane's name at its start, and a
// frame's header with the context's trace ID, name and type.
const STICKY = Object.freeze({ width: 148, height: 80 });
const HEADER = 32;
const LABEL = Object.freeze({ min: 96, max: 240 });
const TITLE = Object.freeze({ min: 260, max: 360 });
// The gaps layout.js keeps: between the stickies of a frame, in the timeline, between the boxes of the contexts, in
// the Hotspots lane and between the regions. The timeline runs left to right, so its layers are its places; the
// regions are one layer of a left-to-right layout, so they stand one under another.
const TIMELINE = Object.freeze({ direction: 'LR', nodeGap: 16, layerGap: 24 });
const CONTEXTS = Object.freeze({});
const LANE = Object.freeze({ nodeGap: 24 });
const STACK = Object.freeze({ direction: 'LR', nodeGap: 48 });

// What a cell of a command table holds that names nothing, as the hub reads its definitions.
const EMPTY = new Set(['', '-', 'none', 'null', 'n/a', 'n a', 'na', 'tbd', 'not drawn', '없음', '비어 있음', '미정']);
// A policy in a row's given-by: "Policy: when ...", or the Korean form, as the hub finds one.
const POLICY = /(?:\bPolicy|정책)\s*:\s*/i;
// A hotspot's number at the start of its text, as the hub reads it.
const NUMBER = /^\d+\s*[.)]?\s+/;
// A trace ID at the start of a dependency's end, and one anywhere in a cell's name.
const LEADING_ID = /^([A-Z][A-Z0-9]*-[0-9]{1,6})(?![A-Za-z0-9-])/;
const ID_IN_TEXT = /(?<![A-Za-z0-9-])[A-Z][A-Z0-9]*-[0-9]{1,6}(?![A-Za-z0-9-])/g;

const isFlag = (value) => typeof value === 'boolean';
const isPlaces = (value) => Array.isArray(value) && value.every(isTextList);
const textOf = (entry, member) => (isObject(entry) && isText(entry[member]) ? entry[member] : '');
const round = (value) => Math.round(value * 100) / 100;
// A name as the hub compares names: white space taken out and in lower case.
const word = (name) => casefold(name.normalize('NFC').replace(/\s+/g, ''));

// The entries of the picture in its form, with their optional members filled in, or null when they are not.
function readContext(entry) {
  if (!isObject(entry) || !isText(entry.name) || !optional(entry.id, isText) || !optional(entry.where, isText)) return null;
  if (!['type', 'purpose', 'external'].every((member) => optional(entry[member], isText))) return null;
  if (!optional(entry.removed, isFlag) || !optional(entry.rows, Array.isArray)) return null;
  return {
    id: entry.id ?? '', type: entry.type ?? '', purpose: entry.purpose ?? '', external: entry.external ?? '', removed: entry.removed === true,
    rows: entry.rows ?? [],
    ...(Array.isArray(entry.rules) ? { rules: entry.rules.filter((rule) => isObject(rule) && isText(rule.aggregate) && isText(rule.text)) } : {}),
  };
}

function readRow(entry) {
  if (!isObject(entry) || !['given_by', 'read_model', 'command', 'aggregate', 'where'].every((member) => optional(entry[member], isText))) return null;
  if (!optional(entry.policy, isFlag) || !optional(entry.events, isTextList)) return null;
  return {
    givenBy: entry.given_by ?? '', policy: entry.policy === true, readModel: entry.read_model ?? '', command: entry.command ?? '',
    aggregate: entry.aggregate ?? '', events: entry.events ?? [],
    readModelState: ['named', 'not_needed', 'open'].includes(entry.read_model_state) ? entry.read_model_state : undefined,
    outcome: ['together', 'one_of'].includes(entry.outcome) ? entry.outcome : undefined,
    trigger: isObject(entry.trigger) && ['event', 'time', 'text'].includes(entry.trigger.kind) ? {
      kind: entry.trigger.kind, event: textOf(entry.trigger, 'event'), contexts: isTextList(entry.trigger.contexts) ? entry.trigger.contexts : [],
      condition: textOf(entry.trigger, 'condition'), note: textOf(entry.trigger, 'note'),
    } : undefined,
  };
}

function readLane(entry) {
  if (!isObject(entry) || !isText(entry.lane) || !isPlaces(entry.places) || !optional(entry.where, isText)) return null;
  return { name: entry.lane, places: entry.places };
}

function readDependency(entry) {
  if (!isObject(entry) || !isName(entry.from) || !isName(entry.to)) return null;
  if (!['kind', 'why', 'data', 'where'].every((member) => optional(entry[member], isText))) return null;
  return { from: entry.from, to: entry.to, kind: entry.kind ?? '', why: entry.why ?? '', data: entry.data ?? '', pattern: textOf(entry, 'pattern') };
}

function readHotspot(entry) {
  if (!isObject(entry) || !isText(entry.text) || !optional(entry.contexts, isTextList)) return null;
  if (!['state', 'answer', 'where'].every((member) => optional(entry[member], isText))) return null;
  if (!optional(entry.number, (value) => Number.isSafeInteger(value) && value > 0)) return null;
  return { text: entry.text, contexts: entry.contexts ?? [], state: entry.state ?? '', answer: entry.answer ?? '', number: entry.number ?? null };
}

// The glossary terms of the aggregates or the read models, by context and name: { traceId, removed }, the first of each.
function termsOf(entries) {
  const terms = new Map();
  for (const entry of entries) {
    if (!isObject(entry) || !isName(entry.name) || !optional(entry.context, isText) || !optional(entry.term, isText)) continue;
    if (!optional(entry.removed, isFlag)) continue;
    const at = `${entry.context ?? ''}\n${word(entry.name)}`;
    if (!terms.has(at)) {
      terms.set(at, { traceId: traceIdOf({ id: entry.term }), removed: entry.removed === true });
    }
  }
  return terms;
}

// The names a cell of read models or aggregates holds, as the hub reads its definitions: split at commas and line
// breaks, each glossary TERM ID of the picture's terms (termIds) dropped from a name wherever it stands, with the
// brackets it leaves empty, and what names nothing left out. The hub drops a TERM ID by the project's ID formats,
// which the picture does not carry, so the IDs its terms give stand in for them.
function namesOf(cell, termIds) {
  return cell.split(/\s*,\s*|\s*<br\s*\/?>\s*/i)
    .map((name) => name.replace(ID_IN_TEXT, (id) => (termIds.has(id) ? '' : id)).replace(/\(\s*\)/g, '').replace(/\s+/g, ' ').trim())
    .filter((name) => !EMPTY.has(name.toLowerCase()));
}

// Who gives a row's command: { actor, policy }, the policy what follows "Policy:" when the hub marks the row a policy's,
// and none when that names nothing.
function givenByOf({ givenBy, policy }) {
  if (!policy) return { actor: givenBy.trim(), policy: '' };
  const found = POLICY.exec(givenBy);
  if (found === null) return { actor: '', policy: givenBy.trim() };
  const named = givenBy.slice(found.index + found[0].length).trim();
  return {
    actor: givenBy.slice(0, found.index).replace(/[\s,;]+$/, ''),
    policy: EMPTY.has(named.toLowerCase()) ? '' : named,
  };
}

// The width of a lane's name or a frame's header.
const widthOf = (text, { min, max }) => Math.min(max, Math.max(min, Math.ceil(characters(text) * CHARACTER) + 2 * PADDING));

// The drawer of the ddd_board kind (see the top of this file).
export function dddBoard(given) {
  const picture = JSON.parse(given.text);
  if (!isObject(picture) || picture.format !== 1 || !Array.isArray(picture.contexts)) throw new SourceFailure();
  const listOf = (member) => {
    const value = picture[member] ?? [];
    if (!Array.isArray(value)) throw new SourceFailure();
    return value;
  };
  const [timeline, dependencies, hotspots, aggregates, readModels] = ['timeline', 'dependencies', 'hotspots', 'aggregates', 'read_models'].map(listOf);
  const terms = { aggregate: termsOf(aggregates), read_model: termsOf(readModels) };
  const termIds = new Set([...terms.aggregate.values(), ...terms.read_model.values()].map(({ traceId }) => traceId).filter((id) => id !== null));
  const keyOf = keyer();
  const legacyAggregateKey = keyer();

  // The timeline's lanes, each with its events.
  const lanes = timeline.map((entry) => {
    const read = readLane(entry);
    const name = read?.name ?? textOf(entry, 'lane');
    const key = keyOf(elementKey({ kind: 'lane', name }));
    const events = (read?.places ?? []).flatMap((names, index) => names.filter((event) => !EMPTY.has(event.trim().toLowerCase()))
      .map((event) => ({ name: event, place: index + 1, key: keyOf(elementKey({ kind: 'event', name: event, parent: key })) })));
    return { entry, read, name, key, events };
  });

  // The contexts, each with the stickies of its rows, by trace ID and by name in lower case for the dependencies.
  const frames = picture.contexts.map((entry) => {
    const traceId = traceIdOf(entry);
    const name = textOf(entry, 'name');
    return { entry, read: readContext(entry), traceId, name, key: keyOf(elementKey({ trace_id: traceId, kind: 'context', name })), stickies: [], aggregates: new Map(), hotspots: [] };
  });
  const byId = new Map();
  const byName = new Map();
  for (const frame of frames) {
    if (frame.traceId !== null && !byId.has(frame.traceId)) byId.set(frame.traceId, frame);
    if (isName(frame.name) && !byName.has(frame.name.toLowerCase())) byName.set(frame.name.toLowerCase(), frame);
  }
  const glossary = Array.isArray(picture.glossary) ? picture.glossary.filter((term) => isObject(term) && isText(term.term) && isText(term.context) && term.removed !== true) : undefined;
  const flowPlaces = new Map();
  for (const lane of lanes) for (const event of lane.events) {
    const alternatives = lane.read.places[event.place - 1].filter((name) => name !== event.name);
    const at = { lane: lane.name, place: event.place, alternatives };
    const key = word(event.name);
    if (!flowPlaces.has(key)) flowPlaces.set(key, []);
    flowPlaces.get(key).push(at);
  }
  const declared = new Map();
  for (const entry of aggregates) {
    if (!isObject(entry) || !isName(entry.name) || !isText(entry.context)) continue;
    if (!declared.has(entry.context)) declared.set(entry.context, []);
    declared.get(entry.context).push(entry);
  }
  for (const frame of frames) {
    for (const entry of frame.read?.rows ?? []) frame.stickies.push(stickiesOf(entry, frame, terms, termIds, keyOf, glossary, legacyAggregateKey));
    // The context map may already declare an aggregate before its command table is written.
    // Keep its actual name, rules and definition without making up a command row.
    if (frame.read) for (const entry of declared.get(frame.read.id) ?? []) {
      ensureAggregate(frame, entry.name, whereText(entry.where), terms, keyOf, glossary);
    }
  }
  const stickyCount = frames.reduce((sum, frame) => sum + frame.aggregates.size + frame.stickies.reduce((count, column) => count + column.filter((sticky) => sticky.kind !== 'aggregate').length, 0), 0);
  if (stickyCount > MAX_ELEMENTS) throw new SourceFailure();
  // Only an exactly named event is linked to a subsequent policy. Explicit context IDs restrict the match.
  const eventIndex = new Map();
  for (const frame of frames) for (const sticky of frame.stickies.flat()) if (sticky.kind === 'event') {
    const name = word(sticky.name);
    if (!frame.read?.removed) {
      if (!eventIndex.has(name)) eventIndex.set(name, []);
      eventIndex.get(name).push({ frame, sticky });
    }
    sticky.detail.places = flowPlaces.get(name) ?? [];
    sticky.detail.next = [];
  }
  let linked = 0;
  for (const frame of frames) for (const row of frame.stickies) {
    const command = row.find((sticky) => sticky.kind === 'command');
    const policy = row.find((sticky) => sticky.kind === 'policy');
    const trigger = command?.detail.trigger;
    if (!policy || trigger?.kind !== 'event' || !trigger.event || frame.read?.removed) continue;
    const matches = (eventIndex.get(word(trigger.event)) ?? []).filter(({ frame: source }) => trigger.contexts.length ? trigger.contexts.includes(source.traceId) : source === frame);
    policy.detail.unmatched = matches.length === 0;
    linked += matches.length;
    if (linked > MAX_ELEMENTS * 4) throw new SourceFailure();
    for (const { sticky } of matches) sticky.detail.next.push({ policy: policy.key, command: command.key, context: frame.key });
  }

  // The hotspots, each in its context's frame or in the Hotspots lane.
  const laneHotspots = [];
  for (const entry of hotspots) {
    const read = readHotspot(entry);
    const name = read?.text ?? textOf(entry, 'text');
    const hotspot = { entry, read, name, key: keyOf(elementKey({ kind: 'hotspot', name: name.replace(NUMBER, '') })) };
    const frame = read === null ? null : hotspotFrame(read.contexts, byId);
    (frame === null ? laneHotspots : frame.hotspots).push(hotspot);
  }

  // The dependencies, each between the boxes of its ends: a context, or else an external system of that name.
  const externals = new Map();
  const endOf = (name) => {
    const id = LEADING_ID.exec(name)?.[1];
    const frame = (id === undefined ? undefined : byId.get(id)) ?? byName.get(name.toLowerCase());
    if (frame !== undefined) return frame.key;
    if (!externals.has(name)) externals.set(name, { name, key: keyOf(elementKey({ kind: 'external', name })) });
    return externals.get(name).key;
  };
  const lines = dependencies.map((entry) => {
    const read = readDependency(entry);
    if (read === null) return { entry, read, name: textOf(entry, 'why'), key: keyOf(elementKey({ kind: 'dependency', name: textOf(entry, 'why') })) };
    const from = endOf(read.from);
    const to = endOf(read.to);
    return { entry, read, from, to, name: read.why, key: keyOf(elementKey({ kind: 'dependency', name: `${to} ${read.kind}`, parent: from })) };
  });
  // Explicit policy references are candidates, not evidence of a synchronous call or an asynchronous event.
  const pairs = new Set(lines.filter((line) => line.read).map(({ from, to }) => JSON.stringify([from, to])));
  const candidates = new Map();
  for (const frame of frames) for (const row of frame.stickies) {
    const command = row.find((sticky) => sticky.kind === 'command');
    const policy = row.find((sticky) => sticky.kind === 'policy');
    for (const id of command?.detail.trigger?.contexts ?? []) {
      const source = byId.get(id);
      if (!source || source === frame) continue;
      const pair = JSON.stringify([source.key, frame.key]);
      if (pairs.has(pair)) continue;
      if (!candidates.has(pair)) {
        const candidate = { entry: {}, read: { kind: 'candidate', why: '', data: '', pattern: '' }, from: source.key, to: frame.key, name: '',
          key: keyOf(elementKey({ kind: 'dependency', name: `${frame.key} candidate`, parent: source.key })), policies: [] };
        candidates.set(pair, candidate);
        lines.push(candidate);
      }
      if (policy) {
        if (++linked > MAX_ELEMENTS * 4) throw new SourceFailure();
        candidates.get(pair).policies.push({ policy: policy.key, command: command.key });
      }
    }
  }
  const laneKey = laneHotspots.length > 0 ? keyOf(elementKey({ kind: 'hotspot_lane', name: HOTSPOTS })) : null;


  const count = lanes.reduce((sum, lane) => sum + 1 + lane.events.length, 0) + frames.length + stickyCount + hotspots.length
    + externals.size + lines.length + (laneKey === null ? 0 : 1);
  if (count > MAX_ELEMENTS) throw new SourceFailure();

  // Each region placed on its own, then the regions one under another.
  const regions = new Map();
  if (lanes.length > 0) regions.set('timeline', placeTimeline(lanes));
  if (frames.length > 0 || externals.size > 0) regions.set('contexts', placeContexts(frames, externals, lines));
  if (laneKey !== null) {
    regions.set('hotspots', placed({
      nodes: [{ id: laneKey, width: widthOf(HOTSPOTS, LABEL), height: STICKY.height }, ...laneHotspots.map(({ key }) => ({ id: key, ...STICKY }))],
    }, LANE));
  }
  const order = REGIONS.filter((region) => regions.has(region));
  const stack = order.length === 0 ? null : placed({
    nodes: order.map((region) => ({ id: region, width: regions.get(region).bounds.width, height: regions.get(region).bounds.height })),
  }, STACK);
  // Where a region's own places go on the board.
  const shiftOf = (region) => {
    const { bounds } = regions.get(region);
    const at = stack.nodes[order.indexOf(region)];
    return { dx: at.x - bounds.x, dy: at.y - bounds.y };
  };
  const boxOf = ({ x, y, width, height }, { dx, dy }) => ({ x: round(x + dx), y: round(y + dy), width: round(width), height: round(height) });

  // What the hub left out. Its warnings are read only once the board is placed, so that they join the digest of no
  // drawing that failed without them.
  const left = leftOut(given.warnings, 'table', keyOf);
  if (count + left.length > MAX_ELEMENTS) throw new SourceFailure();

  const elements = [];
  const draw = {
    timeline() {
      const region = regions.get('timeline');
      const shift = shiftOf('timeline');
      const nodes = new Map(region.nodes.map((node) => [node.id, node]));
      for (const lane of lanes) {
        const own = [lane.key, ...lane.events.map(({ key }) => key)].map((key) => nodes.get(key));
        const top = Math.min(...own.map(({ y }) => y));
        const bottom = Math.max(...own.map(({ y, height }) => y + height));
        const band = boxOf({ x: region.bounds.x, y: top, width: region.bounds.width, height: bottom - top }, shift);
        elements.push({ key: lane.key, kind: 'lane', name: lane.name, ...(lane.read === null ? { status: 'unreadable' } : {}), detail: { where: whereText(lane.entry?.where), box: band } });
        for (const event of lane.events) {
          elements.push({ key: event.key, kind: 'event', name: event.name, parent: lane.key, detail: { place: event.place, box: boxOf(nodes.get(event.key), shift) } });
        }
      }
    },
    contexts() {
      const region = regions.get('contexts');
      const shift = shiftOf('contexts');
      const nodes = new Map(region.nodes.map((node) => [node.id, node]));
      for (const frame of frames) {
        const box = boxOf(nodes.get(frame.key), shift);
        const where = whereText(frame.entry?.where);
        elements.push(frame.read === null
          ? { key: frame.key, trace_id: frame.traceId, kind: 'context', name: frame.name, status: 'unreadable', detail: { where, box } }
          : {
            key: frame.key,
            trace_id: frame.traceId,
            kind: 'context',
            name: frame.name,
            ...(frame.read.removed ? { status: 'removed' } : {}),
            detail: { type: frame.read.type, purpose: frame.read.purpose, external: frame.read.external, where, box,
              ...(isText(picture.status) ? { document_status: picture.status } : {}),
              ...(glossary !== undefined ? { glossary: glossary.filter((term) => LEADING_ID.exec(term.context)?.[1] === frame.traceId || term.context === frame.traceId || word(term.context) === word(frame.name)) } : {}),
              rows: frame.stickies.map((row) => row.map((sticky) => sticky.key)),
            },
          });
        const distinct = [...new Map([...frame.stickies.flat(), ...frame.aggregates.values()].map((sticky) => [sticky.key, sticky])).values()];
        for (const sticky of distinct) {
          const { key, kind, name, traceId, status, detail } = sticky;
          elements.push({
            key, ...(traceId ? { trace_id: traceId } : {}), kind, name, parent: frame.key, ...(status ? { status } : {}),
            detail,
          });
        }
        for (const hotspot of frame.hotspots) elements.push(hotspotElement(hotspot, frame.key));
      }
      for (const { name, key } of externals.values()) elements.push({ key, kind: 'external', name, detail: { box: boxOf(nodes.get(key), shift) } });
      let placedLine = 0;
      for (const line of lines) {
        if (line.read === null) {
          elements.push({ key: line.key, kind: 'dependency', name: line.name, status: 'unreadable', detail: { where: whereText(line.entry?.where) } });
          continue;
        }
        const { points } = region.edges[placedLine];
        placedLine += 1;
        elements.push({
          key: line.key,
          kind: 'dependency',
          name: line.name,
          parent: line.from,
          detail: {
            from: line.from,
            to: line.to,
            kind: line.read.kind,
            why: line.read.why,
            data: line.read.data,
            pattern: line.read.pattern,
            ...(line.policies === undefined ? {} : { policies: line.policies }),
            where: whereText(line.entry?.where),
            points: points.map(({ x, y }) => ({ x: round(x + shift.dx), y: round(y + shift.dy) })),
          },
        });
      }
    },
    hotspots() {
      const region = regions.get('hotspots');
      const shift = shiftOf('hotspots');
      const nodes = new Map(region.nodes.map((node) => [node.id, node]));
      elements.push({ key: laneKey, kind: 'hotspot_lane', name: HOTSPOTS, detail: { box: boxOf(region.bounds, shift) } });
      for (const hotspot of laneHotspots) elements.push(hotspotElement(hotspot, laneKey, boxOf(nodes.get(hotspot.key), shift)));
    },
  };
  for (const region of order) draw[region]();
  // An unreadable dependency has no line, so it is drawn without the contexts region when there is none.
  if (!regions.has('contexts')) {
    for (const line of lines) elements.push({ key: line.key, kind: 'dependency', name: line.name, status: 'unreadable', detail: { where: whereText(line.entry?.where) } });
  }
  for (const { key, name, where } of left) elements.push({ key, kind: 'table', name, status: 'left_out', detail: { where } });
  return { elements };
}

// One aggregate per context and normalized name, even when only the map declares it.
function ensureAggregate(frame, name, where, terms, keyOf, glossary) {
  const wordKey = word(name);
  if (frame.aggregates.has(wordKey)) return frame.aggregates.get(wordKey);
  const term = terms.aggregate.get(`${frame.read.id}\n${wordKey}`) ?? null;
  const item = {
    key: keyOf(elementKey({ kind: 'aggregate', name, parent: frame.key })), kind: 'aggregate', name,
    traceId: term?.traceId ?? null, status: term?.removed ? 'removed' : null,
    detail: { where, card: true, commands: [], legacy_keys: [] },
  };
  if (frame.read.rules !== undefined) item.detail.rules = frame.read.rules.filter((rule) => word(rule.aggregate) === wordKey);
  if (glossary !== undefined) {
    const match = glossary.find((term) => (item.traceId !== null && term.id === item.traceId) ||
      (word(term.term) === wordKey && (LEADING_ID.exec(term.context)?.[1] === frame.traceId || term.context === frame.traceId || word(term.context) === word(frame.name))));
    item.detail.definition = textOf(match, 'definition');
  }
  frame.aggregates.set(wordKey, item);
  return item;
}

// The stickies of a row of a context's command table, in band order: each { key, kind, name, traceId, status, detail }.
function stickiesOf(entry, frame, terms, termIds, keyOf, glossary, legacyAggregateKey) {
  const row = readRow(entry);
  const where = whereText(isObject(entry) ? entry.where : undefined);
  if (row === null) {
    const name = textOf(entry, 'command');
    return [{ key: keyOf(elementKey({ kind: 'command', name, parent: frame.key })), kind: 'command', name, status: 'unreadable', detail: { where, card: true } }];
  }
  const { actor, policy } = givenByOf(row);
  const command = row.command.trim();
  // The row's own key is its command's, under its context, and its other stickies' keys are under it.
  const base = elementKey({ kind: 'command', name: command, parent: frame.key });
  const sticky = (kind, name, detail = {}) => {
    const term = terms[kind]?.get(`${frame.read.id}\n${word(name)}`) ?? null;
    return {
      key: keyOf(kind === 'command' ? base : elementKey({ kind, name, parent: kind === 'aggregate' ? frame.key : base })),
      kind,
      name,
      traceId: term?.traceId ?? null,
      status: term?.removed ? 'removed' : null,
      detail: { ...detail, where, card: true },
    };
  };
  const aggregate = (name) => {
    const item = ensureAggregate(frame, name, where, terms, keyOf, glossary);
    item.detail.legacy_keys.push(legacyAggregateKey(elementKey({ kind: 'aggregate', name, parent: base })));
    return item;
  };
  const commandItem = EMPTY.has(command.toLowerCase()) ? null : sticky('command', command, {
    actor, given_by: row.givenBy, read_model: row.readModel, read_model_state: row.readModelState ?? (namesOf(row.readModel, termIds).length ? 'named' : 'open'),
    ...(row.outcome === undefined ? {} : { outcome: row.outcome }),
    ...(row.trigger === undefined ? {} : { trigger: row.trigger }),
  });
  const aggregateItems = namesOf(row.aggregate, termIds).map(aggregate);
  if (commandItem) for (const item of aggregateItems) item.detail.commands.push(commandItem.key);
  return [
    ...(row.readModelState === 'not_needed' || row.readModelState === 'open' ? [] : namesOf(row.readModel, termIds).map((name) => sticky('read_model', name))),
    ...(commandItem ? [commandItem] : []),
    ...aggregateItems,
    ...row.events.filter((event) => !EMPTY.has(event.trim().toLowerCase())).map((name) => sticky('event', name)),
    ...(policy === '' ? [] : [sticky('policy', policy)]),
  ];
}

// The timeline region: each lane's name at its start, layer 0, and its events in the layers of their places, linked
// in order so that each lane keeps to its own row.
function placeTimeline(lanes) {
  const nodes = [];
  const edges = [];
  for (const lane of lanes) {
    nodes.push({ id: lane.key, width: widthOf(lane.name, LABEL), height: STICKY.height, layer: 0 });
    let before = [lane.key];
    const places = new Map();
    for (const event of lane.events) {
      nodes.push({ id: event.key, ...STICKY, layer: event.place });
      places.set(event.place, [...(places.get(event.place) ?? []), event.key]);
    }
    for (const place of places.values()) {
      edges.push(...place.map((key) => ({ from: before[0], to: key })));
      before = place;
    }
  }
  return placed({ nodes, edges }, TIMELINE);
}

// The contexts region: each frame sized by its inside, which layout.js places first, and the frames and the external
// systems placed as the boxes of the dependencies' graph.
function placeContexts(frames, externals, lines) {
  for (const frame of frames) {
    const name = frame.name;
    const width = widthOf(name, TITLE);
    frame.size = { width, height: Math.max(112, HEADER + 24 + Math.ceil(characters(frame.read?.purpose ?? '') * CHARACTER / (width - 32)) * 22) };
  }
  return placed({
    nodes: [...frames.map(({ key, size }) => ({ id: key, ...size })), ...[...externals.values()].map(({ key }) => ({ id: key, ...STICKY }))],
    edges: lines.filter(({ read }) => read !== null).map(({ from, to }) => ({ from, to })),
  }, CONTEXTS);
}

// A hotspot's element, in the frame or lane whose key is parent.
function hotspotElement({ entry, read, name, key }, parent, box) {
  if (read === null) return { key, kind: 'hotspot', name, parent, status: 'unreadable', detail: { where: whereText(entry?.where), ...(box ? { box } : { card: true }) } };
  return {
    key,
    kind: 'hotspot',
    name,
    parent,
    status: ANSWERED.test(read.state) ? 'answered' : 'open',
    detail: { number: read.number, state: read.state, answer: read.answer, contexts: read.contexts, where: whereText(entry.where), ...(box ? { box } : { card: true }) },
  };
}
