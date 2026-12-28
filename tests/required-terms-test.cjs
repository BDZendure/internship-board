const assert=require('node:assert/strict'),fs=require('node:fs'),{JSDOM}=require('jsdom');
const script=fs.readFileSync('macos/PortalAgent.js','utf8');
const workday='https://example.wd5.myworkdayjobs.com/Careers/job/Austin/Engineering-Intern_123/apply';
const basic='<input id="box" type="checkbox" required>';
const copy='I agree to the <a href="/terms">Terms and Conditions</a>.';
const wrap=(label=copy,input=basic)=>'<section><label for="box">'+label+'</label>'+input+'</section>';
const next='<button type="button" data-automation-id="pageFooterNextButton">Save and Continue</button>';
function fixture(markup=wrap(),url='https://careers.example.com/internship',footer='<button>Submit Application</button>'){
  const w=new JSDOM('<h1>Example Engineering Intern</h1><form>'+markup+footer+'</form>',{url,runScripts:'outside-only'}).window;
  w.HTMLElement.prototype.getClientRects=function(){return this.hidden?[]:[{}]};
  const d=w.document,el=d.querySelector('#box'),clicks=[];
  d.addEventListener('submit',e=>{e.preventDefault();clicks.push('submission')});
  d.addEventListener('click',e=>clicks.push(e.target.id||'other'));
  const config={company:'Example',role:'Engineering Intern',expectedOrigin:w.location.origin,expectedPath:w.location.pathname,
    expectedHref:url,generalPortal:new URL(url).hostname==='careers.example.com',termsEnabled:true,termsSession:'bound',privacyEnabled:false};
  const run=w.Function(...Object.keys(config),'command',script);
  const call=(command,override={})=>run(...Object.values({...config,...override}),command);
  const inspect=override=>call({action:'inspect'},override);
  const accept=(field,override,extra)=>call({action:'accept_terms',field:field?.id,...extra},override);
  return {w,d,el,clicks,call,inspect,accept};
}
(async()=>{
  for(const url of ['https://boards.greenhouse.io/example/jobs/23','https://jobs.ashbyhq.com/example/e996fb72/application',
    'https://jobs.lever.co/example/engineer/apply',workday]){
    const markup=wrap()+'<label><input type=checkbox id="ads">Subscribe to job alerts</label>';
    const f=fixture(markup,url);
    try{
      const fields=f.inspect().fields;
      assert.equal(fields.filter(x=>x.requiredTerms).length,1);
      assert.equal((await f.accept(fields[0])).status,'ok');
      assert(!f.d.querySelector('#ads').checked);
      assert.deepEqual(f.clicks,['box']);
    }finally{f.w.close()}
  }
  for(const html of [
    wrap(),wrap('I accept the Terms of Use.',basic.replace('required','aria-required="true"')),
    wrap('I agree to Example’s Terms &amp; Conditions'),
    wrap('I willingly accept the Terms and Conditions for submitting an application with Example.'),
    '<label>'+basic.replace(' required','')+'I agree to the applicant Terms &amp; Conditions *</label>',
    '<input id="box" type="checkbox" required aria-labelledby="title"><span id="title">I accept the Terms of Service</span>',
    '<button id="box" type="button" aria-required="true" role="checkbox" aria-checked="false" aria-label="I agree to the Terms and Conditions"></button>'
  ]){
    const f=fixture(html);
    try{
      if(f.el.tagName==='BUTTON')f.el.addEventListener('click',()=>f.el.setAttribute('aria-checked','true'));
      const field=f.inspect().fields[0];
      assert(field?.requiredTerms&&!field.editable&&field.required&&!field.filled,html);
      assert.notEqual((await f.call({action:'fill',field:field.id,value:'Yes'})).status,'ok');
      assert.notEqual((await f.accept(field)).status,'ok','inspection must be fresh');
      assert.equal((await f.accept(f.inspect().fields[0])).status,'ok');
      assert.notEqual((await f.accept(field)).status,'ok');
      assert(f.inspect().fields[0].filled&&!f.inspect().fields[0].requiredTerms);
      assert.deepEqual(f.clicks,['box'])
    }finally{f.w.close()}
  }
  for(const html of [
    ...['I have read and consent to the terms and conditions','I agree to the terms and privacy policy',
      'I agree to the terms and sign electronically','I agree to the terms and apply now','I accept marketing terms',
      'I authorize data processing','I agree to the terms for future openings','I certify all information is true',
      'I agree to Other’s Terms &amp; Conditions',
      'Yes, I have read and consent to the terms and conditions*','I agree to the terms for submitting an application with Another Employer.'].map(label=>wrap(label)),
    ...['','disabled required','checked required','aria-required="false" required','required onchange="submit()"',
      'required aria-label="I accept marketing"','required aria-disabled="true"','required aria-describedby="missing"'].map(t=>wrap(copy,basic.replace('required',t))),
    wrap().replace('</section>','<p>Also sign me up for marketing</p></section>'),
    wrap().replace('/terms','javascript:void(0)'),wrap().replace('/terms','/submit-application'),
    wrap().replace('href="/terms"','href="/terms" aria-label="Agree to credit check"'),
    wrap().replace('</section>','<p>By checking this box I release all claims.</p></section>'),
    wrap().replace('</section>','<p>By checking this box I agree to binding arbitration.</p></section>'),
    wrap('I accept the Terms and Conditions',basic.replace(' required',' required aria-describedby="info"'))+'<p id="info">Subscribe to job alerts</p>',
    '<fieldset><legend>Electronic signature</legend>'+wrap()+'</fieldset>',
    '<button type="submit" id="box" role="checkbox" aria-checked="false" aria-required="true">I accept the terms and conditions</button>',
    '<label><input type="checkbox" required id="box">I agree to terms and conditions<input type="text"></label>'
  ]){
    const f=fixture(html);
    try{
      const field=f.inspect().fields?.[0];
      assert(!field?.requiredTerms,html);
      assert.notEqual((await f.accept(field)).status,'ok',html);
      assert(!f.clicks.length)
    }finally{f.w.close()}
  }
  for(const change of [
    f=>{f.el.disabled=true},f=>{f.el.required=false},f=>{f.el.indeterminate=true},
    f=>{f.el.replaceWith(f.el.cloneNode(true))},f=>{f.d.querySelector('a').href='/revised'},
    f=>{f.d.querySelector('label').textContent+=' and notify me about openings'},
    f=>{f.d.querySelector('label').setAttribute('aria-label','I agree to data sharing')},
    f=>{f.el.setAttribute('aria-invalid','true')},f=>{f.el.form.action='/changed'},
    f=>{f.d.querySelector('h1').textContent='Other Role'},f=>f.w.history.replaceState({},'','?other'),
    f=>f.d.body.insertAdjacentHTML('beforeend','<dialog open>Verify your identity</dialog>')
  ]){
    const f=fixture();
    try{
      const field=f.inspect().fields[0];change(f);
      assert.notEqual((await f.accept(field)).status,'ok',String(change));
      assert(!f.clicks.length)
    }finally{f.w.close()}
  }
  const f=fixture();
  try{
    for(const setting of [false,1,undefined,'Yes']){
      assert(!f.inspect({termsEnabled:setting,privacyEnabled:true}).fields[0].requiredTerms);
      assert.notEqual((await f.accept(f.inspect().fields[0],{termsEnabled:setting})).status,'ok')
    }
    assert.notEqual((await f.accept(f.inspect().fields[0],{termsSession:'other'})).status,'ok');
    assert.notEqual((await f.accept(f.inspect().fields[0],{},{value:'Yes'})).status,'ok');
    assert(!f.clicks.length)
  }finally{f.w.close()}
  const stale=fixture();
  try{
    const field=stale.inspect().fields[0];
    stale.w.__internshipTerms.expires=0;
    assert.notEqual((await stale.accept(field)).status,'ok');
    assert(!stale.clicks.length)
  }finally{stale.w.close()}
  const mixed=fixture('<h3>Voluntary Disclosures</h3>'+wrap()+'<p>I certify my answers are complete.</p>',workday,next);
  try{
    assert.equal((await mixed.accept(mixed.inspect().fields[0])).status,'ok');
    assert(!mixed.inspect().advance);
    assert.deepEqual(mixed.clicks,['box'])
  }finally{mixed.w.close()}
  for(const step of ['Voluntary Disclosures','Application Questions','Review']){
    const p=fixture('<h3>'+step+'</h3>'+wrap(),workday,next);
    try{
      const page=p.inspect();
      assert(!page.advance);
      assert.equal((await p.accept(page.fields[0])).status,'ok');
      assert.equal(p.inspect().advance,step==='Review'?undefined:'Save and Continue');
      assert.deepEqual(p.clicks,['box']);
    }finally{p.w.close()}
  }
  console.log('PASS employer-independent required terms, single-use authorization, stale forms and submission guards.');
})().catch(e=>{console.error(e);process.exitCode=1})
