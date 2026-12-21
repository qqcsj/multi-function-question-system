/* AI v3 tools share the existing assistant panel and only call room-authorized Java APIs. */
'use strict';
window.readAiEventStream = async (response, onEvent) => {
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let buffer = '', bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 2 * 1024 * 1024) throw new Error('回答超出长度限制，未保留临时内容。');
      buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, '\n');
      let end;
      while ((end = buffer.indexOf('\n\n')) >= 0) {
        const frame = buffer.slice(0, end); buffer = buffer.slice(end + 2);
        let event = 'message'; const data = [];
        for (const line of frame.split('\n')) {
          if (line.startsWith('event:')) event = line.slice(6).trim();
          if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
        }
        if (data.length && onEvent(event, JSON.parse(data.join('\n'))) === false) {
          await reader.cancel(); return;
        }
      }
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
};

window.setupAiV3 = ({ api, getContext, show, content }) => {
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let serial = 0, current = null, editing = null;
  const active = run => current === run && getContext().room?.id === run.room.id && getContext().username === run.username;
  const path = (run, url) => `/api/rooms/${run.room.id}/ai/v3${url}`;
  const request = (run, url, options = {}) => api(path(run, url), { ...options, signal: options.signal ? AbortSignal.any([run.controller.signal, options.signal]) : run.controller.signal, timeout: 60000 });
  const errorText = error => {
    const key = String(error?.message || error);
    const messages = {
      llm_not_configured: '尚未配置文本模型，请由维护者完成模型设置后再试。',
      vision_not_configured: '尚未配置图片识别模型，请配置支持图片输入的 API 后重试。',
      vision_renderer_unavailable: '服务端尚未安装 LibreOffice，无法识别课件中的图片或图表。',
      llm_insufficient_balance: '模型服务账户余额不足，请充值或更换可用配置后重试。',
      llm_timeout: '模型处理超时，请减少页数或稍后重试。',
      document_parse_or_quota_error: '资料解析失败或已达到配额；请检查文件格式和大小。',
      service_restarted: '服务重启，任务未完成；请确认资料状态后重新提交。',
      service_shutdown: '服务关闭，任务未完成。',
      ai_service_auth_failed: 'AI 服务授权配置不一致，请联系维护者。',
      ai_service_error: 'AI 模型服务暂不可用，请检查模型配置后重试。',
      ai_service_unavailable: 'AI 服务尚未启动或连接中断。',
      ai_stream_interrupted: '连接中断，临时回答已丢弃，请重新提问。',
      llm_schema_validation_failed: '资料引用校验未通过，临时回答已丢弃。',
    };
    return messages[key] || key;
  };
  const fail = (run, error) => {
    if (!active(run) || error?.name === 'AbortError') return;
    let box = content.querySelector('.ai-v3-error');
    if (!box) { box = document.createElement('p'); box.className = 'ai-v3-error error'; box.setAttribute('role', 'alert'); content.append(box); }
    box.textContent = errorText(error);
  };
  const kindLabel = value => ({ chart: '图表', table: '表格', formula: '公式', diagram: '流程图', image: '图片', paragraph: '文字' }[value] || '资料');
  const sources = rows => (rows || []).map(row => `<article class="ai-help-card"><strong>${row.source_id ? esc(row.source_id) + " · " : ""}${esc(row.title)}</strong>${row.page ? `<small>第 ${esc(row.page)} 页 · ${esc(kindLabel(row.content_type))}</small>` : ''}<p>${esc(row.excerpt)}</p></article>`).join('');
  const back = '<button type="button" data-v3="home">返回 AI 工具</button>';
  function cancel() {
    if (current) current.controller.abort();
    current = null; serial++; content.onclick = null; content.onsubmit = null;
  }
  function begin() {
    cancel(); editing = null; const ctx = getContext();
    if (!ctx.room) return null;
    current = { room: ctx.room, username: ctx.username, owner: ctx.canManage, controller: new AbortController(), serial, busy: false };
    return current;
  }
  function bind(run, handler) {
    content.onclick = event => {
      const button = event.target.closest('[data-v3]'); if (!button) return;
      const action = button.dataset.v3;
      if (['home', 'materials', 'qa', 'activity'].includes(action)) { open(action); return; }
      Promise.resolve(handler?.(action, button)).catch(error => fail(run, error));
    };
  }
  function form(run, handler) {
    content.onsubmit = async event => {
      event.preventDefault(); event.stopPropagation();
      if (!active(run) || run.busy) return;
      run.busy = true;
      content.querySelector('.ai-v3-error')?.remove();
      const buttons = [...content.querySelectorAll('button[type=submit]')];
      buttons.forEach(button => button.disabled = true);
      try { await handler(event.target, new FormData(event.target)); }
      catch (error) { fail(run, error); }
      finally { run.busy = false; if (active(run)) buttons.forEach(button => button.disabled = false); }
    };
  }
  async function job(run, initial, key, target) {
    let result = initial;
    localStorage.setItem(key, result.id);
    for (let i = 0; i < 120 && active(run); i++) {
      if (result.status === 'succeeded') { localStorage.removeItem(key); return result.result; }
      if (result.status === 'failed') throw new Error(result.error || '任务失败，请检查后重新提交。');
      if (target) target.textContent = result.status === 'running' ? '正在处理，关闭面板后可继续查看。' : '任务已接收，等待处理。';
      await new Promise(resolve => setTimeout(resolve, 1000));
      if (!active(run)) return;
      result = await request(run, '/jobs/' + encodeURIComponent(result.id));
    }
    if (active(run)) throw new Error('任务仍在处理中，稍后重新打开此面板可继续查询。');
  }
  function jobKey(run, kind) { return `wenjian.ai-v3:${run.username}:${run.room.id}:${kind}`; }
  async function resume(run, kind, target) {
    const key = jobKey(run, kind), id = localStorage.getItem(key);
    if (!id) return null;
    try { return await job(run, await request(run, '/jobs/' + encodeURIComponent(id)), key, target); }
    catch (error) { if (error.status === 404) localStorage.removeItem(key); throw error; }
  }
  async function home(run) {
    show('AI 工具', `${run.room.name} · 当前房间`, `<div class="actions"><button data-v3="materials">房间资料</button><button data-v3="qa">资料答疑</button>${run.owner ? '<button data-v3="activity">活动总结</button>' : ''}</div><p id="ai-v3-health" role="status">正在检查服务状态…</p>`);
    bind(run);
    const health = await request(run, '/health');
    if (active(run)) content.querySelector('#ai-v3-health').textContent =
      `AI 服务已连接。文本答疑模型${health.llm_configured ? '已配置' : '未配置'}，图片识别模型${health.vision_configured ? '已配置' : '未配置'}。文字资料导入与检索可直接使用。`;
  }
  async function materials(run) {
    const data = await request(run, '/knowledge/documents');
    if (!active(run)) return;
    const docs = data.documents || [];
    show('房间资料', '资料仅供当前房间成员使用，房主可管理。', back + `<div class="ai-v3-documents">${docs.map(doc => `<article class="ai-help-card"><strong>${esc(doc.title)}</strong><small>${esc(doc.pages)} 页 · ${esc(doc.chars)} 字</small><button type="button" data-v3="visuals" data-id="${esc(doc.id)}">查看识别内容</button><div data-visuals="${esc(doc.id)}"></div>${(doc.warnings || []).map(w => `<p>${esc(w)}</p>`).join('')}${run.owner ? `<div class="actions"><button data-v3="edit" data-id="${esc(doc.id)}">替换内容</button><button data-v3="delete" data-id="${esc(doc.id)}">删除资料</button></div>` : ''}</article>`).join('') || '<p>尚未添加房间资料。</p>'}</div>
      <form data-v3-form="search"><label class="field">检索资料<input name="query" required maxlength="2000"></label><button type="submit">检索</button></form><div id="ai-v3-search-results"></div>
      ${run.owner ? `<details><summary>${editing ? '替换文本资料' : '添加文本资料'}</summary><form data-v3-form="document"><label class="field">资料标题<input name="title" required maxlength="200" value="${esc(editing?.title || '')}"></label><label class="field">资料全文<textarea name="text" required maxlength="200000" rows="6"></textarea></label><p>${editing ? '请填写替换后的完整内容，原资料将整体更新。' : '粘贴文字资料，或通过下方入口导入文件。'}</p><button type="submit">${editing ? '保存替换' : '添加资料'}</button>${editing ? '<button type="button" data-v3="new">取消替换</button>' : ''}</form></details>
      <details><summary>导入文件或图片</summary><form data-v3-form="file"><label class="field">资料文件<input name="file" type="file" accept=".txt,.pdf,.pptx,.png,.jpg,.jpeg,.webp" required></label><label class="field">处理方式<select name="recognition_mode" aria-label="处理方式"><option value="auto">自动识别（推荐）</option><option value="text_only">仅提取原生文字</option><option value="vision">逐页视觉识别</option></select></label><p>支持 TXT、PDF、PPTX、PNG、JPEG、WebP，最大 8 MiB。图片、扫描页和图表需配置视觉模型；只保存识别内容，不保留原图。</p><button type="submit">导入文件</button></form></details><p id="ai-v3-import-status" role="status"></p>` : ''}`);
    bind(run, async (action, button) => {
      if (action === 'visuals') {
        const result = await request(run, '/knowledge/documents/' + encodeURIComponent(button.dataset.id) + '/visual-elements');
        if (!active(run)) return;
        const target = [...content.querySelectorAll('[data-visuals]')].find(el => el.dataset.visuals === button.dataset.id);
        if (target) target.innerHTML = (result.elements || []).map(item => `<article class="ai-help-card"><strong>${esc(kindLabel(item.kind))} · ${esc(item.title)}</strong><small>第 ${esc(item.page)} 页</small><p>${esc(item.content)}</p></article>`).join('') || '<p>此资料没有单独的视觉识别内容，可通过检索查看文字。</p>';
      }
      if (action === 'edit') { editing = docs.find(doc => doc.id === button.dataset.id); await materials(run); content.querySelector('details')?.setAttribute('open', ''); }
      if (action === 'new') { editing = null; await materials(run); }
      if (action === 'delete' && confirm('删除这份房间资料？后续答疑将不再引用它。')) {
        await request(run, '/knowledge/documents/' + encodeURIComponent(button.dataset.id), { method: 'DELETE' });
        if (editing?.id === button.dataset.id) editing = null;
        await materials(run);
      }
    });
    form(run, async (element, values) => {
      if (element.dataset.v3Form === 'search') {
        const result = await request(run, '/knowledge/search', { method: 'POST', body: { query: values.get('query') } });
        if (active(run)) content.querySelector('#ai-v3-search-results').innerHTML = sources(result.sources) || '<p>没有找到相关资料。</p>';
      } else if (element.dataset.v3Form === 'document') {
        await request(run, '/knowledge/documents' + (editing ? '/' + encodeURIComponent(editing.id) : ''), {
          method: editing ? 'PUT' : 'POST', body: { title: values.get('title'), text: values.get('text') }
        });
        editing = null; await materials(run);
      } else {
        const file = values.get('file');
        if (!file?.size || file.size > 8 * 1024 * 1024) throw new Error('请选择不超过 8 MiB 的资料文件。');
        const mode = values.get('recognition_mode') || 'auto';
        const image = /\.(png|jpe?g|webp)$/i.test(file.name);
        if ((image && mode === 'text_only') || (/\.txt$/i.test(file.name) && mode === 'vision')) throw new Error('所选处理方式不适用于此文件，请选择自动识别。');
        const result = await request(run, '/knowledge/files?filename=' + encodeURIComponent(file.name) + '&recognition_mode=' + encodeURIComponent(mode), {
          method: 'POST', body: await file.arrayBuffer(), binary: true
        });
        await job(run, result, jobKey(run, 'document'), content.querySelector('#ai-v3-import-status'));
        if (active(run)) await materials(run);
      }
    });
    if (run.owner && localStorage.getItem(jobKey(run, 'document'))) {
      try { const result = await resume(run, 'document', content.querySelector('#ai-v3-import-status')); if (result && active(run)) await materials(run); }
      catch (error) { fail(run, error); }
    }
  }
  async function qa(run) {
    show('资料答疑', '默认依据当前房间资料回答，每次提问独立处理。', back + `<form data-v3-form="qa"><label class="field">你的问题<textarea name="question" required maxlength="2000" rows="3"></textarea></label><label class="field">回答方式<select name="style"><option value="explain">解释说明</option><option value="concise">简洁回答</option><option value="guide">引导思考</option></select></label><label><input type="checkbox" name="sources" checked>仅根据资料回答</label><label><input type="checkbox" name="stream" checked>逐步显示回答</label><div class="actions"><button type="submit">开始答疑</button><button type="button" data-v3="stop" disabled>停止生成</button></div></form><div id="ai-v3-answer" aria-live="polite"></div>`);
    let streamStop = null;
    bind(run, async action => {
      if (action === 'stop' && streamStop) {
        streamStop.abort();
        content.querySelector('#ai-v3-answer').textContent = '已停止生成，临时回答已丢弃。';
      }
    });
    form(run, async (_element, values) => {
      const body = { question: values.get('question'), style: values.get('style'), require_sources: values.has('sources') };
      const target = content.querySelector('#ai-v3-answer'); target.textContent = '正在查找资料…';
      const attempt = new AbortController(); streamStop = attempt;
      const stopButton = content.querySelector('[data-v3=stop]'); stopButton.disabled = false;
      const render = result => {
        if (!active(run) || attempt.signal.aborted) return;
        target.innerHTML = `<p class="helper">${result.refused ? '当前资料不足，未生成答案。' : result.grounded ? '已核对引用编号，请结合原资料判断。' : '通用知识回答，未引用房间资料。'}</p><p class="ai-v3-answer-text"></p>${sources(result.sources)}`;
        target.querySelector('.ai-v3-answer-text').textContent = result.answer;
      };
      try {
        if (!values.has('stream')) { render(await request(run, '/qa/answer', { method: 'POST', body, signal: attempt.signal })); return; }
        const response = await request(run, '/qa/stream', { method: 'POST', body, raw: true, accept: 'text/event-stream',
          signal: attempt.signal });
        if (!response.ok) {
          const data = await response.json(); throw new Error(data.error?.code || data.error || '答疑服务暂不可用。');
        }
        let confirmed = false, temporary = '';
        await window.readAiEventStream(response, (event, data) => {
          if (!active(run) || attempt.signal.aborted) return false;
          if (event === 'delta') { temporary += data.text || ''; target.textContent = '生成中，内容尚待校验：\n' + temporary; }
          if (event === 'error') throw new Error(data.code || 'ai_stream_interrupted');
          if (event === 'done') { confirmed = true; render(data); return false; }
        });
        if (!confirmed && active(run) && !attempt.signal.aborted) throw new Error('ai_stream_interrupted');
      } catch (error) {
        // Provisional text must never survive an error, cancellation or incomplete stream.
        if (active(run)) target.textContent = attempt.signal.aborted ? '已停止生成，临时回答已丢弃。' : errorText(error);
        throw error;
      } finally { if (streamStop === attempt) streamStop = null; if (active(run)) stopButton.disabled = true; }
    });
  }
  async function activity(run) {
    if (!run.owner) return;
    show('活动总结', '根据实际互动记录生成总结，统计值由服务计算。', back + `<form data-v3-form="activity"><label class="field">起始时间（选填）<input type="datetime-local" name="from"></label><label class="field">结束时间（选填）<input type="datetime-local" name="to"></label><p>最多分析 300 条、合计 40000 字。记录较多时请缩小时间范围。</p><button type="submit">生成活动总结</button><button type="button" data-v3="resume">继续查询上次任务</button></form><p id="ai-v3-job-status" role="status"></p><div id="ai-v3-activity-result"></div>`);
    const render = result => {
      if (!result || !active(run)) return;
      const stats = result.statistics || {}, analysis = result.analysis || {};
      const sections = [['viewpoints', '主要观点'], ['hot_questions', '高频问题'], ['disagreements', '分歧'], ['open_questions', '待回应问题'], ['possible_misconceptions', '待核对的理解'], ['suggestions', '主持建议']];
      content.querySelector('#ai-v3-activity-result').innerHTML = `<p>分析记录 ${esc(stats.record_count)} 条：问题 ${esc(stats.question_count)}、回答 ${esc(stats.answer_count)}、评论 ${esc(stats.comment_count)}。记录涉及 ${esc(stats.identified_participant_count ?? '未知')} 个账号。</p><p>${esc(analysis.summary)}</p>${sections.map(([key, label]) => analysis[key]?.length ? `<h3>${label}</h3>${analysis[key].map(item => `<article class="ai-help-card"><p>${esc(item.content)}</p><small>依据记录：${(item.evidence_ids || []).map(esc).join('、')}</small></article>`).join('')}` : '').join('')}${result.phases?.length ? `<h3>分阶段总结</h3>${result.phases.map(phase => `<article class="ai-help-card"><strong>${esc(phase.phase)}</strong><p>${esc(phase.summary)}</p><small>依据记录：${(phase.evidence_ids || []).map(esc).join("、")}</small></article>`).join("")}` : ""}<p class="helper">${esc(result.coverage)}</p>`;
    };
    const resumeHere = async () => {
      const result = await resume(run, 'activity', content.querySelector('#ai-v3-job-status'));
      if (active(run)) { content.querySelector('#ai-v3-job-status').textContent = result ? '任务已完成。' : '没有可继续查询的任务。'; render(result); }
    };
    bind(run, async action => { if (action === 'resume') await resumeHere(); });
    form(run, async (_element, values) => {
      const body = {};
      for (const key of ['from', 'to']) if (values.get(key)) body[key] = new Date(values.get(key)).toISOString();
      const initial = await request(run, '/activities/jobs', { method: 'POST', body });
      render(await job(run, initial, jobKey(run, 'activity'), content.querySelector('#ai-v3-job-status')));
    });
    if (localStorage.getItem(jobKey(run, 'activity'))) await resumeHere();
  }
  async function open(action = 'home') {
    const run = begin(); if (!run) return;
    try { await ({ home, materials, qa, activity }[action] || home)(run); }
    catch (error) { fail(run, error); }
  }
  return { open, cancel };
};
