/* Adapter for origin/codex/backend-b-classroom (62aac4c), Cookie + CSRF. */
'use strict';
const root = document.querySelector('#workspace'), status = document.querySelector('#status');
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const id = encodeURIComponent;
let me, csrf, room, question, busy = false;
async function api(path, method = 'GET', body) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers[csrf.headerName] = csrf.token;
  const response = await fetch('/api' + path, {method, credentials:'same-origin', headers, body:body === undefined ? undefined : JSON.stringify(body)});
  if (response.redirected || response.status === 401) { location.href = '/login'; throw new Error('请先登录'); }
  if (!response.ok) { const error = new Error(response.status === 403 ? '当前账号没有权限，请检查登录身份。' : response.status === 409 ? '操作冲突：可能已经回答或评分，请刷新查看。' : `请求失败（${response.status}）`); error.status = response.status; throw error; }
  return response.status === 204 ? null : response.json();
}
const teacher = () => me.role === 'TEACHER';
const roomKey = () => 'team-room:' + me.userId;
async function lobby() {
  room = question = null;
  document.querySelector('#breadcrumb').textContent = '课堂互动';
  document.querySelector('[data-team-view="scores"]').hidden = !teacher();
  root.innerHTML = `<section class="hero team-hero"><div class="hero-copy"><span class="eyebrow">问间 / 课堂模式</span><h2>一起，让课堂<br><span style="color:var(--green)">听见每一个声音</span></h2><p>一间课堂，一个问题。让每一份回答被看见，让讨论从好问题开始。</p></div><div class="hero-visual voice-scene" aria-hidden="true"><canvas class="spatial-wave"></canvas></div></section><section class="panel"><h2>课程与课堂</h2><div id="courses"></div></section>`;
  window.mountVoiceScenes?.();
  if (teacher()) {
    const courses = await api('/courses');
    document.querySelector('#courses').innerHTML = '<form data-form="course"><label>课程名称<input name="name" required maxlength="100"></label><label>学期<input name="term" required placeholder="2026-fall"></label><button>创建课程</button></form>' + courses.map(c => `<article><strong>${esc(c.name)} · ${esc(c.term)}</strong><button data-course="${esc(c.id)}">查看课堂</button><button data-create-room="${esc(c.id)}">新建课堂</button><div id="rooms-${esc(c.id)}"></div></article>`).join('');
  } else root.innerHTML += '<section class="panel"><h2>学生加入课堂</h2><p>请向教师索取进行中课堂的六位房号。已结束的课堂不能重新加入。</p><form data-form="join"><label>六位房号<input name="code" pattern="[0-9]{6}" required inputmode="numeric"></label><button>加入课堂</button></form></section>';
  if (localStorage.getItem(roomKey())) root.innerHTML += '<button data-resume>恢复上次课堂</button>';
}
async function openRoom(roomId) {
  room = await api('/rooms/' + id(roomId));
  document.querySelector('#breadcrumb').textContent = '课堂 ' + room.code;
  document.querySelector('[data-team-view="scores"]').hidden = !teacher();
  localStorage.setItem(roomKey(), room.id);
  question = null;
  try {
    question = await api('/rooms/' + id(room.id) + '/questions/current');
  } catch (error) {
    if (error.status !== 404) throw error;
  }
  root.innerHTML = `<section class="panel"><button data-lobby>返回课程</button><button data-refresh>刷新课堂</button><h2>房号 ${esc(room.code)} · ${room.open ? '进行中' : '已结束'}</h2>${teacher() && room.open ? '<button data-close>结束课堂</button>' : ''}<p>${room.open ? teacher() ? '把上方六位房号发给学生；学生在另一个浏览器登录后输入房号加入。' : '你已加入课堂，等待教师发题。' : '课堂已结束，已加入的学生和教师可以查看最新问题及回答；不能再加入或提交回答。'}</p></section>`;
  if (teacher() && room.open) root.innerHTML += '<section class="panel"><form data-form="question"><h2>发布问题</h2><textarea name="content" required maxlength="500" aria-label="问题内容"></textarea><label><input type="checkbox" name="anonymous">向其他学生匿名</label><label><input type="checkbox" name="visible">立即公开回答</label><button>发布</button></form></section>';
  if (question) {
    root.innerHTML += `<section class="panel"><h2>${esc(question.content)}</h2><p>${question.open && room.open ? '作答中' : '作答已结束'}</p>${teacher() && room.open ? `${question.open ? '<button data-stop>结束作答</button>' : ''}<button data-visible>${question.visibleToStudents ? '隐藏' : '公开'}回答</button>` : ''}<div id="answers"></div></section>`;
    const answers = await api('/questions/' + id(question.id) + '/answers');
    let records = [];
    if (teacher()) records = await api('/courses/' + id(room.courseId) + '/scores/records');
    document.querySelector('#answers').innerHTML = answers.map(a => { const score = records.find(r => r.answerId === a.id); return `<article><strong>${esc(a.authorName)}</strong><p style="white-space:pre-wrap">${esc(a.content)}</p>${teacher() ? score ? `<span>已加 ${score.points} 分</span>` : `<form data-form="score" data-answer="${esc(a.id)}"><input name="points" type="number" min="1" max="10" step="1" value="1" required aria-label="加分分值"><button>单条加分</button></form>` : ''}</article>`; }).join('') || '<p>暂无可见回答</p>';
    if (!teacher() && room.open && question.open && !answers.some(a => a.own)) root.innerHTML += '<section class="panel"><form data-form="answer"><textarea name="content" maxlength="500" required aria-label="回答内容"></textarea><button>提交回答</button></form></section>';
  } else root.innerHTML += '<p>等待教师发布问题。</p>';
  if (teacher()) {
    const totals = await api('/courses/' + id(room.courseId) + '/scores');
    root.innerHTML += `<section class="panel" id="team-scores"><h2>课程累计分数</h2>${totals.map(s => `<p>${esc(s.studentId)}：${esc(s.totalPoints)} 分</p>`).join('') || '<p>暂无学生</p>'}<a href="/api/courses/${id(room.courseId)}/scores/export">下载成绩 CSV</a></section>`;
  }
}
async function run(work) { if (busy) return; busy = true; status.textContent = '正在处理……'; try { await work(); status.textContent = '已同步。其他人的更新请点击“刷新课堂”。'; } catch(e) { status.textContent = e.message; } finally { busy = false; } }
root.addEventListener('submit', event => { event.preventDefault(); const form = event.target, f = new FormData(form); run(async () => {
  switch(form.dataset.form) {
    case 'course': await api('/courses','POST',{name:f.get('name'),term:f.get('term')}); return lobby();
    case 'join': { const joined = await api('/rooms/join','POST',{code:f.get('code')}); return openRoom(joined.id); }
    case 'question': await api('/rooms/'+id(room.id)+'/questions','POST',{content:f.get('content'),anonymousToStudents:f.has('anonymous'),visibleToStudents:f.has('visible')}); break;
    case 'answer': await api('/questions/'+id(question.id)+'/answers','POST',{content:f.get('content')}); break;
    case 'score': await api('/answers/'+id(form.dataset.answer)+'/score','POST',{points:Number(f.get('points'))}); break;
  }
  await openRoom(room.id);
}); });
root.addEventListener('click', event => { const b = event.target.closest('button'); if (!b || b.type === 'submit' && b.closest('form')) return; run(async () => {
  if (b.hasAttribute('data-lobby')) return lobby();
  if (b.dataset.course) { const rooms = await api('/courses/'+id(b.dataset.course)+'/rooms'); document.getElementById('rooms-'+b.dataset.course).innerHTML = rooms.map(r => `<button data-room="${esc(r.id)}">${esc(r.open ? '进入' : '查看记录')} · ${esc(r.code)} · ${r.open ? '进行中' : '已结束'}</button>`).join('') || '暂无课堂'; return; }
  if (b.dataset.createRoom) { const r = await api('/courses/'+id(b.dataset.createRoom)+'/rooms','POST',{}); return openRoom(r.id); }
  if (b.dataset.room) return openRoom(b.dataset.room);
  if (b.hasAttribute('data-resume')) return openRoom(localStorage.getItem(roomKey()));
  if (b.hasAttribute('data-close')) { if (!confirm('结束后不能继续发题和作答，确认结束？')) return; await api('/rooms/'+id(room.id)+'/close','PATCH',{}); }
  if (b.hasAttribute('data-stop')) await api('/questions/'+id(question.id)+'/answering','PATCH',{open:false});
  if (b.hasAttribute('data-visible')) await api('/questions/'+id(question.id)+'/visibility','PATCH',{visibleToStudents:!question.visibleToStudents});
  if (room) await openRoom(room.id);
}); });
document.querySelectorAll('[data-team-view]').forEach(button => button.addEventListener('click', () => {
  const scores = button.dataset.teamView === 'scores';
  if (scores && !document.querySelector('#team-scores')) {
    status.textContent = '先选择一间课堂，再查看课程加分。';
    return;
  }
  document.querySelectorAll('[data-team-view]').forEach(item => item.classList.toggle('active', item === button));
  (scores ? document.querySelector('#team-scores') : document.querySelector('#workspace'))?.scrollIntoView({behavior:'smooth', block:'start'});
}));
document.querySelector('#switch-account').addEventListener('click', async () => {
  if (busy || !csrf) return;
  busy = true;
  status.textContent = '正在退出登录……';
  try {
    const response = await fetch('/logout', {method:'POST', credentials:'same-origin', headers:{[csrf.headerName]:csrf.token}});
    if (!response.ok) throw new Error('退出失败，请重试。');
    location.href = '/team.html';
  } catch (error) {
    status.textContent = error.message;
    busy = false;
  }
});
run(async () => { me = await api('/me'); csrf = await api('/csrf'); document.querySelector('#identity').textContent = `${me.userId} · ${teacher() ? '教师' : '学生'}`; await lobby(); });
