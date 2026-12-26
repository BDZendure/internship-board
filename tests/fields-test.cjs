const {JSDOM}=require('jsdom');
const fs=require('node:fs'),assert=require('node:assert/strict');
const source=fs.readFileSync(__dirname+'/preview/Internships.html','utf8');
const dom=new JSDOM(source,{url:'https://board.example',runScripts:'dangerously',beforeParse(w){
  w.structuredClone=structuredClone;
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'))};
}});
const w=dom.window,doc=w.document,$=s=>doc.querySelector(s);
const press=key=>doc.activeElement.dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
const ring=(input,control=input)=>{
 input.focus();
 const css=w.getComputedStyle(control);
 assert.equal(css.outlineOffset,'2px');
 assert.match(css.outline,/3px solid (#000|rgb\(0, 0, 0\))/);
 assert.match(css.borderColor,/#000|rgb\(0, 0, 0\)/)
};
try{
 const day=$('#dayButton'),tier=$('#tierButton'),total=doc.querySelectorAll('.ticket').length;
 const initial=w.localStorage.getItem('internship-board-v2');
 assert.equal(tier.textContent,'All priorities');assert.equal(day.textContent,'All days');
 ring($('#search'),$('.search'));ring($('#notes'));
 Object.defineProperty(doc.documentElement,'clientWidth',{value:375});
 Object.defineProperty($('#tierOptions'),'offsetWidth',{value:199});
 tier.getBoundingClientRect=()=>({left:244,width:121,top:60,bottom:95});
 tier.click();assert.equal(tier.getAttribute('aria-expanded'),'true');
 assert.equal($('#tierOptions').style.left,'164px');
 assert.equal($('#tierOptions [aria-selected=true]').textContent,'All priorities');
 press('ArrowDown');assert.equal($('#tierOptions .pointed').textContent,'High priority');
 press('ArrowLeft');press('ArrowRight');press('s');press('Escape');
 assert.equal(tier.getAttribute('aria-expanded'),'false');assert.equal($('#tier').value,'');
 assert($('#tip').hidden);assert.equal(w.localStorage.getItem('internship-board-v2'),initial);
 tier.click();press('m');press('Enter');
 assert.equal($('#tier').value,'1');assert.equal(tier.textContent,'Medium priority');
 assert([...doc.querySelectorAll('.ticket .tag')].every(t=>t.dataset.level==='1'));
 tier.click();assert.equal($('#tierOptions [aria-selected=true]').textContent,'Medium priority');
 $('#tierOptions-0').click();assert.equal(doc.querySelectorAll('.ticket').length,total);
 day.click();const opt=$('#dayOptions .monthDay:enabled');assert(opt);
 const title=Array.from($('#day').options).find(o=>o.value===opt.dataset.date).text;
 opt.click();assert.equal(day.textContent,title);assert.notEqual($('#day').value,'');
 const seen=$('#day').value;
 day.click();press('Home');press('Escape');assert.equal($('#day').value,seen);
 day.click();$('#search').dispatchEvent(new w.Event('pointerdown',{bubbles:true}));assert($('#dayOptions').hidden);
 tier.click();press('End');press('Enter');assert.equal(tier.textContent,'Maybe');
 $('#search').value='does not exist';$('#search').dispatchEvent(new w.Event('input'));
 $('#inbox .empty button').click();
 assert.equal(day.textContent,'All days');assert.equal(tier.textContent,'All priorities');
 assert.equal(doc.querySelectorAll('.ticket').length,total);
 $('#add').click();assert($('#modal').open);ring($('.field input'));
 ring($('.field input[type=date]'));ring($('.field textarea'));
 const editor=$('#roleTierButton');editor.click();press('Home');press('Enter');
 assert.equal($('#roleTier').value,'0');assert.equal(editor.textContent,'High');
 editor.click();press('End');press('Escape');
 assert($('#modal').open);assert.equal(editor.textContent,'High');
 $('#close').click();assert(!$('#roleTierOptions'));
 console.log('PASS dropdown navigation, typing, focus rings, pointer selection, filters, clear, keyboard isolation, role editor and cancel.');
}finally{w.close()}
