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
init();
assert.equal(many('.degreeCheck').length,1);
assert.equal($('.degreeCheck').textContent,'Check degree');
assert.match($('.degreeCheck').title,/bachelor/);
assert.equal($('.degreeCheck').closest('.ticket').dataset.id,'demo-0');
// JSDOM does not provide rendered geometry.
w.HTMLElement.prototype.getBoundingClientRect=function(){return {top:100,bottom:580,width:480,height:480,left:250,right:730}};
const press=(key,opts={},el=doc.body)=>el.dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...opts}));
const lane=(n)=>many('[data-lane="'+n+'"] .ticket').map(x=>x.dataset.id);
const first=get().selected,ids=lane(0);
assert(ids.length>=9);assert.equal($('.ticket.chosen').dataset.id,first);
assert.deepEqual(many('.lane').map(x=>x.dataset.lane),['4','0','3']);
function armed(key,expected){
 const before=storage.get('internship-board-v2');
 press(key);assert.equal($('#tip').hidden,false);assert.equal($('#tip').textContent,expected);
 assert.equal(many('.ticket.chosen.armed').length,1);
 assert.equal(many('.heading.receiving').length,1);assert.equal(storage.get('internship-board-v2'),before)
}
armed('ArrowLeft','Queue+←');armed('ArrowRight','Dismiss+→');armed('ArrowDown','Save+↓');
press('Escape');assert($('#tip').hidden);assert(!$('.armed'));
for(const [key,text,n] of [['ArrowLeft','Queue+←',4],['ArrowRight','Dismiss+→',3],['ArrowDown','Save+↓',1]]){
 armed(key,text);press(key,{repeat:true});assert.equal(lane(0).length,ids.length);press(key);assert($('#tip').hidden);assert.equal(get().cards[first].lane,n);assert.equal(get().selected,ids[1]);assert.equal(lane(0).length,ids.length-1);
 if(n!==1)assert.deepEqual(lane(n),[first]);
 press('z',{metaKey:true});assert.deepEqual(lane(0),ids);assert.equal(get().selected,first)
}
press('ArrowDown');press('ArrowDown');press('j');press('j');assert.equal(get().selected,ids[3]);
$('#savedTab').click();assert.deepEqual(lane(1),[first]);assert.equal(get().selected,first);assert.equal(lane(0).length,0);assert.equal($('#saveHint').textContent,'Unsave');
press('s');assert.equal(get().selected,ids[3]);press('s');armed('ArrowDown','Unsave+↓');press('ArrowDown');assert.equal(lane(1).length,0);
$('#unreviewedTab').click();assert.equal(get().selected,ids[3]);assert.deepEqual(lane(0),ids);
click('Notes');press('ArrowLeft',{},$('#notes'));assert($('#tip').hidden);$('#notes').value='Testing';$('#notes').dispatchEvent(new w.Event('input'));
press('ArrowRight',{},$('#search'));assert($('#tip').hidden);assert.equal(card().notes,'Testing');
armed('ArrowLeft','Queue+←');press('j');assert($('#tip').hidden);assert.equal(get().selected,ids[4]);
press('k');assert.equal($('#notes').value,'Testing');
press('g');assert($('#modal').open);press('ArrowLeft');assert($('#tip').hidden);$('#close').click();
press('ArrowLeft');press('ArrowLeft');assert.equal(lane(4).length,1);
w.innerWidth=390;w.dispatchEvent(new w.Event('resize'));$('[data-view="4"]').click();assert.equal($('#applied .cards').hidden,false);assert($('#inbox .cards').hidden);assert.equal(many('.heading[aria-pressed="true"]').length,1);assert($('#leftHint').parentElement.hidden);assert.equal($('#rightHint').textContent,'Unreviewed');
w.innerWidth=1280;w.dispatchEvent(new w.Event('resize'));assert.equal(many('.cards[hidden]').length,0);
w.close();
console.log('PASS: lane order, three preview labels, key changes, repeat guard, Escape, moves, advance, undo, Saved and Unreviewed memory, notes, dialog isolation, narrow and wide layout.');
