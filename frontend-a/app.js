/* 问间 · 课堂互动（契约适配版）
 * 目标后端：backend-java 的 contract.md / format.md（JWT + WebSocket）。
 * 仅作为 index.html 的入口逻辑；team.html / prototype 不受影响。
 */
'use strict';

/* ---------- 工具 ---------- */
const $ = (s) => document.querySelector(s);
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const time = (t) => (t ? new Date(t).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : '');

/* ---------- 配置 ---------- */
// 默认同源（Spring 静态托管 / 反向代理）。部署在不同地址时可在启动前覆盖。
const API_BASE = '';
const WS_BASE = '';

const MODES = {
  0: { label: '课堂', hint: '出题、作答、逐条加分' },
  1: { label: '讲座', hint: '现场提问、按赞数排序' },
  2: { label: '小组讨论', hint: '组内自由交流' },
};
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
  votes: {},        // questionId -> count
  totals: [],
  scores: {},       // answerId -> points
  courseId: localStorage.getItem('wenjian.courseId') || '',
  ownAnswerIds: new Set(),
  answeredQuestionIds: new Set(),
  ownQuestionIds: new Set(),
  votedQuestionIds: new Set(),
  unreadDiscussions: new Set(),
  unreadAnswers: new Set(),
  unreadQuestions: new Set(),
});
const ownSentIds = new Set();
const pendingOwnSends = [];
const answerDrafts = new Map();
const chatDraft = Vue.ref('');
const roomView = Vue.ref('class');
const rosterAnswers = Vue.ref({});
const scoreRecords = Vue.ref([]);
const rosterError = Vue.ref(false);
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
  $('#connection').textContent = state.token ? (ok ? '已连接' : '正在重连') : '未登录';
}

/* ---------- 窗口标识（避免多标签页互相踢下线导致反复“正在重连”） ---------- */
function makeWindowId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}
const WINDOW_ID = (() => {
  try {
    let id = sessionStorage.getItem('wenjian.windowId');
    if (!id || !/^[a-fA-F0-9-]{36}$/.test(id)) {
      id = makeWindowId();
      sessionStorage.setItem('wenjian.windowId', id);
    }
    return id;
  } catch {
    return makeWindowId();
  }
})();

