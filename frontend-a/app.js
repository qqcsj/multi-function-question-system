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
const state = Vue.reactive({
  token: null,
  role: null,       // TEACHER / STUDENT / ADMIN
  username: null,
  me: null,         // UserProfile {username, displayName, studentId}
  room: null,       // Room
  messages: [],     // 累积消息（实时 + 自己发送）
  settings: null,   // {anonymous, discussion, visible}
  stateCode: 0,
  questionId: null, // 当前选中问题（课堂/讲座）
  pollVersion: 0,
  search: '',
  view: 'room',     // room / scores
  votes: {},        // questionId -> count
  totals: [],
  scoreRecords: [], // 教师：课程评分明细
  myScores: undefined, // 学生：本人成绩（undefined = 未查询，null = 查询中）
  myScoresError: '',
  scores: {},       // answerId -> points
  courseId: localStorage.getItem('wenjian.courseId') || '',
  ownAnswerIds: new Set(),
  answeredQuestionIds: new Set(),
  ownQuestionIds: new Set(),
  votedQuestionIds: new Set(),
});
const answerDrafts = new Map();
const discussionDraft = Vue.ref('');
const rosterAnswers = Vue.ref({});
const rosterError = Vue.ref(false);
function answerRows(questionId) {
  const rows = new Map((rosterAnswers.value[questionId] || []).map(answer => [String(answer.id), answer]));
  for (const answer of answers(questionId)) {
    const id = String(answer.id);
    const previous = rows.get(id);
    rows.set(id, { ...previous, ...answer, username: answer.username || previous?.username });
  }
  return [...rows.values()];
}
let toastTimer = 0, aiTools = null, expiryTimer = null;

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
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(pad.replace(/-/g, '+').replace(/_/g, '/')), c=>c.charCodeAt(0))));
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
async function api(path, { method = 'GET', body, raw = false, timeout = 12000, binary = false, signal } = {}) {
  const requestToken = state.token;
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = binary ? 'application/octet-stream' : 'application/json';
  if (state.token) headers['Authorization'] = 'Bearer ' + state.token;
  const response = await fetch(API_BASE + path, {
    method,
    headers,
    body: body === undefined ? undefined : binary ? body : JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout),
    cache: 'no-store',
  });
  if (response.status === 401 && requestToken && requestToken === state.token && !path.startsWith('/api/auth/')) {
    logout(false);
    toast('登录已失效，请重新登录。');
  }
  if (raw) return response;
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { message: text }; }
  if (!response.ok) {
    const detail = data && (data.reason || data.error || data.message);
    const reason = typeof detail === 'string' ? detail : detail?.message || detail?.code;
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
const realtime=useRoomSocket({
  url:wsUrl, session:()=>state.token,
  connected(ok){ connection(ok); if(ok && state.room?.code) resyncRoom(); },
  probe:()=>api('/api/users/me')
});
realtime.listen(handleWs);
function connectWs(){realtime.connect()}
function wsReady() {
  return new Promise((resolve) => {
    if (realtime.current && realtime.current.readyState === WebSocket.OPEN) return resolve();
    connectWs();
    const check = setInterval(() => {
      if (realtime.current && realtime.current.readyState === WebSocket.OPEN) { clearInterval(check); resolve(); }
    }, 100);
    setTimeout(() => { clearInterval(check); resolve(); }, 5000);
  });
}
function handleWs(msg) {
  if (!state.room) return;
  if (msg.data?.roomId != null && String(msg.data.roomId)!==String(state.room.id)) return;
  if (msg.type === 'message') {
    addMessage(msg.data, true);
  } else if (msg.type === 'poll_changed') {
    state.pollVersion++;
  } else if (msg.type === 'question_votes') {
    state.votes[String(msg.data.questionId)] = msg.data.count;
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
  if (m.typeCode === 1 && m.isMine === true) {
    state.ownAnswerIds.add(String(m.id));
    state.answeredQuestionIds.add(String(m.replyToId));
  }
  const existing = state.messages.find((x) => String(x.id) === String(m.id));
  if (existing) {
    if (!existing.username && m.username) existing.username = m.username;
    if (m.isMine === true) existing.isMine = true;
    if (viaWs && m.typeCode === 2 && !state.questionId) state.questionId = String(m.id);
    render();
    return;
  }
  state.messages.push(m);
  if (m.typeCode === 2) state.questionId = String(m.id);
  render();
}

/* ---------- 房间订阅 ---------- */
async function resyncRoom() {
  const room = state.room;
  if (!room) return;
  try {
    const {code} = await api('/api/rooms/'+room.id+'/code');
    if (state.room !== room) return;
    if (code) {
      const fresh = await api('/api/rooms/join',{method:'POST',body:{code}});
      if(state.room !== room) return;
      state.settings = {anonymous:fresh.anonymous,visible:fresh.visible,discussion:fresh.discussion};
      state.stateCode = fresh.stateCode;
    } else state.stateCode=2;
    room.code=code;
    await Promise.all([loadRoomQuestions(),loadDiscussions()]);
  } catch(err){toast('重新连接课堂失败：'+err.message)}
}
async function subscribeToRoom(room) {
  const roomId = room.id;
  await wsReady();
  if (state.room?.id !== roomId) return;
  // 加入新房间会把该会话订阅到该房间；ws 未就绪时重连后幂等重入一次。
  if (realtime.current && realtime.current.readyState === WebSocket.OPEN && room.code) {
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
}

function confirmLogout() {
  openDialog('确认退出登录吗？','<p>退出后将回到登录页面。</p>',async()=>logout(),'确认');
}
function editProfile() {
  openDialog('个人资料',field('姓名','displayName','','text',`value="${esc(state.me?.displayName || '')}" maxlength="64" required`)+field(profileNumberLabel(state.role),'studentId','','text',`value="${esc(state.me?.studentId || '')}" maxlength="64"`),async f=>{
    state.me=await api('/api/users/me',{method:'PUT',body:{displayName:f.get('displayName').trim(),studentId:f.get('studentId').trim()}});
    render();
  },'保存');
}
function renderChrome() {
  const nav = $$('#nav button');
  const inRoom = !!state.room;
  $('#topbar').hidden = !state.token;
  $('#nav').hidden = !inRoom;
  nav.forEach((b) => {
    b.hidden = b.dataset.view === 'scores' && !(inRoom && state.room.modeCode === 0);
    if (b.dataset.view === (state.view === 'scores' ? 'scores' : 'class')) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  if (state.room) {
    $('#breadcrumb').textContent = (state.view === 'scores' ? '课堂成绩 · ' : '') + `${MODES[state.room.modeCode]?.label || '房间'} · ${state.room.code ?? '—'}`;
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
  if(state.token) {
    const profile=$('#side-user');
    const identity=profile.innerHTML;
    profile.innerHTML='<button type="button" class="profile-trigger" aria-label="账户菜单" aria-expanded="false">'+identity+'</button><div class="profile-menu"><button type="button" data-action="edit-profile">个人资料</button><button type="button" data-action="logout">退出登录</button></div>';
  }
}

/* ---------- 登录 / 注册（分页） ---------- */
async function auth(mode, f) {
  const body = { username: f.get('username').trim(), password: f.get('password'), role: f.get('role') };
  const error = $('#auth-error');
  if (error) error.textContent = '';
  try {
    const result = await api('/api/auth/' + mode, { method: 'POST', body });
    applyAuth(result);
    let profileError = '';
    if(mode==='register' && (f.get('displayName')?.trim() || f.get('studentId')?.trim())) {
      try {
        await api('/api/users/me',{method:'PUT',body:{displayName:f.get('displayName')?.trim() || null,studentId:f.get('studentId')?.trim() || null}});
      } catch(err) { profileError = '账号已注册，姓名资料保存失败：'+err.message; }
    }
    toast(profileError || (mode === 'login' ? '登录成功' : '注册成功，已登录'));
    if (!state.token) return;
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
  if (!payload || !Number.isFinite(payload.exp) || payload.exp*1000 <= Date.now()) throw new Error('登录凭证无效，请重新登录。');
  state.token = result.token;
  state.username = result.username;
  state.role = payload?.role || null;
  store.auth = { token: result.token, username: result.username };
  scheduleExpiry(payload);
}

function scheduleExpiry(payload) {
  clearTimeout(expiryTimer);
  expiryTimer=setTimeout(()=>{
    if(Date.now()>=payload.exp*1000) { logout(false); toast('登录已过期，请重新登录。'); }
    else scheduleExpiry(payload);
  },Math.min(Math.max(payload.exp*1000-Date.now(),0),2147483647));
}

async function afterAuth() {
  const token=state.token;
  try {
    const me=await api('/api/users/me');
    if(state.token!==token) return;
    state.me=me;
    recentRooms.value=readRooms();
    connectWs();
    render();
    let room;
    try { room=JSON.parse(localStorage.getItem('wenjian.activeRoom:'+state.username)||'null'); } catch {}
    if(room?.id) await restoreRoom(room,true);
  } catch(err) {
    if(state.token===token) logout(false);
    if(err.status!==401) toast('暂时无法验证登录，请稍后重试。');
  }
}

function logout(clearRoom=true) {
  if(clearRoom && state.username) localStorage.removeItem('wenjian.activeRoom:'+state.username);
  clearTimeout(expiryTimer);
  state.token = null; state.role = null; state.username = null; state.me = null;
  state.room = null; state.messages = []; state.settings = null; state.stateCode = 0;
  state.questionId = null; state.view = 'room'; state.scoreRecords = []; state.myScores = undefined; state.myScoresError = ''; state.ownAnswerIds = new Set();
  store.auth = null;
  realtime.close();
  if ($('#dialog').open) $('#dialog').close();
  connection(false);
  render();
  aiTools?.update();
}

/* ---------- 工作空间（大厅） ---------- */
const recentRooms = Vue.ref([]);
function readRooms() {
  try { return JSON.parse(localStorage.getItem('wenjian.rooms:'+state.username) || '[]'); }
  catch { return []; }
}
function rememberRoom(room) {
  const entry = { id:room.id, name:room.name, modeCode:room.modeCode, courseId:room.courseId };
  recentRooms.value = [entry, ...readRooms().filter(r => r.id !== room.id)].slice(0,60);
  localStorage.setItem('wenjian.rooms:'+state.username,JSON.stringify(recentRooms.value));
}
async function restoreRoom(entry, automatic=false) {
  const owner = state.username;
  try {
    const base = '/api/rooms/'+encodeURIComponent(entry.id);
    const [settings,{code}] = await Promise.all([api(base+'/settings'),api(base+'/code')]);
    if (state.username !== owner || state.room) return;
    if (code) return await joinRoom(code);
    if(automatic) { localStorage.removeItem('wenjian.activeRoom:'+owner); return; }
    enterRoom({...entry,...settings,code:null,stateCode:2});
  } catch (err) {
    if (automatic && [403,404].includes(err.status)) localStorage.removeItem('wenjian.activeRoom:'+owner);
    if (state.username === owner) toast('恢复课堂失败：'+err.message);
  }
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
  if (state.answeredQuestionIds.has(String(q.id))) return '<div class="answer-form"><label class="field">我的回答已提交</label><p class="helper">服务端已确认本题提交，请勿重复作答。</p><span class="tag">已记录</span></div>';
  const disabled = !roomStarted() ? 'disabled' : '';
  return `<form id="answer-form" class="answer-form"><label class="field" for="answer-text">写下你的思考</label>
    <textarea id="answer-text" data-question-id="${esc(q.id)}" name="answer" maxlength="500" required placeholder="试着说明你的观点，也给出理由……" ${disabled}></textarea>
    <div class="actions"><small>${roomStarted() ? '每题可提交一次。' : '课堂尚未开始，暂不能作答。'}</small><button class="primary" ${disabled}>提交回答 ↗</button></div></form>`;
}

const DiscussionPanel = {
  setup() {
    const settings = Vue.computed(() => state.settings);
    const open = Vue.computed(() => settings.value?.discussion && !roomEnded());
    return { settings, open, roomEnded, entries: Vue.computed(discussions), discussionDraft, time };
  },
  template: `<section class="panel">
    <div class="panel-title"><h2>讨论区</h2><span class="tag" :class="{warm: !open}">{{ settings?.discussion ? (roomEnded() ? '已结束' : '开放中') : '暂未开放' }}</span></div>
    <div class="discussion-log" id="discussion-log">
      <article v-for="entry in entries" :key="entry.id" class="chat"><div class="chat-meta"><span>{{ entry.displayName ?? '同学' }}</span><time>{{ time(entry.createdAt) }}</time></div><p>{{ entry.content }}</p></article>
      <p v-if="!entries.length" class="helper">讨论从一个想法开始。</p>
    </div>
    <form id="chat-form" class="chat-form"><input id="chat-text" v-model="discussionDraft" name="content" aria-label="讨论内容" maxlength="500" :placeholder="open ? '分享一个想法……' : '等待开放讨论'" :disabled="!open"><button aria-label="发送讨论" class="primary" :disabled="!open">↑</button></form>
  </section>`
};

function scoresSection() {
  const scorable = questions().flatMap(q => answerRows(q.id));
  return `<section class="panel" id="scores-panel"><div class="panel-title"><h2>加分与导出</h2><span class="eyebrow">SCORES</span></div>
    <div class="panel-body">
      <label class="field">课程班 ID（创建课堂时设置）<input name="courseId" id="course-id" value="${esc(state.courseId)}" readonly></label>
      <p class="helper">同一门课使用相同的课程班 ID 汇总成绩。每份回答可加分一次。</p>
      <div class="score-list">${state.totals.map(t=>'<p>'+esc(t.studentId)+' · 总分 '+esc(t.totalPoints)+'</p>').join('')}${scorable.map((a) => `<div class="score-row"><span>${esc(a.displayName ?? '同学')} · ${esc(a.content.slice(0, 40))}${a.content.length > 40 ? '…' : ''}</span>
        ${state.scores[String(a.id)] ? `<span class="tag">＋${state.scores[String(a.id)]} 分</span>` : `<button data-action="score" data-id="${a.id}" data-student="${esc(a.username || '')}">评分</button>`}</div>`).join('') || '<p class="helper">暂无回答可评分。</p>'}</div>
      <div class="actions"><button class="primary" data-action="export">导出课程成绩 CSV</button></div>
    </div></section>`;
}

/* ---------- 成绩页（教师总览 / 学生自查，issue #21，前端 B） ---------- */
function requireCourseId() {
  const courseId = state.courseId.trim();
  if (!courseId) throw new Error('本房间尚未关联课程班 ID');
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(courseId)) throw new Error('课程班 ID 只能是字母数字下划线或连字符');
  return courseId;
}
const questionContent = (qid) => state.messages.find((m) => String(m.id) === String(qid))?.content;
const answerExcerpt = (aid) => {
  const a = [...state.messages, ...Object.values(rosterAnswers.value).flat()].find(m => String(m.id) === String(aid));
  if (!a) return '回答 #' + aid;
  return a.content.length > 60 ? a.content.slice(0, 60) + '…' : a.content;
};

function scoresPage() {
  return `<div class="page-heading"><div><span class="eyebrow">${esc(state.room.name)} / SCORES</span>
    <h1>${isTeacher() ? '课堂成绩总览' : '我的成绩'}</h1>
    <p>${isTeacher() ? '总分榜、按题明细与未评分回答。' : '查看自己在本课程班的得分，仅可见本人成绩。'}</p></div>
    <span class="tag">${ROLE_LABELS[state.role] || state.role}</span></div>
  <section class="panel"><div class="panel-title"><h2>课程班</h2><span class="eyebrow">COURSE</span></div>
    <div class="panel-body">
      <label class="field">课程班 ID（创建课堂时设置）<input id="course-id" name="courseId" value="${esc(state.courseId)}" readonly></label>
      <p class="helper">本节课已关联上述课程班；同一学期的多次课堂共用同一课程班 ID。</p>
      <div class="actions"></div>
    </div></section>
  ${isTeacher() ? teacherScoresBody() : studentScoresBody()}`;
}

function teacherScoresBody() {
  const records = state.scoreRecords, totals = state.totals;
  const totalMap = new Map(totals.map((t) => [t.studentId, t.totalPoints]));
  const students = new Set(totalMap.keys());
  const roomAnswers = questions().flatMap(q => answerRows(q.id));
  for (const m of roomAnswers) if (m.username) students.add(m.username);
  const board = [...students]
    .map((s) => ({ student: s, total: totalMap.get(s) ?? 0 }))
    .sort((x, y) => y.total - x.total || x.student.localeCompare(y.student));
  const scoredIds = new Set(records.map((r) => String(r.answerId)));
  const unscored = roomAnswers.filter(m => !scoredIds.has(String(m.id)));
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
  <section class="panel"><div class="panel-body">
    <div class="actions"><button data-action="export-lesson">导出本节课 Excel</button><button data-action="export-excel">导出整学期 Excel</button></div>
    ${rosterError.value ? '<p class="error" role="status">部分回答加载失败，请刷新成绩后重试。</p>' : ''}
    <details class="batch-tools"><summary>批量加分</summary><form data-form="batch-score">
      <label><input type="checkbox" data-action="select-all-answers">全选未评分回答</label>
      ${unscored.map(a=>`<label><input type="checkbox" name="answerId" value="${a.id}">${esc(a.displayName||a.username||'同学')} · ${esc(a.content.slice(0,60))}</label>`).join('') || '<p>没有待评分回答。</p>'}
      <label>统一分值<input name="points" type="number" min="1" max="10" value="2" required></label><button>提交批量加分</button>
    </form></details>
  </div></section>
  <section class="panel"><div class="panel-title"><h2>未评分回答</h2><span class="tag warm">${unscored.length} 条</span></div>
    <div class="score-list">${unscored.map((a) => `<div class="score-row"><span>${esc(questionContent(a.replyToId) || '问题 #' + a.replyToId)}<br>${esc(a.displayName ?? '同学')} · ${esc(a.content.slice(0, 40))}${a.content.length > 40 ? '…' : ''}</span>
      <button data-action="score" data-id="${a.id}" data-student="${esc(a.username || '')}">评分</button></div>`).join('') || '<p class="helper">当前房间没有未评分的回答。</p>'}</div>
  </section>
  <section class="panel"><div class="panel-title"><h2>按题明细</h2><span class="tag">${records.length} 条记录</span></div>
    ${[...byQuestion.entries()].map(([qid, rs]) => `<div class="section-heading"><h2>${esc(questionContent(qid) || '问题 #' + qid)}</h2></div>
      <div class="table-wrap"><table class="score-detail-table"><thead><tr><th>学生</th><th>回答</th><th>分值</th><th>管理</th></tr></thead><tbody>
      ${rs.map((r) => `<tr><td>${esc(r.studentId)}</td><td>${esc(answerExcerpt(r.answerId))}</td><td><span class="score-number">${r.points}</span></td><td><button data-action="edit-score" data-answer="${esc(r.answerId)}" data-points="${r.points}">改分</button><button data-action="delete-score" data-id="${r.id}">删除</button></td></tr>`).join('')}
      </tbody></table></div>`).join('') || '<p class="helper">暂无评分记录。</p>'}
  </section>
  <section class="panel"><div class="actions"><button data-action="refresh-scores">刷新成绩</button><button class="primary" data-action="export">导出课程成绩 CSV</button></div></section>`;
}

function studentScoresBody() {
  const scoredMine = new Set(((state.myScores && state.myScores.records) || []).map((r) => String(r.answerId)));
  const myUnscored = state.messages.filter((m) => m.typeCode === 1 && state.ownAnswerIds.has(String(m.id)) && !scoredMine.has(String(m.id)));
  let inner;
  if (state.myScoresError) inner = `<p class="helper">${esc(state.myScoresError)}</p>`;
  else if (state.myScores === null) inner = '<p class="helper">正在查询……</p>';
  else if (state.myScores === undefined) inner = '<p class="helper">点击查询自己在本课程班的成绩。</p>';
  else {
    const recs = state.myScores.records || [];
    inner = `<div class="stats"><div class="stat"><span class="stat-label">我的总分</span><strong>${state.myScores.totalPoints ?? 0}<small></small></strong></div>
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

async function loadMyScores() {
  let courseId;
  try { courseId = requireCourseId(); } catch (err) { return toast(err.message); }
  state.myScores = null;
  state.myScoresError = '';
  try {
    state.myScores = await api(`/api/courses/${encodeURIComponent(courseId)}/scores/mine`);
  } catch (err) {
    state.myScores = undefined;
    state.myScoresError = err.status === 403 || err.status === 404
      ? '后端暂未提供学生查分接口（issue #19，见缺口清单第 9 条），暂时无法查询。接口就绪后本页面即可使用。'
      : '查询失败：' + err.message;
  }
}

const lectureQuestions=Vue.computed(()=>questions().slice().sort((a,b)=>(state.votes[b.id]||0)-(state.votes[a.id]||0)||b.id-a.id));
function groupBody(room, settings) {
  const right = `${isTeacher() ? teacherControls(settings) : ''}`;
  return `<div class="work-grid"><div><section class="panel"><div class="panel-title"><h2>小组讨论</h2><span class="eyebrow">GROUP</span></div>
    <p class="helper">小组讨论与投票、管理后台由前端 B 负责；此处提供基础实时讨论。</p></section></div>
    <div>${right}</div></div>`;
}

function restoreDrafts() {
  const input = $('#answer-text');
  if (!input) return;
  const draft = answerDrafts.get(input.dataset.questionId) ?? '';
  if (input.value !== draft) input.value = draft;
}

/* ---------- 动作 ---------- */
async function createRoom(f) {
  const body = {
    courseId: f.get('courseId')?.trim() || null,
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
  const token = state.token;
  const room = await api('/api/rooms/join', { method: 'POST', body: { code: String(code).trim() } });
  if (state.token !== token) return;
  enterRoom(room);
  toast('已加入房间');
}

function enterRoom(room) {
  rosterAnswers.value = {};
  rosterError.value = false;
  rememberRoom(room);
  localStorage.setItem('wenjian.activeRoom:'+state.username,JSON.stringify({id:room.id,code:room.code,name:room.name,modeCode:room.modeCode,courseId:room.courseId}));
  state.totals = [];
  state.scoreRecords = [];
  state.myScores = undefined;
  state.myScoresError = '';
  state.scores = {};
  state.view = 'room';
  state.courseId = room.courseId || String(room.id);
  state.room = room;
  state.messages = [];
  state.settings = { anonymous: room.anonymous, discussion: room.discussion, visible: room.visible };
  state.stateCode = room.stateCode;
  state.questionId = null;
  state.search = '';
  state.votes = {};
  state.ownAnswerIds = new Set();
  state.ownQuestionIds = new Set(JSON.parse(localStorage.getItem('wenjian.questions:'+state.username+':'+room.id)||'[]'));
  state.votedQuestionIds = new Set(JSON.parse(localStorage.getItem('wenjian.votes:'+state.username+':'+room.id)||'[]'));
  state.ownAnswerIds = new Set(JSON.parse(localStorage.getItem('wenjian.answers:'+state.username+':'+room.id)||'[]'));
  state.answeredQuestionIds = new Set(JSON.parse(localStorage.getItem('wenjian.answeredQuestions:'+state.username+':'+room.id)||'[]'));
  answerDrafts.clear();
  discussionDraft.value = '';
  render();
  window.scrollTo(0, 0);
  subscribeToRoom(room);
  if(isTeacher()) loadScores();
  loadRoomQuestions().catch((err) => toast('加载问题失败：' + err.message));
  loadDiscussions();
  aiTools?.update();
}

async function loadRosterAnswers() {
  const room = state.room;
  rosterError.value = false;
  await Promise.all(questions().map(async q => {
    try {
      const rows = await api(`/api/rooms/${room.id}/questions/${encodeURIComponent(q.id)}/answers`);
      if (state.room === room) rosterAnswers.value[q.id] = rows || [];
    } catch {
      if (state.room === room) rosterError.value = true;
    }
  }));
}


async function loadScores() {
  const room = state.room, course = state.courseId;
  try {
    const base='/api/courses/'+encodeURIComponent(course)+'/scores';
    const [records,totals]=await Promise.all([api(base+'/records'),api(base)]);
    if(state.room!==room || state.courseId!==course) return;
    state.totals=totals;
    state.scoreRecords=records;
    if (state.room === room && state.courseId === course)
      state.scores = Object.fromEntries(records.filter(r=>String(r.roomId)===String(room.id)).map(r=>[r.answerId,r.points]));
  } catch (err) { toast('读取成绩失败：'+err.message); }
}
async function loadRoomQuestions() {
  const room = state.room;
  if (!room) return;
  const list = await api(`/api/rooms/${room.id}/questions`);
  if (state.room !== room) return; // 期间已离开或切换房间
  for (const q of (list || [])) {
    if(q.username===state.username)state.ownQuestionIds.add(String(q.id));
    if (!q.createdAt) q.createdAt = new Date().toISOString();
    if (!state.messages.some((m) => String(m.id) === String(q.id))) state.messages.push(q);
  }
  const qs = questions();
  if (qs.length && !state.questionId) state.questionId = String(qs[qs.length - 1].id);
  render();
  if (state.questionId) loadQuestionAnswers(state.questionId);
  if(room.modeCode===1)refreshVotes();
  if(room.modeCode===0 && isTeacher()) await loadRosterAnswers();
}

function selectQuestion(questionId) {
  state.questionId = String(questionId);
  render();
  loadQuestionAnswers(String(questionId));
}

async function loadQuestionAnswers(questionId) {
  const room = state.room;
  if (!room || questionId == null) return;
  const knownIds = isTeacher() && room.modeCode === 0
    ? new Set(answers(questionId).map(answer => String(answer.id)))
    : null;
  try {
    const list = await api(`/api/rooms/${room.id}/questions/${encodeURIComponent(questionId)}/answers`);
    if (state.room !== room || String(state.questionId) !== String(questionId)) return; // 已切换问题或离开
    const current = list || [];
    const returnedIds = new Set(current.map(answer => String(answer.id)));
    const newAnswers = knownIds ? answers(questionId).filter(answer => {
      const id = String(answer.id);
      return !knownIds.has(id) && !returnedIds.has(id);
    }) : [];
    state.messages = state.messages.filter(m => m.typeCode !== 1 || String(m.replyToId) !== String(questionId))
      .concat(current, newAnswers);
    for (const a of current) {
      if (a.username === state.username || a.isMine === true) { state.ownAnswerIds.add(String(a.id)); state.answeredQuestionIds.add(String(questionId)); }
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
  localStorage.removeItem('wenjian.activeRoom:'+state.username);
  try { await api('/api/rooms/leave', { method: 'POST' }); } catch {}
  state.room = null; state.messages = []; state.settings = null; state.questionId = null;
  state.stateCode = 0; state.view = 'room'; state.scoreRecords = []; state.myScores = undefined; state.myScoresError = ''; state.ownAnswerIds = new Set();
  answerDrafts.clear();
  discussionDraft.value = '';
  render();
  aiTools?.update();
}

async function sendMessage(typeCode, content, replyToId) {
  const room=state.room;
  if(!room || roomEnded())throw new Error('本场已结束，无法继续提交。');
  if(typeCode===1 && !roomStarted())throw new Error('课堂尚未开始，暂不能作答。');
  let msg;
  try {
    msg = await api(`/api/rooms/${state.room.id}/messages`, { method: 'POST', body: { typeCode, content, replyToId: replyToId ?? null } });
  } catch (err) {
    if (state.room===room && typeCode===1 && err.status===409 && /already answered/i.test(err.message)) {
      state.answeredQuestionIds.add(String(replyToId));
      localStorage.setItem('wenjian.answeredQuestions:'+state.username+':'+room.id,JSON.stringify([...state.answeredQuestionIds]));
      answerDrafts.delete(String(replyToId));
      render();
      await loadQuestionAnswers(replyToId);
      throw new Error('本题已经提交过，已恢复提交状态。');
    }
    if (err && err.status === 422) throw new Error('检测到敏感内容，消息未发布，请修改后重试。');
    throw err;
  }
  if(state.room!==room)return msg;
  if (typeCode === 1) {
    answerDrafts.delete(String(replyToId));
    state.ownAnswerIds.add(String(msg.id)); state.answeredQuestionIds.add(String(replyToId));
    localStorage.setItem('wenjian.answeredQuestions:'+state.username+':'+room.id,JSON.stringify([...state.answeredQuestionIds]));
  }
  if (typeCode === 2) {
    state.ownQuestionIds.add(String(msg.id));
    localStorage.setItem('wenjian.questions:'+state.username+':'+state.room.id,JSON.stringify([...state.ownQuestionIds]));
  }
  if(typeCode===1) localStorage.setItem('wenjian.answers:'+state.username+':'+state.room.id,JSON.stringify([...state.ownAnswerIds]));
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
  const room=state.room;
  await api(`/api/rooms/${room.id}/state`, { method: 'PUT', body: { stateCode } });
  if(state.room===room){state.stateCode=stateCode; if(stateCode===2) room.code=null;}
}

async function reopen() {
  const res = await api(`/api/rooms/${state.room.id}/reopen`, { method: 'POST' });
  state.room.code = res.code;
  state.stateCode = 0;
  render();
}

async function score(answerId, student, points, questionId) {
  const room = state.room;
  const courseId = requireCourseId();
  if (!student || !/^[A-Za-z0-9_-]{1,64}$/.test(student)) throw new Error('学生登录名不能为空，且只能是字母数字下划线');
  await api('/api/scores', { method: 'POST', body: {
    courseId, roomId: String(state.room.id), questionId: String(questionId ?? [...state.messages, ...Object.values(rosterAnswers.value).flat()].find(m => String(m.id) === String(answerId))?.replyToId ?? ''),
    answerId: String(answerId), studentId: student, points,
  }});
  if (state.room !== room || state.courseId !== courseId) return;
  state.scores[String(answerId)] = points;
  await loadScores();
  render();
}

async function vote(questionId) {
  const room=state.room;
  if(!room || roomEnded())throw new Error('本场已结束，无法继续点赞。');
  if(state.ownQuestionIds.has(String(questionId)))throw new Error('不能给自己的问题点赞。');
  const removing=state.votedQuestionIds.has(String(questionId));
  const res = await api(`/api/questions/${questionId}/votes`, { method: removing?'DELETE':'PUT' });
  if(state.room!==room)return;
  state.votes[String(questionId)] = res.count;
  if(removing)state.votedQuestionIds.delete(String(questionId));else state.votedQuestionIds.add(String(questionId));
  localStorage.setItem('wenjian.votes:'+state.username+':'+room.id,JSON.stringify([...state.votedQuestionIds]));
  render();
}

async function refreshVotes() {
  const room = state.room;
  const qs = questions();
  await Promise.all(qs.map(async (q) => {
    try {
      const res = await api(`/api/questions/${q.id}/votes/count`);
      if(state.room!==room) return;
      state.votes[String(q.id)] = res.count;

    } catch {}
  }));
}

async function scoreWallAnswer(answer, points) {
  if (points == null) return scoreDialog(answer.id, answer.username);
  try {
    await score(answer.id, answer.username, points, answer.replyToId);
    toast('评分已保存');
  } catch (error) {
    toast(error.message);
  }
}

async function scoreDialog(answerId, suggestedStudent) {
  const room = state.room;
  const answer = [...state.messages, ...Object.values(rosterAnswers.value).flat()].find(m => String(m.id)===String(answerId));
  if (!suggestedStudent && answer?.replyToId) {
    try {
      const rows = await api('/api/rooms/'+room.id+'/questions/'+answer.replyToId+'/answers');
      if(state.room!==room) return;
      suggestedStudent=rows.find(row=>String(row.id)===String(answerId))?.username;
    } catch(err){toast('读取回答作者失败：'+err.message);return}
  }
  if(!suggestedStudent) { toast('无法获取回答作者，请刷新课堂后重试。'); return; }
  openDialog(
    '为回答加分',
    field('课程班 ID', 'courseId', 'course-1', 'text', `value="${esc(state.courseId)}" readonly required`) +
    field('学生账号（自动获取）', 'studentId', '', 'text', `value="${esc(suggestedStudent)}" readonly required`) +
    field('分值（1-10）', 'points', '2', 'number', 'min="1" max="10" step="1" value="2" required') +
    '<p class="helper">同一回答只能加分一次；匿名回答仍记入真实学生名下。</p>',
    async (f) => {
      await score(answerId, suggestedStudent, Number(f.get('points')), answer?.replyToId);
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
    if (a === 'select-all-answers') {
      document.querySelectorAll('[name=answerId]').forEach(input => { input.checked = actionEl.checked; });
      return;
    }
    if (a === 'export-excel' || a === 'export-lesson') {
      actionEl.disabled = true;
      try {
        if (a === 'export-excel' && !state.room.courseId) {
          toast('本房间未关联课程班 ID，请使用本节课导出。整学期汇总需在创建课堂时共用课程班 ID。');
          return;
        }
        const lesson = a === 'export-lesson';
        const path = '/api/courses/' + encodeURIComponent(state.courseId) + '/scores/'
          + (lesson ? 'rooms/' + state.room.id + '/' : '') + 'export.xlsx';
        const label = lesson ? state.room.name + '_本节课成绩' : state.courseId + '_学期成绩';
        await downloadBackendFile(api, path, label.replace(/[\\/:*?"<>|]/g, '_') + '.xlsx');
      } catch (error) { toast(error.message); }
      finally { actionEl.disabled = false; }
      return;
    }
    if (a === 'edit-score') {
      openDialog('修改分数', field('分值（1–10）', 'points', '', 'number', `min="1" max="10" value="${actionEl.dataset.points}" required`), async form => {
        await api('/api/answers/' + actionEl.dataset.answer + '/score', {
          method: 'PUT', body: { courseId: state.courseId, points: Number(form.get('points')) }
        });
        await loadScores();
      }, '保存');
      return;
    }
    if (a === 'delete-score') {
      openDialog('删除加分记录？', '<p>累计分会同步扣除这条记录的分值。</p>', async () => {
        await api('/api/scores/' + actionEl.dataset.id, { method: 'DELETE' });
        await loadScores();
      }, '删除');
      return;
    }
    if (a === 'logout') return confirmLogout();
    if(a === 'edit-profile') return editProfile();
    if (a === 'show-create' || a === 'show-join') {
      document.getElementById(a==='show-create'?'create-room':'join-room')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (a === 'project-classroom') {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.querySelector('#class-board').requestFullscreen();
      } catch { toast('当前浏览器不支持全屏'); }
      return;
    }
    if(a==='lecture-screen'){ try { if(document.fullscreenElement) await document.exitFullscreen(); else await document.querySelector('#lecture-stream').requestFullscreen(); } catch {toast('当前浏览器不支持全屏')} return; }
    if (a === 'copy-code') { try { await navigator.clipboard.writeText(String(state.room.code)); toast('房号已复制'); } catch {} return; }
    if (a === 'toggle-anonymous') return setSettings({ anonymous: !state.settings.anonymous });
    if (a === 'toggle-discussion') return setSettings({ discussion: !state.settings.discussion });
    if (a === 'toggle-visible') return setSettings({ visible: !state.settings.visible });
    if (a === 'state-start') { try { await setState(1); } catch (err) { toast(err.message); } return; }
    if (a === 'state-end') { return openDialog('结束本次课堂？','<p>结束后房号失效，已加入的成员仍可查看历史记录。</p>',()=>setState(2),'结束课堂'); }
    if (a === 'state-reopen') { try { await reopen(); toast('已重新开启，房号已更新'); } catch (err) { toast(err.message); } return; }
    if (a === 'score') return scoreDialog(actionEl.dataset.id, actionEl.dataset.student);
    if (a === 'export') { try { await exportCsv(); } catch (err) { toast(err.message); } return; }
    if (a === 'refresh-scores') { await Promise.all([loadScores(), loadRosterAnswers()]); toast('成绩已刷新'); return; }
    if (a === 'load-my-scores') { try { await loadMyScores(); } catch (err) { toast(err.message); } return; }
    if (a === 'vote') { try { await vote(actionEl.dataset.id); } catch (err) { toast(err.message); } return; }
  }
});

document.addEventListener('submit', async (e) => {
  const form = e.target;
  if (form.id === 'auth-form' || form.id === 'dialog-form') return; // 各自处理
  e.preventDefault();
  if (form.dataset.form === 'batch-score') {
    const data = new FormData(form); const button=form.querySelector('button'); button.disabled=true;
    try {
      const results=await api('/api/scores/batch',{method:'POST',body:{courseId:state.courseId,answerIds:data.getAll('answerId').map(Number),points:Number(data.get('points'))}});
      await loadScores();
      openDialog('批量加分结果',results.map(item=>'<p>'+esc(item.answerId)+' · '+esc(item.status)+' · '+esc(item.message)+'</p>').join(''),async()=>{},'完成');
    } catch(error) {toast(error.message);} finally {button.disabled=false;}return;
  }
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
    if (content) { try { await sendMessage(1, content, q.id); toast('回答已提交'); } catch (err) { toast(err.message); } }
    return;
  }
  if (form.id === 'chat-form') {
    const room = state.room;
    const draft = discussionDraft.value;
    if (draft.trim()) {
      try {
        await sendMessage(0, draft.trim());
        if (state.room === room && discussionDraft.value === draft) discussionDraft.value = '';
      } catch (err) { toast(err.message); }
    }
    return;
  }
});

document.addEventListener('change', (e) => {
  if (e.target.id === 'question-select') selectQuestion(e.target.value);
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'answer-text') answerDrafts.set(e.target.dataset.questionId, e.target.value);
  if (e.target.id === 'answer-search') { state.search = e.target.value; render(); }
});
$('#leave').onclick = () => openDialog('退出当前房间？', '<p>退出后回到工作空间，房间仍会继续。</p>', async () => { await leaveRoom(); }, '确认退出');
$$('#nav button').forEach((b) => b.addEventListener('click', () => {
  if (b.dataset.view === 'scores') {
    if (!state.room || state.room.modeCode !== 0) return toast('进入课堂模式房间后可查看成绩');
    state.view = 'scores';
    if (isTeacher()) { loadScores(); loadRosterAnswers(); }
  } else {
    state.view = 'room';
  }
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}));

/* ---------- 启动 ---------- */
function boot() {
  const saved = store.auth;
  const payload=saved?.token ? decodeJwt(saved.token) : null;
  if (payload && Number.isFinite(payload.exp) && payload.exp*1000>Date.now()) {
    state.token = saved.token;
    state.username = payload.sub;
    state.role = payload?.role || null;
    scheduleExpiry(payload);
    afterAuth();
  } else {
    store.auth=null;
    render();
  }
}
function showInvitation(){
  if(!state.room?.code) return;
  openDialog('扫码加入课堂','<div id="room-qr"></div><p>房号 '+esc(state.room.code)+'</p>',async()=>{},'完成');
  const invite=new URL('/',location.href);
  invite.searchParams.set('room',state.room.code);
  new QRCode(document.getElementById('room-qr'),{text:invite.href,width:176,height:176});
}
const activeQuestion = Vue.computed(()=>questions().find(q=>String(q.id)===String(state.questionId)) || questions().at(-1));
const workspace = Vue.createApp({
  components:{WorkspaceHome,SignIn,AnswerWall,LectureStage,LectureAudience,GroupPolls,RoomHistory,DiscussionPanel},
  setup(){return {state, api, sendMessage, vote, modes:MODES, labels:STATES, recentRooms, showInvitation, auth, confirmLogout, restoreRoom, isTeacher,
    q:activeQuestion, questions, answers, questionCard, questionForm, questionNav, answerForm, teacherControls, scoresSection, scoresPage,
    lectureQuestions, groupBody, roomEnded, scoreWallAnswer}},
  template:`
   <sign-in v-if="!state.token" @submit-auth="auth"/>
   <workspace-home v-else-if="!state.room" :state="state" :modes="modes" :rooms="recentRooms" @restore="restoreRoom"/>
   <div v-else :key="state.room.id" class="room-workspace" :class="{'teacher-workspace':isTeacher()}"><div class="page-heading"><div><h1 class="room-name">{{state.room.name}}</h1><p>{{modes[state.room.modeCode]?.label}} · {{labels[state.stateCode]}}</p></div><button v-if="state.room.code" @click="showInvitation">房号 {{state.room.code}} · 邀请</button><button v-if="isTeacher() && state.room.modeCode === 0 && state.view !== 'scores'" data-action="project-classroom">投屏</button></div>
    <p v-if="roomEnded()" class="banner">课堂已结束，可以切换问题查看历史记录。</p>
    <div v-if="state.room.modeCode===0 && state.view==='scores'" v-html="scoresPage()"></div>
    <div v-else-if="state.room.modeCode===0" class="work-grid"><div class="classroom-main"><div v-if="isTeacher()" v-html="questionForm()"></div>
    <div v-html="questionNav(q)"></div>
    <section id="class-board" class="chalkboard class-board" aria-label="课堂板书">
    <div class="board-top"><div v-html="questionCard(q,state.settings)"></div><div v-if="isTeacher() && state.room.code" class="projection-code"><small>输入房号加入</small><strong>{{state.room.code}}</strong></div></div>
    <answer-wall v-if="q" :items="answers(q.id).filter(a=>isTeacher() || state.settings.visible || state.ownAnswerIds.has(String(a.id)))" :scores="state.scores" :teacher="isTeacher()" :anonymous="state.settings.anonymous" :mine="state.ownAnswerIds" @score="scoreWallAnswer"/></section><div :key="q?.id" v-html="answerForm(q,state.settings)"></div></div>
    <div class="room-side"><div v-if="isTeacher()" v-html="teacherControls(state.settings)"></div><discussion-panel/><div v-if="isTeacher()" v-html="scoresSection()"></div></div></div>
    <div v-else-if="state.room.modeCode===1"><lecture-stage v-if="isTeacher()" :room="{...state.room,...state.settings}" :items="lectureQuestions" :votes="state.votes" :ended="roomEnded()"/><div class="work-grid"><div><lecture-audience :items="lectureQuestions" :votes="state.votes" :mine="state.ownQuestionIds" :voted="state.votedQuestionIds" :ended="roomEnded()" :send="sendMessage" :vote="vote"/></div>
    <div><div v-if="isTeacher()" v-html="teacherControls(state.settings)"></div><discussion-panel/></div></div></div><div v-else><group-polls :state="state" :api="api"/><div v-if="!isTeacher() && state.room.username===state.username" v-html="teacherControls(state.settings)"></div><div v-html="groupBody(state.room,state.settings)"></div><discussion-panel/></div><room-history v-if="state.room.username===state.username" :state="state" :api="api"/></div>`,
  updated(){restoreDrafts()}
});
for (const [name,component] of Object.entries(ClassroomUI)) workspace.component('Ui'+name,component);
workspace.mount('#app');
boot();
/* ---------- AI 助教（可选增强，失败不影响主流程） ---------- */
aiTools = window.setupAi ? window.setupAi({
  api,
  isTeacher,
  getContext: () => {
    const q = questions().find((x) => String(x.id) === String(state.questionId)) || questions().at(-1) || null;
    return {
      room: state.room,
      username: state.username,
      canManage: state.room?.username === state.username,
      question: q,
      answers: q ? state.messages.filter((m) => m.typeCode === 1 && String(m.replyToId) === String(q.id)) : [],
      questions: questions(),
    };
  },
}) : null;
// WebSocket 实时更新点赞数；轮询用于断线恢复。
setInterval(() => { if (state.token && state.room && state.room.modeCode === 1) refreshVotes(); }, 3000);

document.addEventListener('click',event=>{
  const profile=$('#side-user');
  if(event.target.closest('.profile-trigger')){
    const opened=profile.classList.toggle('menu-open');
    profile.querySelector('.profile-trigger').setAttribute('aria-expanded',String(opened));
  } else {
    profile.classList.remove('menu-open');
    profile.querySelector('.profile-trigger')?.setAttribute('aria-expanded','false');
  }
});
