const $ = (s) => document.querySelector(s);
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const time = (t) => new Date(t).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
let entryRole = new URLSearchParams(location.search).get("role") === "teacher" ? "teacher" : "student";
let inviteTimer, joinPass = null;
let credential;
try {
  credential = JSON.parse(sessionStorage.getItem("classroom") || "null");
} catch {
  credential = null;
}
let history;
try {
  history = JSON.parse(localStorage.getItem("classroom-history") || "[]");
} catch {
  history = [];
}
let room = null,
  view = "class",
  selectedQuestion = "",
  selection = new Set(),
  search = "",
  lastSignature = "",
  busy = false,
  connected = false,
  offset = 0;
let timer,
  toastTimer,
  dialogAction,
  refreshing = false,
  epoch = 0;
const drafts = {};
let wallMode = localStorage.getItem("classroom-wall-mode") || "bubbles";
if (!["bubbles", "danmaku"].includes(wallMode)) wallMode = "bubbles";
let wallPaused = false;
const expandedAnswers = new Set();
const wallStarted = Date.now();
function wallControls() {
  return `<div class="wall-controls" role="group" aria-label="回答展示方式">${[["bubbles","气泡式"],["danmaku","弹幕式"]].map(([mode,label])=>`<button data-wall-mode="${mode}" aria-pressed="${wallMode===mode}">${label}</button>`).join("")}${wallMode==='danmaku'?`<button data-wall-pause aria-pressed="${wallPaused}">${wallPaused?'继续弹幕':'暂停弹幕'}</button><small>悬停可暂停；点击气泡查看全文。下方保留全部回答。</small>`:''}</div>`;
}
function answerWall(answers, teacher, q) {
  const visible = answers.filter(a=>a.text.toLowerCase().includes(search.toLowerCase()));
  const lanes = 5, slots = Math.max(1, Math.ceil(visible.length / lanes)), duration = slots * 9;
  const elapsed = (Date.now()-wallStarted)/1000;
  const stream = wallMode==='danmaku' && visible.length ? `<div class="answer-stream ${wallPaused?'paused':''}" aria-label="动态回答"><style>@keyframes answer-drift { 0% {left:100%;opacity:1} ${100/slots}% {left:-280px;opacity:1} ${slots>1 ? `${100/slots+.001}% {left:-280px;opacity:0} 100% {left:-280px;opacity:0}` : ""} }</style>${visible.map((a,i)=>`<button class="answer-fly" data-answer-detail="${a.id}" style="--lane:${i%lanes};--duration:${duration}s;--delay:${Math.floor(i/lanes)*9-elapsed%duration}s"><strong>${esc(a.name)}</strong><span>${esc(a.text.slice(0,90))}${a.text.length>90?'…':''}</span></button>`).join('')}</div>`:'';
  return stream + `<div class="answers-grid wall-${wallMode}">${answerCards(answers,teacher,q)}</div>`;
}
function toast(message) {
  $("#toast").textContent = message;
  $("#toast").classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("#toast").classList.remove("show"), 4000);
}
function connection(ok) {
  connected = ok;
  $("#connection").className = "connection " + (ok ? "online" : "offline");
  $("#connection").textContent = ok
    ? "已连接 · 每 2 秒同步"
    : credential
      ? "连接中断 · 自动重试"
      : "等待加入";
}
async function api(path = "", method = "GET", body, headers = {}, raw = false) {
  const response = await fetch("/api/classrooms" + path, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(credential ? { "X-Classroom-Token": credential.token } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(12000),
    cache: "no-store",
  });
  if (response.redirected || (response.headers.get("Content-Type") || "").includes("text/html")) {
    throw new Error("当前页面使用旧课堂接口，与正在运行的后端不匹配。请关闭弹窗，点击左侧“团队后端 · 课堂联调”，或打开同一地址下的 /team.html，登录后创建课程和课堂。");
  }
  if (!response.ok) {
    let data = {};
    try {
      data = await response.json();
    } catch {}
    throw new Error(
      data.message ||
        (response.status === 401
          ? "教师账号或密码错误，或课堂凭证失效"
          : `请求失败（${response.status}）`),
    );
  }
  if (raw) return response;
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}
function openDialog(title, html, action, submit = "确认") {
  clearInterval(inviteTimer);
  $("#dialog-submit").disabled = false;
  $("#dialog-title").textContent = title;
  $("#dialog-body").innerHTML = html;
  $("#dialog-error").textContent = "";
  $("#dialog-submit").textContent = submit;
  dialogAction = action;
  $("#dialog").showModal();
}
$("#dialog-close").onclick = $("#dialog-cancel").onclick = () => {
  if (!busy) $("#dialog").close();
};
$("#dialog").addEventListener("close", () => clearInterval(inviteTimer));
$("#dialog").addEventListener("cancel", (e) => {
  if (busy) e.preventDefault();
});
$("#dialog-form").onsubmit = async (e) => {
  e.preventDefault();
  if (busy) return;
  busy = true;
  $("#dialog-submit").disabled = true;
  try {
    await dialogAction(new FormData(e.target));
    $("#dialog").close();
  } catch (err) {
    $("#dialog-error").textContent = err.message;
  } finally {
    busy = false;
    $("#dialog-submit").disabled = false;
  }
};
const field = (label, name, placeholder = "", type = "text", attrs = "") =>
  `<label class="field">${label}<input name="${name}" type="${type}" placeholder="${placeholder}" required ${attrs}></label>`;
