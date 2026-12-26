const {JSDOM}=require('jsdom');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const file=__dirname+'/preview/Internships.html';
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
const $=s=>doc.querySelector(s),many=s=>Array.from(doc.querySelectorAll(s));
const get=()=>JSON.parse(storage.get(key));
function prepare(){
 init();
 w.HTMLElement.prototype.setPointerCapture=()=>{};
 w.HTMLElement.prototype.getBoundingClientRect=()=>({top:150,bottom:550,width:380,height:400,left:380,right:760});
 $('#unreviewedTab').getBoundingClientRect=()=>({top:80,bottom:134,left:400,right:550});
 $('#savedTab').getBoundingClientRect=()=>({top:80,bottom:134,left:570,right:660});
}
function dragTo(id,hit,x=605,y=100,cancel=false){
 const el=many('.ticket').find(t=>t.dataset.id===id);
 let frame;
 w.requestAnimationFrame=fn=>{frame=fn;return 1};
 w.cancelAnimationFrame=()=>{frame=null};
 doc.elementFromPoint=()=>$(hit);
 const send=(node,type,x,y)=>node.dispatchEvent(Object.assign(new w.Event(type,{bubbles:true,cancelable:true}),{button:0,isPrimary:true,pointerId:1,pointerType:'mouse',clientX:x,clientY:y}));
 if(!("onpointerdown" in w.HTMLElement.prototype))el.addEventListener("pointerdown",el.onpointerdown,{once:true});
 send(el.querySelector('.role'),'pointerdown',470,205);
 send(w,'pointermove',x,y);
 frame();
 const over=$('.over')?.id;
 if($('.heading.over')){
   const label=['Unreviewed','Saved','Applied','Dismissed','Queue'][+$('.over').dataset.view];
   assert.equal($('.ghost').dataset.drop,'Move to '+label);
 }else assert(!$('.ghost').dataset.drop);
 send(w,cancel?'pointercancel':'pointerup',x,y);
 assert(!$('.ghost,.over,.lifted,.dragging'));
 return over
}
prepare();
try{
 const id=get().selected,other=many('.ticket')[1].dataset.id;
 assert.equal($('#applied').getAttribute('aria-label'),'Queue');
 $('#notes').value='remember';$('#notes').dispatchEvent(new w.Event('input'));
 assert.equal(dragTo(id,'#inbox .lanehead',566),'savedTab');
 assert.equal(get().cards[id].lane,1);
 assert.equal($('#savedTab .count').textContent,'1');
 assert.equal($('#inbox').dataset.lane,'0');
 assert.equal(get().selected,other);
 $('#undo').click();
 assert.equal($('#notes').value,'remember');
 assert.equal(dragTo(id,'#savedTab .count',630,100,true),'savedTab');
 assert.equal(get().selected,id);assert.equal($('#savedTab .count').textContent,'0');
 assert.equal(dragTo(other,'#savedTab .count'),'savedTab');
 assert.equal(get().cards[other].lane,1);
 assert.equal(get().selected,id);
 assert.equal(dragTo(id,'#appliedTab'),'appliedTab');
 assert.equal($('#appliedTab .count').textContent,'1');assert(get().cards[id].applied);
 assert.equal(get().cards[id].notes,'remember');assert.equal($('#applied').dataset.lane,'4');
 assert.equal($('.center').id,'inbox');
 $('#undo').click();
 assert.equal(dragTo(id,'#applied .cards',150,330),'applied');
 assert.equal(get().cards[id].lane,4);
 assert.equal(dragTo(id,'#appliedTab .icon'),'appliedTab');
 assert.equal(get().cards[id].lane,2);assert.equal($('#applied').dataset.lane,'4');
 assert.equal($('#queueTab .count').textContent,'0');
 $('#appliedTab').click();assert.equal($('.center').id,'inbox');
 assert.equal($('#applied').dataset.lane,'2');
 assert.equal(dragTo(id,'#savedTab'),'savedTab');
 assert.equal(get().cards[id].lane,1);assert(!get().cards[id].applied);
 assert.equal($('#inbox').dataset.lane,'0');assert.equal($('#applied').dataset.lane,'2');
 $('#savedTab').click();assert.equal($('#inbox .cards .ticket').dataset.id,id);
 assert.equal(dragTo(id,'#applied .cards',160,355),'applied');
 assert.equal(get().cards[id].lane,2);
 $('#appliedTab').click();w.close();prepare();
 assert.equal($('#applied').dataset.lane,'4');assert.equal($('#appliedTab .count').textContent,'1');
 assert.equal(get().cards[id].notes,'remember');
 console.log('PASS drag preview, header margins, counts, icons, canceled drops, hidden tabs, body drops, swaps, notes, undo and reload.');
}finally{w.close()}
