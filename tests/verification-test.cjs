// Exercise real adapter entry points without a network, credentials or live tabs.
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const read=require('./portal-source.cjs');
const agent=read('PortalAgent'),step=read('PortalStep'),attach=read('AttachResume');
function check(markup,reason){
  const url='https://lockheedmartin.eightfold.ai/careers/apply?pid=123456789';
  const w=new JSDOM('<h1>Software Engineer Intern</h1><form><label>Email<input type=email></label>'+
    '<div><label>Resume<input type=file accept=".pdf"></label></div>'+markup+'</form>',{url,runScripts:'outside-only'}).window;
  try{
    w.HTMLElement.prototype.getClientRects=function(){
      return this.closest('[hidden]')?[]:[{width:Number(this.getAttribute('width')??300),height:Number(this.getAttribute('height')??75)}]
    };
    w.HTMLElement.prototype.getBoundingClientRect=function(){return this.getClientRects()[0]||{width:0,height:0}};
    Object.defineProperty(w.HTMLElement.prototype,'innerText',{get(){return this.textContent}});
    w.DataTransfer=class {};
    const args={expectedOrigin:w.location.origin,expectedPath:w.location.pathname,expectedHref:url,
      generalPortal:true,company:'Lockheed Martin',role:'Software Engineer Intern',workday:false,
      verified:true,settled:false,profile:null,applyClicked:true,manualClicked:false,encoded:null};
    const run=script=>w.Function(...Object.keys(args),'command',script)(...Object.values(args),{action:'inspect'});
    const result=run(agent);
    assert.equal(result.status,reason?'verification':'ok',markup);
    if(reason)assert.equal(result.reason,reason,markup);
    assert.equal(run(step),reason?'verification':'profile',markup);
    assert.equal(run(attach),reason?'skip':'ready',markup);
  }finally{w.close()}
}
for(const example of [
  '<p>Employment is subject to background and security checks.</p>',
  '<label>Confirm your email address<input type=email></label>',
  '<label>Confirm your email<input type=email></label>',
  '<div><label>Confirm your email address<input type=text></label></div>',
  '<div><span>Confirm your email</span><input type=email></div>',
  '<div><p hidden>Verify your identity</p></div>',
  '<p>You may be asked to verify your identity after applying.</p>',
  '<iframe title="Meet our engineering challenges"></iframe>',
  '<iframe title="reCAPTCHA" width="0" height="0"></iframe>',
  '<div style="opacity:0"><iframe title="Security challenge"></iframe></div>',
  '<div class="grecaptcha-badge"><iframe title="reCAPTCHA" height="60"></iframe></div>',
  '<iframe title="reCAPTCHA" src="https://example.org/anchor?size=invisible"></iframe>',
  '<input type=hidden autocomplete="one-time-code">',
  '<p hidden>Verify your identity</p>',
  '<button data-sitekey="passive">Continue</button>'
])check(example);
for(const html of [
  '<input autocomplete="one-time-code">','<label>Verification code<input required></label>',
  '<input aria-label="One-time passcode">',
  '<span id="challenge">Authentication code</span><input aria-labelledby="challenge">'])check(html,'verification_code');
for(const html of [
  '<p>Verify that you are human</p>','<h2>Verify your email</h2>',
  '<p>Please verify you are human before continuing.</p>',
  '<div role=alert>Please enter the verification code sent to your email.</div>',
  '<h1>Security check</h1>','<p>Check your email to continue.</p>'
])check(html,'verification_prompt');
for(const html of [
  '<iframe title="Security challenge"></iframe>', '<iframe title="hCaptcha"></iframe>',
  '<div class="grecaptcha-badge"><iframe title="reCAPTCHA" height="60" src="https://example.org/bframe?size=invisible"></iframe></div>'
])check(html,'verification_frame');
console.log('PASS active challenges pause inspection, autofill and attachment. Passive content stays usable.');
