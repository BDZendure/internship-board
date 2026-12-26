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
const layoutKey='internship-board-panes-v1';
const press=(key,opts={})=>doc.body.dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...opts}));
const labels=['Unreviewed','Save','Mark applied','Dismiss','Queue'];
const status={inbox:0,applied:2,dismissed:3};
const names=Object.keys(status),orders=[];
for(const a of names)for(const b of names)for(const c of names)if(new Set([a,b,c]).size===3)orders.push([a,b,c]);
const jobs=JSON.parse(original.match(/<script id="listings"[^>]*>([\s\S]*?)<\/script>/)[1]).jobs;
const cards=Object.fromEntries(jobs.slice(0,5).map((j,lane)=>[j.id,{lane}]));
function fresh(order,appliedView){
  storage.clear();storage.set(layoutKey,JSON.stringify({order,splits:[.26,.74]}));
  storage.set(key,JSON.stringify({cards,custom:[],selected:null,appliedView}));
  init();
  w.HTMLElement.prototype.getBoundingClientRect=function(){return {top:100,bottom:580,width:480,height:480,left:250,right:730}};
  assert.equal($('#applied').dataset.lane,'4');
  if(appliedView===2){
    $('#appliedTab').click();
    assert.deepEqual(many('.lane').map(a=>a.id),order)
  }
}
for(const order of orders)for(const applied of [2,4]){
 fresh(order,applied);
 for(const view of [0,1]){
  if(view){
    $('#savedTab').click();
    assert.deepEqual(many('.lane').map(a=>a.id),order)
  }
  assert.deepEqual(many('.lane').map(a=>a.id),order);
  const dest=order.map(id=>id==='inbox'?view:id==='applied'?applied:3);
  for(const [index,id] of order.entries()){
    $('#'+id+' .ticket').click();
    const from=get().selected;
    const fromLane=dest[index];
    assert.equal(get().cards[from]?.lane||0,fromLane);
    const clickable=many('.chosen .moveBtn').map(b=>+b.dataset.to);
    assert.equal(new Set(clickable).size,3);
    assert(clickable.every(n=>Number.isInteger(n)&&n!==fromLane));
    if(applied===2)assert.deepEqual([...clickable].sort(),[0,1,2,3].filter(n=>n!==fromLane));
    for(const [keyName,hint,symbol,to] of [['ArrowLeft','#leftHint','←',dest[index-1]],['ArrowRight','#rightHint','→',dest[index+1]],['ArrowDown','#saveHint','↓',fromLane===4?2:fromLane===1?0:1]]){
      const before=storage.get(key);
      press(keyName);
      assert.equal(storage.get(key),before);
      if(to===undefined){
        assert($(hint).parentElement.hidden);assert($('#tip').hidden);
        assert(!many('.chosen .moveBtn kbd').some(el=>el.textContent===symbol));
        press(keyName);assert.equal(storage.get(key),before);continue
      }
      const label=keyName==='ArrowDown'&&to===0?'Unsave':labels[to];
      assert.equal($(hint).textContent,label);
      assert.equal($('#tip').textContent,label+'+'+symbol);
      assert.equal($('.heading.receiving').dataset.view,String(to));
      assert.equal($('.ticket.chosen.armed').dataset.preview,String(to));
      if(keyName!=='ArrowDown')assert.equal($('.chosen .moveBtn[data-to="'+to+'"] kbd').textContent,symbol);
      press(keyName);assert.equal(get().cards[from].lane,to);
      press('z',{metaKey:true});assert.equal(get().selected,from);
      assert.deepEqual(many('.lane').map(a=>a.id),order)
    }
  }
 }
 w.close()
}
storage.clear();init();
const go=n=>$('[data-view="'+n+'"]').click();
go(2);$('#applied .swap').click();go(3);go(0);
assert.equal($('#dismissed .cue').textContent,'Drag here or press←←');
assert.equal($('#applied .cue').textContent,'Drag here or press→→');
assert.equal(many('.divider span').length,0);assert.equal(many('.divider').length,2);
$('#settings').click();$('#shortcutsTab').click();assert(many('.keyRow').some(e=>e.textContent==='Dismiss←←'));assert(many('.keyRow').some(e=>e.textContent==='Mark applied→→'));$('#close').click();
function resize(n){w.innerWidth=n;w.dispatchEvent(new w.Event('resize'))}
resize(390);assert.equal($('#leftHint').textContent,'Mark applied');assert.equal($('.chosen .moveBtn').dataset.to,'2');
resize(1280);assert.equal($('#leftHint').textContent,'Dismiss');assert.equal($('.chosen .moveBtn').dataset.to,'3');
w.close();init();assert.equal($('#leftHint').textContent,'Dismiss');assert.equal($('#rightHint').textContent,'Queue');w.close();
console.log('PASS: 6 orders, both inbox and application tabs, all neighboring columns, outer edges, hints, preview, double press, undo, no-op, live swaps, responsive buttons and reload.');