/* ---------- API ---------- */
async function api(path, { method = 'GET', body, raw = false, timeout = 12000, binary = false, signal, accept } = {}) {
  const requestToken = state.token;
  const headers = { 'X-Classroom-Window': WINDOW_ID };
  if (accept) headers.Accept = accept;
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
  const qs = '?token=' + encodeURIComponent(state.token) + '&windowId=' + encodeURIComponent(WINDOW_ID);
  if (WS_BASE) return WS_BASE + qs;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return proto + '://' + location.host + '/ws' + qs;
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
function isOwnMessage(m) {
  if (ownSentIds.has(String(m.id))) return true;
  if (m.username && m.username === state.username) return true;
  const now = Date.now();
  const idx = pendingOwnSends.findIndex(
    (p) => p.typeCode === m.typeCode && p.content === m.content && now - p.at < 8000,
  );
  if (idx !== -1) {
    pendingOwnSends.splice(idx, 1);
    ownSentIds.add(String(m.id));
    return true;
  }
  return false;
}
function clearUnread(kind = 'all', id = null) {
  const removeFrom = (set) => {
    if (id != null) set.delete(String(id));
    else set.clear();
  };
  if (kind === 'discussion' || kind === 'all') removeFrom(state.unreadDiscussions);
  if (kind === 'answer' || kind === 'all') removeFrom(state.unreadAnswers);
  if (kind === 'question' || kind === 'all') removeFrom(state.unreadQuestions);
}
function hasUnreadAnswers(questionId) {
  if (!isTeacher() || !state.unreadAnswers.size) return false;
  return answers(questionId).some((a) => state.unreadAnswers.has(String(a.id)));
}
function focusUnread(kind) {
  if (kind === 'discussion') {
    roomView.value = 'class';
    requestAnimationFrame(() => {
      const panel = document.getElementById('discussion-panel');
      panel?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const log = document.getElementById('discussion-log');
      if (log) log.scrollTop = log.scrollHeight;
    });
    return;
  }
  if (kind === 'answer') {
    roomView.value = 'class';
    const firstId = [...state.unreadAnswers].at(-1);
    const msg = state.messages.find((m) => String(m.id) === String(firstId));
    if (msg?.replyToId && String(state.questionId) !== String(msg.replyToId)) {
      selectQuestion(msg.replyToId);
    }
    requestAnimationFrame(() => {
      document.getElementById('answer-wall')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return;
  }
  if (kind === 'question') {
    roomView.value = 'class';
    requestAnimationFrame(() => {
      document.getElementById('lecture-board')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }
}
function renderBeacon() {
  const box = $('#teacher-beacon');
  if (!box) return;
  if (!state.room || !isTeacher()) {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  const qCount = state.unreadQuestions.size;
  const aCount = state.unreadAnswers.size;
  const dCount = state.unreadDiscussions.size;
  if (!qCount && !aCount && !dCount) {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  const parts = [];
  if (qCount) parts.push(`<button type="button" class="beacon-link" data-action="focus-unread-question">新提问 <b>${qCount}</b></button>`);
  if (aCount) parts.push(`<button type="button" class="beacon-link" data-action="focus-unread-answer">新回答 <b>${aCount}</b></button>`);
  if (dCount) parts.push(`<button type="button" class="beacon-link" data-action="focus-unread-discussion">讨论区 <b>${dCount}</b></button>`);
  box.hidden = false;
  box.innerHTML = `<span class="beacon-dot" aria-hidden="true"></span><div class="beacon-links">${parts.join('')}</div><button type="button" class="beacon-dismiss" data-action="clear-unread-all" title="全部标记已查看">已阅</button>`;
}
function addMessage(m, viaWs) {
  if (!state.room) return;
  if (!m.createdAt) m.createdAt = new Date().toISOString(); // 广播不含时间，回退为客户端接收时间
  const existing = state.messages.find((x) => String(x.id) === String(m.id));
  if (existing) {
    if (!existing.username && m.username) existing.username = m.username;
    if (m.isTeacher) existing.isTeacher = true;
    if (m.displayName && (!existing.displayName || existing.displayName === '同学')) existing.displayName = m.displayName;
    if (viaWs && m.typeCode === 2 && !state.questionId) state.questionId = String(m.id);
    render();
    return;
  }
  state.messages.push(m);
  if (viaWs && isTeacher() && !isOwnMessage(m)) {
    const id = String(m.id);
    if (m.typeCode === 0) state.unreadDiscussions.add(id);
    else if (m.typeCode === 1) state.unreadAnswers.add(id);
    else if (m.typeCode === 2) state.unreadQuestions.add(id);
  }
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
  const numberLabel = profileNumberLabel(state.role);
  openDialog('个人资料',field('姓名','displayName','','text',`value="${esc(state.me?.displayName || '')}" maxlength="64" required`)+field(numberLabel,'studentId','','text',`value="${esc(state.me?.studentId || '')}" maxlength="64"`),async f=>{
    state.me=await api('/api/users/me',{method:'PUT',body:{displayName:f.get('displayName').trim(),studentId:f.get('studentId').trim()}});
    render();
  },'保存');
}
function renderChrome() {
  $('#topbar').hidden = !state.token;
  $('#leave').hidden = !state.room;
  const profile = $('#side-user');
  if (!state.token) {
    profile.replaceChildren();
    return;
  }
  const name = state.me?.displayName || state.username;
  const identity = `<span class="avatar">${esc((name || '问').slice(0, 1))}</span><span class="profile-name">${esc(name)}</span>`;
  if (profile.dataset.identity === identity && profile.firstElementChild) return;
  profile.dataset.identity = identity;
  profile.innerHTML = `<button type="button" class="profile-trigger" aria-label="账户菜单" aria-expanded="false">${identity}</button>
    <div class="profile-menu"><button type="button" data-action="edit-profile">个人资料</button><button type="button" data-action="logout">退出登录</button></div>`;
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
  state.questionId = null; state.ownAnswerIds = new Set();
  state.unreadDiscussions = new Set(); state.unreadAnswers = new Set(); state.unreadQuestions = new Set();
  ownSentIds.clear(); pendingOwnSends.length = 0;
  answerDrafts.clear();
  chatDraft.value = '';
  store.auth = null;
  realtime.close();
  if ($('#dialog').open) $('#dialog').close();
  connection(false);
  render();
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
    if (!automatic && state.username === owner) toast('恢复课堂失败：'+err.message);
  }
}
function teacherControls(settings) {
  const disabled = roomEnded() ? 'disabled' : '';
  return `<section class="panel"><div class="panel-title"><h2>课堂设置</h2></div>
    <div class="panel-body">
      <div class="switch-row"><div>匿名展示<small>加分仍记入真实学生名下</small></div>
        <button role="switch" aria-checked="${settings.anonymous}" class="switch ${settings.anonymous ? 'on' : ''}" data-action="toggle-anonymous" ${disabled}></button></div>
      <div class="switch-row"><div>开放讨论区<small>成员可实时讨论</small></div>
        <button role="switch" aria-checked="${settings.discussion}" class="switch ${settings.discussion ? 'on' : ''}" data-action="toggle-discussion" ${disabled}></button></div>
      <div class="switch-row"><div>回答公开<small>关闭后学生仅看到自己的回答</small></div>
        <button role="switch" aria-checked="${settings.visible}" class="switch ${settings.visible ? 'on' : ''}" data-action="toggle-visible" ${disabled}></button></div>
    </div></section>`;
}

function answerRows(questionId) {
  const rows = new Map((rosterAnswers.value[questionId] || []).map(a => [String(a.id), a]));
  for (const answer of answers(questionId)) {
    const id = String(answer.id);
    const rosterAnswer = rows.get(id);
    rows.set(id, { ...rosterAnswer, ...answer, username: answer.username || rosterAnswer?.username });
  }
  return [...rows.values()];
}

function questionCard(q, settings) {
  if (!q) return `<div class="board-empty">${isTeacher() ? '还没有题目。点左侧「发新题」发布第一道题，学生的回答会实时出现在这块黑板上。' : '等待老师发布题目，发布后在这里作答。'}</div>`;
  return `<div class="board-question"><small>第 ${questions().indexOf(q) + 1} 题</small><h2>${esc(q.content)}</h2>
    ${isTeacher() ? '' : `<p>${settings.visible ? '回答已公开' : '回答暂未公开'} · ${settings.anonymous ? '匿名展示' : '实名展示'}</p>`}</div>`;
}

function answerForm(q, settings) {
  if (isTeacher() || !q || roomEnded()) return '';
  const mine = answers(q.id).find((a) => state.ownAnswerIds.has(String(a.id)));
  if (mine) return `<div class="answer-form"><label class="field">我的回答已提交</label><p style="white-space:pre-wrap">${esc(mine.content)}</p><span class="tag">已记录</span></div>`;
  if (state.answeredQuestionIds.has(String(q.id))) return '<div class="answer-form"><label class="field">我的回答已提交</label><p class="helper">服务端已确认本题提交，请勿重复作答。</p><span class="tag">已记录</span></div>';
  const disabled = !roomStarted() ? 'disabled' : '';
  return `<form id="answer-form" class="answer-form"><div class="answer-steps" aria-hidden="true"><span>读题</span><span class="now">写回答</span><span>提交</span></div><label class="field" for="answer-text">写下你的思考</label>
    <textarea id="answer-text" data-question-id="${esc(q.id)}" name="answer" maxlength="500" required placeholder="试着说明你的观点，也给出理由……" ${disabled}></textarea>
    <div class="actions"><small>${roomStarted() ? '每题可提交一次。' : '课堂尚未开始，暂不能作答。'}</small><button class="primary" ${disabled}>提交回答</button></div></form>`;
}

const DiscussionPanel = {
  setup() {
    const enabled = Vue.computed(() => state.settings?.discussion);
    const open = Vue.computed(() => enabled.value && !roomEnded());
    const unreadCount = Vue.computed(() => (isTeacher() ? state.unreadDiscussions.size : 0));
    const isUnread = (id) => isTeacher() && state.unreadDiscussions.has(String(id));
    const resizeChat = (el) => {
      if (!el) return;
      el.style.height = 'auto';
      el.style.height = Math.min(el.scrollHeight, 128) + 'px';
    };
    const onChatKeydown = (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        e.target.form?.requestSubmit();
      }
    };
    Vue.watch(chatDraft, (val) => {
      if (!val) requestAnimationFrame(() => resizeChat(document.getElementById('chat-text')));
    });
    return { enabled, open, roomEnded, messages: Vue.computed(discussions), chatDraft, time, unreadCount, isUnread, clearUnread, resizeChat, onChatKeydown };
  },
  template: `<section class="panel" id="discussion-panel" :class="{'has-beacon': unreadCount > 0}">
    <div class="panel-title">
      <div class="panel-title-left">
        <h2>讨论区</h2>
        <span class="panel-purpose">全班实时可见</span>
        <button v-if="unreadCount > 0" type="button" class="beacon-chip" @click="clearUnread('discussion')" title="点击标记全部讨论已查看">
          <span class="beacon-dot beacon-dot--sm" aria-hidden="true"></span>
          <span>{{ unreadCount }} 条新消息</span>
        </button>
      </div>
      <span class="tag" :class="{warm: !open}">{{ enabled ? (roomEnded() ? '已结束' : '开放中') : '暂未开放' }}</span>
    </div>
    <div class="discussion-log" id="discussion-log">
      <article v-for="message in messages" :key="message.id" class="chat" :class="{'is-unread': isUnread(message.id), 'is-teacher': message.isTeacher}"
        @click="isUnread(message.id) && clearUnread('discussion', message.id)"
        :title="isUnread(message.id) ? '点击标记为已查看' : undefined">
        <div class="chat-meta">
          <span class="chat-author"><span v-if="isUnread(message.id)" class="beacon-dot beacon-dot--xs" aria-hidden="true"></span>{{ message.displayName ?? '同学' }}<span v-if="message.isTeacher" class="teacher-badge">教师</span></span>
          <time>{{ time(message.createdAt) }}</time>
        </div>
        <p>{{ message.content }}</p>
      </article>
      <p v-if="!messages.length" class="helper">讨论从一个想法开始。</p>
    </div>
    <form id="chat-form" class="chat-form">
      <textarea id="chat-text" v-model="chatDraft" name="content" rows="1" aria-label="讨论内容" maxlength="500"
        :placeholder="open ? '分享一个想法……（Enter 发送，Shift+Enter 换行）' : '等待开放讨论'"
        :disabled="!open" @input="resizeChat($event.target)" @keydown="onChatKeydown"></textarea>
      <button aria-label="发送讨论" class="primary" :disabled="!open">发送</button>
    </form>
  </section>`,
};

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

function scoresSection() {
  const qs = questions();
  const students = new Map();
  const addStudent = (id, name) => {
    if (!id) return;
    const student = students.get(id) || { name: id, answers: new Map(), points: new Map(), total: 0 };
    if (name) student.name = name;
    students.set(id, student);
    return student;
  };
  for (const row of state.totals) addStudent(row.studentId).total = row.totalPoints;
  for (const q of qs) {
    for (const answer of answerRows(q.id)) {
      const student = addStudent(answer.username, state.settings.anonymous ? null : answer.displayName);
      student?.answers.set(String(q.id), answer);
    }
  }
  const records = scoreRecords.value.filter(record => String(record.roomId) === String(state.room.id));
  for (const record of records) addStudent(record.studentId)?.points.set(String(record.questionId), record.points);
  return `<section class="gradebook">
    <header><div><h1>成绩册</h1><div class="course-settings">
      <label class="field">课程班 ID<input id="course-id" value="${esc(state.courseId)}" maxlength="64"></label>
      <button data-action="save-course">保存</button>
    </div></div><div class="actions"><button data-action="export-lesson">导出本节课 Excel</button><button data-action="export-excel">导出整学期 Excel</button><button data-action="export">导出 CSV</button></div></header>
    <p class="gradebook-hint">汇总本课程各课堂的加分记录，确认无误后可按本节课或整学期导出。</p>
    ${rosterError.value ? '<p class="error" role="status">部分题目的回答加载失败，请重新打开成绩册。</p>' : ''}
    <details class="batch-tools"><summary>批量加分</summary><form data-form="batch-score">
      <label><input type="checkbox" data-action="select-all-answers">全选未评分回答</label>
      ${qs.flatMap(q => answerRows(q.id)).filter(a => !state.scores[String(a.id)]).map(a => `<label><input type="checkbox" name="answerId" value="${a.id}">${esc(a.displayName || a.username || '同学')} · ${esc(a.content.slice(0,60))}</label>`).join('') || '<p>没有待评分回答。</p>'}
      <label>统一分值<input name="points" type="number" min="1" max="10" value="2" required></label><button>提交批量加分</button>
    </form></details>
    <div class="gradebook-columns">
      <div class="gradebook-table" tabindex="0" role="region" aria-label="学生成绩">
        <table><thead><tr><th scope="col">学生</th>${qs.map((q,i) => `<th scope="col" title="${esc(q.content)}">第 ${i+1} 题</th>`).join('')}<th scope="col">总分</th></tr></thead>
        <tbody>${[...students].map(([id, student]) => `<tr><th scope="row">${esc(student.name)}${student.name !== id ? `<small>${esc(id)}</small>` : ''}</th>
          ${qs.map(q => {
            const points = student.points.get(String(q.id));
            const answer = student.answers.get(String(q.id));
            return `<td>${points ? `<span class="grade-points">+${points}</span>` : answer
              ? `<button class="quiet" data-action="score" data-id="${esc(answer.id)}" data-student="${esc(id)}" data-question="${esc(q.id)}">评分</button>` : '未作答'}</td>`;
          }).join('')}<td><strong>${esc(student.total)}</strong></td></tr>`).join('') || `<tr><td colspan="${qs.length+2}">暂无成绩或作答记录</td></tr>`}</tbody>
        </table>
      </div>
      <aside><h2>加分记录</h2>${records.slice().sort((a,b) => new Date(b.awardedAt) - new Date(a.awardedAt)).map(record => {
        const index = qs.findIndex(q => String(q.id) === String(record.questionId));
        return `<div class="grade-record"><div><strong>${esc(students.get(record.studentId)?.name || record.studentId)}</strong>
          <small>${index >= 0 ? `第 ${index+1} 题` : ''} ${time(record.awardedAt)}</small></div><span class="grade-points">+${esc(record.points)}</span><div class="actions"><button data-action="edit-score" data-answer="${esc(record.answerId)}" data-points="${record.points}">改分</button><button data-action="delete-score" data-id="${record.id}">删除</button></div></div>`;
      }).join('') || '<p class="helper">暂无加分记录</p>'}</aside>
    </div>
  </section>`;
}

const lectureQuestions=Vue.computed(()=>questions().slice().sort((a,b)=>(state.votes[b.id]||0)-(state.votes[a.id]||0)||b.id-a.id));
function restoreAnswerDraft() {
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
}

function enterRoom(room) {
  rememberRoom(room);
  localStorage.setItem('wenjian.activeRoom:'+state.username,JSON.stringify({id:room.id,code:room.code,name:room.name,modeCode:room.modeCode,courseId:room.courseId}));
  roomView.value = 'class';
  rosterAnswers.value = {};
  scoreRecords.value = [];
  state.totals = [];
  state.scores = {};
  state.courseId = room.courseId || String(room.id);
  state.room = room;
  state.messages = [];
  state.settings = { anonymous: room.anonymous, discussion: room.discussion, visible: room.visible };
  state.stateCode = room.stateCode;
  state.questionId = null;
  state.votes = {};
  state.ownAnswerIds = new Set();
  state.ownQuestionIds = new Set(JSON.parse(localStorage.getItem('wenjian.questions:'+state.username+':'+room.id)||'[]'));
  state.votedQuestionIds = new Set(JSON.parse(localStorage.getItem('wenjian.votes:'+state.username+':'+room.id)||'[]'));
  state.ownAnswerIds = new Set(JSON.parse(localStorage.getItem('wenjian.answers:'+state.username+':'+room.id)||'[]'));
  state.answeredQuestionIds = new Set(JSON.parse(localStorage.getItem('wenjian.answeredQuestions:'+state.username+':'+room.id)||'[]'));
  state.unreadDiscussions = new Set();
  state.unreadAnswers = new Set();
  state.unreadQuestions = new Set();
  ownSentIds.clear();
  pendingOwnSends.length = 0;
  answerDrafts.clear();
  chatDraft.value = '';
  render();
  window.scrollTo(0, 0);
  subscribeToRoom(room);
  if(isTeacher()) loadScores();
  loadRoomQuestions().catch((err) => toast('加载问题失败：' + err.message));
  loadDiscussions();
}

async function loadScores() {
  const room = state.room, course = state.courseId;
  try {
    const base='/api/courses/'+encodeURIComponent(course)+'/scores';
    const [records,totals]=await Promise.all([api(base+'/records'),api(base)]);
    if(state.room!==room || state.courseId!==course) return;
    state.totals = totals;
    scoreRecords.value = records;
    state.scoreRecords = records;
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
  if(room.modeCode===0 && isTeacher()) loadRosterAnswers();
}

function selectQuestion(questionId) {
  state.questionId = String(questionId);
  render();
  loadQuestionAnswers(String(questionId));
}

async function loadQuestionAnswers(questionId) {
  const room = state.room;
  if (!room || questionId == null) return;
  const knownAnswerIds = isTeacher() && room.modeCode === 0
    ? new Set(answers(questionId).map(answer => String(answer.id)))
    : null;
  try {
    const list = await api(`/api/rooms/${room.id}/questions/${encodeURIComponent(questionId)}/answers`);
    if (state.room !== room || String(state.questionId) !== String(questionId)) return; // 已切换问题或离开
    const current = list || [];
    const returnedIds = new Set(current.map(answer => String(answer.id)));
    const newAnswers = knownAnswerIds ? answers(questionId).filter(answer => {
      const id = String(answer.id);
      return !knownAnswerIds.has(id) && !returnedIds.has(id);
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
        if (d.isTeacher) existing.isTeacher = true;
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
  state.stateCode = 0; state.ownAnswerIds = new Set();
  state.unreadDiscussions = new Set(); state.unreadAnswers = new Set(); state.unreadQuestions = new Set();
  ownSentIds.clear(); pendingOwnSends.length = 0;
  answerDrafts.clear();
  chatDraft.value = '';
  render();
}

async function sendMessage(typeCode, content, replyToId) {
  const room=state.room;
  if(!room || roomEnded())throw new Error('本场已结束，无法继续提交。');
  if(typeCode===1 && !roomStarted())throw new Error('课堂尚未开始，暂不能作答。');
  let msg;
  const pending = { typeCode, content, at: Date.now() };
  pendingOwnSends.push(pending);
  try {
    msg = await api(`/api/rooms/${state.room.id}/messages`, { method: 'POST', body: { typeCode, content, replyToId: replyToId ?? null } });
  } catch (err) {
    const idx = pendingOwnSends.indexOf(pending);
    if (idx !== -1) pendingOwnSends.splice(idx, 1);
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
  const pIdx = pendingOwnSends.indexOf(pending);
  if (pIdx !== -1) pendingOwnSends.splice(pIdx, 1);
  if (msg?.id != null) {
    ownSentIds.add(String(msg.id));
    if (isTeacher()) msg.isTeacher = true;
    if (!msg.displayName) msg.displayName = state.me?.displayName || state.username;
    state.unreadDiscussions.delete(String(msg.id));
    state.unreadAnswers.delete(String(msg.id));
    state.unreadQuestions.delete(String(msg.id));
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
  const courseId = state.courseId.trim();
  if (!courseId) throw new Error('请先填写课程班 ID');
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(courseId)) throw new Error('课程班 ID 只能是字母数字下划线或连字符');
  if (!student || !/^[A-Za-z0-9_-]{1,64}$/.test(student)) throw new Error('学生登录名不能为空，且只能是字母数字下划线');
  await api('/api/scores', { method: 'POST', body: {
    courseId, roomId: String(room.id), questionId: String(questionId),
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

const pendingScores = new Set();
async function scoreAnswer(answer, points) {
  const id = String(answer.id);
  if (pendingScores.has(id) || state.scores[id]) return;
  const room = state.room;
  pendingScores.add(id);
  try {
    let student = answer.username;
    if (!student) {
      const rows = await api('/api/rooms/'+room.id+'/questions/'+answer.replyToId+'/answers');
      student = rows.find(row => String(row.id) === id)?.username;
    }
    if (state.room !== room) return;
    if (!student) throw new Error('无法获取回答作者，请刷新课堂后重试。');
    if (points) {
      await score(id, student, points, answer.replyToId);
      toast('加分已保存');
    } else {
      openDialog('为回答加分',
        field('分值（1–10）', 'points', '2', 'number', 'min="1" max="10" step="1" value="2" required'),
        async f => {
          if (state.room === room) await score(id, student, Number(f.get('points')), answer.replyToId);
        }, '保存加分');
    }
  } catch (err) {
    toast(err.message);
  } finally {
    pendingScores.delete(id);
  }
}

async function exportCsv() {
  const room = state.room;
  if (!room) return;
  const canonicalId = room.courseId || String(room.id);
  let courseId = ($('#course-id')?.value ?? state.courseId ?? '').trim() || canonicalId;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(courseId)) {
    toast('课程班 ID 只能是字母、数字、下划线或连字符');
    return;
  }
  let totals;
  try {
    totals = await api(`/api/courses/${encodeURIComponent(courseId)}/scores`);
  } catch (err) {
    if (err.status === 404 && courseId !== canonicalId) {
      courseId = canonicalId;
      state.courseId = canonicalId;
      totals = await api(`/api/courses/${encodeURIComponent(courseId)}/scores`);
    } else if (err.status === 403) {
      toast('仅该课程房间的创建教师可导出成绩。');
      return;
    } else {
      toast('读取成绩失败：' + err.message);
      return;
    }
  }
  if (state.room !== room) return;
  state.totals = totals || [];
  if (!state.totals.length) {
    toast('课程班 ' + courseId + ' 暂无加分记录，请先为学生回答加分后再导出。');
    return;
  }
  const csvCell = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const rows = ['studentId,totalPoints'].concat(
    state.totals.map((t) => `${csvCell(t.studentId)},${Number(t.totalPoints) || 0}`),
  );
  const csv = '\uFEFF' + rows.join('\r\n') + '\r\n';
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'course-' + courseId + '-scores.csv';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  toast('已导出课程成绩 CSV（' + courseId + '）');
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
    if (a === 'project') {
      const board = $('#class-board, #lecture-board');
      if (!board) return;
      try { await board.requestFullscreen(); }
      catch { toast('当前浏览器无法进入全屏'); }
      return;
    }
    if (a === 'invite') return showInvitation();
    if (a === 'new-question') return openDialog('发布问题',
      '<label class="field">题目<textarea name="content" maxlength="500" required></textarea></label>',
      async f => {
        const content = f.get('content').trim();
        if (!content) throw new Error('请输入题目');
        await sendMessage(2, content);
        toast('问题已发布');
      }, '发布问题');
    if (a === 'view-class' || a === 'view-grades') {
      roomView.value = a === 'view-class' ? 'class' : 'grades';
      if (roomView.value === 'grades') { loadScores(); loadRosterAnswers(); }
      window.scrollTo(0, 0);
      return;
    }
    if (a === 'toggle-anonymous') return setSettings({ anonymous: !state.settings.anonymous });
    if (a === 'toggle-discussion') return setSettings({ discussion: !state.settings.discussion });
    if (a === 'toggle-visible') return setSettings({ visible: !state.settings.visible });
    if (a === 'state-start') { try { await setState(1); } catch (err) { toast(err.message); } return; }
    if (a === 'state-end') { return openDialog('结束本次课堂？','<p>结束后房号失效，已加入的成员仍可查看历史记录。</p>',()=>setState(2),'结束课堂'); }
    if (a === 'state-reopen') { try { await reopen(); toast('已重新开启，房号已更新'); } catch (err) { toast(err.message); } return; }
    if (a === 'score') return scoreAnswer({id:actionEl.dataset.id, username:actionEl.dataset.student, replyToId:actionEl.dataset.question});
    if (a === 'save-course') {
      const courseId = $('#course-id').value.trim();
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(courseId)) return toast('课程班 ID 只能是字母、数字、下划线或连字符');
      state.courseId = courseId;
      localStorage.setItem('wenjian.course:'+state.username+':'+state.room.id,state.courseId);
      state.scores = {};
      state.totals = [];
      scoreRecords.value = [];
      await loadScores();
      toast('课程班 ID 已保存'); render(); return;
    }
    if (a === 'export') { try { await exportCsv(); } catch (err) { toast(err.message); } return; }
    if (a === 'vote') { try { await vote(actionEl.dataset.id); } catch (err) { toast(err.message); } return; }
    if (a === 'focus-unread-discussion') return focusUnread('discussion');
    if (a === 'focus-unread-answer') return focusUnread('answer');
    if (a === 'focus-unread-question') return focusUnread('question');
    if (a === 'clear-unread-all') return clearUnread('all');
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
  if (form.id === 'answer-form') {
    const q = questions().find((x) => String(x.id) === String(state.questionId)) || questions().at(-1);
    if (!q) return toast('还没有问题');
    const content = new FormData(form).get('answer').trim();
    if (content) { try { await sendMessage(1, content, q.id); toast('回答已提交'); } catch (err) { toast(err.message); } }
    return;
  }
  if (form.id === 'chat-form') {
    const room = state.room;
    const draft = new FormData(form).get('content');
    if (draft.trim()) {
      try {
        await sendMessage(0, draft.trim());
        if (state.room === room && chatDraft.value === draft) chatDraft.value = '';
      } catch (err) { toast(err.message); }
    }
    return;
  }
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'answer-text') answerDrafts.set(e.target.dataset.questionId, e.target.value);
});
$('#leave').onclick = () => openDialog('退出当前房间？', '<p>退出后回到工作空间，房间仍会继续。</p>', async () => { await leaveRoom(); }, '确认退出');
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
function showInvitation() {
  const code = state.room?.code;
  if (!code) return;
  const invite = new URL('/', location.href);
  invite.searchParams.set('room', code);
  const localOnly = ['localhost', '[::1]', '0.0.0.0'].includes(invite.hostname)
    || /^127[.]/.test(invite.hostname);
  const details = localOnly
    ? '<p class="helper">当前页面只供本机访问。请在电脑浏览器用局域网地址重新打开问间，再点房号生成手机可用的二维码。</p>'
    : `<div id="room-qr" class="invite-qr" role="img" aria-label="加入课堂的二维码"></div>
      <div class="invite-link">
        <label class="field">邀请链接<input id="invite-url" type="url" readonly value="${esc(invite.href)}"></label>
        <button type="button" id="copy-invite">复制链接</button>
      </div>
      <p id="invite-status" class="helper" role="status"></p>`;
  openDialog('邀请加入课堂', `<div class="room-invitation">
    <p>房号 <strong>${esc(code)}</strong></p>${details}
  </div>`, async () => {}, '完成');
  if (localOnly) return;

  new QRCode($('#room-qr'), { text: invite.href, width: 176, height: 176 });
  $('#copy-invite').onclick = async () => {
    const status = $('#invite-status');
    try {
      await navigator.clipboard.writeText(invite.href);
      status.textContent = '邀请链接已复制';
    } catch {
      const input = $('#invite-url');
      input.focus();
      input.select();
      // 手机上的局域网 HTTP 页面可能没有 Clipboard API。
      status.textContent = document.execCommand('copy')
        ? '邀请链接已复制'
        : '已选中链接，请手动复制。';
    }
  };
}
const activeQuestion = Vue.computed(()=>questions().find(q=>String(q.id)===String(state.questionId)) || questions().at(-1));
const workspace = Vue.createApp({
  components: { WorkspaceHome, SignIn, AnswerWall, LectureStage, LectureAudience, DiscussionPanel, GroupPolls, RoomHistory },
  setup() {
    const canGrade = Vue.computed(() => isTeacher() && state.room?.modeCode === 0);
    const canProject = Vue.computed(() => isTeacher() && state.room?.modeCode < 2);
    const visibleAnswers = Vue.computed(() => activeQuestion.value
      ? answers(activeQuestion.value.id).filter(a => isTeacher() || state.settings.visible || state.ownAnswerIds.has(String(a.id)))
      : []);
    return { api, state, roomView, labels: STATES, modes: MODES, recentRooms, auth, restoreRoom,
      q: activeQuestion, questions, answerRows, visibleAnswers, isTeacher, canGrade, canProject,
       selectQuestion, questionCard, answerForm, teacherControls, scoresSection,
       lectureQuestions, roomEnded, scoreAnswer, sendMessage, vote, clearUnread, hasUnreadAnswers };
  },
  template: `
    <teleport to="#room-toolbar" v-if="state.room">
      <div class="room-toolbar">
        <strong class="room-name">{{state.room.name}}</strong>
        <nav v-if="canGrade" aria-label="课堂页面">
          <button data-action="view-class" :aria-current="roomView==='class'?'page':null" title="在这里出题、查看学生回答并加分">课堂</button>
          <button data-action="view-grades" :aria-current="roomView==='grades'?'page':null" title="查看加分记录，可导出 CSV 成绩">成绩册</button>
        </nav>
        <div class="room-actions">
          <span class="room-status" :data-state="state.stateCode">{{labels[state.stateCode]}}</span>
          <button v-if="state.room.code" data-action="invite" :aria-label="'房号 '+state.room.code+'，邀请加入'">房号 <b>{{state.room.code}}</b></button>
          <button v-if="canProject && roomView==='class'" data-action="project">投屏</button>
          <template v-if="isTeacher()">
            <button v-if="state.stateCode===0" data-action="state-start" class="primary">开始课堂</button>
            <button v-else-if="state.stateCode===1" data-action="state-end" class="danger">结束课堂</button>
            <button v-else data-action="state-reopen" class="primary">重新开启</button>
          </template>
        </div>
      </div>
    </teleport>
    <sign-in v-if="!state.token" @submit-auth="auth"/>
    <workspace-home v-else-if="!state.room" :state="state" :modes="modes" :rooms="recentRooms" @restore="restoreRoom"/>
    <div v-else :key="state.room.id" class="room-workspace" :class="{'teacher-workspace':isTeacher()}">
      <div v-if="canGrade && roomView==='grades'" v-html="scoresSection()"></div>
      <div v-else-if="state.room.modeCode===0" class="classroom-columns">
        <aside v-if="isTeacher()" class="question-rail">
          <div class="question-rail-heading"><h2>题目</h2><button v-if="!roomEnded()" data-action="new-question">发新题</button></div>
          <button v-for="(item,index) in questions()" :key="item.id" type="button" class="question-link"
            :aria-current="q?.id===item.id?'true':null" @click="q?.id!==item.id && selectQuestion(item.id)">
            <span>{{index+1}}</span><div><strong>{{item.content}}</strong><small>{{answerRows(item.id).length}} 条回答<span v-if="hasUnreadAnswers(item.id)" class="beacon-dot beacon-dot--xs rail-beacon-dot" aria-label="有新回答"></span></small></div>
          </button>
          <p v-if="!questions().length" class="helper">暂无题目</p>
        </aside>
        <div class="classroom-main">
          <label v-if="!isTeacher() && questions().length>1" class="student-questions">题目
            <select id="question-select" :value="q?.id" @change="selectQuestion($event.target.value)">
              <option v-for="(item,index) in questions()" :key="item.id" :value="item.id">第 {{index+1}} 题</option>
            </select>
          </label>
          <section id="class-board" class="chalkboard class-board" aria-label="课堂板书">
            <div class="board-top"><div v-html="questionCard(q,state.settings)"></div>
              <div v-if="isTeacher() && state.room.code" class="projection-code"><small>输入房号加入</small><strong>{{state.room.code}}</strong></div>
            </div>
            <p v-if="isTeacher()" class="board-hint">这块黑板实时显示学生的回答，点回答右侧的分值即可加分。</p>
            <p v-else class="board-hint">在下方写下回答，提交后老师和其他同学都能看到。</p>
            <answer-wall v-if="isTeacher() && q" :items="visibleAnswers" :scores="state.scores" :teacher="true" :anonymous="state.settings.anonymous"
              :mine="state.ownAnswerIds" :unread="state.unreadAnswers" @score="scoreAnswer" @read="clearUnread('answer',$event)" @clear-unread="clearUnread('answer')"/>
            <footer class="board-footer"><span>{{visibleAnswers.length}} 条回答</span><span v-if="isTeacher() && state.unreadAnswers.size" class="board-footer-unread"><span class="beacon-dot beacon-dot--xs" aria-hidden="true"></span>{{state.unreadAnswers.size}} 条新回答</span><span v-else>{{state.room.name}}</span></footer>
          </section>
          <template v-if="!isTeacher() && q">
            <div :key="q.id" v-html="answerForm(q,state.settings)"></div>
            <answer-wall :items="visibleAnswers" :scores="state.scores" :mine="state.ownAnswerIds"/>
          </template>
        </div>
        <aside class="room-side">
          <div v-if="isTeacher()" v-html="teacherControls(state.settings)"></div>
          <section v-if="isTeacher() && q" class="panel question-scores">
            <div class="panel-title"><h2>本题加分</h2></div>
            <div class="panel-body">
              <p v-for="a in visibleAnswers.filter(a=>state.scores[a.id])" :key="a.id"><span class="grade-points">+{{state.scores[a.id]}}</span> {{state.settings.anonymous ? '匿名' : a.displayName || '同学'}}</p>
              <p v-if="!visibleAnswers.some(a=>state.scores[a.id])" class="helper">在回答下方选择分值。</p>
              <button data-action="view-grades" class="quiet">查看成绩册</button>
            </div>
          </section>
          <discussion-panel/>
        </aside>
      </div>
      <div v-else-if="state.room.modeCode===1" class="lecture-layout" :class="{'teacher-lecture':isTeacher()}">
        <lecture-stage :room="{...state.room,...state.settings}" :items="lectureQuestions" :votes="state.votes" :ended="roomEnded()" :teacher="isTeacher()" :unread="state.unreadQuestions" @read="clearUnread('question',$event)" @clear-unread="clearUnread('question')"/>
        <lecture-audience :items="lectureQuestions" :votes="state.votes" :mine="state.ownQuestionIds" :voted="state.votedQuestionIds"
          :ended="roomEnded()" :send="sendMessage" :vote="vote"/>
        <aside class="room-side"><div v-if="isTeacher()" v-html="teacherControls(state.settings)"></div><discussion-panel/></aside>
      </div>
      <div v-else class="work-grid">
        <div><group-polls :state="state" :api="api"/><section class="chalkboard class-board"><div class="board-question"><small>小组讨论</small><h2>{{state.room.name}}</h2></div>
          <p>在讨论区向组员发送消息。</p></section></div>
        <div><div v-if="isTeacher()" v-html="teacherControls(state.settings)"></div><discussion-panel/></div>
      </div>
      <room-history v-if="state.room.username===state.username" :state="state" :api="api"/>
    </div>`,
  updated() { restoreAnswerDraft(); }
});
for (const [name,component] of Object.entries(ClassroomUI)) workspace.component('Ui'+name,component);
workspace.mount('#app');
Vue.watchEffect(renderBeacon);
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
      username: state.username,
      canManage: state.room?.username === state.username,
    };
  },
}) : null;
Vue.watch(
  () => [state.username, state.room?.id, state.room?.modeCode, state.role,
    state.room?.modeCode === 0 ? state.questionId : null],
  () => aiTools?.update(),
  { immediate: true }
);
// 讲座模式的点赞计数不通过 WebSocket 广播，前端按 3 秒间隔拉取计数（见缺口清单第 8 条）。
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
