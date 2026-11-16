/* 问间 · 课堂互动（契约适配版）
 * 目标后端：backend-java 的 contract.md / format.md（JWT + WebSocket）。
 * 仅作为 index.html 的入口逻辑；team.html / prototype 不受影响。
 */
'use strict';

/* ---------- 工具 ---------- */
const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const time = (t) => (t ? new Date(t).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : '');

/* ---------- 配置 ---------- */
// 默认同源（Spring 静态托管 / 反向代理）。部署在不同地址时可在启动前覆盖。
const API_BASE = '';
const WS_BASE = '';

const MODES = {
  0: { label: '课堂模式', hint: '教师逐题提问，学生作答，逐条评分与导出。' },
  1: { label: '讲座模式', hint: '多人提问，点赞排序，聚合关心的话题。' },
  2: { label: '小组讨论', hint: '多人讨论与投票（管理后台另由前端 B 负责）。' },
};
const TYPES = { 0: '讨论', 1: '回答', 2: '问题' };
const STATES = { 0: '未开始', 1: '进行中', 2: '已结束' };
const ROLE_LABELS = { TEACHER: '教师', STUDENT: '学生', ADMIN: '管理员' };

/* ---------- 持久化 ---------- */
const store = {
  get auth() {
    try { return JSON.parse(localStorage.getItem('wenjian.auth') || 'null'); } catch { return null; }
  },
  set auth(v) {
    if (v) localStorage.setItem('wenjian.auth', JSON.stringify(v));
    else localStorage.removeItem('wenjian.auth');
  },
};

/* ---------- 状态 ---------- */
const freshScoreData = () => ({
  records: null,    // 教师：课程评分明细（null = 未加载）
  totals: null,     // 教师：课程总分榜
  mine: undefined,  // 学生：本人成绩（undefined = 未查询，null = 查询中）
  mineError: '',
  loading: false,
  error: '',
});
const state = {
  token: null,
  role: null,       // TEACHER / STUDENT / ADMIN
  username: null,
  me: null,         // UserProfile {username, displayName, studentId}
  room: null,       // Room
  messages: [],     // 累积消息（实时 + 自己发送）
  settings: null,   // {anonymous, discussion, visible}
  stateCode: 0,
  questionId: null, // 当前选中问题（课堂/讲座）
  search: '',
  view: 'room',     // room / scores
  votes: {},        // questionId -> count
  scores: {},       // answerId -> points
  scoreData: freshScoreData(),
  courseId: localStorage.getItem('wenjian.courseId') || '',
  ownAnswerIds: new Set(),
};
const drafts = {};
let ws = null, wsTimer = null, wsDelay = 1000, toastTimer = 0, aiTools = null;

const isTeacher = () => state.role === 'TEACHER';
const isAdmin = () => state.role === 'ADMIN';
const questions = () => state.messages.filter((m) => m.typeCode === 2);
const answers = (qid) => state.messages.filter((m) => m.typeCode === 1 && String(m.replyToId) === String(qid));
const discussions = () => state.messages.filter((m) => m.typeCode === 0);
const roomEnded = () => state.stateCode === 2;
const roomStarted = () => state.stateCode === 1;

/* ---------- JWT 解码（仅取 role，不校验签名） ---------- */
function decodeJwt(token) {
  try {
    const part = token.split('.')[1];
    const pad = part + '='.repeat((4 - part.length % 4) % 4);
    return JSON.parse(atob(pad.replace(/-/g, '+').replace(/_/g, '/')));
  } catch {
    return null;
  }
}

/* ---------- 提示 / 连接状态 ---------- */
function toast(message) {
  $('#toast').textContent = message;
  $('#toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('show'), 4000);
}
function connection(ok) {
  $('#connection').className = 'connection ' + (ok ? 'online' : 'offline');
  $('#connection').textContent = state.token ? (ok ? '已连接 · 实时同步' : '连接中断 · 自动重试') : '未登录';
}

/* ---------- API ---------- */
async function api(path, { method = 'GET', body, raw = false, timeout = 12000 } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (state.token) headers['Authorization'] = 'Bearer ' + state.token;
  const response = await fetch(API_BASE + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
    cache: 'no-store',
  });
  if (raw) return response;
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { message: text }; }
  if (!response.ok) {
    const reason = data && (data.reason || data.error || data.message);
    const err = new Error(reason || `请求失败（${response.status}）`);
    err.status = response.status;
    throw err;
  }
  return data;
}

/* ---------- WebSocket ---------- */
function wsUrl() {
  if (WS_BASE) return WS_BASE + '?token=' + encodeURIComponent(state.token);
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return proto + '://' + location.host + '/ws?token=' + encodeURIComponent(state.token);
}
function connectWs() {
  if (!state.token) return;
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  clearTimeout(wsTimer);
  try { ws = new WebSocket(wsUrl()); } catch { return; }
  ws.onopen = () => { wsDelay = 1000; connection(true); };
  ws.onmessage = (e) => { try { handleWs(JSON.parse(e.data)); } catch {} };
  ws.onclose = () => {
    connection(false);
    if (state.token) { wsTimer = setTimeout(connectWs, wsDelay); wsDelay = Math.min(wsDelay * 2, 15000); }
  };
  ws.onerror = () => { if (ws) ws.close(); };
}
function wsReady() {
  return new Promise((resolve) => {
    if (ws && ws.readyState === WebSocket.OPEN) return resolve();
    connectWs();
    const check = setInterval(() => {
      if (ws && ws.readyState === WebSocket.OPEN) { clearInterval(check); resolve(); }
    }, 100);
    setTimeout(() => { clearInterval(check); resolve(); }, 5000);
  });
}
function handleWs(msg) {
  if (msg.type === 'message') {
    addMessage(msg.data, true);
  } else if (msg.type === 'room_settings') {
    state.settings = msg.data;
    render();
    refreshQuestionData();
    loadDiscussions();
  } else if (msg.type === 'room_state') {
    state.stateCode = msg.data.stateCode;
    if (state.room) state.room.code = msg.data.code === null ? null : String(msg.data.code);
    render();
    refreshQuestionData();
    loadDiscussions();
  }
}

