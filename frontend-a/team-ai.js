/* AI operates on server-selected classroom data. */
'use strict';
window.setupTeamAi = ({api, isTeacher, getContext}) => {
  const orbit=document.querySelector('#ai-orbit'), items=document.querySelector('#ai-orbit-items'), toggle=document.querySelector('#ai-orb-toggle');
  const overlay=document.querySelector('#ai-result-overlay'), title=document.querySelector('#ai-result-title'), subtitle=document.querySelector('#ai-result-subtitle'), content=document.querySelector('#ai-result-content'), close=document.querySelector('#ai-result-close');
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function renderItems(room){
    const actions=room?.mode==='QUESTION'
      ? isTeacher()?[['merge','⌘','提问汇总']]:[]
      : isTeacher()?[['keywords','✳','课堂关键词'],['viewpoints','◉','观点归纳']]:[['keywords','✳','课堂关键词'],['safety','◇','提交检测']];
    items.innerHTML=actions.map(([key,icon,label],i)=>`<button type="button" class="ai-orbit-item ai-orbit-item-${i+1}" data-ai-action="${key}"><b>${icon}</b><span>${label}</span></button>`).join('');
  }
  let busy=false;
  function menu(open){orbit.classList.toggle('open',open);toggle.setAttribute('aria-expanded',String(open));}
  function show(head,desc,html){title.textContent=head;subtitle.textContent=desc;content.innerHTML=html;overlay.hidden=false;close.focus();}
  function hide(){overlay.hidden=true;toggle.focus();}
  const note=data=>data.degraded?'<p class="ai-degraded">AI 模型未配置，当前展示规则整理结果，仅供参考。</p>':'<p class="ai-degraded">AI 整理结果仅供参考，请结合原回答判断。</p>';
  async function execute(action){
    const {room,question}=getContext();menu(false);
    if(action==='safety'){show('提交时自动检测','学生提交回答时，后端会先进行敏感词检测。','<div class="ai-help-card"><strong>命中敏感词</strong><p>回答不会发布，可以修改后重试。</p></div><div class="ai-help-card"><strong>服务暂时不可用</strong><p>回答仍可提交，页面会提示“未完成检测”。</p></div>');return;}
    if(!room||(action!=='merge'&&!question)){show('还没有当前题目','请进入有题目的课堂，再试用 AI 功能。','');return;}
    if(busy)return;busy=true;
    const labels={keywords:'课堂关键词',viewpoints:'观点归纳',merge:'提问汇总'};
    show(labels[action],action==='merge'?'整理本提问房间里学生提交的所有问题':'正在读取当前题目的全部学生回答','<div class="ai-loading">正在整理课堂数据…</div>');
    try{
      const path=action==='merge'?`/ai/v1/rooms/${encodeURIComponent(room.id)}/questions/merge`:`/ai/v1/questions/${encodeURIComponent(question.id)}/${action}`;
      const data=await api(path,'POST',{});
      if(action==='keywords'){
        subtitle.textContent='当前题目 · 全部学生回答';
        content.innerHTML=data.words?.length?`<div class="ai-cloud">${data.words.map((w,i)=>`<span class="ai-cloud-word ai-cloud-color-${i%6}" style="--scale:${Math.min(1.7,1+(w.count||1)*.07)}">${esc(w.word)}<small>${esc(w.count)}</small></span>`).join('')}</div>`:'<p>当前题目还没有可提取的关键词。</p>';
      }else if(action==='viewpoints'){
        subtitle.textContent='当前题目 · 全部学生回答';
        content.innerHTML=note(data)+(data.viewpoints?.length?`<div class="ai-viewpoints">${data.viewpoints.map((v,i)=>`<article><span class="ai-view-index">${String(i+1).padStart(2,'0')}</span><p>${esc(v.content)}</p><span class="ai-view-count">${esc(v.count)} 条回答</span></article>`).join('')}</div>`:'<p>暂无可归纳的观点。</p>');
      }else{
        subtitle.textContent='本提问房间 · 全部学生提问';
        content.innerHTML=note(data)+(data.groups?.length?`<div class="ai-groups">${data.groups.map((g,i)=>`<article><span class="ai-view-index">${String(i+1).padStart(2,'0')}</span><h3>${esc(g.merged)}</h3><span class="ai-view-count">${esc(g.original_count)} 个原问题</span><ul>${(g.originals||[]).map(q=>`<li>${esc(q)}</li>`).join('')}</ul></article>`).join('')}</div>`:'<p>当前课堂还没有可整理的问题。</p>');
      }
    }catch(e){content.innerHTML=`<p class="ai-error">${esc(e.message)}</p>`;}finally{busy=false;}
  }
  toggle.addEventListener('click',()=>menu(!orbit.classList.contains('open')));
  items.addEventListener('click',e=>{const a=e.target.closest('[data-ai-action]')?.dataset.aiAction;if(a)execute(a);});
  close.addEventListener('click',hide);
  overlay.addEventListener('click',e=>{if(e.target===overlay)hide();});
  document.addEventListener('click',e=>{if(!orbit.contains(e.target))menu(false);});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(!overlay.hidden)hide();else menu(false);}});
  return {update(){const {room}=getContext();renderItems(room);orbit.hidden=!room||(room.mode==='QUESTION'&&!isTeacher());menu(false);}};
};
