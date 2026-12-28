const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
const script=fs.readFileSync('macos/PortalAgent.js','utf8');
const url='https://job-boards.greenhouse.io/example/jobs/123';
function fixture(){
  const w=new JSDOM(`
    <h1>Software Engineer - Intern</h1>
    <form>
      <label>First name*<input id="first_name" required></label>
      <label>Email<input id="email" value="private@example.org" type="email"></label>
      <label>Question<textarea rows="4"></textarea></label>
      <label>Source<select><option value=""></option><option>Other</option></select></label>
      <label for="candidate-location">Location*</label>
      <div class="select__container">
        <div class="select__control">
          <div><input id="candidate-location" role="combobox" aria-expanded="false"></div>
        </div>
      </div>
      <label for="resume">Résumé*</label><input type="file" id="resume" hidden>
      <label>Manual consent<input></label>
      <input type=hidden name=token value="hidden-test">
      <input type=checkbox aria-label="I agree">
      <button>Submit application</button>
    </form>
  `,{url,runScripts:'outside-only'}).window;
  w.HTMLElement.prototype.getClientRects=()=>[1];
  const args={expectedOrigin:w.location.origin,expectedPath:w.location.pathname,company:'Example',role:'Software Engineer - Intern'};
  const run=w.Function(...Object.keys(args),'command',script);
  const invoke=(cmd,override={})=>run(...Object.values({...args,...override}),cmd);
  const inspect=()=>invoke({action:'inspect'});
  const fill=(field,value)=>invoke({action:'fill',field,value});
  return {w,invoke,inspect,fill}
}
function generic(markup){
  const href='https://careers.example.com/job?id=27';
  const {window:w}=new JSDOM('<h1>Software Engineer Intern</h1>'+markup,{url:href,runScripts:'outside-only'});
  w.HTMLElement.prototype.getClientRects=()=>[1];
  const args={expectedOrigin:w.location.origin,expectedPath:w.location.pathname,expectedHref:href,
    company:'Example',role:'Software Engineer Intern',generalPortal:true,approvedPage:false};
  const run=w.Function(...Object.keys(args),'command',script);
  const invoke=(cmd,override={})=>run(...Object.values({...args,...override}),cmd);
  const inspect=override=>invoke({action:'inspect'},override);
  const fill=(field,value)=>invoke({action:'fill',field:field.id,value});
  const advance=()=>invoke({action:'advance'});
  return {w,d:w.document,invoke,inspect,fill,advance}
}
async function genericCases(){
  const large=generic('<label>School<input></label>'.repeat(100)+'<label>Degree<input required></label><button type=button>Next</button>');
  try{
    const review=large.inspect();
    assert.equal(review.truncated,true);assert(review.errors>0);
    assert.equal(review.advance,undefined);assert.equal(large.advance().status,'input')
  }finally{large.w.close()}
  const {w,d,invoke,inspect,fill}=generic(`
    <form>
      <fieldset><legend>Worked for the government?*</legend>
        <label><input name="agency" type="radio" value="y" required>Yes</label>
        <label><input name="agency" type="radio" value="n">No</label></fieldset>
      <div role="group" aria-labelledby="months" aria-required="true">
        <span id="months">Available start months</span>
        <label><input type="checkbox" value="06">June 2027</label>
        <label><input type="checkbox" value="07">July 2027</label>
      </div>
      <fieldset><legend>Consent to data processing</legend>
        <label><input name="privacy" type="radio">Yes</label>
        <label><input name="privacy" type="radio">No</label>
        <label><input type="checkbox">Option</label>
      </fieldset>
      <label><input type="checkbox">I accept these terms</label>
      <label><input type="checkbox">Yes</label>
      <label>Address<input id="street"></label>
      <button type="submit">Submit application</button>
    </form>`);
  try{
    const first=inspect();
    assert.equal(first.status,'ok');assert.equal(first.errors,0);
    assert.equal(inspect({expectedHref:'https://careers.example.com/job?id=28'}).status,'outside');
    assert.equal(inspect({role:'Unrelated Job'}).status,'outside');
    assert.equal(inspect({role:'Unrelated Job',approvedPage:true}).status,'ok');
    assert.equal(inspect({role:'Unrelated Job',expectedHref:undefined,approvedPage:true}).status,'outside');
    assert.equal(inspect({company:'Exam'}).status,'outside');
    const [agency,june,july,...rest]=first.fields;
    assert.equal(agency.type,'radio');assert.equal(agency.label,'Worked for the government?*');
    assert(agency.required&&agency.editable&&!agency.filled);
    assert.deepEqual([...agency.options],['Yes','No']);
    assert.deepEqual([...invoke({action:'options',field:agency.id}).options],['Yes','No']);
    assert.equal((await fill(agency,'y')).status,'input');
    assert.equal((await fill(agency,'No')).filled,true);
    assert.equal(d.querySelector('[name=agency]:checked').value,'n');
    assert.equal((await fill(agency,'Yes')).reason,'already_filled');
    assert(inspect().fields[0].filled);
    assert.equal(june.type,'checkbox');assert(june.label.includes('Available start months'));
    assert.deepEqual([...june.options],['June 2027']);
    assert(june.required&&july.required);
    assert.equal((await fill(june,'July 2027')).status,'input');
    assert.equal((await fill(june,'June 2027')).filled,true);
    const current=inspect();
    assert(current.fields[1].filled&&!current.fields[2].filled&&!current.fields[2].required);
    assert.equal(d.querySelectorAll('input[type=checkbox]:checked').length,1);
    assert.equal((await fill(june,'June 2027')).reason,'already_filled');
    assert.equal(current.errors,0);
    for(const field of rest.slice(0,-1)){
      assert.equal(field.editable,false,field.label);
      assert.equal((await fill(field,field.options?.[0]||'Yes')).status,'input');
    }
    const address=rest.at(-1);
    assert(address.editable);
    d.querySelector('form').action='https://external.example.org/receiver';
    assert.equal((await fill(address,'A')).status,'input');
    assert.equal(inspect().fields.at(-1).editable,false);
    assert.equal(d.querySelector('#street').value,'');
    d.querySelector('form').action='/self';
    w.history.replaceState({},'', '?id=28');
    assert.equal((await fill(july,'July 2027')).status,'outside')
  }finally{w.close()}
  for(const bad of [
    '<fieldset><legend>Region</legend><label><input name="x" type="radio">A</label><label><input name="x" type="radio">A</label></fieldset>',
    '<fieldset><legend>Region</legend><label><input name="x" type="radio">A</label><label hidden><input name="x" type="radio" checked>B</label></fieldset>',
    '<form action="https://foreign.example"><label><input type="checkbox">June</label></form>',
    '<label><input type="checkbox" onclick="this.form.submit()">June</label>',
    '<label><input type="checkbox" role="button">June</label>',
    '<form action="https://foreign.example"><label>Name<input></label><input type=hidden name=action></form>',
    '<label><input type="checkbox">I understand this privacy notice</label>',
    '<label><input type="checkbox">By selecting this option I confirm this application is accurate</label>',
    '<label><input type="checkbox" name="acceptTerms">Remember choice</label>',
    '<label><input type="checkbox" aria-describedby="law">Choose</label><p id="law">I agree to the policy</p>'
  ]){
    const x=generic(bad);
    try{assert.equal(x.inspect().fields[0].editable,false,bad)}finally{x.w.close()}
  }
}
async function toggleCases(){
  const buttons='<button type="button" aria-pressed="false">Yes</button><button type="button" aria-pressed="false">No</button>';
  const group='<div role="group" aria-labelledby="question">'+buttons+'</div>';
  const x=generic(
    '<form><div><input type=file hidden aria-label="Autofill from resume"></div>'+
    '<div class="file-upload" aria-label="Résumé" aria-required="true">Resume* <span>Resume.pdf</span></div>'+
    '<fieldset><legend>Start months*</legend><label><input type=checkbox>May 2027</label>'+
    '<label><input type=checkbox checked>June 2027</label></fieldset>'+
    '<p id="question">Prior US Government employment?*</p>'+group+
    '<button type="submit">Submit application</button></form>');
  try{
    let submissions=0;
    x.d.querySelector('form').onsubmit=e=>{e.preventDefault();submissions++};
    const toggles=x.d.querySelectorAll('button[aria-pressed]');
    for(const b of toggles)b.addEventListener('click',()=>b.setAttribute('aria-pressed','true'));
    const initial=x.inspect();
    const parser=initial.fields.find(f=>f.label==='Autofill from resume');
    assert(!parser?.required&&!parser?.filled,'Unrelated upload label must not mark the parser required or filled');
    const q=initial.fields.find(f=>f.label==='Prior US Government employment?*');
    assert(q&&q.type==='radio'&&q.required&&q.editable&&!q.filled);
    assert.deepEqual([...q.options],['Yes','No']);
    assert.equal((await x.fill(q,'no')).status,'input');
    assert.equal((await x.fill(q,'No')).filled,true);
    assert.equal(toggles[0].getAttribute('aria-pressed'),'false');
    assert.equal(toggles[1].getAttribute('aria-pressed'),'true');
    assert.equal((await x.fill(q,'Yes')).reason,'already_filled');
    const result=x.inspect();
    assert(result.submitVisible&&!result.errors);
    assert(result.fields.some(f=>f.label==='Résumé'&&f.required&&f.filled));
    assert(!result.fields.some(f=>f.required&&!f.filled));
    assert.equal(submissions,0);
  }finally{x.w.close()}
  for(const [question,controls] of [
    ['Do you consent?',buttons],['I have read the privacy notice',buttons],['',buttons],
    ['Can you work on-site?',buttons.replace('type="button"','type="submit"')],
    ['Can you work on-site?',buttons.replace('type="button"','')],
    ['Can you work on-site?',buttons.replace('type="button"','type="button" disabled')],
    ['Can you work on-site?',buttons.replace('>No<','>Yes<')],
    ['Can you work on-site?',buttons.replace('aria-pressed="false"','aria-pressed="true"')],
    ['Can you work on-site?',buttons.replace('aria-pressed="false"','aria-pressed="mixed"')],
    ['Can you work on-site?',buttons.replace('aria-pressed','onclick="this.form.submit()" aria-pressed')],
    ['Can you work on-site?',buttons.replace('aria-pressed','formaction="/submit" aria-pressed')],
    ['Can you work on-site?',buttons.replace('aria-pressed','aria-label="Submit" aria-pressed')]
  ]){
    const t=generic('<form><fieldset><legend>'+question+'</legend>'+controls+'</fieldset></form>');
    try{assert(!t.inspect().fields.some(f=>f.editable),question+controls)}finally{t.w.close()}
  }
}
async function navigationCases(){
  for(const [markup,label] of [
    ['<button type="button">Apply now</button>','Apply now'],
    ['<p>We will review your application shortly.</p><button type="button">Apply</button>','Apply'],
    ['<button role="tab" aria-selected="false">Application</button>','Application'],
    ['<a href="/job/27/apply">Apply</a>','Apply'],
    ['<a href="https://apply.example.org/27">Apply</a>','Apply'],
    ['<form><label>Name<input value="Applicant"></label><button type="button">Next</button></form>','Next']
  ]){
    const x=generic(markup);
    try{
      let clicks=0;
      x.d.addEventListener('click',e=>{e.preventDefault();clicks++});
      assert.equal(x.advance().status,'input');
      assert.equal(x.inspect().advance,label);
      assert.equal(x.invoke({action:'advance',value:'Submit'}).status,'input');
      assert.equal(x.inspect().advance,label);
      assert.equal(x.advance().advanced,true);
      assert.equal(clicks,1);
      assert.equal(x.advance().status,'input');
      x.inspect();
      const node=x.d.querySelector('a,button');
      node.replaceWith(node.cloneNode(true));
      assert.equal(x.advance().status,'input');
      x.inspect();
      x.d.querySelector('h1').textContent='Different role';
      assert.equal(x.advance().status,'outside');
      assert.equal(clicks,1);
    }finally{x.w.close()}
  }
  for(const bad of [
    '<form><button>Next</button></form>',
    '<form id="f"></form><button form="f">Next</button>',
    '<button type="submit">Next</button>',
    '<button type="button" name="submit">Next</button>',
    '<button type="button" aria-label="Submit application">Next</button>',
    '<button type="button" onclick="this.form.submit()">Next</button>',
    '<p>By clicking Next you agree to the terms</p><button type="button">Next</button>',
    '<p>Review your application</p><button type="button">Apply</button>',
    '<a href="https://127.0.0.1/apply">Apply</a>',
    '<a href="https://careers.internal/apply">Apply</a>',
    '<button type="button" disabled>Apply</button>',
    '<button type="button">Next</button><button type="button">Submit application</button>',
    '<form><label>Name<input required></label><button type="button">Next</button></form>',
    '<button type="button">Apply and submit</button>',
    '<button type="button">Next</button><button type="button">Next</button>',
    '<button role="tab" aria-selected="true">Application</button>',
    '<form><label>Name<input value="Applicant"></label><button type="button">Apply</button></form>',
    '<form action="https://external.example"><button type="button">Next</button></form>',
    '<a href="javascript:alert(1)">Apply</a>',
    '<a href="/submit-application">Apply</a>',
    '<a href="https://example.org/apply?step=submit">Apply</a>',
    '<a href="https://user@careers.example.com/apply">Apply</a>',
    '<a href="http://careers.example.com/apply">Apply</a>',
    '<a href="/apply" download>Apply</a>',
    '<a href="/apply">Next</a>',
    '<a href="/apply">Apply</a><input type="password">'
  ]){
    const x=generic(bad);
    try{
      let clicks=0;
      x.d.addEventListener('click',e=>{e.preventDefault();clicks++});
      assert.equal(x.inspect().advance,undefined,bad);
      assert.notEqual(x.advance().advanced,true,bad);
      assert.equal(clicks,0,bad)
    }finally{x.w.close()}
  }
}
(async()=>{
  await genericCases();
  await toggleCases();
  await navigationCases();
  const {w,invoke,inspect,fill}=fixture(),d=w.document;
  let submissions=0;
  d.querySelector('form').onsubmit=e=>{e.preventDefault();submissions++};
  try{
    const initial=inspect();
    assert.equal(initial.status,'ok');assert.equal(initial.errors,0);assert.equal(initial.submitVisible,true);
    assert(!JSON.stringify(initial).includes('private@example.org'));
    assert(!JSON.stringify(initial).includes('hidden-test'));
    const [first,email,essay,source,city,resume,consent,agree]=initial.fields;
    assert(first.editable&&first.required&&email.filled);
    assert(resume.required&&!resume.editable&&!consent.editable&&!agree.editable);
    assert.equal((await fill(email.id,'different')).reason,'already_filled');
    assert.equal((await fill(first.id,'Jane')).filled,true);
    assert.equal(d.querySelector('#first_name').value,'Jane');
    assert.equal((await fill(first.id,'overwrite')).reason,'already_filled');
    assert.equal((await fill(essay.id,'First line\nSecond line')).filled,true);
    assert.equal((await fill(source.id,'Unknown')).status,'input');
    assert.equal((await fill(source.id,'Other')).filled,true);
    assert.equal((await fill(consent.id,'Yes')).status,'input');
    assert.equal((await fill(agree.id,'Yes')).status,'input');
    assert.equal((await fill(resume.id,'PDF')).status,'input');
    assert.equal(invoke({action:'submit',field:city.id}).status,'input');
    for(const override of [{expectedPath:'/other'},{expectedOrigin:'https://foo.example'},{company:'Other'},{role:'Not this job'}])
      assert.equal(invoke({action:'inspect'},override).status,'outside');
    for(const [markup,status] of [['<p>Security check</p>','verification'],['<input autocomplete="one-time-code">','verification'],
      ['<input type="password">','signin'],['<p>Thank you for applying</p>','history'],['<div role="dialog"></div>','input']]){
      d.body.insertAdjacentHTML('beforeend',markup);
      assert.equal(inspect().status,status);assert.equal((await fill(city.id,'Town')).status,status);
      d.body.lastElementChild.remove()
    }
    d.body.insertAdjacentHTML('beforeend','<div class="grecaptcha-badge"><iframe title="reCAPTCHA"></iframe></div>');
    const badge=d.body.lastElementChild,frame=badge.querySelector('iframe');
    frame.getBoundingClientRect=()=>({height:60});
    assert.equal(inspect().status,'ok');
    for(const [title,height,badged] of [['reCAPTCHA',60,false],['reCAPTCHA',78,true],['hCaptcha',60,true],['reCAPTCHA challenge',60,true]]){
      frame.title=title;
      frame.getBoundingClientRect=()=>({height});
      badge.classList.toggle('grecaptcha-badge',badged);
      assert.equal(inspect().status,'verification',title);
      assert.equal((await fill(city.id,'Town')).status,'verification');
      assert.equal(d.querySelector('#candidate-location').value,'')
    }
    badge.remove();
    const input=d.querySelector('#candidate-location');
    input.onmousedown=()=>{
      input.setAttribute('aria-expanded','true');
      input.setAttribute('aria-controls','choices');
      d.querySelector('.select__container').insertAdjacentHTML('beforeend','<div role="listbox" id="choices"></div>')
    };
    input.oninput=()=>{
      const list=d.querySelector('#choices');
      if(input.value==='Los Angeles'){
        list.innerHTML='<div role="option">Los Angeles, CA</div><button role="option">Fake option</button>';
        list.firstElementChild.onclick=()=>{
          input.value='';input.setAttribute('aria-expanded','false');
          d.querySelector('.select__control').insertAdjacentHTML('afterbegin','<div class="select__single-value">Los Angeles, CA</div>');
          list.remove()
        }
      }
    };
    const choices=await invoke({action:'options',field:city.id,value:'Los Angeles'});
    assert.deepEqual(Array.from(choices.options),['Los Angeles, CA']);
    assert.equal((await fill(city.id,'Fake option')).status,'input');
    assert.equal((await fill(city.id,'Los Angeles, CA')).filled,true);
    assert(!JSON.stringify(inspect()).includes('Los Angeles'));
    assert.equal((await fill(city.id,'Other')).reason,'already_filled');
    input.replaceWith(input.cloneNode(true));
    assert.equal((await fill(city.id,'Other')).reason,'stale_field');
    const control=d.querySelector('.select__control');
    control.innerHTML='<input id="country" aria-label="Country*" class="select__input" role="combobox" aria-expanded="false">';
    const country=d.querySelector('#country'),countryId=inspect().fields.find(f=>f.label==='Country*').id;
    country.onkeyup=event=>{
      assert.equal(event.key,'ArrowDown');
      country.setAttribute('aria-expanded','true');country.setAttribute('aria-controls','country-list');
      control.insertAdjacentHTML('afterend','<div id="country-list" role="listbox"><div role="option">United States +1</div></div>');
      const list=d.querySelector('#country-list');
      list.firstElementChild.onclick=()=>{
        country.value='';country.setAttribute('aria-expanded','false');list.remove();
        control.insertAdjacentHTML('afterbegin','<span class="select__single-value">+1</span>')
      }
    };
    const countryChoices=await invoke({action:'options',field:countryId,value:'United States'});
    assert.equal(countryChoices.options[0],'United States +1');
    assert.equal((await fill(countryId,'United States +1')).filled,true);
    assert.equal(inspect().fields.find(f=>f.id===countryId).filled,true);
    d.querySelector('#resume').remove();
    d.querySelector('form').insertAdjacentHTML('beforeend','<section>Résumé*<div class="file-upload">private-name.pdf</div></section>');
    const attached=inspect();
    assert(attached.fields.some(f=>f.type==='file'&&f.filled));
    assert(!JSON.stringify(attached).includes('private-name'));
    d.querySelector('form').insertAdjacentHTML('beforeend',`
      <div class="file-upload" aria-labelledby="q1" aria-required="true">
        <span id="q1">Upload an unofficial undergraduate transcript (.pdf only).*</span>
        <div><label for="doc1">Attach</label><input id="doc1" type=file hidden></div>
      </div>
      <div class="file-upload" aria-labelledby="q2" aria-required="true">
        <span id="q2">Submit a writing sample.*</span>
        <label for="doc2">Attach</label><input id="doc2" type=file>
      </div>`);
    const upload=label=>inspect().fields.find(f=>f.type==='file'&&f.label===label);
    for(const label of ['Transcript','Writing sample']){
      assert(upload(label).required);
      assert(!upload(label).filled);
      assert(!upload(label).editable)
    }
    d.querySelector('#doc1').parentElement.textContent='private-academic-record.pdf';
    assert(upload('Transcript').filled);
    assert(!upload('Writing sample').filled);
    assert(!JSON.stringify(inspect()).includes('private-academic-record'));
    assert.equal(submissions,0);
    console.log('PASS isolated form inspection, exact choices, grouped questions, optional uploads, one-step navigation and no submission.')
  }finally{w.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