function refreshQuestionData() {
  const qid = state.questionId;
  if (!state.room || !qid) return;
  loadQuestionAnswers(qid);
}
function addMessage(m, viaWs) {
  if (!state.room) return;
  if (!m.createdAt) m.createdAt = new Date().toISOString(); // 广播不含时间，回退为客户端接收时间
  const existing = state.messages.find((x) => String(x.id) === String(m.id));
  if (existing) {
    if (!existing.username && m.username) existing.username = m.username;
    if (viaWs && m.typeCode === 2 && !state.questionId) state.questionId = String(m.id);
    render();
    return;
  }
  state.messages.push(m);
  if (m.typeCode === 2) state.questionId = String(m.id);
  render();
}

/* ---------- 房间订阅 ---------- */
async function subscribeToRoom(room) {
  await wsReady();
  // 加入新房间会把该会话订阅到该房间；ws 未就绪时重连后幂等重入一次。
  if (ws && ws.readyState === WebSocket.OPEN && room.code) {
    try { await api('/api/rooms/join', { method: 'POST', body: { code: String(room.code) } }); } catch {}
  }
}

/* ---------- 对话框 ---------- */
let dialogAction = null;
function openDialog(title, html, action, submit = '确认') {
  $('#dialog-title').textContent = title;
  $('#dialog-body').innerHTML = html;
  $('#dialog-error').textContent = '';
  $('#dialog-submit').textContent = submit;
  $('#dialog-submit').disabled = false;
  dialogAction = action;
  $('#dialog').showModal();
}
$('#dialog-close').onclick = $('#dialog-cancel').onclick = () => { if ($('#dialog-submit').disabled === false) $('#dialog').close(); };
$('#dialog').addEventListener('cancel', (e) => e.preventDefault());
$('#dialog-form').onsubmit = async (e) => {
  e.preventDefault();
  if (dialogAction) {
    $('#dialog-submit').disabled = true;
    try { await dialogAction(new FormData(e.target)); $('#dialog').close(); }
    catch (err) { $('#dialog-error').textContent = err.message; $('#dialog-submit').disabled = false; }
  }
};
const field = (label, name, placeholder = '', type = 'text', attrs = '') =>
  `<label class="field">${label}<input name="${name}" type="${type}" placeholder="${esc(placeholder)}" ${attrs}></label>`;

/* ---------- 视图 ---------- */
function render() {
  renderChrome();
  if (!state.token) return renderAuth();
  if (!state.room) return renderHome();
  if (state.view === 'scores') return renderScores();
  return renderRoom();
}

function renderChrome() {
  const nav = $$('#nav button');
  const inRoom = !!state.room;
  nav.forEach((b) => {
    b.hidden = b.dataset.view === 'scores' && !(inRoom && state.room.modeCode === 0);
    b.classList.toggle('active', b.dataset.view === (state.view === 'scores' ? 'scores' : 'class'));
  });
  if (state.room) {
    $('#breadcrumb').textContent = `${MODES[state.room.modeCode]?.label || '房间'} · ${state.room.code ?? '—'}`;
    $('#leave').hidden = false;
    $('#side-user').innerHTML =
      `<span class="avatar">${esc((state.me?.displayName || state.username || '问').slice(0, 1))}</span>` +
      `<div>${esc(state.me?.displayName || state.username)}<small>${ROLE_LABELS[state.role] || state.role} · ${esc(state.room.name)}</small></div>`;
  } else if (state.token) {
    $('#breadcrumb').textContent = '工作空间';
    $('#leave').hidden = true;
    $('#side-user').innerHTML =
      `<span class="avatar">${esc((state.me?.displayName || state.username || '问').slice(0, 1))}</span>` +
      `<div>${esc(state.me?.displayName || state.username)}<small>${ROLE_LABELS[state.role] || state.role} · 工作空间</small></div>`;
  } else {
    $('#breadcrumb').textContent = '登录';
    $('#leave').hidden = true;
    $('#side-user').innerHTML = '<span class="avatar">问</span><div>问间工作台<small>课堂 · 讲座 · 讨论</small></div>';
  }
}

/* ---------- 登录 / 注册（分页） ---------- */
function renderAuth(view = 'login') {
  const isLogin = view === 'login';
  $('#app').innerHTML =
    `<div class="auth-wrap"><section class="panel auth-card">
      <div class="page-heading"><div><span class="eyebrow">WENJIAN / ${isLogin ? 'SIGN IN' : 'SIGN UP'}</span>
      <h1>问间 · 课堂互动</h1><p>${isLogin ? '登录后创建或加入课堂、讲座与讨论房间。' : '注册一个新账号，开始课堂互动。'}</p></div></div>
      <form id="auth-form" autocomplete="on" data-mode="${isLogin ? 'login' : 'register'}">
        ${field('账号', 'username', isLogin ? '' : '3-32 位字母数字下划线', 'text', 'autocomplete="username" required')}
        ${field('密码', 'password', '', 'password', isLogin ? 'autocomplete="current-password" minlength="6" maxlength="64" required' : 'autocomplete="new-password" minlength="6" maxlength="64" required')}
        <label class="field">身份
          <select name="role" required>
            <option value="student" selected>学生</option>
            <option value="teacher">教师</option>
            <option value="admin">管理员</option>
          </select>
        </label>
        <p id="auth-hint" class="helper">${isLogin ? '登录需要与账号匹配的角色；教师账号可创建课堂并评分。' : '注册时请选择身份；教师账号可创建课堂并评分。'}</p>
        <p id="auth-error" class="error" role="alert"></p>
        <div class="actions"><button class="primary">${isLogin ? '登录' : '注册'}</button></div>
      </form>
      <div class="actions" style="margin-top:16px">
        <button type="button" class="quiet" data-auth-switch="${isLogin ? 'register' : 'login'}">${isLogin ? '没有账号？去注册 →' : '已有账号？去登录 →'}</button>
      </div>
    </section></div>`;
  $('#auth-form').onsubmit = (e) => {
    e.preventDefault();
    auth($('#auth-form').dataset.mode, new FormData(e.target));
  };
}

/* 登录 / 注册页互跳 */
document.addEventListener('click', (e) => {
  const switcher = e.target.closest('[data-auth-switch]');
  if (switcher) renderAuth(switcher.dataset.authSwitch);
});

async function auth(mode, f) {
  const body = { username: f.get('username').trim(), password: f.get('password'), role: f.get('role') };
  const error = $('#auth-error');
  if (error) error.textContent = '';
  try {
    const result = await api('/api/auth/' + mode, { method: 'POST', body });
    applyAuth(result);
    toast(mode === 'login' ? '登录成功' : '注册成功，已登录');
    await afterAuth();
  } catch (err) {
    if (error) error.textContent = friendlyAuthError(err);
    else toast(err.message);
  }
}

