const {JSDOM}=require('jsdom'),{IDBFactory}=require('fake-indexeddb');
const fs=require('node:fs'),assert=require('node:assert/strict');
const source=fs.readFileSync(__dirname+'/preview/Internships.html','utf8');
const jobs=JSON.parse(source.split('<script id="listings" type="application/json">')[1].split('</script>')[0]).jobs;
const key='internship-board-v2',layout='internship-board-panes-v1';
const model={cards:{[jobs[0].id]:{lane:4,notes:'test notes',task:{id:'a'.repeat(32),state:'draft'}},[jobs[1].id]:{lane:2,applied:'2026-12-21'},[jobs[2].id]:{lane:1},[jobs[3].id]:{lane:3}},custom:[{company:'Sample',role:'Sample',id:'custom-role',url:'https://example.org',seen:'2026-12-20',tier:2}]};
const panes={order:['dismissed','inbox','applied'],splits:[0.32,0.64]};
const lib={answers:[{source:'Sample',question:'Sample question?',answer:'Sample answer.'}],resume:{name:'example.pdf',pdf:'JVBERi0=',size:5}};
function make(mac=false){
 const dom=new JSDOM(source,{url:'https://board.example/',runScripts:'dangerously',beforeParse(w){
  w.structuredClone=structuredClone;w.indexedDB=new IDBFactory();w.internshipsMac=mac;
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
  w.HTMLDialogElement.prototype.close=function(){this.open=false};
  if(!mac){w.localStorage.setItem(key,JSON.stringify(model));w.localStorage.setItem(layout,JSON.stringify(panes))}
 }});
 return dom.window
}
(async()=>{
 const a=make(),b=make(true);
 try{
  const plain=a.boardSnapshot(),full=a.boardSnapshot(lib);
  assert(!plain.includes('Sample answer.'));assert(!plain.includes('example.pdf'));
  assert(b.document.getElementById('storage').textContent.includes('Saved on this Mac'));
  const backup=b.readSnapshot(full),other=b.readSnapshot(plain);
  assert.throws(()=>b.readSnapshot('{}'));
  for(const bad of [full.replace('JVBERi0=','xx'),full.replace('https://example.org','javascript:bad'),full.replace('"lane":2','"lane":80'),full.replace('internships-backup-v1','other')]){
   assert.throws(()=>b.readSnapshot(bad))
  }
  const old=b.localStorage.getItem(key);
  await assert.rejects(b.restoreSnapshot(backup,123));
  assert.equal(b.localStorage.getItem(key),old);
  await b.restoreSnapshot(backup,0);
  assert.deepEqual(JSON.parse(b.localStorage.getItem(key)).cards,model.cards);
  assert.deepEqual(JSON.parse(b.localStorage.getItem(key)).custom,model.custom);
  assert.deepEqual(JSON.parse(b.localStorage.getItem(layout)),panes);
  await b.restoreSnapshot(other,1);
  const saved=JSON.parse(JSON.stringify(await b.libraryTransaction()));
  assert.deepEqual(saved,{...lib,revision:1});
  b.settings('board');
  const buttons=()=>Array.from(b.document.querySelectorAll('dialog button'));
  await buttons().find(t=>t.textContent==='Transfer board').onclick();
  const picker=b.document.querySelector('#content input[type=file]');
  Object.defineProperty(picker,'files',{value:[{size:plain.length,text:async()=>plain}]});
  await picker.onchange();
  assert(b.document.getElementById('content').textContent.includes('1 queued')||b.document.getElementById('content').textContent.includes('1 queue'));
  assert(!buttons().find(t=>t.textContent==='Replace local data').hidden);
  console.log('PASS browser to app backup, four statuses, notes, queue tracking, custom roles, column layout, optional PDF and answers, invalid files, failed restore rollback, and import preview.');
 }finally{a.close();b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
