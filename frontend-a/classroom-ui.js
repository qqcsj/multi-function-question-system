/* Vue 3 components shared by the teaching and lecture workspaces. */
const ClassroomUI = {
  Button: { template: '<button type="button"><slot/></button>' },
  Input: { inheritAttrs:false, props:['label'], template:'<label class="field">{{label}}<input v-bind="$attrs"></label>' },
  Card: { props:['title'], template:'<section class="panel"><div v-if="title" class="panel-title"><h2>{{title}}</h2></div><div class="panel-body"><slot/></div></section>' },
  Tabs: { props:['items','modelValue'], emits:['update:modelValue'], template:'<div class="wall-tabs" role="group"><button v-for="item in items" type="button" :aria-pressed="modelValue===item" @click="$emit(\'update:modelValue\',item)">{{item}}</button></div>' },
  Modal: { props:['title'], emits:['close'], mounted(){this.$refs.dialog.showModal()}, template:'<dialog ref="dialog" @cancel.prevent="$emit(\'close\')"><h2>{{title}}</h2><slot/><button @click="$emit(\'close\')">关闭</button></dialog>' },
  Toast: { props:['message'], template:'<div role="status" aria-live="polite">{{message}}</div>' },
};
const WorkspaceHome = {
  props: ['state', 'modes', 'rooms'],
  emits: ['restore'],
  data: () => ({ inviteCode: new URLSearchParams(location.search).get('room') || '' }),
  template: `<section class="workspace-home">
    <h1>{{state.role==='STUDENT' ? '加入课堂' : '开始一堂课'}}</h1>
    <div class="home-columns" :class="{'student-home':state.role==='STUDENT'}">
      <section class="panel" v-if="state.role!=='STUDENT'"><div class="panel-body">
        <form data-form="create" class="create-form">
          <ui-input label="课堂名称" name="name" placeholder="例如：软件工程 第 8 周 需求分析" maxlength="64" required/>
          <fieldset><legend>模式</legend><div class="mode-options">
            <label v-for="(mode,code) in modes" :key="code">
              <input type="radio" name="modeCode" :value="code" :checked="Number(code)===0">
              <strong>{{mode.label}}</strong><small>{{mode.hint}}</small>
            </label>
          </div></fieldset>
          <fieldset><legend>选项</legend><div class="checks">
            <label><input type="checkbox" name="visible" checked>公开回答</label>
            <label><input type="checkbox" name="discussion" checked>开放讨论</label>
            <label><input type="checkbox" name="anonymous">匿名展示</label>
          </div></fieldset>
          <ui-input label="课程班 ID（选填）" name="courseId" placeholder="同一课程的不同课堂可共用" pattern="[A-Za-z0-9_\\-]{1,64}"/>
          <button class="primary">创建并进入课堂</button>
        </form>
      </div></section>
      <div class="home-side">
        <section class="panel" id="join-room"><div class="panel-body">
          <form data-form="join" class="create-form">
            <ui-input label="加入课堂" name="code" :value="/^[0-9]{6}$/.test(inviteCode) ? inviteCode : ''" inputmode="numeric" pattern="[0-9]{6}" placeholder="输入六位房号" maxlength="6" required/>
            <button class="primary">加入房间</button>
          </form>
        </div></section>
        <ui-card v-if="rooms.length" title="最近的课堂">
          <div class="history-row" v-for="room in rooms" :key="room.id">
            <div><strong>{{room.name}}</strong><small>{{modes[room.modeCode]?.label}}</small></div>
            <ui-button @click="$emit('restore',room)">打开课堂</ui-button>
          </div>
        </ui-card>
      </div>
    </div>
  </section>`
};
const AnswerWall = {
  props:['items','scores','teacher','mine','anonymous'], emits:['score'],
  data:()=>({mode:localStorage.getItem('wenjian.wall')==='弹幕'?'弹幕':'板书',paused:false,hovered:false,speed:3,opacity:85,fontSize:22,color:'#f3efe2',placement:'scroll',page:0,ticks:0,clock:null,search:'',colors:['#f3efe2','#019899','#e74335','#ef8b24','#b28900','#53a637','#4865b7','#a73c88','#222222','#ffffff']}),
  methods: {
    author(answer) { return this.anonymous ? '匿名' : answer.displayName || '同学'; }
  },
  computed:{
    visible(){return this.items.filter(a=>a.content.includes(this.search.trim()))},
    displayed(){return this.placement==='scroll'?this.visible:this.visible.slice((this.page%Math.max(1,Math.ceil(this.visible.length/3)))*3,(this.page%Math.max(1,Math.ceil(this.visible.length/3)))*3+3)}
  },
  mounted(){this.clock=setInterval(()=>{
    if(this.mode!=='弹幕'||this.placement==='scroll'||this.paused||this.hovered)return;
    if(++this.ticks>=Math.ceil((18-this.speed*2)/2)){this.page++;this.ticks=0}
  },1000)},
  beforeUnmount(){clearInterval(this.clock)},
  watch:{mode(v){localStorage.setItem('wenjian.wall',v)}},
  template:`<section class="wall" :class="{'teacher-wall':teacher, 'danmaku-wall':teacher && mode==='弹幕'}">
    <div class="section-heading">
      <h2 v-if="!teacher">同学的回答 <small>{{items.length}} 条</small></h2>
      <input type="search" v-model="search" placeholder="搜索回答" aria-label="搜索回答">
      <ui-tabs v-if="teacher" :items="['板书','弹幕']" v-model="mode"/>
    </div>
    <template v-if="teacher && mode==='弹幕'"><div class="wall-tools">
      <ui-button @click="paused=!paused">{{paused?'继续播放':'暂停弹幕'}}</ui-button>
      <label>速度<input type="range" min="1" max="5" aria-label="速度" v-model.number="speed"></label>
      <label>透明度<input type="range" min="0" max="100" aria-label="透明度" v-model.number="opacity"><output>{{opacity}}%</output></label>
      <label>字号<input type="range" min="14" max="36" aria-label="字号" v-model.number="fontSize"><output>{{fontSize}}px</output></label>
      <div class="danmaku-modes" role="group" aria-label="弹幕模式"><button v-for="item in [{id:'scroll',label:'滚动'},{id:'top',label:'顶部'},{id:'bottom',label:'底部'}]" type="button" :aria-pressed="placement===item.id" @click="placement=item.id;page=0;ticks=0">{{item.label}}</button></div>
      <div class="danmaku-colors" role="group" aria-label="弹幕文字颜色"><label>颜色<input type="color" v-model="color" aria-label="自定义弹幕颜色"></label><button v-for="swatch in colors" type="button" class="color-swatch" :style="{backgroundColor:swatch}" :aria-label="'颜色 '+swatch" :aria-pressed="color===swatch" @click="color=swatch"></button></div>
    </div>
    <div class="wall-stream" :class="[placement,{paused}]" @mouseenter="hovered=true" @mouseleave="hovered=false" :style="{'--duration':(18-speed*2)+'s','--text-opacity':opacity/100,'--text-size':fontSize+'px','--text-color':color}"><span v-for="(a,i) in displayed" :key="placement+'-'+a.id" :style="placement==='scroll'?{top:((i%4)*23+2)+'%',animationDelay:-(i*2.2)+'s'}:{}">{{author(a)}} · {{a.content}}</span></div></template>
    <div class="answers-grid">
      <article class="answer" v-for="a in visible" :key="a.id"
        :class="{'latest-answer':teacher && a.id===items.at(-1)?.id}">
        <p>{{a.content}}</p>
        <div class="answer-byline"><strong>{{author(a)}}{{mine.has(String(a.id))?' · 我':''}}</strong>
          <span v-if="scores[a.id]" class="chalk-score">+{{scores[a.id]}}</span>
          <div v-else-if="teacher" class="answer-points" role="group" :aria-label="'为 '+author(a)+' 的回答加分'">
            <ui-button v-for="points in [1,2,3,5]" :key="points" @click="$emit('score',a,points)">+{{points}}</ui-button>
            <ui-button @click="$emit('score',a)">其他</ui-button>
          </div>
        </div>
      </article>
    </div>
    <p v-if="!visible.length" class="helper wall-empty">{{items.length?'没有匹配的回答':'暂无回答'}}</p>
  </section>`
};
function profileNumberLabel(role) {
  if (role?.toLowerCase() === 'teacher') return '教职工号';
  if (role?.toLowerCase() === 'admin') return '管理员号';
  return '学号';
}

