const fs=require('node:fs'),assert=require('node:assert/strict'),{JSDOM}=require('jsdom');
const script=fs.readFileSync([__dirname+'/../macos/WorkdayLogin.js',__dirname+'/../../macos/WorkdayLogin.js'].find(fs.existsSync),'utf8');
const job=new URL('https://example.wd5.myworkdayjobs.com/en-US/Jobs/job/City/Engineer_REQ-1/apply/applyManually');
const login={email:'synthetic@example.org',password:'test-only'};
const missing='No account found with this email address.';
const generic='You may have entered the wrong email address or password or your account might be locked.';

async function observeQuietly(run){
  for(let i=0;i<12;i++)assert.equal(await run('observe'),'pending');
}

function page(create,custom){
  const label=create?'Create Account':'Sign In';
  return `<h3 id="authViewTitle">${label}</h3>
    <form data-automation-id="signInFormo" method="post">
      <input data-automation-id="email" type="email" autocomplete="email">
      <input data-automation-id="password" type="password" autocomplete="${create?'new':'current'}-password">
      ${create?'<input data-automation-id="verifyPassword" type="password" autocomplete="new-password">':''}
      ${custom?'<div role="button" tabindex="0" aria-label="'+label+'"></div>':''}
      <button data-automation-id="${create?'createAccount':'signIn'}SubmitButton" type="submit"
        ${custom?'aria-hidden="true"':''}>${label}</button>
    </form><button>Submit application</button>`;
}
async function scenario(test,{custom=false,create=false,native=false}={}){
  const {window:w}=new JSDOM(page(create,custom),{url:job.href,runScripts:'outside-only'});
  try{
    w.HTMLElement.prototype.getClientRects=function(){return this.hidden?[]:[{}]};
    const d=w.document,form=d.querySelector('form'),clicks=[];
    const control=form.querySelector(custom?'[role=button]':'button');
    const email=form.querySelector('input'),password=form.querySelector('[type=password]');
    d.addEventListener('click',e=>{e.preventDefault();clicks.push(e.target)});
    const execute=w.Function('expectedOrigin','expectedPath','operation','login','agentStage','nativeSignIn','return (async()=>{'+script+'})()');
    const run=(stage,operation=create?'create':'signin',origin=job.origin)=>
      execute(origin,job.pathname,operation,['fill','activate'].includes(stage)?login:null,stage,native);
    const alert=message=>{
      const el=d.createElement('div');
      el.setAttribute('role','alert');el.textContent=message;form.append(el);
      return el
    };
    async function fill(){
      assert.equal(await run('prepare'),'ready');
      assert.equal(email.value,'');
      assert.equal(password.value,'');
      assert.equal(await run('fill'),'filled');
      assert.equal(email.value,login.email);
      assert.equal(password.value,login.password);
      assert.equal(clicks.length,0,'Filling alone must never send an account request');
    }
    async function send(){
      await fill();
      assert.equal(await run('activate'),'sent');
      assert.deepEqual(clicks,[control]);
    }
    const addRegistration=(extra='')=>{
      const link=d.createElement('button');
      link.dataset.automationId='createAccountLink';
      link.textContent='Create Account';
      link.addEventListener('click',()=>{
        d.body.innerHTML=page(true,custom);
        if(extra)d.querySelector('form').insertAdjacentHTML('beforeend',extra);
      });
      d.body.append(link);
      return link
    };
    await test({w,run,fill,send,form,control,email,password,clicks,alert,addRegistration});
  }finally{w.close()}
}

