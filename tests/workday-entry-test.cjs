// Workday's posting and application links use different locale and city punctuation.
const assert=require('node:assert/strict'),fs=require('node:fs'),{JSDOM}=require('jsdom');
const step=fs.readFileSync('macos/PortalStep.js','utf8');
const url=new URL('https://example.wd5.myworkdayjobs.com/Careers/job/Troy-MI---USA/Software-Intern_J1234');
const apply=url.href+'/apply';
const manual=url.origin+'/en-US/Careers/job/Troy%2C-MI---USA/Software-Intern_J1234/apply/applyManually';
function scenario(body,expected,{location=url,heading='Software Intern',...overrides}={}){
  const {window:w}=new JSDOM('<h2>'+heading+'</h2>'+body,{url:location.href,runScripts:'outside-only'});
  try{
    const config={accountEntry:true,expectedOrigin:location.origin,expectedPath:location.pathname,company:'Example',
      role:'Software Intern',workday:true,profile:null,verified:true,manualClicked:false,applyClicked:false,...overrides};
    Object.defineProperty(w.HTMLElement.prototype,'innerText',{get(){return this.textContent}});
    w.HTMLElement.prototype.getClientRects=()=>[{}];
    const clicks=[];
    w.document.addEventListener('click',e=>{e.preventDefault();clicks.push(e.target.href)});
    const result=w.Function(...Object.keys(config),step)(...Object.values(config));
    assert.equal(result,expected);
    assert.deepEqual(clicks,expected==='manual'?[manual]:expected==='apply'?[location.href+'/apply']:[]);
  }finally{w.close()}
}
const link='<a role="button" data-automation-id="adventureButton" href="'+apply+'">Apply</a>';
const modal='<div role="dialog"><a role="button" data-automation-id="applyManually" href="'+manual+'">Apply Manually</a></div>';
scenario(link,'verified',{verified:false});
scenario(link,'apply');
scenario(link+modal,'manual',{applyClicked:true});
scenario(link+modal,'inspect',{manualClicked:true});
scenario(link,'wait',{verified:false,company:'Another'});
scenario(link+'<input type="password">','signin');
scenario(link+'<input autocomplete="one-time-code">','verification');
scenario(link+'<h1>Security Check</h1>','verification');
scenario(link+'<form><button>Submit application</button></form>','inspect');
scenario(link+'<h2>My Information</h2>','profile');
scenario(link+'<h2>Review</h2>','review');
for(const bad of [manual.replace('J1234','J5555'),manual.replace('example.','other.'),manual.replace('Troy','Austin'),
  manual.replace('Careers/','Other/'),manual+'?next=submit',manual+'/submit',manual.replace('https:','http:')]){
  scenario(modal.replace(manual,bad),'input')
}
// Workday displays the role without the employer on OneMain's shared host.
const oneMain='https://myhrhome.wd1.myworkdayjobs.com/OneMainCareers/job/Baltimore-MD/Technology-Intern_R0001-10001';
const identity={company:'OneMain Financial',role:'Technology Intern',heading:'Technology Intern',verified:false};
const signIn='<h3>Sign In</h3><form data-automation-id="signInFormo"><input type="password"></form>';
function inspectProfile({location,company,role,heading,expectedPath=location.pathname},expected){
  const {window:w}=new JSDOM('<h2>'+heading+'</h2><h3>My Information</h3><label>Name<input></label>',
    {url:location.href,runScripts:'outside-only'});
  try{
    w.HTMLElement.prototype.getClientRects=()=>[{}];
    const run=w.Function('expectedOrigin','expectedPath','company','role','command',fs.readFileSync('macos/PortalAgent.js','utf8'));
    const result=run(location.origin,expectedPath,company,role,{action:'inspect'});
    assert.equal(result.status,expected);
    if(expected==='ok')assert.equal(result.fields[0].label,'Name')
  }finally{w.close()}
}
for(const prefix of ['', 'en-US/']){
  const location=new URL(oneMain.replace('/OneMainCareers/', '/'+prefix+'OneMainCareers/'));
  const posting=link.replace(apply,location.href+'/apply');
  inspectProfile({...identity,location},'ok');
  scenario(posting,'verified',{...identity,location});
  scenario(posting,'apply',{...identity,location,verified:true});
  const account=new URL(location.href.replace('Baltimore-', 'Baltimore%2C-')+'/apply/applyManually');
  scenario(signIn,'signin',{...identity,location:account});
  scenario(signIn,'signin',{...identity,location:account,heading:'Sign In'});
  scenario(signIn+'<input autocomplete="one-time-code">','verification',{...identity,location:account});
  scenario(signIn,'outside',{...identity,location:account,expectedPath:account.pathname.replace('10001','10002')});
  inspectProfile({...identity,location:account},'ok');
  inspectProfile({...identity,location:account,heading:'Different position'},'outside');
  inspectProfile({...identity,location:account,expectedPath:account.pathname.replace('10001','10002')},'outside');
}
for(const change of [
  {location:new URL(oneMain.replace('myhrhome.','other.'))},
  {location:new URL(oneMain.replace('myworkdayjobs.com','myworkdayjobs.com.example.org'))},
  {location:new URL(oneMain.replace('OneMainCareers','OtherCareers'))},
  {location:new URL(oneMain.replace('OneMainCareers','OneMainCareersExtra'))},
  {company:'OneMain Financial Services'},
  {company:'OneMain Financial Inc.'},
  {role:'Other Intern'},
  {role:'Technology Intern II'}
]){
  const target={...identity,location:new URL(oneMain),...change};
  inspectProfile(target,'outside');
  scenario(signIn,'outside',target);
  scenario(link.replace(apply,target.location.href+'/apply'),'outside',target);
}
console.log('PASS Workday application entry, localized manual route, verification and changed job guards.');

