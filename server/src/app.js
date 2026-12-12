// The HTTP server: routes each request, answers JSON or a Problem, and logs one line per request.

import { createServer } from 'node:http';
import { performance } from 'node:perf_hooks';
import { createAdmission, familyOf } from './admission.js';
import { answerOf, mediaAnswer, problemAnswer } from './answer.js';
import { BODY_KINDS, BodyAborted, closesConnection, readJson } from './body.js';
import { requestKeyOf } from './keys.js';
import { LIMITS } from './limits.js';
import { errorKind, jsonLines, methodOf, randomTraceId } from './log.js';
import { isApiPath } from './pages.js';
import { malformedParameter } from './params.js';
import { internal, methodNotAllowed, notFound, Problem } from './problem.js';
import { createMcp } from './mcp.js';
import { createRouter } from './router.js';
import { createQueue, createWrites, isWrite } from './writes.js';

// The request listener. routes are the operations the server takes (see router.js and routes.js); a handler gets
// { request, params, traceId, settings, store, caller, credential, body, size, now } and returns
// { status, body, headers }: 200 or 201 (200 when left out), a non-empty JSON object and headers of its own. It refuses
// by throwing a Problem; any other answer is a fault that answers internal (see answer.js). store is the open store's
// DatabaseSync (see store.js).
// Each request is admitted by its operation's family before anything else of it is read (see admission.js): caller is
// 'owner' or the agent credential's ID, and credential is the agent credential { id, key, name } or null. gate is the
// gate's sign-in (see gate.js), which owner operations need; agent operations need the store, which holds the agent
// credentials. body is the parsed JSON body and size its length in bytes as sent, or null for an operation that takes
// no body. now() is the time in milliseconds. queue is the server's one queue of store writes (writes.js), which
// main.js shares with the daily backup (backups.js).
//
// A request goes through these steps, each of which can refuse it: its path and method; its admission; its path
// parameters' forms (the 404 of what each names); its request key's form (rule 3); its body, JSON within its limit;
// then the operation, a write one at a time in the order they arrive with its request key (see writes.js). Once its
// path and method name an operation, every answer carries the headers its route names, refusals and faults included
// (see router.js). A route whose media is a page answers its handler's text as that type (see answer.js).
//
// pages, when the server serves them (main.js), is pages.js's createPages(): a GET of a path outside /api is answered
// with a page or a file of the app before anything else, without admission, since none of them holds a project's data
// (see pages.js). Its log line has the action null, as a path that names no operation.
export function createApp({
  settings, routes = [], log = jsonLines(), store = null, gate = null, now = Date.now, queue = createQueue(),
  pages = null,
}) {
  const find = createRouter(routes);
  // An action's family, from the contract: one action is one operation, so it has one family.
  const families = new Map(routes.map((route) => [route.action, familyOf(route)]));
  if (gate === null && [...families.values()].includes('owner')) throw new Error('owner operations need the gate');
  if (store === null && [...families.values()].includes('agent')) throw new Error('agent operations need the store');
  // One queue for every write to the store: the operations' writes, admission's note of a credential's use and the
  // daily backup.
  const admit = createAdmission({ gate, store, queue, now });
  const write = createWrites({ store, now, queue });
  const mcp = store === null ? null : createMcp({ store, settings, now, write, log });

  return async function listener(request, response) {
    if (mcp !== null && pathOf(request.url) === '/mcp') return mcp(request, response);
    const started = performance.now();
    // Every field is the server's own (see log.js); the request's path, query, headers and body stay out. The trace
    // ID and the sender change once admission knows the gate sent the request and who sent it.
    const entry = {
      time: new Date().toISOString(),
      traceId: randomTraceId(),
      requestId: randomTraceId(),
      method: methodOf(request.method),
      action: null,
      sender: 'unknown',
      status: null,
      code: null,
      ms: 0,
    };
    // 'close' follows a finished answer and a dropped connection alike, so each request logs exactly once.
    response.once('close', () => {
      entry.status = response.headersSent ? response.statusCode : null;
      entry.ms = Math.round(performance.now() - started);
      if (!response.writableFinished) entry.aborted = true;
      try {
        log(entry);
      } catch {
        // A log that cannot be written does not change the answer.
      }
    });

    // The most of an unread body the server reads and drops before answering on the same connection (see body.js):
    // the limit of the operation's body, or of any other body.
    let drainLimit = LIMITS.bodyBytes;
    // The headers of the operation's every answer, once its route is known.
    let routeHeaders = null;
    try {
      const pathname = pathOf(request.url);
      if (pages !== null && pathname !== null && request.method === 'GET' && !isApiPath(pathname)) {
        send(response, pages(pathname, request.url.slice(pathname.length)), closesConnection(request, drainLimit), null);
        return;
      }
      const match = pathname === null ? null : find(request.method, pathname);
      if (match === null) throw notFound(pathname);
      if (match.allow) throw methodNotAllowed(match.allow);
      const { route, params } = match;
      entry.action = route.action;
      routeHeaders = route.headers;
      if (route.body !== undefined) drainLimit = BODY_KINDS[route.body].limit;
      // A refused request never reaches its handler, so its answer holds nothing of the store.
      const family = families.get(route.action);
      // The caller a request key belongs to (TBL-169's actor): 'owner' for an admitted owner operation, the credential's
      // ID for an agent operation.
      const { caller, credential, recheck } = await admit(family, request, entry);
      const { traceId, requestId } = entry;
      const malformed = malformedParameter(route.checks, params);
      if (malformed !== null) throw new Problem(malformed);
      const key = route.requestKey ? requestKeyOf(request.headers) : null;
      const { value: body, bytes = null } = route.body === undefined ? {} : await readJson(request, route.body);
      const size = bytes === null ? null : bytes.length;
      const context = { request, params, traceId, requestId, settings, store, caller, credential, body, size, now };
      let answer;
      if (isWrite(route)) {
        answer = await write(route, context, { pathname, key, bytes, recheck });
        // A kept refusal answered again (writes.js) is logged with its code, as when it was made.
        if (typeof answer.code === 'string') entry.code = answer.code;
      }
      else if (route.media !== undefined) answer = mediaAnswer(route.media, await route.handle(context));
      else answer = answerOf(await route.handle(context));
      send(response, answer, closesConnection(request, drainLimit), routeHeaders);
    } catch (error) {
      // A request whose connection dropped before its body arrived has no one to answer; its log line says aborted.
      if (error instanceof BodyAborted) {
        response.destroy();
        return;
      }
      const problem = error instanceof Problem ? error : internal();
      if (problem !== error) entry.error = errorKind(error);
      entry.code = problem.code;
      if (response.headersSent) {
        response.destroy();
        return;
      }
      try {
        send(response, problemAnswer(problem, entry.traceId), closesConnection(request, drainLimit), routeHeaders);
      } catch (sendError) {
        // A refusal that cannot be sent drops the connection; the listener itself never fails.
        entry.error ??= errorKind(sendError);
        response.destroy();
      }
    }
  };
}

export function createNexusServer(options) {
  return createServer(createApp(options));
}

// The path of an origin-form request target, without its query. Any other form names no operation.
function pathOf(target) {
  if (typeof target !== 'string' || !target.startsWith('/') || target.startsWith('//')) return null;
  const end = target.indexOf('?');
  return end === -1 ? target : target.slice(0, end);
}

// Sends an answer of answer.js or pages.js with the headers of its route, which win over the answer's own. The body's
// type, its length and nosniff are always the server's; the body is text, or a page's bytes. close is true when the
// answer closes the connection, for a body the server will not read to its end.
function send(response, answer, close, routeHeaders) {
  const all = Object.assign(Object.create(null), answer.headers, routeHeaders);
  all['x-content-type-options'] = 'nosniff';
  if (close) all.connection = 'close';
  all['content-type'] = answer.type;
  all['content-length'] = Buffer.byteLength(answer.text);
  response.writeHead(answer.status, all);
  response.end(answer.text);
}
