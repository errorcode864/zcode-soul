(() => {
  const ID = 'composer-align-fix';
  const VERSION = '0.1.0';
  const STYLE_ID = 'zcode-soul-composer-align-fix-style';

  const root = (window.__zcodeSoul = window.__zcodeSoul || {});
  const registry = (root.registry = root.registry || {});

  if (registry[ID]) {
    if (typeof registry[ID].teardown === 'function') {
      registry[ID].teardown();
    } else {
      return;
    }
  }

  function ensureStyle() {
    let style = document.getElementById(STYLE_ID);
    if (!style) {
      style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = `
        .history-message {
          padding-left: 6px !important;
          padding-right: 6px !important;
          box-sizing: border-box !important;
        }
      `;
      (document.head || document.documentElement).appendChild(style);
    }
  }

  ensureStyle();

  registry[ID] = {
    version: VERSION,
    teardown() {
      const style = document.getElementById(STYLE_ID);
      if (style) style.remove();
      delete registry[ID];
    },
  };
})();
