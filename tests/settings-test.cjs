const {JSDOM}=require('jsdom'),fs=require('node:fs'),path=require('node:path');
const {indexedDB}=require('fake-indexeddb');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const preview=path.join(__dirname,'preview');
const file=path.join(preview,'Internships.html'),original=fs.readFileSync(file,'utf8');
const sample=fs.readFileSync(path.join(preview,'Application materials/Library.js'),'utf8');
const sampleMarkdown=fs.readFileSync(path.resolve(__dirname,'answers.fixture.md'),'utf8');
const storage=new Map();
const payload=JSON.parse(sample.split(' = ')[1].trim().slice(0,-1));
let w,doc,clipboard,download,blob;
function init(){
 const dom=new JSDOM(original,{url:'file:///Users/Test%20User/Applications/Internships.html',runScripts:'dangerously',beforeParse(win){
   win.boardStarter={...payload,initial:sampleMarkdown};
   Object.defineProperty(win,'localStorage',{value:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)}});
   Object.defineProperty(win,'crypto',{value:require('node:crypto').webcrypto});
   win.indexedDB=indexedDB;win.structuredClone=structuredClone;win.TextEncoder=TextEncoder;
   win.HTMLDialogElement.prototype.showModal=function(){this.open=true};
   win.HTMLDialogElement.prototype.close=function(){this.open=false};
   win.navigator.clipboard={writeText:async s=>clipboard=s};
   win.confirm=()=>true;
   win.URL.createObjectURL=(b)=>{blob=b;return 'blob:abc'};
   win.URL.revokeObjectURL=()=>{};
   win.HTMLAnchorElement.prototype.click=function(){download=this.download}
 }});
 w=dom.window;doc=w.document;
}
const $=s=>doc.querySelector(s),many=s=>Array.from(doc.querySelectorAll(s));
const click=t=>{
  const b=many('dialog button').find(b=>b.textContent.trim()===t&&!b.hidden&&!b.disabled);
  if(!b)throw Error('Missing button '+t);b.click()
};
const input=(s,value)=>{const el=$(s);el.value=value;el.dispatchEvent(new w.Event('input'))};
async function wait(check){
 const started=Date.now();
 while(!check()){
   if(Date.now()-started>3000)throw Error('Timeout waiting for '+String(check)+' '+($('.prefError')?.textContent||'')+' '+($('#content>p.muted')?.textContent||''));
   await new Promise(resolve=>setTimeout(resolve,7))
 }
}
const files=()=>$('.mode input');
const tmp=fs.mkdtempSync(__dirname+'/settings-sandbox-');
const read=(prepare=true,created=null)=>JSON.parse(execFileSync('python3',['-c',"import read_queue, json, sys; from pathlib import Path; print(json.dumps(read_queue.resolve(root=Path(sys.argv[1]),downloads=Path(sys.argv[1]),prepare="+(prepare?'True':'False')+",created="+(created||'None')+")))",tmp],{cwd:preview,stdio:'pipe'}));
const rawFile=async()=>await new Promise(res=>{const fr=new w.FileReader();fr.onload=()=>res(fr.result);fr.readAsText(blob)});
async function openSettings(){
 $('#documents').click();await wait(()=>$('.resumeBox'))
}
const choose=bytes=>{
 const inp=$('.resumeBox input');
 Object.defineProperty(inp,'files',{value:[new w.File([bytes],'Test.pdf',{type:'application/pdf'})],configurable:true});
 inp.dispatchEvent(new w.Event('change'));
};
(async()=>{try{
 fs.copyFileSync(file,path.join(tmp,'Internships.html'));
 fs.copyFileSync(path.join(preview,'open_materials.cjs'),path.join(tmp,'open_materials.cjs'));
 fs.mkdirSync(path.join(tmp,'Application materials'));
 fs.copyFileSync(path.join(preview,'Application materials/Queue-key.pem'),path.join(tmp,'Application materials/Queue-key.pem'));
 init();
 assert(!original.includes('GreenhouseFixture'));assert(!original.includes('TestProjectOnly'));
 await openSettings();
 const switchTo=tab=>$('#'+tab+'Tab').click();
 const visible=tab=>$('#'+tab+'Tab').getAttribute('aria-selected')==='true'&&!$('#'+tab+'Panel').hidden;
 assert($('#resumesTab'),'Documents needs a Résumés tab');
 assert(visible('resumes'));assert($('.prefSearch').closest('[hidden]'));
 switchTo('answers');assert(visible('answers'));assert($('.resumeBox').closest('[hidden]'));
 assert.equal(many('.answerRow').length,5);assert(many('.answerQuestion')[4].textContent.startsWith('Have you worked'));
 const source=w.parseAnswers(sampleMarkdown);assert.equal(source.length,5);assert(source.every(e=>e.source==='Sample'));
 assert.equal(source[3].answer.split('\n\n').length,3);
 assert(source[4].answer.includes('**sample response**'));
 assert.equal(JSON.stringify(w.parseAnswers(w.answerText(source))),JSON.stringify(source));
 input('.prefSearch input','greenhousefixture');assert.equal(many('.answerRow').length,1);
 $('#answersTab').dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}));
 assert(visible('resumes'));assert.equal(doc.activeElement.id,'resumesTab');
 $('#resumesTab').dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
 assert(visible('answers'));assert.equal($('.prefSearch input').value,'greenhousefixture');
 $('.answerRow').click();assert.equal($('[aria-label="Your answer"]').value,source[4].answer);
 click('Copy answer');assert.equal(clipboard,source[4].answer);click('Cancel');input('.prefSearch input','');
 click('Add answer');input('[aria-label="Question"]','Draft');w.confirm=()=>false;
 click('Cancel');assert.equal($('[aria-label="Question"]').value,'Draft');
 w.confirm=()=>true;click('Cancel');assert(visible('answers'));
 click('Add answer');input('[aria-label="Question"]','What was the outcome?');input('[aria-label="Your answer"]','Sample private text');click('Save answer');
 await wait(()=>many('.answerRow').length===6);$('.answerRow').click();input('[aria-label="Your answer"]','Revised private text');click('Save answer');
 await wait(()=>many('.answerRow').length===6);
 click('Paste set');input('.prefField textarea',sampleMarkdown);
 assert($('.prefTally').textContent.includes('5 duplicates skipped'));
 input('.prefField textarea','Q: Why did you build it?\nA: Sample.\n\n### 2. Constraints\n\nAn answer.');
 click('Import answers');await wait(()=>many('.answerRow').length===8);
 $('.answerRow').click();click('Delete');await wait(()=>many('.answerRow').length===7);
 assert(visible('answers'));switchTo('resumes');
 choose('not pdf');await wait(()=>$('.prefError').textContent.includes('PDF'));
 const pdf=Buffer.from('%PDF-1.4\nexample fixture\n%%EOF');
 choose(pdf);await wait(()=>$('.fileDesc strong').textContent==='Test.pdf');
 assert(visible('resumes'));switchTo('answers');
 click('Export answers');const md=await rawFile();assert(md.includes('Revised private text'));assert.equal(w.parseAnswers(md).length,7);
 w.close();init();await openSettings();assert(visible('resumes'));assert.equal($('.fileDesc strong').textContent,'Test.pdf');
 switchTo('answers');assert.equal(many('.answerRow').length,7);
 $('#close').click();$('.ticket.chosen .primary').click();await wait(()=>!files().disabled);
 assert(!files().checked);files().click();assert.equal(many('.mode')[1].hidden,false);assert.equal(many('.mode input')[1].checked,false);
 many('.mode input')[1].click();files().click();assert.equal(many('.mode input')[1].checked,false);
 files().click();many('.mode input')[1].click();click('Save queue');
 await wait(()=>$('#modalTitle').textContent==='Review before submission');
 const raw=await rawFile();assert(!raw.includes('Revised private text'));assert(!raw.includes('GreenhouseFixture'));assert(!raw.includes(pdf.toString('base64')));
 const data=JSON.parse(raw);assert.equal(data.version,2);assert.equal(data.attach,true);
 fs.writeFileSync(path.join(tmp,download),raw);
 assert.equal(Object.keys(read(false).material_paths).length,0);assert.throws(()=>read(true,data.created+1));
 const batch=read();assert(batch.review_required);assert(batch.materials_allowed);assert(batch.attachment_allowed);
 assert.equal(fs.readFileSync(batch.material_paths['Answers.md'],'utf8'),md);
 assert.deepEqual(fs.readFileSync(batch.material_paths['Resume.pdf']),pdf);
 assert.equal(fs.statSync(batch.material_paths['Resume.pdf']).mode&0o777,0o600);
 click('Copy for chat');assert(!clipboard.includes('Test.pdf'));assert(!clipboard.includes('GreenhouseFixture'));assert(clipboard.includes('--prepare --created'));
 assert([...storage.values()].every(s=>!s.includes('GreenhouseFixture')&&!s.includes('Revised private text')));
 click('Done');await openSettings();$('[aria-label="Remove résumé"]').click();await wait(()=>$('.fileDesc strong').textContent.includes('Drop'));
 $('#close').click();$('#queue').click();await wait(()=>!files().disabled);files().click();
 assert.equal(many('.mode')[1].hidden,true);click('Save queue');await wait(()=>$('#modalTitle').textContent==='Review before submission');
 fs.writeFileSync(path.join(tmp,download),await rawFile());const answersOnly=read();assert.equal(answersOnly.attachment_allowed,false);
 assert.deepEqual(Object.keys(answersOnly.material_paths),['Answers.md']);
 console.log('PASS all five sample answers and formatting, search, add/edit/delete, paste, duplicate detection, export, validation, reload, private queue, PDF and answer-only permissions, file roundtrip.');
}finally{if(w)w.close();fs.rmSync(tmp,{recursive:true,force:true})}
})().catch(e=>{console.error(String(e).slice(0,400),e.stack.split('\n').slice(-5).join('\n'));process.exitCode=1});
