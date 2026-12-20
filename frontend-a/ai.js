/* AI 助教：浮动球 + 结果面板，对接契约后端 /api/ai/v1/*（同源代理到 Python AI 服务）。
 * 由 app.js 在启动后调用 window.setupAi({api, isTeacher, getContext}) 初始化。 */
'use strict';
window.setupAi = ({ api, isTeacher, getContext }) => {
  const orbit = document.querySelector('#ai-orbit');
  const items = document.querySelector('#ai-orbit-items');
  const toggle = document.querySelector('#ai-orb-toggle');
  const overlay = document.querySelector('#ai-result-overlay');
  const title = document.querySelector('#ai-result-title');
  const subtitle = document.querySelector('#ai-result-subtitle');
  const content = document.querySelector('#ai-result-content');
  const close = document.querySelector('#ai-result-close');
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function renderItems(room) {
    let actions = [];
    if (room && !isTeacher()) actions = [['safety', '◇', '提交检测']];
    else if (room && room.modeCode === 0) actions = [['keywords', '✳', '课堂关键词'], ['viewpoints', '◉', '观点归纳']];
    else if (room && room.modeCode === 1) actions = [['merge', '⌘', '提问汇总'],['keywords','✳','讲座词云']];
    if (room) actions.push(['tools', '+', 'AI 工具']);
    items.innerHTML = actions.map(([key, icon, label], i) =>
      `<button type="button" class="ai-orbit-item ai-orbit-item-${i + 1}" data-ai-action="${key}"><b>${icon}</b><span>${label}</span></button>`).join('');
  }

  let busy = false, v3;
  const menu = (open) => { orbit.classList.toggle('open', open); toggle.setAttribute('aria-expanded', String(open)); };
  const show = (head, desc, html) => { title.textContent = head; subtitle.textContent = desc; content.innerHTML = html; overlay.hidden = false; close.focus(); };
  const hide = () => { v3?.cancel(); overlay.hidden = true; toggle.focus(); };
  const note = (data) => (data && data.degraded)
    ? '<p class="ai-degraded">AI 模型未配置，当前展示规则整理结果，仅供参考。</p>'
    : '<p class="ai-degraded">AI 整理结果仅供参考，请结合原回答判断。</p>';

  function friendlyError(err) {
    if ([502, 503, 504].includes(err && err.status)) return 'AI 服务暂不可用，请确认 Python AI 服务已启动。';
    if (err && err.status === 422) return '请求数据不足或不符合要求。';
    if (err && err.status === 409) return '当前课堂数据不足。';
    return (err && err.message) || 'AI 请求失败，请稍后重试。';
  }

  async function taskResult(action, ctx) {
    const storageKey = `wenjian.ai-task:${ctx.room.id}:${action}:${ctx.question?.id || ''}`;
    let task;
    const saved = localStorage.getItem(storageKey);
    if (saved) {
      try { task = await api('/api/ai-tasks/' + saved); } catch { localStorage.removeItem(storageKey); }
    }
    if (!task) {
      task = await api(`/api/rooms/${ctx.room.id}/ai-tasks`, { method: 'POST', body: { action, questionId: ctx.room.modeCode === 0 ? ctx.question?.id : null } });
      localStorage.setItem(storageKey, task.id);
    }
    if (task.status === 'FAILED') {
      throw Object.assign(new Error(`任务失败（${task.error}）。${task.attempts < 3 ? '可点击重试。' : '已达到三次尝试上限。'}`), { task });
    }
    for (let attempt = 0; attempt < 120; attempt++) {
      if (task.status === 'SUCCEEDED') { localStorage.removeItem(storageKey); return task.result; }
      if (task.status === 'FAILED') throw Object.assign(new Error(`任务失败（${task.error}）`), { task });
      subtitle.textContent = task.status === 'RUNNING' ? '正在整理，离开页面后也可重新查看' : '任务已接收，等待处理';
      await new Promise(resolve => setTimeout(resolve, 1000));
      task = await api('/api/ai-tasks/' + task.id);
    }
    throw new Error('任务仍在处理中，请稍后重新打开此功能查看。');
  }

  v3 = window.setupAiV3?.({ api, getContext, show, content });

  async function execute(action) {
    const ctx = getContext();
    menu(false);
    if (action === 'tools') { await v3?.open(); return; }
    v3?.cancel();
    if (action === 'safety') {
      show('提交时自动检测', '学生提交回答或提问时，后端会先进行敏感词检测。',
        '<div class="ai-help-card"><strong>命中敏感词</strong><p>内容不会发布，请修改后重试。</p></div>' +
        '<div class="ai-help-card"><strong>检测服务暂不可用</strong><p>内容仍可提交，请留意内容合规。</p></div>');
      return;
    }
    if (!ctx.room) { show('还没有进入课堂', '请先进入课堂，再试用 AI 功能。', ''); return; }
    if (ctx.room.modeCode!==1 && action !== 'merge' && !ctx.question) { show('还没有当前题目', '请进入有题目的课堂，再试用 AI 功能。', ''); return; }
    if (busy) return;
    busy = true;
    const labels = { keywords: '课堂关键词', viewpoints: '观点归纳', merge: '提问汇总' };
    show(labels[action], action === 'merge' ? '整理本讲座中学生提交的所有问题' : '读取当前题目的全部学生回答', '<div class="ai-loading">正在整理课堂数据…</div>');
    try {
      let data;
      if (action === 'keywords') {
        const answers = (ctx.room.modeCode===1 ? ctx.questions : ctx.answers).map(a=>a.content);
        if (!answers.length) { show('还没有回答', '当前题目还没有学生回答。', ''); return; }
        data = await taskResult('keywords', ctx);
        subtitle.textContent = ctx.room.modeCode===1?'本场讲座 · 全部提问':'当前题目 · 全部学生回答';
        const words = (data && data.words) || [];
        content.innerHTML = words.length
          ? `<div class="ai-cloud">${words.map((w, i) => `<span class="ai-cloud-word ai-cloud-color-${i % 6}" style="--scale:${Math.min(1.7, 1 + (w.weight || w.count || 1) * 0.07)}">${esc(w.word)}<small>${esc(w.weight ?? w.count)}</small></span>`).join('')}</div>`
          : '<p>当前题目还没有可提取的关键词。</p>';
      } else if (action === 'viewpoints') {
        const answers = ctx.answers.map((a) => a.content);
        if (!answers.length) { show('还没有回答', '当前题目还没有学生回答。', ''); return; }
        data = await taskResult('viewpoints', ctx);
        subtitle.textContent = '当前题目 · 全部学生回答';
        const viewpoints = (data && data.viewpoints) || [];
        content.innerHTML = note(data) + (viewpoints.length
          ? `<div class="ai-viewpoints">${viewpoints.map((v, i) => `<article><span class="ai-view-index">${String(i + 1).padStart(2, '0')}</span><div><p>${esc(v.content)}</p>${v.representative_answer ? `<small>代表回答：${esc(v.representative_answer)}</small>` : ''}${v.answer_indexes?.length ? `<small>回答编号：${v.answer_indexes.map(esc).join('、')}</small>` : ''}</div><span class="ai-view-count">${esc(v.count)} 条回答</span></article>`).join('')}</div>`
          : '<p>暂无可归纳的观点。</p>');
      } else {
        const questions = ctx.questions.map((q) => q.content);
        if (questions.length < 2) { show('问题还不够', '至少需要两个问题才能进行相似汇总。', ''); return; }
        data = await taskResult('merge', ctx);
        subtitle.textContent = '本讲座 · 全部学生提问';
        const groups = (data && data.groups) || (data && data.merged ? [data] : []);
        content.innerHTML = note(data) + (groups.length
          ? `<div class="ai-groups">${groups.map((g, i) => `<article><span class="ai-view-index">${String(i + 1).padStart(2, '0')}</span><h3>${esc(g.merged)}</h3>${g.suggested_action ? `<p>${esc(g.suggested_action)}</p>` : ''}<span class="ai-view-count">${esc(g.original_count)} 个原问题</span><ul>${(g.originals || []).map((q) => `<li>${esc(q)}</li>`).join('')}</ul></article>`).join('')}</div>`
          : '<p>当前课堂还没有可整理的问题。</p>');
      }
    } catch (e) {
      content.innerHTML = `<p class="ai-error">${esc(friendlyError(e))}</p>`;
      if (e.task && e.task.attempts < 3) {
        const retry = document.createElement('button'); retry.textContent = '重试任务';
        retry.onclick = async () => {
          retry.disabled = true;
          try { await api('/api/ai-tasks/' + e.task.id + '/retry', { method: 'POST' }); await execute(action); }
          catch (error) { content.textContent = error.message; }
        };
        content.append(retry);
      }
    } finally {
      busy = false;
    }
  }

  toggle.addEventListener('click', () => menu(!orbit.classList.contains('open')));
  items.addEventListener('click', (e) => { const a = e.target.closest('[data-ai-action]'); if (a) execute(a.dataset.aiAction); });
  close.addEventListener('click', hide);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) hide(); });
  document.addEventListener('click', (e) => { if (!orbit.contains(e.target)) menu(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (!overlay.hidden) hide(); else menu(false); } });

  return {
    update() {
      const { room } = getContext();
      v3?.cancel();
      overlay.hidden = true;
      renderItems(room);
      orbit.hidden = !room;
      menu(false);
    },
  };
};
