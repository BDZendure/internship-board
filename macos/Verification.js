// Shared by the isolated WebKit adapters. Report only the kind of interaction
// needed, never a field value, prompt text or frame URL.
function verificationReason(visible){
  const shown=el=>{
    if(!visible(el)||el.matches('input[type=hidden]'))return false;
    const rect=el.getClientRects()[0];
    if(!rect||rect.width===0||rect.height===0)return false;
    for(let node=el;node;node=node.parentElement){
      if(getComputedStyle(node).opacity==='0')return false
    }
    return true
  };
  const codeLabel=/^(?:(?:enter|type) (?:the |your )?)?(?:one[ -]time (?:pass)?code|(?:verification|security|authentication) code|otp)\b/i;
  for(const field of document.querySelectorAll('input:not(:disabled):not([readonly]):not([type=hidden])')){
    const ids=(field.getAttribute('aria-labelledby')||'').split(/\s+/).filter(Boolean);
    const labels=[field.placeholder,field.getAttribute('aria-label'),...Array.from(field.labels||[],label=>label.textContent),
      ...ids.map(id=>document.getElementById(id)?.textContent)];
    if((field.matches('[autocomplete~="one-time-code" i]')||labels.some(s=>codeLabel.test(s?.trim()||'')))&&shown(field))
      return 'verification_code'
  }
  for(const frame of document.querySelectorAll('iframe')){
    const title=frame.title.trim(),src=frame.getAttribute('src')||'';
    if(!/captcha|^(?:(?:security|verification|human verification|cloudflare) )?challenge\b/i.test(title)&&
       !/recaptcha|hcaptcha|challenges\.cloudflare\.com/i.test(src))continue;
    if(!shown(frame))continue;
    // A badge or invisible widget can coexist with a separate interactive frame.
    const interactive=/\/bframe(?:[?#]|$)/i.test(src)||/\bchallenge\b/i.test(title);
    if(!interactive&&(/[?&#]size=invisible(?:[&#]|$)/i.test(src)||
       (title==='reCAPTCHA'&&frame.closest('.grecaptcha-badge')&&frame.getBoundingClientRect().height<=60)))continue;
    return 'verification_frame'
  }
  // Match a current instruction, not a mention in the job description or a
  // second email field. Short bare text nodes also occur in Workday screens.
  const prompt=/^(?:(?:please |to continue,? )?(?:verify (?:that )?you(?: are|'re) (?:a )?human|(?:verify|confirm) your (?:email(?: address)?|identity)|check your (?:email|inbox)|complete (?:the )?(?:captcha|security check))(?:(?: to| before you) (?:continue|proceed|apply)| before continuing)?|security check|are you a robot)[.!?:]?$/i;
  const request=/^(?:please )?(?:enter|type) (?:a |the |your )?(?:\d[ -]digit )?(?:verification|security|one[ -]time|authentication) (?:pass)?code\b/i;
  const matches=s=>{
    const message=s.replace(/\s+/g,' ').trim();
    return prompt.test(message)||request.test(message)
  };
  for(const el of document.querySelectorAll('h1,h2,h3,h4,[role=heading],[role=alert],[role=alertdialog],[role=dialog],dialog[open],p,button,div,span')){
    if(el.childElementCount>5)continue;
    const message=el.textContent||'';
    if(message.length>300||!matches(message)||!shown(el)||el.closest('label,[contenteditable=true]'))continue;
    if(el.querySelector('label,textarea,[hidden],[aria-hidden=true]'))continue;
    if(/confirm your email/i.test(message)&&
       (el.querySelector('input')||el.nextElementSibling?.matches('input[type=email],input[autocomplete=email]')))continue;
    return 'verification_prompt'
  }
  if(document.body&&[...document.body.childNodes].some(n=>n.nodeType===3&&matches(n.textContent))&&shown(document.body))
    return 'verification_prompt';
  return null
}
