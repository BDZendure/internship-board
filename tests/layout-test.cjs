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
const order=()=>many('.lane').map(el=>el.id).join('/');
const go=n=>$('[data-view="'+n+'"]').click();
const positions=()=>['--first','--second'].map(name=>parseFloat($('#lanes').style.getPropertyValue(name)));
const resize=(width)=>{w.innerWidth=width;w.dispatchEvent(new w.Event('resize'))};
const event=(el,type,x)=>el.dispatchEvent(Object.assign(new w.Event(type,{bubbles:true,cancelable:true}),{button:0,isPrimary:true,pointerId:2,clientX:x}));
const press=(el,key)=>el.dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
const counts=()=>[0,1,2,3].map(i=>Number($('[data-view="'+i+'"] .count').textContent));
init();resize(1280);
assert.equal(order(),'applied/inbox/dismissed');assert.deepEqual(positions(),[333,947]);
const selected=get().selected;
go(2);assert.equal(order(),'applied/inbox/dismissed');
assert.equal($('#applied').dataset.lane,'2');assert.equal(get().selected,selected);
assert.equal($('#leftHint').textContent,'Mark applied');
// jsdom has no layout. Give the preview a visible card inside its scroll area.
 const cardBounds=()=>({top:100,bottom:380,width:480,height:280,left:250,right:730});
 $('.ticket.chosen').getBoundingClientRect=cardBounds;
 $('.ticket.chosen').closest('.cards').getBoundingClientRect=cardBounds;
press(doc.activeElement,'ArrowLeft');assert.equal($('#tip').textContent,'Mark applied+←');
press(doc.activeElement,'ArrowLeft');assert.equal(get().cards[selected].lane,2);
assert.equal(order(),'applied/inbox/dismissed');$('#undo').click();
assert.equal(get().selected,selected);assert.equal($('#applied').dataset.lane,'2');
go(2);assert.equal(order(),'inbox/applied/dismissed');assert.equal($('.center').id,'applied');
assert.equal($('.ticket.chosen'),null);
go(3);assert.equal(order(),'inbox/dismissed/applied');
go(0);assert.equal(order(),'dismissed/inbox/applied');assert.equal(get().selected,selected);
const total=counts()[0];assert(total>=9);assert.deepEqual(counts(),[total,0,0,0]);click('Mark applied');assert.deepEqual(counts(),[total-1,0,1,0]);
go(2);assert.equal(order(),'dismissed/applied/inbox');assert.equal($('.center .chosen').dataset.id,selected);
go(1);assert.equal(order(),'dismissed/applied/inbox');assert.equal($('#inbox').dataset.lane,'1');
assert.equal(get().selected,selected);assert.equal($('#rightHint').textContent,'Save');
go(1);assert.equal(order(),'dismissed/inbox/applied');assert.equal($('#inbox').dataset.lane,'1');assert.equal($('.ticket.chosen'),null);
go(0);go(3);go(2);assert.equal(order(),'inbox/applied/dismissed');assert.deepEqual(counts(),[total-1,0,1,0]);
const seams=many('.divider');for(const seam of seams)seam.setPointerCapture=()=>{};
event(seams[0],'pointerdown',333);event(seams[0],'pointermove',466);event(seams[0],'pointerup',466);
assert.deepEqual(positions(),[466,947]);
event(seams[1],'pointerdown',947);event(seams[1],'pointermove',882);event(seams[1],'pointerup',882);
assert.deepEqual(positions(),[466,882]);assert.deepEqual(counts(),[total-1,0,1,0]);
event(seams[1],'pointerdown',882);event(seams[1],'pointermove',400);assert.deepEqual(positions(),[466,760]);
press(doc.body,'Escape');assert.deepEqual(positions(),[466,882]);
press(seams[0],'ArrowLeft');assert.deepEqual(positions(),[456,882]);assert($('#tip').hidden);
press(seams[0],'ArrowRight');assert.deepEqual(positions(),[466,882]);
w.close();init();resize(1280);assert.deepEqual(positions(),[466,882]);assert.equal(order(),'inbox/applied/dismissed');assert.equal($('#applied').dataset.lane,'4');go(2);assert.equal($('.center .chosen').dataset.id,selected);
for(const width of [741,820,930,1200,1500,2000]){
 resize(width);const [a,b]=positions();assert(a>=Math.min(215,Math.floor(width*.26)));assert(width-b>=Math.min(215,Math.floor(width*.26)));assert(b-a>=Math.min(294,Math.floor(width*.35)))
}
resize(390);go(3);assert.equal(order(),'inbox/applied/dismissed');assert.equal($('#dismissed .cards').hidden,false);assert($('#inbox .cards').hidden);
resize(1280);assert.deepEqual(positions(),[466,882]);
many('.divider')[1].dispatchEvent(new w.Event('dblclick'));assert.deepEqual(positions(),[333,947]);assert.deepEqual(counts(),[total-1,0,1,0]);
$('#settings').click();$('#shortcutsTab').click();click('Reset layout');assert.equal($('#applied').dataset.lane,'4');assert.equal(order(),'applied/inbox/dismissed');assert.deepEqual(positions(),[333,947]);assert.deepEqual(counts(),[total-1,0,1,0]);
w.close();console.log('PASS: empty/populated swaps, Saved, focus, independent widths, resizing limits, Escape rollback, keyboard, reload, small screens, resets and unchanged statuses.');
