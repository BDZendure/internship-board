const {JSDOM}=require('jsdom');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const file=__dirname+'/preview/Internships.html',original=fs.readFileSync(file,'utf8');
const helper=__dirname+'/preview/board_status.py';
const run=(id,...args)=>execFileSync('python3',[helper,id,...args],{stdio:'pipe'});
const key='internship-board-v2';
const storage=new Map();
let w,doc,clipboard;
function init(){
 const dom=new JSDOM(fs.readFileSync(file,'utf8'),{url:'file:///Users/Test%20User/Applications/Internships.html',runScripts:'dangerously',beforeParse(win){
   Object.defineProperty(win,'localStorage',{value:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)}});
   win.structuredClone=structuredClone;
   win.HTMLDialogElement.prototype.showModal=function(){this.open=true};
   win.HTMLDialogElement.prototype.close=function(){this.open=false};
   win.navigator.clipboard={writeText:async s=>clipboard=s};
 }});
 w=dom.window;doc=w.document
}
const $=s=>doc.querySelector(s),many=s=>Array.from(doc.querySelectorAll(s)),click=t=>many('button').find(b=>b.textContent.replace(/[←→↓]/g,"").trim()===t&&b.closest('dialog')?.open!==false).click();
const get=()=>JSON.parse(storage.get(key));
const card=()=>get().cards[get().selected];
(async()=>{
let download,blob;
const temp=fs.mkdtempSync(__dirname+'/queue-sandbox-');
const read=()=>JSON.parse(execFileSync('python3',['-c',"import read_queue, json, sys; from pathlib import Path; print(json.dumps(read_queue.resolve(downloads=Path(sys.argv[1]))))",temp],{cwd:__dirname+'/preview',stdio:'pipe'}));
try{
 storage.set('internships-2027-decisions-1',JSON.stringify({'demo-10':3}));
 init();
 const data=JSON.parse($('#listings').textContent);
 assert.equal(many('.ticket').length,data.jobs.length);assert.equal($('[data-lane="3"] .org').textContent.includes('Example 10'),true);
 $('#listlink').click();assert($('#content').textContent.includes(data.sync.checked+' unique'));$('#close').click();
 click('Notes');$('#notes').value='PRIVATE';$('#notes').dispatchEvent(new w.Event('input'));
 w.URL.createObjectURL=(b)=>{blob=b;return 'blob:abc'};
 w.HTMLAnchorElement.prototype.click=function(){download=this.download};
 $('.ticket.chosen .primary').click();
 assert.equal($('.mode input').checked,false);assert.equal(many('.queueItem input:checked').length,1);
 assert.equal(many('.queueItem').length,data.jobs.length-1);assert.match($('#content').textContent,/before submitting/);
 many('.queueItem input')[1].click();click('Save queue');
 assert.equal(card().lane,4);assert.equal(card().task.state,'draft');assert.equal(card().notes,'PRIVATE');
 assert.match($('#content').textContent,/prepare my exported queue/);
 const raw=await new Promise(res=>{const fr=new w.FileReader();fr.onload=()=>res(fr.result);fr.readAsText(blob)});
 const saved=JSON.parse(raw);
 assert.equal(saved.roles.length,2);assert.equal(saved.files,false);assert(!raw.includes('PRIVATE'));assert(!raw.includes('https:'));
 assert.equal(download,'Internships-'+data.boardId+'-'+saved.created+'.json');
 fs.writeFileSync(temp+'/'+download,raw);
 const result=read();assert.equal(result.pending.length,2);assert.equal(result.attachment_allowed,false);assert.equal(result.review_required,true);assert.equal(result.materials_allowed,false);
 assert.equal(result.pending[0].task,card().task.id);assert.equal(result.pending[0].url,data.jobs.find(j=>j.id===get().selected).url);
 const task=card().task.id,confirmedId=get().selected;
 click('Done');$('#queue').click();assert.equal(many('.queueItem input:checked').length,2);
 click('Clear selection');assert.equal($('#modal .primary').disabled,true);$('#close').click();
 w.close();
 run(task,'blocked');init();assert.equal(card().task.state,'blocked');assert.equal(card().lane,4);w.close();
 assert.equal(read().pending.length,1);assert.equal(read().already_reported[0].state,'blocked');
 run(task,'review');init();assert.equal(card().task.state,'review');assert.equal(card().lane,4);
 click('View task');assert.equal($('#modalTitle').textContent,'Application progress');$('#close').click();assert.equal(card().lane,4);
 assert.throws(()=>run(task,'confirmed'));assert.throws(()=>run(task,'review','--confirmed'));assert.throws(()=>run('invalid','review'));
 w.close();run(task,'confirmed','--confirmed');init();assert.equal($('#applied').dataset.lane,'4');
 const selected=get().selected;$('#appliedTab').click();
 assert.equal(get().selected,selected);assert.equal($('#applied .ticket').dataset.id,confirmedId);
 const confirmed=get().cards[confirmedId];
 assert.equal(confirmed.task.state,'confirmed');assert.equal(confirmed.lane,2);assert(confirmed.applied);
 assert.throws(()=>run(task,'review'));assert.equal(many('#lanes [data-lane="2"] .ticket').length,1);
 $('#queue').click();assert.equal(many('.queueItem input:checked').length,1);click('Copy for chat');await new Promise(resolve=>setImmediate(resolve));assert.equal($('#modalTitle').textContent,'Review before submission');
 assert.match(clipboard,/Stop before submission/);assert(!clipboard.includes('PRIVATE'));assert(clipboard.includes('"files":false'));assert(clipboard.includes('"attach":false'));assert(!clipboard.includes(task));
 fs.writeFileSync(temp+'/'+download,JSON.stringify({...saved,roles:[...saved.roles,saved.roles[0]]}));assert.throws(()=>read());
 fs.writeFileSync(temp+'/'+download,JSON.stringify({...saved,roles:[{task,job:'bad'}]}));assert.throws(()=>read());
 fs.rmSync(temp+'/'+download);const old=saved.created-87000000;
 fs.writeFileSync(temp+'/'+download.replace(saved.created,old),JSON.stringify({...saved,created:old}));assert.throws(()=>read());
 w.close();console.log('PASS queue export, file resolution, review, skip repeats, opt-in, privacy, malformed and stale requests, prior decisions, status transitions and confirmation.');
}finally{w?.close();fs.writeFileSync(file,original);fs.rmSync(temp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
