// A live window belongs to a single queue task. Only the native app owns its page.
const browserBridge=macApp&&window.webkit?.messageHandlers?.localBrowser;
const universalBrowser=!!browserBridge&&window.internshipsUniversal===true;
const browserPhases={agent:'GPT is filling this form',running:'Preparing',verification:'Verification needed',signin:'Sign in needed',
  history:'Check application history',outside:universalBrowser?'Check destination':'Check portal address',input:'Needs input',error:'Check page',
  manual:'You have control',review:'Ready for review',parked:'Paused · window hidden',stale:'Queue or profile changed'};
const browserSend=message=>browserBridge.postMessage(JSON.stringify(message));
const browserKey=id=>cardFor(id).task?.id||cardFor(id).queueId;
const browserPending=new Set();
let browserLive={},browserPolling=false;
async function browseListing(job,url){
  if(!url){flash('Use a public HTTPS application link.');return}
  try{await browserSend({action:'browse',url,company:job.company,role:job.role})}
  catch{flash('Could not open this listing in the Mac app. Check the application link.')}
}
function openListing(job){
  if(job.lane===QUEUE&&localQueue){
    const task=browserKey(job.id);
    if(task&&directLink(job))return browserAction(task,browserLive[task]?'show':'open')
  }
  return browseListing(job,portalLink(job.url))
}
function browserRows(snapshot){
  if(!browserBridge||!localQueue)return [];
  const rows=JSON.parse(snapshot||queueData()).roles;
  // The native window may need a query or fragment the assistant must never
  // receive. Rebind the public snapshot to the exact, current local job.
  const local=universalBrowser?new Map(all().filter(j=>j.lane===QUEUE).map(j=>[browserKey(j.id),directLink(j)])):null;
  const normal=value=>value.trim().toLowerCase().replace(/\s+/g,' ');
  const canonical=url=>url.replace(/\/$/,'').replace(/\/(apply|application)$/,'').replace('://boards.greenhouse.io/', '://job-boards.greenhouse.io/');
  return rows.map(r=>{
    const direct=local?.get(r.task_id);
    const url=local?(direct&&publicLink(direct)===r.application_url?direct:''):r.application_url;
    const duplicate=r.history.same_link||r.history.same_title||rows.some(other=>other!==r&&
      ((url&&canonical(other.application_url)===canonical(r.application_url))||(normal(other.company)===normal(r.company)&&normal(other.role)===normal(r.role))));
    const binding=JSON.stringify([url,r.company,r.role,r.location,r.profileOverride||'',duplicate,...(r.resumeOverride?[r.resumeOverride]:[])]);
    const reason=!url?'Direct portal link needed':duplicate?'Possible duplicate':!['draft','preparing'].includes(r.status)?'Check existing progress':'';
    return {...r,url,duplicate,binding,reason}
  })
}
function browserAgentTarget(task,action){
  if(!browserBridge||!localQueue)return null;
  const matches=browserRows().filter(r=>r.task_id===task);
  const row=matches[0];
  if(matches.length!==1||!row.url||row.duplicate)return null;
  if((action==='fill'||action==='options')&&!share.profile||action==='attach'&&!share.resume||
    action==='attach_transcript'&&!share.transcript)return null;
  const target={action:'prepare',task,company:row.company,role:row.role,url:row.url,publicURL:row.application_url,binding:row.binding,board:feed.boardId};
  if(action==='fill_disability_identity'){
    if(!share.profile||!share.demographics)return null;
    return browserProfile(task,row.url).then(data=>data?.disabilityName&&share.profile&&share.demographics?
      {...target,identityName:data.disabilityName}:null)
  }
  return target
}
async function browserProfile(task,url){
  const match=()=>browserRows().find(r=>r.task_id===task&&r.url===url&&!r.duplicate);
  const row=match();
  if(!row||!share.profile||!url)return null;
  const data=await profileForWorkday(url);
  return share.profile&&match()?.binding===row.binding?data:null
}
async function browserAction(task,action,requestedPhase){
  if(browserPending.has(task))return;
  const row=browserRows().find(r=>r.task_id===task),phase=browserLive[task];
  const start=action==='open'||action==='prepare';
  if(start&&(!row?.url||phase||action==='prepare'&&row.reason))return;
  if(!start&&!phase)return;
  if(action==='end'&&!confirm('Close this live form? Unsaved entries may be lost. The role will stay on the board.'))return;
  browserPending.add(task);
  try{
    const message={task,action};
    if(action==='showHandoff'){
      if(!row||phase!==requestedPhase||!['review','verification'].includes(phase))return;
      Object.assign(message,{phase,binding:row.binding})
    }
    if(start)Object.assign(message,{company:row.company,role:row.role,url:row.url,binding:row.binding});
    await browserSend(message);
    if(modal.open&&(action==='show'||action==='open')&&document.querySelector('.browserList'))modal.close()
  }catch{flash('Could not change this window. Check for an open portal or dialog.')}
  finally{browserPending.delete(task)}
  await window.browserPulse()
}
// A preview lives only as long as its button. The existing one-second status
// poll drives refreshes without ever waiting for a portal to render.
const previewStates=new WeakMap();
function previewVisible(tile){
  if(!tile.isConnected||document.hidden||modal.open!==modal.contains(tile))return false;
  const viewport=tile.closest('dialog,.cards')?.getBoundingClientRect();
  const box=tile.getBoundingClientRect();
  return viewport&&box.width>0&&box.height>0&&box.bottom>viewport.top&&box.top<viewport.bottom&&
    box.right>viewport.left&&box.left<viewport.right
}
async function refreshPreview(tile){
  const state=previewStates.get(tile);
  if(!state||state.pending||Date.now()<state.next||!previewVisible(tile))return;
  const {task,binding,phase,image,stamp,notice}=state;
  state.pending=true;
  state.next=Date.now()+5000;
  let frame;
  try{frame=await browserSend({action:'preview',task,binding})}catch{}
  state.pending=false;
  if(!previewVisible(tile)||browserLive[task]!==phase)return;
  if(!browserRows().some(r=>r.task_id===task&&r.binding===binding))frame=null;
  if(typeof frame?.jpeg!=='string'||!frame.jpeg.startsWith('/9j/')||!Number.isFinite(frame.captured)){
    state.clear();
    return
  }
  const captured=new Date(frame.captured);
  image.src='data:image/jpeg;base64,'+frame.jpeg;
  image.hidden=false;notice.hidden=true;
  stamp.dateTime=captured.toISOString();
  stamp.textContent=captured.toLocaleTimeString([],{hour:'numeric',minute:'2-digit',second:'2-digit'})
}
const browserShowLabel=phase=>phase==='review'?'Review form':phase==='manual'?'Show form':'Take over';
function browserPreview(parent,task,row,phase){
  const action=browserShowLabel(phase);
  const title=row?row.company+' · '+row.role:'previous queue window';
  const tile=button(null,'',()=>browserAction(task,'show'),null,'browserPreview',action+' · '+title);
  parent.prepend(tile);
  const screen=item(tile,'span','previewScreen');
  const image=item(screen,'img');image.alt='';image.draggable=false;image.hidden=true;
  const notice=item(screen,'span','previewNotice');
  notice.append(icon('web'));
  const message=item(notice,'span','','Loading preview…');
  const bar=item(tile,'span','previewBar');
  const stamp=item(bar,'time');
  item(bar,'span','previewOpen',action).append(icon('external'));
  if(!row||phase==='stale'){
    message.textContent='Queue entry changed';
    return
  }
  const clear=()=>{
    image.hidden=true;image.removeAttribute('src');
    stamp.textContent='';stamp.removeAttribute('datetime');
    notice.hidden=false;message.textContent=universalBrowser&&phase==='outside'?'Open to verify site':'Preview unavailable'
  };
  image.onerror=clear;
  previewStates.set(tile,{task,binding:row.binding,phase,image,stamp,notice,clear,next:0});
  window.requestAnimationFrame?.(()=>refreshPreview(tile))
}
function windowOperations(phase,row){
  const actions=[];
  if(['running','agent','manual'].includes(phase))actions.push(['Park','park','inbox']);
  if(row&&!row.duplicate&&!['running','agent','stale','history','review','outside'].includes(phase))
    actions.push(['Resume in background','resume','bolt']);
  actions.push(['End session','end','x']);
  return actions
}
function browserCompanyMenu(parent,company,task,row,phase){
  const trigger=button(parent,company,()=>toggle(),null,'browserCompany');
  trigger.append(icon('down'));
  trigger.title='Window actions for '+company;
  trigger.setAttribute('aria-haspopup','menu');
  trigger.setAttribute('aria-expanded','false');
  trigger.onkeydown=e=>{
    if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;
    e.preventDefault();
    if(!e.repeat)toggle(e.key==='ArrowUp')
  };
  function toggle(last=false){
    if(openMenu?.trigger===trigger){dismissMenu();trigger.focus({preventScroll:true});return}
    dismissMenu();
    const list=item(content,'div','choiceList browserOperations');
    list.id='browserOperations';
    list.setAttribute('role','menu');
    list.setAttribute('aria-label',trigger.title);
    function close(restore=false){
      list.remove();
      openMenu=null;
      trigger.setAttribute('aria-expanded','false');
      trigger.removeAttribute('aria-controls');
      if(restore)trigger.focus({preventScroll:true})
    }
    const operations=[[browserShowLabel(phase),'show','external'],...windowOperations(phase,row)];
    for(const [label,action,symbol] of operations){
      const option=button(list,label,()=>{
        if(openMenu?.list!==list||browserLive[task]!==phase)return;
        close(true);
        browserAction(task,action)
      },symbol,'choice');
      option.dataset.action=action;
      option.setAttribute('role','menuitem');
      option.tabIndex=-1
    }
    list.onkeydown=e=>{
      if(e.key==='Tab'){close(true);return}
      if(e.key==='Escape'){e.preventDefault();close(true);return}
      const choices=[...list.children],index=choices.indexOf(e.target);
      const move={ArrowDown:index+1,ArrowUp:index-1,Home:0,End:choices.length-1};
      if(!Object.hasOwn(move,e.key))return;
      e.preventDefault();
      choices[(move[e.key]+choices.length)%choices.length].focus({preventScroll:true})
    };
    openMenu={trigger,list,close};
    trigger.setAttribute('aria-controls',list.id);
    trigger.setAttribute('aria-expanded','true');
    placeMenu(trigger,list);
    (last?list.lastElementChild:list.firstElementChild).focus({preventScroll:true})
  }
}
function browserControls(node,task,row){
  node.replaceChildren();
  const phase=browserLive[task];
  const add=(label,action,cls='quiet')=>button(node,label,()=>browserAction(task,action),null,cls);
  if(!phase){
    if(!row?.url){
      item(node,'span','muted',universalBrowser?'Use Portal… to add a public HTTPS link.':'Use Portal… to add a supported link.');
      return
    }
    if(!row.reason)add('Prepare in background','prepare','solid');
    else item(node,'span','muted',row.status==='review'&&!row.duplicate?'Previous review · no live form':row.reason);
    if(!universalBrowser||!node.closest('.ticket'))add('Open manually','open');
    return
  }
  browserPreview(node,task,row,phase);
  for(const [label,action] of windowOperations(phase,row))add(action==='end'?'End':label,action)
}
function browserPanel(){
  const panel=popup('Local browser');
  if(!localQueue)item(panel,'p','','Enable Local queue (MCP) under Settings → Board to prepare roles.');
  else{
    item(panel,'p','browserIntro','Applications stay hidden during preparation. Click a preview to take over or a company name for more actions.');
    item(panel,'p','muted browserHelp',share.profile?'Forms pause for verification or review. Employers may receive filled details before you submit.':'Autofill profile sharing is off. You can still open forms manually.')
  }
  item(panel,'div','browserList');
  item(panel,'p','muted browserHelp','Close a window to park it. Moving a role out of Queue ends its session and may discard unsaved edits. Hide Internships with ⌘H to keep drafts open.');
  drawBrowser()
}
function drawBrowser(){
  const phases=Object.values(browserLive);
  const count=phases.filter(p=>!['manual','parked','running','agent','stale'].includes(p)).length;
  if(count)$('queue').dataset.attention=count;
  else delete $('queue').dataset.attention;
  const list=document.querySelector('.browserList'),rows=browserRows();
  for(const el of document.querySelectorAll('[data-live-task]')){
    const task=el.dataset.liveTask;
    if(el.classList.contains('progress'))el.textContent=browserPhases[browserLive[task]]||el.dataset.stage;
    else browserControls(el,task,rows.find(r=>r.task_id===task))
  }
  if(!list)return;
  const previous=new Map([...list.querySelectorAll('.browserRow')].map(box=>[box.dataset.task,box]));
  list.replaceChildren();
  if(universalBrowser&&phases.includes('outside'))
    item(list,'p','browserHelp','Open the application and verify the site, employer and role. If they match, choose Allow autofill in the window toolbar when available.');
  const grid=phases.length?item(list,'div','browserGrid'):null;
  if(grid&&rows.some(r=>!browserLive[r.task_id]))item(list,'h3','browserPendingTitle','Not open');
  const drafts=rows.filter(r=>!r.reason&&r.status==='draft'&&!browserLive[r.task_id]);
  if(drafts.length)button(list,'Prepare new drafts ('+drafts.length+')',async e=>{
    e.currentTarget.disabled=true;
    for(const r of drafts)await browserAction(r.task_id,'prepare')
  },'bolt','primary');
  const keys=new Set([...rows.map(r=>r.task_id),...Object.keys(browserLive)]);
  if(!keys.size)item(list,'p','muted','Queue a role to get started.');
  for(const task of keys){
    const row=rows.find(r=>r.task_id===task);
    const phase=browserLive[task],old=previous.get(task);
    const parent=phase?grid:list;
    const prior=previewStates.get(old?.querySelector('.browserPreview'));
    if(prior&&prior.phase===phase&&prior.binding===row?.binding){
      parent.append(old);continue
    }
    const box=item(parent,'section','browserRow');
    box.dataset.task=task;
    const info=item(box,'div','browserInfo');
    const title=item(info,'div','browserTitle');
    if(phase){
      browserPreview(box,task,row,phase);
      browserCompanyMenu(title,row?.company||'Previous queue window',task,row,phase);
      item(title,'strong','livePhase',browserPhases[phase]).dataset.phase=phase
    }else item(title,'strong','browserCompany',row.company);
    if(row){
      item(info,'div','browserRole',row.role);
      item(info,'small','muted',[row.location,row.url&&new URL(row.url).hostname].filter(Boolean).join(' · '))
    }
    if(!phase)browserControls(item(info,'div','browserControls'),task,row)
  }
  // A background window can change phase while a different menu is open.
  if(openMenu?.list.id==='browserOperations'){
    if(openMenu.trigger.isConnected)placeMenu(openMenu.trigger,openMenu.list);
    else dismissMenu()
  }
}
window.browserPulse=async function(){
  if(!browserBridge||browserPolling)return;
  browserPolling=true;
  try{
    const snapshot=lastMirror,rows=browserRows(snapshot);
    const active=Object.fromEntries(rows.map(r=>[r.task_id,r.binding]));
    const {sessions,requests}=await browserSend({action:'poll',board:feed.boardId,active});
    // Only a saved queue can retire a task. Sharing off, storage failures and
    // a changed profile on a still-queued task must leave its draft intact.
    for(const task of Object.keys(sessions)){
      if(!localQueue||boardReadFailed||!snapshot||snapshot!==lastMirror)break;
      if(Object.hasOwn(active,task)||browserPending.has(task))continue;
      browserPending.add(task);
      try{
        await browserSend({action:'end',task});
        delete sessions[task]
      }catch{
        // A native dialog can block closing. Retry on the next poll.
      }finally{browserPending.delete(task)}
    }
    if(Object.keys(sessions).length!==Object.keys(browserLive).length||
       Object.entries(sessions).some(([task,phase])=>browserLive[task]!==phase)){
      browserLive=sessions;
      drawBrowser()
    }
    document.querySelectorAll('.browserPreview').forEach(refreshPreview);
    for(const {task,action,phase} of requests){
      const row=rows.find(r=>r.task_id===task);
      if(row&&action==='prepare'&&row.status==='draft'&&!row.reason&&!sessions[task])
        await browserAction(task,action)
      if(row&&action==='show'&&phase===sessions[task]&&['verification','review'].includes(phase))
        await browserAction(task,'showHandoff',phase)
    }
  }finally{browserPolling=false}
};