// Keep the complete sentence available to assistive technology while letters animate.
function animatedLetters(text) {
  return Array.from(text).map((char,i) => `<span class="letter" style="--letter:${i}">${esc(char)}</span>`).join("");
}
function welcome() {
  document.querySelector('[data-view="scores"]').hidden = true;
  $("#breadcrumb").textContent = entryRole === "teacher" ? "教师入口" : "学生入口";
  $("#app").innerHTML =
    `<div class="page-heading"><div><span class="eyebrow">TEACHING, WITH EVERYONE.</span><h1 class="opening-title" aria-label="今天，也从一个好问题开始。"><span aria-hidden="true">${animatedLetters("今天，也从一个好问题开始。", "好问题")}</span></h1><p>把课堂交还给每一个愿意思考的人。</p></div><span class="tag">课堂互动空间</span></div><section class="hero"><div class="hero-copy"><span class="eyebrow">问间 / 课堂模式</span><h2>一起，让课堂<br><span class="rotating-words" aria-label="听见每一个声音，看见每一种思考，连接每一份灵感">${[["听见每一个声音","声音"],["看见每一种思考","思考"],["连接每一份灵感","灵感"]].map(([text,accent],i)=>`<span class="word-line" aria-hidden="true" style="--phrase:${i*5}s">${animatedLetters(text,accent)}</span>`).join("")}</span></h2><p>一间课堂，一个问题。收集不同的答案，在讨论中碰撞观点，也记录每一份参与。</p><div class="actions" style="margin-top:25px">${entryRole === "teacher" ? '<button class="primary" data-action="create">教师登录并创建课堂</button>' : '<button class="primary" data-action="join">输入房号加入课堂 ↗</button>'}<button data-action="switch-role">${entryRole === "teacher" ? "切换到学生入口" : "切换到教师入口"}</button></div></div><div class="hero-visual voice-scene" aria-hidden="true"><canvas class="spatial-wave"></canvas><div class="thought-stream">${["我想到了另一种可能……", "可以举一个生活中的例子吗？", "这个观点，我想再补充一点。", "原来还可以这样理解！", "如果换一个条件呢？", "好的问题，值得一起思考。", "我有一个不同的角度。", "这个例子让我明白了。", "我们可以一起验证一下。", "我想把这两个想法连起来。", "等一下，这里很有意思。", "如果是我，我会这样做……"].map((text,i)=>`<div class="thought-bubble thought-${i%6}" style="--delay:${i*3-6}s"><span class="thought-dot"></span>${text}</div>`).join("")}</div></div></section><div class="intro-grid"><section class="intro-card"><span>01</span><h3>留出独立思考的空间</h3><p>逐题发布，控制回答的公开时机。</p></section><section class="intro-card"><span>02</span><h3>让讨论自然发生</h3><p>匿名参与、限时讨论，表达更自在。</p></section><section class="intro-card"><span>03</span><h3>看见每一份课堂参与</h3><p>逐条或批量评分，课后导出加分记录。</p></section></div>`;
  window.mountVoiceScenes();
  if (history.some(c => c.teacher === (entryRole === "teacher"))) {
    $("#app").insertAdjacentHTML(
      "beforeend",
      `<div class="section-heading"><h2>最近的课堂</h2><span class="helper">仅此浏览器保存的身份</span></div><div class="intro-grid">${history.filter(c => c.teacher === (entryRole === "teacher")).map((c) => `<section class="intro-card"><span class="eyebrow">${c.teacher ? "教师" : "学生"} · ${esc(c.code)}</span><h3>${esc(c.title || "课堂 " + c.code)}</h3><button data-action="resume" data-code="${esc(c.code)}">恢复课堂 →</button></section>`).join("")}</div>`,
    );
  }
  $("#leave").hidden = true;
  $("#side-user").innerHTML =
    '<span class="avatar">问</span><div>课堂工作台<small>第二阶段 · 课堂模式</small></div>';
}
function current() {
  return room?.questions.find((q) => q.id === selectedQuestion) || room?.questions.at(-1);
}
function rememberDrafts() {
  for (const el of document.querySelectorAll("[data-draft]")) drafts[el.dataset.draft] = el.value;
}
function render() {
  if (!room) return;
  rememberDrafts();
  const focused = document.activeElement?.id;
  const start = document.activeElement?.selectionStart,
    end = document.activeElement?.selectionEnd;
  const oldLog = $("#discussion-log");
  const scroll = oldLog?.scrollTop || 0,
    atBottom = !oldLog || oldLog.scrollHeight - oldLog.scrollTop - oldLog.clientHeight < 35;
  const teacher = room.me.teacher,
    q = current(),
    answers = room.answers.filter((a) => a.questionId === q?.id),
    answered = answers.find((a) => a.mine),
    count = q?.count || 0;
  const title = teacher ? "课堂工作台" : "我的课堂";
  $("#breadcrumb").textContent = view === "scores" ? "课堂加分" : title;
  $("#leave").hidden = false;
  $("#side-user").innerHTML =
    `<span class="avatar">${esc(room.me.name.slice(0, 1))}</span><div>${esc(room.me.name)}<small>${teacher ? "教师" : "学生"} · ${esc(room.code)}</small></div>`;
  document.querySelectorAll("#nav button").forEach((b) => {
    b.classList.toggle("active", b.dataset.view === view);
    b.hidden = b.dataset.view === "scores" && !teacher;
  });
  const heading = `<div class="page-heading"><div><span class="eyebrow">CLASSROOM / ${teacher ? "TEACHER" : "STUDENT"} WORKSPACE</span><h1>${esc(room.title)}</h1><p>${teacher ? "每一个回应，都值得被认真对待。" : "独立思考，大胆表达。你的声音，让这堂课更完整。"}</p></div><div class="actions">${teacher && !room.closed ? `<button class="code-copy" data-action="invite">邀请加入 · ${esc(room.code)} ↗</button>` : `<span class="tag">房号 ${esc(room.code)}</span>`}${teacher && !room.closed ? '<button class="primary" data-action="publish">＋ 发布新问题</button>' : ""}</div></div>`;
  const stats = `<div class="stats"><div class="stat"><span class="stat-label">已加入学生</span><strong>${room.memberCount}<small>人</small></strong></div><div class="stat"><span class="stat-label">${view === "scores" ? "累计回答" : "本题回答"}</span><strong>${view === "scores" ? room.answers.length : count}<small>份回应</small></strong></div><div class="stat"><span class="stat-label">${teacher ? "本题参与率" : "我的课堂加分"}</span><strong>${teacher ? (room.memberCount ? Math.round((count / room.memberCount) * 100) : 0) : room.myScore}<small>${teacher ? "%" : "分"}</small></strong></div><div class="stat"><span class="stat-label">课堂进程</span><strong>${String(room.questions.length).padStart(2, "0")}<small>个问题</small></strong></div></div>`;
  let content = "";
  if (view === "scores" && teacher) {
    content = `<div class="section-heading"><h2>课堂参与与加分 <small>${room.scores.length} 位同学 · 共 ${room.questions.length} 题</small></h2><button class="primary" data-action="export">↓ 导出 CSV 加分明细</button></div><p class="helper">匿名仅影响课堂展示；此表仅教师可见。每题显示当前加分，“未作答”不计分；0 分表示已作答但当前没有加分。总分随评分修改自动更新。</p><div class="table-wrap"><table class="score-detail-table"><thead><tr><th>学号</th><th>姓名</th>${room.questions.map((q,i)=>`<th title="${esc(q.text)}">第 ${i+1} 题<small>${esc(q.text.slice(0,24))}${q.text.length>24?"…":""}</small></th>`).join("")}<th>总题数</th><th>已答题数</th><th>总分</th></tr></thead><tbody>${room.scores.map((s) => `<tr><td>${esc(s.studentId)}</td><td>${esc(s.name)}</td>${s.questionScores.map(d=>`<td class="${d.answered?'score-number':'helper'}">${d.answered?d.score:'未作答'}</td>`).join("")}<td>${s.questionCount}</td><td>${s.answers}</td><td class="score-number">${s.score}</td></tr>`).join("") || `<tr><td colspan="${room.questions.length+5}">还没有学生加入课堂。</td></tr>`}</tbody></table></div>${room.questions.length>3?'<p class="helper">题目较多，可横向滚动查看全部得分。导出文件保留完整题目。</p>':''}`;
  } else {
    const questionHtml = q
      ? `<div class="question-nav"><span>问题档案</span><select id="question-select" aria-label="切换问题">${room.questions.map((x, i) => `<option value="${x.id}" ${x.id === q.id ? "selected" : ""}>${String(i + 1).padStart(2, "0")} · ${esc(x.text.slice(0, 45))}</option>`).join("")}</select></div><section class="question-card"><div class="question-top"><span class="eyebrow">QUESTION ${String(room.questions.indexOf(q) + 1).padStart(2, "0")}</span><span class="tag ${q.open ? "" : "warm"}">${q.open ? "正在收集回答" : "已停止收集"}<span data-countdown="${q.open ? q.deadline : 0}"></span></span></div><h2>${esc(q.text)}</h2><div class="question-bottom"><span>${q.visible ? "◉ 回答已公开" : "◌ 回答暂未公开"} · ${room.anonymous ? "匿名展示" : "实名展示"}</span>${teacher && !room.closed ? `<div class="actions"><button data-action="visibility">${q.visible ? "隐藏回答" : "公开回答"}</button>${q === room.questions.at(-1) ? `<button data-action="question-open">${q.open ? "结束作答" : "重新开放"}</button>` : ""}</div>` : ""}</div></section>`
      : `<div class="empty"><b>?</b>${teacher ? "准备好第一个问题，就可以开始这堂课。" : "已加入课堂，等待教师发布第一个问题。"}</div>`;
    const answerForm =
      !teacher && q
        ? `<form id="answer-form" class="answer-form"><label class="field" for="answer-text">${answered ? "我的回答已提交" : "写下你的思考"}</label>${answered ? `<p style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(answered.text)}</p><span class="tag">已记录${answered.score ? " · " + answered.score + " 分" : ""}</span>` : `<textarea id="answer-text" data-draft="answer-${q.id}" name="text" maxlength="2000" required placeholder="试着说明你的观点，也给出理由……" ${!q.open || room.closed ? "disabled" : ""}>${esc(drafts["answer-" + q.id] || "")}</textarea><div class="actions"><small>${q.open ? "每题可提交一次，请确认后提交。" : "本题已结束，无法提交。"}</small><button class="primary" ${!q.open || room.closed ? "disabled" : ""}>提交回答 ↗</button></div>`}</form>`
        : "";
    const answerSection = q
      ? `<div class="section-heading"><h2>回答墙 <small>${count} 份思考</small></h2><div class="actions">${teacher ? `<label class="inline-label"><input id="select-all" type="checkbox" ${answers.length && answers.every((a) => selection.has(a.id)) ? "checked" : ""}>全选</label><button data-action="batch-score" style="padding:5px 9px">批量评分 (${answers.filter((a) => selection.has(a.id)).length})</button>` : ""}<input id="answer-search" type="search" aria-label="搜索回答" placeholder="搜索回答内容" value="${esc(search)}"></div></div>${wallControls()}<div id="answer-list">${answerWall(answers, teacher, q)}</div>`
      : "";
    content = `<div class="work-grid"><div>${questionHtml}${answerForm}${answerSection}</div><div>${teacher ? `<section class="panel"><div class="panel-title"><h2>课堂设置</h2><span class="eyebrow">CONTROLS</span></div><div class="panel-body"><div class="switch-row"><div>匿名展示<small>加分仍记入真实学生名下</small></div><button role="switch" aria-checked="${room.anonymous}" aria-label="匿名展示" class="switch ${room.anonymous ? "on" : ""}" data-action="anonymous" ${room.closed ? "disabled" : ""}></button></div><div class="switch-row"><div>开放讨论<small>${room.discussion ? "讨论进行中" : "由教师选择讨论时机"}<span data-countdown="${room.discussion ? room.discussionDeadline : 0}"></span></small></div><button role="switch" aria-checked="${room.discussion}" aria-label="开放讨论" class="switch ${room.discussion ? "on" : ""}" data-action="discussion" ${room.closed ? "disabled" : ""}></button></div></div></section>` : `<section class="panel"><div class="panel-title"><h2>课堂约定</h2><span class="tag">${room.anonymous ? "匿名" : "实名"}</span></div><div class="panel-body helper">先独立作答，再倾听其他观点。教师公开回答后，你可以在回答墙看到同学们的想法。</div></section>`}<section class="panel"><div class="panel-title"><h2>讨论区</h2><span class="tag ${room.discussion ? "" : "warm"}">${room.discussion ? "开放中" : "暂未开放"}</span></div><div class="discussion-log" id="discussion-log">${room.chats.map((c) => `<article class="chat"><div class="chat-meta"><span>${esc(c.name)}</span><time>${time(c.time)}</time></div><p>${esc(c.text)}</p></article>`).join("") || '<p class="helper">讨论从一个想法开始。<br>开放后，可以在这里交流。</p>'}</div><form id="chat-form" class="chat-form"><input id="chat-text" data-draft="chat" name="text" aria-label="讨论内容" maxlength="500" value="${esc(drafts.chat || "")}" placeholder="${room.discussion ? "分享一个想法……" : "等待教师开放讨论"}" required ${!room.discussion || room.closed ? "disabled" : ""}><button aria-label="发送讨论" class="primary" ${!room.discussion || room.closed ? "disabled" : ""}>↑</button></form></section><div class="notice">围绕问题，友善交流。当前课堂接口尚未接入 AI 审核，待后端与 AI 服务联调。</div>${teacher && !room.closed ? '<button class="quiet danger" data-action="close-room" style="margin-top:15px">结束本节课堂</button>' : ""}</div></div>`;
  }
  $("#app").innerHTML =
    heading +
    (room.closed
      ? '<div class="banner">本节课堂已结束。回答记录保留，教师仍可评分和导出。</div>'
      : "") +
    stats +
    content;
  for (const el of document.querySelectorAll("[data-draft]"))
    if (drafts[el.dataset.draft] != null) el.value = drafts[el.dataset.draft];
  if (focused) {
    const el = document.getElementById(focused);
    if (el) {
      el.focus({ preventScroll: true });
      if (start != null && el.setSelectionRange && ["text", "search", "textarea"].includes(el.type))
        el.setSelectionRange(start, end);
    }
  }
  const log = $("#discussion-log");
  if (log) log.scrollTop = atBottom ? log.scrollHeight : scroll;
  tick();
}
function answerCards(answers, teacher, q) {
  const visible = answers.filter((a) => a.text.toLowerCase().includes(search.toLowerCase()));
  if (!visible.length)
    return `<div class="empty"><b>∴</b>${search ? "没有匹配的回答" : !teacher && !q.visible ? "其他回答尚未公开，请先独立思考。" : "这里，等待第一份思考。"}</div>`;
  return visible
    .map(
      (a) =>
        `<article class="answer ${selection.has(a.id) ? "selected" : ""}"><div class="answer-head">${teacher ? `<input type="checkbox" data-select="${a.id}" aria-label="选择 ${esc(a.name)} 的回答" ${selection.has(a.id) ? "checked" : ""}>` : '<span class="avatar">答</span>'}<strong>${esc(a.name)}${a.mine ? " · 我" : ""}</strong><time>${time(a.time)}</time></div><p>${esc(expandedAnswers.has(a.id) ? a.text : a.text.slice(0,180))}${!expandedAnswers.has(a.id) && a.text.length>180 ? "…" : ""}</p>${a.text.length>180 ? `<button class="answer-expand" data-expand-answer="${a.id}" aria-expanded="${expandedAnswers.has(a.id)}">${expandedAnswers.has(a.id)?"收起回答":"展开全文"}</button>` : ""}<div class="answer-foot"><span>${a.score ? '<span class="tag">＋' + a.score + " 分</span>" : "尚未加分"}</span>${teacher ? `<button data-action="score" data-id="${a.id}">评分 ↗</button>` : ""}</div></article>`,
    )
    .join("");
}
function tick() {
  document.querySelectorAll("[data-countdown]").forEach((el) => {
    const deadline = Number(el.dataset.countdown);
    const left = Math.max(0, Math.ceil((deadline - Date.now() - offset) / 1000));
    el.textContent = deadline
      ? ` · ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`
      : "";
  });
}
async function refresh(force = false) {
  if (!credential || refreshing) return;
  refreshing = true;
  const requestEpoch = epoch;
  try {
    const data = await api("/" + credential.code);
    if (requestEpoch !== epoch) return;
    connection(true);
    offset = data.serverTime - Date.now();
    const signature = JSON.stringify({ ...data, serverTime: 0 });
    const latest = data.questions.at(-1)?.id;
    if (room && latest !== room.questions.at(-1)?.id) {
      selectedQuestion = latest;
      selection.clear();
      search = "";
    }
    room = data;
    const saved = { ...credential, title: data.title };
    history = [saved, ...history.filter((c) => c.code !== saved.code)].slice(0, 8);
    localStorage.setItem("classroom-history", JSON.stringify(history));
    if (force || signature !== lastSignature) {
      lastSignature = signature;
      render();
    }
  } catch (e) {
    if (requestEpoch !== epoch) return;
    connection(false);
    if (force) throw e;
  } finally {
    refreshing = false;
  }
}
async function enter(c) {
  epoch++;
  credential = c;
  entryRole = c.teacher ? "teacher" : "student";
  sessionStorage.setItem("classroom", JSON.stringify(c));
  room = null;
  selectedQuestion = "";
  view = "class";
  selection.clear();
  lastSignature = "";
  await refresh(true);
}
async function change(path, method, body) {
  if (busy) return;
  busy = true;
  try {
    await api("/" + credential.code + path, method, body);
    await refresh(true);
  } catch (e) {
    toast(e.message);
  } finally {
    busy = false;
  }
}
function settings(patch) {
  return {
    anonymous: room.anonymous,
    discussion: room.discussion,
    seconds: room.discussionDeadline
      ? Math.max(1, Math.ceil((room.discussionDeadline - Date.now() - offset) / 1000))
      : 0,
    closed: room.closed,
    ...patch,
  };
}
function scoreDialog(ids) {
  if (!ids.length) {
    toast("请先选择要评分的回答");
    return;
  }
  openDialog(
    "为 " + ids.length + " 条回答评分",
    field("每条回答的分值", "points", "0–100", "number", 'min="0" max="100" step="1" value="1"') +
      '<p class="helper">设置该回答的最终分值，可重复调整；0 分表示取消加分。匿名回答也会计入真实学生名下。</p>',
    async (f) => {
      await api("/" + credential.code + "/scores", "PUT", { ids, points: Number(f.get("points")) });
      selection.clear();
      await refresh(true);
      toast("评分已保存");
    },
    "保存评分",
  );
}
document.addEventListener("click", async (e) => {
  const button = e.target.closest("[data-action]");
  if (!button || busy) return;
  const action = button.dataset.action,
    q = current();
  if (action === "resume") {
    try {
      await enter(history.find((c) => c.code === button.dataset.code));
    } catch (err) {
      toast(err.message);
    }
    return;
  }
  if (action === "switch-role") { entryRole = entryRole === "teacher" ? "student" : "teacher"; welcome(); return; }
  if (action === "create" && entryRole === "teacher" && !room)
    openDialog(
      "发起一堂课",
      field("课程名称", "title", "例如：软件工程 · 需求分析", "text", 'maxlength="80"') +
        field("教师显示姓名", "name", "你的姓名", "text", 'maxlength="30"') +
        field("教师账号", "username", "admin", "text", 'autocomplete="username"') +
        field("教师密码", "password", "", "password", 'autocomplete="current-password"') +
        '<p class="helper">使用 Java 后端配置的教师账号。创建后会自动生成六位房号。</p>',
      async (f) => {
        const basic = btoa(
          unescape(encodeURIComponent(f.get("username") + ":" + f.get("password"))),
        );
        const c = await api(
          "",
          "POST",
          { title: f.get("title"), name: f.get("name") },
          { Authorization: "Basic " + basic },
        );
        await enter(c);
        toast("课堂已创建，邀请同学加入吧");
      },
      "创建课堂",
    );
  if (action === "join") {
    const params = new URLSearchParams(location.search);
    if (params.has("invite") && !joinPass) {
      try { joinPass = await api("/" + params.get("room") + "/invitation/claim", "POST", {token:params.get("invite")}); }
      catch (err) { toast(err.message); return; }
    }
    openDialog(
      "加入课堂",
      field(
        "六位房号",
        "code",
        "输入教师提供的房号",
        "text",
        'inputmode="numeric" pattern="[0-9]{6}" maxlength="6" value="' +
          esc(
            new URLSearchParams(location.search).get("room")?.replace(/\D/g, "").slice(0, 6) || "",
          ) +
          '"',
      ) +
        field("姓名", "name", "用于教师加分统计", "text", 'maxlength="30"') +
        field("学号", "studentId", "请输入真实学号", "text", 'maxlength="40"') +
        '<p class="helper">此浏览器会记住课堂身份，可从“最近的课堂”恢复。默认实名显示姓名与学号，教师可开启匿名展示。</p>',
      async (f) => {
        const c = await api("/" + f.get("code") + "/join", "POST", {
          name: f.get("name"),
          studentId: f.get("studentId"),
          ...(joinPass ? {pass:joinPass.pass} : {}),
        });
        await enter(c);
        toast("已加入课堂");
      },
      "进入课堂",
    );
    if (joinPass) { $('[name="code"]').readOnly = true; $("#dialog-body").insertAdjacentHTML("beforeend", '<p class="helper">扫码已验证，请在 5 分钟内完成填写。</p>'); }
  }
  if (action === "publish")
    openDialog(
      "发布新问题",
      '<label class="field">问题内容<textarea name="text" required maxlength="2000" placeholder="你想和同学们探讨什么？"></textarea></label><label class="field">作答时长<select name="seconds"><option value="0">不限时，由教师结束</option><option value="60">1 分钟</option><option value="180">3 分钟</option><option value="300">5 分钟</option><option value="600">10 分钟</option></select></label><p class="helper">发布新问题会结束上一题作答。回答默认隐藏，由你决定何时公开。</p>',
      async (f) => {
        await api("/" + credential.code + "/questions", "POST", {
          text: f.get("text"),
          seconds: Number(f.get("seconds")),
        });
        await refresh(true);
      },
      "发布问题",
    );
  if (action === "invite") {
    if (!room.me.teacher) { toast("请向教师获取邀请二维码"); return; }
    const link = new URL(location.href);
    let inviteHelp = "同学可扫码或打开邀请链接加入课堂。";
    if (["localhost", "127.0.0.1", "[::1]"].includes(link.hostname)) {
      inviteHelp = "未能识别可分享地址，请检查电脑网络与前端监听设置。当前链接仅限本机使用。";
      try {
        const response = await fetch("/api/invitation-address", { cache: "no-store" });
        if (response.ok) {
          const config = await response.json();
          if (config.address) {
            link.hostname = config.address;
            link.port = String(config.port);
            inviteHelp = "已自动使用电脑的局域网地址。请让同学连接同一 Wi-Fi；网络和防火墙需允许设备互访。";
          }
        }
      } catch { /* Retain the local-only explanation when detection fails. */ }
    }
    link.hash = "";
    link.search = "?room=" + room.code;
    let invitation;
    try { invitation = await api("/" + room.code + "/invitation", "POST"); }
    catch (err) { toast(err.message); return; }
    link.searchParams.set("invite", invitation.token);
    openDialog(
      "邀请同学加入",
      `<p class="helper">让同学在同一课堂网址输入房号</p><div class="join-code">${room.code}</div><div id="invite-qr" aria-label="扫码加入课堂" style="padding:12px;background:white;width:248px;max-width:100%;margin:0 auto 16px"></div><div class="qr-countdown" id="qr-countdown" role="status"></div><label class="field">邀请链接<input readonly id="invite-link" value="${esc(link.href)}"></label><p class="helper">${esc(inviteHelp)}</p>`,
      async () => {
        try {
          await navigator.clipboard.writeText(link.href);
          toast("邀请链接已复制");
        } catch {
          $("#invite-link").select();
          throw new Error("无法自动复制，请手动复制上方链接");
        }
      },
      "复制邀请链接",
    );
    let deadline = Date.now() + invitation.expiresAt - invitation.serverTime;
    let renewing = false;
    const draw = () => {
      $("#invite-qr").replaceChildren();
      new QRCode($("#invite-qr"), {text:link.href,width:224,height:224,colorDark:"#203530",correctLevel:QRCode.CorrectLevel.M});
      $("#invite-link").value = link.href;
    };
    draw();
    const update = async () => {
      if (!$("#dialog").open || !$("#invite-qr")) { clearInterval(inviteTimer); return; }
      const left = Math.max(0,Math.ceil((deadline-Date.now())/1000));
      $("#qr-countdown").textContent = left ? `二维码还剩 ${left} 秒 · 到期自动更新` : "正在更新二维码……";
      if (!left && !renewing) {
        renewing = true;
        $("#invite-qr").replaceChildren(); $("#dialog-submit").disabled = true;
        try {
          const next = await api("/" + room.code + "/invitation", "POST");
          if (!$("#dialog").open || !$("#invite-qr")) return;
          link.searchParams.set("invite",next.token);
          deadline = Date.now()+next.expiresAt-next.serverTime;
          draw(); $("#dialog-submit").disabled = false;
        } catch (err) { if ($("#qr-countdown")) $("#qr-countdown").textContent = "更新失败，正在重试：" + err.message; }
        finally { renewing = false; }
      }
    };
    clearInterval(inviteTimer); update(); inviteTimer = setInterval(update,1000);
  }
  if (action === "anonymous")
    await change("/settings", "PUT", settings({ anonymous: !room.anonymous }));
  if (action === "discussion") {
    if (room.discussion) await change("/settings", "PUT", settings({ discussion: false }));
    else
      openDialog(
        "开放课堂讨论",
        '<label class="field">讨论时长（分钟，0 为不限时）<input name="minutes" type="number" min="0" max="120" step="1" value="5" required></label><p class="helper">到时后自动停止接收讨论消息，已有消息保留。</p>',
        async (f) => {
          await api(
            "/" + credential.code + "/settings",
            "PUT",
            settings({ discussion: true, seconds: Number(f.get("minutes")) * 60 }),
          );
          await refresh(true);
        },
        "开始讨论",
      );
  }
  if (action === "visibility")
    await change("/questions/" + q.id, "PUT", { open: q.open, visible: !q.visible });
  if (action === "question-open")
    await change("/questions/" + q.id, "PUT", { open: !q.open, visible: q.visible });
  if (action === "score") scoreDialog([button.dataset.id]);
  if (action === "batch-score")
    scoreDialog(
      room.answers.filter((a) => a.questionId === q.id && selection.has(a.id)).map((a) => a.id),
    );
  if (action === "close-room")
    openDialog(
      "结束本节课堂？",
      "<p>结束后停止收集回答和讨论，学生不能再加入。回答和加分记录会保留，仍可调整评分及导出。</p>",
      async () => {
        await api("/" + credential.code + "/settings", "PUT", settings({ closed: true }));
        await refresh(true);
      },
      "结束课堂",
    );
  if (action === "export") {
    try {
      const res = await api("/" + credential.code + "/scores.csv", "GET", undefined, {}, true);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = "课堂加分-" + room.code + ".csv";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast("加分表已导出");
    } catch (err) {
      toast(err.message);
    }
  }
});
$("#nav").onclick = (e) => {
  const b = e.target.closest("[data-view]");
  if (!b) return;
  if (!room) {
    toast("请先创建或加入课堂");
    return;
  }
  view = b.dataset.view;
  render();
};
$("#leave").onclick = () =>
  openDialog(
    "退出当前课堂？",
    "<p>退出后回到大厅，课堂仍会继续。可在此浏览器的“最近的课堂”中恢复身份。请勿与其他人共用保存了教师身份的浏览器。</p>",
    async () => {
      epoch++;
      credential = null;
      room = null;
      sessionStorage.removeItem("classroom");
      view = "class";
      connection(false);
      welcome();
    },
    "确认退出",
  );