const SignIn = {
  emits:['submit-auth'],
  data:()=>({mode:'login',role:'student'}),
  template: `<div class="signin-layout">
    <aside class="signin-board chalkboard" aria-label="课堂回答示例">
      <a class="brand" href="/"><span class="brand-symbol">问</span>问间</a>
      <div class="signin-example">
        <small>示例题</small>
        <h2>用例图和用例文档，<br>是什么关系？</h2>
        <article><p>用例图说明「有哪些用例」，文档回答「每个用例怎么走」。</p><small>周雨晨</small></article>
        <article><p>用例图便于评审，一页就能看出有没有遗漏角色。</p><small>陈子昂 <span class="chalk-score">+5</span></small></article>
        <article><p>先画图，是为了和客户对齐范围。</p><small>王小雨</small></article>
      </div>
      <div class="board-footer">3 条回答</div>
    </aside>
    <section class="signin-form">
      <div>
        <a class="brand mobile-brand" href="/"><span class="brand-symbol">问</span>问间</a>
        <h1>{{mode==='login'?'登录':'注册'}}</h1>
        <form id="auth-form" @submit.prevent="$emit('submit-auth',mode,new FormData($event.target))">
          <ui-input label="账号" name="username" required autocomplete="username"
            :pattern="mode==='register'?'[A-Za-z0-9_]{3,32}':undefined"
            :aria-describedby="mode==='register'?'username-format':undefined"/>
          <small v-if="mode==='register'" id="username-format">账号可用 3–32 个英文字母、数字或下划线。</small>
          <template v-if="mode==='register'">
            <ui-input label="姓名（选填）" name="displayName" maxlength="64" autocomplete="name"/>
            <ui-input :label="profileNumberLabel(role) + '（选填）'" name="studentId" maxlength="64"/>
          </template>
          <ui-input label="密码" name="password" type="password" required minlength="6" :autocomplete="mode==='login'?'current-password':'new-password'"/>
          <fieldset><legend>身份</legend><div class="role-options">
            <label v-for="(label,value) in {student:'学生',teacher:'教师',admin:'管理员'}" :key="value">
              <input type="radio" name="role" :value="value" v-model="role">{{label}}
            </label>
          </div></fieldset>
          <small v-if="mode==='login'">请选择注册时使用的身份。</small>
          <p id="auth-error" role="alert"></p>
          <button class="primary">{{mode==='login'?'登录':'注册'}}</button>
        </form>
        <p class="signin-switch">{{mode==='login'?'还没有账号？':'已有账号？'}}
          <ui-button @click="mode=mode==='login'?'register':'login'; $el.querySelector('#auth-error').textContent=''">{{mode==='login'?'注册':'登录'}}</ui-button>
        </p>
      </div>
    </section>
  </div>`,
  setup:()=>({FormData,profileNumberLabel})
};

/* The Java /ws endpoint sends JSON text frames; listeners receive decoded events. */
function useRoomSocket({url, session, connected, probe}) {
  const listeners = new Set();
  let socket, retry, heartbeat, delay=1000;
  function connect() {
    if (!session() || (socket && socket.readyState<2)) return;
    clearTimeout(retry);
    const current = new WebSocket(url());
    socket=current;
    current.onopen=()=>{
      delay=1000; connected(true);
      heartbeat=setInterval(async()=>{
        try { await probe(); } catch { if(socket===current) current.close(); }
      },30000);
    };
    current.onmessage=event=>{
      let message;
      try {message=JSON.parse(event.data)} catch {return}
      for(const listener of listeners) listener(message);
    };
    current.onclose=()=>{
      if(socket!==current) return;
      clearInterval(heartbeat);connected(false);
      if(session()){retry=setTimeout(connect,delay);delay=Math.min(delay*2,15000)}
    };
  }
  function close(){
    clearTimeout(retry);clearInterval(heartbeat);
    const current=socket;socket=null;if(current) current.close();
  }
  return {connect,close,get current(){return socket},
    listen(listener){listeners.add(listener);return ()=>listeners.delete(listener)}};
}
