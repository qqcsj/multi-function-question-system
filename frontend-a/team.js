/* Adapter for origin/codex/backend-b-classroom (62aac4c), Cookie + CSRF. */
'use strict';
const root = document.querySelector('#workspace'), status = document.querySelector('#status');
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const id = encodeURIComponent;
let me, csrf, room, question, busy = false;
let wallMode = localStorage.getItem('team-answer-wall') === 'danmaku' ? 'danmaku' : 'bubble';
let wallPaused = false;
let wallSpeed = Math.min(5, Math.max(1, Number(localStorage.getItem('team-wall-speed')) || 3));
let wallOpacity = Math.min(100, Math.max(25, Number(localStorage.getItem('team-wall-opacity')) || 85));
let answerColor = localStorage.getItem('team-answer-color') || 'mint';
let answerOpacity = Math.min(100, Math.max(25, Number(localStorage.getItem('team-answer-opacity')) || 85));
const colors = ['mint', 'blue', 'peach', 'purple', 'pink'];
const ownStyle = answer => {
  if (!answer.own) return null;
  try { return JSON.parse(localStorage.getItem('team-answer-style:' + answer.id)); } catch { return null; }
};
function answerWall(answers, records) {
  const controls = `<div class="team-wall-controls" role="group" aria-label="回答展示方式"><button type="button" data-wall-mode="bubble" aria-pressed="${wallMode === 'bubble'}">气泡式</button><button type="button" data-wall-mode="danmaku" aria-pressed="${wallMode === 'danmaku'}">弹幕式</button>${wallMode === 'danmaku' ? `<button type="button" data-wall-pause aria-pressed="${wallPaused}">${wallPaused ? '继续播放' : '暂停弹幕'}</button>` : ''}</div>${wallMode === 'danmaku' && teacher() ? `<div class="team-wall-settings"><label>移动速度 <input type="range" data-wall-speed min="1" max="5" value="${wallSpeed}"><output data-speed-label>${wallSpeed} 档</output></label><label>弹幕透明度 <input type="range" data-wall-opacity min="25" max="100" step="5" value="${wallOpacity}"><output data-opacity-label>${wallOpacity}%</output></label></div>` : ''}`;
  const stream = wallMode === 'danmaku' && answers.length ? `<div class="team-answer-stream ${wallPaused ? 'paused' : ''}" style="--wall-duration:${12-wallSpeed*1.7}s;--wall-opacity:${wallOpacity/100}" aria-label="弹幕式回答">${answers.map((a,i) => { const style=ownStyle(a),color=colors.includes(style?.color) ? style.color : colors[i%5]; return `<div class="team-answer-fly color-${color}" style="--lane:${i%4};--cycle:${-2-i*2.2}s;--answer-opacity:${style?.opacity ? Math.min(100,Math.max(25,Number(style.opacity)))/100 : 1}"><span class="team-fly-avatar" aria-hidden="true">${esc(a.authorName.slice(0,1).toUpperCase())}</span><span class="team-fly-copy"><strong>${esc(a.authorName)}</strong><span>${esc(a.content)}</span></span></div>`; }).join('')}</div><p class="team-wall-hint">弹幕从右向左移动；悬停或点击暂停。完整回答仍在下方，方便阅读和评分。</p>` : '';
  const list = answers.map((a,i) => { const score = records.find(r => r.answerId === a.id); return `<article class="team-answer tone-${i%5}"><div class="team-answer-meta"><span class="team-answer-avatar" aria-hidden="true">${esc(a.authorName.slice(0,1).toUpperCase())}</span><strong>${esc(a.authorName)}</strong><span class="team-answer-index">#${String(i+1).padStart(2,'0')}</span></div><p>${esc(a.content)}</p>${teacher() ? score ? `<span class="team-score">已加 ${score.points} 分</span>` : `<form data-form="score" data-answer="${esc(a.id)}"><input name="points" type="number" min="1" max="10" step="1" value="1" required aria-label="加分分值"><button>单条加分</button></form>` : ''}</article>`; }).join('') || '<p>暂无可见回答</p>';
  return controls + stream + `<div class="${wallMode === 'bubble' ? 'team-answer-grid' : 'team-answer-list'}">${list}</div>`;
}
async function api(path, method = 'GET', body) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers[csrf.headerName] = csrf.token;
  const response = await fetch('/api' + path, {method, credentials:'same-origin', headers, body:body === undefined ? undefined : JSON.stringify(body)});
  if (response.redirected || response.status === 401) { location.href = '/login'; throw new Error('请先登录'); }
  if (!response.ok) {
    let details = {};
    try { details = await response.json(); } catch {}
    const message = path === '/me' && response.status === 404 ? '当前启动的后端没有团队课堂接口。请用 integration/team-backend/backend-java 启动 Java 后端。'
      : response.status === 403 ? '当前账号没有权限，请检查登录身份。'
      : response.status === 409 ? '操作冲突：可能已经回答或评分，请刷新查看。'
      : typeof details.message === 'string' ? details.message
      : typeof details.detail === 'string' ? details.detail
      : `请求失败（${response.status}）`;
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  return response.status === 204 ? null : response.json();
}
const teacher = () => me.role === 'TEACHER';
const roomKey = () => 'team-room:' + me.userId;
const animatedLetters = text => Array.from(text).map((char, i) => `<span class="letter" style="--letter:${i}">${esc(char)}</span>`).join('');
const thoughtLines = ['我想到了另一种可能……', '可以举一个生活中的例子吗？', '这个观点，我想再补充一点。', '原来还可以这样理解！', '如果换一个条件呢？', '好的问题，值得一起思考。', '我有一个不同的角度。', '这个例子让我明白了。', '我们可以一起验证一下。', '我想把这两个想法连起来。', '等一下，这里很有意思。', '如果是我，我会这样做……'];
const classroomHero = () => `<section class="hero team-hero"><div class="hero-copy"><span class="eyebrow">问间 / 课堂模式</span><h2>一起，让课堂<br><span class="rotating-words" aria-label="听见每一个声音，看见每一种思考，连接每一份灵感">${['听见每一个声音', '看见每一种思考', '连接每一份灵感'].map((line, i) => `<span class="word-line" aria-hidden="true" style="--phrase:${i * 5}s">${animatedLetters(line)}</span>`).join('')}</span></h2><p>一间课堂，一个问题。让每一份回答被看见，让讨论从好问题开始。</p></div><div class="hero-visual voice-scene" aria-hidden="true"><canvas class="spatial-wave"></canvas><div class="thought-stream">${thoughtLines.map((line, i) => `<div class="thought-bubble thought-${i % 6}" style="--delay:${i * 3 - 6}s"><span class="thought-dot"></span>${esc(line)}</div>`).join('')}</div></div></section>`;
const introCards = () => '<div class="intro-grid"><section class="intro-card"><span>01</span><h3>留出独立思考的空间</h3><p>逐题发布，由教师控制回答的公开时机。</p></section><section class="intro-card"><span>02</span><h3>让讨论自然发生</h3><p>匿名展示与回答气泡，让不同观点被看见。</p></section><section class="intro-card"><span>03</span><h3>看见每一份课堂参与</h3><p>逐条评分，课后导出课程加分记录。</p></section></div>';
async function lobby() {
  room = question = null;
  document.querySelector('#breadcrumb').textContent = '课堂互动';
  document.querySelector('[data-team-view="scores"]').hidden = !teacher();
  root.innerHTML = `${classroomHero()}${introCards()}<section class="panel"><h2>课程与课堂</h2><div id="courses"></div></section>`;
  if (teacher()) {
    const courses = await api('/courses');
    document.querySelector('#courses').innerHTML = '<form data-form="course"><label>课程名称<input name="name" required maxlength="100"></label><label>学期<input name="term" required placeholder="2026-fall"></label><button>创建课程</button></form>' + courses.map(c => `<article><strong>${esc(c.name)} · ${esc(c.term)}</strong><button data-course="${esc(c.id)}">查看课堂</button><button data-create-room="${esc(c.id)}">新建课堂</button><div id="rooms-${esc(c.id)}"></div></article>`).join('');
  } else root.innerHTML += '<section class="panel"><h2>学生加入课堂</h2><p>请向教师索取进行中课堂的六位房号。已结束的课堂不能重新加入。</p><form data-form="join"><label>六位房号<input name="code" pattern="[0-9]{6}" required inputmode="numeric"></label><button>加入课堂</button></form></section>';
  if (localStorage.getItem(roomKey())) root.innerHTML += '<button data-resume>恢复上次课堂</button>';
  window.mountVoiceScenes?.();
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
  root.innerHTML = `${classroomHero()}<section class="panel"><button data-lobby>返回课程</button><button data-refresh>刷新课堂</button><h2>房号 ${esc(room.code)} · ${room.open ? '进行中' : '已结束'}</h2>${teacher() && room.open ? '<button data-close>结束课堂</button>' : ''}<p>${room.open ? teacher() ? '把上方六位房号发给学生；学生在另一个浏览器登录后输入房号加入。' : '你已加入课堂，等待教师发题。' : '课堂已结束，已加入的学生和教师可以查看最新问题及回答；不能再加入或提交回答。'}</p></section>`;
  if (teacher() && room.open) root.innerHTML += '<section class="panel"><form data-form="question"><h2>发布问题</h2><textarea name="content" required maxlength="500" aria-label="问题内容"></textarea><label><input type="checkbox" name="anonymous">向其他学生匿名</label><label><input type="checkbox" name="visible">立即公开回答</label><button>发布</button></form></section>';
  if (question) {
    root.innerHTML += `<section class="panel"><h2>${esc(question.content)}</h2><p>${question.open && room.open ? '作答中' : '作答已结束'} · ${question.anonymousToStudents ? '其他学生看到匿名作者' : '显示作者账号'} · ${question.visibleToStudents ? '回答已向学生公开' : '他人回答暂未公开'}</p>${teacher() && room.open ? `<div class="team-question-actions">${question.open ? '<button data-stop>结束作答</button>' : ''}<button data-visible>${question.visibleToStudents ? '隐藏他人回答' : '公开他人回答'}</button></div>` : ''}<div id="answers"></div></section>`;
    const answers = await api('/questions/' + id(question.id) + '/answers');
    let records = [];
    if (teacher()) records = await api('/courses/' + id(room.courseId) + '/scores/records');
    document.querySelector('#answers').innerHTML = answerWall(answers, records);
    if (teacher() && answers.length) root.innerHTML += '<section class="panel"><h2>回答观点归纳</h2><p>由教师主动触发；结果仅供参考，请结合原回答判断。</p><button data-summary>归纳当前题回答</button><div id="summary-result" role="status" aria-live="polite"></div></section>';
    if (!teacher() && room.open && question.open && !answers.some(a => a.own)) root.innerHTML += `<section class="panel"><form data-form="answer"><h2>我的回答</h2><textarea name="content" maxlength="500" required aria-label="回答内容"></textarea><div class="team-compose-style"><span>我的弹幕颜色</span><div class="team-color-choices" role="group" aria-label="弹幕颜色">${colors.map(color => `<button type="button" data-answer-color="${color}" class="color-${color}" aria-label="${{mint:'薄荷绿',blue:'天空蓝',peach:'蜜桃橙',purple:'淡紫色',pink:'樱花粉'}[color]}" aria-pressed="${answerColor === color}"></button>`).join('')}</div><label>透明度 <input type="range" data-answer-opacity min="25" max="100" step="5" value="${answerOpacity}"><output data-answer-opacity-label>${answerOpacity}%</output></label><div class="team-compose-preview color-${answerColor}" style="opacity:${answerOpacity/100}">弹幕预览 · 你的想法会出现在这里</div><small>当前后端只保存回答文字；颜色与透明度仅在本浏览器的预览和本人回答中生效。</small></div><button>提交回答</button></form></section>`;
  } else root.innerHTML += '<p>等待教师发布问题。</p>';
  if (teacher()) {
    const totals = await api('/courses/' + id(room.courseId) + '/scores');
    root.innerHTML += `<section class="panel" id="team-scores"><h2>课程累计分数</h2>${totals.map(s => `<p>${esc(s.studentId)}：${esc(s.totalPoints)} 分</p>`).join('') || '<p>暂无学生</p>'}<a href="/api/courses/${id(room.courseId)}/scores/export">下载成绩 CSV</a></section>`;
  }
  window.mountVoiceScenes?.();
}
async function run(work) { if (busy) return; busy = true; status.textContent = '正在处理……'; try { await work(); status.textContent = '已同步。其他人的更新请点击“刷新课堂”。'; } catch(e) { status.textContent = e.message; } finally { busy = false; } }
root.addEventListener('submit', event => { event.preventDefault(); const form = event.target, f = new FormData(form); run(async () => {
  switch(form.dataset.form) {
    case 'course': await api('/courses','POST',{name:f.get('name'),term:f.get('term')}); return lobby();
    case 'join': { const joined = await api('/rooms/join','POST',{code:f.get('code')}); return openRoom(joined.id); }
    case 'question': await api('/rooms/'+id(room.id)+'/questions','POST',{content:f.get('content'),anonymousToStudents:f.has('anonymous'),visibleToStudents:f.has('visible')}); break;
    case 'answer': { const answer = await api('/questions/'+id(question.id)+'/answers','POST',{content:f.get('content')}); if (answer?.id) localStorage.setItem('team-answer-style:' + answer.id, JSON.stringify({color:answerColor,opacity:answerOpacity})); break; }
    case 'score': await api('/answers/'+id(form.dataset.answer)+'/score','POST',{points:Number(f.get('points'))}); break;
  }
  await openRoom(room.id);
}); });
root.addEventListener('click', event => { const b = event.target.closest('button'); if (!b || b.type === 'submit' && b.closest('form')) return;
  if (b.dataset.answerColor) { answerColor=b.dataset.answerColor; localStorage.setItem('team-answer-color',answerColor); root.querySelectorAll('[data-answer-color]').forEach(item=>item.setAttribute('aria-pressed',String(item===b))); const preview=root.querySelector('.team-compose-preview'); preview.className='team-compose-preview color-'+answerColor; return; }
  if (b.dataset.wallMode) { wallMode = b.dataset.wallMode; localStorage.setItem('team-answer-wall', wallMode); openRoom(room.id).catch(error => status.textContent = error.message); return; }
  if (b.hasAttribute('data-wall-pause')) { wallPaused = !wallPaused; document.querySelector('.team-answer-stream')?.classList.toggle('paused',wallPaused); b.textContent = wallPaused ? '继续播放' : '暂停弹幕'; b.setAttribute('aria-pressed',String(wallPaused)); return; }
  run(async () => {
  if (b.hasAttribute('data-lobby')) return lobby();
  if (b.dataset.course) { const rooms = await api('/courses/'+id(b.dataset.course)+'/rooms'); document.getElementById('rooms-'+b.dataset.course).innerHTML = rooms.map(r => `<button data-room="${esc(r.id)}">${esc(r.open ? '进入' : '查看记录')} · ${esc(r.code)} · ${r.open ? '进行中' : '已结束'}</button>`).join('') || '暂无课堂'; return; }
  if (b.dataset.createRoom) { const r = await api('/courses/'+id(b.dataset.createRoom)+'/rooms','POST',{}); return openRoom(r.id); }
  if (b.dataset.room) return openRoom(b.dataset.room);
  if (b.hasAttribute('data-resume')) return openRoom(localStorage.getItem(roomKey()));
  if (b.hasAttribute('data-summary')) {
    try {
      const result = await api('/questions/'+id(question.id)+'/ai/viewpoints','POST',{});
      if (!Array.isArray(result.viewpoints)) throw new Error('归纳接口返回格式不正确，请联系后端同学。');
      document.querySelector('#summary-result').innerHTML = `${result.degraded ? '<p class="team-ai-note">AI 服务暂不可用，以下为降级结果。</p>' : ''}${result.viewpoints.map(point => `<article><strong>${esc(point.content)}</strong><span> · ${esc(point.count)} 条回答</span></article>`).join('') || '<p>没有可归纳的观点。</p>'}`;
      return;
    } catch (error) {
      const message = error.status === 404 || error.status === 405 ? 'Java 后端尚未提供观点归纳接口，当前无法生成结果。' : error.message;
      document.querySelector('#summary-result').innerHTML = `<p class="team-ai-note">${esc(message)}</p>`;
      return;
    }
  }
  if (b.hasAttribute('data-close')) { if (!confirm('结束后不能继续发题和作答，确认结束？')) return; await api('/rooms/'+id(room.id)+'/close','PATCH',{}); }
  if (b.hasAttribute('data-stop')) await api('/questions/'+id(question.id)+'/answering','PATCH',{open:false});
  if (b.hasAttribute('data-visible')) await api('/questions/'+id(question.id)+'/visibility','PATCH',{visibleToStudents:!question.visibleToStudents});
  if (room) await openRoom(room.id);
}); });
root.addEventListener('input', event => {
  const target=event.target;
  if (target.hasAttribute('data-wall-speed')) { wallSpeed=Number(target.value); localStorage.setItem('team-wall-speed',wallSpeed); root.querySelector('[data-speed-label]').textContent=wallSpeed+' 档'; root.querySelector('.team-answer-stream')?.style.setProperty('--wall-duration',(12-wallSpeed*1.7)+'s'); }
  if (target.hasAttribute('data-wall-opacity')) { wallOpacity=Number(target.value); localStorage.setItem('team-wall-opacity',wallOpacity); root.querySelector('[data-opacity-label]').textContent=wallOpacity+'%'; root.querySelector('.team-answer-stream')?.style.setProperty('--wall-opacity',wallOpacity/100); }
  if (target.hasAttribute('data-answer-opacity')) { answerOpacity=Number(target.value); localStorage.setItem('team-answer-opacity',answerOpacity); root.querySelector('[data-answer-opacity-label]').textContent=answerOpacity+'%'; root.querySelector('.team-compose-preview').style.opacity=answerOpacity/100; }
  if (target.matches('form[data-form="answer"] textarea')) root.querySelector('.team-compose-preview').textContent=target.value.trim() || '弹幕预览 · 你的想法会出现在这里';
});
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
const openingTitle = document.querySelector('.page-heading h1');
openingTitle.classList.add('opening-title');
openingTitle.setAttribute('aria-label', openingTitle.textContent);
openingTitle.innerHTML = `<span aria-hidden="true">${animatedLetters(openingTitle.textContent)}</span>`;
run(async () => { me = await api('/me'); csrf = await api('/csrf'); document.querySelector('#identity').textContent = `${me.userId} · ${teacher() ? '教师' : '学生'}`; await lobby(); });
