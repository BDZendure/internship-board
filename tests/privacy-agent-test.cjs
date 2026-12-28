const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
const script=fs.readFileSync('macos/PortalAgent.js','utf8');
const href='https://job-boards.greenhouse.io/example/jobs/123';
const question='Privacy Policy Acknowledgment*';
const select='<select id="q" required><option value="">Select</option><option value="private-1">I acknowledge</option><option>No</option></select>';
const checkbox='<input type="checkbox" id="q" required>';
const combo='<div class="select__container"><div class="select__control"><input id="q" class="select__input" role="combobox" aria-expanded="false"></div></div>';
const show=(field=select,label=question,info='')=>'<section><label for="q">'+label+'</label>'+field+info+'</section>';
function fixture(markup){
  const w=new JSDOM('<h1>Engineering Intern</h1><form>'+markup+'<button>Submit Application</button></form>',{url:href,runScripts:'outside-only'}).window;
  const d=w.document,input=d.querySelector('#q'),form=d.querySelector('form');
  let events=0,submitted=0;
  form.onsubmit=e=>{e.preventDefault();submitted++};
  form.onchange=()=>events++;
  w.HTMLElement.prototype.getClientRects=()=>[{}];
  const config={expectedOrigin:w.location.origin,expectedPath:w.location.pathname,expectedHref:href,company:'Example',role:'Engineering Intern',privacyEnabled:true};
  const exec=w.Function(...Object.keys(config),'command',script);
  const run=(command,override={})=>exec(...Object.values({...config,...override}),command);
  const inspect=override=>run({action:'inspect'},override).fields?.[0];
  const ack=(field,override={},args={})=>run({action:'acknowledge_privacy',field:field?.id,...args},override);
  return {w,d,input,form,inspect,run,ack,events:()=>events,close(){w.close();assert.equal(submitted,0)}}
}
async function direct(){
  for(const [html,expected] of [[show(),'private-1'],[show(checkbox,'I acknowledge the Applicant Privacy Notice.'),true],
    [show(select.replace('I acknowledge','Yes'),'Candidate Privacy Notice Acknowledgement*'),'private-1']]){
    const f=fixture(html);
    try{
      for(const privacyEnabled of [undefined,false,1,'Yes']){
        const manual=f.inspect({privacyEnabled});
        assert(!manual.privacyAcknowledgment&&!manual.editable);
        assert.notEqual((await f.ack(manual)).status,'ok')
      }
      const ready=f.inspect();
      assert.equal(ready.privacyAcknowledgment,true);
      assert(!ready.editable&&!ready.filled&&!JSON.stringify(ready).includes('private-1'));
      assert.notEqual((await f.run({action:'fill',field:ready.id,value:'Yes'})).status,'ok');
      assert.notEqual((await f.run({action:'options',field:ready.id})).status,'ok');
      assert.notEqual((await f.ack(f.inspect(),{privacyEnabled:false})).status,'ok');
      assert.notEqual((await f.ack(f.inspect(),{},{value:'Yes'})).status,'ok');
      assert.notEqual((await f.ack(ready)).status,'ok');
      assert.equal(f.events(),0);
      assert.deepEqual({...await f.ack(f.inspect())},{status:'ok',filled:true});
      assert.equal(f.events(),1);
      assert.equal(expected===true?f.input.checked:f.input.value,expected);
      assert(f.inspect().filled&&!f.inspect().privacyAcknowledgment);
      assert.notEqual((await f.ack(ready)).status,'ok');
      assert.equal(f.events(),1)
    }finally{f.close()}
  }
}
async function rejected(){
  for(const html of [
    show(select,'Privacy Policy Acknowledgment and consent to processing*'),
    show(checkbox,'I certify I have read the Privacy Policy*'),
    show(checkbox,'I consent to the Privacy Policy*'),
    show(checkbox,'I agree to the Terms and Privacy Policy*'),
    show(checkbox,'I agree to data retention for future opportunities*'),
    show(checkbox,'I consent to demographic survey processing*'),
    show(select,'Privacy Policy Acknowledgment','<p>By selecting Yes you sign this agreement.</p>'),
    show(select.replace('required',''),'Privacy Policy Acknowledgment'),
    show(select.replace('required','disabled required')),show(select.replace('required','aria-invalid="true" required')),
    show(select.replace('required','aria-describedby="extra" required'))+'<span id="extra">You agree to data sharing.</span>',
    show(checkbox,question,'<p>Also subscribe to marketing.</p>'),
    show(checkbox.replace('required','onchange="send()" required')),
    show(checkbox.replace('required','checked required')),
    show(select.replace('I acknowledge','I agree to the terms')),
    show(select.replace('I acknowledge','I acknowledge and agree to data retention')),
    show(select.replace('No','Yes')),show(select.replace('No','Sign me up for updates')),
    show(select.replace('private-1','submit')),
    show(select)+show(checkbox).replaceAll('"q"','"q2"'),
    '<fieldset><legend>Additional consent</legend>'+show(checkbox)+'</fieldset>',
    '<label>Privacy Policy Acknowledgment*<input type=text id=q></label>'
  ]){
    const f=fixture(html);
    try{
      const first=f.inspect();
      assert(!first.privacyAcknowledgment&&!first.editable,html);
      assert.notEqual((await f.ack(first)).status,'ok',html);
      assert.equal(f.events(),0)
    }finally{f.close()}
  }
  for(const change of [
    f=>f.form.action='https://other.example/upload',
    f=>f.d.querySelector('label').textContent+=' and subscribe',
    f=>f.input.options[1].value='new',
    f=>f.input.replaceWith(f.input.cloneNode(true)),
    f=>f.input.insertAdjacentHTML('afterend','<div>I consent to future opportunities</div>'),
    f=>f.input.setAttribute('disabled',''),f=>f.input.value='No',
    f=>f.w.history.pushState(null,'','?job=changed'),
    f=>f.form.insertAdjacentHTML('beforeend','<dialog open>Confirm</dialog>'),
    f=>f.d.querySelector('h1').textContent='Design Intern'
  ]){
    const f=fixture(show());
    try{
      const ready=f.inspect();assert(ready.privacyAcknowledgment);
      change(f);
      assert.notEqual((await f.ack(ready)).status,'ok');
      assert.equal(f.events(),0)
    }finally{f.close()}
  }
}
async function greenhouse(){
  for(const scenario of ['ok','consent','extra','stale','disabled','popup','relabel']){
    const f=fixture(show(combo));
    try{
      const {input}=f;
      let selected=0;
      input.onkeyup=e=>{
        assert.equal(e.key,'ArrowDown');
        input.setAttribute('aria-expanded','true');
        input.setAttribute('aria-controls','menu');
        const label=scenario==='consent'?'I acknowledge and consent':'I acknowledge';
        const extra=scenario==='extra'?'<div role="option">Yes</div>':'';
        input.parentElement.insertAdjacentHTML('afterend','<div id="menu" role="listbox"><div role="option">'+label+'</div>'+extra+'</div>');
        f.d.querySelector('[role=option]').onclick=()=>{
          selected++;
          input.parentElement.insertAdjacentHTML('afterbegin','<div class="select__single-value">I acknowledge</div>');
          f.d.getElementById('menu').remove()
        }
      };
      const ready=f.inspect();
      assert(ready.privacyAcknowledgment&&!ready.editable);
      const step=await f.ack(ready);
      assert.equal(selected,0);
      if(['consent','extra'].includes(scenario)){
        assert.equal(step.status,'input');
        f.d.querySelectorAll('[role=option]').forEach((o,i)=>{o.textContent=i?'No':'I acknowledge'});
        assert.equal((await f.ack(ready)).status,'input')
      }else{
        assert.deepEqual({...step},{status:'pending',reason:'privacy_options'});
        if(scenario==='stale')f.d.querySelector('[role=option]').textContent='I agree to terms';
        if(scenario==='relabel')f.d.querySelector('label').textContent='I agree to cookies';
        if(scenario==='popup')f.form.insertAdjacentHTML('afterend','<dialog open>Confirm</dialog>');
        const answer=await f.ack(ready,{privacyEnabled:scenario!=='disabled'});
        if(scenario==='ok'){
          assert.deepEqual({...answer},{status:'ok',filled:true});assert(f.inspect().filled)
        }else assert.notEqual(answer.status,'ok')
      }
      assert.equal(selected,scenario==='ok'?1:0)
    }finally{f.close()}
  }
}
(async()=>{
  await direct();await rejected();await greenhouse();
  console.log('PASS explicit, page-bound privacy acknowledgment for required checkboxes, selects and Greenhouse, no bundled consent or submission.')
})().catch(error=>{console.error(error);process.exitCode=1});
