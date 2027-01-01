const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom'),{indexedDB}=require('fake-indexeddb');
const {execFileSync}=require('node:child_process');
const folder=fs.mkdtempSync(path.join(__dirname,'live-'));
const read=p=>fs.readFileSync(p,'utf8');
const portal='https://job-boards.greenhouse.io/example/jobs/123';
const runStep=require('./portal-source.cjs')('PortalStep');
const profile={personal:{firstName:'Jane',lastName:'Doe',email:'test@example.org'}};
function page(body,workday=false){
  const url=workday?'https://example.wd5.myworkdayjobs.com/jobs/job/123':portal;
  const w=new JSDOM('<h1>Software Intern</h1>'+body,{url,runScripts:'outside-only'}).window;
  Object.defineProperty(w.HTMLElement.prototype,'innerText',{get(){return this.textContent}});
  w.HTMLElement.prototype.getClientRects=()=>[1];
  const args={expectedOrigin:w.location.origin,expectedPath:w.location.pathname,company:'Example',role:'Software Intern',workday,
    profile,verified:true,manualClicked:false,applyClicked:false,settled:false};
  const step=w.Function(...Object.keys(args),'function fillWorkday(){\n'+require('./portal-source.cjs')('WorkdayProfile')+'\n}\n'+runStep);
  return {w,step:options=>step(...Object.values({...args,...options}))}
}
for(const [html,phase] of [['Security check','verification'],['Verify your email','verification'],['You have already applied','history'],
  ['<input type=password>','signin'],['<h2>Review</h2>','review'],['<button type=submit>Submit</button>','wait']]){
  const {w,step}=page(html,true);
  assert.equal(step(),phase);w.close()
}
{
  // Greenhouse can show a passive badge and a separate interactive challenge.
  const {w,step}=page('<form><label>First name<input></label></form><div class="grecaptcha-badge"><iframe title="reCAPTCHA"></iframe></div>');
  const d=w.document,frame=d.querySelector('iframe'),input=d.querySelector('input');
  frame.getBoundingClientRect=()=>({height:60});
  for(const extra of ['<input autocomplete="one-time-code">','<iframe title="Security challenge"></iframe>','<p>Security check</p>']){
    d.body.insertAdjacentHTML('beforeend',extra);
    assert.equal(step(),'verification');
    d.body.lastElementChild.remove()
  }
  for(const [title,height,badged] of [['reCAPTCHA',60,false],['reCAPTCHA',78,true],['hCaptcha',60,true],['reCAPTCHA challenge',60,true]]){
    frame.title=title;
    frame.getBoundingClientRect=()=>({height});
    frame.parentElement.classList.toggle('grecaptcha-badge',badged);
    assert.equal(step(),'verification',title);
    assert.equal(input.value,'')
  }
  frame.title='reCAPTCHA';
  frame.parentElement.className='grecaptcha-badge';
  frame.getBoundingClientRect=()=>({height:60});
  assert.equal(step(),'filled');
  assert.equal(input.value,'Jane');
  w.close()
}
{
  const {w,step}=page('<form><label>First name*<input required></label><input name=email><button>Submit application</button></form>');
  let clicks=0;w.document.onclick=()=>clicks++;
  assert.equal(step({verified:false,company:'Other'}),'wait');
  assert.equal(step({verified:false}),'verified');
  assert.equal(step({expectedPath:'/different'}),'outside');
  assert.equal(step({profile:null}),'profile');
  assert.equal(step(),'filled');
  assert.equal(w.document.querySelector('input').value,'Jane');
  assert.equal(step({settled:true}),'review');
  w.document.querySelector('input').value='Different';
  assert.equal(step({settled:true}),'input');
  assert.equal(w.document.querySelector('input').value,'Different');
  assert.equal(clicks,0);w.close()
}
const live=path.join(folder,'.browser-live.json'),queue=path.join(folder,'.queue-mcp.json');
const mock={},requests=[],sent=[];
const previews=[];
let nextPreview=()=>({jpeg:'/9j/AA==',captured:Date.now()});
const role={company:'Example',role:'Software Intern',location:'Austin, TX',tier:0,id:'custom-1',seen:'2026-12-20',url:portal};
const storage=new Map([['internship-board-v2',JSON.stringify({cards:{'custom-1':{lane:4}},custom:[role]})]]);
let w;
const call=(name,args={},fail=false)=>{
  const input=JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})+'\n';
  const {result}=JSON.parse(execFileSync('python3',[path.join(folder,'queue_mcp.py')],{input,encoding:'utf8'}));
  assert.equal(!!result.isError,fail,result.content[0].text);
  return fail?null:JSON.parse(result.content[0].text)
};
(async()=>{try{
  for(const f of ['queue_mcp.py','public_url.py','board_status.py','read_queue.py','Internships.html'])fs.copyFileSync(path.join(__dirname,'preview',f),path.join(folder,f));
  w=new JSDOM(read(path.join(folder,'Internships.html')),{url:'https://board.example/',runScripts:'dangerously',beforeParse(win){
    win.internshipsMac=true;win.structuredClone=structuredClone;win.TextEncoder=TextEncoder;win.indexedDB=indexedDB;
    Object.defineProperty(win.document,'hidden',{writable:true,value:false});
    win.HTMLElement.prototype.getBoundingClientRect=()=>({top:10,bottom:110,left:10,right:180,width:170,height:100});
    win.HTMLDialogElement.prototype.showModal=function(){this.open=true};
    win.HTMLDialogElement.prototype.close=function(){this.open=false};
    Object.defineProperty(win,'localStorage',{value:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)}});
    win.webkit={messageHandlers:{queueMirror:{postMessage:async data=>fs.writeFileSync(queue,data,{mode:0o600})},
      localBrowser:{postMessage:async data=>{
        const m=JSON.parse(data);
        if(m.action==='poll')return {sessions:{...mock},requests:requests.splice(0)};
        if(m.action==='preview'){previews.push(m);return nextPreview()}
        sent.push(m);
        mock[m.task]={prepare:'running',show:'manual',park:'parked',resume:'running'}[m.action];
        if(m.action==='end')delete mock[m.task];
        return true
      }}}}
  }}).window;
  const {board,roles}=JSON.parse(read(queue)),task_id=roles[0].task_id;
  const status=()=>call('browser_status',{task_id});
  const control=(action,fail=false)=>call('control_browser',{task_id,action},fail);
  assert.equal(status().running,false);control('prepare',true);
  const tesla='https://www.tesla.com/careers/search/job/apply/293388';
  const listing='https://www.tesla.com/en_CA/careers/search/job/internship-software-engineer-summer-2027-293388';
  assert.equal(w.portalLink(listing),'','an older Mac app cannot open a Tesla window');
  w.internshipsTesla=true;
  assert.equal(w.portalLink(listing+'?ref=ignored'),tesla);
  assert.equal(w.portalLink(tesla),tesla);
  for(const bad of ['http://www.tesla.com/careers/search/job/apply/293388',
    listing.replace('www.tesla.com','www.tesla.com.example.org'),tesla+'/submit',tesla+'x',
    listing.replace('en_CA','other'),listing.replace('summer','summer/redirect')])assert.equal(w.portalLink(bad),'');
  assert.equal(w.browserAgentTarget(task_id,'inspect').url,portal);
  assert.equal(w.browserAgentTarget(task_id,'fill'),null);
  assert.equal(w.browserAgentTarget(task_id,'attach'),null);
  const file={name:'private-record.pdf',pdf:Buffer.from('%PDF-1.4 records').toString('base64')};
  const available=()=>JSON.parse(read(queue)).transcript_available===true;
  const synced=async expected=>{
    for(let i=0;i<100&&available()!==expected;i++)await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(available(),expected)
  };
  await w.transcriptTransaction({revision:0,file});
  assert.equal(await w.queuedTranscript(portal,task_id),null);
  assert.equal(w.browserAgentTarget(task_id,'attach_transcript'),null);
  w.settings('board');
  const transcript=w.document.getElementById('shareTranscript');
  assert(!transcript.checked);
  transcript.click();
  await synced(true);
  assert.equal(w.browserAgentTarget(task_id,'attach_transcript').url,portal);
  assert.equal(w.browserAgentTarget(task_id,'attach'),null);
  assert.equal(await w.queuedTranscript(portal,task_id),file.pdf);
  assert.equal(await w.queuedTranscript(portal,null),file.pdf);
  assert.equal(await w.queuedTranscript(portal+'4',task_id),null);
  assert.equal(await w.queuedTranscript(portal,'0'.repeat(32)),null);
  assert(!read(queue).includes(file.pdf)&&!read(queue).includes(file.name));
  await w.transcriptTransaction({revision:1,file:null});
  await synced(false);
  assert.equal(await w.queuedTranscript(portal,task_id),null);
  await w.transcriptTransaction({revision:2,file});
  await synced(true);
  const pending=w.queuedTranscript(portal,task_id);
  transcript.click();
  assert.equal(await pending,null);
  await synced(false);
  w.closeDialog();
  assert.equal(w.browserAgentTarget('0'.repeat(32),'inspect'),null);
  const publish=()=>fs.writeFileSync(live,JSON.stringify({board,instance:require('node:crypto').randomUUID(),sessions:mock}),{mode:0o600});
  publish();assert(status().running);control('submit',true);control('show',true);control('preview',true);
  control('prepare');control('prepare');
  requests.push(...JSON.parse(read(path.join(folder,'.browser-requests.json'))));
  assert.equal(requests.length,1);
  w.browserPanel();await w.browserPulse();await w.browserPulse();
  assert.equal(sent.length,1);assert.equal(sent[0].url,portal);
  const preview=()=>w.document.querySelector(`.browserGrid [data-task="${task_id}"] button.browserPreview`);
  const company=()=>w.document.querySelector('.browserGrid button.browserCompany');
  const menu=()=>w.document.querySelector('#content [role="menu"]:not([hidden])');
  function operations(){
    const trigger=company();
    assert.equal(trigger.getAttribute('aria-haspopup'),'menu');
    assert.equal(trigger.getAttribute('aria-expanded'),'false');
    trigger.focus();trigger.click();
    assert.equal(trigger.getAttribute('aria-expanded'),'true');
    return [...menu().querySelectorAll('[role="menuitem"]')]
  }
  async function chooseOperation(label){
    const action=operations().find(entry=>entry.textContent.trim()===label);
    assert(action,'Expected menu operation '+label);
    action.click();
    await new Promise(resolve=>setImmediate(resolve));
    assert(!menu())
  }
  assert(preview(),'A live application should be a clickable portal preview');
  assert.match(preview().getAttribute('aria-label'),/Take over.*Example/);
  assert.deepEqual(previews,[{action:'preview',task:task_id,binding:sent[0].binding}]);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(preview().querySelector('img').src,'data:image/jpeg;base64,/9j/AA==');
  assert(preview().querySelector('time').dateTime);
  await w.browserPulse();
  assert.equal(previews.length,1,'No extra capture on the one-second status poll');
  const now=w.Date.now;
  const clock=now()+5100;
  w.Date.now=()=>clock;
  const rect=preview().getBoundingClientRect;
  preview().getBoundingClientRect=()=>({...rect(),top:200,bottom:300});
  await w.browserPulse();
  assert.equal(previews.length,1,'Offscreen windows do not request captures');
  preview().getBoundingClientRect=rect;
  nextPreview=()=>({jpeg:'/9j/Ag==',captured:clock});
  await w.browserPulse();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(previews.length,2);
  assert.equal(preview().querySelector('img').src,'data:image/jpeg;base64,/9j/Ag==');
  w.Date.now=now;
  assert(!read(queue).includes('/9j/')&&![...storage.values()].some(data=>data.includes('/9j/')));
  publish();assert.equal(status().phase,'running');control('prepare',true);
  assert.deepEqual(call('get_batch').ready,[]);
  const other='e'.repeat(32),first=preview();
  // A restored window from a previous queue should close on the first poll.
  mock[other]='stale';await w.browserPulse();
  assert.deepEqual(sent.at(-1),{action:'end',task:other});
  assert(!mock[other]);
  assert.equal(preview(),first,'Removing an unrelated window should not reset an existing preview');
  w.move('demo-1',4);
  const parked=JSON.parse(read(queue)).roles.find(r=>r.company==='Example 1').task_id;
  mock[parked]='stale';await w.browserPulse();
  assert.equal(w.document.querySelectorAll('.browserGrid .browserRow').length,2);
  assert.equal(preview(),first,'An unrelated window should not reset an existing preview');
  delete mock[parked];w.move('demo-1',0);await w.browserPulse();
  assert.equal(w.document.querySelectorAll('.browserGrid .browserRow').length,1);
  let finish;
  nextPreview=()=>new Promise(resolve=>{finish=resolve});
  mock[task_id]='agent';await w.browserPulse();
  const oldPreview=preview();
  assert(finish);
  await w.browserPulse();
  assert.equal(previews.length,3,'No overlap while waiting for a portal snapshot');
  assert.match(w.document.querySelector('.browserList').textContent,/GPT is filling/);
  assert(!w.document.querySelector('.browserGrid .browserControls button'));
  const choices=operations();
  assert.deepEqual(choices.map(entry=>entry.textContent.trim()),['Take over','Park','End session']);
  const menuKey=key=>w.document.activeElement.dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
  assert.equal(w.document.activeElement,choices[0]);
  menuKey('ArrowDown');assert.equal(w.document.activeElement,choices[1]);
  menuKey('Escape');
  assert(!menu()&&w.document.activeElement===company());
  assert(w.document.querySelector('#modal').open);
  operations();
  assert.equal(w.document.querySelector('#queue').dataset.attention,undefined);
  nextPreview=()=>{throw Error('No image available')};
  mock[task_id]='verification';await w.browserPulse();
  assert(!menu(),'A phase change invalidates the open operation menu');
  finish({jpeg:'/9j/AQ==',captured:Date.now()});
  await new Promise(resolve=>setTimeout(resolve,0));
  assert(!oldPreview.isConnected&&!preview().querySelector('img').hasAttribute('src'));
  assert.match(preview().textContent,/Preview unavailable/);
  assert.equal(w.document.querySelector('#queue').dataset.attention,'1');
  assert.match(w.document.querySelector('.browserList').textContent,/Take over/);
  preview().click();
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(mock[task_id],'manual');
  assert.deepEqual(sent.at(-1),{task:task_id,action:'show'});
  requests.push({action:'prepare',task:task_id});await w.browserPulse();assert.equal(sent.length,3);
  w.browserPanel();
  await chooseOperation('Park');
  assert.deepEqual(sent.at(-1),{task:task_id,action:'park'});
  await chooseOperation('Resume in background');
  assert.deepEqual(sent.at(-1),{task:task_id,action:'resume'});
  assert.equal(mock[task_id],'running');
  // A script cannot pop up a draft to debug it. Check both the MCP writer and
  // a stale queued request reaching the dashboard after a phase change.
  for(const phase of ['running','agent','input','parked','signin','outside','error','history','manual','stale']){
    mock[task_id]=phase;publish();control('show',true);
    const n=sent.length;
    requests.push({action:'show',task:task_id,phase:'review'});
    await w.browserPulse();
    assert.equal(sent.length,n,phase);
  }
  mock[task_id]='verification';publish();control('show');
  const queued=JSON.parse(read(path.join(folder,'.browser-requests.json'))).at(-1);
  assert.equal(queued.phase,'verification');
  mock[task_id]='review';requests.push(queued);
  await w.browserPulse();
  assert.equal(mock[task_id],'review','never reuse an earlier verification request for review');
  w.document.hidden=true;
  const count=previews.length;
  mock[task_id]='review';await w.browserPulse();publish();control('show');
  assert.match(w.document.querySelector('.browserList').textContent,/Review form/);
  assert.equal(previews.length,count);
  w.document.hidden=false;mock[task_id]='stale';await w.browserPulse();
  assert.equal(previews.length,count,'No capture of a stale application');
  assert(preview()&&!preview().querySelector('img').hasAttribute('src'));
  mock[task_id]='review';await w.browserPulse();
  fs.utimesSync(live,new Date(0),new Date(0));assert.equal(status().running,false);
  assert.deepEqual(operations().map(entry=>entry.textContent.trim()),['Review form','End session']);
  company().click();
  let confirmations=0;
  w.confirm=()=>++confirmations===2;
  await chooseOperation('End session');
  assert.equal(confirmations,1);assert.equal(mock[task_id],'review');
  await chooseOperation('End session');
  assert.deepEqual(sent.at(-1),{task:task_id,action:'end'});assert(!mock[task_id]);
  assert(!w.document.querySelector('.browserGrid'));
  assert.match(w.document.querySelector('.browserList > .browserRow').textContent,/Prepare in background/);
  assert.equal(call('list_queue').roles[0].status,'draft');
  console.log('Browser handoff, background fill guards and private MCP requests passed')
}finally{w?.close();fs.rmSync(folder,{recursive:true,force:true})}})().catch(e=>{console.error(e);process.exitCode=1});