function friendlyAuthError(err) {
  const reason = String(err?.message || '').trim();
  const known = {
    'invalid username or password': '用户名或密码错误，或角色不匹配。',
    'username is already taken': '该账号已被注册，请直接登录或更换账号。',
    'username must be 3-32 letters, digits or underscores': '账号需为 3-32 位字母、数字或下划线。',
    'password must be 6-64 characters': '密码需为 6-64 位。',
    'invalid role': '角色无效，请选择学生、教师或管理员。',
  };
  return known[reason] || reason || '请求失败，请稍后重试。';
}

function applyAuth(result) {
  const payload = decodeJwt(result.token);
  state.token = result.token;
  state.username = result.username;
  state.role = payload?.role || null;
  store.auth = { token: result.token, username: result.username };
  connectWs();
}

async function afterAuth() {
  try { state.me = await api('/api/users/me'); } catch {}
  render();
}

function logout() {
  state.token = null; state.role = null; state.username = null; state.me = null;
  state.room = null; state.messages = []; state.settings = null; state.stateCode = 0;
  state.questionId = null; state.view = 'room'; state.scoreData = freshScoreData(); state.ownAnswerIds = new Set();
  store.auth = null;
  if (ws) { ws.onclose = null; ws.close(); ws = null; }
  connection(false);
  render();
}

/* ---------- 工作空间（大厅） ---------- */
function renderHome() {
  $('#app').innerHTML =
    `<div class="page-heading"><div><span class="eyebrow">TEACHING, WITH EVERYONE.</span>
      <h1>让每一个想法被看见</h1><p>创建或加入一个房间，开始这堂课。</p></div>
      <span class="tag">${ROLE_LABELS[state.role] || state.role}</span></div>
    <section class="hero"><div class="hero-copy"><span class="eyebrow">问间 / 工作空间</span>
      <h2>提问 · 思考<br><span style="color:var(--green)">分享 · 回应</span></h2>
      <p>课堂、讲座与小组讨论，都从一个房间开始。</p>
      <div class="actions"><button class="primary" data-action="show-create">＋ 创建房间</button>
      <button data-action="show-join">输入房号加入</button>
      <button class="quiet" data-action="logout">退出登录</button></div></div>
      <div class="hero-visual voice-scene" aria-hidden="true"><canvas class="spatial-wave"></canvas></div>
    </section>
    <div class="mode-grid">
      ${Object.entries(MODES).map(([code, m]) =>
        `<section class="mode-card"><span class="eyebrow">0${Number(code) + 1}</span>
         <h3>${m.label}</h3><p>${m.hint}</p></section>`).join('')}
    </div>
    <section class="panel" id="home-action"></section>
    <section class="panel notice"><p>认证使用 JWT，实时同步走 WebSocket。刷新或迟到加入后的历史消息回填、课程加分与导出依赖后端补充接口，详见 <a href="backend-api-requirements.md" target="_blank">backend-api-requirements.md</a>。</p></section>`;
  window.mountVoiceScenes?.();
  const action = $('#home-action');
  let html = '';
  if (state.role === 'TEACHER' || state.role === 'ADMIN') {
    html +=
      `<div class="panel-title"><h2>创建房间</h2><span class="eyebrow">NEW ROOM</span></div>
      <form data-form="create" class="create-form">
        ${field('房间名称', 'name', '例如：软件工程 · 需求分析', 'text', 'maxlength="64" required')}
        <div class="field-inline"><span>房间模式</span><div class="seg">${Object.entries(MODES).map(([c, m]) =>
          `<label><input type="radio" name="modeCode" value="${c}" ${c === '0' ? 'checked' : ''}>${m.label}</label>`).join('')}</div></div>
        <div class="checks">
          <label><input type="checkbox" name="discussion" checked>开放讨论区</label>
          <label><input type="checkbox" name="visible" checked>回答公开</label>
          <label><input type="checkbox" name="anonymous">匿名展示</label>
        </div>
        <div class="actions"><button class="primary">创建房间</button></div>
      </form>`;
  }
  html +=
    `<div class="panel-title" style="margin-top:${state.role === 'TEACHER' || state.role === 'ADMIN' ? '20px' : '0'}"><h2>加入房间</h2><span class="eyebrow">JOIN ROOM</span></div>
    <form data-form="join" class="create-form">${field('六位房号', 'code', '输入主持人提供的房号', 'text', 'inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required')}
    <div class="actions"><button class="primary">加入房间</button></div></form>`;
  action.innerHTML = html;
}

/* ---------- 房间 ---------- */
function renderRoom() {
  const room = state.room;
  const settings = state.settings || { anonymous: room.anonymous, discussion: room.discussion, visible: room.visible };
  const header =
    `<div class="page-heading"><div><span class="eyebrow">${MODES[room.modeCode]?.label} / ${ROLE_LABELS[state.role] || state.role}</span>
      <h1>${esc(room.name)}</h1><p>${roomEnded() ? '课堂已结束，记录保留。' : roomStarted() ? '进行中 · 实时同步。' : '尚未开始，等待主持人开始。'}</p></div>
      <div class="actions"><span class="tag ${roomEnded() ? 'warm' : ''}">${STATES[state.stateCode]}</span>
      ${room.code ? `<button class="code-copy" data-action="copy-code">房号 ${esc(String(room.code))} ↗</button>` : ''}</div></div>
    ${roomEnded() ? '<div class="banner">房间已结束，房号失效。主持人可重新开启。</div>' : ''}
    <div class="stats"><div class="stat"><span class="stat-label">房间模式</span><strong>${MODES[room.modeCode]?.label}<small></small></strong></div>
    <div class="stat"><span class="stat-label">回答公开</span><strong>${settings.visible ? '公开' : '隐藏'}<small></small></strong></div>
    <div class="stat"><span class="stat-label">展示</span><strong>${settings.anonymous ? '匿名' : '实名'}<small></small></strong></div>
    <div class="stat"><span class="stat-label">讨论区</span><strong>${settings.discussion ? '开放' : '关闭'}<small></small></strong></div></div>`;

  let body = '';
  if (room.modeCode === 0) body = classroomBody(room, settings);
  else if (room.modeCode === 1) body = lectureBody(room, settings);
  else body = groupBody(room, settings);

  $('#app').innerHTML = header + body;
  restoreDrafts();
  window.mountVoiceScenes?.();
}

