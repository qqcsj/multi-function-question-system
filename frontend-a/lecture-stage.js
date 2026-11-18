/* Lecture presentation: live questions and botanical illustration. */
const LectureStage = {
  props:['room','items','votes','api','ended'],
  data:()=>({source:'',fullscreen:false,disposed:false,sort:'hot',groups:[],grouping:false,groupError:'',groupSource:'',showGroups:false}),
  computed:{
    signature(){return this.items.map(q=>q.id+':'+q.content).sort().join('|')},
    totalVotes(){return this.items.reduce((n,q)=>n+(this.votes[q.id]||0),0)},
    sorted(){return this.items.slice().sort((a,b)=>this.sort==='new'?Number(b.id)-Number(a.id):(this.votes[b.id]||0)-(this.votes[a.id]||0)||Number(b.id)-Number(a.id))},
  },
  watch:{signature:{immediate:true,handler(){
    this.groups=[];this.showGroups=false;
  }}},
  mounted(){document.addEventListener('fullscreenchange',this.syncFullscreen)},
  beforeUnmount(){this.disposed=true;document.removeEventListener('fullscreenchange',this.syncFullscreen)},
  methods:{
    localGroups(){
      const groups=[];
      for(const item of this.items){
        const tokens=new Set(this.localWords([item.content]).map(w=>w.word));
        const group=groups.find(g=>{
          if(g.merged===item.content)return true;
          const shared=[...tokens].filter(t=>g.tokens.has(t)).length;
          return shared>=2&&shared/Math.max(1,new Set([...tokens,...g.tokens]).size)>=.5;
        });
        if(group){group.originals.push(item.content);group.original_count++}
        else groups.push({merged:item.content,originals:[item.content],original_count:1,tokens});
      }
      return groups;
    },
    async groupQuestions(){
      if(this.grouping||this.items.length<2)return;
      this.grouping=true;this.groupError='';const signature=this.signature;
      try{
        const result=await this.api('/api/ai/v1/questions/merge',{method:'POST',body:{questions:this.items.map(q=>q.content)},timeout:45000});
        if(this.disposed)return;
        if(signature!==this.signature){this.groupError='现场问题已更新，请重新整理。';return}
        this.groups=(Array.isArray(result?.groups)?result.groups:result?.merged?[result]:[]).filter(g=>typeof g.merged==='string');
        this.groupSource=result?.degraded?'规则整理结果':'AI 辅助整理';
        this.showGroups=!!this.groups.length;
        if(!this.groups.length)this.groupError='暂未得到可展示的归纳结果，原问题仍完整保留。';
      }catch{
        if(!this.disposed&&signature===this.signature){this.groups=this.localGroups();this.showGroups=true;this.groupSource='本地相似词整理 · 非 AI 结果';this.groupError='AI 服务暂不可用，按相同或相近词语分组，请结合原问题判断。'}
      }
      finally{this.grouping=false}
    },
    localWords(texts){
      const counts=new Map(),stop=new Set(['我们','你们','他们','这个','那个','什么','怎么','为什么','如何','可以','一个','问题','是否','就是','还有','没有','the','and','what','how','is','to','of']);
      const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter('zh',{granularity:'word'}):null;
      for(const text of texts){
        const tokens=segmenter?Array.from(segmenter.segment(text)).filter(s=>s.isWordLike).map(s=>s.segment):text.match(/[\p{L}\p{N}]+/gu)||[];
        for(const token of tokens){const word=token.toLowerCase();if(word.length<2||stop.has(word)||/^\d+$/.test(word))continue;counts.set(word,(counts.get(word)||0)+1)}
      }
      return Array.from(counts,([word,weight])=>({word,weight})).sort((a,b)=>b.weight-a.weight).slice(0,32);
    },
    syncFullscreen(){this.fullscreen=document.fullscreenElement===this.$refs.stage},
    async toggleFullscreen(){try{if(this.fullscreen)await document.exitFullscreen();else await this.$refs.stage.requestFullscreen()}catch{this.source='当前浏览器暂不支持全屏，可使用浏览器全屏查看'}}
  },
  template:`<section class="lecture-stage" ref="stage" :class="{'is-fullscreen':fullscreen}" aria-label="主讲展示大屏">
    <svg class="stage-art" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path fill="#cadcc0" opacity=".5" d="M-100 50 Q160 -100 310 50T650 30L510 180Q240 250-100 120Z"/><path fill="#e8cdb6" opacity=".45" d="M990 530Q1220 400 1300 620L1250 900 900 900Q1080 720 990 530Z"/><g fill="none" stroke="#829d80" stroke-width="2" opacity=".45"><path d="M980 150q-40-65-25-100q60 10 45 80q65-60 80-20q-10 50-70 40q55 30 30 60q-50 0-60-60q-45 50-70 20q5-40 70-20Z"/><path d="M980 150q-35 70 5 120m-5-45q-40-5-50-30"/><path d="M70 620q85-80 130 5t130-10m-260 20q80-65 130 0t130 0"/></g><g stroke="#bd8b64" stroke-width="3" fill="none"><path d="M1080 320v36m-18-18h36m-30-12 24 24m0-24-24 24"/><path d="m70 360 8 20 22 3-17 14 5 22-18-12-19 12 5-22-17-14 23-3Z"/></g></svg>
    <header class="stage-heading"><div><span class="stage-kicker">问间 / LIVE CONVERSATION</span><h2>{{room.name}}</h2><p>让好奇汇成风景，让每一个问题被看见。</p></div><div class="stage-entry"><span class="stage-status">{{ended?'本场已结束':'现场提问'}}</span><strong v-if="room.code">{{room.code}}</strong><small>{{room.code?'输入房号，加入这场讨论':'保留提问，延续思考'}}</small><button type="button" @click="toggleFullscreen">{{fullscreen?'退出大屏 ↙':'大屏展示 ↗'}}</button></div></header>
    <div class="stage-stats"><span><b>{{items.length}}</b> 个问题</span><span><b>{{totalVotes}}</b> 次共鸣</span><span class="stage-stats-note">提问 · 倾听 · 连接</span><button type="button" class="stage-group-button" :disabled="grouping||items.length<2" @click="groupQuestions">{{grouping?'正在整理…':'整理同类问题 ✳'}}</button></div>
    <p v-if="groupError" class="stage-group-error" role="alert">{{groupError}}</p><section v-if="showGroups" class="stage-groups"><div class="stage-section-title"><h3>相似问题 · 归纳预览</h3><button type="button" @click="showGroups=false">收起</button></div><p>{{groupSource}}，仅供参考。所有原问题仍保留在下方。</p><details v-for="(group,i) in groups" :key="i"><summary>{{group.merged}} <small>{{group.original_count||group.originals?.length||0}} 个原问题</small></summary><ul><li v-for="(original,j) in group.originals||[]" :key="j">{{original}}</li></ul></details></section><div class="stage-columns"><section class="stage-cloud-card"><div class="stage-section-title"><div><span class="stage-kicker">01 / THE IDEA GARDEN</span><h3>想法正在生长 <i>✳</i></h3></div><span class="stage-sticker">每一问，都有回响</span></div>
      <div class="stage-garden"><img src="conversation-garden.svg" alt="鼠尾草绿枝叶与杏粉、淡紫花朵组成的植物彩绘"><div class="stage-garden-caption"><span>GROW THROUGH CONVERSATION</span><p>好奇落地，想法生花。</p></div></div></section>
      <section class="stage-questions"><div class="stage-section-title"><div><span class="stage-kicker">02 / VOICES IN THE ROOM</span><h3>此刻，大家在问</h3></div><label class="stage-order">排序 <select v-model="sort" aria-label="大屏问题排序"><option value="hot">最热</option><option value="new">最新</option></select></label></div><div class="stage-question-list"><article v-for="(item,i) in sorted" :key="item.id" class="stage-question"><span class="stage-rank">{{String(i+1).padStart(2,'0')}}</span><div><p>{{item.content}}</p><small>{{room.anonymous?'匿名提问':item.displayName||'同学'}}</small></div><span class="stage-votes">♡ <b>{{votes[item.id]||0}}</b></span></article><div v-if="!items.length" class="stage-question-empty">把第一个问题，留给好奇的你。<span>↗</span></div></div></section></div>
    <footer class="stage-footer"><span>WENJIAN CLASSROOM</span><span>不同的声音，在这里相遇。 <b>〰</b></span></footer>
  </section>`
};

