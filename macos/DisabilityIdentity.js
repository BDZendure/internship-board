// Shared by the three isolated form scripts. A recognized but ambiguous
// disclosure returns an empty object so generic autofill also leaves it alone.
function disabilityIdentity(visible){
  if(!/disability/i.test(document.body?.textContent))return null;
  const words=s=>String(s||'').replace(/\s+/g,' ').trim();
  const key=s=>words(s).toLowerCase().replace(/[^a-z0-9]/g,'').replace(/required$/,'');
  const text=e=>words(e?.innerText??e?.textContent);
  const title=/^(?:voluntary)?selfidentificationofdisability(?:formcc305)?$/;
  const titles=[...document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role=heading],legend,p,strong,b,span,div')]
    .filter(e=>e.childElementCount<4&&e.textContent.length<95&&title.test(key(e.textContent))&&visible(e));
  const anchors=titles.filter(e=>!titles.some(other=>other!==e&&e.contains(other)));
  if(!anchors.length)return null;
  if(anchors.length!==1)return {};
  const anchor=anchors[0];
  const root=anchor.closest('section,fieldset,[role=region],form,main')||document.body;
  const signature=/signature|\be[-_ ]?sign\b|\b(?:sign(?:ing)?(?! (?:in|out)\b)|attest\w*|certif(?:y|ication)|by (?:typing|entering|printing))\b/i;
  if(signature.test(text(root)))return {};
  const attributes=e=>[e.id,e.name,e.dataset.automationId,e.autocomplete,e.placeholder,e.title,
    e.getAttribute('aria-label'),e.getAttribute('aria-description'),...['aria-labelledby','aria-describedby'].map(attr=>
      (e.getAttribute(attr)||'').split(/\s+/).map(id=>text(document.getElementById(id))).join(' ')),
    ...Array.from(e.labels||[],text)].join(' ');
  function label(el){
    const named=(el.getAttribute('aria-labelledby')||'').split(/\s+/).map(id=>text(document.getElementById(id))).join(' ');
    return key(el.getAttribute('aria-label')||named.trim()||text(el.labels?.[0])||el.name||el.id);
  }
  const inputs=[...root.querySelectorAll('input')].filter(el=>visible(el)&&
    (anchor.compareDocumentPosition(el)&Node.DOCUMENT_POSITION_FOLLOWING)&&
    ['text','date','tel','number'].includes(el.type)&&!el.matches('[autocomplete^="bday"],[list],[role=combobox],[aria-autocomplete]'));
  const names=inputs.filter(e=>e.type==='text'&&/^(?:your)?(?:full|legal|fulllegal|print|printed)?name$/.test(label(e)));
  if(names.length!==1)return {};
  const isDate=s=>/^(?:todays|current)?date(?:mmddyyyy|yyyymmdd)?$/.test(key(s));
  const single=inputs.filter(e=>isDate(label(e)));
  const parts=['month','day','year'].map(part=>inputs.filter(e=>label(e)===part||
    key(e.dataset.automationId)==='datesection'+part+'input'));
  let dates=single;
  if(parts.some(p=>p.length)){
    if(single.length||parts.some(p=>p.length!==1))return {};
    dates=parts.flat();
    const group=dates[0].closest('[data-automation-id^="formField-"]')||dates[0].closest('[role=group],fieldset');
    if(!group||!dates.every(el=>group.contains(el)))return {};
    const caption=text(group.querySelector('label,legend'))||group.getAttribute('aria-label');
    if(caption?!isDate(caption):!isDate(label(group))&&group.dataset.automationId!=='formField-date')return {};
  }else if(single.length!==1)return {};
  const fields=names.concat(dates);
  const unrelated=/birth|bday|expir|hiredate|startdate|graduat|veteran|preferredname|employeeid|consent|acknowledg|agreement|authorization|password|passcode|verification|socialsecurity/;
  const unsafe=e=>e.form!==names[0].form||signature.test(attributes(e))||unrelated.test(key(attributes(e)))||
    /^(?:dob|ssn|otp|pin)$/i.test(e.name)||/^(?:dob|ssn|otp|pin)$/i.test(e.id);
  if(fields.some(unsafe))return {};
  const boundaries=[...root.querySelectorAll('h1,h2,h3,h4,h5,h6,[role=heading]')].filter(e=>
    !e.contains(anchor)&&!anchor.contains(e)&&visible(e)&&!title.test(key(text(e)))&&
    (anchor.compareDocumentPosition(e)&Node.DOCUMENT_POSITION_FOLLOWING));
  if(boundaries.some(h=>fields.some(e=>h.compareDocumentPosition(e)&Node.DOCUMENT_POSITION_FOLLOWING)))return {};
  const form=names[0].form;
  const destination=()=>{
    if(!form)return '';
    try{
      const action=new URL(Object.getOwnPropertyDescriptor(HTMLFormElement.prototype,'action').get.call(form),location.href);
      return action.origin===location.origin&&!action.username&&!action.password?action.href:null
    }catch{return null}
  }
  const target=destination();
  if(target===null)return {};
  const stamp=()=>JSON.stringify([location.href,target,fields.map(attributes),fields.map(e=>e.value)]);
  const fingerprint=stamp();
  const editable=e=>e.isConnected&&visible(e)&&!e.matches(':disabled,[readonly],[aria-readonly=true],[aria-disabled=true]');
  const empty=e=>!e.value.trim();
  // Never combine today's values with a partially entered date.
  const writeDate=dates.every(empty)&&dates.every(editable);
  const writeName=empty(names[0])&&editable(names[0]);
  if(!writeName&&!writeDate)return {};
  const format=key(dates[0].placeholder||'');
  if(dates.length===1&&dates[0].type!=='date'&&format&&!['mmddyyyy','yyyymmdd','selectdate','enterdate'].includes(format))return {};
  function fill(fullName,samePage){
    if(typeof fullName!=='string'||!fullName.trim()||!samePage()||stamp()!==fingerprint)return 0;
    const now=new Date(),pad=n=>String(n).padStart(2,'0');
    const day=pad(now.getDate()),month=pad(now.getMonth()+1),year=String(now.getFullYear());
    const values=dates.length===3?[month,day,year]:
      [dates[0].type==='date'||format==='yyyymmdd'?year+'-'+month+'-'+day:month+'/'+day+'/'+year];
    const updates=[];
    if(writeName)updates.push([names[0],fullName.trim()]);
    if(writeDate)dates.forEach((el,i)=>updates.push([el,values[i]]));
    if(updates.some(([el,value])=>el.maxLength>=0&&el.maxLength<value.length))return 0;
    const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
    const stop=event=>event.preventDefault();
    window.addEventListener('submit',stop,true);
    try{
      for(const [el,value] of updates){
        if(!samePage()||!anchor.isConnected||!editable(el)||!empty(el)||signature.test(text(root)))break;
        el.focus({preventScroll:true});
        if(!samePage()||!editable(el)||!empty(el)||unsafe(el)||el.form!==form||destination()!==target)break;
        setter.call(el,value);
        el.dispatchEvent(new Event('input',{bubbles:true}));
        el.dispatchEvent(new Event('change',{bubbles:true}));
        el.blur();
      }
    }finally{window.removeEventListener('submit',stop,true)}
    return updates.filter(([el,v])=>el.isConnected&&el.value===v).length;
  }
  return {anchor,fields,fingerprint,fill}
}
