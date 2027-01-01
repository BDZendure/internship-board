const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process'),{JSDOM}=require('jsdom');
const temp=fs.mkdtempSync(path.join(__dirname,'batch-')),src=path.join(__dirname,'preview');
let w;
(async()=>{try{
  for(const f of ['queue_mcp.py','public_url.py','board_status.py','read_queue.py','Internships.html'])fs.copyFileSync(path.join(src,f),path.join(temp,f));
  const html=fs.readFileSync(path.join(temp,'Internships.html'),'utf8');
  const board=JSON.parse(html.split('<script id="listings" type="application/json">')[1].split('</script>')[0]).boardId;
  const ids=['a','b','c','d'].map(c=>c.repeat(32));
  const roles=ids.map((task_id,i)=>({task_id,company:['Acme','Beta','Acme','Past'][i],role:'Engineer '+i,priority:'High',location:'LA',url:'https://example.org/jobs/'+i,status:i===3?'review':'draft',sequence:0}));
  const mirror=path.join(temp,'.queue-mcp.json'),desk=path.join(temp,'.screening.json');
  const put=x=>fs.writeFileSync(desk,JSON.stringify(x),{mode:0o600});
  const get=()=>JSON.parse(fs.readFileSync(desk));
  fs.writeFileSync(mirror,JSON.stringify({board,version:1,roles}),{mode:0o600});
  function call(name,args={},fail=false){
    const packet={jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}};
    const r=JSON.parse(execFileSync('python3',[path.join(temp,'queue_mcp.py')],{input:JSON.stringify(packet)+'\n'})).result;
    assert.equal(!!r.isError,fail,name+' '+(r.isError?r.content[0].text:''));if(!fail)return JSON.parse(r.content[0].text)
  }
  const batch=()=>call('get_batch'),screen=(i,office)=>call('get_screening_answers',{task_id:ids[i],office});
  assert.deepEqual(batch().ready,ids.slice(0,3));
  put({board,revision:1,defaults:{localOffices:'Pasadena, TX\nSacramento, CA',relocate:'Yes',onsite:'Yes',salary:'81234',password:'NEVER'},memory:[],pending:{}});
  for(const place of ['Pasadena, TX','Sacramento, CA','Pasadena, Texas','Sacramento, California'])assert.equal(screen(0,place).office_status,'local');
  for(const place of ['Pasadena, CA','Raleigh, NC'])assert.equal(screen(0,place).office_status,'relocation');
  for(const place of ['Pasadena, TX; Raleigh, NC','Remote','Pasadena',''])assert.equal(screen(0,place).office_status,'check');
  assert(!JSON.stringify(screen(0)).includes('NEVER'));
  assert.equal(screen(0,'Sacramento, CA').relocation_needed,false);
  assert.equal(screen(0,'Raleigh, NC').relocation_needed,true);
  call('update_queue_status',{task_id:ids[0],status:'preparing'});
  assert.deepEqual(batch().preparing,[ids[0]]);
  call('update_queue_status',{task_id:ids[3],status:'preparing'},true);
  const questions=['Expected start date?','Preferred editor?','Available every weekend?'];
  const ask={task_id:ids[0],questions};
  call('request_input',{...ask,questions:['']},true);
  call('request_input',{...ask,task_id:ids[3]},true);
  call('request_input',ask);call('request_input',ask);
  assert.deepEqual(batch().ready,ids.slice(1,3));assert.equal(get().pending[ids[0]].length,3);
  const store=new Map([['internship-board-v2',JSON.stringify({cards:Object.fromEntries(ids.map((id,i)=>['demo-'+i,{lane:4,queueId:id}])),custom:[]})]]);
  const dom=new JSDOM(html,{pretendToBeVisual:true,runScripts:'dangerously',url:'file:///tmp/Internships.html',beforeParse(win){
    win.internshipsMac=true;
    Object.defineProperty(win,'localStorage',{value:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)}});
    win.webkit={messageHandlers:{queueMirror:{postMessage:async()=>{}},screening:{postMessage:async msg=>{
      if(msg){const d=JSON.parse(msg);assert.equal(d.revision,get().revision+1);put(d)}
      return JSON.stringify(get())
    }}}};
    win.HTMLDialogElement.prototype.showModal=function(){this.open=true};
    win.HTMLDialogElement.prototype.close=function(){this.open=false};
  }});
  w=dom.window;
  const el=id=>w.document.getElementById(id);
  const set=(id,v)=>{const e=el(id);e.value=v;e.dispatchEvent(new w.Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}))};
  roles[0].company=roles[2].company='Example 0';
  fs.writeFileSync(mirror,JSON.stringify({board,version:1,roles}));
  await w.openScreening('questions');
  assert.equal(el('screen-salary'),null);
  assert(el('content').textContent.includes(questions[2]));
  for(const [i,scope] of ['once','company','all'].entries()){
    set('answer-'+i,['PRIVATE','COMPANY','GLOBAL'][i]);set('scope-'+i,scope)
  }
  el('saveScreening').click();await new Promise(r=>setTimeout(r,20));
  assert.deepEqual(screen(1).answers.map(x=>x.answer),['GLOBAL']);
  assert.deepEqual(screen(2).answers.map(x=>x.answer).sort(),['COMPANY','GLOBAL']);
  assert.equal(get().memory.length,2);
  el('screen-defaults').click();set('screen-salary','90000');el('saveScreening').click();await new Promise(r=>setTimeout(r,20));
  assert.equal(screen(1).defaults.salary,'90000');
  el('close').click();el('settings').click();el('screeningTab').click();
  await new Promise(r=>setImmediate(r));
  assert.equal(el('modalTitle').textContent,'Settings');
  assert.equal(el('screen-salary').value,'90000');
  assert.equal(el('screen-useVoluntary').value,'');
  assert(el('screen-privacyAcknowledgmentButton'),'Missing privacy notice preference');
  assert.equal(el('screen-privacyAcknowledgment').value,'');
  assert.equal(el('screen-requiredTerms').value,'');
  set('screen-requiredTerms','Yes');
  set('screen-privacyAcknowledgment','Yes');
  assert.equal(el('screen-useVoluntary').value,'');
  set('screen-useVoluntary','Yes');
  assert.equal(el('screen-defaults'),null);
  assert.equal(el('screeningTab').getAttribute('aria-pressed'),'true');
  set('screen-salary','95000');
  w.confirm=()=>false;
  el('shortcutsTab').click();el('screeningTab').click();
  assert.equal(el('screen-salary').value,'95000');
  el('saveScreening').click();await new Promise(r=>setImmediate(r));
  assert.equal(screen(1).defaults.salary,'95000');
  assert.equal(get().defaults.useVoluntary,'Yes');
  assert.equal(get().defaults.privacyAcknowledgment,'Yes');
  assert.equal(get().defaults.requiredTerms,'Yes');
  assert.equal(el('screen-requiredTerms').value,'Yes');
  set('screen-requiredTerms','');
  assert.equal(el('screen-privacyAcknowledgment').value,'Yes');
  set('screen-privacyAcknowledgment','');
  el('saveScreening').click();await new Promise(r=>setImmediate(r));
  assert.equal(get().defaults.privacyAcknowledgment,'');
  assert.equal(get().defaults.requiredTerms,'');
  assert.equal(el('screen-useVoluntary').value,'Yes');
  assert.equal(screen(1).use_saved_disclosures,false,'sharing is off');
  assert.equal(w.document.querySelectorAll('#screen-onsiteOptions').length,1);
  assert.equal(get().memory.length,2);
  el('boardTab').click();assert.equal(el('screen-salary'),null);
  assert.equal(el('boardTab').getAttribute('aria-pressed'),'true');
  el('screeningTab').click();el('accountTab').click();
  await new Promise(r=>setImmediate(r));
  assert.equal(el('screen-salary'),null);
  assert(!JSON.stringify([...store]).includes('PRIVATE'));

  assert.equal(batch().ready[0],ids[0]);assert(!JSON.stringify(batch()).includes('PRIVATE'));
  assert(!JSON.stringify(call('list_queue')).includes('PRIVATE'));
  assert(!fs.readFileSync(path.join(temp,'Queue-status.js'),'utf8').includes(questions[0]));
  assert(!fs.readFileSync(path.join(temp,'Internships.html'),'utf8').includes(questions[0]));
  assert.equal(screen(0).answers.length,3);
  call('get_screening_answers',{task_id:'e'.repeat(32)},true);
  fs.chmodSync(desk,0o644);call('get_batch',{},true);fs.chmodSync(desk,0o600);
  call('update_queue_status',{task_id:ids[0],status:'review'});
  assert(!get().pending[ids[0]]);assert.equal(get().memory.length,2);
  console.log('PASS private screening UI, per-role, company and global answer scopes, completion cleanup.');
  console.log('PASS batch routing, local offices, blocked applications, deduplication, privacy and stale tasks.');
}finally{w?.close();fs.rmSync(temp,{recursive:true,force:true})}})().catch(e=>{console.error(e);process.exitCode=1});