(async()=>{
  // Some Workday sign-in controls ignore click() on a div. Never send a
  // synthetic click as well as a native one, even when no result arrives.
  for(const issue of ['','overlay','outside','challenge','replaced','invalid','offscreen','hidden']){
    await scenario(async({w,control,run,fill,clicks,form,addRegistration})=>{
      const d=w.document;
      control.scrollIntoView=()=>{};
      control.getBoundingClientRect=()=>({left:20,top:issue==='offscreen'?-100:40,width:80,height:30});
      d.elementFromPoint=()=>issue==='overlay'?d.querySelector('body > button'):control;
      addRegistration();
      await fill();
      if(issue==='outside')w.history.replaceState({},'','/other');
      if(issue==='challenge')form.insertAdjacentHTML('beforeend','<input autocomplete="one-time-code">');
      if(issue==='replaced')control.replaceWith(control.cloneNode(true));
      if(issue==='invalid')form.querySelector('input').setAttribute('aria-invalid','true');
      if(issue==='hidden')control.style.opacity='0';
      const result=await run('activate');
      assert.equal(clicks.length,0,'custom native path must not call click()');
      if(issue){assert.notEqual(typeof result,'object',issue);return}
      assert.deepEqual({...result},{x:60,y:55,width:w.innerWidth,height:w.innerHeight});
      assert.notEqual(typeof await run('activate'),'object');
      assert.equal(await run('observe'),'click_missed');
      assert.notEqual(await run('prepare','create'),'ready');
      d.querySelector('body > button').click();
      assert.equal(clicks.length,0,'guard must intercept a changed target');
    },{custom:true,native:true});
  }
  await scenario(async({send})=>send(),{native:true});
  await scenario(async({w,send,run})=>{
    await send();
    w.document.body.innerHTML='<h2>My Information</h2><label><input type="checkbox">Preferred name</label>';
    assert.equal(await run('observe'),'inspect','a profile checkbox is not a login challenge');
    w.document.body.insertAdjacentHTML('beforeend','<input autocomplete="one-time-code">');
    assert.equal(await run('observe'),'verification');
  },{native:true});
  for(const busy of [false,true])await scenario(async({w,form,run,send,addRegistration})=>{
    addRegistration();
    await send();
    w.__internshipAuth.native=true;
    if(busy)form.setAttribute('aria-busy','true');
    await observeQuietly(run);
    assert.equal(await run('settled'),busy?'waiting':'unconfirmed');
    assert.notEqual(await run('prepare','create'),'ready');
  },{custom:true});
  await scenario(async({run})=>assert.equal(await run('prepare'),'manual'),{native:true,custom:true,create:true});
  // Employers can default to registration with mandatory consent. Only leave
  // that empty view for the site's sign-in link. Never touch its checkbox.
  for(const issue of ['','challenge','occupied','secondConsent']){
    await scenario(async({w,run,form,clicks,email})=>{
      const d=w.document;
      form.insertAdjacentHTML('beforeend','<label><input type="checkbox" required>I agree to the privacy notice</label>');
      const consent=form.querySelector('input[type=checkbox]');
      const link=d.createElement('button');
      link.dataset.automationId='signInLink';link.textContent='Sign In';
      link.addEventListener('click',()=>{
        d.body.innerHTML=page(false,true);
        if(issue==='secondConsent')d.querySelector('form').insertAdjacentHTML('beforeend','<input type="checkbox" required>')
      });
      d.body.append(link);
      if(issue==='challenge')form.insertAdjacentHTML('beforeend','<input autocomplete="one-time-code">');
      if(issue==='occupied')email.value='already-set@example.org';
      const result=await run('prepare','signin');
      assert.equal(consent.checked,false);
      assert.equal(result==='ready',issue==='');
      assert.deepEqual(clicks,issue==='challenge'||issue==='occupied'?[]:[link]);
      assert.equal(d.querySelector('input[type=password]').value,'');
    },{create:true})
  }
  for(const custom of [false,true]){
    await scenario(async({run,send,clicks,alert})=>{
      await send();
      assert.equal(await run('observe'),'pending');
      alert(missing);
      assert.equal(await run('observe'),'missing');
      assert.notEqual(await run('activate'),'sent');
      assert.equal(clicks.length,1);
    },{custom});
    for(const [message,expected,placement] of [
      [missing,'missing','form'],[generic,'failed','outside'],
      ['Incorrect email address or password.','failed','form'],
      ['Incorrect email address or password.','failed','outsideError'],
      [null,'unchanged','quiet']
    ])await scenario(async({w,run,send,form,control,clicks,alert,addRegistration})=>{
      const d=w.document,link=addRegistration();
      await send();
      if(message){
        const notice=alert(message);
        if(placement==='outsideError'){
          notice.removeAttribute('role');
          notice.dataset.automationId='errorMessage';
        }
        if(placement!=='form')form.before(notice);
        assert.equal(await run('observe'),expected,message);
      }else{
        await observeQuietly(run);
        assert.notEqual(await run('prepare','create'),'ready');
        assert.equal(await run('settled'),expected);
      }
      assert.equal(await run('prepare','create'),'ready');
      const register=d.querySelector(custom?'form [role=button]':'form button');
      assert.equal(await run('fill','create'),'filled');
      assert.deepEqual([...d.querySelectorAll('input')].map(el=>el.value),[login.email,login.password,login.password]);
      assert.deepEqual(clicks,[control,link]);
      assert.equal(await run('activate','create'),'sent');
      assert.notEqual(await run('activate','create'),'sent');
      assert.notEqual(await run('prepare','create'),'ready');
      assert.deepEqual(clicks,[control,link,register]);
    },{custom});
    for(const change of [
      ({password})=>password.replaceWith(password.cloneNode()),
      ({control})=>control.replaceWith(control.cloneNode(true)),
      ({control})=>control.textContent='Submit application',
      ({control})=>control.setAttribute('aria-disabled','true'),
      ({control})=>control.setAttribute('formaction','https://wrong.example.org/'),
      ({control})=>control.setAttribute('formmethod','get'),
      ({form})=>form.action='https://wrong.example.org/',
      ({form})=>form.target='_blank',
      ({password})=>password.value='changed',
      ({form})=>form.insertAdjacentHTML('beforeend','<input type="checkbox" required>'),
      ({w})=>w.history.replaceState({},'','/Jobs/job/City/Other_REQ-2/apply/applyManually')
    ])await scenario(async ctx=>{
      await ctx.fill();
      change(ctx);
      assert.notEqual(await ctx.run('activate'),'sent',String(change));
      assert.equal(ctx.clicks.length,0,String(change));
    },{custom});
  }
  await scenario(async({form,run,email,password,clicks})=>{
    form.method='get';
    assert.notEqual(await run('prepare'),'ready');
    assert.notEqual(await run('fill'),'filled');
    assert.equal(email.value,'');
    assert.equal(password.value,'');
    assert.equal(clicks.length,0);
  });
  await scenario(async({run,fill,form,clicks})=>{
    await fill();
    form.insertAdjacentHTML('beforeend','<input autocomplete="one-time-code">');
    assert.equal(await run('activate'),'verification');
    assert.equal(clicks.length,0);
  });
  await scenario(async({run,clicks,password})=>{
    for(const stage of ['prepare','fill','activate']){
      const outcome=await run(stage,'signin','https://other.wd5.myworkdayjobs.com');
      assert(!['ready','filled','sent'].includes(outcome));
    }
    assert.equal(password.value,'');
    assert.equal(clicks.length,0);
  });
  for(const message of ['An account already exists with this email address.','Account locked.',
     'Your account is locked.','Too many attempts. Try again later.','Service unavailable.']){
    await scenario(async({send,run,alert,clicks,addRegistration})=>{
      addRegistration();
      await send();
      alert(message);
      for(const stage of ['observe','settled'])assert(!['missing','failed','unchanged'].includes(await run(stage)),message);
      assert.notEqual(await run('prepare','create'),'ready');
      assert.equal(clicks.length,1);
    });
  }
  // Revalidate the sign-in response at the time of the switch, even if the
  // replacement message would independently be eligible for registration.
  for(const [message,replacement] of [[missing,'Incorrect password.'],[generic,'Your account is locked.'],
                                     [generic,'Incorrect email address or password.']]){
    await scenario(async({send,run,alert,addRegistration,clicks,control})=>{
      addRegistration();
      await send();
      const notice=alert(message);
      assert.equal(await run('observe'),message===missing?'missing':'failed');
      notice.textContent=replacement;
      assert.notEqual(await run('prepare','create'),'ready');
      assert.deepEqual(clicks,[control]);
    });
  }
  // A quiet page cannot establish that sign-in was tried or that it finished.
  await scenario(async({run,fill,clicks,addRegistration})=>{
    addRegistration();
    await fill();
    assert.notEqual(await run('settled'),'unchanged');
    assert.notEqual(await run('prepare','create'),'ready');
    assert.equal(clicks.length,0);
  });
  await scenario(async({run,send,form,clicks,control,addRegistration})=>{
    addRegistration();
    await send();
    assert.notEqual(await run('settled'),'unchanged','A click alone is not a settled failure');
    await observeQuietly(run);
    form.setAttribute('aria-busy','true');
    assert.equal(await run('observe'),'pending');
    form.removeAttribute('aria-busy');
    assert.notEqual(await run('settled'),'unchanged','A newly idle form needs another observation window');
    assert.notEqual(await run('prepare','create'),'ready');
    assert.deepEqual(clicks,[control]);
  });
  await scenario(async({run,send,clicks,control,alert})=>{
    await send();
    alert('No account found or the password is invalid.');
    assert.notEqual(await run('observe'),'missing');
    assert.notEqual(await run('prepare','create'),'ready');
    assert.deepEqual(clicks,[control]);
  });
  for(const change of [
    ({form})=>form.setAttribute('aria-busy','true'),
    ({control})=>control.disabled=true,
    ({form})=>form.insertAdjacentHTML('beforeend','<input autocomplete="one-time-code">'),
    ({form})=>form.insertAdjacentHTML('beforeend','<input type="checkbox">'),
    ({form})=>form.replaceWith(form.cloneNode(true)),
    ({alert})=>alert('An account already exists.'),
    ({w})=>w.history.replaceState({},'','/Jobs/job/City/Other_REQ-2/apply/applyManually')
  ])await scenario(async ctx=>{
    const {run,send,clicks,control,addRegistration}=ctx;
    addRegistration();
    assert.notEqual(await run('settled'),'unchanged');
    await send();
    await observeQuietly(run);
    change(ctx);
    assert.notEqual(await run('settled'),'unchanged',String(change));
    assert.notEqual(await run('prepare','create'),'ready');
    assert.deepEqual(clicks,[control]);
  });
  await scenario(async({send,run,addRegistration,clicks,control,alert})=>{
    addRegistration();
    await send();
    await observeQuietly(run);
    assert.equal(await run('settled'),'unchanged');
    alert('Too many attempts. Try again later.');
    assert.notEqual(await run('prepare','create'),'ready');
    assert.deepEqual(clicks,[control]);
  });
  for(const extra of ['<input type="checkbox" required>','<input autocomplete="one-time-code">']){
    await scenario(async({run,send,addRegistration,clicks,alert,control,w})=>{
      const link=addRegistration(extra);
      await send();
      alert(generic);
      assert.equal(await run('observe'),'failed');
      assert.equal(await run('prepare','create'),'verification');
      assert.notEqual(await run('fill','create'),'filled');
      assert.notEqual(await run('activate','create'),'sent');
      assert.deepEqual(clicks,[control,link]);
      assert([...w.document.querySelectorAll('input')].every(i=>i.type==='checkbox'?!i.checked:!i.value));
    });
  }
  await scenario(async({send,run,alert})=>{
    await send();
    alert(missing).hidden=true;
    assert.notEqual(await run('observe'),'missing');
  });
  await scenario(async({run,alert,clicks})=>{
    alert(missing);
    assert.notEqual(await run('observe'),'missing','A prior error is not a response to our sign-in');
    assert.equal(clicks.length,0);
  });
  await scenario(async({run,password,clicks})=>{
    assert.notEqual(await run('prepare'),'ready','A create form alone cannot prove account absence');
    assert.notEqual(await run('fill'),'filled');
    assert.notEqual(await run('activate'),'sent');
    assert.equal(password.value,'');
    assert.equal(clicks.length,0);
  },{create:true});
  console.log('PASS one-time Workday registration after missing, rejected or settled sign-in, with lock, consent and verification guards.');
})().catch(e=>{console.error(e);process.exitCode=1});
