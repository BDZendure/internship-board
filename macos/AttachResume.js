// Both native attachment buttons and the agent use this isolated two-pass
// adapter. Older app builds omit kind and can only request a résumé.
const documentKind=typeof kind==='undefined'?'resume':kind;
const previous=globalThis.__internshipUpload;
delete globalThis.__internshipUpload;
if(!['resume','transcript'].includes(documentKind)||window!==window.top||location.protocol!=='https:'||
   (typeof expectedHref==='string'&&location.href!==expectedHref)||
   location.origin!==expectedOrigin||location.pathname!==expectedPath||typeof DataTransfer!=='function')return 'skip';
const visible=el=>el&&el.isConnected&&el.getClientRects().length&&!el.closest('[hidden],[inert],[aria-hidden=true]')&&
  getComputedStyle(el).visibility!=='hidden'&&getComputedStyle(el).display!=='none';
if(verificationReason(visible)||[...document.querySelectorAll('input[type=password]')].some(visible))return 'skip';
const transcript=documentKind==='transcript';
const isResume=/(?:^|[^a-z])(?:r[eé]sum[eé]|cv|curriculum vitae)(?:$|[^a-z])/i;
const isTranscript=/(?:^|[^a-z])transcripts?(?:$|[^a-z])/i;
// A profile import may mention a résumé in the input's accessible name
// (Oracle), a group label, or the text next to the file picker.
const parser=/(?:auto[ -]?fill|import)\s+(?:(?:your|the)\s+)?(?:(?:application|profile)\s+)?(?:from|with|using)\s+(?:your\s+)?(?:r[eé]sum[eé]|cv)/i;
const other=/cover[ _-]?letter|writing[ _-]?sample|portfolio|photo|other document|supporting document|recommendation|reference letter/i;
const target=transcript?isTranscript:isResume;
const conflict=transcript?isResume:isTranscript;
const aria=el=>[el.getAttribute('aria-label'),...(el.getAttribute('aria-labelledby')||'').split(/\s+/)
  .filter(Boolean).map(id=>document.getElementById(id)?.textContent)].join(' ');
const occupied=block=>/[\p{L}\p{N}_-]\.pdf\b|successfully uploaded|remove file|delete file/iu.test(block.textContent)||
  block.querySelector('[data-automation-id="fileName"],[aria-label*="remove file" i],[aria-label*="delete file" i]');
const negative=/\b(?:do not|don['’]t|no need to|never|must not|should not|without|no transcripts?|not accepted)\b/i;
const heading=block=>block.querySelector(':scope > :is(legend,h1,h2,h3,h4,.file-upload__label)')?.textContent||'';
function destination(input){
  if(input.form){
    try{
      const action=Object.getOwnPropertyDescriptor(HTMLFormElement.prototype,'action').get.call(input.form);
      const url=new URL(action,location.href);
      if(url.origin!==location.origin||url.username||url.password)return null
    }
    catch{return null}
  }
  const section=input.closest('section,fieldset,[role=group],div');
  if(section&&section.querySelectorAll('input[type=file]').length===1&&parser.test(section.textContent))return null;
  if(input.matches(':disabled,[aria-disabled=true]')||input.files?.length||
     input.parentElement?.closest('[hidden],[inert],[aria-hidden=true]'))return null;
  if(input.accept&&!input.accept.split(',').some(v=>['application/pdf','.pdf','*/*','application/*'].includes(v.trim().toLowerCase())))return null;
  const labels=[aria(input),...Array.from(input.labels||[],el=>el.textContent)];
  // Don't infer a document type from an ID or nearby text for Oracle's generic slot.
  if(labels.some(s=>/^upload\s+attachment\s*\*?$/i.test(s.trim())))return null;
  const direct=[input.id,input.name,...labels].join(' ');
  if(other.test(direct)||conflict.test(direct))return null;
  // On Greenhouse, all question inputs say "Attach". The enclosing upload
  // group owns the actual question, including for visually hidden inputs.
  const group=input.closest('.file-upload,[role=group][aria-labelledby]');
  const qualify=label=>target.test(label)&&!parser.test(label)&&!conflict.test(label)&&!other.test(label)&&!negative.test(label);
  if(group&&group.querySelectorAll('input[type=file]').length===1){
    if(!visible(group)||occupied(group))return null;
    const prompt=aria(group).trim()||heading(group)||(transcript?'':group.textContent.trim());
    const label=direct+' '+prompt;
    return qualify(label)?label:null
  }
  let block=input.parentElement;
  for(let i=0;block&&i<9;i++,block=block.parentElement){
    if(!visible(block))continue;
    if(block.querySelectorAll('input[type=file]').length>1||block===document.body||block.tagName==='FORM')
      return visible(input)&&qualify(direct)?direct:null;
    if(occupied(block))return null;
    const text=block.textContent.trim();
    if(text.length>600||other.test(text)||conflict.test(text)||negative.test(text))return null;
    // A nearby paragraph about transcripts is not an upload request.
    const label=[direct,aria(block),transcript?heading(block):text].join(' ');
    if(qualify(label))return label;
  }
  return null
}
const candidates=[...document.querySelectorAll('input[type=file]')].map(input=>({input,label:destination(input)})).filter(c=>c.label);
if(candidates.length!==1)return 'skip';
const {input,label}=candidates[0];
const signature=JSON.stringify([documentKind,location.href,label,input.id,input.name,input.accept,input.form?.action]);
if(encoded===null){
  globalThis.__internshipUpload={input,signature};
  return 'ready'
}
if(previous?.input!==input||previous.signature!==signature||typeof encoded!=='string'||encoded.length>14000000)return 'skip';
let raw;
try{raw=atob(encoded)}catch{return 'skip'}
if(!raw.startsWith('%PDF-')||raw.length>10*1024*1024)return 'skip';
const transfer=new DataTransfer();
transfer.items.add(new File([Uint8Array.from(raw,ch=>ch.charCodeAt(0))],transcript?'Transcript.pdf':'Resume.pdf',{type:'application/pdf'}));
input.files=transfer.files;
if(input.files.length!==1||input.files[0].size!==raw.length)return 'skip';
input.dispatchEvent(new Event('input',{bubbles:true}));
input.dispatchEvent(new Event('change',{bubbles:true}));
return 'attached'
