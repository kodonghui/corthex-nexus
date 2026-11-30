import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

export async function browser(t) {
  const profile = mkdtempSync(join(tmpdir(), 'nexus-chromium-'));
  const chrome = spawn(process.env.CHROME_PATH || 'google-chrome', [
    '--headless', '--no-sandbox', '--no-first-run', '--disable-background-networking',
    '--remote-debugging-pipe', '--user-data-dir=' + profile,
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  t.after(async () => {
    if (chrome.pid && chrome.exitCode === null && chrome.signalCode === null) {
      const ended = once(chrome, 'exit');
      chrome.kill();
      await ended;
    }
    rmSync(profile, { force: true, recursive: true });
  });
  const pending = new Map();
  let serial = 0;
  let received = '';
  const fail = (error) => {
    for (const reply of pending.values()) reply(undefined, error);
  };
  chrome.on('error', fail);
  chrome.on('exit', () => fail(new Error('Chromium exited')));
  chrome.stdio[3].on('error', fail);
  chrome.stdio[4].on('error', fail);
  chrome.stdio[4].setEncoding('utf8').on('data', (chunk) => {
    received += chunk;
    const messages = received.split('\0');
    received = messages.pop();
    for (const message of messages) {
      const { id, result, error } = JSON.parse(message);
      pending.get(id)?.(result, error && new Error(error.message));
    }
  });
  function call(method, params = {}, sessionId) {
    const id = ++serial;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reply(undefined, new Error(method + ' timed out')), 5000);
      function reply(value, error) {
        clearTimeout(timer);
        pending.delete(id);
        if (error) reject(error);
        else resolve(value);
      }
      pending.set(id, reply);
      chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0', (error) => {
        if (error) reply(undefined, error);
      });
    });
  }
  const { targetId } = await call('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params) => call(method, params, sessionId);
  const evaluate = async (expression, contextId) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, contextId });
    if (exceptionDetails) throw new Error(result.description ?? exceptionDetails.text);
    return result.value;
  };
  const mouse = (type, x, y, options = {}) => send('Input.dispatchMouseEvent', { type, x, y, ...options });
  const query = (selector) => 'document.querySelector(' + JSON.stringify(selector) + ')';
  const visible = (selector) => 'Boolean(' + query(selector) + '?.getBoundingClientRect().width)';
  const until = async (probe) => {
    for (let attempt = 0; attempt < 120; attempt += 1) {
      try {
        if (await evaluate(probe)) return;
      } catch (error) {
        if (!/context was destroyed|cannot find context|Cannot find default execution context/i.test(error.message)) throw error;
      }
      await delay(50);
    }
    throw new Error('Timed out: ' + probe);
  };
  await send('Page.enable');
  return {
    evaluate, send, mouse,
    async open(url, selector, width = 1440) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 850, deviceScaleFactor: 1, mobile: false });
      await send('Page.navigate', { url });
      await until('location.href === ' + JSON.stringify(url) + ' && ' + visible(selector));
    },
    point(selector) {
      return evaluate(`(() => { const el = ${query(selector)};
        el.scrollIntoView({ block: 'center', inline: 'nearest' });
        const r = el.getBoundingClientRect();
        return [r.left + Math.min(r.width, innerWidth) / 2, r.top + r.height / 2]; })()`);
    },
    async click(selector) {
      const [x, y] = await this.point(selector);
      await mouse('mousePressed', x, y, { button: 'left', clickCount: 1 });
      await mouse('mouseReleased', x, y, { button: 'left', clickCount: 1 });
    },
    async wheel(x, y, deltaY, modifiers = 0) {
      await mouse('mouseWheel', x, y, { deltaX: 0, deltaY, modifiers });
      await delay(180);
    },
    async drag(x, y, endX, endY) {
      await mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 });
      await mouse('mouseMoved', endX, endY, { button: 'left', buttons: 1 });
      await mouse('mouseReleased', endX, endY, { button: 'left', clickCount: 1 });
    },
    async pressEscape() {
      for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', {
        type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27,
      });
    },
    waitFor: (selector) => until(visible(selector)),
    async frame() {
      const { frameTree } = await send('Page.getFrameTree');
      const { executionContextId } = await send('Page.createIsolatedWorld', {
        frameId: frameTree.childFrames[0].frame.id, worldName: 'qa',
      });
      return (expression) => evaluate(expression, executionContextId);
    },
  };
}
