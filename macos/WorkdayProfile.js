// Invoked in the app's isolated WebKit world after an explicit native confirmation.
// Do not click, upload, create rows or touch questions, consents or account fields.
const samePage=()=>window===window.top && location.origin===expectedOrigin &&
  location.pathname===expectedPath && /^https:\/\/[a-z0-9-]+\.wd\d+\.myworkdayjobs\.com$/.test(location.origin);
if(!samePage()||!profile)return 0;
const visible=e=>e.getClientRects().length&&!e.closest('[hidden],[inert],[aria-hidden=true]')&&
  getComputedStyle(e).visibility!=='hidden'&&getComputedStyle(e).display!=='none';
const blocked=()=>[...document.querySelectorAll('input[type="password"],input[autocomplete="one-time-code"],[role="dialog"],iframe[title*="captcha" i]')].some(visible);
const step=()=>{
  const headings=[...document.querySelectorAll('h1,h2,h3,[role="heading"]')].filter(visible).map(el=>el.textContent.trim());
  const allowed=headings.filter(t=>['My Information','My Experience'].includes(t));
  return allowed.length===1?allowed[0]:''
};
const screenName=step();
if(blocked())return 0;
const disclosure=typeof disabilityIdentity==='function'&&disabilityIdentity(visible);
if(disclosure)return disclosure.fill?.(profile.disabilityName,()=>samePage()&&!blocked())||0;
if(!screenName)return 0;
const clean=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const map={
  personal:{legalnamesectionfirstname:'firstName',firstname:'firstName',legalnamesectionlastname:'lastName',lastname:'lastName',middlename:'middleName',
    legalnamesectionmiddlename:'middleName',addressline1:'street',addressline2:'unit',city:'city',state:'state',stateorprovince:'state',postalcode:'postalCode',zipcode:'postalCode',
    emailaddress:'email',phonenumber:'phone',linkedin:'linkedin',linkedinurl:'linkedin',github:'github',githuburl:'github'},
  experience:{company:'employer',companyname:'employer',employer:'employer',jobtitle:'title',location:'location',
    from:'start',startdate:'start',to:'end',enddate:'end',description:'description',roledescription:'description'},
  education:{school:'school',schoolname:'school',schooloruniversity:'school',degree:'degree',fieldofstudy:'major',
    overallresultgpa:'gpa',gpa:'gpa',from:'start',fromyear:'start',to:'graduation',toyear:'graduation',toactualorexpected:'graduation',graduationyear:'graduation'}
};
function label(e){
  const labels=(e.getAttribute('aria-labelledby')||'').split(/\s+/).map(k=>document.getElementById(k)?.textContent).filter(Boolean).join(' ');
  return clean(e.getAttribute('aria-label')||labels||e.labels?.[0]?.textContent)
}
const all=[...document.querySelectorAll('input,textarea')].filter(e=>visible(e)&&!e.disabled&&!e.readOnly&&
  !e.matches('[role=combobox],[aria-autocomplete],[aria-haspopup],[list]')&&
  ['text','tel','email','url','month','number','textarea'].includes(e.type));
const groups=new Map();
for(const e of all){
  let group='personal',id=0;
  if(screenName==='My Experience'){
    const section=e.closest('[data-automation-id^="workExperience-"],[data-automation-id^="education-"]');
    const match=section?.dataset.automationId.match(/^(workExperience|education)-([1-9]\d*)$/);
    if(!match)continue;
    group=match[1]==='workExperience'?'experience':'education';id=Number(match[2])-1;
  }
  const model=group==='personal'?profile.personal:profile[group]?.[id];
  if(!model)continue;
  const key=map[group][clean(e.dataset.automationId)]||map[group][label(e)];
  if(!key||typeof key!=='string')continue;
  const ref=group+'-'+id;
  if(!groups.has(ref))groups.set(ref,{group,model,fields:new Map()});
  const fields=groups.get(ref).fields;
  fields.set(key,fields.has(key)?null:e)
}
let count=0;
for(const {group,model,fields} of groups.values()){
  const identifiers=group==='experience'?['employer','title']:group==='education'?['school','major']:['firstName','lastName'];
  if(identifiers.some(k=>fields.get(k)?.value.trim()&&fields.get(k).value.trim()!==model[k])){
    continue;
  }
  const address=['street','unit','city','state','postalCode'];
  const conflict=group==='personal'&&address.some(k=>{
    const current=fields.get(k)?.value.trim();
    return current&&current.toLowerCase()!==model[k]?.toLowerCase()
  });
  for(const [key,e] of fields){
    if(conflict&&address.includes(key))continue;
    let value=model[key];
    if(!e||typeof value!=='string'||!value.trim()||e.value||!e.isConnected||!visible(e)||e.disabled||e.readOnly)continue;
    if(['start','end','graduation'].includes(key)){
      if(!/^\d{4}-\d{2}$/.test(value))continue;
      if(group==='education'&&e.type!=='month')value=value.slice(0,4);
      else if(e.type!=='month')continue
    }
    if(key==='phone')value=value.replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'');
    if(!value||(e.maxLength>0&&value.length>e.maxLength)||!samePage()||blocked()||step()!==screenName)continue;
    const proto=e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto,'value').set.call(e,value);
    e.dispatchEvent(new Event('input',{bubbles:true}));
    e.dispatchEvent(new Event('change',{bubbles:true}));
    if(e.value===value)count++
  }
}
return count;
