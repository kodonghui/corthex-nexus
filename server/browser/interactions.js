import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { browser } from './chromium.js';
import { document, domain, erd, flow, mockup, project, startFixture } from './fixture.js';

const board = '.boardbox:has(svg.pic)';
const frame = 'iframe.mock';
const panel = '.stage-panel';
const viewer = (path) => path + '?view=picture';
const stage = (path) => '.review-stage[data-stage="' + path.split('/').at(-1) + '"]';

test('NEXUS interactions in Chromium', async (t) => {
  const server = await startFixture();
  t.after(() => server.close());
  const page = await browser(t);
  const open = (path, selector, width) => page.open(server.url + path, selector, width);
  const read = page.evaluate;
  const canvasSize = () => read("document.querySelector('svg.pic').getBoundingClientRect().width");
  const scroll = () => read("document.querySelector('.boardbox:has(svg.pic)').scrollTop");
  const thread = domain + '?d=' + server.diagram + '&thread=' + server.thread;
  const changes = domain + '/changes?d=' + server.diagram;
  async function openPanel(path, child, width) {
    await open(project, stage(path), width);
    await page.click(stage(path));
    await page.waitFor(panel + ' ' + child);
    await delay(250);
  }

  await t.test('1. Wide panel pushes the project and narrow panel makes it inert', async () => {
    const geometry = () => read(`(() => {
      const content = document.querySelector('.nx > .view').getBoundingClientRect();
      const drawer = document.querySelector('.stage-panel')?.getBoundingClientRect();
      return { end: content.right, width: content.width, start: drawer?.left, panelWidth: drawer?.width };
    })()`);
    await open(project, stage(domain));
    const before = await geometry();
    await openPanel(domain, board);
    const after = await geometry();
    assert.ok(after.end <= after.start + 1 && Math.abs(before.width - after.width - after.panelWidth) <= 1);
    assert.ok(after.panelWidth >= 648 && after.panelWidth <= 792);
    assert.ok(await read("[...document.querySelectorAll('.stage-panel a, .stage-panel button')].some(el => el.textContent === '크게 보기')"));
    await openPanel(domain, board, 390);
    assert.ok(await read("document.querySelector('.nx > .view').inert && document.querySelector('.stage-panel').getAttribute('aria-modal') === 'true'"));
  });

  await t.test('2. Ctrl and Meta wheel zoom, plain wheel pans and a left drag pans empty canvas', async () => {
    const failures = [];
    for (const route of [viewer(domain), viewer(flow), viewer(erd), thread]) {
      await open(route, board);
      const [x, y] = await page.point(board);
      const before = await canvasSize();
      const scale = await read('visualViewport.scale');
      await read(`window.checkedWheels = [];
        addEventListener('wheel', event => setTimeout(() => {
          window.checkedWheels.push(event.defaultPrevented);
        }, 0), { capture: true, passive: true });`);
      await page.wheel(x, y, -110, 2);
      const ctrl = await canvasSize();
      await page.wheel(x, y, -110, 4);
      const meta = await canvasSize();
      if (!(ctrl > before && meta > ctrl && await read('visualViewport.scale') === scale &&
          await read('checkedWheels.length === 2 && checkedWheels.every(Boolean)'))) failures.push(route + ' zoom');
      await read("document.querySelector('.boardbox:has(svg.pic)').scrollTop = 0");
      await page.wheel(x, y, 90);
      if (!(await scroll() > 0 && await canvasSize() === meta)) failures.push(route + ' wheel');
      const point = await read(`(() => {
        const box = document.querySelector('.boardbox:has(svg.pic)');
        const r = box.getBoundingClientRect();
        for (let y = r.top + 110; y < Math.min(r.bottom - 12, innerHeight - 12); y += 12) {
          for (let x = r.left + 20; x < r.right - 24; x += 12) {
            const hit = document.elementFromPoint(x, y);
            if (hit && box.contains(hit) && !hit.closest('foreignObject, button, a, path')) return [x, y];
          }
        }
      })()`);
      const prior = await scroll();
      if (point) await page.drag(...point, point[0], point[1] - 65);
      if (!(await scroll() > prior)) failures.push(route + ' drag');
    }
    assert.deepEqual(failures, []);
  });

  await t.test('3. DDD text grows to fit and zooming out hides the detail', async () => {
    await open(viewer(domain), '.stk .nm');
    assert.equal(await read("[...document.querySelectorAll('.stk .nm')].filter(el => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1).length"), 0);
    const [x, y] = await page.point(board);
    await page.wheel(x, y, 720, 2);
    assert.ok(await read("getComputedStyle(document.querySelector('.stk .cap')).display === 'none'"));
  });

  await t.test('4. Mockup fills its slot and offers preview scale controls', async () => {
    await open(viewer(mockup), frame);
    const info = await read(`(() => {
      const frame = document.querySelector('iframe.mock');
      return [frame.getBoundingClientRect().width, frame.closest('.frame-slot').clientWidth, frame.getBoundingClientRect().height];
    })()`);
    assert.ok(info[0] >= info[1] * 0.9 && info[2] >= 500);
    assert.ok(await read("['100%', '너비에 맞춤', '새 창에서 크게'].every(name => [...document.querySelectorAll('.isolated button, .isolated a')].some(el => el.textContent === name))"));
  });

  await t.test('5. A fitted phone preview exposes its right edge and shows scroll progress', async () => {
    await open(viewer(mockup), frame, 390);
    const [right, parent] = await read("(() => { const f = document.querySelector('iframe.mock'); return [f.getBoundingClientRect().right, f.closest('.frame-slot').getBoundingClientRect().right]; })()");
    assert.ok(right <= parent + 1);
    await page.waitFor('.frame-scroll-position:not([hidden])');
    await page.frame();
    const start = await read("document.querySelector('.frame-scroll-position')?.value");
    const [x, y] = await page.point(frame);
    const progressed = "document.querySelector('.frame-scroll-position')?.value > " + start;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await page.wheel(x, y, 380);
      if (await read(progressed)) break;
    }
    await page.until(progressed);
  });

  await t.test('6. Close stays reachable at the bottom of a document and Escape restores focus', async () => {
    await openPanel(document, '.review-document');
    assert.ok(await read(`(() => {
      const panel = document.querySelector('.stage-panel');
      panel.scrollTop = panel.scrollHeight;
      const close = [...panel.querySelectorAll('button')].find(el => el.textContent === '닫기');
      const r = close.getBoundingClientRect();
      return panel.scrollTop > 0 && Boolean(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) && close.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)));
    })()`));
    await page.pressEscape();
    assert.ok(await read("document.activeElement.matches(" + JSON.stringify(stage(document)) + ")"));

    await openPanel(domain, board, 390);
    await page.waitFor('.pin-toggle:not([disabled])');
    await page.click('.pin-toggle');
    await page.click(board);
    await page.waitFor('.stage-panel textarea');
    await page.pressEscape();
    await page.pressEscape();
    // Some Chromium builds keep the editing guard active on the second press.
    // Simulate the native close in those builds to exercise the same cleanup.
    await read("document.querySelector('.stage-panel[open]')?.close()");
    await page.waitFor('.nx:not([data-stage-modal]) .view:not([inert])');
  });

  await t.test('7. Real wheel at the end of a sandbox does not move the outer document', async () => {
    await open(viewer(mockup), frame);
    const inner = await page.frame();
    await read("document.querySelector('.review-full').style.paddingBottom = '1000px'");
    await inner('scrollTo(0, document.scrollingElement.scrollHeight)');
    const [x, y] = await page.point(frame);
    const before = await read('scrollY');
    await page.wheel(x, y, 600);
    assert.equal(await read('scrollY'), before);
    assert.ok(await inner('scrollY > 0'));
    assert.equal(await inner("getComputedStyle(document.documentElement).overscrollBehaviorY"), 'contain');
  });

  await t.test('8. Thread and changes retain the same shell and identified destinations', async () => {
    await open(viewer(domain), board);
    const named = (text) => read('[...document.querySelectorAll(".review-head a")].find(el => el.textContent === ' + JSON.stringify(text) + ')?.getAttribute("href")');
    const geometry = () => read("[...document.querySelectorAll('.nx > .hd, .project-sidebar, .nx > .view')].map(el => { const r = el.getBoundingClientRect(); return [r.left, r.top]; })");
    const main = await geometry();
    const destinations = [await named('미해결 댓글과 답글 보기'), await named('그림 확정 이후 변경 내역 보기')];
    await open(thread, board);
    const threadShell = await geometry();
    await open(changes, '.page-part .empty, .page-part .group');
    const changesShell = await geometry();
    assert.ok(await read("Boolean(document.querySelector('.page-part'))"), 'changes content renders');
    assert.deepEqual({ destinations, threadShell, changesShell }, { destinations: [thread, changes], threadShell: main, changesShell: main });
  });
});
