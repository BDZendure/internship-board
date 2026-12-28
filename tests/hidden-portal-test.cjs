const assert=require('node:assert/strict'),fs=require('node:fs'),{JSDOM}=require('jsdom');
const script=fs.readFileSync('macos/PortalAgent.js','utf8');
const workday='https://example.wd5.myworkdayjobs.com/en-US/Careers/job/Austin/Software-Intern_J123/apply/applyManually';
const other='https://careers.example.org/job/123';
function page(html,url=workday){
  const w=new JSDOM('<h2>Example Software Intern</h2>'+html,{url,runScripts:'outside-only'}).window;
  w.HTMLElement.prototype.getClientRects=function(){return this.hidden?[]:[{}]};
  const d=w.document, clicks=[];
  d.addEventListener('click',e=>{clicks.push(e.target.id);e.preventDefault()});
  d.addEventListener('submit',()=>assert.fail('never submit'));
  const args={expectedOrigin:w.location.origin,expectedPath:w.location.pathname,expectedHref:url,company:'Example',
    role:'Software Intern',generalPortal:url===other,approvedPage:false,privacyEnabled:false};
  const run=w.Function(...Object.keys(args),'command',script);
  const invoke=(action,params={},extra={})=>run(...Object.values({...args,...extra}),{action,...params});
  const inspect=()=>invoke('inspect'), interact=field=>invoke('interact',{field});
  return {w,d,clicks,invoke,inspect,interact}
}
const dialog='<aside role="dialog"><h3>Cookie settings</h3><p>We use cookies</p><button type="button" id="reject">Reject all</button><button type="button" id="yes">Accept all</button></aside>';
const widget='<div data-automation-id="formField-primaryQuestionnaire"><label id="label">Are you at least 18 years old? *</label>'+
  '<button type="button" id="age" aria-haspopup="listbox" aria-labelledby="label" aria-expanded="false" aria-required="true" aria-controls="list">Select One</button></div>'+
  '<ul role="listbox" id="list" hidden><li role="option" id="y">Yes</li><li role="option" id="n">No</li></ul>';