const LectureAudience = {
  props:['items','votes','mine','voted','ended','send','vote'],
  data:()=>({content:'',submitting:false,error:'',notice:'',filter:'all',sort:'hot',pending:new Set()}),
  computed:{listed(){return this.items.filter(q=>this.filter!=='mine'||this.mine.has(String(q.id))).slice().sort((a,b)=>this.sort==='new'?Number(b.id)-Number(a.id):(this.votes[b.id]||0)-(this.votes[a.id]||0)||Number(b.id)-Number(a.id))}},
  methods:{
    async submit(){
      if(this.submitting||this.ended||!this.content.trim())return;
      this.submitting=true;this.error='';this.notice='';
      try{await this.send(2,this.content.trim());this.content='';this.notice='问题已发布，可在“我的提问”中查看。'}catch(e){this.error=e.message||'提交失败，请稍后重试。'}finally{this.submitting=false}
    },
    async toggleVote(id){
      if(this.pending.has(id)||this.ended)return;
      this.pending.add(id);this.error='';
      try{await this.vote(id)}catch(e){this.error=e.message||'点赞失败，请重试。'}finally{this.pending.delete(id)}
    }
  },
  template:`<section class="lecture-audience"><section class="panel"><div class="panel-title"><h2>把好奇写下来</h2><span class="eyebrow">ASK & CONNECT</span></div><div class="panel-body"><form v-if="!ended" @submit.prevent.stop="submit"><label class="field">你的问题<textarea v-model="content" maxlength="500" required :disabled="submitting" placeholder="想听主讲人展开讲讲什么？" rows="4"></textarea></label><div class="lecture-compose-actions"><small>{{content.length}} / 500 · 提交时进行内容检测</small><button class="primary" :disabled="submitting||!content.trim()">{{submitting?'正在提交…':'发布提问 ↗'}}</button></div></form><p v-else class="helper">本场已结束，仍可查看问题和点赞数。</p><p v-if="error" class="error" role="alert">{{error}}</p><p v-if="notice" class="lecture-notice" role="status">{{notice}}</p></div></section>
  <section class="panel"><div class="panel-title lecture-list-heading"><div class="wall-tabs" role="group" aria-label="提问范围"><button type="button" :aria-pressed="filter==='all'" @click="filter='all'">全部提问 · {{items.length}}</button><button type="button" :aria-pressed="filter==='mine'" @click="filter='mine'">我的提问</button></div><label>排序 <select v-model="sort" aria-label="提问排序"><option value="hot">最热</option><option value="new">最新</option></select></label></div><div class="panel-body"><article v-for="item in listed" :key="item.id" class="question-item"><div><strong>{{item.content}}</strong><small>{{mine.has(String(item.id))?'我的提问 · 已发布':item.displayName||'同学'}}</small></div><button type="button" :aria-pressed="voted.has(String(item.id))" :aria-label="(voted.has(String(item.id))?'取消点赞：':'点赞：')+item.content" :disabled="ended||mine.has(String(item.id))||pending.has(item.id)" @click="toggleVote(item.id)">{{voted.has(String(item.id))?'♥ 已赞':'♡'}} {{votes[item.id]||0}}</button></article><p v-if="!listed.length" class="helper">{{filter==='mine'?'你还没有发布提问。':'还没有提问，第一个问题从你开始。'}}</p></div></section></section>`
};
