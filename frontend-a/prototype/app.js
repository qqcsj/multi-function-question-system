const $ = (s) => document.querySelector(s),
  esc = (s) =>
    String(s).replace(
      /[&<>"']/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
    );
const S = {
  view: "home",
  room: "软件工程 · 第一次需求讨论",
  lectureRoom: "软件工程实践分享会",
  code: "260108",
  mode: "class",
  open: true,
  visible: true,
  discussion: true,
  anonymous: true,
  online: true,
  question: "你认为一个好的需求，应该具备哪些特点？",
  answers: [
    {
      id: 1,
      name: "同学 01",
      text: "需求需要可验证。例如“响应足够快”应该改为可测量的时间指标。",
      score: 0,
    },
    {
      id: 2,
      name: "同学 02",
      text: "我认为要先明确用户是谁，以及用户希望完成什么任务。",
      score: 0,
    },
    { id: 3, name: "同学 03", text: "避免歧义，让开发者与用户对同一句话有相同的理解。", score: 0 },
    { id: 4, name: "同学 04", text: "需求之间不应该相互冲突，同时要说明优先级。", score: 0 },
  ],
  myAnswer: null,
  chats: ["能不能用一个反例来说明“可验证”？", "我觉得还需要考虑需求变更。"],
  questions: [
    {
      id: 1,
      text: "如何区分真正的用户需求和用户提出的解决方案？",
      votes: 18,
      liked: false,
      answered: false,
    },
    {
      id: 2,
      text: "项目时间有限时，应该如何划分核心需求的优先级？",
      votes: 12,
      liked: false,
      answered: false,
    },
    {
      id: 3,
      text: "需求变更后，如何保证设计文档与代码保持一致？",
      votes: 8,
      liked: false,
      answered: true,
    },
  ],
  sort: "hot",
};
const titles = {
  home: "房间大厅",
  teacher: "课堂控制台",
  student: "学生课堂",
  lecture: "讲座提问",
  host: "主持人工作台",
  scores: "课堂加分",
  components: "基础组件",
};
let toastTimer;
function toast(t) {
  $("#toast").textContent = t;
  $("#toast").classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("#toast").classList.remove("show"), 3200);
}
function heading(title, sub, actions = "") {
  return `<div class="row heading"><div><div class="eyebrow">WENJIAN / ${S.view === "home" ? "WORKSPACE" : "INTERACTION"}</div><h1>${title}</h1><p class="muted">${sub}</p></div><div class="actions">${actions}</div></div>`;
}
function btn(t, act, cls = "", attrs = "") {
  return `<button class="${cls}" data-act="${act}" ${attrs}>${t}</button>`;
}
function modal(title, html, fn) {
  $("#modal-title").textContent = title;
  $("#modal-body").innerHTML = html;
  $("#modal-error").textContent = "";
  $("#modal-form").onsubmit = (e) => {
    e.preventDefault();
    const ok = fn(new FormData(e.target));
    if (ok !== false) $("#modal").close();
  };
  $("#modal").showModal();
}
$("#close-modal").onclick = $("#cancel-modal").onclick = () => $("#modal").close();
function home() {
  return (
    heading(
      "让每一个想法，都被看见。",
      "从一间课堂开始，连接提问、回答与讨论。",
      btn("输入房号加入", "join") + btn("＋ 创建房间", "create", "primary"),
    ) +
    `<section class="room-hero"><div><span class="tag">正在进行 · 模拟房间</span><h2 style="font-size:25px;margin-top:18px">${esc(S.room)}</h2><p class="muted">课堂问答与讨论分区，帮助教师掌握每个人的想法。</p>${btn("进入课堂控制台 →", "teacher", "primary")}</div><div><p class="muted">邀请同学加入</p><div class="room-code">${esc(S.code)}</div><p class="small muted">输入六位房号即可进入演示课堂</p></div></section><div class="grid">${[
      ["▦", "课堂模式", "发布问题、查看回答、讨论与课堂加分", "teacher"],
      ["☷", "讲座 / 会议", "让听众提问，用点赞聚焦大家关心的问题", "lecture"],
      ["◈", "小组讨论", "方案展示与投票，由前端 B 负责", "scope"],
    ]
      .map(
        ([icon, title, text, act]) =>
          `<section class="panel"><span class="room-icon">${icon}</span><h2>${title}</h2><p class="muted">${text}</p>${btn(act === "scope" ? "查看分工边界" : "打开模式 →", act)}</section>`,
      )
      .join(
        "",
      )}</div><div class="panel"><div class="row"><h2>你的前端 A 工作范围</h2><span class="tag blue">M1 课堂优先</span></div><div class="flow"><span>创建与加入</span><span>课堂问答</span><span>讲座提问</span><span>共用组件</span></div><p class="small muted" style="margin-top:18px">前端 B 负责公共路由布局、小组讨论、管理后台和移动端适配。本原型提供公共入口及响应式参考。</p></div>`
  );
}
function question(teacher) {
  return `<div class="question-bar"><section class="panel question"><div class="row"><span class="tag blue">当前问题 · Q01</span><span class="tag ${S.open ? "" : "gray"}">${S.open ? "回答开放中" : "已结束回答"}</span></div><h2>${esc(S.question)}</h2><div class="row wrap"><span class="muted small">${S.answers.length} 条模拟回答 · ${S.anonymous ? "对同学匿名" : "显示昵称"} · ${S.visible ? "回答已公开" : "回答暂未公开"}</span>${teacher ? `<div class="actions">${btn("发布新问题", "new-question")}${btn(S.open ? "结束回答" : "重新开放", "toggle-open", "primary")}</div>` : ""}</div></section></div>`;
}
function answerCards() {
  return S.answers
    .map(
      (a) =>
        `<article class="card"><div class="row"><span><span class="avatar">${a.id}</span> ${S.anonymous ? "匿名同学 " + String(a.id).padStart(2, "0") : esc(a.name)}</span><span class="tag ${a.score ? "" : "gray"}">${a.score ? "已加 " + a.score + " 分" : "待点评"}</span></div><p>${esc(a.text)}</p><div class="row"><span class="muted">回答 #${a.id}</span>${btn(a.score ? "已加分" : "＋ 加分", "score-" + a.id, "", a.score || !S.online ? "disabled" : "")}</div></article>`,
    )
    .join("");
}
function chat(teacher) {
  return `<section class="panel"><div class="row"><h2>讨论区</h2><span class="tag ${S.discussion ? "" : "gray"}">${S.discussion ? "已开放" : "已关闭"}</span></div><p class="small muted">讨论用于补充交流，正式回答请在答题区提交。</p>${S.chats
    .slice(-4)
    .map((t) => `<div class="discussion"><small>模拟同学</small><p>${esc(t)}</p></div>`)
    .join(
      "",
    )}<label for="chat">发送讨论内容</label><textarea id="chat" maxlength="200" placeholder="写下你的想法…" ${!S.discussion || !S.online ? "disabled" : ""}></textarea><div class="row" style="margin-top:12px"><span class="small muted">最多 200 字</span>${btn("发送", "send-chat", "primary", !S.discussion || !S.online ? "disabled" : "")}</div>${teacher ? `<div class="divider"></div>${btn(S.discussion ? "关闭讨论" : "开放讨论", "toggle-discussion")}` : ""}</section>`;
}
function teacher() {
  return (
    heading(
      esc(S.room),
      `房号 ${esc(S.code)} · 教师视角 · 模拟数据`,
      btn("查看学生视角", "student") + btn("课堂加分", "scores"),
    ) +
    question(true) +
    `<div class="two"><section><div class="row wrap screen-header"><h2>回答墙 <span class="muted">${S.answers.length}</span></h2><div class="actions">${btn(S.visible ? "隐藏学生端回答" : "公开学生端回答", "toggle-visible")}${btn("批量加分", "batch", "", !S.online ? "disabled" : "")}</div></div><div class="cards">${answerCards()}</div><div class="notice">匿名仅用于课堂展示。正式系统由后端按用户 ID 记录分数，教师授权查看成绩。</div></section><div>${chat(true)}<div class="panel"><h3>课堂设置</h3><label class="inline"><input type="checkbox" id="anonymous" ${S.anonymous ? "checked" : ""}> 对同学匿名展示</label><p class="muted small" style="margin-top:12px">教师控制回答公开时机。计时与开关由规则控制，无需 AI。</p></div></div></div>`
  );
}
function student() {
  return (
    heading(
      "一起思考，表达你的答案。",
      `${esc(S.room)} · 房号 ${esc(S.code)} · 学生视角`,
      btn(S.online ? "模拟断线" : "重新连接", "connection"),
    ) +
    (!S.online
      ? '<div class="notice" role="alert">连接已断开，草稿保留。重新连接后才能发送。</div>'
      : "") +
    question(false) +
    `<div class="two"><div><section class="panel"><h2>我的回答</h2><p class="small muted">${S.anonymous ? "对同学匿名展示。教师可通过成绩记录关联身份。" : "你的昵称将展示给同学。"}</p>${S.myAnswer ? `<div class="banner panel"><span class="tag">已提交</span><p style="margin-top:12px">${esc(S.myAnswer)}</p></div><p class="small muted">本题仅允许提交一次，重复提交已禁用。</p>` : `<label for="answer">回答内容</label><textarea id="answer" maxlength="500" placeholder="你可以从一个具体的例子开始…" ${!S.open ? "disabled" : ""}>${esc(S.draft || "")}</textarea><div class="row" style="margin-top:16px"><span class="small muted">1–500 字 · 提交前请检查内容</span>${btn("提交回答", "submit", "primary", !S.open || !S.online ? "disabled" : "")}</div>`}</section><section class="panel"><div class="row"><h2>同学的回答</h2><span class="tag gray">由教师控制公开</span></div>${S.visible ? S.answers.map((a) => `<div class="discussion"><small>${S.anonymous ? "匿名同学 " + a.id : esc(a.name)}</small><p>${esc(a.text)}</p></div>`).join("") : '<div class="empty">答案尚未公开<br>先独立思考，等待教师公开回答。</div>'}</section></div><div>${chat(false)}</div></div>`
  );
}
function lecture(host = false) {
  const sorted = [...S.questions].sort(
    S.sort === "hot" ? (a, b) => b.votes - a.votes || b.id - a.id : (a, b) => b.id - a.id,
  );
  return (
    heading(
      host ? "让重要的问题先被听见。" : "你关心的，也是大家想问的。",
      `${esc(S.lectureRoom)} · 房号 260208 · 模拟讲座`,
      host ? btn("听众视角", "lecture") : btn("＋ 我要提问", "ask", "primary"),
    ) +
    `<div class="two"><section><div class="row wrap screen-header"><div class="actions">${btn("热门优先", "hot", S.sort === "hot" ? "primary" : "")}${btn("最新发布", "new", S.sort === "new" ? "primary" : "")}</div><span class="small muted">${S.questions.length} 个问题</span></div>${sorted.map((q) => `<article class="panel queue">${btn("△<strong>" + q.votes + "</strong>", "vote-" + q.id, "vote", `aria-label="${q.liked ? "取消点赞" : "点赞"}问题 ${q.id}" aria-pressed="${q.liked}"`)}<div class="queue-content"><div class="row"><span class="small muted">匿名听众 · #${q.id}</span><span class="tag ${q.answered ? "" : "blue"}">${q.answered ? "已回答" : "待回答"}</span></div><h3 style="margin-top:14px">${esc(q.text)}</h3>${host ? btn(q.answered ? "恢复待回答" : "标记已回答", "answered-" + q.id) : '<span class="small muted">点击左侧按钮，支持你关心的问题</span>'}</div></article>`).join("")}</section><div><div class="panel"><span class="eyebrow">LIVE Q&A</span><h2 style="margin-top:14px">关于本场交流</h2><p class="muted">提问前可以先浏览问题列表。已有相似问题时，使用点赞表达关注。</p><div class="divider"></div><div class="row"><span>问题总数</span><strong>${S.questions.length}</strong></div><div class="row"><span>已回答</span><strong>${S.questions.filter((q) => q.answered).length}</strong></div><p class="small muted" style="margin-top:20px">同一用户对同一问题至多保留一个赞，可以取消。</p></div><div class="notice">${host ? "AI 合并仅列为候选功能。需要保留原问题并经主持人确认后发布。" : "请使用尊重他人的表达。正式系统需经后端内容校验后发布。当前原型未接入审核服务。"}</div>${!host ? btn("切换主持人视角", "host") : ""}</div></div>`
  );
}
function scores() {
  return (
    heading(
      "每一次参与，都有记录。",
      "课堂加分记录 · 教师专属视图 · 模拟数据",
      btn("导出加分表", "export", "primary"),
    ) +
    `<div class="grid"><div class="panel"><p class="muted">参与同学</p><div class="stat">${S.answers.length}</div></div><div class="panel"><p class="muted">已加分回答</p><div class="stat">${S.answers.filter((a) => a.score > 0).length}</div></div><div class="panel"><p class="muted">累计加分</p><div class="stat">${S.answers.reduce((s, a) => s + a.score, 0)}</div></div></div><section class="panel"><h2>本题评分记录</h2><p class="small muted">本页为课堂内评分，系统级管理后台由前端 B 负责。</p><table><thead><tr><th>模拟用户</th><th>回答编号</th><th>本题得分</th><th>状态</th></tr></thead><tbody>${S.answers.map((a) => `<tr><td>${esc(a.name)}</td><td>#${a.id}</td><td>${a.score}</td><td>${a.score ? "已记录" : "待评分"}</td></tr>`).join("")}</tbody></table><div class="notice">导出为本地模拟 CSV，不包含真实身份。正式导出由后端鉴权，并返回文件。</div></section>`
  );
}
function components() {
  return (
    heading("同一套组件，一致的体验。", "基础组件规范 · 前端 A 维护，前端 B 复用") +
    `<section class="panel"><h2>颜色与文字</h2><div class="legend">${[
      ["#3458DB", "主操作"],
      ["#172440", "正文"],
      ["#64748B", "辅助文字"],
      ["#167B62", "成功状态"],
      ["#BB3D40", "错误状态"],
    ]
      .map(
        ([c, t]) =>
          `<div><div class="swatch" style="background:${c}"></div><strong>${t}</strong><br><span class="small muted">${c}</span></div>`,
      )
      .join(
        "",
      )}</div><div class="divider"></div><h1>页面标题 28–32 px</h1><h2>区域标题 18–24 px</h2><p>正文 14–16 px，行高 1.6；间距采用 8 px 倍数。</p></section><section class="panel"><h2>操作与反馈</h2><div class="actions">${btn("主要操作", "sample", "primary")}${btn("次要操作", "sample")}${btn("不可操作", "sample", "", "disabled")}<span class="tag">已提交</span><span class="tag gray">未公开</span></div><div class="notice">断线时显示说明，保留输入，禁止发送，提供重连入口。</div><p class="error-line">错误示例：房号必须是 6 位数字，请重新输入。</p></section><section class="panel"><h2>组件职责</h2><div class="flow"><span>RoomCard</span><span>QuestionPanel</span><span>AnswerCard</span><span>DiscussionPanel</span><span>VoteButton</span><span>ConfirmDialog</span><span>ConnectionBanner</span><span>EmptyState</span></div></section>`
  );
}
function render() {
  if (S.view === "student" && $("#answer")) S.draft = $("#answer").value;
  $("#breadcrumb").textContent = "工作空间 / " + titles[S.view];
  document
    .querySelectorAll("[data-view]")
    .forEach((b) => b.classList.toggle("active", b.dataset.view === S.view));
  $("#app").innerHTML = {
    home,
    teacher,
    student,
    lecture: () => lecture(false),
    host: () => lecture(true),
    scores,
    components,
  }[S.view]();
  const anon = $("#anonymous");
  if (anon)
    anon.onchange = () => {
      S.anonymous = anon.checked;
      render();
    };
}
function go(v) {
  S.view = v;
  location.hash = v;
  render();
  window.scrollTo(0, 0);
}
function score(ids) {
  modal(
    "确认课堂加分",
    `<p>将为 ${ids.length} 条尚未评分的回答加分。</p><p id="score-total" class="notice">总增分：${ids.length * 2} 分</p><label for="points">每条回答分值</label><input id="points" name="points" type="number" min="1" max="10" value="2" required><p class="small muted" style="margin-top:12px">同一回答只记一次分。本原型不支持追加评分。</p>`,
    (f) => {
      let n = Number(f.get("points"));
      if (!Number.isInteger(n) || n < 1 || n > 10) {
        $("#modal-error").textContent = "请输入 1–10 的整数。";
        return false;
      }
      S.answers.filter((a) => ids.includes(a.id) && !a.score).forEach((a) => (a.score = n));
      render();
      toast("加分成功，已更新模拟成绩表");
    },
  );
  $("#points").oninput = () => {
    $("#score-total").textContent = "总增分：" + ids.length * Number($("#points").value) + " 分";
  };
}
document.addEventListener("click", (e) => {
  const nav = e.target.closest("[data-view]");
  if (nav) {
    go(nav.dataset.view);
    return;
  }
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const a = b.dataset.act;
  if (titles[a]) {
    go(a);
    return;
  }
  if (a === "join") {
    modal(
      "加入互动房间",
      `<label for="roomcode">六位房号</label><input id="roomcode" name="roomcode" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="例如 260108" required><p class="small muted" style="margin-top:12px">当前可演示房号：${esc(S.code)}（课堂）、260208（讲座）</p>`,
      (f) => {
        const c = f.get("roomcode");
        if (c !== S.code && c !== "260208") {
          $("#modal-error").textContent = "房间不存在或已结束，请核对房号。";
          return false;
        }
        go(c === "260208" ? "lecture" : "student");
        toast("加入成功");
      },
    );
    return;
  }
  if (a === "create") {
    modal(
      "创建互动房间",
      '<label for="name">房间名称</label><input id="name" name="name" maxlength="40" required placeholder="例如 软件工程讨论课"><label for="mode">互动模式</label><select id="mode" name="mode"><option value="class">课堂模式</option><option value="lecture">讲座 / 会议</option></select>',
      (f) => {
        const n = f.get("name").trim();
        if (!n) {
          $("#modal-error").textContent = "请输入房间名称";
          return false;
        }
        S.mode = f.get("mode");
        if (S.mode === "class") {
          S.room = n;
          S.code = "260109";
        } else {
          S.lectureRoom = n;
        }
        go(S.mode === "class" ? "teacher" : "host");
        toast("演示房间已创建");
      },
    );
    return;
  }
  if (a === "new-question") {
    modal(
      "发布新问题",
      '<p class="notice">发布新问题会重置本题的模拟回答与评分。</p><label for="question">问题内容</label><textarea id="question" name="question" maxlength="500" required></textarea>',
      (f) => {
        const q = f.get("question").trim();
        if (!q) {
          $("#modal-error").textContent = "问题不能为空";
          return false;
        }
        S.question = q;
        S.answers = [];
        S.myAnswer = null;
        S.draft = "";
        S.open = true;
        render();
        toast("新问题已发布");
      },
    );
    return;
  }
  if (a === "toggle-open") {
    S.open = !S.open;
    render();
    toast(S.open ? "回答已开放" : "已结束本题回答");
    return;
  }
  if (a === "toggle-visible") {
    S.visible = !S.visible;
    render();
    toast(S.visible ? "学生现在可以查看回答" : "学生端回答已隐藏");
    return;
  }
  if (a === "toggle-discussion") {
    S.discussion = !S.discussion;
    render();
    return;
  }
  if (a === "submit") {
    const t = $("#answer").value.trim();
    if (!t) {
      toast("请先填写回答内容");
      return;
    }
    if (!S.open || !S.online || S.myAnswer) return;
    S.myAnswer = t;
    S.answers.push({
      id: Math.max(0, ...S.answers.map((x) => x.id)) + 1,
      name: "演示学生",
      text: t,
      score: 0,
    });
    render();
    toast("提交成功");
    return;
  }
  if (a === "send-chat") {
    const t = $("#chat").value.trim();
    if (!t) {
      toast("请先输入讨论内容");
      return;
    }
    if (!S.discussion || !S.online) return;
    S.chats.push(t);
    render();
    toast("已发送模拟讨论");
    return;
  }
  if (a === "connection") {
    if ($("#answer")) S.draft = $("#answer").value;
    S.online = !S.online;
    render();
    return;
  }
  if (a.startsWith("score-")) {
    score([Number(a.split("-")[1])]);
    return;
  }
  if (a === "batch") {
    const ids = S.answers.filter((x) => !x.score).map((x) => x.id);
    if (!ids.length) {
      toast("没有待评分的回答");
      return;
    }
    score(ids);
    return;
  }
  if (a === "hot" || a === "new") {
    S.sort = a;
    render();
    return;
  }
  if (a.startsWith("vote-")) {
    const q = S.questions.find((x) => x.id === Number(a.split("-")[1]));
    q.votes += q.liked ? -1 : 1;
    q.liked = !q.liked;
    render();
    return;
  }
  if (a.startsWith("answered-")) {
    const q = S.questions.find((x) => x.id === Number(a.split("-")[1]));
    q.answered = !q.answered;
    render();
    return;
  }
  if (a === "ask") {
    modal(
      "向讲者提问",
      '<label for="ask">你的问题</label><textarea id="ask" name="ask" maxlength="300" placeholder="一次聚焦一个问题，最多 300 字" required></textarea><p class="small muted">本地模拟提交。内容审核将在后端联调后接入。</p>',
      (f) => {
        const t = f.get("ask").trim();
        if (!t) {
          $("#modal-error").textContent = "问题不能为空";
          return false;
        }
        S.questions.push({
          id: Math.max(...S.questions.map((x) => x.id)) + 1,
          text: t,
          votes: 0,
          liked: false,
          answered: false,
        });
        S.sort = "new";
        render();
        toast("问题已加入列表");
      },
    );
    return;
  }
  if (a === "export") {
    const data =
      "\ufeff模拟用户,回答编号,本题加分\r\n" +
      S.answers.map((x) => [x.name, x.id, x.score].join(",")).join("\r\n");
    const u = URL.createObjectURL(new Blob([data], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = u;
    link.download = "课堂加分_模拟数据.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
    toast("模拟加分表已导出");
    return;
  }
  if (a === "scope") {
    toast("小组讨论与系统管理后台由前端 B 负责");
    return;
  }
  toast("基础组件交互反馈示例");
});
window.addEventListener("hashchange", () => {
  const v = location.hash.slice(1);
  if (titles[v]) {
    S.view = v;
    render();
  }
});
const initial = location.hash.slice(1);
if (titles[initial]) S.view = initial;
render();
