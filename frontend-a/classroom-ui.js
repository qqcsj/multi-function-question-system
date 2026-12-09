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
  props:['state','modes','rooms','phrases','thoughts'], emits:['restore','logout'],
  mounted(){window.mountVoiceScenes?.();const code=new URLSearchParams(location.search).get('room');if (/^\d{6}$/.test(code||'')) this.$el.parentElement.querySelector('[name=code]').value=code},
  template:`
    <div class="page-heading"><div><h1>让每一个想法被看见</h1><p>创建或加入一个房间，开始这堂课。</p></div></div>
    <section class="hero"><div class="hero-copy"><span class="eyebrow">问间 / 工作空间</span>
      <h2>一起，让课堂<span class="rotating-words" :aria-label="phrases.join('，')"><span v-for="(phrase,i) in phrases" class="word-line" aria-hidden="true" :style="{'--phrase':i*5+'s'}"><span v-for="(letter,j) in phrase" class="letter" :style="{'--letter':j}">{{letter}}</span></span></span></h2>
      <p>一间课堂，一个问题。让每一份回答被看见。</p><div class="actions"><a class="room-link" v-if="state.role!=='STUDENT'" href="#create-room">创建房间</a><a class="room-link" href="#join-room">输入房号加入</a><ui-button @click="$emit('logout')">退出登录</ui-button></div></div>
      <div class="hero-visual voice-scene" aria-hidden="true"><canvas class="spatial-wave"></canvas><div class="thought-stream"><div v-for="(line,i) in thoughts" :class="['thought-bubble','thought-'+i%6]" :style="{'--delay':(i*3-18)+'s'}"><span class="thought-dot"></span>{{line}}</div></div></div></section>
    <div class="mode-grid"><article v-for="mode in modes" class="mode-card"><h3>{{mode.label}}</h3><p>{{mode.hint}}</p></article></div>
    <ui-card v-if="rooms.length" title="最近课堂"><div class="history-row" v-for="room in rooms" :key="room.id"><strong>{{room.name}}</strong><ui-button @click="$emit('restore',room)">查看或继续课堂</ui-button></div><small>显示此浏览器中本账号进入过的房间。</small></ui-card>
    <div class="room-forms"><ui-card v-if="state.role!=='STUDENT'" id="create-room" title="创建房间"><form data-form="create" class="create-form">
      <ui-input label="房间名称" name="name" placeholder="例如：软件工程 · 需求分析" maxlength="64" required/>
      <ui-input label="课程班 ID（选填）" name="courseId" placeholder="同一课程的不同课堂可共用" pattern="[A-Za-z0-9_-]{1,64}"/><fieldset><legend>房间模式</legend><div class="seg"><label v-for="(mode,code) in modes"><input type="radio" name="modeCode" :value="code" :checked="Number(code)===0">{{mode.label}}</label></div></fieldset>
      <div class="checks"><label><input type="checkbox" name="discussion" checked>开放讨论</label><label><input type="checkbox" name="visible" checked>公开回答</label><label><input type="checkbox" name="anonymous">匿名展示</label></div><button class="primary">创建房间</button></form></ui-card>
      <ui-card id="join-room" title="加入房间"><form data-form="join" class="create-form"><ui-input label="六位房号" name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required/><button class="primary">加入房间</button></form></ui-card></div>`
};
const AnswerWall = {
  props:['items','scores','teacher','mine','anonymous'], emits:['score'],
  data:()=>({mode:localStorage.getItem('wenjian.wall')||'气泡',paused:false,hovered:false,speed:3,opacity:85,fontSize:22,color:'#305c53',placement:'scroll',page:0,ticks:0,clock:null,search:'',colors:['#305c53','#019899','#e74335','#ef8b24','#b28900','#53a637','#4865b7','#a73c88','#222222','#ffffff']}),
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
  template:`<section class="wall" :class="{'teacher-wall':teacher,'danmaku-wall':mode==='弹幕'}"><div class="section-heading"><h2>回答 · {{items.length}}</h2><input type="search" v-model="search" placeholder="搜索回答" aria-label="搜索回答"></div>
    <ui-tabs :items="['气泡','弹幕']" v-model="mode"/>
    <template v-if="mode==='弹幕'"><div class="wall-tools">
      <ui-button @click="paused=!paused">{{paused?'继续播放':'暂停弹幕'}}</ui-button>
      <label>速度<input type="range" min="1" max="5" aria-label="速度" v-model.number="speed"></label>
      <label>透明度<input type="range" min="0" max="100" aria-label="透明度" v-model.number="opacity"><output>{{opacity}}%</output></label>
      <label>字号<input type="range" min="14" max="36" aria-label="字号" v-model.number="fontSize"><output>{{fontSize}}px</output></label>
      <div class="danmaku-modes" role="group" aria-label="弹幕模式"><button v-for="item in [{id:'scroll',label:'滚动'},{id:'top',label:'顶部'},{id:'bottom',label:'底部'}]" type="button" :aria-pressed="placement===item.id" @click="placement=item.id;page=0;ticks=0">{{item.label}}</button></div>
      <div class="danmaku-colors" role="group" aria-label="弹幕文字颜色"><label>颜色<input type="color" v-model="color" aria-label="自定义弹幕颜色"></label><button v-for="swatch in colors" type="button" class="color-swatch" :style="{backgroundColor:swatch}" :aria-label="'颜色 '+swatch" :aria-pressed="color===swatch" @click="color=swatch"></button></div>
    </div>
    <div class="wall-stream" :class="[placement,{paused}]" @mouseenter="hovered=true" @mouseleave="hovered=false" :style="{'--duration':(18-speed*2)+'s','--text-opacity':opacity/100,'--text-size':fontSize+'px','--text-color':color}"><span v-for="(a,i) in displayed" :key="placement+'-'+a.id" :style="placement==='scroll'?{top:((i%4)*23+2)+'%',animationDelay:-(i*2.2)+'s'}:{}">{{anonymous ? '匿名' : a.displayName || '同学'}} · {{a.content}}</span></div></template>
    <div class="answers-grid"><article class="answer" v-for="a in visible" :key="a.id"><strong class="answer-byline">{{anonymous ? '匿名' : a.displayName || '同学'}}{{mine.has(String(a.id))?' · 我':''}}</strong><p>{{a.content}}</p><span v-if="scores[a.id]">已加 {{scores[a.id]}} 分</span><ui-button v-else-if="teacher" @click="$emit('score',a.id,a.username)">评分</ui-button></article></div><p v-if="!visible.length" class="helper">暂无可显示的回答</p></section>`
};
function profileNumberLabel(role) {
  if (role?.toLowerCase() === 'teacher') return '教职工号';
  if (role?.toLowerCase() === 'admin') return '管理员号';
  return '学号';
}
const SignIn = {
  emits:['submit-auth'],
  data:()=>({mode:'login',role:'student'}),
  template:`<section class="panel auth-wrap auth-card"><span class="eyebrow">WENJIAN / {{mode==='login'?'SIGN IN':'SIGN UP'}}</span><h1>问间 · 课堂互动</h1><form id="auth-form" @submit.prevent="$emit('submit-auth',mode,new FormData($event.target))">
    <ui-input label="账号" name="username" required autocomplete="username"
      :pattern="mode==='register'?'[A-Za-z0-9_]{3,32}':undefined"
      :aria-describedby="mode==='register'?'username-format':undefined"
      :placeholder="mode==='register'?'例如 zhangsan01':''"/>
    <small v-if="mode==='register'" id="username-format">账号可用 3–32 个英文字母、数字或下划线。</small>
    <template v-if="mode==='register'">
      <ui-input label="姓名（可填中文，用于课堂展示）" name="displayName" maxlength="64" autocomplete="name"/>
      <ui-input :label="profileNumberLabel(role) + '（选填）'" name="studentId" maxlength="64"/>
    </template>
    <ui-input label="密码" name="password" type="password" required minlength="6" :autocomplete="mode==='login'?'current-password':'new-password'"/>
    <label class="field">身份<select name="role" v-model="role"><option value="student">学生</option><option value="teacher">教师</option><option value="admin">管理员</option></select></label>
    <small>登录时请选择注册时的身份。</small><p id="auth-error" role="alert"></p><button class="primary">{{mode==='login'?'登录':'注册'}}</button></form>
    <ui-button @click="mode=mode==='login'?'register':'login'">{{mode==='login'?'没有账号？去注册 →':'已有账号？去登录 →'}}</ui-button></section>`,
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