// A custom control can stay on screen after a click. Never report that as
// successful authentication, or return credentials or Workday's error text.
{
  const {window:w}=new JSDOM('<h2 id="authViewTitle">Sign In</h2><form data-automation-id="signInFormo">'+
    '<input type="password" value="sensitive"><div role="button" aria-label="Sign In" tabindex="0"></div></form>',
    {url:manual,runScripts:'outside-only'});
  try{
    w.HTMLElement.prototype.getClientRects=()=>[{}];
    Object.defineProperty(w.HTMLElement.prototype,'innerText',{get(){return this.textContent}});
    const run=w.Function('expectedOrigin','expectedPath','command',fs.readFileSync('macos/PortalAgent.js','utf8'));
    const inspect=()=>JSON.parse(JSON.stringify(run(w.location.origin,w.location.pathname,{action:'inspect'})));
    assert.equal(inspect().status,'signin');
    const form=w.document.querySelector('form');
    w.__internshipAuth={sent:true,operation:'signin',form,submit:form.querySelector('[role=button]')};
    assert.deepEqual(inspect(),{status:'input',reason:'unconfirmed_account_action',control:'custom'});
    Object.assign(w.__internshipAuth,{native:true,sent:false});
    assert.equal(inspect().reason,'sign_in_click_missed');
    w.__internshipAuth.blocked=true;
    assert.equal(inspect().reason,'sign_in_control_changed');
    Object.assign(w.__internshipAuth,{sent:true,blocked:false});
    assert.equal(inspect().reason,'sign_in_no_response');
    form.setAttribute('aria-busy','true');
    assert.equal(inspect().reason,'sign_in_processing');
    form.removeAttribute('aria-busy');
    w.__internshipAuth.native=false;
    w.document.body.insertAdjacentHTML('beforeend','<div role="alert">Page loaded</div>');
    assert.equal(inspect().reason,'unconfirmed_account_action');
    w.document.body.insertAdjacentHTML('beforeend','<div role="alert">Account error. Contact someone@example.org</div>');
    assert.deepEqual(inspect(),{status:'input',reason:'account_error'});
    w.document.body.lastChild.textContent='You may have entered an incorrect email address or password.';
    assert.deepEqual(inspect(),{status:'input',reason:'sign_in_rejected'});
    assert.equal(w.document.querySelector('input').value,'sensitive')
  }finally{w.close()}
}
