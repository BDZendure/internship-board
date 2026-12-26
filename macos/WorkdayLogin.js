// Function body invoked in WKContentWorld.defaultClientWorld. First choose the
// requested Workday view with no credentials, then recheck it before filling.
const samePage=()=>window===window.top && location.origin===expectedOrigin &&
  location.pathname===expectedPath && /^https:\/\/[a-z0-9-]+\.wd[0-9]+\.myworkdayjobs\.com$/.test(location.origin);
if(!samePage() || !['signin','create'].includes(operation))return 'changed';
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
  if(!form||new URL(form.action,location.href).origin!==expectedOrigin)return null;
  return form
}
const title=()=>single(document,'#authViewTitle')?.textContent.trim();
const blocked=()=>[...document.querySelectorAll('input[autocomplete="one-time-code"],iframe[title*="captcha" i],iframe[src*="captcha" i],[data-sitekey],form[data-automation-id="signInFormo"] input[type="checkbox"],[role="checkbox"]')].some(visible);
const formEmpty=f=>[...f.querySelectorAll('input')].every(e=>!visible(e)||!e.value);
const actionControl=f=>f&&single(f,'button,[role="button"],input[type="submit"]');
if(blocked())return 'verification';
if(!login && title()!==label){
  const other=create?'Sign In':'Create Account';
  const switcher=single(document,'button[data-automation-id="'+(create?'createAccountLink':'signInLink')+'"]');
  const old=getForm();
  if(!old||!formEmpty(old)||title()!==other||!switcher||switcher.textContent.trim()!==label||switcher.form)return 'manual';
  switcher.click();
  for(let n=0;n<24;n++){
    if(!samePage()||blocked())return 'manual';
    if(title()===label&&actionControl(getForm()))break;
    await wait(75);
  }
}
const form=getForm();
if(!samePage()||!form||title()!==label)return 'manual';
if(blocked())return 'verification';
if(!formEmpty(form))return 'occupied';
const field=id=>single(form,'input[data-automation-id="'+id+'"]');
const email=field('email'),password=field('password'),verify=field('verifyPassword');
const submit=actionControl(form);
if(!submit)return 'control';
// A custom accessible button must be activated on the site itself. Never
// click an aria-hidden submit element or synthesize a custom button click.
const custom=submit.matches('div[role="button"][tabindex="0"]');
const fields=create?[email,password,verify]:[email,password];
if(!email||!['text','email'].includes(email.type)||email.autocomplete!=='email'||
   password?.type!=='password'||password.autocomplete!==(create?'new-password':'current-password')||
   (create?verify?.type!=='password':!!verify)||fields.some(e=>e.disabled||e.readOnly||e.form!==form)||
   [...form.querySelectorAll('input,select,textarea')].filter(visible).some(e=>!fields.includes(e)))return 'manual';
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
if(!login)return 'ready';
const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
for(const el of fields){
  if(!safeAction()||!visible(el)||el.value||!form.contains(el))return 'manual';
  el.focus();set.call(el,el===email?login.email:login.password);
  el.dispatchEvent(new Event('input',{bubbles:true}));
  el.dispatchEvent(new Event('change',{bubbles:true}));
  el.blur();
}
await wait(160);
if(!safeAction()||submit.disabled||submit.getAttribute('aria-disabled')==='true'||!form.checkValidity()||
   fields.some(e=>!visible(e)||!form.contains(e)||e.value!==(e===email?login.email:login.password)))return 'manual';
if(custom)return 'filled';
submit.click();
return 'sent';
