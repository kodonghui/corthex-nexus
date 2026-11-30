// This script runs inside the opaque mockup sandbox. Messages carry only viewer coordinates and labels.
(() => {
  const review = document.currentScript.hasAttribute('data-review');
  function start() {
    if (window.parent === window) return;
    const channel = 'nexus-picture';
    const notify = (type, fields = {}) => window.parent.postMessage({ channel, type, ...fields }, '*');
    let scheduled = false;
    function scrollPosition() {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        const root = document.scrollingElement;
        const range = Math.max(0, root.scrollHeight - root.clientHeight);
        notify('scroll', { fraction: range ? Math.min(1, Math.max(0, root.scrollTop / range)) : 0, scrollable: range > 0 });
      });
    }
    addEventListener('scroll', scrollPosition, { passive: true });
    addEventListener('resize', scrollPosition);
    addEventListener('message', (event) => {
      if (event.source === window.parent && event.data?.channel === channel && event.data.type === 'measure') scrollPosition();
    });
    addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !event.isTrusted || event.isComposing || event.keyCode === 229 ||
          document.querySelector('dialog[open], [aria-modal="true"]') ||
          event.target?.closest?.('input, textarea, select, [contenteditable]')) return;
      setTimeout(() => { if (!event.defaultPrevented) notify('escape'); }, 0);
    });
    const size = new ResizeObserver(scrollPosition);
    size.observe(document.body);
    scrollPosition();
    if (!review) return;
    const scrub = /(?:https?:\/\/[^\s<]+|\b(?:CTX|TERM|REQ|SPEC|FL|SCR|API|TBL|DEC|TASK|TC|BUG|H|SCENE|NFR)-\d{1,6}\b|\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b)/g;
    const marks = document.createElement('div');
    marks.setAttribute('aria-hidden', 'true');
    marks.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;pointer-events:none;z-index:2147483647';
    document.documentElement.append(marks);
    let placing = false;
    let pins = [];
    let shownScreen = null;
    let checkingScreen = false;

    const screenName = (node) => [...(node?.textContent?.replace(scrub, '').trim() ?? '')].slice(0, 200).join('').trim() || null;
    const screen = () => {
      const current = document.querySelector('[data-screen][aria-pressed="true"], [role="tab"][aria-selected="true"], [aria-current="page"], [data-screen]:not([hidden]).active');
      return screenName(current);
    };

    function render() {
      const name = screen();
      shownScreen = name;
      const origin = marks.getBoundingClientRect();
      const left = origin.left + window.scrollX;
      const top = origin.top + window.scrollY;
      marks.replaceChildren(...pins.filter((pin) => pin.screen === name).map((pin) => {
        const mark = document.createElement('span');
        mark.textContent = pin.label;
        mark.style.cssText = 'position:absolute;box-sizing:border-box;width:32px;height:32px;display:grid;place-items:center;transform:translate(-50%,-50%);border:2px solid white;border-radius:50%;font:bold 14px system-ui;color:#fff;background:#0f62a8;box-shadow:0 1px 4px #0006';
        if (pin.author === 'claude') { mark.style.background = '#6929a8'; mark.style.borderRadius = '6px'; }
        if (pin.state !== 'open') mark.style.background = '#286148';
        mark.style.left = `${pin.x - left}px`;
        mark.style.top = `${pin.y - top}px`;
        return mark;
      }));
    }

    window.addEventListener('message', (event) => {
      if (event.source !== window.parent || event.data?.channel !== channel) return;
      const data = event.data;
      if (data.type === 'show') {
        placing = data.placing === true;
        document.documentElement.style.cursor = placing ? 'crosshair' : '';
        pins = Array.isArray(data.pins) ? data.pins.slice(0, 501) : [];
        render();
      } else if (data.type === 'locate' && Number.isFinite(data.x) && Number.isFinite(data.y)) {
        if (data.screen !== null && data.screen !== screen()) {
          const tab = [...document.querySelectorAll('button[data-screen], button[role="tab"]')]
            .find((button) => screenName(button) === data.screen);
          tab?.click();
        }
        requestAnimationFrame(() => {
          window.scrollTo(Math.max(0, data.x - innerWidth / 2), Math.max(0, data.y - innerHeight / 2));
          notify('located', { x: data.x - window.scrollX, request: data.request });
        });
      }
    });

    function updateScreen() {
      if (checkingScreen) return;
      checkingScreen = true;
      requestAnimationFrame(() => {
        checkingScreen = false;
        if (screen() !== shownScreen) render();
      });
    }

    window.addEventListener('click', (event) => {
      if (!placing || event.button !== 0 || event.detail === 0 || !event.isTrusted) {
        updateScreen();
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      placing = false;
      document.documentElement.style.cursor = '';
      notify('point', { x: event.pageX, y: event.pageY, screen: screen() });
    }, true);

    // Presentation-only fields can contain tracking keys in older uploaded mockups.
    function clean(root) {
      if (root.nodeType === Node.TEXT_NODE) {
        if (!root.parentElement?.closest('script,style,textarea,[contenteditable]')) {
          const text = root.data.replace(scrub, '').replace(/\s+([,;])/g, '$1');
          if (text !== root.data) root.data = text;
        }
        return;
      }
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let entry = walker.nextNode(); entry; entry = walker.nextNode()) clean(entry);
    }

    clean(document.body);
    new MutationObserver((changes) => {
      updateScreen();
      for (const change of changes) {
        if (change.target === marks || marks.contains(change.target)) continue;
        if (change.type === 'characterData') clean(change.target);
        else for (const node of change.addedNodes) clean(node);
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-selected', 'aria-current', 'hidden', 'class'] });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
