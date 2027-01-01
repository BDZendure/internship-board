// Executed in a WKContentWorld isolated from the portal. Every write is synchronous.
// A delayed result may only observe, never mutate, a page after takeover.
const here=()=>window===window.top&&location.protocol==='https:'&&location.origin===expectedOrigin&&location.pathname===expectedPath&&
  (typeof expectedHref==='undefined'||location.href===expectedHref);
const fail=(reason,status='input')=>({status,reason});
const priorPrivacy=globalThis.__internshipPrivacy;
delete globalThis.__internshipPrivacy;
const priorTerms=globalThis.__internshipTerms;
delete globalThis.__internshipTerms;
const priorIdentity=globalThis.__internshipDisabilityIdentity;
delete globalThis.__internshipDisabilityIdentity;
const priorAdvance=globalThis.__internshipAdvance;
delete globalThis.__internshipAdvance;
const priorControls=globalThis.__internshipControls;
delete globalThis.__internshipControls;
const priorMenu=globalThis.__internshipMenu;
delete globalThis.__internshipMenu;
const workCalendar=globalThis.__internshipCalendar;
delete globalThis.__internshipCalendar;
if(!here())return fail('wrong_page','outside');
const visible=e=>e&&e.isConnected&&e.getClientRects().length>0&&!e.closest('[hidden],[inert],[aria-hidden=true]')&&
  getComputedStyle(e).visibility!=='hidden'&&getComputedStyle(e).display!=='none';
