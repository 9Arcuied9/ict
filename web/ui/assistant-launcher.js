const RoadSenseAssistant = (() => {
  const asset = new URL('pangu-assistant.png', document.currentScript.src).href;
  const home = new URL('../', document.currentScript.src);
  const pageParams = new URLSearchParams(location.search);
  const onChatPage = location.pathname.endsWith('/assistant.html');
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

  const dock = document.createElement('a');
  dock.className = 'assistant-dock';
  dock.href = onChatPage ? '#assistant-message' : chatUrl();
  dock.setAttribute('aria-label', onChatPage ? '向盘古提问' : '与盘古助手聊天');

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
  document.body.append(dock);

  if (onChatPage) {
    dock.onclick = event => {
      event.preventDefault();
      document.getElementById('assistant-message').focus();
    };
  }
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    let index = 0;
    setInterval(() => {
      if (document.hidden || dock.matches(':hover, :focus-within')) return;
      index = (index + 1) % prompts.length;
      bubble.textContent = prompts[index];
    }, 6500);
  }

  return {asset, chatUrl};
})();
