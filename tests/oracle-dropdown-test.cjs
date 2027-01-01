const assert=require('node:assert/strict');
const {test}=require('node:test');
const {JSDOM}=require('jsdom');
const script=require('./portal-source.cjs')('PortalAgent');
const url='https://example.fa.ocs.oraclecloud.com/hcmUI/CandidateExperience/en/sites/Students/job/123/apply';
function fixture(t,label='How did you hear about us?',choice='LinkedIn Job Board'){
  const w=new JSDOM(`<h1>Engineering Intern</h1>
    <form><label for="q">${label}*</label>
      <input role="combobox" aria-controls="choices" id="q" aria-expanded="false" required>
      <button>Submit application</button>
    </form>
    <ul id="choices" role="listbox" hidden><li role="option" aria-selected="false">${choice}</li></ul>
    <ul role="listbox"><li role="option">Unrelated</li></ul>`,{url,runScripts:'outside-only'}).window;
  const d=w.document,input=d.querySelector('#q'),list=d.querySelector('#choices'),item=list.firstElementChild;
  w.HTMLElement.prototype.getClientRects=()=>[1];
  // Simulate a hidden WebKit page on which each timer takes a full second.
  let elapsed=0,submissions=0;
  w.setTimeout=callback=>queueMicrotask(()=>{elapsed+=1000;callback()});
  w.Date.now=()=>elapsed;
  d.querySelector('form').onsubmit=e=>{e.preventDefault();submissions++};
  t.after(()=>{w.close();assert.equal(submissions,0)});
  const args={expectedOrigin:w.location.origin,expectedPath:w.location.pathname,expectedHref:url,
    company:'Example',role:'Engineering Intern',generalPortal:true};
  const run=w.Function(...Object.keys(args),'command',script);
  const invoke=(action,value)=>run(...Object.values(args),{action,field,value});
  const inspect=()=>invoke('inspect').fields[0];
  let field;
  field=inspect().id;
  const open=()=>{input.setAttribute('aria-expanded','true');list.hidden=false};
  const close=()=>{input.setAttribute('aria-expanded','false');list.hidden=true};
  const commit=()=>{input.value=choice;item.setAttribute('aria-selected','true');close()};
  return {input,list,item,open,close,commit,inspect,elapsed:()=>elapsed,
    options:value=>invoke('options',value),fill:()=>invoke('fill',choice)}
}

test('Oracle opens a closed read-only month list and accepts a selection made on mouseup',async t=>{
  const f=fixture(t,'Month','June');
  f.input.readOnly=true;
  f.input.addEventListener('click',f.open);
  f.item.addEventListener('mouseup',f.commit);
  const result=await f.options();
  assert.deepEqual(Array.from(result.options||[]),['June']);
  assert.equal((await f.fill()).filled,true);
  assert.equal(f.inspect().filled,true);
  assert.equal((await f.fill()).reason,'already_filled')
});

test('search is provisional until Oracle selects the exact option and closes the list',async t=>{
  const f=fixture(t);
  f.input.addEventListener('input',f.open);
  f.input.addEventListener('change',()=>f.input.setAttribute('aria-invalid','true'));
  f.item.addEventListener('click',()=>{f.input.value=f.item.textContent;f.close()});
  const result=await f.options('LinkedIn');
  assert.deepEqual(Array.from(result.options),['LinkedIn Job Board']);
  assert(!f.inspect().filled);
  await f.options('LinkedIn');
  assert.equal((await f.fill()).filled,true);
  const field=f.inspect();
  assert(field.filled&&!field.invalid&&!field.editable);
  assert(!JSON.stringify(field).includes('LinkedIn'))
});

test('exact search text requires an actual selection even if the list closes',async t=>{
  for(const selected of [false,true]){
    const f=fixture(t,'Month','June');
    f.input.addEventListener('input',f.open);
    f.item.addEventListener('click',selected?f.commit:f.close);
    await f.options('June');
    assert.equal((await f.fill()).status==='ok',selected);
    assert.equal(f.inspect().filled,selected)
  }
});

test('a missing menu returns before the native eight second deadline',async t=>{
  const f=fixture(t);
  assert.equal((await f.options()).reason,'not_confirmed');
  assert(f.elapsed()<8000,'native timeout would pause the session')
});

