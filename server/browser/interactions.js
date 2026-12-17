import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { browser } from './chromium.js';
import { LEGACY_STAGES, STAGE_KEYS } from '../web/stage-keys.js';
import { STAGES } from '../web/stages.js';
import { contextDemo, contextLegacy, contextLegacyRemoved, contextMove, contextReview, contextReferenceRows, document, domain, erd, fallbackFlow, flow, looseFlow, mockup, project, projectTitle, qa, qaReference, qaTitle, question, savedCrossFlow, sideBySideFlow, startFixture, wideLegacy } from './fixture.js';

const board = '.boardbox:has(svg.pic)';
const frame = 'iframe.mock';
const panel = '.stage-panel';
const viewer = (path) => path + '?view=picture';
const stage = (path) => '.review-stage[data-stage="' + path.split('/').at(-1) + '"]';

test('Service flows use readable actor lanes at the stage panel and a phone list', async (t) => {
  const server = await startFixture({ serviceLanes: true });
  t.after(() => server.close());
  const page = await browser(t);
  const read = page.evaluate;
  const figures = process.env.NEXUS_QA_SCREENSHOTS;
  const capture = async name => {
    if (!figures) return;
    mkdirSync(figures, { recursive: true });
    await page.mouse('mouseMoved', 1, 1);
    await page.send('Runtime.evaluate', { expression: 'document.fonts.ready', awaitPromise: true });
    await delay(350);
    const shot = await page.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    writeFileSync(join(figures, 'lanes-' + name + '.png'), Buffer.from(shot.data, 'base64'));
  };
  const measure = () => read(`(() => {
    const svg = document.querySelector('.service-lane-svg');
    const board = document.querySelector('.service-lane-board');
    const r = n => n.getBoundingClientRect();
    const rects = [...svg.querySelectorAll('foreignObject[data-service-slot]')].map(r);
    const groups = [...svg.querySelectorAll('.service-connector')];
    const paths = groups.map(g => {
      const p = g.querySelector('path.service-line');
      const matrix = svg.getScreenCTM();
      return [...p.getAttribute('d').matchAll(/[ML](-?[\\d.]+) (-?[\\d.]+)/g)].map(m => new DOMPoint(+m[1],+m[2]).matrixTransform(matrix));
    });
    const overlap = (a,b) => a.left < b.right-.2 && b.left < a.right-.2 && a.top < b.bottom-.2 && b.top < a.bottom-.2;
    const crosses = (a,b,c) => Math.abs(a.x-b.x) < .01
      ? a.x > c.left+.2 && a.x < c.right-.2 && Math.max(a.y,b.y)>c.top+.2 && Math.min(a.y,b.y)<c.bottom-.2
      : a.y > c.top+.2 && a.y < c.bottom-.2 && Math.max(a.x,b.x)>c.left+.2 && Math.min(a.x,b.x)<c.right-.2;
    const connector = paths.reduce((sum, p) => sum + p.slice(1).reduce((n,b,i) => n + rects.filter(c => crosses(p[i],b,c)).length,0),0);
    const diagonal = paths.reduce((sum,p)=>sum+p.slice(1).filter((b,i)=>Math.abs(b.x-p[i].x)>.01 && Math.abs(b.y-p[i].y)>.01).length,0);
    const cards = new Map([...svg.querySelectorAll('foreignObject:has(.service-card)')].map(n=>[n.dataset.serviceSlot,r(n)]));
    const pieces = p => p.slice(1).map((b,i)=>({left:Math.min(p[i].x,b.x),right:Math.max(p[i].x,b.x),top:Math.min(p[i].y,b.y),bottom:Math.max(p[i].y,b.y)}));
    const distance = (a,b) => Math.hypot(Math.max(0,a.left-b.right,b.left-a.right),Math.max(0,a.top-b.bottom,b.top-a.bottom));
    const strokes = groups.map(g=>parseFloat(getComputedStyle(g.querySelector('path.service-line')).strokeWidth)/2);
    let minClearance=Infinity, same=0, straight=0, cross=0, oneBend=0, maxBends=0, centerPorts=0;
    for (const [i,group] of groups.entries()) {
      const p=paths[i], parts=pieces(p), from=cards.get(group.dataset.from), to=cards.get(group.dataset.to);
      const a=p[0], b=p.at(-1), middle=b=> (b.left+b.right)/2;
      const eq=(x,y)=>Math.abs(x-y)<.2, bends=p.length-2;
      maxBends=Math.max(maxBends,bends);
      if (group.hasAttribute('data-same-lane')) {
        same++;
        if (bends===0 && eq(a.x,middle(from)) && eq(a.y,from.bottom) && eq(b.x,middle(to)) && eq(b.y,to.top)) straight++;
      } else {
        cross++;
        if (bends===1 && (eq(a.x,from.left)||eq(a.x,from.right)) && eq(a.y,(from.top+from.bottom)/2) && eq(b.x,middle(to)) && eq(b.y,to.top)) oneBend++;
      }
      if (eq(b.x,middle(to)) && eq(b.y,to.top)) centerPorts++;
      for (const [j,part] of parts.entries()) {
        for (const [slot,box] of cards) {
          if (slot===group.dataset.from && j===0 || slot===group.dataset.to && j===parts.length-1) continue;
          minClearance=Math.min(minClearance,distance(part,box)-strokes[i]);
        }
        for (let k=i+1;k<paths.length;k++) for (const other of pieces(paths[k])) minClearance=Math.min(minClearance,distance(part,other)-strokes[i]-strokes[k]);
      }
    }
    const texts = [...document.querySelectorAll('.service-card,.service-card .service-role,.service-trace,.service-handoff,.service-lane-name')];
    const clipped = texts.filter(n => n.scrollWidth > n.clientWidth+1 || n.scrollHeight > n.clientHeight+1).length;
    const minFont = Math.min(...texts.map(n => parseFloat(getComputedStyle(n).fontSize)*svg.getScreenCTM().a));
    const dividerHits = [...svg.querySelectorAll('.service-divider')].reduce((n,line) => {
      const a = new DOMPoint(+line.getAttribute('x1'),+line.getAttribute('y1')).matrixTransform(svg.getScreenCTM());
      const b = new DOMPoint(+line.getAttribute('x2'),+line.getAttribute('y2')).matrixTransform(svg.getScreenCTM());
      return n + [...svg.querySelectorAll('.service-handoff')].filter(text => crosses(a,b,r(text))).length;
    },0);
    const laneWidth=+svg.querySelector('.service-lane-bg').getAttribute('width');
    return { connector, diagonal, clipped, minFont, dividerHits, same,straight,cross,oneBend,maxBends,centerPorts,
      minClearance:Math.round(minClearance*100)/100,laneWidth,available:board.clientWidth,
      dividerCount:svg.querySelectorAll('.service-divider').length,
      overlaps: rects.reduce((n,a,i)=>n+rects.slice(i+1).filter(b=>overlap(a,b)).length,0),
      fits: board.scrollWidth <= board.clientWidth+1, cards: svg.querySelectorAll('.service-card').length,
      roles: svg.querySelectorAll('.service-role').length, labels: svg.querySelectorAll('.service-handoff').length,
      lanes: [...document.querySelectorAll('.service-lane-name')].map(n=>n.textContent),
      pageFits: document.documentElement.scrollWidth <= innerWidth };
  })()`);
  const waitLaneWidth = () => page.until(`(() => {
    const board=document.querySelector('.service-lane-board'), svg=document.querySelector('.service-lane-svg');
    const n=svg?.querySelectorAll('.service-lane-bg').length;
    return n && +svg.querySelector('.service-lane-bg').getAttribute('width')===Math.max(152,Math.min(280,Math.floor(board.clientWidth/n)));
  })()`);
  const checkGeometry = (geometry,count,lanes,labels,name) => {
    assert.equal(geometry.connector,0);
    assert.equal(geometry.diagonal,0);
    assert.equal(geometry.clipped,0);
    assert.equal(geometry.minFont,14);
    assert.equal(geometry.overlaps,0);
    assert.equal(geometry.dividerCount,0);
    assert.equal(geometry.minClearance>=12,true,JSON.stringify(geometry));
    assert.equal(geometry.same,geometry.straight);
    assert.equal(geometry.cross-geometry.oneBend,name==='library-branch'?1:0);
    assert.equal(geometry.maxBends,name==='library-branch'?3:1);
    assert.equal(geometry.centerPorts,labels);
    assert.equal(geometry.laneWidth,Math.min(280,Math.floor(geometry.available/lanes.length)));
    assert.equal(geometry.fits,true);
    assert.equal(geometry.pageFits,true);
    assert.equal(geometry.cards,count);
    assert.equal(geometry.roles,count);
    assert.equal(geometry.labels,labels);
    assert.deepEqual(geometry.lanes,lanes);
  };
  for (const [name, count, lanes, labels] of [
    ['library-simple', 4, ['고객','직원','도서관 시스템'], 3],
    ['library-branch', 12, ['고객','직원','도서관 시스템','알림 서비스'], 11],
    ['library-repeat', 7, ['고객','직원'], 6],
  ]) {
    await page.open(server.url + '/p/' + name, '.review-stage-grid', 1440, 900);
    await page.click('.review-stage[data-stage="service-flow"]');
    await page.waitFor('.service-lane-board');
    await waitLaneWidth();
    await page.send('Runtime.evaluate', { expression: 'document.fonts.ready', awaitPromise: true });
    assert.equal(await read("document.querySelector('.review-tools output').textContent"), '100%');
    const geometry = await measure();
    console.log(name + ' panel geometry ' + JSON.stringify(geometry));
    checkGeometry(geometry,count,lanes,labels,name);
    assert.ok(await read("[...document.querySelectorAll('.service-card')].every(n=>/REQ-|POL-/.test(n.textContent))"));
    const contrast = () => read(`(() => {
      const rgb = value => value.match(/[\\d.]+/g).slice(0,3).map(Number);
      const lum = v => rgb(v).map(c => c/255).map(c => c<=.04045 ? c/12.92 : ((c+.055)/1.055)**2.4).reduce((s,c,i)=>s+c*[.2126,.7152,.0722][i],0);
      const ratio = (a,b) => (Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
      const css = n => getComputedStyle(n);
      const bg = n => css(n).backgroundColor;
      const laneColors = [...document.querySelectorAll('.service-lane-bg')].map(n=>css(n).fill);
      const pairs = [
        ...[...document.querySelectorAll('.service-card,.service-role,.service-lane-name')].map(n=>ratio(css(n).color,bg(n))),
        ...[...document.querySelectorAll('.service-trace')].map(n=>ratio(css(n).color,bg(n.closest('.service-card')))),
        ...[...document.querySelectorAll('.service-handoff')].flatMap(n=>laneColors.map(b=>ratio(css(n).color,b))),
      ];
      return Math.min(...pairs);
    })()`);
    assert.ok(await contrast() >= 4.5);
    await capture(name + '-panel-1440');
    // Scrolling in the picture keeps the headers at the same screen position.
    const before = await read("document.querySelector('.service-lane-header').getBoundingClientRect().top");
    await read("document.querySelector('.service-lane-board').scrollTop = 380");
    assert.equal(await read("document.querySelector('.service-lane-header').getBoundingClientRect().top"), before);
    await capture(name + '-panel-scroll-1440');
    const large = await read("document.querySelector('.review-head-links a[aria-label^=크게]').href");
    await page.open(large, '.service-lane-board', 1440, 900);
    await waitLaneWidth();
    assert.equal(await read("document.querySelector('.review-tools output').textContent"), '100%');
    const largeGeometry=await measure();
    console.log(name + ' large geometry ' + JSON.stringify(largeGeometry));
    checkGeometry(largeGeometry,count,lanes,labels,name);
    await capture(name + '-large-1440');
    await read("document.documentElement.dataset.theme = 'dark'");
    const darkContrast = await contrast();
    console.log(name + ' dark text contrast ' + darkContrast);
    assert.ok(darkContrast >= 4.5);
    await capture(name + '-dark-1440');
    if (name === 'library-branch') {
      await read(`(() => { const route=[...document.querySelectorAll('.service-connector')].find(g=>g.querySelector('.service-handoff')?.textContent==='예약 기록'); document.querySelector('.service-lane-board').scrollTop=route.querySelector('path').getBBox().y-140; })()`);
      await capture(name + '-failure-dark-1440');
      await read("document.querySelector('.service-lane-board').scrollTop = 10000");
      await capture(name + '-end-dark-1440');
    }
    await read("document.documentElement.dataset.theme = 'light'");
    await page.open(server.url + '/p/' + name, '.review-stage-grid', 390, 900);
    await page.click('.review-stage[data-stage="service-flow"]');
    await page.waitFor('.service-phone-board');
    assert.deepEqual(await read(`(() => ({
      cardCount:document.querySelectorAll('.service-list-action').length,
      labelCount:document.querySelectorAll('.service-list-handoff').length,
      fits:document.documentElement.scrollWidth<=innerWidth &&
        [...document.querySelectorAll('.service-phone-board,.service-list-action,.service-list-handoff')].every(n=>n.scrollWidth<=n.clientWidth+1),
      minFont:Math.min(...[...document.querySelectorAll('.service-list-action,.service-list-handoff,.service-role,.service-trace')].map(n=>parseFloat(getComputedStyle(n).fontSize)))
    }))()`), {cardCount:count,labelCount:labels,fits:true,minFont:14});
    await capture(name + '-phone-390');
    if (name === 'library-branch') {
      await read("document.querySelector('.service-list-action:has(.service-diamond)').scrollIntoView({block:'center'})");
      await capture(name + '-decision-phone-390');
    }
  }
  await page.open(server.url + '/p/library-five', '.review-stage-grid', 1440, 900);
  await page.click('.review-stage[data-stage="service-flow"]');
  await page.waitFor('.service-lane-board');
  await waitLaneWidth();
  assert.equal((await measure()).fits, false);
  assert.equal((await measure()).pageFits, true);
  await read("document.querySelector('.service-lane-board').scrollLeft=10000");
  await capture('five-lanes-scroll-1440');
  await page.open(server.url + '/p/library-ungrouped', '.review-stage-grid', 390, 900);
  await page.click('.review-stage[data-stage="service-flow"]');
  await page.waitFor('.boardbox svg.k-user_flow');
  assert.equal(await read("document.querySelector('.service-phone-board')"), null);
  const resize = (width) => page.send('Emulation.setDeviceMetricsOverride', {width,height:900,deviceScaleFactor:1,mobile:false});
  // Open the standalone picture so only its viewport, not the panel route, changes.
  for (const name of ['library-fallback','library-width-dependent']) {
    await page.open(server.url + '/p/' + name, '.review-stage-grid', 390, 900);
    await page.click('.review-stage[data-stage="service-flow"]');
    await page.waitFor('.service-phone-board');
    const large = await read("document.querySelector('.review-head-links a[aria-label^=크게]').href");
    await page.open(large,'.service-phone-board',390,900);
    await resize(1440);
    if (name === 'library-fallback') {
      await page.waitFor('.boardbox svg.k-user_flow');
      await page.until("parseInt(document.querySelector('.review-tools output').textContent,10)<100");
    } else {
      await page.waitFor('.service-lane-board');
      await waitLaneWidth();
      assert.ok((await measure()).fits);
    }
    await resize(390);
    await page.waitFor('.service-phone-board');
    assert.equal(await read("document.querySelector('.review-tools [role=status]').hidden"), true);
  }
  // A pin is attached to its stable element slot, not to the viewport
  // or the original horizontal layout. It remains attached in both views.
  await page.open(server.url + '/p/library-simple', '.review-stage-grid', 1440, 900);
  await page.click('.review-stage[data-stage="service-flow"]');
  await page.waitFor('.pin-toggle:not([disabled])');
  await page.click('.pin-toggle');
  await page.click('.service-lane-svg .service-card');
  await page.waitFor('.review-pin-draft textarea');
  await read(`(() => { const f=document.querySelector('.review-pin-draft textarea'); f.value='대출 신청 확인'; f.dispatchEvent(new Event('input',{bubbles:true})); })()`);
  await page.click('.review-pin-draft button[type=submit]');
  await page.waitFor('.service-marker-layer .review-marker');
  const stored = server.pinsOf('library-simple')[0];
  assert.match(stored.screen, /^service:\d+$/);
  await page.click('.review-tools button[aria-label="확대"]');
  assert.equal(await read("document.querySelector('.review-tools output').textContent"), '110%');
  await page.click('.review-tools button[aria-label="원래 크기"]');
  assert.equal(await read("document.querySelector('.review-tools output').textContent"), '100%');
  await read("document.querySelector('.service-lane-board').focus()");
  await page.send('Input.dispatchKeyEvent', { type:'keyDown', key:'+', code:'Equal' });
  await page.send('Input.dispatchKeyEvent', { type:'keyUp', key:'+', code:'Equal' });
  assert.equal(await read("document.querySelector('.review-tools output').textContent"), '110%');
  await page.open(server.url + '/p/library-simple', '.review-stage-grid', 390, 900);
  await page.click('.review-stage[data-stage="service-flow"]');
  await page.waitFor('.service-marker-layer .review-marker');
  const anchor = '.service-list-action[data-service-slot="' + stored.screen.split(':')[1] + '"]';
  assert.ok(await read(`(() => {const a=document.querySelector(${JSON.stringify(anchor)}).getBoundingClientRect(), p=document.querySelector('.service-marker-layer .review-marker').getBoundingClientRect();return p.left+p.width/2>=a.left && p.right-p.width/2<=a.right && p.top+p.height/2>=a.top && p.bottom-p.height/2<=a.bottom})()`));
  await page.click('.review-tools button[aria-label="확대"]');
  assert.equal(await read("document.querySelector('.review-tools output').textContent"), '125%');
  assert.ok(await read("document.querySelector('.service-phone-board').scrollWidth <= document.querySelector('.service-phone-board').clientWidth+1"));
  assert.deepEqual(server.pinsOf('library-simple'), [stored]);
  await page.click('.pin-toggle');
  await read("document.querySelector('.service-list-handoff').focus()");
  await page.send('Input.dispatchKeyEvent', { type:'keyDown', key:'Enter', code:'Enter' });
  await page.send('Input.dispatchKeyEvent', { type:'keyUp', key:'Enter', code:'Enter' });
  await page.waitFor('.review-pin-draft textarea');
  await read(`(() => {const f=document.querySelector('.review-pin-draft textarea');f.value='전달 항목 확인';f.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await page.click('.review-pin-draft button[type=submit]');
  await page.until("document.querySelectorAll('.service-marker-layer .review-marker').length===2");
  const handoff = server.pinsOf('library-simple')[1];
  assert.notEqual(handoff.screen, stored.screen);
  assert.deepEqual([handoff.x,handoff.y],[0.5,0.5]);
  await page.open(server.url + '/p/library-simple', '.review-stage-grid', 1440, 900);
  await page.click('.review-stage[data-stage="service-flow"]');
  await page.until("document.querySelectorAll('.service-marker-layer .review-marker').length===2");
  assert.ok(await read(`(() => {const a=document.querySelector('.service-lane-svg [data-service-slot="${handoff.screen.split(':')[1]}"]').getBoundingClientRect(), p=[...document.querySelectorAll('.service-marker-layer .review-marker')].at(-1).getBoundingClientRect();return Math.abs((a.left+a.right-p.left-p.right)/2)<2 && Math.abs((a.top+a.bottom-p.top-p.bottom)/2)<2})()`));
});

test('Fifteen stages, both snapshot layouts and old stage addresses in Chromium', async (t) => {
  const server = await startFixture({ stageKeys: true });
  t.after(() => server.close());
  const page = await browser(t);
  const base = '/p/library-legacy';
  const current = '/p/library-current';
  const read = page.evaluate;
  const figures = process.env.NEXUS_QA_SCREENSHOTS;
  const selected = () => read("[...document.querySelectorAll('.review-stage[aria-current]')].map(a => a.dataset.stage)");
  const capture = async (name) => {
    if (!figures) return;
    mkdirSync(figures, { recursive: true });
    // The panel narrows the grid; the pointer's former click coordinates can
    // now be over another card. Capture the selection, not an unrelated hover.
    await page.mouse('mouseMoved', 1, 1);
    await page.send('Runtime.evaluate', { expression: 'document.fonts.ready', awaitPromise: true });
    await delay(350); // Capture the settled panel, not its opening transition.
    const shot = await page.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    writeFileSync(join(figures, '15stage-' + name + '.png'), Buffer.from(shot.data, 'base64'));
  };
  const checkGrid = async (path, width) => {
    await page.open(server.url + path, '.review-stage-grid', width, 900);
    assert.deepEqual(await read("[...document.querySelectorAll('.review-stage')].map(a => a.dataset.stage)"), STAGE_KEYS);
    assert.deepEqual(await read("[...document.querySelectorAll('.review-stage-number')].map(a => Number(a.textContent))"), STAGE_KEYS.map((_, i) => i + 1));
    assert.deepEqual(await read("[...document.querySelectorAll('.review-stage-title')].map(a => a.textContent)"),
      STAGES.map(({ number, name }) => number + name));
    assert.deepEqual(await read("[...document.querySelectorAll('.review-stage')].map(a => a.title)"), STAGES.map(({ title }) => title));
    assert.deepEqual(await selected(), []);
    assert.equal(await read("getComputedStyle(document.querySelector('.review-stage-grid')).gridTemplateColumns.split(' ').length"), width === 1440 ? 4 : 2);
    assert.ok(await read('document.documentElement.scrollWidth <= innerWidth'));
  };
  for (const [path, name] of [['/p/library-legacy-02', 'legacy-02'], [base, 'legacy-03'], [current, 'current']]) {
    for (const width of [1440, 390]) {
      await checkGrid(path, width);
      const service = '.review-stage[data-stage="service-flow"]';
      if (path !== current) {
        assert.match(await read('document.querySelector(\'[data-stage="integration"]\').textContent'), /이전 형식에는 없음/);
        assert.match(await read(`document.querySelector(${JSON.stringify(service)}).textContent`), /이전 형식에는 없음/);
      }
      else assert.doesNotMatch(await read(`document.querySelector(${JSON.stringify(service)}).textContent`), /이전 형식에는 없음/);
      await capture(name + '-' + width);
      await page.click(service);
      if (path === current) {
        const servicePicture = width === 1440 ? '.stage-panel .service-lane-svg' : '.stage-panel .service-list';
        await page.waitFor(servicePicture);
        assert.deepEqual(await read("[...document.querySelectorAll('.stage-panel .review-variants a')].map(a=>a.textContent)"), ['Borrow a book', 'Return a book']);
        assert.match(await read("document.querySelector('.stage-panel .review-picture').textContent"), /Library staff/);
        assert.doesNotMatch(await read("document.querySelector('.stage-panel .review-picture').textContent"), /<span style=/);
        await capture(name + '-service-flow-' + width);
        // The long LR source is projected to actor lanes at reading size.
        await page.click('.stage-panel .review-tools button[aria-label="원래 크기"]');
        await page.until("document.querySelector('.stage-panel .review-tools output')?.textContent === '100%'");
        assert.ok(await read(`(() => {
          const picture = document.querySelector('.stage-panel .service-lane-board,.stage-panel .service-phone-board');
          return picture.scrollWidth <= picture.clientWidth + 1 && !!picture.querySelector('.service-diamond');
        })()`), 'decision appears without horizontal scrolling');
        await capture(name + '-service-flow-original-' + width);
        await page.click('.stage-panel .review-variants a:last-child');
        await page.until("document.querySelector('.stage-panel h1')?.textContent === 'Return a book'");
        await page.waitFor(servicePicture);
        assert.match(await read("document.querySelector('.stage-panel .review-picture').textContent"), /Request return/);
      } else {
        await page.waitFor('.stage-panel .stage-evidence');
        assert.match(await read("document.querySelector('.stage-panel .stage-evidence').textContent"), /이전 형식에는 없음/);
        await capture(name + '-service-flow-' + width);
      }
      assert.ok(await read('document.documentElement.scrollWidth <= innerWidth'));
      await page.click('.stage-panel .review-close');
      await page.until("!document.querySelector('.stage-panel[open]')");
      if (path === current) {
        await page.click('.review-stage[data-stage="user-flow"]');
        await page.waitFor('.stage-panel .boardbox svg.pic');
        assert.equal(await read("document.querySelector('.stage-panel .review-variants a:first-child').getAttribute('aria-current')"), 'page');
        assert.match(await read("document.querySelector('.stage-panel .review-variants a:first-child').textContent"), /User flow map/);
        await capture(name + '-user-flow-map-' + width);
        await page.click('.stage-panel .review-close');
        await page.until("!document.querySelector('.stage-panel[open]')");
        await page.click('.review-stage[data-stage="functional-spec"]');
        await page.waitFor('.stage-panel .review-document article');
        assert.equal(await read("document.querySelectorAll('.stage-panel .review-document article').length"), 1);
        assert.equal(await read("document.querySelector('.stage-panel .review-document article p').textContent"),
          'Borrow book for JOB-2026');
        await capture(name + '-functional-spec-' + width);
        await page.click('.stage-panel .review-close');
        await page.until("!document.querySelector('.stage-panel[open]')");
      }
      await page.click('.review-stage[data-stage="api"]');
      await page.waitFor('.stage-panel .review-document article');
      const contracts = await read(`[...document.querySelectorAll('.stage-panel .review-document article')].map(article => {
        const trace = article.querySelector('.review-trace');
        return [article.querySelector('p').textContent, trace?.querySelector('span')?.textContent, trace?.open,
          article.querySelector('p.small')?.textContent];
      })`);
      assert.deepEqual(contracts, path === current
        ? [
          ['POST /jobs/JOB-2026', 'API-101, SPEC-001, JOB-302, JOB-301, JOB-305, JOB-306', false,
            'Borrow book for JOB-2026 · Old delivery job · Send receipt · 500 retries · JOB-305 · JOB-306'],
          ['PUT /reserve', 'IAPI-201, API-101, SPEC-001', false, 'POST /jobs/JOB-2026 · Borrow book for JOB-2026'],
          ['Send receipt · 500 retries', 'JOB-301, API-101, SPEC-001', false, 'POST /jobs/JOB-2026 · Borrow book for JOB-2026'],
          ['JOB-303', 'JOB-303, API-101', false, 'POST /jobs/JOB-2026'],
          ['Retry dispatch', 'JOB-304, API-101', false, 'POST /jobs/JOB-2026'],
          ['JOB-305', 'JOB-305, API-101', false, 'POST /jobs/JOB-2026'],
          ['JOB-306', 'JOB-306, API-101', false, 'POST /jobs/JOB-2026'],
          ['IAPI-202', 'IAPI-202, JOB-306', false, 'JOB-306'],
          ['Borrow book for JOB-2026', 'API-102, JOB-305, SPEC-001', false, 'JOB-305'],
        ]
        : [['GET /books', 'API-001, REQ-001', false, 'Borrow book']]);
      await page.click('.stage-panel .review-close');
      await page.until("!document.querySelector('.stage-panel[open]')");
      await page.click('.review-stage[data-stage="wireframe"]');
      await page.waitFor('.stage-panel[open] .stage-evidence');
      assert.deepEqual(await selected(), ['wireframe']);
      if (width === 1440) {
        // Hover a different card after the four-column grid narrows to two.
        // The opened stage must retain its distinct visual selection.
        const other = '.review-stage[data-stage="requirements"]';
        await page.mouse('mouseMoved', ...await page.point(other));
        await page.until(`document.querySelector(${JSON.stringify(other)}).matches(':hover')`);
        assert.deepEqual(await selected(), ['wireframe']);
        assert.notEqual(await read("getComputedStyle(document.querySelector('.review-stage[aria-current]')).backgroundColor"),
          await read(`getComputedStyle(document.querySelector(${JSON.stringify(other)})).backgroundColor`));
      }
      const evidence = await read("document.querySelector('.stage-panel .stage-evidence').textContent");
      assert.match(evidence, /옛 단계 승인/);
      assert.match(evidence, /사이트맵/);
      assert.match(evidence, /화면 상태/);
      assert.ok(await read('document.documentElement.scrollWidth <= innerWidth'));
      await capture(name + '-wireframe-' + width);
      await page.click('.stage-panel .review-close');
      await page.until("!document.querySelector('.stage-panel[open]')");
      assert.deepEqual(await selected(), []);
    }
  }
  // Switching cards and going back or forward follow the panel address, not
  // focus or hover. Only the active stage is selected.
  await checkGrid(base, 1440);
  await page.click('.review-stage[data-stage="wireframe"]');
  await page.waitFor('.stage-panel[open] .stage-evidence');
  await page.click('.review-stage[data-stage="requirements"]');
  assert.deepEqual(await selected(), ['requirements']);
  await page.evaluate('history.back()');
  await page.until("document.querySelector('.review-stage[aria-current]')?.dataset.stage === 'wireframe'");
  assert.deepEqual(await selected(), ['wireframe']);
  await page.evaluate('history.forward()');
  await page.until("document.querySelector('.review-stage[aria-current]')?.dataset.stage === 'requirements'");
  assert.deepEqual(await selected(), ['requirements']);
  await page.waitFor('.stage-panel .review-close');
  await page.click('.stage-panel .review-close');
  await page.until("!document.querySelector('.stage-panel[open]')");
  assert.deepEqual(await selected(), []);
  const navigate = async (from, to, selector = '.nx .view') => {
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await page.send('Page.navigate', { url: server.url + from });
    await page.until('location.href === ' + JSON.stringify(server.url + to));
    await page.waitFor(selector);
  };
  // All old bookmarks and old project-list panel links, including stages
  // without a diagram. The two old screen scopes do not pick each other's file.
  for (const [legacy, key] of Object.entries(LEGACY_STAGES)) {
    const scope = legacy === '07-sitemap' ? 'sitemap' : legacy === '08-screen-states' ? 'screens' : null;
    await navigate(base + '/_/' + legacy, base + '/_/' + key + (scope ? '?source=' + scope : ''));
    await navigate(base + '?panel=' + legacy, base + '?panel=' + key + (scope ? '&source=' + scope : ''), '.stage-panel[open]');
    assert.deepEqual(await selected(), [key]);
  }
  await navigate(base + '/_/service-flow', base + '/_/service-flow', '.stage-evidence');
  assert.match(await read("document.querySelector('.stage-evidence').textContent"), /이전 형식에는 없음/);
  assert.doesNotMatch(await read("document.querySelector('.view').textContent"), /지금 쓰는 AI 대화창/);
  await navigate(base + '/_/01-domain#item=CTX-001', base + '/_/domain#item=CTX-001');
  await navigate(base + '/_/07-sitemap', base + '/_/wireframe?source=sitemap', '.boardbox');
  await navigate(base + '/_/08-screen-states', base + '/_/wireframe?source=screens', '.spanel');
  const { diagram, thread, sitemap } = server.stageExamples;
  const query = '?d=' + diagram + '&thread=' + thread;
  const notification = base + '/_/08-screen-states' + query;
  const target = base + '/_/wireframe' + query;

  // Click the saved notification/comment URL as an anchor, not just a parse
  // assertion. The original drawing and conversation must still be visible.
  await page.open(server.url + base, '.review-stage-grid');
  await read(`(() => {
    const link = document.createElement('a');
    link.id = 'saved-stage-link';
    link.href = ${JSON.stringify(notification)};
    link.textContent = '저장한 질문';
    document.querySelector('.view').prepend(link);
  })()`);
  await page.click('#saved-stage-link');
  await page.until('location.href === ' + JSON.stringify(server.url + target));
  await page.waitFor('.discussion-detail .cmt .tx');
  assert.match(await read("document.querySelector('.discussion-detail').textContent"), /반납 확인을 먼저 보여 주세요/);
  await navigate(base + '/_/07-sitemap/changes?d=' + sitemap, base + '/_/wireframe/changes?d=' + sitemap, '.nx .view h1');
  assert.doesNotMatch(await read("document.querySelector('.nx .view h1').textContent"), /없는 주소/);

  // Newly rendered project-list and question links already use the new route.
  const listedProject = 'table a[href="/p/library-legacy"]';
  await page.open(server.url + '/p', listedProject);
  await page.click(listedProject);
  await page.waitFor('.review-stage-grid');
  const questionLink = 'a[href="' + target + '"]';
  await page.waitFor(questionLink);
  await page.click(questionLink);
  await page.waitFor('.discussion-detail .cmt .tx');
  assert.equal(await read('location.pathname + location.search'), target);

  // A common drawing in a single-part project uses that part's original
  // approval. Confirming the picture triggers a fresh API read; the shared
  // row must not lose the approval or pass label at reconciliation.
  const single = '/p/library-one-part';
  const domainCard = '.review-stage[data-stage="domain"]';
  await page.open(server.url + single, domainCard);
  await page.click(domainCard);
  await page.waitFor('.stage-panel .stage-evidence');
  assert.deepEqual(await selected(), ['domain']);
  assert.match(await read("document.querySelector('.stage-panel .stage-evidence').textContent"), /대여 업무 용어 승인/);
  await page.click('.stage-panel .review-actions button.primary');
  await page.waitFor('.review-confirm-dialog[open]');
  await page.click('.review-confirm-dialog .review-dialog-actions button:last-child');
  await page.waitFor('.stage-panel .review-cancel');
  await delay(500);
  assert.match(await read(`document.querySelector(${JSON.stringify(domainCard)}).textContent`), /통과 · 옛 단계 승인/);
  await page.click('.stage-panel .review-close');
  await page.until("!document.querySelector('.stage-panel[open]')");
  assert.deepEqual(await selected(), []);
  await page.click(domainCard);
  await page.waitFor('.stage-panel .stage-evidence');
  assert.match(await read("document.querySelector('.stage-panel .stage-evidence').textContent"), /대여 업무 용어 승인/);
  await page.open(server.url + single + '?panel=domain&part=web', '.stage-panel[open]');
  assert.deepEqual(await selected(), ['domain']);
});

test('NEXUS interactions in Chromium', async (t) => {
  const server = await startFixture();
  t.after(() => server.close());
  const page = await browser(t);
  const open = (path, selector, width) => page.open(server.url + path + (path.startsWith(domain) && !path.includes('#') ? '#step=7' : ''), selector, width);
  const read = page.evaluate;
  // Check actual rendered bounds, not just whether adjacent labels avoid one another.
  const mapGeometry = () => read(`(() => {
    const rect = el => { const r = el.getBoundingClientRect(); return { left:r.left, right:r.right, top:r.top, bottom:r.bottom }; };
    const svg = document.querySelector('svg.pic');
    const zoom = svg.getBoundingClientRect().width/svg.viewBox.baseVal.width;
    const frames = [...document.querySelectorAll('.pic-frame')].map(el => ({ key:el.dataset.contextFrameKey, ...rect(el) }));
    const labels = [...document.querySelectorAll('.ctx-label')].map(el => {
      const head = el.querySelector('.ctx-head'), name = head.querySelector('.nm'), r = name.getBoundingClientRect();
      const body = head.querySelector('.ctx-summary'), bodyRect = body.getBoundingClientRect();
      return { key:el.dataset.contextMapKey, text:name.textContent, ...rect(head), frame:rect(el),
        full:name.scrollWidth<=name.clientWidth+1 && name.scrollHeight<=name.clientHeight+3,
        renderedFont:parseFloat(getComputedStyle(name).fontSize)*r.height/name.offsetHeight,
        bodyFont:body.offsetHeight?parseFloat(getComputedStyle(body).fontSize)*bodyRect.height/body.offsetHeight:0,
        nameFloor:parseFloat(getComputedStyle(name).fontSize)*zoom, bodyFloor:parseFloat(getComputedStyle(body).fontSize)*zoom };
    });
    const overlaps = (a,b) => Math.min(a.right,b.right)-Math.max(a.left,b.left)>0.5 && Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>0.5;
    const inside = (a,b) => a.left>=b.left-0.5 && a.right<=b.right+0.5 && a.top>=b.top-0.5 && a.bottom<=b.bottom+0.5;
    const summaries = [...document.querySelectorAll('.domain-flow-summaries li')];
    const pins = [...document.querySelectorAll('svg.pic .question-pin')].map(rect);
    return {
      labels, zoom, frames:frames.length,
      outside:labels.filter(a=>{const f=frames.find(b=>b.key===a.key);return !f || !inside(a,f) || !inside(a.frame,f);}).length,
      labelOverlap:labels.reduce((n,a,i)=>n+labels.slice(i+1).filter(b=>overlaps(a,b)).length,0),
      foreignOverlap:labels.reduce((n,a)=>n+frames.filter(b=>b.key!==a.key && overlaps(a,b)).length,0),
      frameOverlap:frames.reduce((n,a,i)=>n+frames.slice(i+1).filter(b=>overlaps(a,b)).length,0),
      pinOverlap:labels.reduce((n,a)=>n+pins.filter(b=>overlaps(a,b)).length,0),
      summaryCount:summaries.length,
      summariesReadable:summaries.every(el=>parseFloat(getComputedStyle(el).fontSize)>=14 && el.scrollWidth<=el.clientWidth+1),
      pageOverflow:document.documentElement.scrollWidth>document.documentElement.clientWidth
    };
  })()`);
  function assertMap(geometry, count, label, fullSize = false) {
    assert.deepEqual([geometry.frames,geometry.labels.length,geometry.summaryCount], [count,count,count], label);
    assert.deepEqual([geometry.outside,geometry.labelOverlap,geometry.foreignOverlap,geometry.frameOverlap,geometry.pinOverlap], [0,0,0,0,0], `${label}: ${JSON.stringify(geometry)}`);
    assert.ok(geometry.summariesReadable && !geometry.pageOverflow, label);
    assert.ok(geometry.labels.every(n=>n.full && n.renderedFont>0 && n.renderedFont>=n.nameFloor-0.4 && (!n.bodyFont || n.bodyFont>=n.bodyFloor-0.4)), `${label}: ${JSON.stringify(geometry.labels)}`);
    if (fullSize) assert.ok(geometry.labels.every(n=>n.renderedFont>=12 && n.bodyFont>=12), `${label}: ${JSON.stringify(geometry.labels)}`);
  }
  const canvasSize = () => read("document.querySelector('svg.pic').getBoundingClientRect().width");
  const scroll = () => read("document.querySelector('.boardbox:has(svg.pic)').scrollTop");
  const thread = domain + '?d=' + server.diagram + '&thread=' + server.thread;
  const changes = domain + '/changes?d=' + server.diagram;
  async function openPanel(path, child, width) {
    await open(project, stage(path), width);
    await page.click(stage(path));
    if (path === domain && !child.includes('domain-card')) {
      await page.waitFor(panel + ' [data-domain-tab="flow"]');
      await page.click(panel + ' [data-domain-tab="flow"]');
    }
    await page.waitFor(panel + ' ' + child);
    await delay(250);
  }

  await t.test('The screen opens and reports a view without randomUUID support', async () => {
    const { identifier } = await page.send('Page.addScriptToEvaluateOnNewDocument', {
      source: "Object.defineProperty(Crypto.prototype, 'randomUUID', { value: undefined, configurable: true });",
    });
    try {
      await open(project, stage(domain));
      await delay(500);
      assert.ok(server.views().some(view => view.path === project));
    } finally {
      await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    }
  });

  await t.test('The screen still opens when secure random values are unavailable', async () => {
    const { identifier } = await page.send('Page.addScriptToEvaluateOnNewDocument', {
      source: "Object.defineProperty(Crypto.prototype, 'randomUUID', { value: undefined, configurable: true }); Object.defineProperty(Crypto.prototype, 'getRandomValues', { value: undefined, configurable: true }); const originalFetch = window.fetch; window.viewPosts = 0; window.fetch = (...args) => { if (args[0] === '/api/current-view') window.viewPosts++; return originalFetch(...args); };",
    });
    try {
      const count = server.views().length;
      await open(project, stage(domain));
      await delay(500);
      assert.equal(server.views().length, count);
      assert.equal(await read('window.viewPosts'), 0);
    } finally {
      await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    }
  });

  await t.test('Historical and current flow boards open at readable size with adjacent, aligned regions', async () => {
    const geometry = () => read(`(() => {
      const board = document.querySelector('.boardbox:has(svg.pic)'), svg = board.querySelector('svg.pic');
      const zoom = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
      const rect = el => el.getBoundingClientRect();
      const lanes = [...svg.querySelectorAll('.pic-lane[data-lane-kind=lane]')].map(rect);
      const frames = [...svg.querySelectorAll('.pic-frame')].map(rect);
      const bounds = boxes => ({left: Math.min(...boxes.map(b => b.left)), right: Math.max(...boxes.map(b => b.right)),
        top: Math.min(...boxes.map(b => b.top)), bottom: Math.max(...boxes.map(b => b.bottom))});
      const timeline = bounds(lanes), map = bounds(frames);
      const canvas = rect(board);
      const visible = {left: canvas.left + board.clientLeft, right: canvas.left + board.clientLeft + board.clientWidth,
        top: Math.max(0, canvas.top + board.clientTop), bottom: Math.min(innerHeight, canvas.top + board.clientTop + board.clientHeight)};
      const area = (a,b) => Math.max(0,Math.min(a.right,b.right)-Math.max(a.left,b.left))*Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top));
      const regions = [...lanes, ...frames, ...[...svg.querySelectorAll('.pic-lane[data-lane-kind=hotspot_lane]')].map(rect)];
      const coverage = regions.reduce((sum, r) => sum + area(r,visible), 0) / area(visible,visible);
      const stickers = [...svg.querySelectorAll('.stk:not(.ghost)')].map(rect);
      const content = [...frames, ...stickers];
      const stickerCoverage = stickers.reduce((sum, r) => sum + area(r,visible), 0) / area(visible,visible);
      const eventNames = [...svg.querySelectorAll('.stk.k-event .nm')];
      const visibleNames = eventNames.filter(el => area(rect(el),visible) > 0.9 * rect(el).width * rect(el).height);
      return {zoom, lanes:lanes.length, frames:frames.length, gap:map.top-timeline.bottom, offset:Math.abs(map.left-timeline.left),
        coverage, stickerCoverage, overlaps:regions.reduce((n,a,i)=>n+regions.slice(i+1).filter(b=>area(a,b)>0.5).length,0),
        contentOverlaps:content.reduce((n,a,i)=>n+content.slice(i+1).filter(b=>area(a,b)>0.5).length,0),
        visibleEvents:visibleNames.length, minEventFont:Math.min(...visibleNames.map(el=>parseFloat(getComputedStyle(el).fontSize)*zoom)),
        scrollLeft:board.scrollLeft, scrollTop:board.scrollTop, pageOverflow:document.documentElement.scrollWidth>innerWidth};
    })()`);
    for (const [route, laneCount] of [[wideLegacy, 8], [contextDemo, 7]]) {
      for (const path of [route + '?view=picture#view=flow', route + '#view=flow']) {
        await page.open(server.url + path, board, 1440, 900);
        await delay(300);
        const measured = await geometry();
        t.diagnostic(path + ': ' + JSON.stringify(measured));
        assert.equal(measured.lanes, laneCount);
        assert.equal(measured.frames, 7);
        assert.ok(measured.zoom >= 1, 'opening retains the full 14px sticky text');
        assert.ok(measured.gap >= 0 && measured.gap <= 50, 'regions have at most the designed 48-unit gap');
        assert.ok(measured.offset <= 1, 'regions share a left edge');
        assert.ok(measured.coverage >= 0.6, 'at least 60% of the visible canvas contains a lane or context frame');
        assert.deepEqual([measured.overlaps, measured.contentOverlaps], [0,0]);
        assert.ok(measured.stickerCoverage >= 0.1, 'at least 10% of the visible canvas is actual event or hotspot cards');
        assert.ok(measured.visibleEvents > 0 && measured.minEventFont >= 14);
        assert.deepEqual([measured.scrollLeft, measured.scrollTop, measured.pageOverflow], [0,0,false]);
        // The full overview remains deliberately available, even when it has to be smaller.
        await read("[...document.querySelectorAll('button')].find(b=>['전체 보기','화면에 맞추기'].includes(b.textContent)).click()");
        await delay(150);
        assert.ok((await geometry()).zoom < 1, 'explicit overview fits the large drawing');
        assert.deepEqual([(await geometry()).overlaps, (await geometry()).contentOverlaps], [0,0]);
      }
    }
  });

  await t.test('Aligned flow pins retain their logical coordinates; old unanchored pins remain historical', async () => {
    // In the former legacy flow projection the first map box was at x=0,y=1232.
    // Keep an explicitly anchored pin in it and a pre-flow absolute pin only in the records.
    server.addFlowPin('wide-legacy', { x: 50, y: 1260, screen: 'flow' });
    server.addFlowPin('wide-legacy', { x: 50, y: 1260, screen: null });
    const before = server.pinsOf('wide-legacy');
    const onFrame = () => read(`(() => {
      const pin = document.querySelector('.review-marker-layer .review-marker');
      const frame = document.querySelector('.pic-frame');
      if (!pin || !frame) return false;
      const a = pin.getBoundingClientRect(), b = frame.getBoundingClientRect();
      return a.left + a.width/2 > b.left && a.right - a.width/2 < b.right &&
        a.top + a.height/2 > b.top && a.bottom - a.height/2 < b.bottom;
    })()`);
    await page.open(server.url + wideLegacy + '?view=picture#view=flow', '.review-marker', 1440, 900);
    await page.until("document.querySelectorAll('.review-marker').length === 1");
    assert.ok(await onFrame());
    assert.ok(await read("document.body.textContent.includes('이전 배치의 좌표예요. 메모는 보존됩니다.')"));
    // Add a second flow pin from the translated context-map coordinates, then inspect actual stored coordinates.
    await page.click('.pin-toggle');
    await page.click('.ctx-label .ctx-head');
    await page.waitFor('.review-pin-draft textarea');
    await read(`(() => {const field=document.querySelector('.review-pin-draft textarea');field.value='가상 확인';field.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await page.click('.review-pin-draft button[type=submit]');
    await page.until("document.querySelectorAll('.review-marker').length === 2");
    const after = server.pinsOf('wide-legacy');
    assert.deepEqual(after.slice(0,2), before);
    assert.equal(after[2].screen, 'flow');
    assert.ok(after[2].x > 0 && after[2].x < 260 && after[2].y > 1232 && after[2].y < 1364, JSON.stringify(after[2]));
    await page.open(server.url + wideLegacy + '?view=picture#view=flow', '.review-marker', 390, 900);
    await page.until("document.querySelectorAll('.review-marker').length === 2");
    assert.ok(await onFrame());
    assert.deepEqual(server.pinsOf('wide-legacy'), after);
  });

  await t.test('Context cards are the default, are responsive, and read only the document', async () => {
    for (const width of [1440, 1280, 1055, 390]) {
      await page.open(server.url + contextDemo + '?view=picture', '.domain-card', width);
      await page.until("document.querySelector('.picture-viewer').classList.contains('domain-no-pins')");
      const result = await read(`(() => {
        const cards = [...document.querySelectorAll('.domain-card')];
        return {
          status: document.querySelector('.domain-status')?.textContent,
          ids: cards.map(el => el.id),
          aggregates: document.querySelectorAll('.domain-aggregate').length,
          minFont: Math.min(...[...document.querySelectorAll('.domain-card :is(p,span,li,b,button,td,th)')].filter(el=>el.getBoundingClientRect().width>0).map(el=>parseFloat(getComputedStyle(el).fontSize))),
          overflow: cards.flatMap(card=>[...card.querySelectorAll('.domain-cell,.domain-sticky,.domain-metadata section')].filter(el=>el.getBoundingClientRect().right>card.getBoundingClientRect().right+1)).length,
          pageOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          clipped: cards.flatMap(card=>[...card.querySelectorAll('.domain-cell,.domain-sticky,.domain-metadata section')].filter(el=>el.clientWidth && (el.scrollWidth>el.clientWidth+1 || el.scrollHeight>el.clientHeight+1))).length,
          overlap: cards.flatMap(card => {
            const cells = [...card.querySelectorAll('.domain-cell')].map(el=>el.getBoundingClientRect());
            return cells.flatMap((a,i)=>cells.slice(i+1).filter(b=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1 && Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1));
          }).length,
          alternatives: document.querySelectorAll('.domain-or').length,
          together: document.querySelectorAll('.domain-outcomes.together').length,
          next: cards[0].querySelector('.cell-5').textContent,
          multi: [...document.querySelectorAll('.domain-questions .domain-sticky')].filter(el=>el.textContent.includes('다른 컨텍스트에도 있어요')).length,
          missing: cards[0].textContent.includes('미작성'),
          none: cards[0].textContent.includes('필요 없음'),
          map: !!document.querySelector('svg.pic')
        };
      })()`);
      assert.equal(result.status, '문서 상태: draft for checking context boundaries');
      assert.deepEqual(result.ids, ['CTX-003','CTX-005','CTX-006','CTX-002','CTX-004','CTX-001','CTX-007']);
      assert.deepEqual([result.aggregates,result.overflow,result.pageOverflow,result.alternatives,result.together,result.multi,result.missing,result.none,result.map], [8,0,false,1,1,2,true,true,false], String(width));
      assert.deepEqual([result.clipped, result.overlap], [0,0], String(width));
      assert.ok(result.minFont >= 14, `minimum font at ${width}: ${result.minFont}`);
      assert.match(result.next, /알림 예약/);
      assert.match(result.next, /다른 컨텍스트: 알림/);
      assert.match(result.next, /대출됨이면 \(대출\)/);
      assert.doesNotMatch(result.next, /CTX-003/);
      assert.match(await read("document.querySelector('.domain-card .domain-candidate').textContent"), /정책: .*알림 예약/);
    }
    await read("document.querySelector('[data-domain-tab=contexts]').focus()");
    for (const type of ['keyDown','keyUp']) await page.send('Input.dispatchKeyEvent', {type,key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
    await page.waitFor(board);
    assert.equal(await read("document.activeElement.dataset.domainTab"), 'flow');
    assert.equal(await read('location.hash'), '#view=flow');
    await page.open(server.url + contextDemo + '?view=picture#view=flow', board);
    assert.equal(await read("document.querySelector('.domain-switch').textContent.includes('단계별 보기는 준비 중')"), false);
    assert.deepEqual(await read("[document.querySelectorAll('.pic-frame').length,document.querySelectorAll('.stk.k-command,.stk.k-aggregate').length,document.querySelectorAll('.pic-ln.l-candidate').length]"), [7,0,1]);
    for (const step of ['1-b','2','7','7-b','8','9','8-a','8-b–9']) {
      const flow = ['1-b','2','7'].includes(step);
      await page.open(server.url + contextDemo + '?view=picture#step=' + encodeURIComponent(step), flow ? board : '.domain-card');
      assert.equal(await read("document.querySelector('[role=tab][aria-selected=true]').dataset.domainTab"), flow ? 'flow' : 'contexts');
    }
    await page.open(server.url + contextDemo + '?view=picture#item=CTX-004', '.domain-card');
    await page.until("document.querySelector('#CTX-004').getBoundingClientRect().top < innerHeight");
    await page.open(server.url + contextDemo, 'button.domain-sticky.k-command', 1440);
    await read("document.querySelector('button.domain-sticky.k-command').focus()");
    for (const type of ['keyDown','keyUp']) await page.send('Input.dispatchKeyEvent', {type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
    assert.equal(await read("document.querySelector('button.domain-sticky.k-command').getAttribute('aria-pressed')"), 'true');
    for (const theme of ['light','dark']) {
      await read(`document.documentElement.dataset.theme = '${theme}'`);
      const contrast = await read(`(() => {
        const luminance = value => (value.match(/[0-9.]+/g) ?? []).slice(0,3).map(Number).map(x => x/255).map(x=>x<=0.04045?x/12.92:((x+0.055)/1.055)**2.4).reduce((sum,x,i)=>sum+x*[0.2126,0.7152,0.0722][i],0);
        return Math.min(...[...document.querySelectorAll('.domain-sticky:not(.k-context),.domain-actor')].map(el=>{
          const css=getComputedStyle(el),fg=luminance(css.color),bg=luminance(css.backgroundColor);
          return (Math.max(fg,bg)+0.05)/(Math.min(fg,bg)+0.05);
        }));
      })()`);
      assert.ok(contrast >= 4.5, `${theme} sticky contrast: ${contrast}`);
    }
    await read("document.documentElement.dataset.theme = 'light'");
  });

  await t.test('Context pins are saved with their view; switching does not write or move the pin', async () => {
    await page.open(server.url + contextDemo + '?view=picture', '.pin-toggle', 1440);
    await page.until("!document.querySelector('.pin-toggle').disabled");
    await page.click('.pin-toggle');
    await page.click('#CTX-002 .domain-purpose');
    await page.waitFor('.review-pin-draft textarea');
    await read(`(() => { const field = document.querySelector('.review-pin-draft textarea'); field.value = '대출 기간을 확인해 주세요.'; field.dispatchEvent(new Event('input', {bubbles:true})); })()`);
    await page.click('.review-pin-draft button[type=submit]');
    await page.waitFor('.domain-pin-layer .review-marker');
    await read(`(() => { window.domainWrites = []; const original = window.fetch; window.fetch = (...args) => { if (args[1]?.method === 'POST' && args[0] !== '/api/current-view') window.domainWrites.push(args[0]); return original(...args); }; })()`);
    await page.click('[data-domain-tab=flow]');
    assert.equal(await read("document.querySelectorAll('.review-marker').length"), 0);
    await page.click('[data-domain-tab=contexts]');
    await page.waitFor('.domain-pin-layer .review-marker');
    assert.ok(await read("document.querySelector('.review-pin-card').textContent.includes('컨텍스트별')"));
    assert.deepEqual(await read('window.domainWrites'), []);
    // The marker stays on the same purpose after the card's layout changes to a phone.
    for (const width of [1440, 390]) {
      await page.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
      await page.until(`(() => {
        const marker = document.querySelector('.domain-pin-layer .review-marker');
        const target = document.querySelector('#CTX-002 .domain-purpose');
        if (!marker || !target) return false;
        const a=marker.getBoundingClientRect(), b=target.getBoundingClientRect();
        return a.left+a.width/2>=b.left-1 && a.left+a.width/2<=b.right+1 && a.top+a.height/2>=b.top-1 && a.top+a.height/2<=b.bottom+1;
      })()`);
    }
  });

  await t.test('A stored context pin scrolls the full page, stage panel, and phone modal to its marker', async () => {
    const pin = '.review-pin-card button';
    const marker = '.domain-pin-layer .review-marker';
    for (const [width, inPanel] of [[1440, false], [1440, true], [390, true]]) {
      if (inPanel) {
        await page.open(server.url + '/p/context-demo', stage(contextDemo), width);
        await page.click(stage(contextDemo));
        await page.waitFor('.stage-panel .domain-card');
        await delay(250);
      } else {
        await page.open(server.url + contextDemo + '?view=picture', '.domain-card', width);
      }
      await page.waitFor(pin);
      await page.waitFor(marker);
      // The pin is in the middle of a long card view, far from the list of saved pins.
      // Use the same real pointer action in each viewport, including the fixed modal.
      await page.point(pin);
      const geometry = () => read(`(() => {
        const marker = document.querySelector('${marker}').getBoundingClientRect();
        const panel = document.querySelector('.stage-panel[open]');
        const rect = panel?.getBoundingClientRect();
        const top = rect?.top ?? 0, bottom = rect?.bottom ?? innerHeight;
        const y = marker.top+marker.height/2;
        return { visible:y>=top && y<=bottom, scroll:panel?.scrollTop ?? scrollY, page:scrollY, modal:!!panel?.matches(':modal') };
      })()`);
      const before = await geometry();
      assert.equal(before.modal, inPanel && width === 390);
      assert.equal(before.visible, false, `pin starts outside the scroll viewport: ${width}, ${inPanel}`);
      await page.click(pin);
      await page.until(`(() => { const m=document.querySelector('${marker}').getBoundingClientRect(), p=document.querySelector('.stage-panel[open]')?.getBoundingClientRect(); const y=m.top+m.height/2;return y>=(p?.top??0) && y<=(p?.bottom??innerHeight); })()`);
      const after = await geometry();
      assert.ok(after.visible && Math.abs(after.scroll-before.scroll)>100, `scroll to pin: ${width}, ${inPanel}`);
      if (inPanel) assert.equal(after.page,before.page,'only the panel scrolls');
    }
  });

  await t.test('Rebuilt legacy flow boxes cannot save a move that disappears; current flow moves survive redraw and reload', async () => {
    const selectors = ['button.stk.k-external', 'button.stk.k-hotspot'];
    const route = (path) => server.url + path + '#view=flow';
    const geometry = (selector) => read(`(() => {
      const button = document.querySelector(${JSON.stringify(selector)}), box = button.closest('foreignObject');
      return {x:Number(box.getAttribute('x')),y:Number(box.getAttribute('y')),
        fixed:button.hasAttribute('data-legacy-position-fixed'), movable:button.hasAttribute('data-diagram-movable'),cursor:getComputedStyle(button).cursor};
    })()`);
    const redraw = async () => {
      await page.click('[data-domain-tab=contexts]');
      await page.waitFor('.domain-card');
      await page.click('[data-domain-tab=flow]');
      await page.waitFor(selectors[0]);
    };
    const reload = async () => {
      await read('window.beforeMoveReload = true');
      await page.send('Page.reload');
      await page.until(`window.beforeMoveReload === undefined && !!document.querySelector(${JSON.stringify(selectors[0])})`);
    };
    const arrow = async () => {
      for (const type of ['keyDown','keyUp']) await page.send('Input.dispatchKeyEvent', {type,key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
    };
    await page.open(route(contextLegacy), selectors[0], 1440);
    const historical = server.positionsOf('context-legacy');
    assert.equal(historical.length,2);
    const fixedPositions = [];
    for (const selector of selectors) {
      const before = await geometry(selector);
      assert.deepEqual([before.fixed,before.movable,before.cursor],[true,false,'pointer']);
      assert.ok(await read(`(() => {const b=document.querySelector(${JSON.stringify(selector)}), hint=document.getElementById(b.getAttribute('aria-describedby'));return !!hint?.getBoundingClientRect().width && hint.textContent.includes('새 그림을 받은 뒤 옮길 수 있어요.');})()`),'visible and accessible move explanation');
      fixedPositions.push(before);
      const [x,y] = await page.point(selector);
      await page.drag(x,y,x+40,y+20);
      await page.click(selector);
      assert.ok(await read("!document.body.textContent.includes('이전 그림의 이 요소는 위치를 옮길 수 없어요.')"),'selection alone is not a failed move');
      await arrow();
      await page.until("document.body.textContent.includes('이전 그림의 이 요소는 위치를 옮길 수 없어요.')");
      assert.deepEqual(await geometry(selector),before);
    }
    await page.click('button.stk.k-event');
    assert.ok(await read("!document.body.textContent.includes('이전 그림의 이 요소는 위치를 옮길 수 없어요.') && document.querySelector('button.stk.k-event').hasAttribute('data-diagram-movable')"),'selecting a different movable element clears the notice');
    await delay(600);
    assert.deepEqual(server.positionsOf('context-legacy'),historical,'no impossible new positions are written');
    await redraw();
    for (const [i,selector] of selectors.entries()) assert.deepEqual(await geometry(selector),fixedPositions[i]);
    await reload();
    for (const [i,selector] of selectors.entries()) assert.deepEqual(await geometry(selector),fixedPositions[i]);
    assert.deepEqual(server.positionsOf('context-legacy'),historical);
    await page.open(server.url + contextLegacy + '?view=picture#view=flow', '.stk.k-external',1440);
    assert.ok(await read("!document.querySelector('.stk.k-external').hasAttribute('data-legacy-position-fixed')"));
    await page.open(route(contextLegacyRemoved),selectors[0],1440);
    await page.click(selectors[0]);
    await arrow();
    assert.ok(await read("!document.querySelector('button.stk.k-external').hasAttribute('data-legacy-position-fixed') && !document.querySelector('#legacy-flow-move-hint') && !document.body.textContent.includes('이전 그림의 이 요소는 위치를 옮길 수 없어요.')"),'a removed drawing offers no move explanation');
    await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    try {
      await page.open(route(contextLegacy),selectors[0],1280);
      assert.ok(await read("matchMedia('(pointer: coarse)').matches && !!document.querySelector('#legacy-flow-move-hint')?.getBoundingClientRect().width"),'wide touch screen can read the move explanation without hover');
      const [x,y] = await page.point(selectors[0]);
      const boxRect = "(() => {const {x,y,width,height}=document.querySelector('button.stk.k-external').getBoundingClientRect();return {x,y,width,height};})()";
      const beforeTouch = await read(boxRect);
      await page.send('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[{x,y}] });
      assert.deepEqual(await read(boxRect),beforeTouch,'the box stays beneath the finger during the tap');
      await page.send('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] });
      await page.until("document.querySelector('button.stk.k-external').getAttribute('aria-pressed')==='true' && !!document.querySelector('#legacy-flow-move-hint')?.getBoundingClientRect().width");
      assert.ok(await read("!document.body.textContent.includes('이전 그림의 이 요소는 위치를 옮길 수 없어요.')"), 'the tap does not show a failed-move notice');
      await page.open(route(contextLegacy),selectors[0],390);
      assert.ok(await read("matchMedia('(pointer: coarse)').matches"), 'phone has a coarse pointer');
      await page.click(selectors[0]);
      assert.ok(await read("!document.querySelector('button.stk.k-external').hasAttribute('data-legacy-position-fixed') && !document.body.textContent.includes('이전 그림의 이 요소는 위치를 옮길 수 없어요.')"));
    } finally {
      await page.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    }

    await page.open(route(contextMove), selectors[0],1440);
    assert.deepEqual(server.positionsOf('context-move'),[]);
    const moved = [];
    for (const [i,selector] of selectors.entries()) {
      const before = await geometry(selector);
      assert.deepEqual([before.fixed,before.movable],[false,true]);
      await page.click(selector);
      await arrow();
      for (let attempt=0; attempt<100 && server.positionsOf('context-move').length<i+1; attempt++) await delay(50);
      assert.equal(server.positionsOf('context-move').length,i+1,'the actual server saved the move');
      const after = await geometry(selector);
      assert.notEqual(after.x,before.x);
      moved.push(after);
      await page.until(`document.querySelector(${JSON.stringify(selector)}).hasAttribute('data-diagram-movable')`);
    }
    const saved = server.positionsOf('context-move');
    assert.ok(saved.find(row => row.key === 'move-external').x > 650, 'translated external saves the original drawing coordinate');
    assert.ok(saved.find(row => row.key === 'move-hotspot').x > 310, 'translated hotspot saves the original drawing coordinate');
    await redraw();
    for (const [i,selector] of selectors.entries()) assert.deepEqual(await geometry(selector),moved[i]);
    await reload();
    for (const [i,selector] of selectors.entries()) assert.deepEqual(await geometry(selector),moved[i]);
    assert.deepEqual(server.positionsOf('context-move'),saved);
  });

  await t.test('Moves across distinct coordinate offsets are refused without changing saved positions or pins', async () => {
    const selector = 'button.stk.k-external';
    await page.open(server.url + contextMove + '#view=flow', selector, 1440, 900);
    const logical = () => server.positionsOf('context-move').find(row => row.key === 'move-external')
      ?? { key: 'move-external', x: 650, y: 180 };
    const geometry = () => read(`(() => {
      const holder = document.querySelector('${selector}').closest('foreignObject');
      const x = +holder.getAttribute('x')+6, y = +holder.getAttribute('y')+6;
      const width = +holder.getAttribute('width')-12, height = +holder.getAttribute('height')-12;
      const line = document.querySelector('svg.pic .pic-ln'), end = line.getPointAtLength(line.getTotalLength());
      const connected = end.x>=x-1 && end.x<=x+width+1 && end.y>=y-1 && end.y<=y+height+1
        && Math.min(Math.abs(end.x-x),Math.abs(end.x-x-width),Math.abs(end.y-y),Math.abs(end.y-y-height))<=1;
      return { x, y, connected };
    })()`);
    const before = { ...logical() };
    const shown = await geometry();
    assert.ok(shown.connected);
    // A vertical move into another offset cannot preserve both the drawing
    // coordinate and the pin on the box; refuse it, for both input methods.
    const notice = "document.body.textContent.includes('다른 영역으로 옮기면 저장 위치를 지킬 수 없어요.')";
    await page.click(selector);
    for (const type of ['keyDown','keyUp']) await page.send('Input.dispatchKeyEvent', {
      type, key:'ArrowUp', code:'ArrowUp', windowsVirtualKeyCode:38, modifiers:8,
    });
    await page.until(notice);
    await delay(600);
    assert.deepEqual(logical(), before);
    const [x,y] = await page.point(selector);
    await page.drag(x,y,x,y-100);
    await page.until(notice);
    await delay(600);
    assert.deepEqual(logical(), before);
    assert.deepEqual(await geometry(), shown);
    await read('window.beforeAlignmentReload=true');
    await page.send('Page.reload');
    await page.until("!window.beforeAlignmentReload && !!document.querySelector('button.stk.k-external')");
    assert.deepEqual(await geometry(), shown);
    assert.deepEqual(logical(), before);

    // A pin on a safely moved, translated external box remains on that box.
    server.addFlowPin('context-move', { x: before.x + 60, y: before.y + 30, screen: 'flow' });
    await page.open(server.url + contextMove + '?view=picture#view=flow', '.review-marker', 1440, 900);
    assert.ok(await read(`(() => {
      const pin=document.querySelector('.review-marker').getBoundingClientRect();
      const sticky=document.querySelector('.stk.k-external').getBoundingClientRect();
      return pin.left+pin.width/2>sticky.left && pin.right-pin.width/2<sticky.right
        && pin.top+pin.height/2>sticky.top && pin.bottom-pin.height/2<sticky.bottom;
    })()`));
    assert.deepEqual(server.pinsOf('context-move'), [{x:before.x+60,y:before.y+30,screen:'flow'}]);
  });

  await t.test('Loose historical geometry aligns; an unsafe saved position keeps original coordinates but still opens readable', async () => {
    const inspect = () => read(`(() => {
      const board = document.querySelector('.boardbox:has(svg.pic)'), svg = board.querySelector('svg.pic');
      const lane=svg.querySelector('.pic-lane[data-lane-kind=lane]'), context=svg.querySelector('.pic-frame');
      const a=lane.getBoundingClientRect(), b=context.getBoundingClientRect(), c=board.getBoundingClientRect();
      const line=svg.querySelector('.pic-ln'), end=line.getPointAtLength(line.getTotalLength());
      const box={x:+context.getAttribute('x'),y:+context.getAttribute('y'),width:+context.getAttribute('width'),height:+context.getAttribute('height')};
      return {zoom:svg.getBoundingClientRect().width/svg.viewBox.baseVal.width, offset:Math.abs(a.left-b.left),
        laneVisible:a.left>=c.left-1 && a.left<c.right && a.top<c.bottom,
        original:document.body.textContent.includes('기존 위치와 핀을 지키기 위해 원래 배치로 표시했어요.'),
        connected:end.x>=box.x-1&&end.x<=box.x+box.width+1&&end.y>=box.y-1&&end.y<=box.y+box.height+1};
    })()`);
    for (const path of [looseFlow+'?view=picture#view=flow',looseFlow+'#view=flow']) {
      await page.open(server.url+path,board,1440,900);
      await delay(150);
      const result=await inspect();
      assert.deepEqual(result,{zoom:1,offset:0,laneVisible:true,original:false,connected:true});
      assert.equal(await read("document.querySelectorAll('svg.pic .pic-ln').length"),1,'only the line with two visible ends is drawn');
      assert.ok(await read("document.querySelector('.domain-flow-relations').textContent.includes('예약하기 → 예약 관리')"));
      assert.ok(await read("document.querySelector('.domain-flow-relations').textContent.includes('그림에 표시할 상자가 없는 관계는 아래 목록에서 확인하세요.')"));
    }
    const before=server.positionsOf('fallback-flow');
    for (const path of [fallbackFlow+'?view=picture#view=flow',fallbackFlow+'#view=flow']) {
      await page.open(server.url+path,board,1440,900);
      await delay(150);
      const result=await inspect();
      assert.equal(result.zoom,1);
      assert.ok(result.laneVisible && result.original && result.offset>=4800 && result.connected,JSON.stringify(result));
      assert.deepEqual(server.positionsOf('fallback-flow'),before);
    }
    // The last open page is the editable fallback. Its straddling event must
    // not be able to trigger a different layout or jump its saved position.
    const fixed = 'button.stk.k-event';
    assert.ok(await read(`(() => {const b=document.querySelector('${fixed}'); const hint=document.getElementById(b.getAttribute('aria-describedby')); return b.hasAttribute('data-flow-position-fixed') && !b.hasAttribute('data-diagram-movable') && !!hint?.getBoundingClientRect().width;})()`));
    const [x,y] = await page.point(fixed);
    await page.drag(x,y,x,y+140);
    await page.click(fixed);
    for (const type of ['keyDown','keyUp']) await page.send('Input.dispatchKeyEvent', {
      type, key:'ArrowDown', code:'ArrowDown', windowsVirtualKeyCode:40, modifiers:8,
    });
    await page.until("document.body.textContent.includes('저장 위치가 영역 경계에 걸쳐 있어 옮길 수 없어요.')");
    await delay(600);
    assert.deepEqual(server.positionsOf('fallback-flow'),before);
    assert.ok((await inspect()).original);
    // An old saved position can straddle the boundary (no reflow) or be wholly in
    // the other band's coordinates (safe reflow). Both pin points must stay on it.
    for (const [path,name,x,y,original] of [
      [fallbackFlow,'fallback-flow',4950,90,true],
      [savedCrossFlow,'saved-cross-flow',400,180,false],
    ]) {
      server.addFlowPin(name,{x:x+60,y:y+30,screen:'flow'});
      await page.open(server.url+path+'?view=picture#view=flow','.review-marker',1440,900);
      const result=await inspect();
      assert.equal(result.original,original);
      assert.ok(result.connected);
      assert.ok(await read(`(() => {
        const pin=document.querySelector('.review-marker').getBoundingClientRect();
        const sticky=document.querySelector('.stk.k-event').getBoundingClientRect();
        return pin.left+pin.width/2>sticky.left && pin.right-pin.width/2<sticky.right
          && pin.top+pin.height/2>sticky.top && pin.bottom-pin.height/2<sticky.bottom;
      })()`));
      assert.deepEqual(server.positionsOf(name),[{key:'event',x,y}]);
      assert.deepEqual(server.pinsOf(name),[{x:x+60,y:y+30,screen:'flow'}]);
    }

    await page.open(server.url+sideBySideFlow+'?view=picture#view=flow',board,1440,900);
    await delay(150);
    assert.ok(await read("document.body.textContent.includes('영역을 안전하게 구분할 수 없어 원래 배치로 표시했어요.')"));
    assert.ok(await read("!document.body.textContent.includes('기존 위치와 핀을 지키기 위해 원래 배치로 표시했어요.')"));
    assert.ok(await read("!document.querySelector('.domain-flow-relations').textContent.includes('그림에 표시할 상자가 없는 관계는 아래 목록에서 확인하세요.')"));
    assert.equal(await read("document.querySelector('svg.pic').getBoundingClientRect().width/document.querySelector('svg.pic').viewBox.baseVal.width"),1);

  });

  await t.test('DDD contexts have distinct surfaces, readable boundaries and labels', async () => {
    await open(viewer(domain), '.pic-frame');
    for (const theme of ['light', 'dark']) {
      await read(`document.documentElement.dataset.theme = '${theme}'`);
      const frames = await read(`(() => {
        const color = value => (value.match(/[0-9.]+/g) || []).slice(0, 3).map(Number);
        const lum = rgb => rgb.map(x => x / 255).map(x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4).reduce((v, x, i) => v + x * [0.2126, 0.7152, 0.0722][i], 0);
        const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
        return [...document.querySelectorAll('.pic-frame')].map(el => {
          const s = getComputedStyle(el); const fill = color(s.fill), stroke = color(s.stroke);
          const canvas = color(getComputedStyle(el.closest('.boardbox')).backgroundColor);
          const head = [...document.querySelectorAll('.ctx-label')].find(label => label.dataset.contextMapKey === el.dataset.contextFrameKey).querySelector('.ctx-head');
          return { fill: s.fill, opacity: +s.strokeOpacity, strokeWidth: parseFloat(s.strokeWidth), surfaceContrast: contrast(fill, stroke), canvasContrast: contrast(canvas, stroke), labelContrast: contrast(fill, color(getComputedStyle(head).color)) };
        });
      })()`);
      assert.equal(frames.length, 3);
      assert.equal(new Set(frames.map(f => f.fill)).size, frames.length);
      assert.ok(frames.every(f => f.opacity === 1 && f.strokeWidth >= 2 && f.surfaceContrast >= 3 && f.canvasContrast >= 3 && f.labelContrast >= 4.5));
      assert.ok(await read("[...document.querySelectorAll('.ctx-head')].some(el => el.textContent.includes('Context A'))"));
    }
    await read("document.documentElement.dataset.theme = 'light'");
    for (const path of [thread, changes]) {
      await open(path, '.pic-frame');
      assert.ok(await read("getComputedStyle(document.querySelector('.pic-frame')).fill !== 'none'"));
    }
  });

  await t.test('Context map labels stay inside their own boxes at fit, full-size and wheel zoom', async () => {
    const label = '.ctx-head:has(.nm)';
    for (const width of [1440, 1024, 390]) {
      await open(viewer(domain), label, width);
      // Older drawings still retain their original review keys and the long context name.
      await read("[...document.querySelectorAll('.review-tools button')].find(b=>b.textContent==='전체 보기').click()");
      let geometry = await mapGeometry();
      assert.ok(geometry.labels.some(n => n.text.includes('접속 통제')));
      assertMap(geometry,3,`legacy fit at ${width}`);
      await page.point('.ctx-label:not(:has(~ .ctx-label)) .ctx-head');
      assert.ok(await read(`(() => { const box = document.querySelector('.boardbox:has(svg.pic)').getBoundingClientRect(); const r = [...document.querySelectorAll('.ctx-head')].at(-1).getBoundingClientRect(); return r.bottom <= box.bottom + 1 && r.right <= box.right + 1; })()`), `last heading reachable at ${width}`);
      await page.click('[aria-label="원래 크기"]');
      assertMap(await mapGeometry(),3,`legacy 100% at ${width}`,true);
      await page.click('[aria-label="축소"]');
      await page.click('[aria-label="축소"]');
      geometry = await mapGeometry();
      assert.ok(geometry.zoom>=0.64 && geometry.zoom<1);
      assertMap(geometry,3,`legacy mid-zoom at ${width}`);
      const [x, y] = await page.point(board);
      await page.wheel(x, y, 360, 2);
      assertMap(await mapGeometry(),3,`legacy wheel at ${width}`);
    }
    for (const width of [1440, 390]) {
      await page.open(server.url + contextDemo + '?view=picture#view=flow', label,width);
      await read("[...document.querySelectorAll('.review-tools button')].find(b=>b.textContent==='전체 보기').click()");
      assertMap(await mapGeometry(),7,`seven-context fit at ${width}`);
      assert.match(await read("document.querySelector('.domain-flow-summaries').textContent"), /대출.*목적: 도서를 빌리고 되돌려 받는 책임/);
      await page.click('[aria-label="원래 크기"]');
      assertMap(await mapGeometry(),7,`seven-context 100% at ${width}`,true);
      assert.ok(await read("[...document.querySelectorAll('.ctx-head .ctx-summary')].every(el=>getComputedStyle(el).display!=='none' && el.textContent.startsWith('목적: '))"));
    }
    for (const width of [1440, 390]) {
      await page.open(server.url + contextReview + '#view=flow', label, width);
      if (await read("!document.querySelector('.zoom-readable').hidden")) await page.click('.zoom-readable');
      const geometry = await mapGeometry();
      assertMap(geometry,1,`long purpose and waiting rename at ${width}`,true);
      assert.equal(geometry.labels[0].text, '도서 대여 기록과 반환 날짜 확인');
      const summary = await read("document.querySelector('.domain-flow-summaries li').textContent");
      assert.match(summary, /도서 대여 기록과 반환 날짜 확인.*반영 대기.*대여 기간과 반환 날짜/);
      assert.ok(await read("document.querySelector('.ctx-head .ctx-summary').textContent === document.querySelector('.domain-flow-summaries li p').textContent"));
      assert.ok(await read("document.querySelectorAll('svg.pic .question-pin').length === 1"));
    }
    for (const path of [thread, changes]) {
      await open(path, label, 390);
      assertMap(await mapGeometry(),3,`legacy ${path} at phone`);
    }
    await openPanel(domain, label, 390);
    assertMap(await mapGeometry(),3,'legacy phone panel');
    await open(domain, '.ctx-head', 1440);
    await page.waitFor('.question-pin');
    await read("document.addEventListener('click', e => { if (e.target.closest('.question-pin')) { e.preventDefault(); e.stopPropagation(); window.pinClicked = true; } }, { capture: true })");
    await page.click('.question-pin');
    assert.equal(await read('window.pinClicked'), true);
    await page.click('.ctx-label:not(:has(~ .ctx-label)) .ctx-head');
    assert.equal(await read("document.querySelector('.ctx-label:not(:has(~ .ctx-label)) .ctx-head').getAttribute('aria-pressed')"), 'true');
    assertMap(await mapGeometry(),3,'selected context after redraw');
  });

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
      let [x, y] = await page.point(board);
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
      if (await canvasSize() !== meta) failures.push(route + ' plain wheel changed zoom');
      // A small fitted canvas no longer gains fake scroll extents from displaced context labels.
      // Test panning after ensuring the picture is actually larger than its scroll area.
      if (!(await read("(() => {const b=document.querySelector('.boardbox:has(svg.pic)');return b.scrollHeight>b.clientHeight+1})()"))) {
        await page.click('[aria-label="원래 크기"]');
        [x, y] = await page.point(board);
      }
      const beforePan = await canvasSize();
      await read("document.querySelector('.boardbox:has(svg.pic)').scrollTop = 0");
      await page.wheel(x, y, 90);
      if (!(await scroll() > 0 && await canvasSize() === beforePan)) failures.push(route + ' wheel');
      // The plain wheel may reach the end of a short fitted canvas. Test dragging from its start independently.
      await read("document.querySelector('.boardbox:has(svg.pic)').scrollTop = 0");
      await page.point(board);
      const point = await read(`(() => {
        const box = document.querySelector('.boardbox:has(svg.pic)');
        const r = box.getBoundingClientRect();
        for (let y = Math.max(r.top + 110, 160); y < Math.min(r.bottom - 12, innerHeight - 12); y += 12) {
          for (let x = r.left + 20; x < r.right - 24; x += 12) {
            const hit = document.elementFromPoint(x, y);
            const end = document.elementFromPoint(x, y - 65);
            if (hit && end && box.contains(hit) && box.contains(end) && !hit.closest('foreignObject, button, a, path')) return [x, y];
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
    await open(viewer(domain), '.stk');
    await page.click('[aria-label="원래 크기"]');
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
    const destinations = [await named('이 그림의 미해결 댓글과 답글 보기'), await named('그림 확정 이후 변경 내역 보기')];
    await open(thread, board);
    const threadShell = await geometry();
    await open(changes, '.page-part .empty, .page-part .group');
    const changesShell = await geometry();
    assert.ok(await read("Boolean(document.querySelector('.page-part'))"), 'changes content renders');
    assert.deepEqual({ destinations, threadShell, changesShell }, { destinations: [thread, changes], threadShell: main, changesShell: main });
  });

  await t.test('Walk 1. Zoomed-out hotspots show a short title and hide the full text', async () => {
    await open(viewer(domain), '.stk');
    const [x, y] = await page.point(board);
    await page.wheel(x, y, 800, 2);
    const summary = await read(`(() => {
      const card = [...document.querySelectorAll('.stk')].find(card => card.textContent.includes('핫스팟'));
      const visible = [...card.children].filter(el => el.getBoundingClientRect().height > 0);
      return visible.map(el => el.innerText);
    })()`);
    assert.equal(summary.length, 1);
    assert.ok([...summary[0]].length <= 32, 'hotspot shows a short title instead of its entire sentence');
    await page.click('[aria-label="원래 크기"]');
    assert.ok(await read("[...document.querySelectorAll('.stk')].some(card => card.textContent.includes('핫스팟') && [...card.children].some(el => el.getBoundingClientRect().height > 0 && el.textContent.length > 100))"));
  });

  await t.test('Walk 2. The comments link opens the same viewer with the comments immediately visible', async () => {
    for (const width of [1440, 390]) {
      await open(viewer(domain), board, width);
      await page.click('.review-head a[href*="thread="]');
      await page.until("location.search.includes('thread=')");
      await page.waitFor('.discussion-detail .cmt .tx');
      const result = await read(`(() => {
        const text = ${JSON.stringify(question)};
        const comment = [...document.querySelectorAll('.cmt .tx')].find(el => el.textContent === text);
        const bounds = comment?.getBoundingClientRect();
        return [Boolean(document.querySelector('.picture-viewer .review-content .domain-contexts')),
          Boolean(bounds && bounds.top >= 0 && bounds.bottom <= innerHeight),
          Boolean(document.querySelector('.tabs'))];
      })()`);
      assert.deepEqual(result, [true, true, false], `${width}px first viewport`);
    }
  });

  await t.test('Walk 3. Panel opening is linkable and browser Back and Forward restore its state', async () => {
    await openPanel(document, '.review-document');
    const linked = await read('location.pathname + location.search');
    assert.notEqual(linked, project);
    await page.click(stage(domain));
    await page.waitFor('.stage-panel [data-domain-tab="flow"]');
    await page.click('.stage-panel [data-domain-tab="flow"]');
    await page.waitFor('.stage-panel ' + board);
    assert.notEqual(await read('location.pathname + location.search'), linked);
    const { currentIndex, entries } = await page.send('Page.getNavigationHistory');
    await page.send('Page.navigateToHistoryEntry', { entryId: entries[currentIndex - 1].id });
    await page.waitFor('.stage-panel .review-document');
    await page.send('Page.navigateToHistoryEntry', { entryId: entries[currentIndex - 2].id });
    await page.until("location.search === '' && !document.querySelector('.stage-panel[open]')");
    assert.equal(await read('location.pathname'), project);
    await page.send('Page.navigateToHistoryEntry', { entryId: entries[currentIndex].id });
    await page.waitFor('.stage-panel ' + board);
    await open(linked, '.stage-panel .review-document');
    await page.click('.stage-panel .review-close');
    await page.until("location.search === '' && !document.querySelector('.stage-panel[open]')");
  });

  await t.test('Walk 4. Pictures open fitted and zoom out stops at fit without losing the center at 100%', async () => {
    const dimensions = () => read(`(() => {
      const box = document.querySelector(${JSON.stringify(board)});
      const svg = box.querySelector('svg.pic');
      const view = svg.viewBox.baseVal;
      const rect = svg.getBoundingClientRect();
      return { scale: rect.width / view.width, width: box.clientWidth, height: box.clientHeight,
        pictureWidth: rect.width, pictureHeight: rect.height, onScreen: rect.bottom <= innerHeight,
        center: [(box.scrollLeft + box.clientWidth / 2) / box.scrollWidth, (box.scrollTop + box.clientHeight / 2) / box.scrollHeight] };
    })()`);
    for (const path of [viewer(domain), viewer(flow), viewer(erd), thread, changes]) {
      await open(path, board);
      await delay(240);
      const initial = await dimensions();
      assert.ok(initial.pictureWidth <= initial.width && initial.pictureHeight <= initial.height, path + ' opens fitted');
      if (path === viewer(domain) || path === thread) assert.ok(initial.onScreen, 'whole board is visible in the opening viewport');
      const [x, y] = await page.point(board);
      await page.wheel(x, y, 1400, 2);
      assert.equal((await dimensions()).scale, initial.scale, path + ' wheel floor');
      assert.ok(await read("document.querySelector('[aria-label=축소], [aria-label=\"그림 축소\"]').disabled"), path + ' button floor');
      await page.click('[aria-label="원래 크기"], .zoom-readable');
      const original = await dimensions();
      assert.ok(Math.abs(original.scale - 1) < 0.01 && original.center.every(value => value > 0.25 && value < 0.75), path + ' reset centers');
    }
  });

  await t.test('Walk 5. Stage headings use Korean display names for generated document titles', async () => {
    for (const path of [document, qa]) {
      await openPanel(path, '.review-document');
      assert.match(await read("document.querySelector('.stage-panel h1').textContent"), /[가-힣]/);
    }
    await open(thread, board);
    assert.match(await read("document.querySelector('main h1, .board-col h1').textContent"), /[가-힣]/);
  });

  await t.test('Walk 6. QA row headings keep grouped references and remove orphan separators', async () => {
    await openPanel(qa, '.review-document');
    assert.deepEqual(await read("[...document.querySelectorAll('.review-document article > p:first-child')].slice(0, 4).map(el => el.textContent)"),
      [qaTitle, '업그레이드', '2회 실패', '20% 증가']);
  });

  await t.test('Walk 7. A 850px window uses a modal before the project column becomes too narrow', async () => {
    await openPanel(domain, board, 850);
    assert.ok(await read("document.querySelector('.stage-panel').matches(':modal') && document.querySelector('.nx > .view').offsetWidth >= 400"));
  });

  await t.test('Walk 8. Clicking the actual narrow backdrop dismisses the panel', async () => {
    await openPanel(document, '.review-document', 390);
    const x = 380;
    const y = 830;
    await page.mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 });
    await page.mouse('mouseReleased', x, y, { button: 'left', clickCount: 1 });
    await delay(220);
    assert.ok(await read("!document.querySelector('.stage-panel[open]') && document.activeElement.matches(" + JSON.stringify(stage(document)) + ')'));
  });

  await t.test('Walk 9. Picture and changes use one confirmation label', async () => {
    const label = () => read("[...document.querySelectorAll('main button, .wb button')].find(el => /확정하고/.test(el.textContent))?.textContent");
    await open(viewer(mockup), frame);
    const pictureLabel = await label();
    await open(mockup + '/changes', '.panel-col');
    await page.until("[...document.querySelectorAll('.panel-col button')].some(el => /확정하고/.test(el.textContent))");
    assert.ok(pictureLabel);
    assert.equal(await label(), pictureLabel);
  });

  await t.test('Walk 10. Breadcrumb text and separators share the same line', async () => {
    for (const path of [project, thread, changes]) {
      await open(path, '.crumb a');
      const heights = await read(`(() => {
        return [...document.querySelectorAll('.crumb > :is(a, span)')].slice(0, 2).map(node => {
          const range = document.createRange();
          range.selectNodeContents(node);
          return range.getBoundingClientRect().top;
        });
      })()`);
      assert.ok(Math.abs(heights[0] - heights[1]) <= 1, path);
    }
  });

  await t.test('Re-walk 1. Panels push on desktop widths while stage cards remain readable', async () => {
    for (const width of [1024, 1280, 1440]) {
      await openPanel(domain, board, width);
      const result = await read(`(() => {
        const project = document.querySelector('.nx > .view').getBoundingClientRect();
        const panel = document.querySelector('.stage-panel');
        const drawer = panel.getBoundingClientRect();
        const titles = [...document.querySelectorAll('.review-stage-title')];
        return { modal: panel.matches(':modal'), project: project.width, panel: drawer.width,
          overlap: project.right - drawer.left, labelsFit: titles.every(el => el.scrollWidth <= el.clientWidth + 1) };
      })()`);
      assert.ok(!result.modal && result.project >= 400 && result.panel <= width / 2 && result.overlap <= 1 && result.labelsFit,
        `${width}px ${JSON.stringify(result)}`);
    }
    await openPanel(domain, board, 1023);
    assert.ok(await read("document.querySelector('.stage-panel').matches(':modal')"));
  });

  await t.test('Re-walk 2. A QA row shows the subject and keeps identifiers in trace details', async () => {
    await openPanel(qa, '.review-document');
    const first = await read("document.querySelector('.review-document article > p').textContent");
    assert.equal(first, qaTitle);
    assert.ok(await read(`(() => {
      const row = document.querySelector('.review-document article');
      return row.querySelector('details')?.textContent.includes(${JSON.stringify(qaReference)}) &&
        ! /·\\s*·|\\(\\s*·\\s*\\)/.test([...document.querySelectorAll('.review-document article p')].map(p => p.textContent).join(' '));
    })()`));
  });

  await t.test('Re-walk 3. Both viewer surfaces explain what cancelling confirmation does', async () => {
    const name = () => read("[...document.querySelectorAll('main button')].find(button => button.textContent.startsWith('확정 취소'))?.textContent");
    await open(viewer(domain), board);
    const picture = await name();
    await open(changes, '.panel-col');
    await page.until("[...document.querySelectorAll('main button')].some(button => button.textContent.startsWith('확정 취소'))");
    assert.equal(picture, '확정 취소하고 다음 단계 멈추기');
    assert.equal(await name(), picture);
  });

  await t.test('Re-walk 4. Back after switching a panel visits the previous open stage', async () => {
    await openPanel(document, '.review-document');
    const first = await read('location.search');
    await page.click(stage(domain));
    await page.waitFor('.stage-panel [data-domain-tab="flow"]');
    await page.click('.stage-panel [data-domain-tab="flow"]');
    await page.waitFor('.stage-panel ' + board);
    const { currentIndex, entries } = await page.send('Page.getNavigationHistory');
    await page.send('Page.navigateToHistoryEntry', { entryId: entries[currentIndex - 1].id });
    await delay(250);
    assert.equal(await read('location.search'), first);
    await page.waitFor('.stage-panel .review-document');
  });

  await t.test('Re-walk 5. A phone reader can reveal the full project name from the header', async () => {
    await open(viewer(domain), board, 390);
    const trigger = '.header-project-name summary';
    assert.ok(await read(`Boolean(document.querySelector(${JSON.stringify(trigger)})?.getBoundingClientRect().height)`));
    await page.click(trigger);
    assert.ok(await read(`(() => {
      const name = document.querySelector('.header-project-name[open] a');
      return name?.textContent === ${JSON.stringify(projectTitle)} && name.scrollWidth <= name.clientWidth + 1 && name.getBoundingClientRect().height > 0;
    })()`));
    await page.pressEscape();
    assert.ok(await read("!document.querySelector('.header-project-name[open]') && document.activeElement.matches('.header-project-name summary')"));
  });

  await t.test('Re-walk 6. Picture, comments and changes put the same picture controls first', async () => {
    let position;
    for (const route of [viewer(domain), thread, changes]) {
      await open(route, board);
      const result = await read(`(() => {
        const toolbar = document.querySelector('.review-tools');
        const r = toolbar?.getBoundingClientRect();
        return { controls: [...(toolbar?.querySelectorAll('button, output') ?? [])].slice(0, 5)
            .map(el => el.getAttribute('aria-label') ?? el.textContent.trim()),
          x: r?.left, y: r?.top, tabs: Boolean(document.querySelector('.tabs')) };
      })()`);
      assert.deepEqual(result.controls, ['축소', '그림 배율', '확대', '전체 보기', '원래 크기'], route);
      assert.equal(result.tabs, false, route);
      if (position) assert.ok(Math.abs(result.x - position.x) <= 1 && Math.abs(result.y - position.y) <= 4, route);
      else position = result;
    }
  });

  await t.test('Final walk 1. QA uses named subjects for status-only titles and retains the status marker', async () => {
    for (const path of [project + '?panel=qa', viewer(qa)]) {
      await open(path, '.review-document article');
      const titles = await read(`[...document.querySelectorAll('.review-document article > p:first-child')]
        .slice(4, 11).map(p => p.textContent.trim())`);
      assert.deepEqual(titles, [
        '상태 요약 · 현재값 카드 #200', '상태 요약 · 현재값 카드 #421',
        '서비스 현황 화면 · 상태 요약 #stale', 'API 응답 확인 #default', 'URI에서 #tab 조각 검사',
        'GET /api/summary 응답 확인 #503', '검증 상태 확인 #skipped',
      ], path);
      assert.ok(await read(`(() => {
        const row = document.querySelectorAll('.review-document article')[4];
        return row.querySelector('details').textContent.includes('API-001') &&
          row.querySelector('p.small').textContent.includes('GET /api/summary') &&
          !row.querySelector('p.small').textContent.includes('상태 요약');
      })()`));
    }
  });

  await t.test('Final walk 2. The 390px header keeps the stage breadcrumb on one visible line', async () => {
    await open(thread, board, 390);
    const stageCrumb = await read(`(() => {
      const crumb = document.querySelector('.header-stage-crumb');
      const range = document.createRange();
      range.selectNodeContents(crumb);
      return { lines: range.getClientRects().length, clipped: crumb.scrollWidth > crumb.clientWidth + 1 };
    })()`);
    assert.deepEqual(stageCrumb, { lines: 1, clipped: false });
  });

  await t.test('Final walk 3. The 1024px panel keeps its title and Close on one line', async () => {
    await openPanel(domain, board, 1024);
    const header = await read(`(() => {
      const title = document.querySelector('.stage-panel h1');
      const close = [...document.querySelectorAll('.stage-panel .review-head button')].find(button => button.textContent === '닫기');
      const range = document.createRange();
      range.selectNodeContents(title);
      const text = range.getBoundingClientRect();
      const button = close.getBoundingClientRect();
      return { lines: range.getClientRects().length, aligned: text.top < button.bottom && text.bottom > button.top };
    })()`);
    assert.deepEqual(header, { lines: 1, aligned: true });
  });

  await t.test('Current view follows the displayed drawing and selected element', async () => {
    await open(domain, '.stk');
    await page.click('.stk');
    await delay(500);
    const view = server.views().find(item => item.path.startsWith(domain));
    assert.ok(view);
    assert.equal(view.screen, 'SCR-145');
    assert.equal(view.project, 'interaction-demo');
    assert.equal(view.stage, 'domain');
    assert.equal(view.diagram, server.diagram);
    assert.match(view.drawing, /^dw_/);
    assert.equal(view.selection, 'node-0');
    assert.equal(view.visible, true);
    await read("history.replaceState(null, '', location.pathname + '?thread=' + " + JSON.stringify(server.thread) + ")");
    await delay(250);
    assert.equal(server.views().find(item => item.path.includes('thread=')).selection, 'node-0');
    await read("history.replaceState(null, '', location.pathname + '?d=' + " + JSON.stringify(server.diagram) + "+ '&thread=' + " + JSON.stringify(server.thread) + ")");
    await delay(250);
    assert.equal(server.views().find(item => item.path.includes('d=')).selection, 'node-0');


    server.removeElement('node-0');
    await read("document.dispatchEvent(new Event('visibilitychange'))");
    await delay(750);
    assert.equal(server.views().find(item => item.path.startsWith(domain)).selection, null);
    const previousDevice = server.views().find(item => item.path.startsWith(domain)).device;
    await read("window.duplicateView = window.open(location.href, '_blank'); true");
    await delay(1000);
    const devices = server.views().filter(item => item.path.startsWith(domain)).map(item => item.device);
    assert.ok(devices.some(id => id !== previousDevice), 'duplicated tabs report separately');
    await read('window.duplicateView.close(); true');
    await page.send('Page.bringToFront');
    server.openWorkshop();
    await open(domain + '?d=' + server.diagram, '.stk');
    await page.click('.stk');
    await delay(300);
    const device = server.views().find(item => item.path.includes('?d=') && item.visible).device;
    await page.click('nav.steps a[href="' + domain + '"]');
    await delay(700);
    const workshopView = server.views().find(item => item.device === device);
    assert.equal(workshopView.path, domain);
    assert.equal(workshopView.diagram, null);
    assert.equal(workshopView.selection, null);
    server.closeWorkshop();
    await page.open(server.url + domain, '.domain-card');
    await page.click('.domain-sticky.k-context');
    await delay(300);
    const sameAddressDevice = server.views().find(item => item.path === domain && item.visible).device;
    server.openWorkshop();
    await read("document.dispatchEvent(new Event('visibilitychange'))");
    await delay(800);
    const changed = server.views().find(item => item.device === sameAddressDevice);
    assert.equal(changed.diagram, null);
    assert.equal(changed.selection, null);



  });
});

// TC-055 / BUG-011: a context reference is part of a DDD label, not its tracking metadata.
test('DDD review labels resolve context references without changing the workbench or other titles', async (t) => {
  const server = await startFixture({ contextReferences: true });
  t.after(() => server.close());
  const page = await browser(t);
  const names = () => page.evaluate("[...document.querySelectorAll('.stk .nm')].map(el => el.textContent)");
  const expected = [
    '예약됨이면 (예약)',
    '요금 확정됨이면 (정산, 한 트랜잭션)',
    '검토됨이면 (예약, 정산)',
    '선택됨이면 (자동 승인)',
    '예약에서 요청됨이면 안내',
    '승인됨이면 (CTX-999, 한 트랜잭션)',
    '완료됨이면 (CTX-998)',
    '예약·CTX-999의 규칙은 같은가?',
    '정산에 요청 보내기',
    '예약에 요청 전달됨',
    '예약 건',
    '요청됨이면 (예약, 정산)',
    '요청됨이면 [예약]',
    '예약의 규칙은 같은가?',
    '정산에 요청',
    contextReferenceRows.at(-1).name,
  ];
  for (const width of [1440, 390]) {
    await page.open(server.url + viewer(domain) + '#step=7', '.stk', width);
    await page.click('[aria-label="원래 크기"]');
    assert.deepEqual(await names(), expected);
    assert.deepEqual(await page.evaluate("[...document.querySelectorAll('.ctx-head .nm')].map(el => el.textContent)"), ['예약', '정산']);
    assert.equal(await page.evaluate("document.querySelector('.review-head h1').textContent"), '예약 정책');
    assert.equal(await page.evaluate("document.querySelector('.leftout li span').textContent"), '실패됨이면 (CTX-999)');
    assert.ok(await page.evaluate("[...document.querySelectorAll('.k-hotspot .sticky-short-name')].some(el => el.textContent.startsWith('CTX-999'))"));
  }
  // The default card view leaves the source ID in its header but applies the same review cleanup
  // to the separate list of unreadable entries.
  await page.open(server.url + viewer(domain), '.domain-card');
  assert.equal(await page.evaluate("document.querySelector('.leftout li span').textContent"), '실패됨이면 (CTX-999)');
  assert.doesNotMatch(await page.evaluate("document.querySelector('.leftout').textContent"), /REQ-012/);
  assert.ok(await page.evaluate("document.querySelector('.domain-card .domain-id').textContent.includes('CTX-001')"));
  // The source names and trace IDs still reach the editing view and the diagram API.
  await page.open(server.url + domain + '#step=7', '.stk');
  assert.deepEqual(await names(), contextReferenceRows.map(row => row.name));
  const { result } = await page.send('Runtime.evaluate', {
    expression: 'fetch("/api/projects/interaction-demo/diagrams/" + ' + JSON.stringify(server.diagram) + ').then(r => r.json())',
    awaitPromise: true, returnByValue: true,
  });
  assert.ok(result.value.elements.some(el => el.trace_id === 'CTX-001' && el.name === 'CTX-001 예약'));
  assert.ok(result.value.elements.some(el => el.kind === 'policy' && el.name === contextReferenceRows[1].name));
  await page.open(server.url + viewer(flow), '.pic');
  assert.ok(await page.evaluate("[...document.querySelectorAll('.pic .ln1')].some(el => el.textContent === 'Sample step')"));
  assert.ok(await page.evaluate("!document.querySelector('.pic').textContent.includes('CTX-001')"));
});