function teacherControls(settings) {
  const disabled = roomEnded() ? 'disabled' : '';
  return `<section class="panel"><div class="panel-title"><h2>房间控制</h2><span class="eyebrow">CONTROLS</span></div>
    <div class="panel-body">
      <div class="switch-row"><div>匿名展示<small>加分仍记入真实学生名下</small></div>
        <button role="switch" aria-checked="${settings.anonymous}" class="switch ${settings.anonymous ? 'on' : ''}" data-action="toggle-anonymous" ${disabled}></button></div>
      <div class="switch-row"><div>开放讨论区<small>成员可实时讨论</small></div>
        <button role="switch" aria-checked="${settings.discussion}" class="switch ${settings.discussion ? 'on' : ''}" data-action="toggle-discussion" ${disabled}></button></div>
      <div class="switch-row"><div>回答公开<small>关闭后学生仅看到自己的回答</small></div>
        <button role="switch" aria-checked="${settings.visible}" class="switch ${settings.visible ? 'on' : ''}" data-action="toggle-visible" ${disabled}></button></div>
      <div class="actions" style="margin-top:16px">
        ${state.stateCode === 0 ? '<button class="primary" data-action="state-start">开始课堂</button>' : ''}
        ${state.stateCode === 1 ? '<button data-action="state-end">结束课堂</button>' : ''}
        ${state.stateCode === 2 ? '<button class="primary" data-action="state-reopen">重新开启（新生成房号）</button>' : ''}
      </div>
    </div></section>`;
}

function classroomBody(room, settings) {
  const q = questions().find((x) => String(x.id) === String(state.questionId)) || questions().at(-1) || null;
  const left = `
    ${isTeacher() ? questionForm() : ''}
    <section class="panel"><div class="panel-title"><h2>问题</h2><span class="tag">${questions().length} 个</span></div>
      ${questionNav(q)}
      ${questionCard(q, settings)}
      ${answerForm(q, settings)}
      ${answerSection(q, settings)}
    </section>`;
  const right = `
    ${isTeacher() ? teacherControls(settings) : `<section class="panel"><div class="panel-title"><h2>课堂约定</h2><span class="tag">${settings.anonymous ? '匿名' : '实名'}</span></div><div class="panel-body helper">先独立作答，再倾听其他观点。教师公开回答后，你可以在回答区看到同学们的想法。</div></section>`}
    ${discussionSection(settings)}
    ${isTeacher() ? scoresSection() : ''}`;
  return `<div class="work-grid"><div>${left}</div><div>${right}</div></div>`;
}

function questionForm() {
  if (roomEnded()) return '';
  return `<section class="panel"><form data-form="question"><div class="panel-title"><h2>发布问题</h2><span class="eyebrow">NEW QUESTION</span></div>
    <textarea name="content" maxlength="500" required placeholder="你想和同学们探讨什么？" style="width:100%;min-height:96px"></textarea>
    <div class="actions"><button class="primary">发布问题</button></div></form></section>`;
}

function questionNav(q) {
  if (!questions().length) return '<p class="helper">还没有问题，等待发布。</p>';
  return `<div class="question-nav"><span>问题档案</span><select id="question-select" aria-label="切换问题">${questions().map((x, i) =>
    `<option value="${x.id}" ${x.id === q?.id ? 'selected' : ''}>${String(i + 1).padStart(2, '0')} · ${esc(x.content.slice(0, 45))}</option>`).join('')}</select></div>`;
}

function questionCard(q, settings) {
  if (!q) return `<div class="empty"><b>?</b>${isTeacher() ? '发布第一个问题，开始这堂课。' : '已加入房间，等待教师发布问题。'}</div>`;
  return `<section class="question-card"><div class="question-top"><span class="eyebrow">QUESTION</span><span class="tag">${TYPES[q.typeCode]}</span></div>
    <h2>${esc(q.content)}</h2><div class="question-bottom"><span>${settings.visible ? '◉ 回答已公开' : '◌ 回答暂未公开'} · ${settings.anonymous ? '匿名展示' : '实名展示'}</span></div></section>`;
}

function answerForm(q, settings) {
  if (isTeacher() || !q || roomEnded()) return '';
  const mine = answers(q.id).find((a) => state.ownAnswerIds.has(String(a.id)));
  if (mine) return `<div class="answer-form"><label class="field">我的回答已提交</label><p style="white-space:pre-wrap">${esc(mine.content)}</p><span class="tag">已记录</span></div>`;
  const disabled = !roomStarted() ? 'disabled' : '';
  return `<form id="answer-form" class="answer-form"><label class="field" for="answer-text">写下你的思考</label>
    <textarea id="answer-text" data-draft="answer" name="answer" maxlength="500" required placeholder="试着说明你的观点，也给出理由……" ${disabled}></textarea>
    <div class="actions"><small>${roomStarted() ? '每题可提交一次。' : '课堂尚未开始，暂不能作答。'}</small><button class="primary" ${disabled}>提交回答 ↗</button></div></form>`;
}

function answerSection(q, settings) {
  if (!q) return '';
  const list = answers(q.id).filter((a) => {
    if (isTeacher()) return true;
    if (state.ownAnswerIds.has(String(a.id))) return true;
    return settings.visible;
  });
  const visible = list.filter((a) => a.content.toLowerCase().includes((state.search || '').toLowerCase()));
  const count = answers(q.id).length;
  return `<div class="section-heading"><h2>回答 <small>${count} 份思考</small></h2>
    <input id="answer-search" type="search" aria-label="搜索回答" placeholder="搜索回答" value="${esc(state.search)}"></div>
    ${settings.visible || isTeacher() ? '' : '<p class="helper">回答暂未公开，先独立思考，待教师公开后可见。</p>'}
    <div class="answers-grid">${visible.map((a) => answerCard(a, q)).join('') || `<div class="empty"><b>∴</b>${state.search ? '没有匹配的回答' : '这里，等待第一份思考。'}</div>`}</div>`;
}

function answerCard(a, q) {
  const scored = state.scores[String(a.id)];
  const mine = state.ownAnswerIds.has(String(a.id));
  return `<article class="answer ${mine ? 'mine' : ''}"><div class="answer-head">
    ${isTeacher() ? '' : '<span class="avatar">答</span>'}
    <strong>${esc(a.displayName ?? '同学')}${mine ? ' · 我' : ''}</strong><time>${time(a.createdAt)}</time></div>
    <p>${esc(a.content)}</p><div class="answer-foot"><span>${scored ? `<span class="tag">＋${scored} 分</span>` : '尚未加分'}</span>
    ${isTeacher() ? `<button data-action="score" data-id="${a.id}" data-student="${esc(a.username || '')}">评分 ↗</button>` : ''}</div></article>`;
}

