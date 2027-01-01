// Drive the real board, capture the native boundary, and send JSON-RPC to the built helper.
const {JSDOM}=require('jsdom');
const {indexedDB}=require('fake-indexeddb');
const fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const tmp=fs.mkdtempSync(path.join(__dirname,'mcp-')),src=path.join(__dirname,'preview');
const file=path.join(tmp,'Internships.html'),mirror=path.join(tmp,'.queue-mcp.json');
const key='internship-board-v2',storage=new Map();
let w,calls=0,downloads=0;
const state=()=>JSON.parse(storage.get(key));
const tool=(name,args={})=>({method:'tools/call',params:{name,arguments:args}});
const list=()=>tool('list_queue');
const result=reply=>JSON.parse(reply.result.content[0].text);
function send(...requests){
  const input=requests.map((request,id)=>JSON.stringify({jsonrpc:'2.0',id,...request})).join('\n')+'\n';
  return execFileSync('python3',[path.join(tmp,'queue_mcp.py')],{input,encoding:'utf8'})
    .trim().split('\n').map(x=>JSON.parse(x))
}
function open(){
  const dom=new JSDOM(fs.readFileSync(file,'utf8'),{pretendToBeVisual:true,runScripts:'dangerously',url:'file:///tmp/Internships.html',beforeParse(win){
    win.structuredClone=structuredClone;win.TextEncoder=TextEncoder;
    win.boardStarter=JSON.parse(fs.readFileSync(path.join(src,'Application materials/Library.js'),'utf8').split(' = ')[1].trim().slice(0,-1));
    Object.defineProperty(win,'crypto',{value:require('node:crypto').webcrypto});win.internshipsMac=true;win.indexedDB=indexedDB;
    Object.defineProperty(win,'localStorage',{value:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)}});
    win.webkit={messageHandlers:{
      screening:{postMessage:async()=>fs.readFileSync(path.join(tmp,'.screening.json'),'utf8')},
      localBrowser:{postMessage:async()=>({sessions:{}})},
      queueMirror:{postMessage:async value=>{
      calls++;
      if(!value)fs.rmSync(mirror,{force:true});
      else fs.writeFileSync(mirror,value,{mode:0o600})
    }}}};
    win.HTMLDialogElement.prototype.showModal=function(){this.open=true};
    win.HTMLDialogElement.prototype.close=function(){this.open=false};
    win.HTMLAnchorElement.prototype.click=function(){downloads++}
  }});
  w=dom.window
}
(async()=>{try{
  for(const f of ['queue_mcp.py','public_url.py','board_status.py','read_queue.py','Internships.html'])fs.copyFileSync(path.join(src,f),path.join(tmp,f));
  fs.copyFileSync(path.join(src,'open_materials.cjs'),path.join(tmp,'open_materials.cjs'));
  fs.cpSync(path.join(src,'Application materials'),path.join(tmp,'Application materials'),{recursive:true});
  const [init,catalog,missing]=send({method:'initialize',params:{protocolVersion:'2025-06-18'}},
    {method:'notifications/initialized',id:undefined},{method:'tools/list'},list());
  assert.equal(init.result.protocolVersion,'2025-06-18');
  assert.deepEqual(catalog.result.tools.map(t=>t.name),['list_queue','get_application_details','check_application_history','search_saved_answers','prepare_resume','release_resume','update_queue_status','mark_applied','get_batch','get_screening_answers','request_input','browser_status','control_browser','application_form']);
  assert.equal(missing.result.isError,true);
  const custom={company:'Demo',role:'Intern',location:'Boston',tier:0,id:'custom-2',seen:'2026-12-20',
    url:'https://example.org/post?gh_jid=101&token=SECRET#SECRET',why:'SECRET'};
  storage.set(key,JSON.stringify({cards:{'custom-2':{lane:4,notes:'SECRET'},'demo-0':{lane:1},prior:{lane:2}},custom:[custom,{...custom,id:'prior',url:'https://example.org/prior'}]}));
  open();
  assert(!fs.readFileSync(mirror,'utf8').includes('SECRET'));
  const first=result(send(list())[0]);
  assert.equal(first.count,1);
  assert.equal(first.roles[0].url,'https://example.org/post?gh_jid=101');
  const cubist='https://careers.point72.com/CSJobDetail?jobCode=CSS-123';
  assert.equal(w.publicLink(cubist+'&token=SECRET'),cubist);
  assert.equal(w.publicLink('https://example.org/job?jobCode=SECRET'),'https://example.org/job');
  const old=first.roles[0].task_id;
  w.persist();assert.equal(calls,1);
  w.move('custom-2',1);w.move('custom-2',4);
  assert(send(tool('mark_applied',{task_id:old,receipt_confirmed:true}))[0].result.isError);
  w.document.getElementById('queue').click();
  const items=[...w.document.querySelectorAll('.queueItem')];
  items.find(row=>row.textContent.includes('Example 0')).querySelector('input').click();
  const buttons=[...w.document.querySelectorAll('dialog button')];
  assert(buttons.find(el=>el.textContent==='Save queue').hidden);
  buttons.find(el=>el.textContent==='Update queue').click();
  assert.equal(downloads,0);
  const next=result(send(list())[0]);
  assert.equal(next.count,2);
  const task_id=next.roles.find(j=>j.company==='Demo').task_id;
  assert.notEqual(task_id,old);
  const other=next.roles.find(j=>j.company!=='Demo').task_id;
  const details=(sections,id=task_id)=>tool('get_application_details',{task_id:id,...(sections===undefined?{}:{sections})});
  const waitFor=async f=>{
    for(let n=0;n<150;n++){if(f())return;await new Promise(r=>setTimeout(r,10))}
    assert.fail('Profile sync timed out')
  };
  const snap=()=>JSON.parse(fs.readFileSync(mirror,'utf8'));
  const form=catalog.result.tools.find(t=>t.name==='application_form');
  assert(form.inputSchema.properties.action.enum.includes('attach_transcript'));
  assert(form.inputSchema.properties.action.enum.includes('advance'));
  assert(form.inputSchema.properties.action.enum.includes('acknowledge_privacy'));
  assert(form.inputSchema.properties.action.enum.includes('accept_terms'));
  assert(form.inputSchema.properties.action.enum.includes('fill_disability_identity'));
  const original=snap();
  // Exercise the actual JSON-RPC boundary with a generic public posting. The
  // board alone can supply a destination, never an application's MCP caller.
  const live=path.join(tmp,'.browser-live.json');
  const heartbeat={board:original.board,instance:require('node:crypto').randomUUID(),sessions:{},agentVersion:1};
  const statusRequest=tool('browser_status',{task_id:other});
  const publish=version=>fs.writeFileSync(live,JSON.stringify({...heartbeat,universalVersion:version}),{mode:0o600});
  const changeLink=url=>{
    const snapshot=structuredClone(original);
    const row=snapshot.roles.find(r=>r.task_id===other);
    row.application_url=row.url=url;
    fs.writeFileSync(mirror,JSON.stringify(snapshot));
    return send(details([],other),statusRequest).map(result)
  };
  publish(1);
  for(const link of ['https://careers.example.org/JobDetail?jobId=100','#/jobs/234','?job=intern&reqId=543#apply'].map(s=>s.startsWith('https')?s:'https://example.org/'+s)){
    const [posting,status]=changeLink(link);
    assert.equal(posting.application.application_url,link);
    assert.equal(status.universal_browser,true);
    assert.equal(status.supported,true);
    assert.equal(status.form_control,true);
    assert.equal(status.workday_auth,false)
  }
  publish(undefined);
  assert.equal(result(send(statusRequest)[0]).supported,false);
  publish(1);
  for(const bad of ['file:///tmp/job','http://example.org/jobs','https://user:pass@example.org/',
    'https://example.org:9443/jobs','https://example.org:xyz/','https://[::1]/','https://[::1',
    'https://127.0.0.1','https://0x7f.0x1','https://2130706433','https://x.local','https://localhost/',
    'https://x.localhost/job','https://portal.internal/','https://home.arpa/','https://printer.home.arpa/',
    'https://x..org/jobs','https://example.org\\@private/','https://exa\nmple.org',
    'https://example.org/'+'a'.repeat(8192)]){
    const [posting,status]=changeLink(bad);
    assert.equal(posting.application.application_url,null,bad);
    assert.equal(posting.application.url,'',bad);
    assert.equal(status.supported,false,bad);
    assert.equal(status.form_control,false,bad);
    assert(send(tool('control_browser',{task_id:other,action:'prepare'}))[0].result.isError)
  }
  fs.rmSync(live);
  for(const available of [true,false,'private-transcript.pdf']){
    fs.writeFileSync(mirror,JSON.stringify({...original,transcript_available:available}));
    const [queue,posting,status]=send(list(),details([]),tool('browser_status',{task_id})).map(result);
    for(const entry of [...queue.roles,posting,status]){
      assert.equal(entry.transcript_available,available===true);
      assert(!JSON.stringify(entry).includes('private-transcript.pdf'));
    }
    assert.equal(status.transcript_attachment,false);
  }
  fs.writeFileSync(mirror,JSON.stringify(original));
  assert.equal(result(send(details([]))[0]).transcript_available,false);
  assert.equal(catalog.result.tools[1].annotations.readOnlyHint,true);
  assert.deepEqual(result(send(details())[0]).profile,{});
  for(const invalid of [details(['password']),details(null),details('personal'),details(['experience','experience']),details([],old),tool('get_application_details',{task_id,path:'/tmp'})]){
    assert(send(invalid)[0].result.isError);
  }
  const personal={firstName:'Fixture',middleName:'M',lastName:'Applicant',phone:'555-0100',password:'EXCLUDED'};
  const voluntary={disability:'TEST PRIVATE',activeMilitary:'No',
     transgender:'Prefer not to answer',sexualOrientation:'TEST PRIVATE 2',race:'Southeast Asian'};
  const employment={authorization:'Yes',currentDisability:'Yes',...voluntary};
  const profile={personal,employment,experience:[{employer:'Employer A',login:'EXCLUDED'}],education:[{school:'Example',graduation:'2027-05'}]};
  await w.profileRecord({revision:0,data:profile});
  storage.set('workday-link-'+snap().board+'-custom-2','https://demo.wd1.myworkdayjobs.com/us/Career/job/City/Dev_21?token=SECRET');
  w.persist();
  w.settings('board');
  const toggle=id=>w.document.getElementById(id).click();
  toggle('shareProfile');
  await waitFor(()=>snap().details?.materials);
  const firstRead=result(send(details())[0]);
  assert.equal(firstRead.application.application_url,'https://demo.wd1.myworkdayjobs.com/us/Career/job/City/Dev_21');
  assert.equal(firstRead.profile.personal.firstName,'Fixture');
  assert.equal(firstRead.profile.education[0].graduation,'2027-05');
  assert.equal(firstRead.profile.experience[0].employer,'Employer A');
  assert(!firstRead.profile.employment&&!firstRead.profile.demographics);
  assert(!JSON.stringify(firstRead).includes('EXCLUDED'));
  assert.deepEqual(result(send(details(['employment','demographics']))[0]).profile,{});
  assert.deepEqual(Object.keys(result(send(details(['education']))[0]).profile),['education']);
  assert.deepEqual(result(send(details([]))[0]).profile,{});
  assert(!JSON.stringify(send(list())).includes('Fixture'));
  toggle('shareEmployment');
  await waitFor(()=>snap().details?.sections.includes('employment'));
  const eligibility=result(send(details(['employment','demographics']))[0]);
  assert.deepEqual(eligibility.profile,{employment:{authorization:'Yes'}});
  assert(!eligibility.inferred_answers);
  toggle('shareDemographics');
  await waitFor(()=>snap().details?.sections.includes('demographics'));
  assert(!JSON.stringify(result(send(details())[0])).includes('TEST PRIVATE'));
  assert.equal(result(send(details(['demographics']))[0]).profile.demographics.disability,'TEST PRIVATE');
  const disclosureMode=()=>result(send(details([]))[0]).use_saved_disclosures;
  assert.equal(disclosureMode(),false,'sharing is separate from automatic use');
  const desk=path.join(tmp,'.screening.json');
  const saveMode=mode=>fs.writeFileSync(desk,JSON.stringify({board:snap().board,revision:1,
    defaults:{useVoluntary:mode,veteran:'No',privacyAcknowledgment:'Yes',requiredTerms:mode},pending:{},memory:[]}),{mode:0o600});
  saveMode('Yes');
  {
   assert.equal(await w.browserAgentTarget(task_id,'fill_disability_identity'),null,'duplicate posting');
   storage.set('workday-link-'+snap().board+'-demo-0','https://demo.wd1.myworkdayjobs.com/us/Career/job/City/Dev_22');
   const target=await w.browserAgentTarget(other,'fill_disability_identity');
   assert.equal(target?.identityName,'Fixture M Applicant');
   assert.equal(await w.disabilityFormName({firstName:' Example ',lastName:' Applicant '}),'Example Applicant');
   assert.equal(await w.disabilityFormName({firstName:'Example'}),'');
   assert(!JSON.stringify(target).includes('TEST PRIVATE'));
   assert(!w.browserAgentTarget(other,'inspect').identityName);
   const extra=result(send(details(['demographics']))[0]);
   assert.deepEqual(extra.profile.demographics,voluntary);
   assert.deepEqual(extra.inferred_answers.demographics,{raceGeneral:'Asian',veteran:'Not a protected veteran',militaryVeteran:'No',veteranOrActiveMilitary:'No'});
   assert(!result(send(details())[0]).inferred_answers);
   const screen=result(send(tool('get_screening_answers',{task_id}))[0]);
   assert.equal(screen.privacy_acknowledgment_enabled,true);
   assert.equal(screen.required_terms_enabled,true);
   assert(!/TEST PRIVATE|Asian"/.test(JSON.stringify(screen)));
  }
  assert.equal(disclosureMode(),true);
  assert.equal(result(send(tool('get_screening_answers',{task_id}))[0]).use_saved_disclosures,true);
  assert(!/TEST PRIVATE|Asian"/.test(JSON.stringify(send(list(),details(),details([])))));
  saveMode('');assert.equal(disclosureMode(),false);
  assert.equal(await w.browserAgentTarget(other,'fill_disability_identity'),null);
  storage.delete('workday-link-'+snap().board+'-demo-0');
  assert.equal(result(send(tool('get_screening_answers',{task_id}))[0]).required_terms_enabled,false);
  assert(!result(send(details(['demographics']))[0]).inferred_answers);
  saveMode('Yes');
  assert(!/EXCLUDED|TEST PRIVATE|Asian"|555-0100|Employer A|SECRET/.test(fs.readFileSync(mirror,'utf8')));
  const good=snap(),tampered=structuredClone(good);
  tampered.details.materials.body='AAAA';
  fs.writeFileSync(mirror,JSON.stringify(tampered));
  assert(send(details())[0].result.isError);assert.equal(result(send(list())[0]).count,2);
  fs.writeFileSync(mirror,JSON.stringify(good));
  toggle('shareProfile');
  assert(!snap().details);
  assert.equal(disclosureMode(),false,'sharing off overrides the preference');
  const unshared=result(send(details(['demographics']))[0]);
  assert.deepEqual(unshared.profile,{});
  assert(!unshared.inferred_answers);
  toggle('shareProfile');
  await waitFor(()=>snap().details?.materials);
  assert.deepEqual(snap().details.sections,['personal','experience','education']);
  const edit=w.document.getElementById('profile');
  w.document.getElementById('modal').close();edit.click();
  await waitFor(()=>w.document.getElementById('profile-firstName'));
  const field=w.document.getElementById('profile-firstName');
  field.value='Updated';field.dispatchEvent(new w.Event('input'));
  const rev=snap().details.revision;
  w.document.getElementById('saveProfile').click();
  await waitFor(()=>snap().details?.revision===rev+1);
  assert.equal(result(send(details(['personal']))[0]).profile.personal.firstName,'Updated');
  w.document.getElementById('modal').close();
  const lookup=query=>tool('search_saved_answers',{task_id,query}),pdf=tool('prepare_resume',{task_id}),release=tool('release_resume',{task_id});
  const history=tool('check_application_history',{task_id});
  const prior=result(send(history)[0]);
  assert.equal(prior.possible_duplicate,true);assert.equal(prior.applied_same_title,true);
  assert.equal(prior.applied_same_link,false);assert.equal(prior.applied_at_company,1);
  assert.equal(result(send(tool('check_application_history',{task_id:other}))[0]).possible_duplicate,false);
  const samplePDF=Buffer.from('%PDF-1.4\nSYNTHETIC ONLY\n%%EOF');
  const lib=await w.libraryTransaction();
  await w.libraryTransaction({...lib,answers:[{question:'Describe distributed systems',answer:'SYNTHETIC ONLY.',source:'Demo'},{question:'React?',answer:'Different',source:'Other'}],
    resume:{pdf:samplePDF.toString('base64'),name:'Reference.pdf',size:samplePDF.length}});
  assert(send(lookup('distributed'),pdf).every(r=>r.result.isError));
  w.settings('board');toggle('shareAnswers');toggle('shareResume');
  await waitFor(()=>snap().details?.resume&&snap().details?.answers);
  const portal=firstRead.application.application_url;
  assert.equal(await w.queuedResume(portal),samplePDF.toString('base64'));
  assert.equal(await w.queuedResume(portal.replace('Dev_21','Other_22')),null);
  const [hit,empty,invalid,fileReply]=send(lookup('distributed systems'),lookup('nonexistent'),lookup(' '),pdf);
  assert.equal(result(hit).matches.length,1);
  assert.equal(result(hit).matches[0].answer,'SYNTHETIC ONLY.');
  assert.equal(result(empty).matches.length,0);assert(invalid.result.isError);
  assert(!fs.readFileSync(mirror,'utf8').includes('SYNTHETIC ONLY'));
  assert(!JSON.stringify(send(details(),list())).includes('SYNTHETIC ONLY'));
  const staged=result(fileReply).resume_path;
  assert.equal(path.basename(staged),'Resume.pdf');assert.equal(fs.statSync(staged).mode&0o077,0);
  assert(fs.readFileSync(staged).equals(samplePDF));assert.equal(result(send(pdf)[0]).resume_path,staged);
  toggle('shareResume');toggle('shareAnswers');
  await waitFor(()=>snap().details?.materials&&!snap().details.resume);
  assert.equal(await w.queuedResume(portal),null);
  assert(send(lookup('distributed'),pdf).every(r=>r.result.isError));
  assert.equal(result(send(release)[0]).removed,true);assert(!fs.existsSync(staged));
  assert.equal(result(send(release)[0]).removed,false);
  w.document.getElementById('modal').close();
  const checkpoint=tool('update_queue_status',{task_id,status:'blocked',step:'experience',blocker:'missing_information'});
  assert(send(tool('update_queue_status',{task_id,status:'blocked',blocker:'some private text'}))[0].result.isError);
  assert(send(tool('update_queue_status',{task_id,status:'review',blocker:'sign_in'}))[0].result.isError);
  const [saved,readback]=send(checkpoint,details([]));
  assert.equal(result(saved).step,'experience');assert.equal(result(readback).application.blocker,'missing_information');
  const poll=()=>w.eval(fs.readFileSync(path.join(tmp,'Queue-status.js'),'utf8'));
  poll();
  assert.equal(state().cards[custom.id].task.blocker,'missing_information');
  assert.equal(state().cards[custom.id].task.step,'experience');
  const report=status=>tool('update_queue_status',{task_id,status});
  const apply=value=>tool('mark_applied',{task_id,receipt_confirmed:value});
  const responses=send(report('confirmed'),apply(false),apply('true'),tool('mark_applied',{task_id}),
    tool('list_queue',{include_notes:true}),tool('read_files'),report('blocked'),report('review'),list());
  assert(responses.slice(0,6).every(r=>r.result.isError));
  assert.equal(result(responses[6]).column,'Queue');
  assert.equal(result(responses[8]).roles.find(r=>r.task_id===task_id).status,'review');
  poll();
  assert.equal(state().cards[custom.id].task.state,'review');
  const [done,stale,after]=send(apply(true),report('review'),list());
  assert(send(history,pdf,lookup('systems')).every(r=>r.result.isError));
  assert(send(details())[0].result.isError);
  assert.equal(result(done).column,'Applied');assert(stale.result.isError);
  assert.deepEqual(result(after).roles.map(r=>r.task_id),[other]);
  poll();
  assert.equal(state().cards[custom.id].lane,2);assert.equal(state().cards[custom.id].notes,'SECRET');
  assert.equal(state().cards['demo-0'].lane,4);
  w.close();open();
  assert.equal(state().cards[custom.id].lane,2);
  await waitFor(()=>snap().details?.materials);
  fs.chmodSync(mirror,0o644);assert(send(list())[0].result.isError);
  fs.chmodSync(mirror,0o600);
  const data=JSON.parse(fs.readFileSync(mirror));
  fs.writeFileSync(mirror,JSON.stringify({...data,board:'f'.repeat(24)}));assert(send(list())[0].result.isError);
  w.settings('board');w.document.getElementById('localQueue').click();
  assert(!fs.existsSync(mirror));assert(send(list())[0].result.isError);
  console.log('PASS MCP negotiation, queue selection, no downloads, privacy, stale IDs, review, confirmation, reload and disconnect.');
}finally{w?.close();fs.rmSync(tmp,{recursive:true,force:true})}})().catch(e=>{console.error(e);process.exitCode=1})
