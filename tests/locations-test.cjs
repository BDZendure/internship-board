const {JSDOM}=require('jsdom'),{indexedDB}=require('fake-indexeddb');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const root=path.join(__dirname,'preview'),file=path.join(root,'Internships.html');
const rows=['Dallas, TX','Seattle, WA','Dallas, Texas; San Diego, CA'].map((location,i)=>({
  location,url:'https://demo.wd5.myworkdayjobs.com/us/Team/job/City/role_'+i,task_id:(i+1+'').repeat(32),
  company:'Example '+i,role:'Developer',status:'draft',sequence:0,priority:'High'
}));
const libStarter=JSON.parse(fs.readFileSync(path.join(root,'Application materials/Library.js'),'utf8').split(' = ')[1].trim().slice(0,-1));
const html=fs.readFileSync(file,'utf8'),feed=JSON.parse(html.split('id="listings" type="application/json">')[1].split('</script>')[0]);
const jobs=rows.map((r,i)=>({...r,id:'demo-'+i,tier:0,seen:'2026-12-20'}));
const storage=new Map([['internship-board-v2',JSON.stringify({cards:Object.fromEntries(jobs.map(r=>[r.id,{lane:4,queueId:r.task_id}])),custom:[]})],
 ['profile-mcp-'+feed.boardId,JSON.stringify({profile:true,resume:true})]]);
