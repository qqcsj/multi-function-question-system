/* Live lecture board and audience interaction. */
const LectureStage = {
  props: ['room','items','votes','ended','teacher','unread'],
  emits: ['read','clear-unread'],
  computed: {
    totalVotes() { return this.items.reduce((sum,q) => sum + (this.votes[q.id] || 0), 0); },
    unreadCount() { return this.teacher && this.unread ? this.unread.size : 0; }
  },
  methods: {
    isUnread(id) { return !!(this.teacher && this.unread && this.unread.has(String(id))); },
    tallyGroups(count) {
      const shown = Math.min(count, 20);
      return Array.from({length: Math.ceil(shown / 5)}, (_, i) => Math.min(5, shown - i * 5));
    }
  },
  template: `<section id="lecture-board" class="chalkboard lecture-board" :class="{'has-unread':unreadCount>0}" aria-label="讲座大屏">
    <header class="board-top">
      <div class="board-question">
        <div class="board-kicker-row">
          <small>讲座</small>
          <button v-if="unreadCount>0" type="button" class="board-beacon-pill" @click="$emit('clear-unread')" title="点击标记全部新提问已查看">
            <span class="beacon-dot" aria-hidden="true"></span>
            <span>有 {{unreadCount}} 个新提问</span>
          </button>
        </div>
        <h2>{{room.name}}</h2>
      </div>
      <div v-if="room.code" class="projection-code"><small>打开问间，输入房号提问</small><strong>{{room.code}}</strong></div>
    </header>
    <ol v-if="teacher && items.length" class="lecture-ranking">
      <li v-for="(item,i) in items" :key="item.id" :class="{'is-unread':isUnread(item.id)}" @click="isUnread(item.id) && $emit('read', String(item.id))" :title="isUnread(item.id)?'点击标记为已查看':undefined">
        <span class="lecture-rank">{{i+1}}</span>
        <div>
          <p><span v-if="isUnread(item.id)" class="beacon-dot beacon-dot--sm board-inline-dot" aria-label="新提问"></span>{{item.content}}</p>
          <small>{{room.anonymous?'匿名提问':item.displayName||'同学'}}<span v-if="isUnread(item.id)" class="board-new-tag"> · 新提问</span></small>
        </div>
        <span class="lecture-tally" aria-hidden="true">
          <span v-for="(group,index) in tallyGroups(votes[item.id]||0)" :key="index" class="tally-group">
            <i v-for="stroke in group" :key="stroke"></i>
          </span>
        </span>
        <strong class="lecture-count" :aria-label="(votes[item.id]||0)+' 个赞'">{{votes[item.id]||0}}</strong>
      </li>
    </ol>
    <div v-else-if="teacher" class="lecture-empty">
      <img src="conversation-garden.svg" alt="">
      <p>等待听众提问</p>
      <p v-if="room.code" class="helper">打开问间，输入房号 {{room.code}} 即可提问，问题会按点赞数排在这里。</p>
    </div>
    <footer class="board-footer"><span>{{items.length}} 个问题 · {{totalVotes}} 个赞</span><span v-if="unreadCount>0" class="board-footer-unread"><span class="beacon-dot beacon-dot--xs" aria-hidden="true"></span>{{unreadCount}} 个待查看</span><span v-else-if="ended">已结束</span></footer>
  </section>`
};

const LectureAudience = {
  props:['items','votes','mine','voted','ended','send','vote'],
  data:()=>({content:'',submitting:false,error:'',notice:'',filter:'all',pending:new Set()}),
  computed:{listed(){return this.items.filter(q=>this.filter!=='mine'||this.mine.has(String(q.id))).slice().sort((a,b)=>(this.votes[b.id]||0)-(this.votes[a.id]||0)||Number(b.id)-Number(a.id))}},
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
  template:`<section class="lecture-audience"><section class="panel"><div class="panel-body"><p class="panel-hint">提问匿名发布；点赞越多的问题，越靠前显示在大屏上。</p><form v-if="!ended" @submit.prevent.stop="submit"><label class="field">你的问题<textarea v-model="content" maxlength="500" required :disabled="submitting" placeholder="想听主讲人展开讲讲什么？" rows="4"></textarea></label><div class="lecture-compose-actions"><small>{{content.length}} / 500</small><button class="primary" :disabled="submitting||!content.trim()">{{submitting?'正在提交…':'提交问题'}}</button></div></form><p v-else class="helper">本场已结束，仍可查看问题和点赞数。</p><p v-if="error" class="error" role="alert">{{error}}</p><p v-if="notice" class="lecture-notice" role="status">{{notice}}</p></div></section>
  <section class="panel"><div class="panel-title lecture-list-heading"><div class="wall-tabs" role="group" aria-label="提问范围"><button type="button" :aria-pressed="filter==='all'" @click="filter='all'">全部提问 · {{items.length}}</button><button type="button" :aria-pressed="filter==='mine'" @click="filter='mine'">我的提问</button></div></div><div class="panel-body"><article v-for="item in listed" :key="item.id" class="question-item"><div><strong>{{item.content}}</strong><small>{{mine.has(String(item.id))?'我的提问 · 已发布':item.displayName||'同学'}}</small></div><button type="button" :aria-pressed="voted.has(String(item.id))" :aria-label="(voted.has(String(item.id))?'取消点赞：':'点赞：')+item.content" :disabled="ended||mine.has(String(item.id))||pending.has(item.id)" @click="toggleVote(item.id)">{{voted.has(String(item.id))?'♥ 已赞':'♡'}} {{votes[item.id]||0}}</button></article><p v-if="!listed.length" class="helper">{{filter==='mine'?'你还没有发布提问。':'还没有提问，第一个问题从你开始。'}}</p></div></section></section>`
};