function discussionSection(settings) {
  const open = settings.discussion && !roomEnded();
  return `<section class="panel"><div class="panel-title"><h2>讨论区</h2><span class="tag ${open ? '' : 'warm'}">${settings.discussion ? (roomEnded() ? '已结束' : '开放中') : '暂未开放'}</span></div>
    <div class="discussion-log" id="discussion-log">${discussions().map((c) => `<article class="chat"><div class="chat-meta"><span>${esc(c.displayName ?? '同学')}</span><time>${time(c.createdAt)}</time></div><p>${esc(c.content)}</p></article>`).join('') || '<p class="helper">讨论从一个想法开始。</p>'}</div>
    <form id="chat-form" class="chat-form"><input id="chat-text" data-draft="chat" name="content" aria-label="讨论内容" maxlength="500" placeholder="${open ? '分享一个想法……' : '等待开放讨论'}" ${open ? '' : 'disabled'}><button aria-label="发送讨论" class="primary" ${open ? '' : 'disabled'}>↑</button></form></section>`;
}

function scoresSection() {
  const scorable = state.messages.filter((m) => m.typeCode === 1);
  return `<section class="panel" id="scores-panel"><div class="panel-title"><h2>加分与导出</h2><span class="eyebrow">SCORES</span></div>
    <div class="panel-body">
      <label class="field">课程班 ID（评分必需）<input name="courseId" id="course-id" value="${esc(state.courseId)}" placeholder="例如 course-1" maxlength="64"></label>
      <p class="helper">当前后端暂无课程接口，评分需填写课程班 ID；回答作者登录名因广播隐藏，评分时请补充学生登录名。详见 <a href="backend-api-requirements.md" target="_blank">缺口清单</a>。</p>
      <div class="score-list">${scorable.map((a) => `<div class="score-row"><span>${esc(a.displayName ?? '同学')} · ${esc(a.content.slice(0, 40))}${a.content.length > 40 ? '…' : ''}</span>
        ${state.scores[String(a.id)] ? `<span class="tag">＋${state.scores[String(a.id)]} 分</span>` : `<button data-action="score" data-id="${a.id}" data-student="${esc(a.username || '')}">评分</button>`}</div>`).join('') || '<p class="helper">暂无回答可评分。</p>'}</div>
      <div class="actions"><button data-action="save-course">保存课程 ID</button><button class="primary" data-action="export">导出课程成绩 CSV</button></div>
    </div></section>`;
}

/* ---------- 成绩页（教师总览 / 学生自查） ---------- */
function requireCourseId() {
  const courseId = state.courseId.trim();
  if (!courseId) throw new Error('请先填写并保存课程班 ID');
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(courseId)) throw new Error('课程班 ID 只能是字母数字下划线或连字符');
  return courseId;
}
const questionContent = (qid) => state.messages.find((m) => String(m.id) === String(qid))?.content;
const answerExcerpt = (aid) => {
  const a = state.messages.find((m) => String(m.id) === String(aid));
  if (!a) return '回答 #' + aid;
  return a.content.length > 60 ? a.content.slice(0, 60) + '…' : a.content;
};

function renderScores() {
  $('#breadcrumb').textContent = '课堂成绩';
  $('#app').innerHTML =
    `<div class="page-heading"><div><span class="eyebrow">${esc(state.room.name)} / SCORES</span>
      <h1>${isTeacher() ? '课堂成绩总览' : '我的成绩'}</h1>
      <p>${isTeacher() ? '总分榜、按题明细与未评分回答。' : '查看自己在本课程班的得分，仅可见本人成绩。'}</p></div>
      <span class="tag">${ROLE_LABELS[state.role] || state.role}</span></div>
    <section class="panel"><div class="panel-title"><h2>课程班</h2><span class="eyebrow">COURSE</span></div>
      <div class="panel-body">
        <label class="field">课程班 ID<input id="course-id" data-draft="courseId" name="courseId" value="${esc(state.courseId)}" placeholder="例如 course-1" maxlength="64"></label>
        <p class="helper">成绩按课程班归档，请与教师确认同一个课程班 ID。</p>
        <div class="actions"><button data-action="save-course">保存课程 ID</button></div>
      </div></section>
    ${isTeacher() ? teacherScoresBody() : studentScoresBody()}`;
  restoreDrafts();
}