const next='<button type="button" data-automation-id="bottom-navigation-next-button" id="advance">Save and Continue</button>';
async function cases(){
  const footer='<button data-automation-id="pageFooterNextButton">Save and Continue</button>';
  const prompt=(key,label,items='')=>'<div data-automation-id="formField-'+key+'"><label for="'+key+'">'+label+'*</label>'+
    '<div data-automation-id="multiSelectContainer"><div data-automation-id="multiselectInputContainer">'+
    '<input type=text id="'+key+'"></div>'+items+'</div></div>';
  const selected=v=>'<ul role="listbox" data-automation-id="selectedItemList"><li><div role="option" data-automation-id="selectedItem">'+
    '<p data-automation-id="promptOption">'+v+'</p></div></li></ul>';
  const phone=prompt('countryPhoneCode','Country Phone Code',selected('United States (+1)'));
  for(const mode of ['open','unrelated','conflict','unfocused','leaf','subchoice','unsafe']){
    const p=page('<h3>My Information</h3>'+phone+
      prompt('source','How Did You Hear About Us?').replace('type=text','data-automation-id="searchBox" type=text')+
      '<div role="listbox" data-automation-id="'+(mode==='unrelated'?'other':'activeListContainer')+'">'+
      '<div role="option" id="row" data-automation-id="menuItem" aria-label="'+(mode==='conflict'?'Submit':'Other not checked')+'">'+
      '<div data-automation-id="promptLeafNode"><div data-automation-id="promptOption">Other</div></div></div></div>');
    try{
      const input=p.d.getElementById('source');
      if(mode==='subchoice'||mode==='unsafe'){
        const radio=p.d.createElement('input');
        radio.type=mode==='subchoice'?'radio':'submit';
        radio.dataset.automationId='radioBtn';
        p.d.querySelector('#row [data-automation-id=promptLeafNode]').prepend(radio)
      }
      if(mode!=='unfocused')input.focus();
      const field=p.inspect().fields[1].id;
      const result=await p.invoke('options',{field});
      assert.equal(result.status==='ok',mode==='open'||mode==='leaf'||mode==='subchoice');
      if(mode==='leaf'||mode==='subchoice'){
        p.d.querySelector('#row [data-automation-id=promptOption]').onclick=()=>{
          input.parentElement.insertAdjacentHTML('afterend',selected('Other'));
          p.d.querySelector('#row').parentElement.remove()
        };
        assert.equal((await p.invoke('fill',{field,value:'Other'})).status,'ok');
        assert(p.inspect().fields[1].filled)
      }
      if(mode==='open'){
        assert.deepEqual(Array.from(result.options),['Other']);
        input.blur();
        assert.notEqual((await p.invoke('fill',{field,value:'Other'})).status,'ok');
      }
      assert(!p.clicks.includes('row'));
    }finally{p.w.close()}
  }
  for(const url of [workday,workday.replace('/applyManually','')]){
    const p=page('<h3>My Information</h3>'+phone+footer,url);
    try{
      const r=p.inspect();
      assert.equal(r.step,'My Information');
      assert(r.fields[0].filled&&!r.fields[0].editable,'selected phone code must not be overwritten');
      assert.equal(r.advance,'Save and Continue');
      assert.equal(p.invoke('advance').advanced,true);
      assert.deepEqual(p.clicks,['']);
    }finally{p.w.close()}
  }
  for(const html of ['<h3>My Information</h3>'+phone.replace('selectedItemList','searchResults')+footer,
    '<h3>My Information</h3>'+phone+footer.replace('Continue','Submit'),'<h3>Review</h3>'+phone+footer,
    '<h3>My Information</h3>'+phone+'<form>'+footer+'</form>']){
    const p=page(html);
    try{assert(!p.inspect().advance);assert(!p.invoke('advance').advanced);assert(!p.clicks.length)}finally{p.w.close()}
  }
  for(const changed of [false,true]){
    const p=page('<h3>My Information</h3>'+phone+prompt('source','How Did You Hear About Us?')+footer);
    try{
      const input=p.d.getElementById('source'),box=input.closest('[data-automation-id=multiSelectContainer]');
      input.addEventListener('click',()=>{
        box.insertAdjacentHTML('beforeend','<ul role="listbox"><li role="option" id="other">Other</li></ul>');
        p.d.querySelector('#other').onclick=e=>e.target.parentElement.outerHTML=selected('Other');
      });
      const field=p.inspect().fields[1];
      assert.equal(field.type,'combobox');
      assert.equal(field.filled,false);
      assert(!p.inspect().advance);
      assert.deepEqual(Array.from((await p.invoke('options',{field:field.id})).options),['Other']);
      if(changed)box.querySelector('ul').innerHTML=box.querySelector('ul').innerHTML;
      const result=await p.invoke('fill',{field:field.id,value:'Other'});
      assert.equal(result.status==='ok',!changed);
      assert.equal(p.inspect().fields[1].filled,!changed);
    }finally{p.w.close()}
  }
  for(const unsafe of [false,true]){
    const p=page('<div role="radiogroup" aria-label="Preferred office" aria-required="true">'+
      '<button type="button" role="radio" aria-checked="false" id="one">London</button>'+
      '<button type="'+(unsafe?'submit':'button')+'" role="radio" aria-checked="false" id="two">Boston</button></div>',other);
    try{
      const field=p.inspect().fields[0];
      assert(field&&field.required&&field.editable===!unsafe);
      p.d.querySelector('#two').onclick=e=>e.target.setAttribute('aria-checked','true');
      const result=await p.invoke('fill',{field:field.id,value:'Boston'});
      assert.equal(result.status,unsafe?'input':'ok');
      assert.equal(p.inspect().fields[0].filled,!unsafe);
      assert.deepEqual(p.clicks,unsafe?[]:['two']);
    }finally{p.w.close()}
  }
  for(const url of [other,workday]){
    const {w,d,inspect,invoke,interact,clicks}=page(dialog,url);
    try{
      const first=inspect();
      assert.equal(first.reason,'optional_cookies');
      assert.deepEqual(Array.from(first.controls,c=>c.kind),['decline_cookies']);
      const id=first.controls[0].id;
      assert.equal(invoke('interact',{field:id,value:'Accept all'}).status,'input');
      assert.equal(interact(id).status,'input');
      d.querySelector('#reject').replaceWith(d.querySelector('#reject').cloneNode(true));
      assert.equal(interact(id).status,'input');
      assert.equal(interact(inspect().controls[0].id).status,'ok');
      assert.equal(interact(id).status,'input');
      assert.deepEqual(clicks,['reject']);
    }finally{w.close()}
  }
  for(const body of [dialog.replace('Reject all','Accept'),dialog.replace('type="button"','type="submit"'),
      dialog.replace('Reject all','Reject all and submit'),dialog.replace('id="reject"','id="reject" aria-label="Submit"'),
      dialog+'<input type="password">',dialog+dialog,dialog+'<p>Verify your email</p>',
      dialog.replace('We use cookies','I agree to the Terms and Conditions')]){
    const p=page(body);
    try{assert(!p.inspect().controls);assert(!p.clicks.length)}finally{p.w.close()}
  }
  for(const url of [workday,other]){
    const p=page('<h3>Application Questions</h3>'+widget+next,url);
    try{
      const {d,invoke,inspect,clicks}=p,b=d.querySelector('#age'),list=d.querySelector('#list');
      b.onclick=()=>{b.setAttribute('aria-expanded','true');list.hidden=false};
      list.onclick=e=>{b.textContent=e.target.textContent;list.hidden=true;b.setAttribute('aria-expanded','false')};
      const initial=inspect(),field=initial.fields[0];
      assert(field.label.includes('at least 18')&&field.editable&&field.required&&!field.filled);
      assert(!initial.advance);
      assert.equal((await invoke('fill',{field:field.id,value:'Yes'})).status,'input');
      const menu=await invoke('options',{field:field.id});
      assert.deepEqual(Array.from(menu.options),['Yes','No']);
      const reply=await invoke('fill',{field:field.id,value:'Yes'});
      assert.equal(reply.status,'ok');
      assert(inspect().fields[0].filled);
      assert.equal((await invoke('fill',{field:field.id,value:'No'})).status,'input');
      assert.deepEqual(clicks,['age','y']);
      const result=inspect();
      if(url===workday){
        assert.equal(result.step,'Application Questions');
        assert.equal(result.advance,'Save and Continue');
        assert(invoke('advance').advanced);
        assert(!invoke('advance').advanced);
        assert.deepEqual(clicks,['age','y','advance']);
      }else assert(!result.advance);
    }finally{p.w.close()}
  }
  for(const html of [widget.replace('at least 18 years old','agreeing to the privacy policy'),
    widget.replace('type="button"','type="submit"'), widget.replace('id="age"','id="age" formaction="/submit"')]){
    const p=page(html);
    try{assert(!p.inspect().fields.some(f=>f.editable));assert(!p.clicks.length)}finally{p.w.close()}
  }
  for(const html of ['<h3>Review</h3>', '<h3>Voluntary Disclosures</h3>', '<h3>My Experience</h3><button>Submit</button>',
    '<h3>My Information</h3><p>By clicking Save and Continue, you agree to terms.</p>',
    '<h3>My Information</h3><p>By continuing, you accept our terms.</p>']){
    const p=page(html+next);
    try{assert(!p.inspect().advance);assert(!p.invoke('advance').advanced);assert(!p.clicks.length)}finally{p.w.close()}
  }
  for(const change of ['replace','disable','newRole','duplicate','navigation','consent']){
    const p=page(widget,other);
    try{
      const {d,w,inspect,invoke,clicks}=p,el=d.querySelector('#age'),list=d.querySelector('#list');
      el.onclick=()=>{el.setAttribute('aria-expanded','true');list.hidden=false};
      const field=inspect().fields[0].id;
      assert.equal((await invoke('options',{field})).status,'ok');
      if(change==='replace')list.innerHTML=list.innerHTML;
      if(change==='disable')el.disabled=true;
      if(change==='newRole')d.querySelector('h2').textContent='Another Job';
      if(change==='duplicate')list.append(list.firstElementChild.cloneNode(true));
      if(change==='navigation')w.history.replaceState({},'', '/other');
      if(change==='consent')d.querySelector('#label').textContent='Agree to terms?';
      assert.notEqual((await invoke('fill',{field,value:'Yes'})).status,'ok');
      assert.deepEqual(clicks,['age']);
    }finally{p.w.close()}
  }
  const history=page('<h3>My Experience</h3><section data-automation-id="workExperienceSection"><h4>Work Experience</h4>'+
    '<button id="work" type="button">Add Another</button></section><section><h4>Skills</h4><button type="button">Add</button></section>');
  try{
    const buttons=history.inspect().controls;
    assert.deepEqual(Array.from(buttons,c=>c.kind),['add_experience']);
    assert.equal(history.interact(buttons[0].id).status,'ok');
    assert.deepEqual(history.clicks,['work']);
  }finally{history.w.close()}
  for(const issue of ['','changed','wrong','submit']){
    const date=page('<h3>My Experience</h3><div data-automation-id="workExperience-1">'+
      '<div data-automation-id="formField-startDate" role="group" aria-label="From">'+
      '<input type="text" aria-label="Month" value="6"><input type="text" aria-label="Year" value="2026">'+
      '<button id="open" type="button" aria-label="Calendar"></button></div></div>'+
      '<section data-automation-id="resumeSection"><h4>Resume/CV</h4><span>private.pdf</span><span>Successfully Uploaded!</span></section>');
    try{
      const {d,inspect,interact,clicks}=date;
      d.querySelector('#open').onclick=()=>d.body.insertAdjacentHTML('beforeend',
        '<div role="dialog"><button id="month" type="'+(issue==='submit'?'submit':'button')+'" aria-label="Selected '+
        (issue==='wrong'?'July':'June')+' 2026">Jun</button></div>');
      const view=inspect();
      assert(!JSON.stringify(view).includes('private.pdf'));
      assert(view.fields.some(f=>f.label==='Résumé'&&f.filled&&!f.editable));
      assert.equal(view.controls[0].kind,'open_work_calendar');
      assert.equal(interact(view.controls[0].id).status,'ok');
      const pick=inspect().controls?.[0];
      if(issue==='wrong'||issue==='submit')assert.equal(pick,undefined);
      else{
        assert.equal(pick.kind,'confirm_work_month');
        if(issue==='changed')d.querySelector('input').value='8';
        assert.equal(interact(pick.id).status,issue?'input':'ok');
        assert.notEqual(interact(pick.id).status,'ok')
      }
      assert.deepEqual(clicks,issue?['open']:['open','month']);
    }finally{date.w.close()}
  }
  const error=page('<h3>Application error: a client-side exception has occurred</h3>',other);
  try{assert.equal(error.inspect().status,'error');assert(!error.clicks.length)}finally{error.w.close()}
}
cases().then(()=>console.log('PASS hidden portal controls, cookie rejection, dropdowns, experience and non-final Workday steps.'))
  .catch(e=>{console.error(e);process.exitCode=1});
