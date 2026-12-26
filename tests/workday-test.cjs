const fs=require('node:fs'),assert=require('node:assert/strict'),{JSDOM}=require('jsdom');
const script=fs.readFileSync([__dirname+'/../macos/WorkdayLogin.js',__dirname+'/../../macos/WorkdayLogin.js'].find(fs.existsSync),'utf8');
const url='https://example.wd5.myworkdayjobs.com/en-US/Jobs/job/City/Engineer_REQ-1/apply/applyManually';
const origin=new URL(url).origin;
async function scenario(create,issue=''){
  const action=create?'Create Account':'Sign In';
  const name=create?'createAccount':'signIn';
  const dom=new JSDOM(`<h3 id="authViewTitle">${action}</h3>
    <form data-automation-id="signInFormo">
      <input data-automation-id="email" autocomplete="email">
      <input type="password" data-automation-id="password" autocomplete="${create?'new':'current'}-password">
      ${create?'<input type="password" data-automation-id="verifyPassword" autocomplete="new-password">':''}
      <button data-automation-id="${name}SubmitButton" type="submit">${action}</button>
    </form>
    <button>Submit application</button>`,{url,runScripts:'outside-only'});
  const w=dom.window,d=w.document,q=s=>d.querySelector(s);
  try{
    w.HTMLElement.prototype.getClientRects=function(){return this.hidden?[]:[{}]};
    const input=q('input'),submit=q('form button'),log=[];
    const custom=issue.startsWith('custom');
    if(custom){
      submit.setAttribute('aria-hidden','true');
      const accessible=d.createElement('div');
      accessible.setAttribute('role','button');
      accessible.tabIndex=0;
      accessible.setAttribute('aria-label',issue==='custom-label'?'Submit application':action);
      if(issue==='custom-hidden')accessible.hidden=true;
      if(issue==='custom-disabled')accessible.setAttribute('aria-disabled','true');
      submit.before(accessible);
      if(issue==='custom-duplicate')submit.before(accessible.cloneNode());
      if(issue==='custom-verify')submit.before(Object.assign(d.createElement('input'),{autocomplete:'one-time-code'}));
      if(issue==='custom-existing')input.value='prefilled@example.org';
      if(issue==='custom-extra')submit.before(d.createElement('textarea'));
    }
    if(issue==='consent')q('form').insertAdjacentHTML('beforeend','<input type="checkbox" required>');
    if(issue==='button')submit.textContent='Submit application';
    if(issue==='hook')submit.dataset.automationId='submitApplication';
    if(issue==='captcha')q('form').insertAdjacentHTML('beforeend','<iframe title="reCAPTCHA"></iframe>');
    if(issue==='missing')input.remove();
    if(issue==='existing')input.value='different@example.org';
    if(issue==='hidden')input.hidden=true;
    if(issue==='recipient')q('form').action='https://elsewhere.example.org/';
    if(issue==='verification')q('form').insertAdjacentHTML('beforeend','<input autocomplete="one-time-code">');
    if(issue==='disabled')submit.disabled=true;
    d.addEventListener('click',e=>{e.preventDefault();log.push(e.target)});
    const run=w.Function('expectedOrigin','expectedPath','operation','login', 'return (async()=>{'+script+'})()');
    if(custom){
      const role=create?'create':'signin';
      const check=await run(origin,new URL(url).pathname,role,null);
      assert.equal(check==='ready',issue==='custom',issue);
      assert(!q('input[type=password]').value);
      assert.equal(log.length,0);
      const outcome=await run(origin,new URL(url).pathname,role,{email:'fixture@example.org',password:'synthetic'});
      assert.equal(log.length,0,'Custom controls must never be clicked from the page script.');
      if(issue==='custom'){
        assert.equal(outcome,'filled');
        assert.equal(input.value,'fixture@example.org');
        assert([...d.querySelectorAll('input[type=password]')].every(el=>el.value==='synthetic'));
      }else{
        assert.notEqual(outcome,'filled',issue);
        assert(!q('input[type=password]').value,issue);
      }
      return;
    }
    if(!issue){
      const role=create?'create':'signin';
      const probe=()=>run(origin,new URL(url).pathname,role,null);
      assert.equal(await probe(),'ready');
      assert.equal(input.value,'');
      assert.equal(q('input[type=password]').value,'');
      assert.equal(log.length,0);
      const heading=q('#authViewTitle');
      heading.textContent=create?'Sign In':'Create Account';
      const link=d.createElement('button');
      link.textContent=action;
      link.dataset.automationId=name+'Link';
      link.addEventListener('click',()=>{heading.textContent=action});
      d.body.append(link);
      assert.equal(await probe(),'ready');
      assert.equal(input.value,'');
      assert.equal(q('input[type=password]').value,'');
      assert.deepEqual(log.splice(0),[link]);
    }
    const intent=issue==='mode'?!create:create;
    const result=await run(issue==='origin'?'https://elsewhere.wd5.myworkdayjobs.com':origin,
      issue==='changed'?'/wrong':new URL(url).pathname,intent?'create':'signin',{email:'demo@example.org',password:'sample-only'});
    if(issue){
      assert.notEqual(result,'sent',issue);assert.equal(log.length,0,issue);
      if(issue!=='disabled')assert(!q('input[type=password]').value,issue);
    }else{
      assert.equal(result,'sent');assert.deepEqual(log,[submit]);
      assert.equal(input.value,'demo@example.org');
      assert([...d.querySelectorAll('input[type=password]')].every(e=>e.value==='sample-only'));
      const again=await run(origin,new URL(url).pathname,create?'create':'signin',{email:'demo@example.org',password:'sample-only'});
      assert.notEqual(again,'sent');assert.equal(log.length,1)
    }
  }finally{w.close()}
}
(async()=>{
  for(const create of [false,true])for(const issue of ['custom','custom-label','custom-hidden','custom-disabled','custom-duplicate','custom-verify','custom-existing','custom-extra','','consent','origin','changed','button','hook','captcha','verification','missing','existing','hidden','recipient','disabled','mode'])await scenario(create,issue);
  console.log('PASS Workday registration and login, custom buttons fill only, exact employer and page, consent, verification, wrong fields, existing entries, no repeats or application submission.');
})().catch(e=>{console.error(e);process.exitCode=1});