function teacherScoresBody() {
  const d = state.scoreData;
  if (!state.courseId.trim()) return '<section class="panel"><p class="helper">请先填写并保存课程班 ID，再加载成绩数据。</p></section>';
  if (d.loading) return '<section class="panel"><p class="helper">正在加载成绩数据……</p></section>';
  if (d.error) return `<section class="panel"><p class="error">${esc(d.error)}</p><div class="actions"><button data-action="refresh-scores">重试</button></div></section>`;
  if (!d.records || !d.totals) return '<section class="panel"><div class="actions"><button class="primary" data-action="refresh-scores">加载成绩数据</button></div></section>';
  const records = d.records, totals = d.totals;
  const totalMap = new Map(totals.map((t) => [t.studentId, t.totalPoints]));
  const students = new Set(totalMap.keys());
  for (const m of state.messages) if (m.typeCode === 1 && m.username) students.add(m.username);
  const board = [...students]
    .map((s) => ({ student: s, total: totalMap.get(s) ?? 0 }))
    .sort((x, y) => y.total - x.total || x.student.localeCompare(y.student));
  const scoredIds = new Set(records.map((r) => String(r.answerId)));
  const unscored = state.messages.filter((m) => m.typeCode === 1 && !scoredIds.has(String(m.id)));
  const byQuestion = new Map();
  for (const r of records) {
    const key = String(r.questionId);
    if (!byQuestion.has(key)) byQuestion.set(key, []);
    byQuestion.get(key).push(r);
  }
  return `
  <section class="panel"><div class="panel-title"><h2>总分榜</h2><span class="tag">${board.length} 名学生</span></div>
    <div class="table-wrap"><table><thead><tr><th>名次</th><th>学生</th><th>总分</th><th>备注</th></tr></thead><tbody>
    ${board.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.student)}</td><td><span class="score-number">${r.total}</span></td><td>${r.total ? '' : '<span class="tag warm">未获加分</span>'}</td></tr>`).join('') || '<tr><td colspan="4">暂无学生</td></tr>'}
    </tbody></table></div>
    <p class="helper">本房间已作答但尚未加分的学生按 0 分列出；从未作答的学生需后端提供课程花名册才能统计。</p>
  </section>
  <section class="panel"><div class="panel-title"><h2>未评分回答</h2><span class="tag warm">${unscored.length} 条</span></div>
    <div class="score-list">${unscored.map((a) => `<div class="score-row"><span>${esc(questionContent(a.replyToId) || '问题 #' + a.replyToId)}<br>${esc(a.displayName ?? '同学')} · ${esc(a.content.slice(0, 40))}${a.content.length > 40 ? '…' : ''}</span>
      <button data-action="score" data-id="${a.id}" data-student="${esc(a.username || '')}">评分</button></div>`).join('') || '<p class="helper">当前房间没有未评分的回答。</p>'}</div>
  </section>
  <section class="panel"><div class="panel-title"><h2>按题明细</h2><span class="tag">${records.length} 条记录</span></div>
    ${[...byQuestion.entries()].map(([qid, rs]) => `<div class="section-heading"><h2>${esc(questionContent(qid) || '问题 #' + qid)}</h2></div>
      <div class="table-wrap"><table class="score-detail-table"><thead><tr><th>学生</th><th>回答</th><th>分值</th></tr></thead><tbody>
      ${rs.map((r) => `<tr><td>${esc(r.studentId)}</td><td>${esc(answerExcerpt(r.answerId))}</td><td><span class="score-number">${r.points}</span></td></tr>`).join('')}
      </tbody></table></div>`).join('') || '<p class="helper">暂无评分记录。</p>'}
  </section>
  <section class="panel"><div class="actions"><button data-action="refresh-scores">刷新成绩</button><button class="primary" data-action="export">导出课程成绩 CSV</button></div></section>`;
}

function studentScoresBody() {
  const d = state.scoreData;
  const scoredMine = new Set((d.mine?.records || []).map((r) => String(r.answerId)));
  const myUnscored = state.messages.filter((m) => m.typeCode === 1 && state.ownAnswerIds.has(String(m.id)) && !scoredMine.has(String(m.id)));
  let inner;
  if (d.mineError) inner = `<p class="helper">${esc(d.mineError)}</p>`;
  else if (d.mine === null) inner = '<p class="helper">正在查询……</p>';
  else if (d.mine === undefined) inner = '<p class="helper">保存课程班 ID 后，点击查询自己的成绩。</p>';
  else {
    const recs = d.mine.records || [];
    inner = `<div class="stats"><div class="stat"><span class="stat-label">我的总分</span><strong>${d.mine.totalPoints ?? 0}<small></small></strong></div>
      <div class="stat"><span class="stat-label">得分题数</span><strong>${recs.length}<small></small></strong></div>
      <div class="stat"><span class="stat-label">待教师评分</span><strong>${myUnscored.length}<small>条回答</small></strong></div></div>
      <div class="table-wrap"><table class="score-detail-table"><thead><tr><th>题目</th><th>分值</th></tr></thead><tbody>
      ${recs.map((r) => `<tr><td>${esc(questionContent(r.questionId) || '问题 #' + r.questionId)}</td><td><span class="score-number">${r.points}</span></td></tr>`).join('') || '<tr><td colspan="2">暂无得分记录</td></tr>'}
      </tbody></table></div>`;
  }
  return `<section class="panel"><div class="panel-title"><h2>我的成绩</h2><span class="eyebrow">MY SCORES</span></div>
    <div class="panel-body">${inner}
      <div class="actions"><button class="primary" data-action="load-my-scores">查询我的成绩</button></div>
    </div></section>
    <section class="panel notice"><p>学生仅能查询本人成绩；他人成绩由后端按登录身份过滤，前端不展示。</p></section>`;
}

async function loadScoreData() {
  const courseId = state.courseId.trim();
  if (!courseId) return;
  const d = state.scoreData;
  d.loading = true;
  d.error = '';
  if (state.view === 'scores') render();
  try {
    const [records, totals] = await Promise.all([
      api(`/api/courses/${encodeURIComponent(courseId)}/scores/records`),
      api(`/api/courses/${encodeURIComponent(courseId)}/scores`),
    ]);
    d.records = records || [];
    d.totals = totals || [];
    state.scores = {};
    for (const r of d.records) state.scores[String(r.answerId)] = r.points;
  } catch (err) {
    d.error = err.message;
  }
  d.loading = false;
  if (state.view === 'scores') render();
}

async function loadMyScores() {
  let courseId;
  try { courseId = requireCourseId(); } catch (err) { return toast(err.message); }
  const d = state.scoreData;
  d.mine = null;
  d.mineError = '';
  render();
  try {
    d.mine = await api(`/api/courses/${encodeURIComponent(courseId)}/scores/mine`);
  } catch (err) {
    d.mine = undefined;
    d.mineError = err.status === 403 || err.status === 404
      ? '后端暂未提供学生查分接口（issue #19，见缺口清单第 9 条），暂时无法查询。接口就绪后本页面即可使用。'
      : '查询失败：' + err.message;
  }
  if (state.view === 'scores') render();
}

function lectureBody(room, settings) {
  const list = questions().slice().reverse();
  const right = `${isTeacher() ? teacherControls(settings) : ''}${discussionSection(settings)}`;
  return `<div class="work-grid"><div>
    <section class="panel"><form data-form="question"><div class="panel-title"><h2>提出你的问题</h2><span class="eyebrow">ASK</span></div>
      <textarea name="content" maxlength="500" required placeholder="在讲座中提出你的问题……" style="width:100%;min-height:88px"></textarea>
      <div class="actions"><button class="primary">提交问题</button></div></form></section>
    <section class="panel"><div class="panel-title"><h2>问题列表</h2><span class="tag">${list.length} 个</span></div>
      <div class="question-list">${list.map((q) => lectureQuestion(q)).join('') || '<div class="empty"><b>?</b>还没有问题，第一个提问吧。</div>'}</div></section>
  </div><div>${right}</div></div>`;
}

function lectureQuestion(q) {
  const votes = state.votes[String(q.id)] ?? '…';
  return `<article class="question-item"><div><strong>${esc(q.content)}</strong><small>${esc(q.displayName ?? '同学')} · ${time(q.createdAt)}</small></div>
    <div class="vote-box"><button data-action="vote" data-id="${q.id}" aria-label="点赞">▲</button><span id="votes-${q.id}">${votes}</span></div></article>`;
}

function groupBody(room, settings) {
  const right = `${isTeacher() ? teacherControls(settings) : ''}${discussionSection(settings)}`;
  return `<div class="work-grid"><div><section class="panel"><div class="panel-title"><h2>小组讨论</h2><span class="eyebrow">GROUP</span></div>
    <p class="helper">小组讨论与投票、管理后台由前端 B 负责；此处提供基础实时讨论。</p></section></div>
    <div>${right}</div></div>`;
}

function restoreDrafts() {
  for (const el of $$('[data-draft]')) if (drafts[el.dataset.draft] != null) el.value = drafts[el.dataset.draft];
}

/* ---------- 动作 ---------- */
async function createRoom(f) {
  const body = {
    name: f.get('name').trim(),
    modeCode: Number(f.get('modeCode')),
    anonymous: f.has('anonymous'),
    discussion: f.has('discussion'),
    visible: f.has('visible'),
  };
  const room = await api('/api/rooms/create', { method: 'POST', body });
  enterRoom(room);
  toast('房间已创建');
}

async function joinRoom(code) {
  const room = await api('/api/rooms/join', { method: 'POST', body: { code: String(code).trim() } });
  enterRoom(room);
  toast('已加入房间');
}

function enterRoom(room) {
  state.room = room;
  state.messages = [];
  state.settings = { anonymous: room.anonymous, discussion: room.discussion, visible: room.visible };
  state.stateCode = room.stateCode;
  state.questionId = null;
  state.search = '';
  state.view = 'room';
  state.votes = {};
  state.scoreData = freshScoreData();
  state.ownAnswerIds = new Set();
  drafts.answer = '';
  render();
  window.scrollTo(0, 0);
  subscribeToRoom(room);
  loadRoomQuestions().catch((err) => toast('加载问题失败：' + err.message));
  loadDiscussions();
  aiTools?.update();
}

async function loadRoomQuestions() {
  const room = state.room;
  if (!room) return;
  const list = await api(`/api/rooms/${room.id}/questions`);
  if (state.room !== room) return; // 期间已离开或切换房间
  for (const q of (list || [])) {
    if (!q.createdAt) q.createdAt = new Date().toISOString();
    if (!state.messages.some((m) => String(m.id) === String(q.id))) state.messages.push(q);
  }
  const qs = questions();
  if (qs.length) state.questionId = String(qs[qs.length - 1].id);
  render();
  if (state.questionId) loadQuestionAnswers(state.questionId);
}

function selectQuestion(questionId) {
  state.questionId = String(questionId);
  render();
  loadQuestionAnswers(String(questionId));
}

async function loadQuestionAnswers(questionId) {
  const room = state.room;
  if (!room || questionId == null) return;
  try {
    const list = await api(`/api/rooms/${room.id}/questions/${encodeURIComponent(questionId)}/answers`);
    if (state.room !== room || String(state.questionId) !== String(questionId)) return; // 已切换问题或离开
    for (const a of (list || [])) {
      if (!a.createdAt) a.createdAt = new Date().toISOString();
      if (state.messages.some((m) => String(m.id) === String(a.id))) continue;
      state.messages.push(a);
      if (String(a.username) === String(state.username)) state.ownAnswerIds.add(String(a.id));
    }
    render();
  } catch (err) {
    toast('加载回答失败：' + err.message);
  }
}

async function loadDiscussions() {
  const room = state.room;
  if (!room) return;
  try {
    const list = await api(`/api/rooms/${room.id}/discussions`);
    if (state.room !== room) return; // 期间已离开或切换房间
    for (const d of (list || [])) {
      if (!d.createdAt) d.createdAt = new Date().toISOString();
      const existing = state.messages.find((m) => String(m.id) === String(d.id));
      if (existing) {
        if (d.displayName) existing.displayName = d.displayName;
        if (d.username) existing.username = d.username;
        continue;
      }
      state.messages.push(d);
    }
    render();
  } catch (err) {
    toast('加载讨论失败：' + err.message);
  }
}

async function leaveRoom() {
  try { await api('/api/rooms/leave', { method: 'POST' }); } catch {}
  state.room = null; state.messages = []; state.settings = null; state.questionId = null;
  state.stateCode = 0; state.view = 'room'; state.scoreData = freshScoreData(); state.ownAnswerIds = new Set();
  drafts.answer = '';
  render();
  aiTools?.update();
}

async function sendMessage(typeCode, content, replyToId) {
  let msg;
  try {
    msg = await api(`/api/rooms/${state.room.id}/messages`, { method: 'POST', body: { typeCode, content, replyToId: replyToId ?? null } });
  } catch (err) {
    if (err && err.status === 422) throw new Error('检测到敏感内容，消息未发布，请修改后重试。');
    throw err;
  }
  if (typeCode === 1) state.ownAnswerIds.add(String(msg.id));
  addMessage(msg, false);
  return msg;
}

async function setSettings(patch) {
  await api(`/api/rooms/${state.room.id}/settings`, { method: 'PUT', body: patch });
  // 新设置经 room_settings 广播回传；也本地兜底一次
  state.settings = { ...state.settings, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== null && v !== undefined)) };
  render();
}

async function setState(stateCode) {
  await api(`/api/rooms/${state.room.id}/state`, { method: 'PUT', body: { stateCode } });
}

async function reopen() {
  const res = await api(`/api/rooms/${state.room.id}/reopen`, { method: 'POST' });
  state.room.code = res.code;
  state.stateCode = 0;
  render();
}

async function score(answerId, student, points) {
  const courseId = requireCourseId();
  if (!student || !/^[A-Za-z0-9_-]{1,64}$/.test(student)) throw new Error('学生登录名不能为空，且只能是字母数字下划线');
  await api('/api/scores', { method: 'POST', body: {
    courseId, roomId: String(state.room.id), questionId: String(state.messages.find((m) => String(m.id) === String(answerId))?.replyToId ?? ''),
    answerId: String(answerId), studentId: student, points,
  }});
  state.scores[String(answerId)] = points;
  if (state.view === 'scores') await loadScoreData();
  else render();
}

async function vote(questionId) {
  const res = await api(`/api/questions/${questionId}/votes`, { method: 'PUT' });
  state.votes[String(questionId)] = res.count;
  render();
}

async function refreshVotes() {
  const qs = questions();
  await Promise.all(qs.map(async (q) => {
    try {
      const res = await api(`/api/questions/${q.id}/votes/count`);
      state.votes[String(q.id)] = res.count;
      const el = document.getElementById('votes-' + q.id);
      if (el) el.textContent = res.count;
    } catch {}
  }));
}

function scoreDialog(answerId, suggestedStudent) {
  openDialog(
    '为回答加分',
    field('课程班 ID', 'courseId', 'course-1', 'text', `value="${esc(state.courseId)}" required`) +
    field('学生登录名', 'studentId', suggestedStudent || '登录账号', 'text', `value="${esc(suggestedStudent || '')}" required`) +
    field('分值（1-10）', 'points', '2', 'number', 'min="1" max="10" step="1" value="2" required') +
    '<p class="helper">同一回答只能加分一次；匿名回答仍记入真实学生名下。</p>',
    async (f) => {
      state.courseId = f.get('courseId').trim();
      localStorage.setItem('wenjian.courseId', state.courseId);
      await score(answerId, f.get('studentId').trim(), Number(f.get('points')));
      toast('加分已保存');
    },
    '保存加分',
  );
}

async function exportCsv() {
  const courseId = state.courseId.trim();
  if (!courseId) { toast('请先填写课程班 ID'); return; }
  const res = await api(`/api/courses/${encodeURIComponent(courseId)}/scores/export`, { raw: true });
  if (!res.ok) { toast('导出失败（' + res.status + '）'); return; }
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url; a.download = 'course-' + courseId + '-scores.csv'; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------- 事件委托 ---------- */
document.addEventListener('click', async (e) => {
  const actionEl = e.target.closest('[data-action]');
  if (actionEl) {
    const a = actionEl.dataset.action;
    if (a === 'logout') return logout();
    if (a === 'show-create' || a === 'show-join') {
      document.getElementById('home-action').scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (a === 'copy-code') { try { await navigator.clipboard.writeText(String(state.room.code)); toast('房号已复制'); } catch {} return; }
    if (a === 'toggle-anonymous') return setSettings({ anonymous: !state.settings.anonymous });
    if (a === 'toggle-discussion') return setSettings({ discussion: !state.settings.discussion });
    if (a === 'toggle-visible') return setSettings({ visible: !state.settings.visible });
    if (a === 'state-start') { try { await setState(1); } catch (err) { toast(err.message); } return; }
    if (a === 'state-end') { try { await setState(2); } catch (err) { toast(err.message); } return; }
    if (a === 'state-reopen') { try { await reopen(); toast('已重新开启，房号已更新'); } catch (err) { toast(err.message); } return; }
    if (a === 'score') return scoreDialog(actionEl.dataset.id, actionEl.dataset.student);
    if (a === 'save-course') {
      state.courseId = document.getElementById('course-id').value.trim();
      localStorage.setItem('wenjian.courseId', state.courseId);
      toast('课程班 ID 已保存'); render();
      if (state.view === 'scores' && isTeacher()) loadScoreData();
      return;
    }
    if (a === 'export') { try { await exportCsv(); } catch (err) { toast(err.message); } return; }
    if (a === 'refresh-scores') { try { await loadScoreData(); } catch (err) { toast(err.message); } return; }
    if (a === 'load-my-scores') { try { await loadMyScores(); } catch (err) { toast(err.message); } return; }
    if (a === 'vote') { try { await vote(actionEl.dataset.id); } catch (err) { toast(err.message); } return; }
  }
});

document.addEventListener('submit', async (e) => {
  const form = e.target;
  if (form.id === 'auth-form' || form.id === 'dialog-form') return; // 各自处理
  e.preventDefault();
  if (form.dataset.form === 'create') {
    try { await createRoom(new FormData(form)); } catch (err) { toast(err.message); }
    return;
  }
  if (form.dataset.form === 'join') {
    try { await joinRoom(new FormData(form).get('code')); } catch (err) { toast(err.message); }
    return;
  }
  if (form.dataset.form === 'question') {
    const content = new FormData(form).get('content');
    if (content.trim()) { try { await sendMessage(2, content.trim()); toast('问题已发布'); } catch (err) { toast(err.message); } }
    return;
  }
  if (form.id === 'answer-form') {
    const q = questions().find((x) => String(x.id) === String(state.questionId)) || questions().at(-1);
    if (!q) return toast('还没有问题');
    const content = new FormData(form).get('answer').trim();
    if (content) { try { await sendMessage(1, content, q.id); drafts.answer = ''; toast('回答已提交'); } catch (err) { toast(err.message); } }
    return;
  }
  if (form.id === 'chat-form') {
    const content = new FormData(form).get('content').trim();
    if (content) { try { await sendMessage(0, content); drafts.chat = ''; } catch (err) { toast(err.message); } }
    return;
  }
});

document.addEventListener('change', (e) => {
  if (e.target.id === 'question-select') selectQuestion(e.target.value);
});
document.addEventListener('input', (e) => {
  if (e.target.dataset.draft) drafts[e.target.dataset.draft] = e.target.value;
  if (e.target.id === 'answer-search') { state.search = e.target.value; render(); }
});
$('#leave').onclick = () => openDialog('退出当前房间？', '<p>退出后回到工作空间，房间仍会继续。</p>', async () => { await leaveRoom(); }, '确认退出');
$$('#nav button').forEach((b) => b.addEventListener('click', () => {
  if (b.dataset.view === 'scores') {
    if (!state.room || state.room.modeCode !== 0) return toast('进入课堂模式房间后可查看成绩');
    state.view = 'scores';
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (isTeacher()) loadScoreData();
  } else {
    state.view = 'room';
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}));

/* ---------- 启动 ---------- */
function boot() {
  const saved = store.auth;
  if (saved?.token) {
    const payload = decodeJwt(saved.token);
    state.token = saved.token;
    state.username = saved.username || payload?.sub || null;
    state.role = payload?.role || null;
    connectWs();
    render();
    afterAuth();
  } else {
    render();
  }
}
boot();
/* ---------- AI 助教（可选增强，失败不影响主流程） ---------- */
aiTools = window.setupAi ? window.setupAi({
  api,
  isTeacher,
  getContext: () => {
    const q = questions().find((x) => String(x.id) === String(state.questionId)) || questions().at(-1) || null;
    return {
      room: state.room,
      question: q,
      answers: q ? state.messages.filter((m) => m.typeCode === 1 && String(m.replyToId) === String(q.id)) : [],
      questions: questions(),
    };
  },
}) : null;
// 讲座模式的点赞计数不通过 WebSocket 广播，前端按 3 秒间隔拉取计数（见缺口清单第 8 条）。
setInterval(() => { if (state.token && state.room && state.room.modeCode === 1) refreshVotes(); }, 3000);