test('an open or invalid result cannot count as a completed field on inspection',async t=>{
  for(const invalid of [false,true]){
    const f=fixture(t);
    f.input.addEventListener('input',f.open);
    f.item.addEventListener('click',()=>{
      f.input.value=f.item.textContent;
      if(invalid){f.input.setAttribute('aria-invalid','true');f.close()}
    });
    await f.options('LinkedIn');
    assert.equal((await f.fill()).reason,'not_confirmed');
    const field=f.inspect();
    assert(!field.filled&&!field.editable);
    assert.notEqual((await f.options('Other')).status,'ok');
    assert.equal(f.input.value,'LinkedIn Job Board')
  }
});

test('pre-existing input, stale lists, duplicates and actionable descendants are preserved',async t=>{
  for(const change of [
    f=>f.input.value='Existing',
    f=>f.list.innerHTML=f.list.innerHTML,
    f=>f.list.append(f.item.cloneNode(true)),
    f=>f.item.innerHTML='<button>LinkedIn Job Board</button>',
    f=>f.item.setAttribute('aria-label','Other'),
    f=>f.item.setAttribute('aria-disabled','true'),
    f=>f.list.setAttribute('aria-multiselectable','true')
  ]){
    const f=fixture(t);
    let clicks=0;
    f.input.addEventListener('input',f.open);
    f.list.addEventListener('click',()=>clicks++);
    await f.options('LinkedIn');
    change(f);
    const before=f.input.value;
    assert.notEqual((await f.fill()).status,'ok');
    assert.equal(clicks,0,String(change));
    assert.equal(f.input.value,before)
  }
});

test('a closed keyboard-operated Oracle list opens on ArrowDown without pressing Enter',async t=>{
  const f=fixture(t,'Month','June');
  const keys=[];
  f.input.addEventListener('keydown',event=>{
    keys.push(event.key);
    if(event.key==='ArrowDown')f.open()
  });
  f.item.addEventListener('click',f.commit);
  const result=await f.options();
  assert.deepEqual(keys,['ArrowDown']);
  assert.deepEqual(Array.from(result.options),['June']);
  assert.equal((await f.fill()).filled,true)
});

test('losing the list association or selecting a different item cannot confirm a choice',async t=>{
  for(const conflict of [false,true]){
    const f=fixture(t);
    f.input.addEventListener('input',f.open);
    f.item.addEventListener('click',()=>{
      f.input.value=f.item.textContent;
      f.input.setAttribute('aria-expanded','false');
      if(conflict){
        f.list.insertAdjacentHTML('beforeend','<li role="option" aria-selected="true">Other</li>');
        f.close()
      }else f.input.removeAttribute('aria-controls')
    });
    await f.options('LinkedIn');
    assert.equal((await f.fill()).reason,'not_confirmed');
    assert(!f.inspect().filled)
  }
});

test('a delayed Oracle validation can confirm only the exact choice after blur',async t=>{
  for(const value of ['LinkedIn Job Board','Other','']){
    const f=fixture(t);
    f.input.addEventListener('input',f.open);
    f.item.addEventListener('click',()=>{
      f.commit();
      f.input.value=value;
      f.input.setAttribute('aria-invalid','true')
    });
    await f.options('LinkedIn');
    assert.equal((await f.fill()).reason,'not_confirmed');
    assert.equal(f.inspect().filled,false);
    f.input.removeAttribute('aria-invalid');
    f.input.blur();
    assert.equal(f.inspect().filled,value==='LinkedIn Job Board');
  }
});
test('dropping aria-controls when closing a still-present list cannot validate a choice',async t=>{
  const f=fixture(t);
  f.input.addEventListener('input',f.open);
  f.item.addEventListener('click',()=>{f.commit();f.input.removeAttribute('aria-controls')});
  await f.options('LinkedIn');
  assert.equal((await f.fill()).reason,'not_confirmed');
  assert.equal(f.inspect().filled,false)
});
test('a selection made before updating confirms after blur only with a different query and exact valid choice',t=>{
  for(const [value,query,valid] of [['LinkedIn Job Board','LinkedIn',true],['LinkedIn Job Board','LinkedIn Job Board',false],['Other','LinkedIn',false]]){
    const f=fixture(t);
    const state=f.input.ownerDocument.defaultView.__internshipFields;
    state.queries.set(f.input,query);
    state.unconfirmed=new WeakMap([[f.input,'LinkedIn Job Board']]);
    f.input.value=value;
    assert.equal(f.inspect().filled,valid)
  }
});
