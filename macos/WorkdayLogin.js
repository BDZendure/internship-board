// Function body invoked in WKContentWorld.defaultClientWorld. First choose the
// requested Workday view with no credentials, then recheck it before filling.
const samePage=()=>window===window.top && location.origin===expectedOrigin &&
  location.pathname===expectedPath && /^https:\/\/[a-z0-9-]+\.wd[0-9]+\.myworkdayjobs\.com$/.test(location.origin);
if(!samePage() || !['signin','create'].includes(operation))return 'changed';
// Native calls run in an isolated content world. Only the toolbar omits
// agentStage. The agent revalidates the session between every write and click.
const stage=typeof agentStage==='undefined'?'':agentStage;
if(stage&&!['prepare','fill','activate','observe','settled'].includes(stage))return 'manual';
const create=operation==='create', label=create?'Create Account':'Sign In';
const visible=el=>el && el.getClientRects().length && !el.closest('[hidden],[inert],[aria-hidden=true]') &&
  getComputedStyle(el).visibility!=='hidden';
const single=(root,selector)=>{
  const items=[...root.querySelectorAll(selector)].filter(visible);
  return items.length===1?items[0]:null
};
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function getForm(){
  const form=single(document,'form[data-automation-id="signInFormo"]');
  if(!form||form.target&&form.target!=='_self')return null;
  const dest=new URL(form.action,location.href);
  if(dest.origin!==expectedOrigin||dest.username||dest.password)return null;
  return form
}
const title=()=>single(document,'#authViewTitle')?.textContent.trim();
const challenge=()=>/security check|verify (?:your (?:identity|email)|that you are human)|confirm your email|enter (?:a |the )?(?:security|verification) code|are you a robot/i.test(document.body?.innerText||'')||
  [...document.querySelectorAll('input[autocomplete="one-time-code"],iframe[title*="challenge" i],iframe[title*="captcha" i],iframe[src*="captcha" i],[data-sitekey]')].some(visible);
const checkboxes=()=>[...document.querySelectorAll('input[type=checkbox],[role=checkbox]')].filter(visible);
// The toolbar may fill, but never send, after Copart's sole registration
// checkbox was explicitly checked on the page. Never change a checkbox.
// Background account actions still hand all consent screens to the user.
function checkedRegistrationTerms(){
  if(stage||!create||location.origin!=='https://copart.wd12.myworkdayjobs.com'||
    !/^\/(?:en-US\/)?Copart\/job\/[^/]+\/[^/]+\/apply\/applyManually$/.test(location.pathname)||
    title()!=='Create Account')return null;
  const boxes=checkboxes(),box=boxes[0],form=getForm();
  if(!form||boxes.length!==1||box.type!=='checkbox'||!box.checked||box.disabled||
    box.form!==form||!form.contains(box))return null;
  const labels=[...(box.labels||[])].map(el=>el.textContent);
  const ids=box.getAttribute('aria-labelledby')?.trim();
  if(ids)labels.push(ids.split(/\s+/).map(id=>document.getElementById(id)?.textContent||'').join(' '));
  if(box.getAttribute('aria-label'))labels.push(box.getAttribute('aria-label'));
  const terms='I willingly accept the Terms and Conditions for submitting an application with Copart.';
  return labels.length&&labels.every(t=>t.replace(/\s+/g,' ').replace(/\s*\*\s*$/,'').trim()===terms)?box:null
}
const acceptedTerms=checkedRegistrationTerms();
const blocked=()=>challenge()||(acceptedTerms?checkedRegistrationTerms()!==acceptedTerms:checkboxes().length>0);
const formEmpty=f=>[...f.querySelectorAll('input')].every(e=>!visible(e)||e===acceptedTerms||(e.type==='checkbox'?!e.checked:!e.value));
const actionControl=f=>f&&single(f,'button,[role="button"],input[type="submit"]');
// Some tenants land on Create Account. The only permitted action here
// is leaving that empty form via its standalone Sign In link. Its consent
// remains unchecked. Revalidate the destination before loading any login.
const leaveRegistration=!create&&!login&&(!stage||stage==='prepare')&&title()==='Create Account'&&
  checkboxes().every(e=>getForm()?.contains(e)&&!e.checked&&e.getAttribute('aria-checked')!=='true');
