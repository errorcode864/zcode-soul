(() => {
  const ID = 'subagents-helper';
  const VERSION = '1.0.0';
  const STYLE_ID = 'zcode-soul-subagents-helper-style';
  const PILL_ATTR = 'data-zcode-soul-ended-pill';
  const ITEM_ATTR = 'data-side-pane-open-tab-item';
  const ANCHOR_ITEM = 'selection-side-conversation';
  const CUSTOM_ITEM = 'zcode-soul-subagents';

  const root = (window.__zcodeSoul = window.__zcodeSoul || {});
  const registry = (root.registry = root.registry || {});

  if (registry[ID]) {
    if (typeof registry[ID].teardown === 'function') {
      registry[ID].teardown();
    } else {
      return;
    }
  }

  const ENDED_RE = /^已结束\s*\d+$/;
  const BOT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-bot size-6 text-foreground-subtle" aria-hidden="true"><path d="M12 8V4H8"></path><rect width="16" height="12" x="4" y="8" rx="2"></rect><path d="M2 14h2"></path><path d="M20 14h2"></path><path d="M15 13v2"></path><path d="M9 13v2"></path></svg>`;

  // --- Feature 1: Hide "已结束 N" floating pill above composer ---
  function ensureStyle() {
    let style = document.getElementById(STYLE_ID);
    if (!style) {
      style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = `
        [${PILL_ATTR}="1"] {
          display: none !important;
        }
      `;
      (document.head || document.documentElement).appendChild(style);
    }
  }

  function hideEndedPills() {
    ensureStyle();
    const regions = document.querySelectorAll('.chat-composer-region');
    if (!regions.length) return;

    for (const region of regions) {
      const buttons = region.querySelectorAll('button');
      for (const btn of buttons) {
        const text = (btn.textContent || '').replace(/\s+/g, ' ').trim();
        if (ENDED_RE.test(text)) {
          btn.setAttribute(PILL_ATTR, '1');
        }
      }
    }
  }

  // --- Feature 2: Add "子智能体" entry to the side pane "打开" menu ---
  function clickPopoverHeader(retriesLeft) {
    const poppers = document.querySelectorAll(
      '[data-radix-popper-content-wrapper], [role="dialog"], [data-slot="popover-content"], [data-slot="hover-card-content"]'
    );
    for (const pop of poppers) {
      const btns = pop.querySelectorAll('button, [role="button"]');
      for (const btn of btns) {
        const t = (btn.textContent || '').replace(/\s+/g, ' ').trim();
        const r = btn.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && t.startsWith('子智能体目录')) {
          btn.click();
          return;
        }
      }
    }
    if (retriesLeft > 0) {
      setTimeout(() => clickPopoverHeader(retriesLeft - 1), 30);
    }
  }

  function openSubagentsTab() {
    // If the subagents tab is already open in the side pane, activate it
    const closeBtn = document.querySelector('button[aria-label="关闭 子智能体目录"]');
    if (closeBtn) {
      const tabBtn =
        closeBtn.closest('[role="tab"]') ||
        closeBtn.parentElement?.querySelector('button:not([aria-label^="关闭"])') ||
        closeBtn.parentElement;
      if (tabBtn && typeof tabBtn.click === 'function') {
        tabBtn.click();
        return;
      }
    }

    // Otherwise trigger the hidden "已结束 N" pill and auto-click the popover header
    const hiddenPill = document.querySelector(
      `.chat-composer-region button[${PILL_ATTR}="1"]`
    );
    if (hiddenPill) {
      hiddenPill.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
      hiddenPill.click();
      setTimeout(() => clickPopoverHeader(12), 30);
    }
  }

  function injectMenuItems() {
    const anchors = document.querySelectorAll(`[${ITEM_ATTR}="${ANCHOR_ITEM}"]`);
    if (!anchors.length) return;

    for (const anchor of anchors) {
      const container = anchor.parentElement;
      if (!container || container.querySelector(`[${ITEM_ATTR}="${CUSTOM_ITEM}"]`)) continue;

      const item = anchor.cloneNode(true);
      item.setAttribute(ITEM_ATTR, CUSTOM_ITEM);

      const iconBox = item.querySelector('span.flex.size-12');
      if (iconBox) {
        iconBox.innerHTML = BOT_SVG;
      }

      const textWrap = item.querySelector('span.min-w-0.flex-1');
      if (textWrap) {
        const titleEl = textWrap.querySelector('span.font-semibold');
        if (titleEl) titleEl.textContent = '子智能体';
        const descEl =
          textWrap.querySelector('span.text-foreground-subtle span[title]') ||
          textWrap.querySelector('span.text-foreground-subtle');
        if (descEl) {
          descEl.textContent = '查看当前会话的子智能体目录与结果。';
          if (descEl.hasAttribute('title')) {
            descEl.setAttribute('title', '查看当前会话的子智能体目录与结果。');
          }
        }
      }

      item.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openSubagentsTab();
      });

      anchor.insertAdjacentElement('afterend', item);
    }
  }

  function run() {
    hideEndedPills();
    injectMenuItems();
  }

  let timer = null;
  function scheduleRun() {
    if (timer !== null) return;
    timer = setTimeout(() => {
      timer = null;
      run();
    }, 120);
  }

  const observer = new MutationObserver(scheduleRun);
  if (document.body) {
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }

  run();

  registry[ID] = {
    version: VERSION,
    teardown() {
      observer.disconnect();
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      const style = document.getElementById(STYLE_ID);
      if (style) style.remove();
      document.querySelectorAll(`[${PILL_ATTR}]`).forEach((el) => el.removeAttribute(PILL_ATTR));
      document.querySelectorAll(`[${ITEM_ATTR}="${CUSTOM_ITEM}"]`).forEach((el) => el.remove());
      delete registry[ID];
    },
  };
})();
