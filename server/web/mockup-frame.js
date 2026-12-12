// The stage-09 mockup page in a frame of its own (TASK-458; SPEC-009, API-293), as the contract's getMockupPage says:
//
// - The view first reads the page's status (shell.probe, which stops the transfer once the status came), since a page
//   cannot read the status of a frame. Only a 200 opens the page, in an iframe with sandbox="allow-scripts" and nothing
//   more; the server's own sandbox header keeps it from NEXUS's origin. The page's frame-src 'self' lets the frame load
//   it (src/pages.js).
// - A bar above the frame always marks it as a mockup page, and NEXUS never asks for a sign-in inside it.
// - The view watches the frame. When it loads a second document, the mockup went to another page, which no header
//   covers: the view opens the mockup page again once and says that the mockup tried to open another page. The second
//   time it stops with "목업이 계속 다른 페이지를 열어요" and 다시 열기, which starts over.
// - A mockup that never drew (409 not_drawn) shows its name and the reason in place of the page (SCR-145#not-drawn).
//
// Its state lives in its nodes: the workbench keeps the same frame while the owner chooses tokens, and a new view of
// the screen, after a read that changed the data, makes a new frame.

import { diagramApi, pictureHref } from './address.js';
import { fill, h } from './dom.js';

export const FRAME_WORDS = Object.freeze({
  group: '떨어진 프레임에 연 목업 페이지',
  tag: 'sandbox',
  bar: '목업 페이지예요 · NEXUS는 이 안에서 로그인을 묻지 않아요. 다른 페이지로 가면 한 번 다시 열어요',
  reopened: '목업이 다른 페이지를 열려고 했어요.',
  stopped: '목업이 계속 다른 페이지를 열어요',
  again: '다시 열기',
});

// The mockup page's path (API-293).
export function pagePath(project, diagram) {
  return `${diagramApi(project, diagram)}/page`;
}

// The frame of diagram (API-265's Diagram) in a group with its bar, and its watcher.
export const PREVIEW_DEVICE_WIDTH = 824;