// A sign-in can replace the whole view in place. A preferred-name checkbox
// belongs to the application. Require fresh job and form checks on that page.
if(!create&&(stage==='observe'||stage==='settled')&&globalThis.__internshipAuth?.operation==='signin'&&
   globalThis.__internshipAuth.sent&&!getForm()&&!title()&&!challenge()&&
   [...document.querySelectorAll('h1,h2,h3,[role=heading]')].some(e=>visible(e)&&
     /^(My Information|My Experience|Application Questions|Review)$/.test(e.textContent.trim())))return 'inspect';
if(leaveRegistration?challenge():blocked())return 'verification';
// Only the isolated agent can authorize a switch after its own sign-in.
// Workday sometimes places the rejection next to the form, not inside it.
const previous=stage&&globalThis.__internshipAuth;
const cleanMessage=e=>e.textContent.trim().replace(/\s+/g,' ');
const alerts=()=>[...document.querySelectorAll('[role=alert],[data-automation-id="errorMessage"],[aria-live=assertive]')]
  .filter(e=>visible(e)&&cleanMessage(e));
const missing=/^(?:no account (?:was )?found (?:with|for) (?:this|that|the provided) email address|an account (?:with|for) (?:this|that) email address does not exist|we (?:could not|couldn't) find an account (?:with|for) (?:this|that) email address)\.?$/i;
const denied=/^(?:you may have entered the wrong email address or password or your account might be locked|(?:incorrect|invalid|wrong) (?:email(?: address)? or password|credentials|password)|(?:the )?email(?: address)? or password (?:is |was )?(?:invalid|incorrect)|no account found or the password is invalid|sign in failed)\.?$/i;
const stopNotice=/\b(?:account (?:is |has been )?(?:temporarily )?(?:locked|disabled|suspended|blocked|already exists)|already (?:registered|have an account for)|too many (?:attempts|failed|requests|sign.in)|rate limit|try again later|access denied|service unavailable|reset (?:your )?password to continue)\b/i;
const stopReason=()=>stopNotice.test(document.body?.innerText||'');
const busy=()=>[...document.querySelectorAll('[aria-busy=true],[role=progressbar],[role=dialog],dialog[open],[data-automation-id=loadingIndicator]')].some(visible);
function signInResult(finalCheck){
  const form=getForm();
  if(!previous?.sent||previous.operation!=='signin'||!form||previous.form!==form||
     previous.destination!==form.action||title()!=='Sign In'||previous.submit!==actionControl(form)||
     previous.fields.some(el=>el.form!==form||!visible(el)))return {kind:'manual'};
  if(stopReason())return {kind:'rejected'};
  const messages=alerts();
  const notice=messages[0],message=notice&&cleanMessage(notice);
  if(messages.length>1)return {kind:'rejected'};
  if(message){
    const kind=missing.test(message)?'missing':denied.test(message)?'failed':'rejected';
    return {kind,notice,message}
  }
  const button=previous.submit;
  const idle=!busy()&&!button.disabled&&!button.matches('[aria-disabled=true],[disabled]')&&
    !form.querySelector('[aria-invalid=true]')&&previous.fields.every(el=>!el.disabled&&!el.readOnly);
  if(previous.native){
    if(form.querySelector('[aria-invalid=true]'))return {kind:'rejected'};
    if(!idle)previous.progress=true;
    // A delivered mouse event proves neither authentication nor account absence.
    if(finalCheck)return {kind:previous.progress?'waiting':'unconfirmed'};
  }
  if(!finalCheck)previous.idle=idle?(previous.idle||0)+1:0;
  // A timeout, lost page or active request alone never permits registration.
  if(finalCheck&&idle&&previous.idle>=3&&single(document,'button[data-automation-id="createAccountLink"]'))
    return {kind:'unchanged'};
  return {kind:'pending'}
}
if(stage==='observe'||stage==='settled'){
  if(previous?.native&&!previous.sent&&previous.operation===operation)
    return !getForm()?'inspect':previous.blocked?'obstructed':'click_missed';
  if(!previous?.sent||previous.operation!==operation)return 'manual';
  if(!getForm())return 'inspect';
  if(create)return alerts().length||stopReason()?'rejected':'pending';
  const result=signInResult(stage==='settled');
  previous.fallback=['missing','failed','unchanged'].includes(result.kind)?
    {...result,expires:Date.now()+60000}:null;
  return result.kind
}
if(stage==='prepare'){
  if(create){
    const saved=previous?.fallback;
    if(!saved||saved.expires<Date.now()||busy())return 'manual';
    previous.fallback=null;
    const current=signInResult(true);
    if(saved.kind!==current.kind||saved.notice!==current.notice||saved.message!==current.message)return 'manual';
  }else if(previous?.sent||previous?.native)return 'manual';
}
if(stopReason())return 'rejected';
if(!login && title()!==label){
  const other=create?'Sign In':'Create Account';
  const switcher=single(document,'button[data-automation-id="'+(create?'createAccountLink':'signInLink')+'"]');
  const old=getForm();
  if(!old||(!formEmpty(old)&&!(stage==='prepare'&&create))||title()!==other||!switcher||switcher.textContent.trim()!==label||switcher.form||
     switcher.disabled||switcher.getAttribute('aria-disabled')==='true'||switcher.closest('a,form'))return 'manual';
  switcher.click();
  for(let n=0;n<24;n++){
    if(!samePage())return 'manual';
    if(challenge()||(!leaveRegistration&&checkboxes().length))return 'verification';
    if(title()===label&&actionControl(getForm()))break;
    await wait(75);
  }
}
const form=getForm();
if(!samePage()||!form||title()!==label)return 'manual';
if(blocked())return 'verification';
if(stage!=='activate'&&!formEmpty(form))return 'occupied';
if(stage&&(alerts().length||busy()||stopReason()))return 'manual';
const field=id=>single(form,'input[data-automation-id="'+id+'"]');
const email=field('email'),password=field('password'),verify=field('verifyPassword');
const submit=actionControl(form);
if(!submit)return 'control';
// The toolbar leaves custom buttons for the user. A staged action can activate
// only the exact visible control it verified before filling the account form.
const custom=submit.matches('div[role="button"][tabindex="0"]');
const fields=create?[email,password,verify]:[email,password];
if(!email||!['text','email'].includes(email.type)||email.autocomplete!=='email'||
   password?.type!=='password'||password.autocomplete!==(create?'new-password':'current-password')||
   (create?verify?.type!=='password':!!verify)||fields.some(e=>e.disabled||e.readOnly||e.form!==form)||
   [...form.querySelectorAll('input,select,textarea')].filter(visible).some(e=>e!==acceptedTerms&&!fields.includes(e)))return 'manual';
const safeAction=()=>{
  if(!samePage()||form!==getForm()||title()!==label||blocked()||actionControl(form)!==submit||
      submit.hasAttribute('formaction')||submit.hasAttribute('formtarget'))return false;
  if(custom)return submit.matches('div[role="button"][tabindex="0"]')&&
      submit.closest('form')===form&&submit.getAttribute('aria-label')===label&&
      !submit.hasAttribute('aria-labelledby')&&submit.getAttribute('aria-disabled')!=='true'&&
      !submit.hasAttribute('disabled')&&(!submit.textContent.trim()||submit.textContent.trim()===label);
  return submit.tagName==='BUTTON'&&submit.form===form&&submit.type==='submit'&&
      submit.textContent.trim()===label&&submit.dataset.automationId===(create?'createAccountSubmitButton':'signInSubmitButton')
};
if(!safeAction())return 'control';
if(stage){
  // A native submit button may never send form fields via a query string.
  if((!custom&&form.method.toLowerCase()!=='post')||submit.hasAttribute('formmethod')||
     submit.hasAttribute('formenctype')||submit.closest('a')||submit.querySelector('a,button,input'))return 'control';
  if(stage==='prepare'){
    globalThis.__internshipAuth={form,operation,submit,fields,destination:form.action};
    return 'ready'
  }
  if(!login||!previous||previous.sent||previous.native||previous.operation!==operation||previous.form!==form||
     previous.destination!==form.action||previous.submit!==submit||fields.some((e,i)=>e!==previous.fields[i]))return 'manual';
  if(stage==='activate'){
    if(!previous.filled||!safeAction()||submit.disabled||submit.getAttribute('aria-disabled')==='true'||!form.checkValidity()||
       fields.some(e=>e.value!==(e===email?login.email:login.password)))return 'manual';
    if(!create&&custom&&typeof nativeSignIn!=='undefined'&&nativeSignIn===true){
      if(form.querySelector('[aria-invalid=true]')||window.visualViewport?.scale>1)return 'obstructed';
      submit.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
      const {left,top,width,height}=submit.getBoundingClientRect();
      const x=Math.floor(left+width/2),y=Math.floor(top+height/2);
      const matches=el=>el&&submit.contains(el)&&!el.closest('a,button,input,select,textarea,[contenteditable=true]')&&
        el.closest('[role=button]')===submit;
      const clear=()=>safeAction()&&visible(submit)&&!busy()&&!alerts().length&&!stopReason()&&
        !form.querySelector('[aria-invalid=true]')&&matches(document.elementFromPoint(x,y));
      if(width<4||height<4||x<=0||y<=0||x>=innerWidth||y>=innerHeight||!clear())return 'obstructed';
      for(let el=submit;el;el=el.parentElement)if(getComputedStyle(el).opacity==='0')return 'obstructed';
      // The host delivers one view-local down/up pair. Reject target changes
      // between hit testing and delivery. No coordinates travel through MCP.
      previous.native=true;
      const events=['pointerdown','mousedown','pointerup','mouseup','click'];
      const release=()=>events.forEach(name=>window.removeEventListener(name,guard,true));
      const guard=e=>{
        if(previous.blocked||!e.isTrusted||e.button!==0||!matches(e.target)||!clear()||
           Math.abs(e.clientX-x)>2||Math.abs(e.clientY-y)>2){
          previous.blocked=true;
          e.stopImmediatePropagation();e.preventDefault();
        }else if(e.type==='click'){
          previous.sent=true;
          release()
        }
      };
      events.forEach(name=>window.addEventListener(name,guard,true));
      setTimeout(release,1200);
      return {x,y,width:innerWidth,height:innerHeight}
    }
    previous.sent=true;
    submit.click();
    return 'sent'
  }
  if(stage!=='fill'||previous.filled)return 'manual';
}
if(!login)return 'ready';
const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
for(const el of fields){
  if(!safeAction()||!visible(el)||el.value||!form.contains(el))return 'manual';
  el.focus();
  if(!safeAction()||el.form!==form||el.value||!visible(el)||el.disabled||el.readOnly||
     (el!==email&&el.type!=='password')||(stage&&form.action!==previous.destination))return 'manual';
  set.call(el,el===email?login.email:login.password);
  el.dispatchEvent(new Event('input',{bubbles:true}));
  el.dispatchEvent(new Event('change',{bubbles:true}));
  el.blur();
}
if(stage){previous.filled=true;return 'filled'}
await wait(160);
if(!safeAction()||submit.disabled||submit.getAttribute('aria-disabled')==='true'||!form.checkValidity()||
   fields.some(e=>!visible(e)||!form.contains(e)||e.value!==(e===email?login.email:login.password)))return 'manual';
if(custom||acceptedTerms)return 'filled';
submit.click();
return 'sent';
