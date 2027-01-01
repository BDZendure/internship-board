const assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require('jsdom'),{indexedDB}=require('fake-indexeddb');
const page=fs.readFileSync(__dirname+'/preview/Internships.html','utf8');
const feed=JSON.parse(page.split('id="listings" type="application/json">')[1].split('</script>')[0]);
const task='1'.repeat(32),publicURL='https://careers.example.org/site/jobs?jobId=1234';
const address=publicURL+'&lang=en&state=PRIVATE#/form/PRIVATE';
const role={id:'custom-1',company:'Example',role:'Developer',location:'Austin, TX',tier:0,seen:'2026-12-20',url:address};
const wait=()=>new Promise(resolve=>setImmediate(resolve));
async function check({legacy=false,duplicate=false,offline=false}={}){
 const actions=[],active={},mirrors=[];
 const model={custom:[role],cards:{[role.id]:{lane:4,queueId:task}},selected:role.id};
 if(duplicate){
   model.custom.push({...role,id:'custom-2',location:'Chicago, IL',url:'https://careers.example.org/site/jobs?jobId=456'});
   model.cards['custom-2']={lane:4,queueId:'2'.repeat(32)}
 }
 const {window:w}=new JSDOM(page,{url:'https://board.example/',runScripts:'dangerously',beforeParse(win){
   win.structuredClone=structuredClone;win.indexedDB=indexedDB;win.internshipsMac=true;
   win.internshipsTesla=true;win.internshipsUniversal=!legacy;
   win.localStorage.setItem('internship-board-v2',JSON.stringify(model));
   win.localStorage.setItem('profile-mcp-'+feed.boardId,JSON.stringify({profile:true,resume:true,transcript:true}));
   if(offline)win.localStorage.setItem('internship-mcp-'+feed.boardId,'off');
   win.HTMLDialogElement.prototype.showModal=function(){this.open=true};
   win.HTMLDialogElement.prototype.close=function(){this.open=false};
   win.webkit={messageHandlers:{queueMirror:{postMessage:async s=>mirrors.push(s)},workdayWindow:{postMessage:async()=>assert.fail('legacy opener')},
     localBrowser:{postMessage:async s=>{
       const m=JSON.parse(s);
       if(m.action==='poll')return {sessions:{...active},requests:[]};
       if(m.action==='preview')return {};
       actions.push(m);
       if(m.action==='open')active[m.task]='manual';
       return true
     }}}}
 }});
 const d=w.document,open=()=>d.querySelector('.ticket.chosen .actions .solid');
 try{
   assert.equal(w.portalLink(address),legacy?'':address);
   if(legacy){assert.equal(open().href,address);return}
   for(const bad of ['http://example.net','https://name:pw@example.org/', 'https://localhost/path','https://test.local',
     'https://corp.internal','https://router.home.arpa','https://host','https://[::1]/','https://127.0.0.1/',
     'https://0x7f000001','https://host.com:8080','https://host.org@localhost/','https://foo..com',
     'https://bad-.com','https://example.net/'+ 'a'.repeat(8192),'https://host.com/\nfoo','https://example.net\\foo']){
     assert.equal(w.portalLink(bad),'',bad.slice(0,60))
     assert.equal(w.publicLink(bad),'',bad.slice(0,60))
   }
   assert.equal(w.portalLink('https://example.org/#/apply/123'),'https://example.org/#/apply/123');
   assert.equal(w.publicLink('https://example.org/?token=PRIVATE#/jobs/123'),'https://example.org/#/jobs/123');
   assert.equal(w.publicLink('https://example.org/#/jobs/123?state=PRIVATE'),'https://example.org/#/jobs/123');
   assert.equal(w.publicLink('https://example.org/#/jobs/PRIVATE'),'https://example.org/');
   assert.equal(w.portalLink('https://jobs.lever.co/test/uuid?token=PRIVATE'),'https://jobs.lever.co/test/uuid');
   assert.equal(w.portalLink('https://careers.acme.com:443/apply'),'https://careers.acme.com/apply');
   const bound=()=>w.browserAgentTarget(task,'inspect');
   assert(!mirrors.some(s=>s.includes('PRIVATE')));
   assert(!d.querySelector('.ticket.chosen .detail').textContent.includes('Open manually'),'Only one application button per card');
   open().click();await wait();
   if(offline){
     assert.equal(bound(),null);
     assert.deepEqual(actions,[{action:'browse',url:address,company:role.company,role:role.role}]);
     let copied='';
     w.navigator.clipboard={writeText:async text=>{copied=text}};
     d.getElementById('queue').click();
     assert(!d.querySelector('#content').textContent.includes('its browser'));
     [...d.querySelectorAll('#content button')].find(b=>b.textContent==='Copy for chat').click();await wait();
     assert.match(copied,/Mac app/);assert(!copied.includes('PRIVATE'));return
   }
   assert.equal(actions[0]?.action,'open');
   assert.equal(actions[0].task,task);
   assert.equal(actions[0].url,address);
   assert.equal(JSON.parse(mirrors[0]).roles.find(r=>r.task_id===task).application_url,publicURL);
   if(duplicate){
     assert.equal(bound(),null);
     assert.equal(await w.browserProfile(task,address),null);
     assert.equal(await w.queuedResume(address),null);
     assert.equal(await w.queuedTranscript(address),null);
     return
   }
   assert.equal(bound().publicURL,publicURL);assert.equal(bound().url,address);
   assert.equal(bound().binding,actions[0].binding);
   assert.equal(w.browserAgentTarget(task,'advance').url,address);
   assert.equal(w.browserAgentTarget(task,'fill').url,address);
   open().click();await wait();
   assert.deepEqual(actions[1],{task,action:'show'});
   active[task]='outside';w.browserPanel();await w.browserPulse();
   assert.match(d.querySelector('.browserList').textContent,/Application link needed/);
   assert.doesNotMatch(d.querySelector('.browserList').textContent,/Check destination|Allow autofill|verify site/i);
   w.closeDialog();
   const pdf=Buffer.from('%PDF-1.4 demo').toString('base64');
   await w.profileRecord({revision:0,data:{personal:{firstName:'Example'},education:[],employment:{},experience:[]}});
   const secondary=Buffer.from('%PDF-1.4 fallback').toString('base64');
   const regions={primary:{city:'Austin',state:'TX'},fallback:{city:'Los Angeles',state:'CA'}};
   await w.libraryTransaction({...await w.libraryTransaction(),regions,
     regionalResume:{name:'demo.pdf',pdf,size:13},resume:{name:'fallback.pdf',pdf:secondary,size:17}});
   await w.transcriptTransaction({revision:0,file:{name:'grades.pdf',pdf}});
   assert.equal((await w.browserProfile(task,address)).personal.firstName,'Example');
   assert.equal((await w.browserProfile(task,address)).personal.city,'Austin');
   assert.equal(await w.queuedResume(address,task),pdf);
   assert.equal(await w.queuedTranscript(address,task),pdf);
   assert.equal(await w.queuedResume(publicURL,task),null);
   assert.equal(await w.queuedTranscript(publicURL,task),null);
   assert.equal(await w.queuedResume(address,'2'.repeat(32)),null);
   assert.equal(await w.browserProfile(task,publicURL),null);
   w.selectJob('demo-0');
   d.querySelector('.ticket.chosen').dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
   await wait();
   const {company,role:title,url}=feed.jobs[0];
   assert.deepEqual(actions[2],{action:'browse',url,company,role:title});
   open().click();await wait();
   assert.deepEqual(actions[3],actions[2]);
   assert.equal(w.browserRows().length,1,'browsing a listing should leave Queue untouched');
   assert(!mirrors.some(s=>s.includes('PRIVATE')));
   const override='https://old.example.org/direct/111';
   w.localStorage.setItem('workday-link-'+feed.boardId+'-'+role.id,override);
   assert.equal(bound().url,override);
   w.editor(role);
   const updated='https://new.example.org/jobs/234';
   d.querySelector('#content input[type=url]').value=updated;
   d.querySelector('#content form').dispatchEvent(new w.Event('submit',{cancelable:true}));
   assert.equal(w.browserRows()[0].url,updated,'Editing the posting should invalidate its portal override');
   assert.equal(bound(),null,'An edited role must have a new task ID');
 }finally{w.close()}
}
(async()=>{await check({legacy:true});await check();await check({duplicate:true});await check({offline:true});
 console.log('PASS Local application links, public queue mirror, manual duplicates, private URL binding and native-only opening.')
})().catch(e=>{console.error(e);process.exitCode=1});
