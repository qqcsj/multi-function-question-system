/* Backend B capabilities use the current room and the existing same-origin API. */
const GroupPolls = {
  props: ['state', 'api'],
  data: () => ({ polls: [], error: '', loadError: '', refreshVersion: 0, busy: false, title: '', options: '', maxChoices: 1, deadline: '', selected: {}, timer: null, now: Date.now() }),
  computed: { owner() { return this.state.room?.username === this.state.username; } },
  watch: { 'state.pollVersion'() { this.refresh(); } },
  mounted() {
    this.refresh();
    this.timer = setInterval(() => { this.now = Date.now(); this.refresh(); }, 3000);
  },
  beforeUnmount() { clearInterval(this.timer); },
  methods: {
    async refresh() {
      const version = ++this.refreshVersion;
      try {
        const polls = await this.api(`/api/rooms/${this.state.room.id}/polls`);
        if (version !== this.refreshVersion) return;
        const same = (a, b) => JSON.stringify([...(a || [])].sort()) === JSON.stringify([...(b || [])].sort());
        const previous = new Map(this.polls.map(poll => [poll.id, poll.selected]));
        for (const poll of polls) {
          // Sync server changes from another window, while preserving an unsaved local draft.
          if (!this.selected[poll.id] || same(this.selected[poll.id], previous.get(poll.id))) {
            this.selected[poll.id] = [...poll.selected];
          }
        }
        this.polls = polls;
        this.loadError = '';
      } catch (error) { if (version === this.refreshVersion) this.loadError = error.message; }
    },
    closed(poll) { return poll.closed || this.state.stateCode !== 1 || (poll.closesAt && new Date(poll.closesAt).getTime() <= this.now); },
    remaining(poll) {
      if (!poll.closesAt) return '';
      const seconds = Math.max(0, Math.ceil((new Date(poll.closesAt).getTime() - this.now) / 1000));
      return `${Math.floor(seconds / 60)}分${seconds % 60}秒`;
    },
    async create() {
      if (this.busy) return;
      this.busy = true; this.error = '';
      try {
        await this.api(`/api/rooms/${this.state.room.id}/polls`, { method: 'POST', body: {
          question: this.title, options: this.options.split('\n').map(s => s.trim()).filter(Boolean),
          maxChoices: Number(this.maxChoices), closesAt: this.deadline ? new Date(this.deadline).toISOString() : null
        } });
        this.title = ''; this.options = ''; await this.refresh();
      } catch (error) { this.error = error.message; } finally { this.busy = false; }
    },
    async save(poll, cancel = false) {
      if (this.busy) return;
      this.busy = true; this.error = '';
      try {
        const result = await this.api(`/api/rooms/${this.state.room.id}/polls/${poll.id}/ballot`, {
          method: cancel ? 'DELETE' : 'PUT', body: cancel ? undefined : { choices: this.selected[poll.id] }
        });
        this.selected[poll.id] = [...result.selected]; await this.refresh();
      } catch (error) { this.error = error.message; } finally { this.busy = false; }
    },
    async close(poll) {
      try { await this.api(`/api/rooms/${this.state.room.id}/polls/${poll.id}/close`, { method: 'POST' }); await this.refresh(); }
      catch (error) { this.error = error.message; }
    }
  },
  template: `<section class="panel group-polls"><div class="panel-title"><h2>小组投票</h2><button type="button" @click="refresh">刷新</button></div><div class="panel-body">
    <p v-if="error || loadError" class="error" role="alert">{{error || loadError}}</p>
    <details v-if="owner && state.stateCode!==2"><summary>创建投票</summary><form @submit.prevent="create">
      <label class="field">投票问题<input v-model="title" required maxlength="500"></label>
      <label class="field">选项（每行一项）<textarea v-model="options" required rows="4"></textarea></label>
      <label class="field">每人最多选择<input v-model="maxChoices" type="number" min="1" max="20" required></label>
      <label class="field">截止时间（选填）<input v-model="deadline" type="datetime-local"></label><button :disabled="busy">创建投票</button>
    </form></details>
    <article v-for="poll in polls" :key="poll.id" class="poll-item"><h3>{{poll.question}}</h3><p class="helper">最多选 {{poll.maxChoices}} 项 · {{closed(poll)?'暂不可投票':remaining(poll)||'投票开放中'}}</p>
      <label v-for="option in poll.options" :key="option.index" class="poll-option"><input type="checkbox" :value="option.index" v-model="selected[poll.id]" :disabled="closed(poll)||busy">{{option.text}}</label>
      <div class="actions"><button @click="save(poll)" :disabled="busy||closed(poll)||!selected[poll.id]?.length||selected[poll.id]?.length>poll.maxChoices">保存选择</button><button @click="save(poll,true)" :disabled="busy||closed(poll)||!poll.selected.length">取消投票</button><button v-if="owner && !poll.closed" @click="close(poll)">截止投票</button></div>
      <ol class="poll-ranking" aria-label="实时排行"><li v-for="option in poll.ranking" :key="option.index"><span>{{option.text}}</span><meter min="0" :max="Math.max(1,...poll.options.map(o=>o.votes))" :value="option.votes"></meter><span>{{option.votes}} 票</span></li></ol>
    </article><p v-if="!polls.length" class="helper">尚未创建投票。</p></div></section>`
};

const RoomHistory = {
  props: ['state', 'api'],
  data: () => ({ deadline: '', from: '', to: '', error: '', busy: false }),
  watch: {
    'state.room.id': { immediate: true, handler() { this.fillDeadline(); } }
  },
  methods: {
    fillDeadline() {
      const value = this.state.room?.endAt;
      if (!value) { this.deadline = ''; return; }
      const date = new Date(value);
      this.deadline = new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    },
    async saveDeadline() {
      this.busy = true; this.error = '';
      try {
        const room = await this.api(`/api/rooms/${this.state.room.id}/deadline`, { method: 'PUT', body: { endAt: this.deadline ? new Date(this.deadline).toISOString() : null } });
        this.state.room.endAt = room.endAt;
      } catch (error) { this.error = error.message; } finally { this.busy = false; }
    },
    async exportHistory() {
      this.busy = true; this.error = '';
      try {
        const params = new URLSearchParams();
        if (this.from) params.set('from', new Date(this.from).toISOString());
        if (this.to) params.set('to', new Date(this.to).toISOString());
        await downloadBackendFile(this.api, `/api/rooms/${this.state.room.id}/history/export?${params}`, `room-${this.state.room.id}-history.csv`);
      } catch (error) { this.error = error.message; } finally { this.busy = false; }
    }
  },
  template: `<details class="panel room-history"><summary>到期与历史导出</summary><div class="panel-body"><p v-if="error" class="error" role="alert">{{error}}</p>
    <form v-if="state.stateCode!==2" @submit.prevent="saveDeadline"><label class="field">自动结束时间<input type="datetime-local" v-model="deadline"></label><p class="helper">{{state.room.endAt?'当前到期时间：'+new Date(state.room.endAt).toLocaleString():'未设置到期时间'}}</p><button :disabled="busy">{{deadline?'保存到期时间':'取消到期时间'}}</button></form>
    <form @submit.prevent="exportHistory"><label class="field">消息起始时间<input type="datetime-local" v-model="from"></label><label class="field">消息结束时间<input type="datetime-local" v-model="to"></label><button :disabled="busy">{{busy?'处理中…':'导出历史消息 CSV'}}</button></form>
  </div></details>`
};

async function downloadBackendFile(api, path, filename) {
  const response = await api(path, { raw: true });
  if (!response.ok) throw new Error(`导出失败（${response.status}）`);
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a'); link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
