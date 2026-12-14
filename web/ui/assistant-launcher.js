const RoadSenseAssistant = (() => {
  const asset = new URL('pangu-assistant.png', document.currentScript.src).href;
  const home = new URL('../', document.currentScript.src);
  const pageParams = new URLSearchParams(location.search);
  const onChatPage = location.pathname.endsWith('/assistant.html');
  const source = pageParams.get('source') === 'database' ? 'database' : 'snapshot';
  const recordId = pageParams.get('id');
  const defaultId = source === 'database' && /^[1-9]\d{0,18}$/.test(recordId || '') ? recordId : null;
  const prompts = ['有什么可以帮到您？', '问问我关于养护工单', '一起看看道路病害'];

  function chatUrl(defectId) {
    const address = new URL('assistant.html', home);
    const current = new URL(location.href);
    const source = pageParams.get('source') === 'database' ? 'database' : 'snapshot';
    address.searchParams.set('source', source);
    if (defectId != null && source === 'database') {
      address.searchParams.set('id', String(defectId));
      current.searchParams.set('id', String(defectId));
    }
    address.searchParams.set('from', current.pathname + current.search + current.hash);
    return address.href;
  }

  if (onChatPage && pageParams.get('view') === 'compact') {
    document.body.classList.add('assistant-embedded');
    window.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.isComposing || window.parent === window) return;
      event.preventDefault();
      window.parent.postMessage('roadsense:close-assistant', location.origin === 'null' ? '*' : location.origin);
    });
    return {asset, chatUrl};
  }

  const widget = document.createElement('div');
  widget.className = 'assistant-widget';
  const dock = document.createElement('button');
  dock.className = 'assistant-dock';
  dock.type = 'button';
  dock.setAttribute('aria-label', '打开盘古浮动聊天');
  dock.setAttribute('aria-expanded', 'false');
  dock.setAttribute('aria-haspopup', 'dialog');
  dock.setAttribute('aria-controls', 'assistant-panel');

  const bubble = document.createElement('span');
  bubble.className = 'assistant-dock__bubble';
  bubble.setAttribute('aria-hidden', 'true');
  bubble.textContent = prompts[0];
  const image = document.createElement('img');
  image.className = 'assistant-dock__avatar';
  image.alt = '';
  image.src = asset;
  image.width = 70;
  image.height = 70;
  dock.append(bubble, image);

  const panel = document.createElement('section');
  panel.id = 'assistant-panel';
  panel.className = 'assistant-panel';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-labelledby', 'assistant-panel-title');
  panel.innerHTML = `
    <header class="assistant-panel__header">
      <div><h2 id="assistant-panel-title">盘古助手</h2><p class="assistant-panel__context" hidden></p></div>
      <a class="assistant-panel__full">完整聊天 ↗</a>
      <button type="button" class="assistant-panel__close" aria-label="关闭浮动聊天">×</button>
    </header>
    <iframe class="assistant-panel__frame" title="盘古浮动聊天"></iframe>
  `;
  const frame = panel.querySelector('iframe');
  const full = panel.querySelector('a');
  const context = panel.querySelector('.assistant-panel__context');
  const close = panel.querySelector('button');
  widget.append(dock, panel);
  document.body.append(widget);
  let activeId = defaultId;

  function showPanel(open, restoreFocus = true) {
    if (open && !frame.hasAttribute('src')) {
      const address = new URL(chatUrl(activeId));
      address.searchParams.set('view', 'compact');
      frame.src = address.href;
      full.href = chatUrl(activeId);
      context.hidden = activeId == null;
      context.textContent = activeId == null ? '' : '病害 RD-' + String(activeId).padStart(4, '0');
    }
    panel.hidden = !open;
    dock.setAttribute('aria-expanded', String(open));
    dock.setAttribute('aria-label', open ? '关闭盘古浮动聊天' : '打开盘古浮动聊天');
    bubble.hidden = open;
    if (restoreFocus) (open ? close : dock).focus({preventScroll: true});
  }

  function setContext(container = document.body, defectId = defaultId) {
    const nextId = source === 'database' && defectId != null ? String(defectId) : null;
    if (widget.parentElement === container && activeId === nextId) return;
    showPanel(false, false);
    frame.removeAttribute('src');
    activeId = nextId;
    container.append(widget);
  }

  dock.onclick = () => showPanel(panel.hidden);
  close.onclick = () => showPanel(false);
  if (onChatPage) {
    full.onclick = event => {
      event.preventDefault();
      showPanel(false, false);
      document.getElementById('assistant-message').focus();
    };
  }
  window.addEventListener('keydown', event => {
    if (!panel.hidden && event.key === 'Escape' && !event.isComposing) {
      event.preventDefault();
      showPanel(false);
    }
  });
  window.addEventListener('message', event => {
    if (!panel.hidden && event.source === frame.contentWindow && event.origin === location.origin
        && event.data === 'roadsense:close-assistant') showPanel(false);
  });
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    let index = 0;
    setInterval(() => {
      if (document.hidden || dock.matches(':hover, :focus-within')) return;
      index = (index + 1) % prompts.length;
      bubble.textContent = prompts[index];
    }, 6500);
  }

  return {asset, chatUrl, setContext};
})();