export function mockupFrame({ diagram, shell, review = null, large = false, onEscape }) {
  const path = pagePath(diagram.project, diagram.id);
  const subject = diagram.kind === 'wireframe_page' ? '와이어프레임' : '목업';
  const words = Object.fromEntries(Object.entries(FRAME_WORDS).map(([key, text]) => [key, text.replaceAll('목업', subject)]));
  const framedPath = path + (review ? '?review=1' : '?preview=1');
  const largeHref = pictureHref(diagram.project, diagram.part ?? '', diagram.stage ?? 'mockup', diagram.id) + '&preview=large';
  let frameWindow = null;
  let placing = false;
  let pins = [];
  let locateRequest = 0;
  let pendingLocate = null;
  const canFit = globalThis.CSS?.supports('zoom', 'calc(2px / 1px)') ?? false;
  let fit = canFit && !(large && globalThis.matchMedia?.('(width < 840px)').matches);
  let scale = 1;
  const channel = 'nexus-picture';
  const send = (type, fields) => frameWindow?.postMessage({ channel, type, ...fields }, '*');
  const show = () => send('show', { placing, pins });
  const receive = (event) => {
    if (!frameWindow || event.source !== frameWindow || event.origin !== 'null' || event.data?.channel !== channel) return;
    if (event.data.type === 'escape' && document.activeElement?.contentWindow === frameWindow) onEscape?.();
    if (event.data.type === 'scroll') {
      const { fraction, scrollable } = event.data;
      if (Number.isFinite(fraction) && fraction >= 0 && fraction <= 1) {
        scrollPosition.value = fraction;
        scrollPosition.hidden = scrollable !== true;
      }
    }
    if (event.data.type === 'point' && placing) review?.choosePoint(event.data);
    if (event.data.type === 'located' && pendingLocate !== null && event.data.request === pendingLocate) {
      pendingLocate = null;
      if (Number.isFinite(event.data.x)) slot.scrollLeft = Math.max(0, event.data.x * scale - slot.clientWidth / 2);
    }
  };
  const ready = (current) => {
    frameWindow = current;
    pendingLocate = null;
    review?.onReady(Boolean(current));
  };
  globalThis.addEventListener?.('message', receive);
  const notice = h('div', { class: 'frame-note' });
  const slot = h('div', { class: 'frame-slot' }, h('span', { class: 'sk frame', 'aria-hidden': 'true' }));
  const percent = h('output', { 'aria-label': subject + ' 배율' }, '100%');
  const scrollPosition = h('progress', { class: 'frame-scroll-position', max: '1', value: '0', 'aria-label': subject + ' 세로 스크롤 위치', hidden: true });
  const mode = (label, value) => h('button', { class: 'btn tertiary', type: 'button', 'aria-pressed': String(fit === value), disabled: value && !canFit,
    on: { click: () => { fit = value; resize(); } } }, label);
  const original = mode('100%', false);
  const fitted = mode('너비에 맞춤', true);
  const group = h('div', { class: 'isolated', 'data-preview-large': large ? '' : null, role: 'group', 'aria-label': words.group },
    h('div', { class: 'isobar' }, h('span', { class: 'tag gray' }, words.tag), h('span', {}, words.bar)),
    notice,
    h('div', { class: 'frame-controls', 'aria-label': subject + ' 미리보기 크기' }, original, fitted, percent,
      h('a', { class: 'btn tertiary', href: largeHref, target: '_blank', rel: 'noopener' }, '새 창에서 크게')),
    scrollPosition, slot);
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
  observer?.observe(slot);
  let gone = false;
  function resize() {
    if (!slot.clientWidth) return;
    scale = fit ? slot.clientWidth / PREVIEW_DEVICE_WIDTH : 1;
    if (fit) {
      slot.setAttribute('data-fit-width', '');
      slot.scrollLeft = 0;
    } else slot.removeAttribute('data-fit-width');
    percent.textContent = `${Math.round(scale * 100)}%`;
    original.setAttribute('aria-pressed', String(!fit));
    fitted.setAttribute('aria-pressed', String(fit));
  }

  // Reads the page's status, then frames it or says why not.
  async function open() {
    slot.replaceChildren(h('span', { class: 'sk frame', 'aria-hidden': 'true' }));
    const outcome = await shell.probe(review ? framedPath : path);
    if (gone) return;
    if (outcome.status === 200) return frame();
    if (outcome.status === 409) {
      slot.replaceChildren(h('div', { class: 'empty' }, h('h2', {}, diagram.name), h('p', { class: 'sec' }, shell.message(outcome.code ?? 'not_drawn'))));
      return;
    }
    if (outcome.status === 401 || outcome.status === 403 || outcome.failure === 'gate') return;
    if (outcome.status === 404) {
      slot.replaceChildren(h('div', { class: 'nt err', role: 'alert' }, h('div', { class: 'b' }, h('b', {}, shell.message(outcome.code))),
        h('button', { type: 'button', class: 'btn tertiary sm', on: { click: () => shell.reload() } }, '새로 고침')));
      return;
    }
    fill(slot, shell.errorNotice(outcome, open));
  }

  // The frame, and its watch: the first load is the mockup page's own; any later one is another document.
  function frame() {
    let own = true;
    let reopened = false;
    const iframe = h('iframe', {
      class: 'mock', src: framedPath, sandbox: 'allow-scripts', title: diagram.name, referrerpolicy: 'no-referrer',
    });
    iframe.addEventListener('load', () => {
      if (own) {
        own = false;
        ready(iframe.contentWindow);
        send('measure');
        if (review) show();
        if (large) group.scrollIntoView({ block: 'start' });
        return;
      }
      ready(null);
      scrollPosition.hidden = true;
      if (!reopened) {
        reopened = true;
        notice.replaceChildren(h('div', { class: 'nt warn', role: 'status' }, h('div', { class: 'b' }, h('b', {}, words.reopened))));
        own = true;
        iframe.setAttribute('src', framedPath);
        return;
      }
      stop();
    });
    slot.replaceChildren(iframe);
    resize();
  }

  function stop() {
    notice.replaceChildren();
    slot.replaceChildren(h('div', { class: 'nt warn', role: 'alert' },
      h('div', { class: 'b' }, h('b', {}, words.stopped)),
      h('button', { type: 'button', class: 'btn tertiary sm', on: { click: () => open() } }, words.again)));
  }

  open();
  return {
    element: group,
    review(wanted, markers) {
      placing = wanted;
      pins = markers.map(({ x, y, screen, label, author, state }) => ({ x, y, screen, label, author, state }));
      show();
    },
    locate(pin) {
      pendingLocate = ++locateRequest;
      send('locate', { x: pin.x, y: pin.y, screen: pin.screen, request: pendingLocate });
    },
    // Ends the watch when the view that holds the frame is drawn again.
    end() {
      gone = true;
      frameWindow = null;
      observer?.disconnect();
      globalThis.removeEventListener?.('message', receive);
    },
  };
}
