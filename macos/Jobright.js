// Read only an unambiguous external application link. Never interact with
// Jobright's own fields, scripts, login prompts or one-click apply controls.
const target=()=>{
  if(window!==window.top||location.href!==expectedHref||
    !/^https:\/\/(?:www\.)?jobright\.ai\/jobs\/info\/[\w-]+\/?(?:[?#].*)?$/.test(location.href))return null;
  const visible=e=>e.getClientRects().length&&!e.closest('[hidden],[inert],[aria-hidden="true"]')&&
    getComputedStyle(e).visibility!=='hidden'&&getComputedStyle(e).display!=='none';
  if([...document.querySelectorAll('dialog[open],[role=dialog],input[type=password],input[autocomplete=one-time-code],iframe[title*="challenge" i]')].some(visible))return null;
  const urls=new Set();
  for(const a of document.querySelectorAll('a[href]')){
    if(!visible(a)||a.closest('form,[onclick],[download],[ping],[aria-disabled=true]'))continue;
    const label=(a.innerText||a.getAttribute('aria-label')||'').trim().replace(/\s+/g,' ');
    if(!/^(?:apply(?: now| for this job| on (?:the )?(?:company|employer)(?:'s)? (?:site|website))?|(?:view )?(?:original )?job posting)$/i.test(label))continue;
    if(a.protocol!=='https:'||a.username||a.password||a.port||/(^|\.)jobright\.ai$/i.test(a.hostname))continue;
    try{if(/\b(submit|send|confirm|finish|accept|one[-_ ]?click|auto[-_ ]?apply)\b/i.test(decodeURIComponent(a.href)))continue}catch{continue}
    urls.add(a.href)
  }
  return urls.size===1?[...urls][0]:null
};
for(let n=0;n<12;n++){
  const href=target();
  if(href||location.href!==expectedHref)return href;
  await new Promise(resolve=>setTimeout(resolve,250))
}
return null
