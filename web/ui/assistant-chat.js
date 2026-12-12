(() => {
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const source = params.get('source') === 'database' ? 'database' : 'snapshot';
  const requestedId = params.get('id');
  const defectId = source === 'database' && /^[1-9]\d{0,18}$/.test(requestedId || '') ? requestedId : null;
  const home = new URL('overview.html', location.href);
  home.searchParams.set('source', source);
  $('assistant-home').href = $('assistant-return').href = home.href;

  const fromPath = params.get('from') || '';
  if (/^\/(?![\\/])/.test(fromPath)) {
    const from = new URL(fromPath, home);
    if (from.origin === home.origin && from.protocol === home.protocol && /\/(overview\.html|map\.html|desk\.html|index\.html|map\/)?$/.test(from.pathname)) {
      $('assistant-return').href = from.href;
      $('assistant-return').textContent = '← 返回上一页';
    }
  }
  if (defectId) {
    const record = new URL(home);
    record.searchParams.set('id', defectId);
    record.hash = 'archive';
    $('assistant-defect').textContent = '病害 RD-' + defectId.padStart(4, '0');
    $('assistant-defect-link').href = record.href;
    $('assistant-scope').hidden = $('assistant-context-prompt').hidden = false;
  }

  const input = $('assistant-message');
  const messages = $('assistant-messages');
  const status = $('assistant-status');
  const starters = [...document.querySelectorAll('[data-question]')];
  const history = [];
  let waiting = false;

  function updateActions() {
    $('assistant-send').disabled = waiting || !input.value.trim();
    $('new-assistant-chat').disabled = waiting;
    for (const button of starters) button.disabled = waiting;
  }

  function message(role, text) {
    const bubble = document.createElement('article');
    bubble.className = 'assistant-message assistant-message--' + role;
    const speaker = document.createElement('strong');
    speaker.textContent = role === 'user' ? '你' : '盘古助手';
    if (role === 'model') {
      const avatar = document.createElement('img');
      avatar.src = RoadSenseAssistant.asset;
      avatar.alt = '';
      bubble.append(avatar);
    }
    const body = document.createElement('div');
    const content = document.createElement('p');
    if (role === 'model') {
      for (const [index, part] of text.split(/\*\*([^*\n]+)\*\*/).entries()) {
        if (index % 2 === 0) content.append(part);
        else {
          const emphasis = document.createElement('b');
          emphasis.textContent = part;
          content.append(emphasis);
        }
      }
    } else content.textContent = text;
    body.append(speaker, content);
    bubble.append(body);
    messages.append(bubble);
    return bubble;
  }

  function updateConversation() {
    messages.hidden = messages.childElementCount === 0;
    $('assistant-welcome').hidden = !messages.hidden;
    const scroll = $('assistant-scroll');
    scroll.scrollTop = scroll.scrollHeight;
  }

  async function send(question) {
    question = question.trim();
    if (!question || waiting || Array.from(question).length > 400) return;
    waiting = true;
    input.value = '';
    updateActions();
    const pending = message('user', question);
    updateConversation();
    status.textContent = '盘古正在回答…';

    try {
      const response = await fetch('/api/assistant/chat', {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({question, defect_id: defectId, history: history.slice(-4)}),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || typeof data?.answer !== 'string') {
        const unavailable = !data || data.detail === 'Not Found';
        const hint = unavailable ? '请通过运行后端的 Overview 打开盘古助手。' : '暂时无法取得回答，请重试。';
        throw new Error(typeof data?.detail === 'string' && !unavailable ? data.detail : hint);
      }
      history.push({question, answer: data.answer.slice(0, 3500)});
      message('model', data.answer);
      updateConversation();
      status.textContent = '';
    } catch (error) {
      pending.remove();
      input.value ||= question;
      updateConversation();
      status.textContent = error instanceof TypeError ? '无法连接盘古服务，请检查后端连接。' : error.message;
    } finally {
      waiting = false;
      updateActions();
    }
  }

  $('assistant-form').onsubmit = event => {
    event.preventDefault();
    send(input.value);
  };
  for (const starter of starters) starter.onclick = () => send(starter.dataset.question);
  input.oninput = updateActions;
  input.onkeydown = event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      $('assistant-form').requestSubmit();
    }
  };
  $('new-assistant-chat').onclick = () => {
    history.length = 0;
    messages.replaceChildren();
    input.value = status.textContent = '';
    updateConversation();
    updateActions();
    input.focus();
  };
})();
