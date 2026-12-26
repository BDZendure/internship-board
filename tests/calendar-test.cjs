const {JSDOM}=require('jsdom');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const source=fs.readFileSync(__dirname+'/preview/Internships.html','utf8');
const job=(seen,i)=>({seen,id:'role-'+i,company:'Example '+i,role:'Intern',tier:i%3,url:'https://example.org/'+i});
const key='internship-board-v2';
function board(dates){
  const jobs=dates.map(job);
  const html=source.replace(/(<script id="listings"[^>]*>)([\s\S]*?)<\/script>/,(_,tag,data)=>
    tag+JSON.stringify({...JSON.parse(data),jobs})+'</script>');
  const w=new JSDOM(html,{url:'https://board.example',runScripts:'dangerously',beforeParse(win){
    win.structuredClone=structuredClone;
    win.localStorage.setItem(key,JSON.stringify({cards:{'role-1':{lane:3}},custom:[job('2024-02-22',99)]}))
  }}).window;
  const doc=w.document;
  const $=s=>doc.querySelector(s),all=s=>Array.from(doc.querySelectorAll(s));
  const press=(key,el=doc.activeElement)=>el.dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
  return {w,doc,$,all,press}
}
{
  const {w,doc,$,all,press}=board(['2024-02-29','2024-02-29','2024-02-12','2023-12-31']);
  try{
    const trigger=$('#dayButton'),popup=$('#dayOptions');
    const enabled=()=>all('.monthDay:enabled').map(d=>d.dataset.date);
    const previous=$('[aria-label="Previous month"]'),next=$('[aria-label="Next month"]');
    const original=w.localStorage.getItem(key);
    trigger.click();
    assert.equal($('#dateMonth').textContent,'February 2024');
    assert.deepEqual(enabled(),['2024-02-12','2024-02-29']);
    assert.equal(all('.monthDay:disabled').length,27);
    assert.equal($('.monthDay').parentElement.cellIndex,4);
    const unavailable=$('[data-date="2024-02-22"]');
    assert(unavailable.disabled);unavailable.click();
    assert(!popup.hidden);assert.equal($('#day').value,'');
    assert.equal(doc.activeElement.dataset.date,'2024-02-29');
    press('ArrowLeft');assert.equal(doc.activeElement.dataset.date,'2024-02-12');
    press('ArrowLeft');assert.equal($('#dateMonth').textContent,'December 2023');
    press('PageDown');assert.equal($('#dateMonth').textContent,'January 2024');assert.deepEqual(enabled(),[]);
    next.click();assert.equal($('#dateMonth').textContent,'February 2024');
    previous.click();next.click();
    press('ArrowRight',doc.body);press('ArrowRight',doc.body);
    assert($('#tip').hidden);assert.equal(w.localStorage.getItem(key),original);
    press('Escape');assert(popup.hidden);assert.equal(doc.activeElement,trigger);
    press('Enter');press('Home');press('End');press('Enter');
    assert(popup.hidden);assert.equal($('#day').value,'2024-02-29');
    assert.equal(all('.ticket').length,2);assert.equal(all('#dismissed .ticket').length,1);
    trigger.click();assert.equal($('.monthDay[aria-pressed=true]').dataset.date,'2024-02-29');
    $('.monthFoot button').click();assert.equal($('#day').value,'');assert.equal(all('.ticket').length,5);
  }finally{w.close()}
}
{
  const {w,$,all}=board([]);
  try{
    $('#dayButton').click();assert.equal(all('.monthDay:enabled').length,0);
    assert(all('.monthDay:disabled').length>=28);
    $('.monthFoot button').click();assert($('#dayOptions').hidden);
  }finally{w.close()}
}
console.log('PASS calendar availability, manual-only dates, month and year navigation, leap day, shortcut isolation, filtering across lanes, reset and empty feed.');