document.addEventListener("change", (e) => {
  if (e.target.id === "question-select") {
    selectedQuestion = e.target.value;
    selection.clear();
    search = "";
    render();
  }
  if (e.target.dataset.select) {
    e.target.checked
      ? selection.add(e.target.dataset.select)
      : selection.delete(e.target.dataset.select);
    render();
  }
  if (e.target.id === "select-all") {
    room.answers
      .filter((a) => a.questionId === current()?.id)
      .forEach((a) => (e.target.checked ? selection.add(a.id) : selection.delete(a.id)));
    render();
  }
});
document.addEventListener("input", (e) => {
  if (e.target.dataset.draft) drafts[e.target.dataset.draft] = e.target.value;
  if (e.target.id === "answer-search") {
    search = e.target.value;
    const q = current();
    $("#answer-list").innerHTML = answerWall(
      room.answers.filter((a) => a.questionId === q?.id),
      room.me.teacher,
      q,
    );
  }
});
document.addEventListener("submit", async (e) => {
  if (!["answer-form", "chat-form"].includes(e.target.id)) return;
  e.preventDefault();
  if (busy) return;
  busy = true;
  const form = e.target,
    submit = form.querySelector("button");
  submit.disabled = true;
  try {
    const isAnswer = form.id === "answer-form",
      q = current();
    const text = new FormData(form).get("text");
    await api(
      "/" + credential.code + (isAnswer ? "/questions/" + q.id + "/answers" : "/chats"),
      "POST",
      { text },
    );
    drafts[isAnswer ? "answer-" + q.id : "chat"] = "";
    const el = form.querySelector("[data-draft]");
    if (el) el.value = "";
    await refresh(true);
    toast(isAnswer ? "回答已提交" : "讨论已发送");
  } catch (err) {
    toast(err.message);
  } finally {
    busy = false;
    if (submit.isConnected) submit.disabled = false;
  }
});
welcome();
if (credential) {
  $("#app").innerHTML = '<div class="loading">正在恢复课堂连接……</div>';
  refresh(true).catch((e) => {
    $("#app").innerHTML =
      `<div class="banner">${esc(e.message)}</div><button data-action="join">重新加入课堂</button>`;
    $("#leave").hidden = false;
  });
} else if (new URLSearchParams(location.search).has("room"))
  document.querySelector('[data-action="join"]').click();
timer = setInterval(() => refresh(), 2000);
setInterval(tick, 1000);

// Display preferences never change server-side visibility or identities.
document.addEventListener("click", e => {
  const mode = e.target.closest("[data-wall-mode]");
  if (mode) { wallMode=mode.dataset.wallMode; localStorage.setItem("classroom-wall-mode",wallMode); render(); }
  if (e.target.closest("[data-wall-pause]")) { wallPaused=!wallPaused; render(); }
  const expand=e.target.closest("[data-expand-answer]");
  if (expand) { const id=expand.dataset.expandAnswer; expandedAnswers.has(id)?expandedAnswers.delete(id):expandedAnswers.add(id); render(); }
  const detail=e.target.closest("[data-answer-detail]");
  if (detail) { const a=room?.answers.find(a=>a.id===detail.dataset.answerDetail); if(a) openDialog("回答全文",`<p class="helper">${esc(a.name)}</p><p style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(a.text)}</p>`,async()=>{},"关闭"); }
});
