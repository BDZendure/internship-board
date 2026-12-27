const {JSDOM}=require('jsdom');
const assert=require('node:assert/strict'),fs=require('node:fs');
const html=fs.readFileSync(__dirname+'/preview/Internships.html','utf8');
const storage=new Map(),native=[];
function mount(dark,mac=true){
  let media;
  const w=new JSDOM(html,{url:'https://board.example',runScripts:'dangerously',beforeParse(win){
    win.structuredClone=structuredClone;
    win.HTMLDialogElement.prototype.showModal=function(){this.open=true};
    win.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new win.Event('close'))};
    Object.defineProperty(win,'localStorage',{value:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)}});
    win.internshipsMac=mac;
    if(mac)win.webkit={messageHandlers:{boardAppearance:{postMessage:async mode=>{native.push(mode)}}}};
    media=new win.EventTarget();media.matches=dark;
    win.matchMedia=query=>query==='(prefers-color-scheme: dark)'?media:{matches:false}
  }}).window;
  const id=name=>w.document.getElementById(name);
  id('settings').click();id('boardTab').click();
  return {w,id,theme:()=>w.document.documentElement.dataset.theme,
    change:dark=>{media.matches=dark;media.dispatchEvent(new w.Event('change'))},
    choose:index=>{id('appearanceButton').click();id('appearanceOptions').children[index].click()}}
}
let b=mount(true);
try{
  assert.ok(b.id('appearanceButton'),'Board settings should include an appearance dropdown');
  assert.deepEqual([...b.id('appearance').options].map(o=>o.text),['Adapt to system','Light','Dark']);
  assert.equal(b.id('appearance').value,'system');assert.equal(b.theme(),'dark');
  b.change(false);assert.equal(b.theme(),'light');
  b.choose(2);assert.equal(b.theme(),'dark');assert.equal(native.at(-1),'dark');
  b.change(true);b.change(false);assert.equal(b.theme(),'dark');
  b.w.close();b=mount(false);assert.equal(b.theme(),'dark');assert.equal(b.id('appearance').value,'dark');
  b.choose(1);b.change(true);assert.equal(b.theme(),'light');assert.equal(native.at(-1),'light');
  b.choose(0);assert.equal(native.at(-1),'system');assert.equal(b.theme(),'dark');
  b.change(false);assert.equal(b.theme(),'light');
  b.w.close();b=mount(true,false);
  assert.equal(b.id('appearance').value,'system');assert.equal(b.theme(),'dark');
  b.choose(1);assert.equal(b.theme(),'light');
  console.log('PASS system appearance, live changes, light/dark persistence, reset, Mac window and web fallback.')
}finally{b.w.close()}