const find=(selector,root=document)=>[...root.querySelectorAll(selector)].filter(visible);
const clean=s=>String(s||'').replace(/\s+/g,' ').trim();
const text=e=>clean(e?.innerText??e?.textContent);
const norm=s=>clean(s).toLowerCase().replace(/[^a-z0-9+#]/g,'');
const body=text(document.body);
const verification=verificationReason(visible);
if(verification)return fail(verification,'verification');
if(find('input[type=password],input[autocomplete=current-password],form[data-automation-id="signInFormo"],#authViewTitle').length){
  // A click on a custom Workday button gives no proof the portal got
  // the request. Report only a fixed outcome, never authentication text.
  const auth=globalThis.__internshipAuth;
  if(command.action==='inspect'&&(auth?.sent||auth?.native)&&location.hostname.endsWith('.myworkdayjobs.com')){
    if(/incorrect (?:email|password)|invalid (?:email|password)|account (?:might be |is )?locked|sign in failed|email (?:address )?or password (?:is )?(?:incorrect|invalid)/i.test(body))
      return fail('sign_in_rejected');
    const messages=find('[role=alert],[data-automation-id=errorMessage],[aria-live=assertive]');
    if(messages.some(e=>text(e)&&(auth.form?.contains(e)||/email|password|account|sign in|error|try again/i.test(text(e))))||
       find('form[data-automation-id=signInFormo] [aria-invalid=true]').length)
      return fail('account_error');
    const sameControl=visible(auth.submit)&&auth.form?.contains(auth.submit);
    const control=!sameControl?'changed':auth.submit.matches('div[role=button]')?'custom':'standard';
    if(auth.native&&auth.operation==='signin'){
      if(auth.blocked||!sameControl)return fail('sign_in_control_changed');
      if(!auth.sent)return fail('sign_in_click_missed');
      if(find('[aria-busy=true],[role=progressbar],[data-automation-id=loadingIndicator]').length||
         auth.submit.matches('[aria-disabled=true],[disabled]'))return fail('sign_in_processing','pending');
      return fail('sign_in_no_response')
    }
    return {status:'input',reason:'unconfirmed_account_action',control}
  }
  return fail('sign_in','signin')
}
if(/you (?:have )?already applied|application (received|submitted)|thank you for applying/i.test(body))return fail('check_history','history');
if(/job (?:is )?no longer (?:available|open)|position has been filled|application error|access denied|client.side exception has occurred|failed to load (?:this |the )?(?:job|application)/i.test(body))return fail('unavailable','error');
const dialogs=find('[role=dialog],[role=alertdialog],dialog[open]');
const headings=[document.title,...find('h1,h2,h3,[role=heading]').map(text)];
const key=norm(company).replace(/(inc|llc|corp|technologies)$/,'');
const generic=typeof generalPortal!=='undefined'&&generalPortal===true;
// Native commands bind the exact live URL. Vendor forms often omit the
// posting title. Workday account and employer checks stay independent.
const boundPosting=typeof expectedHref==='string'&&!/\.myworkdayjobs\.com$/.test(location.hostname);
if(generic&&typeof expectedHref!=='string')return fail('wrong_page','outside');
// Keep the verified Workday employer match in sync with PortalStep.
const oneMainJob=!generic&&location.origin==='https://myhrhome.wd1.myworkdayjobs.com'&&
  location.pathname.match(/^\/(?:[a-z]{2}-[A-Z]{2}\/)?OneMainCareers\/job\/(?:[^/]+\/)?([^/]+)_R\d+-\d+(?:\/apply(?:\/applyManually|\/autofillWithResume)?|\/application)?\/?$/);
const oneMain=oneMainJob&&/^OneMain Financial$/i.test(company)&&norm(oneMainJob[1])===norm(role);
if(!generic&&(key==='onemainfinancial'||oneMainJob)&&!oneMain)return fail('check_role','outside');
const employer=generic?norm(location.hostname.split('.').at(-2))===key||headings.some(h=>norm(h).includes(key)):
  oneMain||[location.hostname.split('.')[0],location.pathname.split('/')[1],...headings].some(h=>norm(h).includes(key));
if(!boundPosting&&(key.length<2||norm(role).length<5||!headings.some(h=>norm(h).includes(norm(role)))||!employer))
  return fail('check_role','outside');
// A control named "action" can shadow form.action.
const formAction=e=>e.form&&Object.getOwnPropertyDescriptor(HTMLFormElement.prototype,'action').get.call(e.form);
function safeForm(e){
  if(!e.form)return true;
  try{
    const target=new URL(formAction(e));
    return target.origin===location.origin&&target.protocol==='https:'&&!target.username&&!target.password
  }catch{return false}
}
// Inspection also serves as the preflight for the native upload adapter.
if([...document.querySelectorAll('input[type=file]')].some(e=>!safeForm(e)))return fail('check_upload_destination');

// Opaque handles are local to this document. Replacing or relabeling a control
// makes its handle invalid, even if the new field has the same HTML id.
const state=globalThis.__internshipFields??={handles:new WeakMap(),queries:new WeakMap()};
function handle(el,label,type,choices){
  // A same-URL page transition must invalidate old handles, even when the
  // portal recycles its controls. A fresh inspection can use the new heading.
  const signature=JSON.stringify([location.href,headings,el.id,el.name,label,type,el.form?.id,formAction(el),choices]);
  let record=state.handles.get(el);
  if(record?.signature!==signature){
    const id='f0-'+Array.from(crypto.getRandomValues(new Uint8Array(12)),n=>n.toString(16).padStart(2,'0')).join('');
    state.handles.set(el,record={signature,id})
  }
  return record.id
}
function labelText(node){
  if(!node)return '';
  const copy=node.cloneNode(true);
  copy.querySelectorAll('input,select,option,textarea,button,[aria-live],[role=listbox],[class*="single-value"],[class*="multi-value"]').forEach(n=>n.remove());
  return clean(copy.textContent)
}
// Greenhouse's input labels can all be "Attach". Use the containing
// question instead. Return categories only, never uploaded filenames.
function uploadLabel(group){
  if(!group)return '';
  const ids=(group.getAttribute('aria-labelledby')||'').split(/\s+/).filter(Boolean);
  const heading=ids.map(id=>labelText(document.getElementById(id))).join(' ')||
    group.getAttribute('aria-label')||labelText(group.querySelector('legend,h1,h2,h3,h4,.file-upload__label'));
  if(ids.includes('upload-label-resume'))return 'Résumé';
  // Some versions put the label immediately before the upload block.
  const question=heading||clean(group.previousSibling?.textContent);
  if(/cover[ _-]?letter/i.test(question))return 'Cover letter';
  if(/writing[ _-]?sample/i.test(question))return 'Writing sample';
  if(/\btranscripts?\b/i.test(question))return 'Transcript';
  if(/(?:^|[^a-z])(?:r[eé]sum[eé]|cv)(?:$|[^a-z])/i.test(question))return 'Résumé';
  return ''
}
function labelOf(e){
  if(workdayPage){
    const group=e.closest('[data-automation-id^="formField-"]');
    if(group){
      const local=labelText(group.querySelector('[data-automation-id="formLabel"],legend,label'));
      if(local&&group.querySelectorAll('input:not([type=hidden]),textarea,select,button[aria-haspopup=listbox]').length===1)return local
    }
  }
  if(e.type==='file'){
    const question=uploadLabel(e.closest('.file-upload'));
    if(question)return question
  }
  if(e.type==='file'&&/^resume$/i.test(e.id))return 'Résumé'+(e.labels?.[0]?.textContent.includes('*')?'*':'');
  if(e.type==='file'&&/^cover[_-]letter$/i.test(e.id))return 'Cover letter';
  const refs=(e.getAttribute('aria-labelledby')||'').split(/\s+/).filter(Boolean);
  return labelText(e.labels?.[0])||clean(e.getAttribute('aria-label'))||
    clean(refs.map(id=>labelText(document.getElementById(id))).join(' '))||clean(e.id||e.name).replace(/[_-]+/g,' ')
}
const sensitive=/\b(password|passcode|pin|security code|verification code|otp|captcha|social security|ssn|signature|certify|certification|consent|acknowledg(?:e(?:ment)?|ment)|attest(?:ation)?|agree(?:ment)?|terms|privacy|credit card|bank account|submit|authorization code)\b/i;
const words=s=>s.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/[_-]+/g,' ');
const described=e=>(e.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean)
  .map(id=>labelText(document.getElementById(id))).join(' ');
const groupOf=e=>e.closest('fieldset,[role=radiogroup],[role=group]');
const groupLabel=g=>g&&(clean(g.getAttribute('aria-label'))||
  clean((g.getAttribute('aria-labelledby')||'').split(/\s+/).filter(Boolean)
    .map(id=>labelText(document.getElementById(id))).join(' '))||labelText(g.querySelector(':scope > legend')))||'';
const workdayPage=!generic&&/^[a-z0-9-]+\.wd\d+\.myworkdayjobs\.com$/.test(location.hostname)&&
  /\/job\/[^/]+(?:\/[^/]+)?\/apply(?:\/(?:applyManually|autofillWithResume))?$/.test(location.pathname);
const stageNames=['My Information','My Experience','Application Questions','Voluntary Disclosures','Self Identify','Review','Take Assessment'];
const stages=workdayPage?find('h1,h2,h3,[role=heading]').map(text).filter(t=>stageNames.includes(t)):[];
const step=stages.length===1?stages[0]:'';
const safeButton=(el,entry=false)=>visible(el)&&safeForm(el)&&
  (entry===true&&el.tagName==='BUTTON'&&el.type==='submit'||el.matches('button[type=button]')||el.matches('button:not([type])')&&!el.form&&!el.hasAttribute('form'))&&
  !el.matches(':disabled,[formaction],[formmethod],[formtarget],[formnovalidate],[popovertarget]')&&
  !el.closest('a,label,[aria-disabled=true],[onclick],[onmousedown],[onpointerdown]')&&
  !el.parentElement?.closest('button,[role=button]')&&!el.querySelector('button,a,input,[role=button]')&&
  !/\b(?:submit|finish|send|register|withdraw|confirm|delete|purchase|pay|sign|attest|certify)\b/i.test(
    words([el.id,el.name,el.title,el.value,el.getAttribute('aria-label'),el.dataset.automationId,described(el)].join(' ')));
// Workday can display both date segments without committing the date to
// its form model. Only confirm the exact month already in the work row.
function workDates(){
  if(step!=='My Experience')return [];
  const dates=[];
  for(const row of find('[data-automation-id^="workExperience-"]')){
    const match=row.dataset.automationId.match(/^workExperience-([1-9]\d*)$/);
    if(!match)continue;
    for(const group of find('[data-automation-id="formField-startDate"],[data-automation-id="formField-endDate"]',row)){
      const parts=find('input:not([type=hidden])',group);
      const buttons=find('button',group).filter(b=>safeButton(b)&&
        /^(?:Open )?Calendar$/i.test(clean(b.getAttribute('aria-label')||b.title||text(b))));
      if(parts.length!==2||buttons.length!==1||labelOf(parts[0])!=='Month'||labelOf(parts[1])!=='Year'||
         !/^(0?[1-9]|1[012])$/.test(parts[0].value)||!/^(19|20)\d\d$/.test(parts[1].value))continue;
      const month='January February March April May June July August September October November December'.split(' ')[Number(parts[0].value)-1];
      const section='Work Experience '+match[1]+' / '+(group.dataset.automationId.endsWith('startDate')?'From':'To');
      dates.push({el:buttons[0],kind:'open_work_calendar',section,month:month+' '+parts[1].value})
    }
  }
  return dates
}
function selectedWorkMonth(){
  if(!workCalendar||workCalendar.expires<Date.now()||dialogs.length>1||workCalendar.url!==location.href)return;
  const date=workDates().find(d=>d.el===workCalendar.el&&d.month===workCalendar.month&&d.section===workCalendar.section);
  if(!date)return;
  const matches=find('button',dialogs[0]||document).filter(b=>safeButton(b)&&!workCalendar.previous.includes(b)&&
    clean(b.getAttribute('aria-label'))==='Selected '+date.month&&
    [date.month.slice(0,3),date.month.split(' ')[0],date.month,''].includes(text(b)));
  if(matches.length===1)return {...date,kind:'confirm_work_month',el:matches[0]}
}
// A one-page application can show the final Submit beside local row controls.
// Match both the explicit action and a distinct heading in its own section.
const historySections=[];
function applicationHistoryControls(){
  if(!boundPosting||workdayPage)return [];
  const headings='h1,h2,h3,h4,h5,h6,legend,[role=heading]';
  const targets=[];
  for(const [kind,section,action] of [
    ['add_education',/^education$/i,/^add (?:another )?education$/i],
    ['add_experience',/^(?:work )?experience$/i,/^add (?:another )?(?:work )?experience$/i]
  ]){
    const buttons=find('button,[role=button]').filter(el=>action.test(text(el)));
    if(buttons.length!==1)continue;
    const el=buttons[0],label=clean(el.getAttribute('aria-label'));
    const report={kind,button:el.tagName==='BUTTON'?el.type:'custom',state:'unverified'};
    historySections.push(report);
    if(el.form&&report.button==='submit'){
      report.state='editing';
      report.localForm=find('button,input[type=submit]',el.form).filter(b=>b.type==='submit').length===1&&
        !find('input[type=file]',el.form).length;
      report.fields=find('input:not([type=hidden]),textarea,select',el.form).length;
      report.cancel=find('button',el.form).some(b=>/^cancel$/i.test(text(b)));
      report.samePage=formAction(el)===location.href
    }
    const oracleEntry=report.button==='submit'&&report.samePage&&report.cancel&&
      location.hostname.endsWith('.oraclecloud.com')&&location.pathname.startsWith('/hcmUI/CandidateExperience/');
    if(!safeButton(el,oracleEntry)||el.matches('[aria-labelledby],[form],[onmouseup],[onkeydown]')||el.closest('[inert],nav,header,[role=search]')||
       (label&&!action.test(label))||sensitive.test(words([el.title,el.getAttribute('aria-description'),described(el),el.id,el.name].join(' '))))continue;
    const region=el.closest('section,fieldset,[role=group],[role=region]');
    for(let node=el.parentElement;node&&node!==document.body&&node.tagName!=='FORM';node=node.parentElement){
      const titles=find(headings,node).filter(h=>!h.closest('button'));
      if(titles.length){
        if(titles.length===1&&section.test(text(titles[0]))&&
           (titles[0].compareDocumentPosition(el)&Node.DOCUMENT_POSITION_FOLLOWING)){
          const inputs=find('input:not([type=hidden]),select,textarea',node);
          report.state=inputs.length?'editing':'new';
          if(!inputs.length){
            if(!oracleEntry)targets.push({el,kind,section:text(titles[0]),local:true});
            break
          }
          // Some single-page portals put every row editor and the final Submit
          // in one form. A row click may run its handler, never the form action.
          const fieldNames=inputs.map(e=>labelOf(e).replace(/\*/g,'').trim());
          const expected=kind==='add_education'?[/^degree$/i,/^major$/i,/^school$/i]:
            [/^(?:employer(?: name)?|company(?: name)?)$/i,/^(?:job title|title|position)$/i,/^start date/i];
          const cancel=find('button',node).filter(b=>/^cancel$/i.test(text(b)));
          const finals=find('button,input[type=submit]').filter(b=>/^submit(?: application)?$/i.test(text(b)||b.value));
          report.fields=inputs.length;
          report.distinct=finals.length===1&&!node.contains(finals[0]);
          report.cancel=cancel.length===1;
          report.recognized=expected.every(regex=>fieldNames.some(n=>regex.test(n)));
          if(!report.distinct||!report.cancel||!report.recognized||!oracleEntry||
             el.closest('form')!==el.form||finals[0].form!==el.form||
             find('input[type=file],input[type=password],[aria-invalid=true],[aria-busy=true],[aria-expanded=true]',node).length||
             fieldNames.some(n=>sensitive.test(words(n)))||
             inputs.some(e=>e.form!==el.form||e.matches(':invalid')||
               (e.required||e.getAttribute('aria-required')==='true')&&!e.value.trim()||
               (state.unconfirmed?.has(e)&&!confirmedChoice(e,state.unconfirmed.get(e)))||
               (e.value&&state.queries.get(e)===e.value)))break;
          targets.push({el,kind,section:text(titles[0]),local:true,stage:'entry',
            proof:inputs.map(e=>[e.id,e.name,e.value,e.checked])});
        }
        break
      }
      if(node===region)break
    }
  }
  return targets
}
// Only offer fixed, non-submitting controls for the current document.
function availableControls(){
  const selected=selectedWorkMonth();
  if(selected)return [selected];
  const cookies=find('button').filter(b=>{
    if(!/^(?:reject all(?: cookies)?|decline(?: all)?(?: cookies)?|reject optional cookies|only necessary cookies|necessary only|essential cookies only)$/i.test(text(b))||
       !safeButton(b)||b.form||b.getAttribute('aria-label')&&clean(b.getAttribute('aria-label'))!==text(b))return false;
    const region=b.closest('dialog,[role=dialog],[role=alertdialog],[role=banner],[id*="cookie" i],[class*="cookie" i],[data-automation-id*="cookie" i],#onetrust-banner-sdk');
    if(!region||region.matches('body,html')||dialogs.some(d=>!d.contains(b)))return false;
    const context=text(region);
    return /\bcookies?\b/i.test(context)&&!/\b(?:agree|terms|submit|certify|attest|apply now|sign in|create account)\b/i.test(context)&&
      !region.querySelector('input,form,textarea,select')
  });
  if(cookies.length===1)return [{kind:'decline_cookies',el:cookies[0]}];
  if(dialogs.length)return [];
  if(step!=='My Experience')return applicationHistoryControls();
  const controls=workDates();
  for(const [name,kind] of [['Work Experience','add_experience'],['Education','add_education']]){
    const groups=find('h3,h4,h5,[role=heading]').filter(h=>text(h)===name);
    if(groups.length!==1)continue;
    const section=groups[0].closest('section,[role=group],[data-automation-id="workExperienceSection"],[data-automation-id="educationSection"]');
    if(!section||find('h3,h4,[role=heading]',section).some(h=>h!==groups[0]&&/^(Work Experience|Education|Languages|Skills|Websites)$/.test(text(h))))continue;
    const add=find('button',section).filter(b=>/^Add(?: Another)?$/.test(text(b))&&safeButton(b)&&
      (!b.hasAttribute('aria-label')||[text(b),'Add '+name,'Add Another '+name].includes(clean(b.getAttribute('aria-label')))));
    if(add.length===1)controls.push({kind,el:add[0]})
  }
  return controls
}
const controls=availableControls().map(c=>({...c,id:handle(c.el,c.kind,'control',[text(c.el),step,c.section,c.month,c.stage,c.proof])}));
if(command.action==='interact'){
  const c=controls.find(x=>x.id===command.field);
  if(!c||!here()||Object.keys(command).length!==2||!priorControls||priorControls.expires<Date.now()||
     !priorControls.entries.some(x=>x.id===c.id&&x.el===c.el&&x.kind===c.kind))return fail('inspect_again');
  if(c.kind==='open_work_calendar'){
    globalThis.__internshipCalendar={...c,expires:Date.now()+30000,url:location.href,previous:find('button')};
  }
  const preventSubmit=event=>{event.preventDefault();event.stopImmediatePropagation()};
  if(c.local)window.addEventListener('submit',preventSubmit,true);
  const preventDefault=event=>{if(event.target===c.el)event.preventDefault()};
  if(c.stage==='entry')window.addEventListener('click',preventDefault,true);
  try{c.el.click()}finally{
    window.removeEventListener('click',preventDefault,true);
    window.removeEventListener('submit',preventSubmit,true)
  }
  return {status:'ok',performed:c.kind}
}
const controlList=()=>{globalThis.__internshipControls={entries:controls,expires:Date.now()+60000};
  return controls.map(({kind,id,section,stage})=>({kind,id,...section&&{section},...stage&&{stage}}))};
const confirmMonth=controls.some(c=>c.kind==='confirm_work_month');
if(confirmMonth||controls.some(c=>c.kind==='decline_cookies')){
  const result=fail(confirmMonth?'work_calendar':'optional_cookies');
  if(command.action==='inspect'){
    if(confirmMonth)globalThis.__internshipCalendar=workCalendar;
    result.controls=controlList()
  }
  return result
}
if(dialogs.length)return fail('open_dialog');
// The native app runs this check on both sides of a private viewport capture.
// No field values, URLs, page text or credentials are returned by the guard.
if(command.action==='snapshot'){
  if(Object.keys(command).length!==1||typeof expectedHref!=='string'||!here()||
     find('iframe').some(frame=>!(frame.title==='reCAPTCHA'&&frame.closest('.grecaptcha-badge')&&
       frame.getBoundingClientRect().height>0&&frame.getBoundingClientRect().height<=60&&!/\/bframe(?:[?#]|$)/i.test(frame.src)))||
     find('object,embed,video,canvas,input[autocomplete^="cc-"],[autocomplete~="new-password"]').length||
     find('input,textarea,[contenteditable=true]').some(e=>
       /password|passcode|one.time|verification.code|security.code|\botp\b|\bpin\b|\bssn\b|credit.card|social.security|bank.account/i.test(
         [e.name,e.id,e.placeholder,e.getAttribute('aria-label'),...Array.from(e.labels||[],text)].join(' ')))||
     /(?:^|\/)(?:login|auth|signin|register|verify|password|otp)(?:[/?#]|$)/i.test(location.pathname)||
     /\b(?:enter|type|sent|receive|send|resend)\b.{0,45}\b(?:code|password|passcode|otp)\b/i.test(body))
    return fail('private_screen');
  // Send normalized rectangles only to the native encoder. Never change
  // focus, edit the page or reveal the contents of an input to this action.
  const masks=[];
  if(!innerWidth||!innerHeight)return fail('viewport_unavailable');
  for(const node of find('input,textarea,select,[role=textbox],[role=combobox],[role=listbox],[role=option],[role=checkbox],[role=radio],[contenteditable]:not([contenteditable=false]),.file-upload')){
    const r=node.getBoundingClientRect();
    if(r.right<=0||r.bottom<=0||r.left>=innerWidth||r.top>=innerHeight)continue;
    const box=[Math.max(0,r.left-4)/innerWidth,Math.max(0,r.top-4)/innerHeight,
      Math.min(innerWidth,r.right+4)/innerWidth,Math.min(innerHeight,r.bottom+4)/innerHeight];
    if(!box.every(Number.isFinite)||masks.length>=200)return fail('viewport_unavailable');
    masks.push(box);
  }
  return {status:'ok',capture:true,masks,viewport:[innerWidth,innerHeight,scrollX,scrollY]}
}

const radios=[...document.querySelectorAll('input[type=radio]')];
const ashby=location.origin==='https://jobs.ashbyhq.com'&&!generic&&
  /^\/[-a-z0-9_.]+\/[a-z0-9-]+(?:\/application)?\/?$/i.test(location.pathname);
// Some Ashby question titles are sibling labels, without a fieldset or
// aria-labelledby. Only use a title belonging to exactly this set of choices.
function ashbyQuestion(members){
  if(!ashby||!members.length)return '';
  const pair=members.length===2&&members.every(e=>e.matches('button[aria-pressed]'));
  for(let box=members[0].parentElement;box&&!box.matches('form,body,html');box=box.parentElement){
    if(!members.every(e=>box.contains(e)))continue;
    const extra=[...box.querySelectorAll('input:not([type=hidden]),select,textarea,button')].filter(e=>!members.includes(e));
    // Ashby stores the value of a Yes/No button pair in one non-visible
    // sibling input. Never select that input or cross into another question.
    if(extra.length&&!(pair&&extra.length===1&&extra[0].tagName==='INPUT'&&!visible(extra[0])&&
      members.every(e=>e.parentElement===extra[0].parentElement&&e.form===extra[0].form)))return '';
    const choices=members.flatMap(e=>Array.from(e.labels||[]));
    const labels=find('label,legend,[role=heading],h3,h4,h5,[class*="questionTitle" i],[class*="fieldTitle" i]',box)
      .filter(t=>!choices.includes(t)&&!t.querySelector('input,textarea,button,select')&&
        (t.compareDocumentPosition(members[0])&Node.DOCUMENT_POSITION_FOLLOWING));
    const titles=[...new Set(labels.map(labelText).filter(Boolean))];
    if(titles.length)return titles.length===1&&titles[0].length<=800?titles[0]:''
    if(pair){
      const intro=[...box.children].filter(e=>visible(e)&&!e.matches('button,a,input')&&
        !e.querySelector('input,button,textarea,select')&&(e.compareDocumentPosition(members[0])&Node.DOCUMENT_POSITION_FOLLOWING));
      const lines=intro.map(labelText).filter(Boolean);
      if(lines.length)return lines.length===1&&lines[0].length<=800?lines[0]:''
    }
  }
  return ''
}
const peers=e=>e.name?radios.filter(r=>r.name===e.name&&r.form===e.form):[e];
const toggleSelector='button[aria-pressed],button[role=radio][aria-checked]';
const pressed=e=>e.tagName==='BUTTON'?e.getAttribute(e.matches('[role=radio]')?'aria-checked':'aria-pressed')==='true':e.checked;
const toggles=g=>g?[...g.querySelectorAll(toggleSelector)].filter(b=>groupOf(b)===g):[];
// A single-select group has one handle and one filled flag. Every checkbox
// gets a separate handle so a second selection cannot clear the first one.
function choiceRow(el){
  const toggle=el.tagName==='BUTTON',type=toggle?'radio':el.type;
  const radio=type==='radio',group=groupOf(el);
  const members=toggle?toggles(group):radio?peers(el):[el];
  const question=groupLabel(group)||(radio?ashbyQuestion(members):'');
  const targets=members.filter(visible);
  const options=targets.map(toggle?text:labelOf);
  const label=radio?question||el.name:[question,options[0]].filter(Boolean).join(' / ');
  const filled=members.some(pressed);
  const groupRequired=group?.getAttribute('aria-required')==='true'||question.includes('*');
  const required=targets.some(e=>e.required||e.getAttribute('aria-required')==='true'||labelOf(e).includes('*'))||
    (groupRequired&&(radio||filled||!group.querySelector('input[type=checkbox]:checked')));
  const invalid=group?.getAttribute('aria-invalid')==='true'||(radio&&members.filter(pressed).length>1)||
    targets.some(e=>e.getAttribute('aria-invalid')==='true'||(e.checked&&!e.validity.valid));
  const context=[label,group?.id,group&&described(group),...members.flatMap(e=>[
    labelOf(e),e.name,e.id,e.getAttribute('aria-label'),described(e)])].join(' ');
  // Some portals model a binary question as pressed buttons. Limit these to
  // a labelled, unselected pair with explicit non-submitting button types.
  const binary=toggle&&members.length===2&&/^(yes no|no yes)$/i.test(options.join(' '))&&
    targets.every(e=>e.matches('button[type=button][aria-pressed=false]')&&e.form===el.form&&
      !e.matches('[formaction],[formtarget],[formmethod]')&&
      (!e.hasAttribute('aria-label')||clean(e.getAttribute('aria-label'))===text(e)));
  const buttonRadios=toggle&&group?.matches('[role=radiogroup]')&&members.length===targets.length&&
    group.querySelectorAll('[role=radio],input[type=radio]').length===members.length&&
    targets.every(e=>e.matches('button[type=button][role=radio][aria-checked=false]:not([aria-pressed])')&&
      safeButton(e)&&e.form===el.form&&(!e.hasAttribute('aria-label')||clean(e.getAttribute('aria-label'))===text(e)));
  const editable=!filled&&safeForm(el)&&!!label&&label.length<=800&&
    (radio?!!question&&targets.length>1:!!question||!/^(yes|no|true|false)$/i.test(label))&&
    options.length<=120&&new Set(options).size===options.length&&options.every(o=>o&&o.length<=300)&&
    !sensitive.test(words(context))&&!/\b(accept|authorize|opt in|sign|legal|waiver|subscribe|declaration|confirm|privacy|understand)\b/i.test(words(context))&&
    targets.every(e=>groupOf(e)===group&&!e.matches(':disabled,[readonly],[indeterminate],[oninput],[onchange]')&&
      !e.indeterminate&&!e.closest('a,[aria-disabled=true],[onclick],[onmousedown]')&&
      !e.parentElement?.closest('button,[role=button]')&&
      (toggle?binary||buttonRadios:!e.matches('[role=button]')&&(e.labels?.length||e.hasAttribute('aria-label')||e.hasAttribute('aria-labelledby'))));
  const id=handle(el,label,type,targets.map((e,i)=>[options[i],e.id,e.value]));
  const field={id,label:label.slice(0,800),type,required,filled,editable,invalid};
  if(ashby&&radio&&!question)field.unresolved=toggle?'toggle_label':members.length===1?'radio_group':'radio_label';
  if(editable)field.options=options;
  return {el,targets,field}
}
const comboBox=e=>e.closest('.select__control,[class*="-control"],.select__container,.select,.input-wrapper')||e.parentElement?.parentElement;
const chosen=e=>comboBox(e)?.querySelector('[class*="single-value"],[class*="singleValue"],[class*="multi-value"],[class*="multiValue"]');
const oracleCombo=e=>boundPosting&&location.hostname.endsWith('.oraclecloud.com')&&
  location.pathname.startsWith('/hcmUI/CandidateExperience/')&&e.matches('input[role=combobox]')&&e.type==='text';
function oracleList(e){
  const ids=new Set([e.getAttribute('aria-controls'),e.getAttribute('aria-owns')].map(clean).filter(Boolean));
  if(ids.size!==1)return;
  const lists=[...document.querySelectorAll('[role=listbox][id]')].filter(l=>ids.has(l.id));
  if(lists.length===1)return lists[0]
}
// Oracle can keep the previous validation error until the combobox blurs.
// Recheck the exact attempted selection without re-clicking or sending its value.
function confirmedChoice(e,attempt){
  const expected=typeof attempt==='string'?attempt:attempt?.value;
  if(!expected||e.value!==expected||e.getAttribute('aria-expanded')==='true'||
     e.getAttribute('aria-invalid')==='true'||!e.validity.valid)return false;
  const list=oracleList(e);
  if(visible(list))return false;
  // A session may span an update from the earlier string-only attempt record.
  if(typeof attempt==='string')return state.queries.has(e)&&state.queries.get(e)!==expected&&
    document.activeElement!==e&&!list?.querySelector('[aria-selected=true]');
  const {list:menu,target,query,wasSelected}=attempt;
  if(visible(menu)||(menu.isConnected&&menu!==list))return false;
  if(e.value===query&&(wasSelected||target.getAttribute('aria-selected')!=='true'))return false;
  return ![...(list||menu).querySelectorAll('[role=option][aria-selected=true]')].some(o=>text(o)!==e.value)
}
const selected=e=>{
  if(oracleCombo(e)){
    if(e.value||e.getAttribute('aria-expanded')!=='false')return '';
    const items=oracleList(e)?.querySelectorAll('[role=option][aria-selected=true]');
    return items?.length===1?text(items[0]):''
  }
  const box=comboBox(e);
  return text(chosen(e))||text(box?.querySelector('.select__value-container--has-value'))
}
const validChoice=o=>!o.disabled&&!o.closest('optgroup[disabled],[aria-disabled=true]')&&text(o)&&text(o).length<=300;
const nativeOptions=e=>[...e.options].filter(o=>o.value&&validChoice(o));
const uploadPresent=block=>/[\p{L}\p{N}_-]\.pdf\b|remove file|delete file/iu.test(text(block))||
  !!block?.querySelector('[data-automation-id="fileName"],[aria-label*="remove file" i],[aria-label*="delete file" i]');
// Optional résumé parsers often sit next to a distinct required upload.
// Never borrow a sibling question's asterisk or attached filename.
function uploadScope(e){
  const block=e.closest('.file-upload,[class*="file-upload"],[role=group],fieldset')||e.parentElement;
  // A section containing a replacement file card is not proof that its
  // separate picker is filled. Only use a local upload widget as evidence.
  return block&&!block.matches('form,body,section')&&block.querySelectorAll('input[type=file]').length===1&&
    ![...block.querySelectorAll('.file-upload')].some(g=>!g.contains(e))?block:null
}
const popupSelector='button[aria-haspopup=listbox],button[role=combobox],button[data-automation-id=selectWidget]';
const blankOption=/^(?:select(?: one| an? (?:item|option)|\.\.\.|…)?|please select(?: one)?|choose(?: one| an? option)?|none selected)$/i;
function popupField(el){
  const label=labelOf(el),shown=text(el),filled=!!shown&&!blankOption.test(shown);
  const context=words([label,el.id,el.name,el.title,el.getAttribute('aria-label'),described(el),groupLabel(groupOf(el))].join(' '));
  const question=el.labels?.length||el.hasAttribute('aria-label')||el.hasAttribute('aria-labelledby')||
    (workdayPage&&el.closest('[data-automation-id^="formField-"]')?.querySelector('label,legend,[data-automation-id=formLabel]'));
  const editable=!!(question&&label&&label.length<=800&&!filled&&safeButton(el)&&
    !sensitive.test(context)&&!/\b(accept|authorize|opt in|sign|waiver|subscribe|declaration|confirm|understand)\b/i.test(context));
  return {id:handle(el,label,'combobox'),label:label.slice(0,800),type:'combobox',editable,filled,
    required:el.getAttribute('aria-required')==='true'||label.includes('*'),invalid:el.getAttribute('aria-invalid')==='true'}
}
// Workday leaves an empty search box next to the committed choice. Search
// text is never a selection, and search results aren't selected items.
function promptBox(e){
  if(!workdayPage||step!=='My Information'||e.tagName!=='INPUT'||e.type!=='text')return;
  const box=e.closest('[data-automation-id=multiSelectContainer]');
  const group=box?.closest('[data-automation-id^=formField-]');
  if(!group||group.querySelectorAll('input:not([type=hidden]),textarea,select').length!==1)return;
  const label=labelOf(e);
  if(group.dataset.automationId==='formField-countryPhoneCode'&&/^Country Phone Code\s*\*?$/i.test(label)||
    group.dataset.automationId==='formField-source'&&/^How Did You Hear About Us\?\s*\*?$/i.test(label))return box
}
function promptSelection(box){
  const items=find('[data-automation-id=selectedItemList] [data-automation-id=selectedItem][role=option]',box);
  return items.length===1?text(items[0].querySelector('[data-automation-id=promptOption]')||items[0]):''
}
function describe(e){
  if(e.matches(popupSelector))return popupField(e);
  const label=labelOf(e);
  const prompt=promptBox(e);
  const combo=!!prompt||e.matches('input[role=combobox]');
  const type=combo?'combobox':e.tagName==='SELECT'?'select':e.type;
  const upload=type==='file'?uploadScope(e):null;
  const required=!!(upload?.getAttribute('aria-required')==='true'||
    e.required||e.getAttribute('aria-required')==='true'||label.includes('*')||
    (upload&&/r[eé]sum[eé]\s*(\/\s*cv\s*)?\*/i.test(text(upload))));
  // Protect a value left by an unconfirmed choice without counting it toward review.
  const attempt=combo&&state.unconfirmed?.get(e);
  if(attempt&&confirmedChoice(e,attempt)){
    state.unconfirmed.delete(e);
    state.queries.delete(e)
  }
  const pending=combo&&state.unconfirmed?.has(e)===true;
  const filled=upload?!!e.files?.length||uploadPresent(upload):prompt?!!promptSelection(prompt):
    combo?!pending&&!!(selected(e)||(e.value&&state.queries.get(e)!==e.value)):!!e.value;
  const invalid=pending||e.getAttribute('aria-invalid')==='true'||(filled&&!combo&&e.validity?.valid===false);
  const editable=!!(label&&label.length<=800&&!filled&&!pending&&safeForm(e)&&!e.matches(':disabled,[aria-disabled=true],[list]')&&!e.multiple&&
    !sensitive.test(words([label,e.name,e.id,e.autocomplete,described(e),groupLabel(groupOf(e))].join(' ')))&&
    (combo||(!e.readOnly&&['select','text','textarea','email','tel','url','number','month','date'].includes(type))));
  const field={id:handle(e,label,type),label:label.slice(0,800),type,required,filled,editable,invalid};
  if(oracleCombo(e)&&pending){
    field.selection={matched:(typeof attempt==='string'?attempt:attempt.value)===e.value,
      expanded:e.getAttribute('aria-expanded')==='true',rejected:e.getAttribute('aria-invalid')==='true'||!e.validity.valid,
      menuOpen:!!visible(oracleList(e)),linked:!!oracleList(e),hasChoice:!!oracleList(e)?.querySelector('[aria-selected=true]')}
  }
  if(step==='My Experience'){
    const row=e.closest('[data-automation-id^="workExperience-"],[data-automation-id^="education-"]');
    const m=row?.dataset.automationId.match(/^(workExperience|education)-([1-9]\d*)$/);
    if(m){
      const part=e.closest('[data-automation-id^="formField-"]')?.dataset.automationId;
      field.section=(m[1]==='workExperience'?'Work Experience ':'Education ')+m[2]+
        (part==='formField-startDate'?' / From':part==='formField-endDate'?' / To':'')
    }
  }
  if(type==='select')field.options=nativeOptions(e).map(text).slice(0,120);
  if(e.maxLength>0)field.maxLength=e.maxLength;
  return field
}
// Custom checkboxes are inspect-only. A terms grant can authorize exactly
// one positive transition, never an arbitrary button or a toggle off.
const customBox=':is(button[type=button],span,div)[role=checkbox][aria-checked]';
function customBoxRow(el){
  const label=el.hasAttribute('aria-label')||el.hasAttribute('aria-labelledby')||el.labels?.length?labelOf(el):text(el);
  const checked=el.getAttribute('aria-checked');
  return {el,field:{id:handle(el,label,'checkbox'),label:label.slice(0,800),type:'checkbox',editable:false,
    required:el.getAttribute('aria-required')==='true'||label.includes('*'),filled:checked==='true',
    invalid:el.getAttribute('aria-invalid')==='true'||!['true','false'].includes(checked)}}
}
const controlsForForm=[...document.querySelectorAll('input,textarea,select,'+toggleSelector+','+popupSelector+','+customBox)].filter(e=>
  !e.matches('input[type=hidden],input[type=submit],input[type=button],input[type=image],input[type=reset],input[type=password],input[type=search],[role=searchbox]')&&
  !e.closest('[role=search],header,footer,nav')&&
  !(e.type==='text'&&!e.id&&!e.name&&!e.labels?.length&&!e.hasAttribute('aria-label')&&!e.hasAttribute('aria-labelledby'))&&
  (visible(e)||(e.type==='file'&&/resume|résumé|cover.letter|transcript|writing.sample|\bcv\b/i.test(labelOf(e)))))
  .filter(el=>el.matches(customBox)|| (el.matches(popupSelector)?!el.matches(toggleSelector):el.tagName==='BUTTON'?
    (el.matches('[role=radio]')||/^(yes|no)$/i.test(text(el)))&&toggles(groupOf(el)).find(visible)===el:
    el.type!=='radio'||peers(el).find(visible)===el));
const truncated=controlsForForm.length>100;
const rows=controlsForForm.slice(0,100).map(el=>el.matches(customBox)?customBoxRow(el):
  el.matches('input[type=checkbox],input[type=radio],'+toggleSelector)?choiceRow(el):{el,field:describe(el)});
// Only an inspected, unchanged pair of ordinary fields can receive the
// board's saved name and the Mac's local date. Never sign or advance here.
const identityAction=command.action==='fill_disability_identity';
const identity=(identityAction||command.action==='inspect')&&!truncated&&!dialogs.length&&
  typeof identitySession==='string'&&identitySession&&typeof expectedHref==='string'&&
  typeof disabilityIdentity==='function'&&disabilityIdentity(visible);
if(identityAction){
  if(!identity?.fill||!priorIdentity||priorIdentity.session!==identitySession||priorIdentity.expires<Date.now()||
     priorIdentity.anchor!==identity.anchor||priorIdentity.fingerprint!==identity.fingerprint||
     identity.fields.some((e,i)=>e!==priorIdentity.fields[i])||Object.keys(command).length!==2)return fail('inspect_again');
  const count=identity.fill(command.identityName,here);
  return count&&here()?{status:'ok',filled:count}:fail('check_disclosure_fields')
}
// Terms permission is separate from privacy notices. Inspect the actual
// checkbox and its full accessible wording, not an employer or a CSS class.
const termsAllowed=typeof termsEnabled!=='undefined'&&termsEnabled===true&&
  typeof termsSession==='string'&&!!termsSession&&typeof expectedHref==='string'&&!truncated&&here();
const termsNoun=/^(?:(?:the|our|these) )?(?:(?:job )?(?:candidate|application|applicant|career site|website|site|recruitment|employment application) )?terms(?: (?:and|&) conditions| of (?:use|service))?$/i;
const termsText=s=>clean(s).replace(/^\*\s*|\s*(?:\*|\(required\)|[.])+$/gi,'').trim();
function termsWording(value){
  const label=termsText(value);
  const phrase=label.replace(/^(?:yes,? )?(?:i )?(?:willingly )?(?:accept|agree to|consent to) /i,'');
  if(termsNoun.test(phrase))return true;
  const owner=phrase.match(/^(.+)['’]s (.+)$/i);
  if(owner&&clean(owner[1]).toLowerCase()===clean(company).toLowerCase()&&termsNoun.test(owner[2]))return true;
  const named=phrase.match(/^the terms (?:and|&) conditions for submitting an application with (.+)$/i);
  return !!named&&phrase!==label&&clean(named[1]).toLowerCase()===clean(company).toLowerCase()
}
const unsafeTerms=/\b(?:optional|marketing|promotional|newsletter|subscribe|opt in|communications|future opportunities|contact me|text messages|sms|background check|arbitration|waiv\w*|signature|sign(?:ed|ing)?|certif\w*|attest\w*|authorize|i have|i understand|read|privacy|retention|process(?:ing)?|share|demographics?|data collection|submit|apply now|complete application|withdraw|confirm|declare|truthful)\b/i;
const acceptedTerms=globalThis.__acceptedApplicationTerms??=new WeakMap();
function termsTarget({el,field}){
  if(!termsAllowed||field.type!=='checkbox'||!field.required||field.invalid||!visible(el)||!safeForm(el)||
     el.indeterminate||el.matches(':disabled,[readonly],[aria-required=false],[aria-readonly=true],[formaction],[formmethod],[formtarget],[aria-haspopup]')||
     el.closest('[onclick],[onmousedown],[onpointerdown],[oninput],[onchange],[aria-disabled=true],[aria-invalid=true],[aria-busy=true],a,[role=button]')||
     el.parentElement?.closest('button')||el.form?.target&&el.form.target!=='_self'||
     el.matches('input[role]:not([role=checkbox])')||el.querySelector('button,a,input,textarea,select,[role=button]'))return;
  const linked=attr=>(el.getAttribute(attr)||'').trim().split(/\s+/).filter(Boolean).map(id=>document.getElementById(id));
  const refs=linked('aria-labelledby'),help=linked('aria-describedby');
  if([...refs,...help].some(node=>!node)||el.labels?.length>1)return;
  const labels=[...Array.from(el.labels||[],labelText),refs.map(labelText).join(' '),
    el.getAttribute('aria-label'),el.matches(customBox)?text(el):''].map(clean).filter(Boolean);
  const group=groupOf(el),heading=groupLabel(group)||'';
  if(!labels.length||!labels.every(t=>termsWording(t)||termsNoun.test(termsText(heading))&&
     /^(?:yes,? )?(?:i )?(?:agree|accept)$/i.test(termsText(t))))return;
  if(!el.required&&el.getAttribute('aria-required')!=='true'&&!labels.some(t=>/^\*|\*$/.test(t)))return;
  if(el.matches('input[aria-checked]')&&el.getAttribute('aria-checked')!==String(el.checked))return;
  const question=el.closest('[data-automation-id^=formField-],fieldset,section,li,[role=group],.field,.form-field');
  const single=node=>node&&node.querySelectorAll('input:not([type=hidden]),textarea,select,[role=checkbox]').length===1;
  const box=single(question)?question:el.parentElement;
  const label=el.labels?.[0];
  if(label&&[...label.querySelectorAll('button,input,textarea,select,[role=button]')].some(n=>n!==el))return;
  const related=[label,...refs,...help,box].filter(Boolean);
  const links=[...new Set(related.flatMap(n=>[...n.querySelectorAll('a')]))];
  if([label,...refs,...links].filter(Boolean).some(n=>n.hasAttribute('aria-label')&&
    clean(n.getAttribute('aria-label'))!==labelText(n)))return;
  const detail=[clean(el.title),clean(el.getAttribute('aria-description')),heading,group&&described(group),
    ...help.map(labelText),single(box)?labelText(box):''].filter(Boolean);
  if(unsafeTerms.test(words([el.name,el.id,...detail].join(' ')))||
     detail.some(t=>/\b(?:also|and (?!conditions\b)|additionally|including|plus|agree to receive|by checking|release|credit check|consent to receive)\b/i.test(t)))return;
  if(links.some(a=>a.protocol!=='https:'||a.username||a.password||a.hasAttribute('onclick')||
    /\b(?:submit|withdraw|delete|finish|apply)\b/i.test(words(a.pathname))))return;
  const signature=JSON.stringify([location.href,step,field.id,labels,detail,el.value,formAction(el),
    links.map(a=>[a.href,text(a),a.title]),el.name,el.required,el.getAttribute('aria-required')]);
  return {el,field,labels,signature}
}
const terms=termsAllowed?rows.map(termsTarget).filter(Boolean):[];
if(command.action==='accept_terms'){
  const t=terms.find(t=>t.field.id===command.field);
  const grant=priorTerms?.entries.find(g=>g.el===t?.el&&g.signature===t.signature);
  if(!t||t.field.filled||!grant||Object.keys(command).length!==2||priorTerms.session!==termsSession||
     priorTerms.expires<Date.now()||!here())return fail('inspect_again');
  const {el}=t;
  // The only write is checking the box. Advancing always requires another
  // inspection and another command. Suppress synchronous form submission.
  const stop=e=>{e.preventDefault();e.stopImmediatePropagation()};
  window.addEventListener('submit',stop,true);
  try{el.click()}finally{window.removeEventListener('submit',stop,true)}
  const checked=()=>el.matches(customBox)?el.getAttribute('aria-checked')==='true':el.checked;
  return new Promise(resolve=>setTimeout(()=>{
    if(!here()||!visible(el)||!checked()||el.getAttribute('aria-invalid')==='true'||
       termsTarget(t)?.signature!==t.signature)return resolve(fail('not_confirmed'));
    acceptedTerms.set(el,{signature:t.signature,session:termsSession});
    resolve({status:'ok',filled:true})
  },120))
}
// A standalone privacy notice is distinct from data processing permission.
// Ordinary fill remains disabled. Only inspect can issue this short-lived
// capability, and the native host checks the preference on each command.
const acknowledgment=/^(?:(?:the )?(?:(?:job )?applicant |candidate |recruitment )?privacy (?:policy|notice) acknowledg(?:e)?ment|i acknowledge (?:receipt of )?(?:the )?(?:(?:job )?applicant |candidate |recruitment )?privacy (?:policy|notice))[.*\s]*$/i;
const combined=/\b(accept|agree(?:ment)?|understand|consent|terms|certif\w*|attest\w*|sign(?:ature)?|submit|process\w*|collect\w*|retention|retain\w*|shar(?:e|ing)|market\w*|demographic\w*|authorize|future opportunities|opt in|subscrib\w*|waiv\w*|transfer\w*|i have read)\b/i;
function privacyOption(nodes){
  const positive=[];
  for(const option of nodes){
    const caption=text(option);
    if(!validChoice(option)||combined.test(words([option.value,option.id,option.title,described(option)].join(' ')))||
       option.hasAttribute('aria-label')&&clean(option.getAttribute('aria-label'))!==caption||
       option.closest('button,a,input,label,[role=button],[onclick],[onmousedown]')&&option.tagName!=='OPTION'||
       option.querySelector('button,a,input,[role=button]'))return;
    if(/^(?:yes|i acknowledge)[.]*$/i.test(caption)||acknowledgment.test(caption)&&/^i acknowledge /i.test(caption))positive.push(option);
    else if(!/^(?:no|i do not acknowledge)[.]*$/i.test(caption))return
  }
  if(positive.length===1)return positive[0]
}
function privacyTarget(){
  if(typeof privacyEnabled==='undefined'||privacyEnabled!==true||typeof expectedHref!=='string'||truncated||!here())return;
  const candidates=rows.filter(r=>acknowledgment.test(labelOf(r.el)));
  if(candidates.length!==1)return;
  const {field,el}=candidates[0];
  if(!field.required||field.filled||field.invalid||!safeForm(el)||!visible(el)||el.indeterminate||el.multiple||
     !['select','checkbox','combobox'].includes(field.type)||
     el.matches(':disabled,[readonly],[oninput],[onchange],[formaction],[formtarget],[role=button]')||
     el.closest('button,a,[role=button],[aria-disabled=true],[onclick],[onmousedown]')||
     !el.labels?.length&&!el.hasAttribute('aria-label')&&!el.hasAttribute('aria-labelledby'))return;
  const group=groupOf(el);
  // Include help text and secondary wording from the same question, but
  // exclude options and unrelated questions elsewhere on the application.
  let scope=el.parentElement;
  while(scope?.parentElement&&!scope.matches('form,body,fieldset,section,li,[role=group]')&&
        scope.parentElement.querySelectorAll('input:not([type=hidden]),textarea,select').length===1)
    scope=scope.parentElement;
  const local=scope?.querySelectorAll('input:not([type=hidden]),textarea,select').length===1?labelText(scope):'';
  const refs=(el.getAttribute('aria-labelledby')||'').split(/\s+/).map(id=>labelText(document.getElementById(id)));
  const context=words([el.id,el.name,el.title,el.getAttribute('aria-label'),el.getAttribute('aria-description'),
    ...refs,...[...el.labels||[]].map(labelText),described(el),groupLabel(group),group&&described(group),local].join(' '));
  if(combined.test(context)||el.labels?.length>1)return;
  let choice;
  if(field.type==='select'){
    choice=privacyOption([...el.options].filter(o=>o.value));
    if(!choice||[...el.options].filter(o=>o.value===choice.value).length!==1)return
  }
  const signature=JSON.stringify([location.href,field.id,context,choice?.value,choice&&text(choice)]);
  return {field,el,signature,choice}
}
const acknowledging=command.action==='acknowledge_privacy';
const privacy=acknowledging||command.action==='inspect'?privacyTarget():null;
if(acknowledging&&(!privacy||Object.keys(command).length!==2||command.field!==privacy.field.id||
    priorPrivacy?.el!==privacy.el||priorPrivacy.signature!==privacy.signature||priorPrivacy.choice!==privacy.choice||
    priorPrivacy.pending||priorPrivacy.expires<Date.now()))return fail('inspect_again');
// Navigation is a single-use capability for the exact observed control.
// No caller-provided selector, script, URL, or arbitrary button label.
function advanceTarget(info={}){
  const controls=find('button,a[href],input[type=submit],input[type=button],[role=button],[role=tab]');
  const caption=e=>text(e)||(e.tagName==='INPUT'?clean(e.value):'')||clean(e.getAttribute('aria-label'));
  const enabled=e=>!e.matches(':disabled,[disabled],[aria-disabled=true],[aria-selected=true]')&&!e.closest('[inert],[aria-disabled=true]');
  const apply=/^apply(?: now| (?:for|to) (?:this )?(?:job|position|role))?$/i;
  const forward=/^(?:next(?: step)?|continue(?: to (?:the )?application)?|proceed(?: to (?:the )?application)?)$/i;
  const finalLabel=/^(?:submit|send application|finish|complete application|confirm application|apply and submit|one.click apply)\b/i;
  const likely=/^(?:apply|application|next|continue|proceed|save and continue|submit|send application|finish|complete application|confirm application|(?:log|sign) in to apply)\b/i;
  const labels=controls.filter(e=>likely.test(caption(e)));
  // Keep the report small and return only navigation vocabulary. Never echo
  // an arbitrary DOM label, destination, query parameter or input value.
  info.controls=labels.slice(0,8).map(e=>{
    const label=caption(e);
    const known=apply.test(label)||forward.test(label)||/^(application|save and continue|submit(?: application)?|finish|(?:sign|log) in to apply)$/i.test(label);
    return {label:known?label:'Other',enabled:enabled(e),
      kind:e.tagName==='A'?'link':e.type==='submit'?'submit':e.matches('div,span')?'custom':'button'}
  });
  const stop=reason=>{info.reason=reason};
  if(controls.some(e=>finalLabel.test(caption(e))||finalLabel.test(clean(e.getAttribute('aria-label')))))return stop('final_action');
  if(truncated)return stop('truncated');
  if(rows.some(({field})=>field.invalid||field.required&&!field.filled))return stop('incomplete');
  if(find('.error-message,[role=alert]').some(e=>text(e)))return stop('page_alert');
  if([...headings,...find('p').map(text)].some(h=>/^(?:review (?:your )?application|review (?:and|&) submit|final review)\b/i.test(h)))return stop('review');
  if(/(?:by|when you) (?:click(?:ing)?|select(?:ing)?|press(?:ing)?|continu(?:e|ing)|proceed(?:ing)?).{0,100}(?:agree|accept|consent|submit|send|certify|acknowledge|attest)/i.test(body))return stop('consent');
  const accepted=terms.filter(t=>t.field.filled&&acceptedTerms.get(t.el)?.session===termsSession&&
    acceptedTerms.get(t.el)?.signature===t.signature);
  const disclosures=step==='Voluntary Disclosures'&&accepted.length>0;
  if(workdayPage&&stages.some(s=>['Review','Self Identify','Take Assessment'].includes(s)||
     s==='Voluntary Disclosures'&&!disclosures))return stop('manual_step');
  let remaining=body;
  for(const t of accepted)remaining=remaining.replace(t.labels[0],' ');
  const saveStep=e=>(disclosures||['My Information','My Experience','Application Questions'].includes(step))&&
    /^Save and Continue$/i.test(caption(e))&&safeButton(e)&&
    ['bottom-navigation-next-button','pageFooterNextButton'].includes(e.dataset.automationId)&&
    !find('[aria-invalid=true],[aria-busy=true],button[aria-expanded=true],input[type=checkbox][required]:not(:checked)').length&&
    !/\b(?:i (?:certify|agree|accept|acknowledge|consent|attest|authorize|have read)|under penalty|electronic signature)\b/i.test(remaining);
  const recognized=labels.filter(e=>(!disclosures&&(apply.test(caption(e))||forward.test(caption(e))||
    /^application$/i.test(caption(e))))||saveStep(e));
  let candidates=recognized.filter(enabled);
  if(!candidates.length)return stop(recognized.length?'disabled':labels.length?'unsupported_label':'no_navigation');
  // Ashby can have both a tab and a footer link to the very same application.
  // Only allow a displayed link to this exact job's application route.
  const ashbyOverview=ashby&&!/\/application\/?$/.test(location.pathname)&&!rows.length;
  if(ashbyOverview){
    const dest=location.origin+location.pathname.replace(/\/$/,'')+'/application';
    const links=candidates.filter(e=>e.tagName==='A'&&e.href===dest&&
      /^(?:application|apply|apply for this job|apply now)$/i.test(caption(e)));
    if(links.length)candidates=[links.find(e=>/^application$/i.test(caption(e)))||links[0]];
    else if(candidates.some(e=>e.tagName==='A'))return stop('unsafe_destination')
  }
  // Sticky and inline Apply links can refer to the same application. Two
  // JavaScript callbacks with the same caption are not equivalent evidence.
  if(candidates.length>1&&candidates.every(e=>e.tagName==='A'&&apply.test(caption(e))&&
     e.href===candidates[0].href&&!e.matches('[onclick],[onmousedown],[download],[ping],[formaction]'))){
    candidates=[candidates[0]];
  }
  if(candidates.length>1&&(candidates.length>4||rows.length||!headings.some(h=>norm(h).includes(norm(role)))||
     !candidates.every(e=>apply.test(caption(e))&&norm(caption(e))===norm(caption(candidates[0]))&&
        e.matches('button,div[role=button],span[role=button]')&&!e.closest('form'))))return stop('ambiguous');
  const targetFor=el=>{
    const label=caption(el);
    const next=forward.test(label)||saveStep(el);
    if(/^(continue|proceed)/i.test(label)&&
       (/\b(?:i (?:certify|agree|accept|acknowledge|consent|attest|authorize|have read)|under penalty|electronic signature)\b/i.test(remaining)||
        find('[aria-busy=true],input[type=checkbox][required]:not(:checked)').length))return stop('consent');
    if(!safeForm(el)||el.closest('[aria-disabled=true],label,[role=search],[onclick],[onmousedown]')||
       el.matches('[formaction],[formmethod],[formtarget],[download],[ping]')||
       el.parentElement?.closest('a,button,[role=button]')||
       (/^application$/i.test(label)&&!el.matches('[role=tab]')&&!(ashbyOverview&&el.tagName==='A'))||
       (!next&&rows.some(r=>visible(r.el))))return stop('unsafe_control');
    const details=[el.id,el.name,el.title,el.getAttribute('aria-label'),described(el),el.value].join(' ');
    const final=/\b(submit|send|apply now and|finish|finalize|complete|confirm|accept|sign|register|create account|delete|withdraw|one click)\b/i;
    if(sensitive.test(words(details))||final.test(words(details)))return stop('unsafe_control');
    if(el.tagName==='A'){
      if(el.protocol!=='https:'||el.username||el.password||el.port||!/\.[a-z]{2,63}$/.test(el.hostname)||
         /(^|\.)(?:localhost|local|internal|home\.arpa)$/.test(el.hostname)||
         (el.target&&!/^_(self|blank)$/i.test(el.target))||el.href===location.href||
         (next&&(el.origin!==location.origin||!/(?:\/next|\/step|\/application\/\d)/i.test(el.pathname))))return stop('unsafe_destination');
      try{if(final.test(words(decodeURIComponent(el.pathname+el.search+el.hash))))return stop('unsafe_destination')}catch{return stop('unsafe_destination')}
    }else if(el.matches('div[role=button],span[role=button]')){
      if(el.closest('[contenteditable=true]')||el.matches('[form],[type],[href],[aria-haspopup]')||
         el.querySelector('button,input,textarea,select,a,[role=button],[contenteditable=true]'))return stop('unsafe_control');
    }else if(!el.matches('button[type=button],input[type=button]')&&
             !(el.matches('button:not([type])')&&!el.form&&!el.hasAttribute('form')))return stop('submit_capable');
    const signature=JSON.stringify([location.href,headings,step,label,el.href,formAction(el),details,rows.map(r=>[r.field.id,r.field.filled])]);
    return {el,label,signature,expires:Date.now()+60000}
  };
  if(candidates.length===1)return targetFor(candidates[0]);
  const options=candidates.map(targetFor);
  if(options.some(o=>!o))return;
  const group=options.map(o=>o.signature);
  const choices=options.map(({el,label},index)=>{
    const rect=el.getBoundingClientRect();
    const position=rect.bottom<=0?'above':rect.top>=innerHeight?'below':rect.top<innerHeight/2?'upper':'lower';
    return {label,index,position}
  });
  return {options:options.map((o,i)=>({...o,signature:JSON.stringify([group,i,choices])})),choices}
}
if(command.action==='advance'){
  const observed=advanceTarget();
  const index=priorAdvance?.choices?.findIndex(c=>c.id===command.field);
  const next=observed?.options?observed.options[index]:observed;
  const previous=priorAdvance?.options?priorAdvance.options[index]:priorAdvance;
  if(!next||!previous||Object.keys(command).length!==(observed.options?2:1)||
     previous.el!==next.el||previous.expires<Date.now()||previous.signature!==next.signature||!here())
    return fail('inspect_again');
  const stopSubmit=event=>event.preventDefault();
  window.addEventListener('submit',stopSubmit,true);
  try{next.el.click()}finally{window.removeEventListener('submit',stopSubmit,true)}
  return {status:'ok',advanced:true}
}
// Workday replaces the file input with a read-only upload receipt at
// Review. Report that actual attachment like other file fields, without
// returning the filename or granting an edit handle for the summary.
function workdayReviewResume(){
  if(!workdayPage)return;
  const titles=find('h1,h2,h3,h4,h5,h6,[role=heading]');
  const labels=titles.map(text);
  const review=labels.indexOf('Review'),info=labels.indexOf('My Information'),experience=labels.indexOf('My Experience');
  const resume=labels.findIndex(t=>/^R[eé]sum[eé]\s*\/\s*CV$/i.test(t));
  if(review<0)return;
  if(info<=review||experience<=info||resume<=experience||
     labels.indexOf('Application Questions')<=resume)return 'check_sections';
  if(find('[aria-invalid=true],[aria-busy=true],input:not([type=hidden],[type=submit]),textarea,select,[contenteditable=true]').length)
    return 'check_remaining_controls';
  const submit=find('button,input[type=submit]').filter(e=>/^Submit( Application)?$/i.test(text(e)||e.value));
  if(submit.length!==1||submit[0].matches(':disabled,[aria-disabled=true]')||!safeForm(submit[0]))return 'check_review_button';
  // Only count a receipt in this section, before the next heading.
  const heading=titles[resume],next=titles[resume+1];
  const contents=document.createRange();
  contents.setStartAfter(heading);
  contents.setEndBefore(next);
  const section=contents.cloneContents();
  section.querySelectorAll('script,style,[hidden],[aria-hidden=true],template').forEach(n=>n.remove());
  // Workday can render the filename and size as adjacent inline elements.
  const fragments=[...section.querySelectorAll('[aria-label],[title],[aria-description]')].flatMap(e=>
    [e.getAttribute('aria-label'),e.title,e.getAttribute('aria-description')]);
  const nodes=document.createTreeWalker(section,NodeFilter.SHOW_TEXT);
  while(nodes.nextNode())fragments.push(nodes.currentNode.nodeValue);
  const proof=clean(fragments.join(' '));
  if(!/\.pdf\b/i.test(proof))return 'check_resume_pdf';
  if(/\b(?:failed|error|uploading|pending|processing|no response|removed|rejected|invalid|incomplete)\b/i.test(proof))return 'check_resume_error';
  // Some review summaries render the upload status only for assistive
  // technology. The saved document still shows a PDF and its file size.
  const size=proof.match(/\.pdf\s+(\d+(?:\.\d+)?)\s*(?:KB|MB)\b/i);
  if(!/Successfully Uploaded/i.test(proof)&&!(size&&Number(size[1])>0))return 'check_resume_upload';
  const label='Résumé';
  return {id:handle(heading,label,'file'),label,type:'file',required:false,filled:true,editable:false,invalid:false}
}
// Oracle replaces the required picker with a document card. Count only the
// board's fixed filename in the supporting-documents section, never an import.
function oracleResumeReceipt(fields){
  if(!boundPosting||!location.hostname.endsWith('.oraclecloud.com')||
     !location.pathname.startsWith('/hcmUI/CandidateExperience/')||
     fields.some(f=>f.type==='file'&&!/import|autofill/i.test(f.label)&&/r[eé]sum[eé]|\bcv\b/i.test(f.label)))return;
  const headings=find('h1,h2,h3,h4,h5,h6,[role=heading]');
  const titles=headings.filter(e=>/^Supporting Documents(?: and URLs)?$/i.test(text(e)));
  if(titles.length!==1)return;
  const title=titles[0],next=headings[headings.indexOf(title)+1];
  let section=title.closest('section,fieldset,[role=region]');
  if(!section){
    section=title.parentElement;
    while(section&&text(section)===text(title))section=section.parentElement
  }
  if(!section||section.matches('body,html,main,form'))return;
  const inSection=e=>(title.compareDocumentPosition(e)&Node.DOCUMENT_POSITION_FOLLOWING)&&
    (!next||(next.compareDocumentPosition(e)&Node.DOCUMENT_POSITION_PRECEDING));
  const captions=e=>[text(e),e.title,e.getAttribute('aria-label')].map(clean).filter(Boolean);
  const removal=/^(?:remove|delete)(?: (?:uploaded |attached )?(?:file|attachment|document|r[eé]sum[eé]|cv))?(?::? ["']?Resume\.pdf["']?)?$/i;
  const unrelated=/\b(?:uploading|pending|failed|errors?|processing|rejected|removed|import|autofill|cover letter|transcript)\b/i;
  const invalid='[role=alert],[aria-busy=true],[aria-invalid=true]';
  const cards=new Set();
  for(const button of find('button,[role=button],a',section).filter(inSection)){
    const actions=captions(button).filter(s=>/\b(remove|delete)\b/i.test(s));
    if(!actions.length||!actions.every(s=>removal.test(s))||button.closest(invalid))continue;
    let card;
    // Check the surrounding field even when the inner card looks complete.
    for(let box=button.parentElement;box&&box!==section&&inSection(box);box=box.parentElement){
      if(box.querySelector('input[type=file],h1,h2,h3,h4,h5,h6,[role=heading]'))break;
      const own=Array.from(box.childNodes).filter(n=>n.nodeType===Node.TEXT_NODE).map(text);
      if(card){
        // The next wrapper may also contain a separate cover-letter picker.
        const context=[box.title,box.getAttribute('aria-label'),described(box),...own,
          ...find(':scope > label,:scope > legend,:scope > [role=status]',box).map(text)];
        if(context.some(s=>unrelated.test(s))||find(':scope > [role=alert]',box).length){card=null;break}
        continue
      }
      const labels=[...captions(box),...own,...find('*',box).flatMap(captions)];
      if(labels.some(s=>unrelated.test(s))||find(invalid,box).length)break;
      if(labels.some(s=>/^Resume\.pdf(?:\s+\(?\d+(?:\.\d+)?\s*(?:[KM]B|bytes)\)?)?$/i.test(s))||actions.some(s=>/Resume\.pdf["']?$/i.test(s)))card=box;
      // A removal control for another file cannot prove a sibling upload.
      else if(labels.some(s=>/\.(?:pdf|docx?)\b/i.test(s)))break
    }
    if(card)cards.add(card)
  }
  if(cards.size===1)return {id:handle([...cards][0],'Résumé','file'),label:'Résumé',type:'file',
    required:true,filled:true,editable:false,invalid:false}
}
if(command.action==='inspect'){
  const pending=terms.filter(t=>!t.field.filled);
  if(pending.length){
    for(const t of pending){t.field.requiredTerms=true;t.field.editable=false}
    globalThis.__internshipTerms={entries:pending,session:termsSession,expires:Date.now()+60000}
  }
  if(privacy){
    privacy.field.privacyAcknowledgment=true;
    privacy.expires=Date.now()+60000;
    globalThis.__internshipPrivacy=privacy
  }
  const fields=rows.map(r=>r.field);
  const receipt=oracleResumeReceipt(fields);
  if(receipt)fields.push(receipt);
  if(step==='My Experience'&&!fields.some(f=>f.type==='file'&&/r[eé]sum[eé]/i.test(f.label))){
    const sections=find('[data-automation-id="resumeSection"],[data-automation-id="resumeUpload"]');
    if(sections.length===1){
      const section=sections[0],receipt=text(section);
      if(/\.pdf/i.test(receipt)&&/successfully uploaded/i.test(receipt)&&
         !/failed|error|uploading|pending|removed|rejected/i.test(receipt)){
        fields.push({id:handle(section,'Résumé','file'),label:'Résumé',type:'file',required:false,filled:true,editable:false,invalid:false})
      }
    }
  }
  // After a successful upload some portals replace the file input with a
  // filename and a removal button. Keep the question in the review checklist.
  for(const block of find('.file-upload')){
    if(block.querySelector('input[type=file]'))continue;
    const label=uploadLabel(block);
    if(!label)continue;
    fields.push({id:handle(block,label,'file'),label,type:'file',required:block.getAttribute('aria-required')==='true',
      filled:uploadPresent(block),editable:false,invalid:block.getAttribute('aria-invalid')==='true'})
  }
  const submitVisible=!historySections.some(s=>s.state==='editing')&&find('button,input[type=submit]').some(e=>/^submit( application)?$/i.test(text(e)||e.value));
  const alerts=find('.error-message,[role=alert]').filter(e=>{
    const message=text(e);
    if(!message)return false;
    if(!boundPosting||!location.hostname.endsWith('.oraclecloud.com')||!location.pathname.startsWith('/hcmUI/CandidateExperience/')||
       e.matches('.error-message')||e.closest('[aria-invalid=true]')||e.id&&rows.some(r=>
         [r.el.getAttribute('aria-describedby'),r.el.getAttribute('aria-errormessage')].some(ids=>ids?.split(/\s+/).includes(e.id))))return true;
    const rect=e.getBoundingClientRect();
    if(!e.closest('[aria-hidden=true]')&&rect.width>1&&rect.height>1)return true;
    // A live region announces a completed local save. Never suppress a
    // field error, a visible alert or a message containing additional text.
    if(/^Saved$/i.test(message))return false;
    return !/^(?:the )?(?:work )?(?:education|experience)(?: entry| item| record)? (?:was |has been )?(?:successfully )?(?:added|saved)(?: successfully)?[.!]?$/i.test(message)
  });
  const errors=Number(truncated)+fields.filter(f=>f.invalid).length+alerts.length;
  const result={status:'ok',fields,submitVisible,errors};
  if(alerts.length)result.alerts=alerts.slice(0,8).map(e=>{
    const content=text(e);
    const category=[['date',/\b(?:date|month|year|acquired)\b/i],['file',/pdf|file|upload|document/i],
      ['history',/experience|education|employer|school/i],['required',/required|mandatory/i],['saved',/success|saved|added/i],
      ['validation',/field|invalid|error|failed|missing/i],['location',/address|city|country/i],['options',/option|choice|selected|suggestion|result/i],
      ['account',/sign in|code|email|verification/i]].find(([,re])=>re.test(content))?.[0]||'unknown';
    const box=e.getBoundingClientRect();
    return {category,hidden:!!e.closest('[aria-hidden=true]')||box.width<=1||box.height<=1,
      error:e.matches('.error-message'),linked:!!e.id&&rows.some(r=>[r.el.getAttribute('aria-describedby'),r.el.getAttribute('aria-errormessage')].some(ids=>ids?.split(/\s+/).includes(e.id)))};
  });
  if(identity?.fill){
    globalThis.__internshipDisabilityIdentity={anchor:identity.anchor,fields:identity.fields,
      fingerprint:identity.fingerprint,session:identitySession,expires:Date.now()+60000};
    result.disabilityIdentity=true
  }
  if(step)result.step=step;
  if(historySections.length)result.history=historySections;
  if(controls.length&&!truncated&&(!submitVisible||controls.every(c=>c.local)))result.controls=controlList();
  if(submitVisible&&!errors&&!fields.length){
    const receipt=workdayReviewResume();
    if(typeof receipt==='string')result.reviewCheck=receipt;
    else if(receipt)fields.push(receipt)
  }
  if(truncated)result.truncated=true;
  const navigation={};
  const candidate=advanceTarget(navigation);
  const next=!errors&&!submitVisible&&candidate;
  if(!next&&!navigation.reason)navigation.reason=submitVisible?'final_action':'validation_error';
  result.navigation=navigation;
  if(next){
    globalThis.__internshipAdvance=next;
    if(next.options){
      next.choices.forEach(c=>{
        c.id='f0-'+Array.from(crypto.getRandomValues(new Uint8Array(12)),n=>n.toString(16).padStart(2,'0')).join('')
      });
      navigation.choices=next.choices
    }else result.advance=next.label
  }
  return result
}
const row=rows.find(r=>r.field.id===command.field);
if(!row)return fail('stale_field');
const {el,field}=row;
if(!field.editable&&!acknowledging)return fail(field.filled?'already_filled':'manual_field');
let value=acknowledging?text(privacy.choice):command.value??'';
if(typeof value!=='string'||value.length>10000||!acknowledging&&!['fill','options'].includes(command.action))return fail('invalid_action');
if(command.action==='fill'&&!value.trim())return fail('empty_value');
const same=()=>here()&&visible(el)&&safeForm(el)&&(row.targets?choiceRow(el).field:describe(el)).id===field.id;
const setValue=(v,commit=true)=>{
  const proto=el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:el instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto,'value').set.call(el,v);
  el.dispatchEvent(new Event('input',{bubbles:true}));
  if(commit&&same())el.dispatchEvent(new Event('change',{bubbles:true}))
};
const checkLater=(read,attempts=4)=>new Promise(resolve=>{
  // Hidden WebKit timers can take a second per tick. Stay inside the native
  // eight-second command timeout even for a menu that never appears.
  const deadline=Date.now()+2500;
  function check(){
    if(!same())return resolve(fail('inspect_again'));
    const result=read();
    if(result||!--attempts||Date.now()>=deadline)return resolve(result||fail('not_confirmed'));
    setTimeout(check,120)
  }
  setTimeout(check,120)
});
if(row.targets){
  if(command.action==='options')return {status:'ok',options:field.options};
  const option=acknowledging?el:row.targets[field.options.indexOf(value)];
  if(!option||!same())return fail('choose_visible_option');
  option.click();
  return checkLater(()=>pressed(option)&&option.isConnected&&!choiceRow(el).field.invalid?{status:'ok',filled:true}:null)
}
const prompt=promptBox(el);
if(el.matches(popupSelector)||prompt){
  if(acknowledging||!same()||!describe(el).editable||prompt&&(el.value||el.closest('button,a,[role=button]')||
     find('[data-automation-id=selectedItem]',prompt).length))return fail('manual_field');
  const lists=()=>find('[role=listbox]:not([data-automation-id=selectedItemList])');
  const choices=before=>{
    const link=clean(el.getAttribute('aria-controls')||el.getAttribute('aria-owns'));
    // A detached search menu must belong to the currently focused prompt.
    // A button dropdown without aria-controls must introduce exactly one list.
    const candidates=lists().filter(l=>link?l.id===link:prompt?prompt.contains(l)||
      (document.activeElement===el&&el.dataset.automationId==='searchBox'&&
        l.dataset.automationId==='activeListContainer'&&!l.closest('[data-automation-id^=formField-]')):workdayPage&&
      el.getAttribute('aria-expanded')==='true'&&!before.includes(l));
    if(candidates.length!==1)return [];
    const list=candidates[0];
    if(list.getAttribute('aria-multiselectable')==='true'||list.closest('a,button,[role=button]'))return [];
    // Workday's nested source list places one non-submitting radio beside
    // the caption. Only the caption itself may be activated.
    const safeContents=o=>{
      const controls=[...o.querySelectorAll('button,input,textarea,select,a,[role=button]')];
      if(!controls.length)return true;
      const radio=controls[0];
      return prompt&&list.dataset.automationId==='activeListContainer'&&o.dataset.automationId==='menuItem'&&
        controls.length===1&&radio.matches('input[type=radio][data-automation-id=radioBtn]:not(:checked,:disabled,[aria-disabled=true])')&&
        !radio.form&&radio.closest('[data-automation-id=promptLeafNode]')?.querySelector('[data-automation-id=promptOption]')&&
        !radio.closest('a,button,[role=button],[onclick],[onmousedown]')
    };
    return find('[role=option]',list).filter(o=>validChoice(o)&&!blankOption.test(text(o))&&
      !o.closest('a,button,[role=button],[onclick],[onmousedown],[onpointerdown]')&&
      safeContents(o)&&
      (!o.hasAttribute('aria-label')||clean(o.getAttribute('aria-label'))===text(o)||
       prompt&&o.dataset.automationId==='menuItem'&&text(o.querySelector('[data-automation-id=promptOption]'))===text(o)&&
       clean(o.getAttribute('aria-label'))===text(o)+' not checked')&&
      !/^(?:submit|agree|accept|authorize|sign|confirm|finish|decline cookies)\b/i.test(text(o)))
  };
  if(command.action==='options'){
    if(value)return fail('invalid_search');
    const before=lists();
    if(prompt&&before.length&&!choices(before).length)return fail('ambiguous_options');
    if(el.getAttribute('aria-expanded')!=='true'&&!choices(before).length){
      if(prompt)el.focus({preventScroll:true});
      if(same()&&!choices(before).length)el.click()
    }
    return checkLater(()=>{
      const items=choices(before);
      if(!items.length)return null;
      const labels=items.map(text);
      if(items.length>120||new Set(labels).size!==items.length)return fail('ambiguous_options');
      globalThis.__internshipMenu={el,items,labels,before,id:field.id,expires:Date.now()+30000};
      return {status:'ok',options:labels}
    },prompt?5:18)
  }
  if(!priorMenu||priorMenu.el!==el||priorMenu.id!==field.id||priorMenu.expires<Date.now())return fail('choose_visible_option');
  const items=choices(priorMenu.before),index=priorMenu.labels.indexOf(value);
  if(index<0||items.length!==priorMenu.items.length||
     items.some((item,i)=>item!==priorMenu.items[i]||text(item)!==priorMenu.labels[i]))return fail('choose_visible_option');
  const item=items[index];
  const leaf=prompt&&item.querySelector('[data-automation-id=promptLeafNode] [data-automation-id=promptOption]');
  if(leaf&&(!visible(leaf)||text(leaf)!==value||leaf.closest('[onclick],[onmousedown],[onpointerdown]')))return fail('choose_visible_option');
  (leaf||item).click();
  return checkLater(()=>{
    if((prompt?promptSelection(prompt):text(el))===value&&!describe(el).invalid)return {status:'ok',filled:true};
    if(prompt&&!item.isConnected&&choices(priorMenu.before).length)return {status:'pending',reason:'more_options'};
    return null
  })
}
if(field.type==='combobox'){
  const oracle=!acknowledging&&oracleCombo(el);
  const safeInput=()=>oracleCombo(el)&&!el.closest('button,a,[role=button],[aria-disabled=true],[onclick],[onmousedown],[onmouseup],[onpointerdown],[onkeydown]')&&
    !el.matches(':disabled,[list],[oninput],[onchange]');
  if(oracle&&!safeInput())return fail('manual_field');
  const options=()=>{
    const id=el.getAttribute('aria-controls')||el.getAttribute('aria-owns');
    const list=oracle?oracleList(el):id?document.getElementById(id):el.closest('.select__container,.select,.input-wrapper')?.querySelector('[role=listbox]');
    if(!visible(list)||!list.matches('[role=listbox]'))return [];
    const nodes=find('[role=option]',list);
    if(oracle){
      if(el.getAttribute('aria-expanded')==='false'||list.matches('[aria-multiselectable=true],[aria-busy=true]'))return [];
      return nodes.filter(o=>validChoice(o)&&!blankOption.test(text(o))&&o.closest('[role=listbox]')===list&&
        !o.closest('button,a,input,label,[role=button],[onclick],[onmousedown],[onmouseup],[onpointerdown]')&&
        !o.querySelector('button,a,input,label,select,textarea,[role=button],[role=option]')&&
        (!o.hasAttribute('aria-label')||clean(o.getAttribute('aria-label'))===text(o)))
    }
    return acknowledging?nodes:nodes.filter(o=>validChoice(o)&&!o.closest('button,a,input,label,[role=button]'))
  };
  if(acknowledging&&priorPrivacy.menu){
    const choice=privacyOption(options());
    if(!choice||choice!==priorPrivacy.menu||text(choice)!==priorPrivacy.caption)return fail('inspect_again');
    value=text(choice)
  }
  if(command.action==='options'||acknowledging&&!priorPrivacy.menu){
    if(value.length>200||value&&el.readOnly)return fail('invalid_search');
    if(el.closest('button,a,[role=button]'))return fail('manual_field');
    el.scrollIntoView?.({block:'center',behavior:'instant'});
    el.focus({preventScroll:true});
    if(!same()||(acknowledging?privacyTarget()?.signature!==privacy.signature:!describe(el).editable))return fail('inspect_again');
    const closed=()=>el.getAttribute('aria-expanded')!=='true'&&!options().length;
    if(closed()){
      if(el.classList.contains('select__input')){
        // Greenhouse opens a focused dropdown on ArrowDown release.
        el.dispatchEvent(new KeyboardEvent('keyup',{key:'ArrowDown',code:'ArrowDown',keyCode:40,bubbles:true,cancelable:true}))
      }else el.dispatchEvent(new MouseEvent('mousedown',{button:0,bubbles:true,cancelable:true}));
      const canOpen=()=>oracle&&same()&&safeInput()&&describe(el).editable&&closed();
      if(canOpen())el.click();
      if(!value&&canOpen()&&document.activeElement===el)
        el.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',code:'ArrowDown',keyCode:40,bubbles:true,cancelable:true}))
    }
    if(acknowledging){
      // Opening a menu and choosing an option are separate native calls.
      // Only record the observed option here. A delayed read never selects it.
      const grant=globalThis.__internshipPrivacy={...privacy,pending:true,expires:Date.now()+15000};
      return checkLater(()=>{
        if(globalThis.__internshipPrivacy!==grant)return fail('inspect_again');
        const nodes=options();
        if(!nodes.length)return null;
        const choice=privacyOption(nodes);
        if(!choice)return fail('manual_field');
        grant.menu=choice;grant.caption=text(choice);grant.pending=false;
        return {status:'pending',reason:'privacy_options'}
      },18)
    }
    if(value&&same()&&describe(el).editable&&(!oracle||safeInput()&&!el.readOnly)){
      state.queries.set(el,value);
      // Changing the Oracle field validates the raw search before selection.
      setValue(value,!oracle)
    }
    return checkLater(()=>{
      const items=options(),labels=items.map(text).slice(0,120);
      if(!labels.length)return null;
      if(oracle){
        if(items.length>120||new Set(labels).size!==labels.length)return fail('ambiguous_options');
        globalThis.__internshipMenu={el,id:field.id,items,labels,list:oracleList(el),query:el.value,expires:Date.now()+30000}
      }
      return {status:'ok',options:labels}
    },18)
  }
  const items=options(),matches=items.filter(o=>text(o)===value);
  if(oracle&&(!priorMenu||priorMenu.el!==el||priorMenu.id!==field.id||priorMenu.expires<Date.now()||
     priorMenu.list!==oracleList(el)||priorMenu.query!==el.value||items.length!==priorMenu.items.length||
     items.some((item,i)=>item!==priorMenu.items[i]||text(item)!==priorMenu.labels[i])))return fail('choose_visible_option');
  if(!matches.length||matches.length>1&&el.id!=='candidate-location')return fail('choose_visible_option');
  // Only an option in this exact combobox may receive a selection event.
  const target=matches[0],wasSelected=target.getAttribute('aria-selected')==='true';
  const current=()=>same()&&visible(target)&&options().includes(target)&&text(target)===value&&
    (!oracle||safeInput()&&el.value===priorMenu.query)&&
    (!acknowledging||privacyTarget()?.signature===privacy.signature&&privacyOption(options())===target);
  target.dispatchEvent(new MouseEvent('mousedown',{button:0,bubbles:true,cancelable:true}));
  if(oracle&&current())target.dispatchEvent(new MouseEvent('mouseup',{button:0,bubbles:true,cancelable:true}));
  if(current())target.dispatchEvent(new MouseEvent('click',{button:0,bubbles:true,cancelable:true}));
  if(oracle)(state.unconfirmed??=new WeakMap()).set(el,{value,list:priorMenu.list,target,wasSelected,query:priorMenu.query});
  return checkLater(()=>{
    if(oracle){
      const attempt=state.unconfirmed.get(el);
      if(attempt?!confirmedChoice(el,attempt):el.value!==value)return null;
      state.queries.delete(el);
      state.unconfirmed.delete(el);
      return {status:'ok',filled:true}
    }
    const result=selected(el);
    const accepted=result===value||(el.id==='country'&&/^United States(\s*\+1)?$/.test(value)&&
      (result.includes('+1')||text(comboBox(el)).includes('+1')));
    return accepted&&!describe(el).invalid?{status:'ok',filled:true}:null
  })
}
if(field.type==='select'){
  if(command.action==='options')return {status:'ok',options:field.options};
  const matches=nativeOptions(el).filter(o=>text(o)===value);
  if(matches.length!==1||[...el.options].filter(o=>o.value===matches[0].value).length!==1)return fail('choose_visible_option');
  setValue(matches[0].value)
}else{
  if(command.action!=='fill'||(el.maxLength>0&&value.length>el.maxLength))return fail('invalid_value');
  setValue(value)
}
return checkLater(()=>{
  const actual=field.type==='select'?text(el.selectedOptions[0]):el.value;
  const matches=actual===value||field.type==='tel'&&actual.replace(/\D/g,'')===value.replace(/\D/g,'');
  return matches&&!describe(el).invalid?{status:'ok',filled:true}:null
})
