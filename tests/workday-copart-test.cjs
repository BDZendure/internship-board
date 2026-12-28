const fs=require('node:fs'),assert=require('node:assert/strict'),{JSDOM}=require('jsdom');
const script=fs.readFileSync([__dirname+'/../macos/WorkdayLogin.js',__dirname+'/../../macos/WorkdayLogin.js'].find(fs.existsSync),'utf8');
const job='https://copart.wd12.myworkdayjobs.com/en-US/Copart/job/Dallas%2C-TX---Headquarters/Software-Engineering-Intern_JR000001/apply/applyManually';
const terms='I willingly accept the Terms and Conditions for submitting an application with Copart.';
const login={email:'fixture@example.org',password:'synthetic'};
async function scenario(custom,issue){
  const url=new URL(job);
  if(issue==='host')url.hostname='example.wd12.myworkdayjobs.com';
  if(issue==='tenant')url.pathname=url.pathname.replace('/Copart/','/Other/');
  const {window:w}=new JSDOM(`
    <h3 id="authViewTitle">Create Account</h3>
    <form data-automation-id="signInFormo" method="post">
      <input type="email" data-automation-id="email" autocomplete="email">
      <input type="password" data-automation-id="password" autocomplete="new-password">
      <input type="password" data-automation-id="verifyPassword" autocomplete="new-password">
      <label><input type="checkbox" required>${issue==='label'?'I agree to marketing emails.':terms}</label>
      <button data-automation-id="createAccountSubmitButton" type="submit">Create Account</button>
    </form>
    <button>Submit application</button>`,{url:url.href,runScripts:'outside-only'});
  try{
    w.HTMLElement.prototype.getClientRects=function(){return this.hidden?[]:[{}]};
    const d=w.document,submit=d.querySelector('form button'),box=d.querySelector('[type=checkbox]');
    if(custom){
      submit.setAttribute('aria-hidden','true');
      submit.insertAdjacentHTML('beforebegin','<div tabindex="0" role="button" aria-label="Create Account"></div>');
    }
    box.checked=issue!=='unchecked';
    if(issue==='duplicate')box.parentElement.after(box.parentElement.cloneNode(true));
    if(issue==='challenge')submit.before(Object.assign(d.createElement('input'),{autocomplete:'one-time-code'}));
    const events=[],inputs=[...d.querySelectorAll('input[data-automation-id]')];
    for(const name of ['click','submit','change','input']){
      d.addEventListener(name,e=>{
        if(name==='click'||name==='submit'||e.target.type==='checkbox'){
          e.preventDefault();events.push(name);
        }
      });
    }
    const run=w.Function('expectedOrigin','expectedPath','operation','login','agentStage','return (async()=>{'+script+'})()');
    const invoke=(pair,stage)=>run(url.origin,url.pathname,'create',pair,stage);
    const check=filled=>{
      assert.deepEqual(events,[],issue);
      assert.equal(box.checked,issue!=='unchecked',issue);
      assert.deepEqual(inputs.map(el=>el.value),filled?[login.email,login.password,login.password]:['','',''],issue);
    };
    for(const stage of ['prepare','fill','activate','observe','settled']){
      assert.equal(await invoke(['fill','activate'].includes(stage)?login:null,stage),'verification',stage);
      check(false);
    }
    const probe=await invoke(null);
    check(false);
    if(issue){
      assert.notEqual(probe,'ready',issue);
      assert(!['filled','sent'].includes(await invoke(login)),issue);
      check(false);
    }else{
      assert.equal(probe,'ready');
      assert.equal(await invoke(login),'filled');
      check(true);
    }
  }finally{w.close()}
}
(async()=>{
  for(const custom of [false,true]){
    for(const issue of ['unchecked','host','tenant','label','duplicate','challenge',''])await scenario(custom,issue);
  }
  console.log('PASS Copart checked terms permit toolbar fill only. No consent changes, agent use or account activation.');
})().catch(e=>{console.error(e);process.exitCode=1});
