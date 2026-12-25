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
const labels=['Unreviewed','Save','Mark applied','Dismiss'];
init();
try{
 w.HTMLElement.prototype.getBoundingClientRect=()=>({top:90,bottom:560,width:480,height:470,left:200,right:680});
 const role=get().selected;
 press('ArrowRight');press('ArrowRight');
 assert.equal(get().cards[role].lane,3);
 $('#dismissed .ticket').click();
 assert.equal(get().selected,role);
 press('ArrowLeft');
 const tip=$('#tip').textContent;
 press('ArrowLeft');
 console.log('Dismissed → Left, Left:',tip,'→',get().cards[role].lane);
 assert.equal(get().cards[role].lane,0,'Left from Dismissed should return this card to Unreviewed');
 assert.equal(tip,'Unreviewed+←');
 assert.equal(get().selected,role);
 assert.equal($('#inbox .chosen').dataset.id,role);
 assert(!get().cards[role].applied);
 press('ArrowLeft');press('ArrowLeft');assert.equal(get().cards[role].lane,4);
 $('#applied .ticket').click();press('ArrowRight');press('ArrowRight');
 assert.equal(get().cards[role].lane,0);assert(!get().cards[role].applied);
 console.log('PASS: moving from either side stops in the middle and moving from middle reaches each side.');
}finally{w.close()}