const {window:w}=new JSDOM(html.replace(/(<script id="listings"[^>]*>).*?<\/script>/,'$1'+JSON.stringify({...feed,jobs})+'</script>'),{url:'file:///tmp/test.html',runScripts:'dangerously',beforeParse(win){
 Object.defineProperty(win,'localStorage',{value:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)}});
 Object.defineProperty(win,'crypto',{value:require('node:crypto').webcrypto});
 win.internshipsMac=true;win.webkit={messageHandlers:{queueMirror:{postMessage:async()=>{}}}};
 win.indexedDB=indexedDB;win.boardStarter=libStarter;win.TextEncoder=TextEncoder;win.structuredClone=structuredClone;
 win.HTMLDialogElement.prototype.showModal=function(){this.open=true};
 win.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new win.Event('close'))}
}});
const get=id=>w.document.getElementById(id);
const pdf=code=>{const buf=Buffer.from('%PDF-1.4\n'+code+'\n%%EOF');return {pdf:buf.toString('base64'),size:buf.length,name:code+'.pdf'}};
const pair={primary:{city:'Austin',state:'TX'},fallback:{city:'Los Angeles',state:'CA'}};
const profiles={personal:{firstName:'Example',city:'Los Angeles',state:'California',street:'LA only',postalCode:'90000'},employment:{},experience:[],education:[]};
const snap=()=>JSON.parse(w.queueData());
const mirror=path.join(root,'.queue-mcp.json');
const rpc=(name,i)=>JSON.parse(execFileSync('python3',[path.join(root,'queue_mcp.py')],{input:JSON.stringify({id:1,jsonrpc:'2.0',method:'tools/call',params:{name,arguments:name==='list_queue'?{}:{task_id:rows[i].task_id}}})+'\n'})).result;
const read=r=>{assert(!r.isError,r.content[0].text);return JSON.parse(r.content[0].text)};
async function publish(){const s=snap();s.details=await w.sharedDetails(s);fs.writeFileSync(mirror,JSON.stringify(s),{mode:0o600});assert(!JSON.stringify(s).includes('LA only'))}
(async()=>{try{
 for(const loc of ['TX','Austin','Dallas / Boston','Houston, US','Dallas, TX','Houston, Texas; Boston, MA','New York, NY / Austin, TX','texas, United States'])assert.equal(w.routeKey(pair,loc),'primary',loc);
 for(const loc of ['TX; CA','Austin, MN','Austin / Los Angeles','Plano, TX; San Francisco','texas / ca','Texas / California','CA, TX','US Remote','Boston, MA','TXville',''])assert.equal(w.routeKey(pair,loc),'fallback',loc);
 await w.profileRecord({revision:0,data:profiles});
 await w.libraryTransaction({...await w.libraryTransaction(),resume:pdf('west')});
 await w.documents();
 get('editLocations').click();
 for(const key of ['primary','fallback']){
  get('route-city-'+key).value=pair[key].city;
  get('route-state-'+key+'Button').click();
  const options=[...get('route-state-'+key).options];
  get('route-state-'+key+'Options').children[options.findIndex(o=>o.value===pair[key].state)].click()
 }
 get('saveLocations').click();
 async function until(condition){
   for(let i=0;i<100;i++){if(condition())return;await new Promise(r=>setTimeout(r,10))}
   assert.fail('Timed out waiting for '+condition)
 }
 await until(()=>get('resume-primary'));
 assert.equal(get('resume-fallback').querySelector('strong').textContent,'west.pdf');
 assert.equal(await w.queuedResume(rows[0].url),null);
 const upload=get('resume-primary').querySelector('input');
 Object.defineProperty(upload,'files',{value:[new w.File([Buffer.from(pdf('south').pdf,'base64')],'south.pdf',{type:'application/pdf'})]});
 upload.dispatchEvent(new w.Event('change'));
 await until(()=>get('resume-primary')?.textContent.includes('south.pdf'));
 const lib=await w.libraryTransaction();
 await w.documents();
 assert.equal(get('resume-primary').querySelector('strong').textContent,'south.pdf');
 assert.equal(get('resume-fallback').querySelector('strong').textContent,'west.pdf');
 get('close').click();
 assert.equal((await w.profileForWorkday(rows[0].url)).personal.city,'Austin');
 assert.equal((await w.profileForWorkday(rows[0].url)).personal.street,undefined);
 assert.equal((await w.profileForWorkday(rows[2].url)).personal.street,'LA only');
 assert.equal(await w.queuedResume(rows[0].url),pdf('south').pdf);
 await publish();
 for(let i=0;i<3;i++){
  const d=read(rpc('get_application_details',i));assert.equal(d.profile.personal.city,i?'Los Angeles':'Austin');
  assert.equal(d.profile.personal.state,i?'CA':'TX'); assert.equal(d.resume_available,true);
  const staged=read(rpc('prepare_resume',i));assert.equal(fs.readFileSync(staged.resume_path).toString('base64'),pdf(i?'west':'south').pdf);
  read(rpc('release_resume',i))
 }
 await w.openProfile('addresses');
 assert.equal(get('profile-fallback-street').value,'LA only');
 const street=get('profile-primary-street');assert.equal(street.value,'');
 street.value='Austin only';street.dispatchEvent(new w.Event('input'));get('saveProfile').click();
 await until(()=>get('profile-primary-street')!==street);
 assert.equal((await w.profileForWorkday(rows[0].url)).personal.street,'Austin only');
 assert.equal((await w.profileForWorkday(rows[1].url)).personal.street,'LA only');
 await assert.rejects(w.profileForWorkday('https://invalid.example'));
 await publish();
 assert.equal(read(rpc('get_application_details',0)).profile.personal.street,'Austin only');
 assert.equal(read(rpc('get_application_details',1)).profile.personal.street,'LA only');
 w.selectJob(jobs[0].id);
 await until(()=>get('applicationProfileButton'));
 assert.ok(get('applicationProfileButton'),'Queue card should provide a profile override');
 const choose=index=>{
   get('applicationProfileButton').click();
   get('applicationProfileOptions').children[index].click()
 };
 assert.match(get('applicationProfileButton').textContent,/Auto.*Austin/);
 choose(2);
 assert.equal(JSON.parse(storage.get('internship-board-v2')).cards[jobs[0].id].profileOverride,'fallback');
 assert.equal((await w.profileForWorkday(rows[0].url)).personal.street,'LA only');
 assert.equal(await w.queuedResume(rows[0].url),pdf('west').pdf);
 await publish();
 const listing=read(rpc('list_queue')).roles.find(t=>t.task_id===rows[0].task_id);
 assert.equal(listing.application_profile,'Los Angeles, CA');assert(listing.resume_available);
 assert(!JSON.stringify(listing).includes('LA only'));
 assert.equal(read(rpc('get_application_details',0)).profile.personal.street,'LA only');
 const staged=read(rpc('prepare_resume',0));
 assert.equal(fs.readFileSync(staged.resume_path).toString('base64'),pdf('west').pdf);
 read(rpc('release_resume',0));
 assert(!snap().roles.find(t=>t.task_id===rows[1].task_id).profileOverride);
 choose(0);assert.equal(await w.queuedResume(rows[0].url),pdf('south').pdf);
 const data={version:2,board:feed.boardId,created:Date.now(),files:true,attach:true,roles:rows.map(({task_id,company,role,url,location})=>({job:'custom-'+task_id,task:task_id,listing:{company,role,url,location}}))};
 const batch={...data,materials:await w.protectMaterials(data,lib)};
 fs.writeFileSync(path.join(root,'Internships-'+data.board+'-'+data.created+'.json'),JSON.stringify(batch));
 const ready=JSON.parse(execFileSync('python3',[path.join(root,'read_queue.py'),'--prepare','--created',String(data.created)]));
 for(const [i,row] of ready.pending.entries())assert.equal(fs.readFileSync(row.resume_path).toString('base64'),pdf(i?'west':'south').pdf);
 const backup=w.boardSnapshot(lib);assert(!backup.includes('LA only'));assert.equal(w.readSnapshot(backup).materials.regionalResume.pdf,pdf('south').pdf);
 assert.throws(()=>w.protectMaterials(data,{...lib,regionalResume:null}),/missing PDF/);
 await w.libraryTransaction({...lib,regionalResume:null});await publish();
 assert.equal(read(rpc('list_queue')).roles.find(t=>t.task_id===rows[0].task_id).resume_available,false);
 assert(!read(rpc('get_application_details',0)).resume_available);assert(rpc('prepare_resume',0).isError);
 assert.equal(await w.queuedResume(rows[0].url),null);
 assert(read(rpc('get_application_details',1)).resume_available);
 console.log('PASS location matching, private address isolation, routed PDF staging, portal selection and missing-file handling.');
}finally{fs.rmSync(mirror,{force:true});w.close()}})().catch(e=>{console.error(e);process.exitCode=1});
