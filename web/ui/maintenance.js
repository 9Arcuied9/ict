const InspectionMaintenance = (() => {
  const template = document.createElement('template');
  template.innerHTML = `
    <div class="maintenance-panel">
      <section class="maintenance-section" data-orders>
        <div class="maintenance-heading">
          <h3>养护工单</h3>
          <button class="outline maintenance-submit" type="button" data-generate disabled>生成工单</button>
          <button class="outline" type="button" data-retry hidden>重新读取</button>
        </div>
        <p class="maintenance-status" role="status" data-order-note></p>
        <dl class="maintenance-draft" data-draft hidden>
          <div><dt>状态</dt><dd data-status></dd></div>
          <div><dt>建议优先级</dt><dd data-priority></dd></div>
          <div><dt>处置建议</dt><dd data-recommendation></dd></div>
          <div><dt>依据</dt><dd data-rationale></dd></div>
          <div><dt>工程量</dt><dd data-quantity></dd></div>
          <div><dt>生成时间</dt><dd data-created></dd></div>
        </dl>
      </section>
      <section class="maintenance-section" data-qa>
        <h3>盘古问答</h3>
        <a class="assistant-inline" data-assistant-chat><img alt="" width="35" height="35">继续与盘古聊天 <span aria-hidden="true">↗</span></a>
        <form class="maintenance-form">
          <label>问当前病害或常见养护问题
            <input required maxlength="400" placeholder="例如：这处病害观测过几次？">
          </label>
          <button class="outline maintenance-submit" type="submit">提问</button>
        </form>
        <p class="maintenance-status" role="status" data-ask-note></p>
        <p class="maintenance-answer" data-answer aria-live="polite" hidden></p>
      </section>
    </div>`;

  function mount(container, id, {showQuestion = true} = {}) {
    const panel = template.content.firstElementChild.cloneNode(true);
    container.append(panel);
    const find = selector => panel.querySelector(selector);
    const path = '/api/defects/' + encodeURIComponent(id);
    const generate = find('[data-generate]');
    const retry = find('[data-retry]');
    const orderNote = find('[data-order-note]');

    async function request(suffix, options) {
      const response = await fetch(path + suffix, {cache: 'no-store', ...options});
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(typeof data?.detail === 'string' ? data.detail : '请求失败（HTTP ' + response.status + '）。');
      }
      return {response, data};
    }

    function showDraft(order) {
      const fields = {
        status: order.status, priority: order.priority ?? '待现场核查',
        recommendation: order.recommendation, rationale: order.rationale,
        quantity: order.quantity_note, created: new Date(order.created_at).toLocaleString('zh-CN'),
      };
      for (const [field, value] of Object.entries(fields)) find('[data-' + field + ']').textContent = value;
      find('[data-draft]').hidden = false;
      generate.hidden = true;
    }

    async function loadDraft() {
      retry.hidden = true;
      orderNote.textContent = '正在读取工单…';
      try {
        const {response, data} = await request('/work-order');
        const readOnly = response.headers.get('X-Work-Order-Writes') === 'disabled';
        orderNote.textContent = data ? '' : (readOnly ? '当前预览为只读，此处暂无工单。' : '尚未生成工单。');
        generate.hidden = readOnly;
        generate.disabled = readOnly;
        if (data) showDraft(data);
      } catch (error) {
        orderNote.textContent = error.message;
        retry.hidden = false;
      }
    }

    retry.onclick = loadDraft;
    generate.onclick = async () => {
      generate.disabled = true;
      orderNote.textContent = '盘古正在生成工单草稿…';
      try {
        const {data} = await request('/work-order', {method: 'POST'});
        showDraft(data);
        orderNote.textContent = '草稿已保存。';
      } catch (error) {
        orderNote.textContent = error.message;
        generate.disabled = false;
      }
    };

    const qa = find('[data-qa]');
    qa.hidden = !showQuestion;
    if (showQuestion) {
      const chat = find('[data-assistant-chat]');
      chat.href = RoadSenseAssistant.chatUrl(id);
      chat.querySelector('img').src = RoadSenseAssistant.asset;
      const form = qa.querySelector('form');
      const input = form.querySelector('input');
      const submit = form.querySelector('button');
      const answer = find('[data-answer]');
      const askNote = find('[data-ask-note]');
      form.onsubmit = async event => {
        event.preventDefault();
        const question = input.value.trim();
        if (!question || submit.disabled) return;
        submit.disabled = true;
        answer.hidden = true;
        askNote.textContent = '盘古正在回答…';
        try {
          const {data} = await request('/ask', {
            method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({question}),
          });
          askNote.textContent = '';
          answer.textContent = data.answer;
          answer.hidden = false;
        } catch (error) {
          askNote.textContent = error.message;
        } finally {
          submit.disabled = false;
        }
      };
    }

    loadDraft();
    return panel;
  }

  return {mount};
})();
