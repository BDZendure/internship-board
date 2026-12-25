const {JSDOM}=require('jsdom');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const src=path.join(__dirname,'preview'), tmp=fs.mkdtempSync(path.join(__dirname,'fixture-'));
const key='internship-board-v2',layout='internship-board-panes-v1',storage=new Map();
const file=path.join(tmp,'Internships.html'),helper=path.join(tmp,'board_status.py');
const original=fs.readFileSync(path.join(src,'Internships.html'),'utf8');
const feed=JSON.parse(original.split('<script id="listings" type="application/json">')[1].split('</script>')[0]);
const [one,two,three,saved,extra]=feed.jobs.map(j=>j.id);
const t1='a'.repeat(32),t2='b'.repeat(32),t3='c'.repeat(32);
let w,doc;
const $=s=>doc.querySelector(s),all=s=>Array.from(doc.querySelectorAll(s));
const get=()=>JSON.parse(storage.get(key));
const press=(name,opts={})=>doc.body.dispatchEvent(new w.KeyboardEvent('keydown',{key:name,bubbles:true,cancelable:true,...opts}));
const counts=()=>[0,1,2,3,4].map(i=>Number($('[data-view="'+i+'"] .count').textContent));
function fixture(){
 fs.writeFileSync(file,original);fs.copyFileSync(path.join(src,'board_status.py'),helper);
 fs.writeFileSync(path.join(tmp,'Queue-status.js'),'window.internshipProgress("'+feed.boardId+'",{});');
 storage.clear();
 storage.set(key,JSON.stringify({selected:one,cards:{
 [one]:{lane:1,notes:'preserve',task:{id:t1,state:'draft',batch:Date.now()}},
 [two]:{lane:4,task:{id:t2,state:'review'}},
 [three]:{lane:4,task:{id:t3,state:'blocked'}},
 [saved]:{lane:1}
 },custom:[]}));
}
async function open(){
 const dom=await JSDOM.fromFile(file,{resources:'usable',runScripts:'dangerously',pretendToBeVisual:true,beforeParse(win){
   Object.defineProperty(win,'localStorage',{value:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)}});
   win.structuredClone=structuredClone;
   win.HTMLDialogElement.prototype.showModal=function(){this.open=true};
   win.HTMLDialogElement.prototype.close=function(){this.open=false};
   win.HTMLElement.prototype.getBoundingClientRect=()=>({top:100,bottom:580,width:480,height:480,left:250,right:730});
 }});
 w=dom.window;doc=w.document;await new Promise(resolve=>w.addEventListener('load',resolve,{once:true}))
}
const run=(...args)=>execFileSync('python3',[helper,...args],{stdio:'pipe'});
async function tick(){
 w.dispatchEvent(new w.Event('focus'));
 const started=Date.now();
 while($('head script[src]')){
  if(Date.now()-started>1800)throw Error('Progress control did not finish');
  await new Promise(resolve=>setTimeout(resolve,6));
 }
}
(async()=>{try{
 fs.mkdirSync(path.join(tmp,'Application materials'));
 fs.copyFileSync(path.join(src,'Application materials/Library.js'),path.join(tmp,'Application materials/Library.js'));
 fixture();await open();
 assert.deepEqual(counts().slice(1),[1,0,0,3]);assert.equal(get().cards[one].lane,4);
 assert.equal($('#applied .heading + .heading').id,'appliedTab');
 $('#queueTab').click();assert.equal($('.center').id,'applied');assert.equal($('.center').dataset.lane,'4');
 assert.equal($('#leftHint').textContent,'Unreviewed');assert.equal($('#saveHint').textContent,'Mark applied');
 const before=storage.get(key);press('ArrowDown');
 assert.equal($('#tip').textContent,'Mark applied+↓');assert.equal($('.heading.receiving').id,'appliedTab');
 assert.equal(storage.get(key),before);press('ArrowDown',{repeat:true});assert.equal(storage.get(key),before);
 press('Escape');assert($('#tip').hidden);press('ArrowDown');press('ArrowDown');
 assert(!$('#modal').open);assert.equal(get().cards[one].lane,2);assert(get().cards[one].applied);
 assert.deepEqual(counts().slice(1),[1,1,0,2]);assert.equal(get().selected,two);
 press('z',{metaKey:true});assert.equal(get().selected,one);assert.equal(get().cards[one].task.id,t1);
 assert.equal(get().cards[one].notes,'preserve');
 $('#unreviewedTab').click();assert.equal($('#leftHint').textContent,'Queue');
 const fresh=get().selected;press('ArrowLeft');press('ArrowLeft');
 assert.equal(get().cards[fresh].lane,4);assert.equal(counts()[4],4);
 $('#queue').click();assert.equal(all('.queueItem input:checked').length,2);$('#close').click();
 press('z',{ctrlKey:true});assert.equal(counts()[4],3);
 $('#queueTab').click();w.innerWidth=390;w.dispatchEvent(new w.Event('resize'));
 assert.equal(all('.heading[aria-pressed="true"]').length,1);assert(!$('#applied .cards').hidden);
 assert.equal($('#saveHint').textContent,'Mark applied');w.innerWidth=1280;w.dispatchEvent(new w.Event('resize'));
 run(t1,'review');await tick();assert.equal(get().cards[one].task.state,'review');
 assert.equal(get().cards[one].lane,4);
 run(t1,'confirmed','--confirmed');await tick();
 assert.equal(get().cards[one].lane,2);assert.equal(get().cards[one].task.state,'confirmed');
 assert.equal(get().cards[one].notes,'preserve');assert.deepEqual(counts().slice(1),[1,1,0,2]);
 assert.equal(get().selected,two);
 run(t2,'blocked');run(t3,'review');await tick();assert.equal(get().cards[two].task.state,'blocked');
 assert.equal(get().cards[three].task.state,'review');
 run(t2,'confirmed','--confirmed');run(t3,'confirmed','--confirmed');await tick();
 assert.deepEqual(counts().slice(1),[1,3,0,0]);assert.equal($('#applied').dataset.lane,'4');assert.equal(all('#applied .ticket').length,0);$('#appliedTab').click();assert.equal(all('#applied .ticket').length,3);
 w.close();await open();assert.deepEqual(counts().slice(1),[1,3,0,0]);w.close();
 fixture();await open();$('#queueTab').click();assert.deepEqual(counts().slice(1),[1,0,0,3]);
 for(let i=0;i<3;i++){press('ArrowDown');press('ArrowDown')}
 assert.equal($('#applied').dataset.lane,'4');assert.equal(counts()[2],3);
 press('z',{metaKey:true});assert.equal($('#applied').dataset.lane,'4');assert.equal(counts()[2],2);assert.equal(counts()[4],1);
 console.log('PASS queued status migration, Saved separation, directional shortcuts, preview, manual mark, next card, undo, mobile, live file reports, mixed outcomes, reload and final card.');
}finally{w?.close();fs.rmSync(tmp,{recursive:true,force:true})}})().catch(e=>{console.error(e);process.exitCode=1})
