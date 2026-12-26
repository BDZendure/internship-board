// Executed only by the app's Attach résumé action, in an isolated content world.
// The first pass checks the destination without loading a PDF. Recheck after loading.
if(window!==window.top||location.protocol!=='https:'||location.origin!==expectedOrigin||
   location.pathname!==expectedPath||typeof DataTransfer!=='function')return 'skip';
const visible=el=>el&&el.getClientRects().length&&!el.closest('[hidden],[inert],[aria-hidden=true]')&&
  getComputedStyle(el).visibility!=='hidden'&&getComputedStyle(el).display!=='none';
if([...document.querySelectorAll('input[type=password],input[autocomplete=one-time-code]')].some(visible))return 'skip';
const isResume=text=>/(?:^|[^a-z])(?:r[eé]sum[eé]|cv|curriculum vitae)(?:$|[^a-z])/i.test(text);
const other=text=>/cover[ _-]?letter|transcript|portfolio|photo|other document|supporting document/i.test(text);
function eligible(input){
  if(input.disabled||input.files?.length||input.parentElement?.closest('[hidden],[inert],[aria-hidden=true]'))return false;
  if(input.accept&&!input.accept.split(',').some(v=>['application/pdf','.pdf','*/*','application/*'].includes(v.trim().toLowerCase())))return false;
  const direct=[input.id,input.name,input.getAttribute('aria-label'),...Array.from(input.labels||[],el=>el.textContent),
    ...String(input.getAttribute('aria-labelledby')||'').split(/\s+/).map(id=>document.getElementById(id)?.textContent)].join(' ');
  if(other(direct))return false;
  let block=input.parentElement;
  for(let i=0;block&&i<9;i++,block=block.parentElement){
    if(!visible(block))continue;
    const fields=block.querySelectorAll('input[type=file]');
    const text=block.textContent.trim();
    if(fields.length>1)return isResume(direct)&&visible(input)&&!block.querySelector('[data-automation-id="fileName"]');
    if(/\.pdf\b|successfully uploaded|remove file|delete file/i.test(text)||block.querySelector('[data-automation-id="fileName"]'))return false;
    if(isResume(direct))return true;
    if(other(text)||text.length>600)return false;
    if(isResume(text)&&block!==document.body&&block.tagName!=='FORM')return true;
  }
  return false
}
const candidates=[...document.querySelectorAll('input[type=file]')].filter(eligible);
if(candidates.length!==1)return 'skip';
const input=candidates[0];
if(encoded===null)return 'ready';
if(typeof encoded!=='string'||encoded.length>14000000)return 'skip';
const raw=atob(encoded);
if(!raw.startsWith('%PDF-')||raw.length>10*1024*1024)return 'skip';
const transfer=new DataTransfer();
transfer.items.add(new File([Uint8Array.from(raw,ch=>ch.charCodeAt(0))],'Resume.pdf',{type:'application/pdf'}));
input.files=transfer.files;
if(input.files.length!==1||input.files[0].size!==raw.length)return 'skip';
input.dispatchEvent(new Event('input',{bubbles:true}));
input.dispatchEvent(new Event('change',{bubbles:true}));
return 'attached'
