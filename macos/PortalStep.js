// One synchronous pass in WebKit's isolated world. The native controller owns
// the clock, so taking over never leaves a timer or a click running on the page.
const generic=typeof generalPortal!=='undefined'&&generalPortal;
const boundPosting=typeof expectedHref==='string'&&!workday&&!/\.myworkdayjobs\.com$/.test(location.hostname);
const bound=()=>window===window.top&&location.protocol==='https:'&&location.origin===expectedOrigin&&location.pathname===expectedPath&&
  (typeof expectedHref!=='string'||location.href===expectedHref);
if(!bound())return 'outside';
const visible=e=>e&&e.getClientRects().length&&!e.closest('[hidden],[inert],[aria-hidden="true"]')&&
  getComputedStyle(e).visibility!=='hidden'&&getComputedStyle(e).display!=='none';
const find=s=>[...document.querySelectorAll(s)].filter(visible);
const clean=s=>String(s||'').toLowerCase().replace(/[^a-z0-9+#]/g,'');
const text=(document.body?.innerText||'').trim();
if(!text)return 'wait';
// Greenhouse renders the privacy badge even when no challenge is active.
// A compact iframe alone is insufficient to identify a passive badge.
const challengeFrame=frame=>{
  const height=frame.getBoundingClientRect().height;
  return !(frame.title==='reCAPTCHA'&&frame.closest('.grecaptcha-badge')&&
    height>0&&height<=60&&!/\/bframe(?:[?#]|$)/i.test(frame.src))
};
if(/security check|verify (?:that )?you(?: are|'re) (?:a )?human|enter (?:a |the )?(?:verification|security) code|verify your (?:identity|email)|confirm your email|are you a robot/i.test(text)||
   find('input[autocomplete~="one-time-code"],iframe[title*="challenge" i]').length||
   find('iframe[title*="captcha" i],iframe[src*="recaptcha" i],iframe[src*="hcaptcha" i]').some(challengeFrame))
  return 'verification';
if(/you (?:have )?already applied|application (?:received|submitted)|thank you for applying/i.test(text))return 'history';
if(/job (?:is )?no longer (?:available|open)|position has been filled|application error|access denied/i.test(text))return 'error';
const accountOnly=typeof accountEntry!=='undefined'&&accountEntry;
const login=find('input[type=password],input[autocomplete=current-password],form[data-automation-id="signInFormo"]').length;
if(login&&!accountOnly)return 'signin';
const headings=find('h1,h2,h3,[role=heading]').map(e=>e.innerText.trim());
const dialogs=find('[role=dialog],dialog[open]');
const buttons=find('button,[role=button],a').filter(e=>!e.disabled&&e.getAttribute('aria-disabled')!=='true');
const single=label=>buttons.filter(b=>b.innerText.trim()===label);
const manual=single('Apply Manually');
const companyKey=clean(company).replace(/(inc|llc|corp|technologies)$/,'');
// OneMain's Workday host does not name the employer. Match its exact tenant
// and job slug in addition to the native requisition and location checks.
const oneMainJob=workday&&location.origin==='https://myhrhome.wd1.myworkdayjobs.com'&&
  location.pathname.match(/^\/(?:[a-z]{2}-[A-Z]{2}\/)?OneMainCareers\/job\/(?:[^/]+\/)?([^/]+)_R\d+-\d+(?:\/apply(?:\/applyManually|\/autofillWithResume)?|\/application)?\/?$/);
const oneMain=oneMainJob&&/^OneMain Financial$/i.test(company)&&clean(oneMainJob[1])===clean(role);
if(workday&&(companyKey==='onemainfinancial'||oneMainJob)&&!oneMain)return 'outside';
const roleOK=clean(role).length>=5&&[document.title,...headings].some(h=>clean(h).includes(clean(role)));
const companyOK=oneMain||companyKey.length>=3&&[document.title,location.hostname,location.pathname.split('/')[1],...headings]
  .some(s=>clean(s).includes(companyKey));
const matches=boundPosting||roleOK&&(companyOK||generic&&clean(location.hostname.split('.').at(-2))===companyKey);
if(generic){
  if(!matches||typeof expectedHref!=='string')return 'outside';
  for(const form of document.forms){
    try{
      const action=new URL(Object.getOwnPropertyDescriptor(HTMLFormElement.prototype,'action').get.call(form),location.href);
      if(action.origin!==location.origin||action.username||action.password)return 'outside'
    }catch{return 'outside'}
  }
}
// A login screen may omit the title. For that transition the native app must
// already have matched the posting, or its Workday URL must name the role.
if(accountOnly&&login){
  const namedRole=clean(role).length>=5&&clean(decodeURIComponent(expectedPath).split('/job/')[1]).includes(clean(role));
  return verified||companyOK&&(roleOK||namedRole)?'signin':'outside';
}
function manualLink(button){
  if(!button.matches('a[role=button][data-automation-id=applyManually]')||
     button.target||button.hasAttribute('download'))return false;
  const link=new URL(button.href,location.href);
  if(link.origin!==expectedOrigin||link.search||link.hash||link.username||link.password)return false;
  // The location sometimes gains a comma and the route an English locale.
  const key=path=>path.replace(/^\/en-US\//,'/').replace(/(\/job\/[^/]+)\//,part=>part.replace(/%2c|,/ig,''));
  return key(link.pathname)===key(expectedPath.replace(/\/apply$/,''))+'/apply/applyManually'
}
if(dialogs.length&&!(workday&&manual.length===1&&dialogs.some(e=>e.contains(manual[0]))))return 'input';
if(!verified&&!matches)return 'wait';
if(!verified)return 'verified';
if(workday&&headings.some(s=>s==='Review'||s==='Review Your Application'))return 'review';
const disclosure=typeof disabilityIdentity==='function'&&disabilityIdentity(visible);
if(disclosure){
  if(accountOnly||dialogs.length||!matches||!disclosure.fill)return 'input';
  if(!profile)return 'profile';
  disclosure.fill(profile.disabilityName,bound);
  return 'input'
}
if(workday&&headings.some(s=>s==='My Information'||s==='My Experience')){
  if(!profile)return 'profile';
  fillWorkday();
  return 'input';
}
if(workday&&manual.length===1&&dialogs.length===1&&matches&&!manualClicked){
  const b=manual[0];
  if(b.form||b.closest('form')||!dialogs[0].contains(b)||
     (accountOnly||b.matches('a'))&&!manualLink(b))return 'input';
  b.click();return 'manual';
}
if(accountOnly){
  if(!matches||dialogs.length||applyClicked||manualClicked||
      find('form,input:not([type=search]),textarea').length)return 'inspect';
  const apply=single('Apply');
  if(apply.length!==1||!apply[0].matches('a[role=button][data-automation-id=adventureButton]')||
     apply[0].target||apply[0].hasAttribute('download')||apply[0].href!==expectedOrigin+expectedPath+'/apply')return 'inspect';
  apply[0].click();return 'apply'
}
if(!workday&&!matches)return 'outside';
const fields=find('input,textarea').filter(e=>!e.disabled&&!e.readOnly&&e.type!=='search');
const allowedFields={firstname:'firstName',lastname:'lastName',name:'name',fullname:'name',
  email:'email',emailaddress:'email',phone:'phone',phonenumber:'phone',linkedinurl:'linkedin',
  linkedinprofile:'linkedin',githuburl:'github',githubprofile:'github',
  whatschoolareyoucurrentlyattendingdidyougraduatefrom:'school'};
const label=e=>clean(e.labels?.[0]?.innerText||e.getAttribute('aria-label')||e.name||e.id);
const mapped=fields.filter(e=>['text','tel','email','url'].includes(e.type)&&
  !e.matches('[role=combobox],[list],[aria-autocomplete]')&&Object.hasOwn(allowedFields,label(e)));
if(!mapped.length){
  // Tesla's apply URL already points at the form. Never click Apply on this page.
  if(generic||location.hostname==='www.tesla.com')return 'input';
  if(workday&&headings.some(s=>/application questions|disclosures|self.identif/i.test(s)))return 'input';
  const apply=buttons.filter(b=>/^(apply|apply for this job|apply now|application)$/i.test(b.innerText.trim()));
  if(matches&&!applyClicked&&apply.length===1&&!apply[0].form&&!apply[0].closest('form')&&!fields.length){
    const button=apply[0];
    if(button.matches('a')){
      const link=new URL(button.href,location.href);
      if(link.origin!==location.origin||!(link.pathname===expectedPath||link.pathname===expectedPath.replace(/\/$/,'')+'/apply'||
         link.pathname===expectedPath.replace(/\/$/,'')+'/application'))return 'input';
    }
    button.click();return 'apply';
  }
  return 'wait';
}
if(settled&&mapped.some(e=>e.required&&!e.value))return 'input';
if(!profile)return 'profile';
const person=profile.personal||{};
const values={...person,school:profile.education?.[0]?.school,
  name:person.firstName&&person.lastName?[person.firstName,person.lastName].join(' '):''};
const key=e=>allowedFields[label(e)];
if(mapped.some(e=>['firstName','lastName','name','email'].includes(key(e))&&e.value.trim()&&
  e.value.trim().toLowerCase()!==values[key(e)]?.toLowerCase()))return 'input';
for(const e of mapped){
  let value=values[key(e)];
  if(!bound())return 'outside';
  if(!value||e.value||!e.isConnected||!visible(e)||e.disabled||e.readOnly||mapped.filter(f=>key(f)===key(e)).length!==1)continue;
  if(key(e)==='phone')value=value.replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'');
  if(!value||e.maxLength>0&&value.length>e.maxLength)continue;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,value);
  e.dispatchEvent(new Event('input',{bubbles:true}));
  e.dispatchEvent(new Event('change',{bubbles:true}));
}
if(!settled)return 'filled';
// Never press Next, Save, consent, account, verification or submission controls.
const missing=find('input,textarea,select,[role=combobox]').some(e=>!e.disabled&&
  (e.required||e.getAttribute('aria-required')==='true'||e.labels?.[0]?.innerText.includes('*'))&&
  (e.type==='radio'?!e.checked&&(!e.name||!fields.some(peer=>peer.type==='radio'&&peer.name===e.name&&peer.form===e.form&&peer.checked)):
   e.type==='checkbox'?!e.checked:!e.value?.trim()));
if(missing||find('[aria-invalid=true],[role=alert]').length||
   [...document.querySelectorAll('input[type=file]')].some(e=>{
     if(e.files.length)return false;
     if(e.required||e.getAttribute('aria-required')==='true')return true;
     // A separate optional parser is not the required attachment field.
     const group=e.closest('section,fieldset,[role=group],div');
     const description=[e.getAttribute('aria-label'),e.labels?.[0]?.innerText,
       group?.querySelectorAll('input[type=file]').length===1?group.innerText:''].join(' ');
     return !/auto[ -]?fill (?:your |the )?(?:application )?(?:from|with|using) (?:your )?(?:r[eé]sum[eé]|cv)/i.test(description)
   }))return 'input';
return buttons.some(e=>/^submit( application)?$/i.test(e.innerText.trim()))?'review':'input';
