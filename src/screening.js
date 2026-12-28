// Private answers never enter the public listing feed, board transfers or progress reports.
const screeningBridge=macApp&&window.webkit?.messageHandlers?.screening;
function screeningLink(parent,tab,label){
  if(!screeningBridge)return;
  return button(parent,label,()=>openScreening(tab),'inbox','quiet')
}
async function openScreening(active='questions',panel=null){
  const base=panel||popup('Applications');
  const pending=item(base,'p','muted',panel?'Loading screening defaults…':'Reading your queue…');
  let desk;
  try{
    const raw=await screeningBridge.postMessage('');
    desk=raw?JSON.parse(raw):{board:feed.boardId,revision:0,defaults:{},memory:[],pending:{}};
    if(desk.board!==feed.boardId)throw Error()
  }catch{pending.textContent='Could not load screening answers. Close this panel and try again.';return}
  if(!pending.isConnected||!modal.open)return;
  pending.remove();
  const jobs=panel?[]:sorted(all(),QUEUE).map(job=>{
    const card=cardFor(job.id),id=card.task?.id||card.queueId;
    return {job,id,task:card.task,rows:desk.pending[id]||[]}
  }).filter(r=>r.id);
  const questions=jobs.filter(r=>r.rows.length&&r.task?.state!=='review');
  const nav=panel?null:item(base,'div','profileTabs settingsNav');
  const body=item(base,'div','profileBody');
  const footer=item(base,'div','profileFoot'),info=item(footer,'span','muted');
  info.setAttribute('role','status');
  const save=button(footer,'Save changes',commit,null,'primary');save.id='saveScreening';
  let dirty=false,busy=false;
  if(panel)panel.classList.add('screeningDialog');
  else{
    modal.classList.add('profileDialog','screeningDialog');
    modal.addEventListener('close',()=>modal.classList.remove('profileDialog','screeningDialog'),{once:true})
  }
  canLeave=()=>!busy&&(!dirty||confirm('Discard unsaved answers?'));
  function changed(){
    dirty=true;save.disabled=false;info.textContent='Unsaved changes'
  }
  function section(title,note){
    const block=item(body,'section','profileGroup');
    item(block,'h3','',title);
    if(note)item(block,'p','muted',note);
    return item(block,'div','profileGrid')
  }
  function control(grid,id,title,model,key,opts,wide=false){
    const wrap=item(grid,'div','field'+(wide?' wide':''));
    const label=item(wrap,'label','formLabel',title);
    const kind=Array.isArray(opts)?'select':opts==='long'?'textarea':'input';
    const el=item(wrap,kind);el.id=id;el.autocomplete='off';
    el.setAttribute('aria-label',title);label.htmlFor=id;
    if(kind==='select'){
      for(const [name,value] of opts)el.add(new Option(name,value));
    }else{el.maxLength=kind==='textarea'?2000:160;if(kind==='textarea')el.rows=2}
    el.value=model[key]||'';
    el.addEventListener(kind==='select'?'change':'input',()=>{model[key]=el.value;changed()});
    if(kind==='select'){el.dataset.profile='true';dropdown(el);label.htmlFor=id+'Button'}
    return el
  }
  function defaults(){
    const data=desk.defaults,yesNo=[['Not set',''],['Yes','Yes'],['No','No']];
    let grid=section('Location & availability','List each city and state on its own line. For these offices, choose already local or no move needed. Elsewhere, use your relocation answers.');
    const add=(k,title,opts=yesNo,wide=false)=>control(grid,'screen-'+k,title,data,k,opts,wide);
    add('localOffices','Local offices','long',true).placeholder='City, ST';
    add('onsite','Can work onsite or hybrid');add('relocate','Willing to relocate');
    add('ownExpense','Can relocate at own expense');add('notice','Notice period','text');
    add('salary','Annual salary target (USD)','text').inputMode='numeric';
    add('anyEmployer','Authorized for any U.S. employer');
    grid=section('Background questions','Used for matching questions on queued applications. Leave an answer unset to decide each time.');
    for(const [key,title] of [['referral','Employee referral'],['relationship','Family or close personal relationship'],['adult','At least 18 years old'],['clearance','Hold a security clearance'],['noncompete','Restrictive noncompete'],['felony','Felony conviction'],['veteran','Military veteran']])add(key,title);
    grid=section('Voluntary disclosures','GPT can use matching answers from Autofill profile → Employment and direct implications of your saved answers. Ambiguous or conflicting answers stay blank.');
    add('useVoluntary','For future applications',[['Leave for me',''],['Use matching saved answers','Yes']],true);
    if(!share.demographics)item(body,'p','muted','To use saved answers, enable Share autofill profile and Voluntary disclosures in Settings → Board.');
    grid=section('Privacy notices','For required, standalone applicant privacy acknowledgments only.');
    add('privacyAcknowledgment','Applicant privacy acknowledgment',[['Leave for me',''],['Acknowledge automatically','Yes']],true);
    grid=section('Application terms','Allow GPT to accept required terms on supported applications. Optional choices, claims that you’ve read a document, signatures and submission stay with you.');
    add('requiredTerms','Required terms and conditions',[['Leave for me',''],['Accept automatically','Yes']],true)
  }
  const scopes=[['This application','once'],['This company','company'],['All applications','all']];
  function inbox(){
    const ready=jobs.filter(r=>!r.task||r.task.state==='draft'||(r.task.blocker==='missing_information'&&r.rows.length&&r.rows.every(x=>x.answer.trim()))).length;
    const preparing=jobs.filter(r=>r.task?.state==='preparing').length;
    const review=jobs.filter(r=>r.task?.state==='review').length;
    const stats=item(body,'div','batchStats');
    for(const [count,label] of [[ready,'To prepare'],[preparing,'Preparing'],[jobs.length-ready-review-preparing,'Needs input'],[review,'To review']]){
      const col=item(stats,'div');item(col,'strong','',String(count));item(col,'span','',label)
    }
    const copy=button(body,'Copy preparation request',async()=>{
      const text='Read Browser.md and prepare my internship queue with get_batch. Resume answered roles, collect new questions with request_input and keep going. Stop before submission and summarize what needs my review.';
      try{await navigator.clipboard.writeText(text);copy.textContent='Copied to clipboard'}catch{const box=item(body,'textarea');box.value=text;box.select()}
    },'copy','quiet');
    item(body,'p','muted','Paste the request into your connected chat to start or resume a batch. Saving answers here makes them available on its next check.');
    let index=0;
    if(!questions.length)item(body,'h3','','No unanswered screening questions');
    if(!localQueue)item(body,'p','muted','Local queue is off. Enable it under Settings → Board for batch updates.');
    for(const {job,rows} of questions){
      const grid=section(job.company,job.role);
      for(const row of rows){
        const i=index++;
        control(grid,'answer-'+i,row.question,row,'answer','long',true);
        control(grid,'scope-'+i,'Remember for',row,'scope',scopes,true)
      }
    }
    const other=jobs.filter(r=>r.task?.state==='blocked'&&!r.rows.length);
    if(other.length){
      const grid=section('Other actions','Open View task on the card for details.');
      for(const {job,task} of other)item(grid,'div','wide',job.company+' · '+(task.blocker||'Needs input').replaceAll('_',' '))
    }
    if(questions.length)item(body,'p','muted','Enter short screening answers only. Keep passwords, verification codes and sensitive disclosures out of answer memory.')
  }
  function memory(){
    item(body,'p','muted','Only answers you choose to reuse appear here. Removing an answer stops future reuse. Existing drafts keep their own answers.');
    if(!desk.memory.length)item(body,'h3','','No reusable answers yet');
    desk.memory.forEach((row,i)=>{
      const grid=section(row.scope==='company'?row.company:'All applications');
      control(grid,'memory-'+i,row.question,row,'answer','long',true);
      button(grid,'Remove',()=>{desk.memory.splice(i,1);changed();render()},null,'quiet')
    })
  }
  function render(){
    dismissMenu();content.querySelectorAll(':scope > .choiceList').forEach(n=>n.remove());
    body.replaceChildren();body.scrollTop=0;save.disabled=!dirty;
    if(!dirty)info.textContent='Private on this Mac';
    if(!nav)return defaults();
    nav.replaceChildren();
    for(const [key,label] of [['questions','Questions'],['defaults','Screening defaults'],['memory','Answer memory']]){
      const tab=button(nav,label,()=>{active=key;render()},null,'quiet');
      tab.id='screen-'+key;tab.setAttribute('aria-pressed',String(active===key));
      const count=key==='questions'?questions.flatMap(r=>r.rows).filter(r=>!r.answer.trim()).length:key==='memory'?desk.memory.length:0;
      if(count)item(tab,'span','profileCount',String(count))
    }
    ({questions:inbox,defaults,memory})[active]()
  }
  async function commit(){
    if(busy||!dirty)return;
    const next=JSON.parse(JSON.stringify(desk));
    const norm=text=>text.trim().toLowerCase().replace(/\s+/g,' ');
    if(next.defaults.salary&&!/^\d{1,9}$/.test(next.defaults.salary)){info.textContent='Enter annual salary in whole dollars.';return}
    if(!panel&&next.memory.some(r=>!r.answer.trim())){info.textContent='Fill or remove the empty saved answer.';return}
    for(const {id,job} of questions){
      for(const row of next.pending[id]){
        if(!row.answer.trim()||row.scope==='once')continue;
        const company=row.scope==='company'?job.company:'';
        const prev=next.memory.find(r=>r.scope===row.scope&&norm(r.company)===norm(company)&&norm(r.question)===norm(row.question));
        if(prev&&prev.answer!==row.answer&&!confirm('Replace the saved answer for “'+row.question+'”?'))return;
        if(prev)prev.answer=row.answer;else next.memory.push({...row,company});
        row.scope='once'
      }
    }
    if(!panel&&localQueue)for(const id of Object.keys(next.pending))if(!jobs.some(q=>q.id===id))delete next.pending[id];
    next.revision++;
    busy=true;save.disabled=true;
    try{
      const raw=await screeningBridge.postMessage(JSON.stringify(next));
      desk=JSON.parse(raw);
      for(const entry of jobs)entry.rows=desk.pending[entry.id]||[];
      dirty=false;render();info.textContent='Saved on this Mac'
    }catch(e){
      info.textContent=String(e).includes('changed')?'Queue changed. Copy your edits, then reopen.':'Could not save. Try again.';save.disabled=false
    }finally{busy=false}
  }
  render()
}
