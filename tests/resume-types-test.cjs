const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {JSDOM}=require('jsdom'),{IDBFactory}=require('fake-indexeddb');
const root=path.join(__dirname,'preview'),page=fs.readFileSync(path.join(root,'Internships.html'),'utf8');
const feed=JSON.parse(page.split('id="listings" type="application/json">')[1].split('</script>')[0]);
const roles=['AI Platform Intern','Machine-Learning Engineer','Software Engineer','Mail Systems Intern'];
const locations=['Dallas, TX','Austin, TX / Irvine, CA','Austin, TX','NYC'];
const jobs=roles.map((role,i)=>({...feed.jobs[i],role,location:locations[i],id:'custom-'+String(i+1).repeat(32)}));
const task=i=>String(i+1).repeat(32);
const key='internship-board-v2',mirror=path.join(root,'.queue-mcp.json');
const starter=JSON.parse(fs.readFileSync(path.join(root,'Application materials/Library.js'),'utf8').split(' = ')[1].trim().slice(0,-1));
const {window:w}=new JSDOM(page,{url:'https://board.example/',runScripts:'dangerously',beforeParse(win){
  win.internshipsMac=win.internshipsUniversal=true;win.structuredClone=structuredClone;
  win.indexedDB=new IDBFactory();win.boardStarter=starter;win.TextEncoder=TextEncoder;
  Object.defineProperty(win,'crypto',{value:require('node:crypto').webcrypto});
  win.localStorage.setItem(key,JSON.stringify({custom:jobs,cards:Object.fromEntries(jobs.map((j,i)=>[j.id,{lane:4,queueId:task(i)}])),selected:jobs[0].id}));
  win.localStorage.setItem('profile-mcp-'+feed.boardId,JSON.stringify({profile:true,resume:true,transcript:true}));
  win.webkit={messageHandlers:{queueMirror:{postMessage:async()=>true},localBrowser:{postMessage:async()=>({sessions:{},requests:[]})}}};
  win.HTMLDialogElement.prototype.showModal=function(){this.open=true};
  win.HTMLDialogElement.prototype.close=function(){this.open=false};
  win.confirm=()=>true
}});
const get=id=>w.document.getElementById(id);
const pdf=name=>{const buf=Buffer.from('%PDF-1.4\n'+name+'\n%%EOF');return {name:name+'.pdf',pdf:buf.toString('base64'),size:buf.length}};
const regions={primary:{city:'Austin',state:'TX'},fallback:{city:'Los Angeles',state:'CA'}};
const rpc=(name,i)=>JSON.parse(execFileSync('python3',[path.join(root,'queue_mcp.py')],{input:JSON.stringify({id:1,jsonrpc:'2.0',method:'tools/call',params:{name,arguments:i==null?{}:{task_id:task(i)}}})+'\n'})).result;
const result=r=>{assert(!r.isError,r.content[0].text);return JSON.parse(r.content[0].text)};
async function publish(){
  const s=JSON.parse(w.queueData());s.details=await w.sharedDetails(s);
  fs.writeFileSync(mirror,JSON.stringify(s),{mode:0o600})
}
async function until(f){
  for(let i=0;i<150;i++){if(f())return;await new Promise(resolve=>setTimeout(resolve,10))}
  assert.fail('Timed out on '+f)
}
function choose(id,value){
  get(id+'Button').click();
  get(id+'Options').children[[...get(id).options].findIndex(o=>o.value===value)].click()
}
const upload=async(city,name)=>{
  w.webkit.messageHandlers.resumePicker={postMessage:async()=>pdf(name)};
  get('resume-'+city).querySelector('button.solid').click();
  await until(()=>get('resume-'+city)?.textContent.includes(name+'.pdf'))
};
(async()=>{try{
  await w.libraryTransaction({revision:0,regions,answers:[],resume:pdf('general-ca'),regionalResume:pdf('general-tx')});
  const transcript=await w.transcriptTransaction({revision:0,file:pdf('one-transcript')});
  const checkTranscript=async()=>{
    assert.equal(w.document.querySelectorAll('.transcriptEntry').length,1);
    assert.match(get('transcriptPDF').textContent,/one-transcript.pdf/);
    assert.deepEqual(await w.transcriptTransaction(),structuredClone(transcript))
  };
  await w.documents();
  await checkTranscript();
  assert(get('addResumeType'),'Documents must offer a separate résumé type per role');
  get('addResumeType').click();get('aiPreset').click();get('saveResumeType').click();
  await until(()=>get('resume-primary'));
  assert.match(get('resume-primary').textContent,/Drop your/);
  await upload('primary','ai-tx');
  assert.equal(await w.queuedResume(jobs[1].url,task(1)),null,'No cross-city or general fallback');
  await publish();
  assert.equal(result(rpc('get_application_details',1)).resume_available,false);
  assert(rpc('prepare_resume',1).isError);
  await upload('fallback','ai-ca');
  await checkTranscript();
  const lib=await w.libraryTransaction(),ai=lib.resumeTypes[0];
  assert.equal(lib.resume.name,'general-ca.pdf');assert.equal(lib.regionalResume.name,'general-tx.pdf');
  assert.equal(ai.name,'AI / ML');
  assert.equal(w.matchResumeType(lib,'Large Language Model Engineer'),ai.id);
  assert.equal(w.matchResumeType(lib,'Platform Maintainer'),'general');
  assert.equal(w.matchResumeType(lib,'MAIL infrastructure'),'general');
  assert.equal(w.matchResumeType(lib,'Computer Vision Intern'),ai.id);
  const {resumes}=w.regionalFiles(lib,[jobs[0]]);
  assert.deepEqual(Object.values(resumes),[pdf('ai-tx').pdf],'Never share unselected PDFs');
  const manual={id:'f'.repeat(32),name:'Special Projects',keywords:[],files:{}};
  assert.equal(w.resumeRoute({...lib,resumeTypes:[manual]},jobs[0]).type,'general');
  assert.equal(w.resumeRoute({...lib,resumeTypes:[manual]},{...jobs[0],resumeOverride:manual.id}).type,manual.id);
  await publish();
  const list=result(rpc('list_queue')).roles;
  const names=['ai-tx','ai-ca','general-tx','general-ca'];
  for(const [i,name] of names.entries()){
    const row=list.find(r=>r.task_id===task(i));
    assert.equal(row.resume_type,i<2?'AI / ML':'General SWE');
    const details=result(rpc('get_application_details',i));
    assert.equal(details.resume_type,row.resume_type);
    assert.equal(details.profile.personal.state,i%2?'CA':'TX');
    assert.equal(await w.queuedResume(jobs[i].url,task(i)),pdf(name).pdf);
    assert.equal(await w.queuedTranscript(jobs[i].url,task(i)),transcript.file.pdf);
    const staged=result(rpc('prepare_resume',i));
    assert.equal(fs.readFileSync(staged.resume_path).toString('base64'),pdf(name).pdf);
    result(rpc('release_resume',i))
  }
  const data={version:2,board:feed.boardId,created:Date.now(),files:true,attach:true,
    roles:jobs.map(({id,company,role,url,location},i)=>({job:id,task:task(i),listing:{company,role,url,location}}))};
  const packet={...data,materials:await w.protectMaterials(data,lib)};
  const file=path.join(root,'Internships-'+data.board+'-'+data.created+'.json');
  fs.writeFileSync(file,JSON.stringify(packet));
  const ready=JSON.parse(execFileSync('python3',[path.join(root,'read_queue.py'),'--prepare','--created',String(data.created)]));
  fs.unlinkSync(file);
  for(const [i,row] of ready.pending.entries())assert.equal(fs.readFileSync(row.resume_path).toString('base64'),pdf(names[i]).pdf);
  const full=w.boardSnapshot(lib);
  assert(!full.includes('one-transcript'));
  assert.equal(w.readSnapshot(full).materials.resumeTypes[0].files.primary.name,'ai-tx.pdf');
  assert.throws(()=>w.readSnapshot(full.replace(ai.id,'../../bad')));
  assert(!w.boardSnapshot().includes('ai-tx.pdf'));
  get('close').click();w.selectJob(jobs[0].id);await until(()=>get('applicationResumeButton'));
  assert.match(get('applicationResumeButton').textContent,/Automatic.*AI/);
  choose('applicationResume','general');
  assert.equal(await w.queuedResume(jobs[0].url,task(0)),pdf('general-tx').pdf);
  choose('applicationProfile','fallback');
  assert.equal(await w.queuedResume(jobs[0].url,task(0)),pdf('general-ca').pdf);
  choose('applicationResume','');
  assert.equal(await w.queuedResume(jobs[0].url,task(0)),pdf('ai-ca').pdf);
  assert.equal((await w.profileForWorkday(jobs[0].url)).personal.city,'Los Angeles');
  choose('applicationProfile','');
  await w.documents();get('addResumeType').click();
  get('resumeTypeName').value='Systems';get('resumeKeywords').value='systems, infrastructure';
  get('saveResumeType').click();await until(()=>get('resume-primary'));
  assert.equal(await w.queuedResume(jobs[3].url,task(3)),null);
  assert.equal(w.matchResumeType(await w.libraryTransaction(),'AI infrastructure intern'),ai.id,'Longest title phrase wins');
  await upload('fallback','systems-ca');
  assert.equal(await w.queuedResume(jobs[3].url,task(3)),pdf('systems-ca').pdf);
  await checkTranscript();
  get('editResumeType').click();
  get('resumeTypeName').value='Systems engineering';get('saveResumeType').click();
  await until(()=>get('editResumeType'));
  assert.equal(await w.queuedResume(jobs[3].url,task(3)),pdf('systems-ca').pdf);
  await checkTranscript();
  get('editResumeType').click();get('removeResumeType').click();
  await until(()=>get('resume-primary'));
  assert.equal(await w.queuedResume(jobs[3].url,task(3)),pdf('general-ca').pdf);
  await checkTranscript();
  get('close').click();
  const imports=[];
  w.webkit.messageHandlers.resumeText={postMessage:async pdf=>{imports.push(pdf);return 'Test';}};
  await w.openProfile();
  w.document.querySelector('.profileImport').click();
  await until(()=>w.document.querySelector('.pfImporter button[title="ai-tx.pdf"]'));
  const sources=[...w.document.querySelectorAll('.pfImporter button[title$=".pdf"]')];
  assert.equal(sources.length,4);
  assert(!sources.some(button=>button.title.includes('transcript')));
  assert.deepEqual(imports,[]);
  sources.find(button=>button.title==='ai-tx.pdf').click();
  assert.deepEqual(imports,[pdf('ai-tx').pdf]);
  get('close').click();
  const current=await w.libraryTransaction();
  await w.profileRecord({revision:0,data:{personal:{city:'Seattle',state:'WA'},employment:{},education:[],experience:[]}});
  await w.libraryTransaction({...current,regions:null,regionalResume:null});
  await publish();
  const unlinked=result(rpc('get_application_details',0));
  assert.equal(unlinked.profile.personal.city,'Seattle');
  assert.equal(unlinked.resume_type,'AI / ML');
  assert.equal(await w.queuedResume(jobs[0].url,task(0)),pdf('ai-ca').pdf);
  assert.equal(w.publishSettings({profile:true,resume:false}),true);
  await publish();
  assert(!result(rpc('list_queue')).roles.some(row=>row.resume_type));
  assert.equal(await w.queuedResume(jobs[0].url,task(0)),null);
  assert(rpc('prepare_resume',0).isError);
  console.log('PASS role and city résumé matching, independent overrides, missing PDFs, backups, MCP and queue exports.');
}finally{w.close();fs.rmSync(mirror,{force:true})}})().catch(err=>{console.error(err);process.exitCode=1});
