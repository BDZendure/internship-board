// Only the local settings dialog and an explicitly enabled queue need these materials.
const starter=window.boardStarter||{};
delete window.boardStarter;
const libraryKey='internship-materials-'+feed.boardId;
const pdfLimit=10*1024*1024;
const answerLimit=1000000;
const wordCount=s=>s.trim()?s.trim().split(/\s+/u).length:0;
const countText=(n,s)=>n+' '+s+(n===1?'':'s');
function parseAnswers(text,source=''){
  let company=source.trim(),question='',lines=[],rows=[];
  function flush(){
    if(!question)return;
    const answer=lines.join('\n').trim().replace(/^(?:a|answer)\s*:\s*/i,'').trim();
    if(!answer)throw Error('Add an answer for “'+question.slice(0,60)+'”.');
    rows.push({source:company,question,answer});question='';lines=[]
  }
  for(const raw of text.replace(/\r\n?/g,'\n').split('\n')){
    const line=raw.trim();
    if(/^#\s+/.test(line)){flush();company=line.slice(1).trim();if(company==='General')company='';continue}
    const match=line.match(/^(?:#{2,6}\s+|q(?:uestion)?\s*:\s*)(.+)|^\d+[.)]\s+(.+\?)\s*$/i);
    if(match){
      flush();
      question=(match[1]||match[2]).replace(/^\d+[.)]\s+/,'').trim();
    }else if(question)lines.push(raw.trimEnd());
    else if(line)throw Error('Start each question with ### or Q: and put the answer on the next line.')
  }
  flush();
  if(!rows.length)throw Error('Paste at least one question and answer.');
  return rows
}
function answerText(rows){
  return rows.map(({source,question,answer})=>'# '+(source||'General')+'\n\n### '+question+'\n\n'+answer).join('\n\n')+'\n'
}
const startLibrary=()=>({revision:0,resume:null,answers:starter.initial?parseAnswers(starter.initial):[]});
function openLibrary(){
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open(libraryKey,1);
    req.onupgradeneeded=()=>req.result.createObjectStore('private');
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>resolve(req.result)
  })
}
// A transcript is private to Documents. It never enters résumé routing,
// automatic extraction, backups, the shared application profile or queue exports.
function libraryTransaction(change){return documentRecord('current',change)}
function transcriptTransaction(change){return documentRecord('transcript',change)}
async function documentRecord(key,change){
  const library=key==='current';
  const db=await openLibrary();
  try{
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('private',change?'readwrite':'readonly'),store=tx.objectStore('private');
      let result,problem;
      const req=store.get(key);
      req.onsuccess=()=>{
        try{
          const old=req.result||(library?startLibrary():{revision:0,file:null});
          if(library&&old.regions===undefined&&presetRegions)old.regions=presetRegions;
          if(!change){result=old;return}
          if(change.revision!==old.revision)throw Error('Documents changed in another tab. Reopen Documents to load the new version.');
          if(library&&answerText(change.answers).length>answerLimit)throw Error('Answer library is too large. Shorten your import.');
          result={...change,revision:old.revision+1};
          store.put(result,key)
        }catch(error){problem=error;tx.abort()}
      };
      tx.oncomplete=()=>{
        resolve(result);
        if(change&&mirror&&localQueue&&(library?sharingEnabled():share.transcript))syncProfileMirror()
      };
      tx.onabort=()=>reject(problem||Error('Could not save. Check available browser storage and try again.'))
    })
  }finally{db.close()}
}
async function browserAttachment(file){
  if(!/\.pdf$/i.test(file.name)||!file.size||file.size>pdfLimit)throw Error('Choose a nonempty PDF up to 10 MB.');
  const unavailable='Couldn’t copy this PDF. If it’s in iCloud, download it in Finder first, then choose a local copy.';
  const reader=new FileReader();
  let timer;
  try{
    const bytes=await new Promise((resolve,reject)=>{
      reader.onload=()=>resolve(new Uint8Array(reader.result));
      reader.onabort=reader.onerror=()=>reject(Error(unavailable));
      timer=setTimeout(()=>{
        reject(Error(unavailable));
        reader.abort()
      },20000);
      reader.readAsArrayBuffer(file)
    });
    if(bytes.length!==file.size)throw Error(unavailable);
    if(String.fromCharCode(...bytes.subarray(0,5))!=='%PDF-')throw Error('That file does not appear to be a PDF.');
    return {name:file.name,size:bytes.length,pdf:toBase64(bytes)}
  }finally{clearTimeout(timer)}
}
function toBase64(bytes){
  let data='';
  for(let i=0;i<bytes.length;i+=16384)data+=String.fromCharCode(...bytes.subarray(i,i+16384));
  return btoa(data)
}
function fromBase64(str){return Uint8Array.from(atob(str),x=>x.charCodeAt(0))}
function saveFile(blob,name){
  const a=item(null,'a');a.download=name;a.href=URL.createObjectURL(blob);
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),10000)
}
function protectMaterials(data,lib){
  if(needsResumeRoutes(lib,data.roles.map(r=>cardFor(r.job)))){
    const jobs=new Map(all().map(job=>[job.id,job]));
    const roles=data.roles.map(r=>{
      const job=r.listing||jobs.get(r.job);
      const {profileOverride,resumeOverride}=cardFor(r.job);
      return {task_id:r.task,profileOverride,resumeOverride,role:job?.role,location:job?.location}
    });
    const {routes,resumes}=regionalFiles(lib,roles);
    if(data.attach&&Object.values(resumes).some(pdf=>!pdf))throw Error('Add the missing PDF in Documents before attaching résumés.');
    if(!lib.answers.length&&!Object.values(resumes).some(Boolean))throw Error('Add a matching PDF or saved answers in Documents.');
    return protectSnapshot(data,{answers:lib.answers,routes,resumes})
  }
  return protectSnapshot(data,{answers:lib.answers,resume:lib.resume?.pdf||null})
}
async function protectSnapshot(data,snapshot){
  if(!starter.publicKey||!crypto.subtle)throw Error('Open the original board with the Application materials folder beside it.');
  const enc=new TextEncoder(),iv=crypto.getRandomValues(new Uint8Array(12));
  const pair=await crypto.subtle.importKey('spki',fromBase64(starter.publicKey),{name:'RSA-OAEP',hash:'SHA-256'},false,['wrapKey']);
  const aes=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt']);
  const wrapped=await crypto.subtle.wrapKey('raw',aes,pair,'RSA-OAEP');
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(JSON.stringify(data))},aes,enc.encode(JSON.stringify(snapshot)));
  return {key:toBase64(new Uint8Array(wrapped)),iv:toBase64(iv),body:toBase64(new Uint8Array(cipher))}
}
async function documents(selectedType='general'){
  const base=popup('Documents');modal.classList.add('preferences');
  const busy=item(base,'p','muted','Loading your materials…');
  let lib,transcript;
  try{[lib,transcript]=await Promise.all([libraryTransaction(),transcriptTransaction()])}catch{
    busy.textContent='Local storage is unavailable. Reopen the board with local data enabled.';return
  }
  if(!modal.open||!base.contains(busy))return;
  if(!resumeTypes(lib).some(t=>t.id===selectedType))selectedType='general';
  let query='',saving=false,scroll=0,active='resumes';
  function reset(title){
    canLeave=null;base.replaceChildren();modal.scrollTop=0;$('modalTitle').textContent=title
  }
  function errorLine(container=base){
    const message=item(container,'div','prefError');message.setAttribute('role','alert');return message
  }
  async function commit(change,feedback,message,afterSave){
    if(saving)return;
    saving=true;
    const buttons=[...modal.querySelectorAll('button:not(:disabled)')];
    for(const b of buttons)b.disabled=true;
    const oldGuard=canLeave;canLeave=()=>false;
    try{
      if(Object.hasOwn(change,'transcript')){
        transcript=await transcriptTransaction({revision:transcript.revision,file:change.transcript})
      }else{
        lib=await libraryTransaction({...lib,...change});
        afterSave?.();
        const panel=document.querySelector('.ticket.chosen .jobProfile'),job=current();
        if(panel&&job)showJobProfile(panel,job)
      }
      home(message)
    }catch(e){canLeave=oldGuard;feedback.textContent=e.message}
    finally{saving=false;for(const b of buttons)b.disabled=false}
  }
  function field(title,value='',rows=0){
    const wrap=item(base,'label','prefField'),titleText=item(wrap,'strong','',title);
    const input=item(wrap,rows?'textarea':'input');input.value=value;
    if(rows)input.rows=rows;
    input.autocomplete='off';input.setAttribute('aria-label',title);
    return input
  }
  function home(message=''){
    reset('Documents');
    const nav=item(base,'div','settingsNav');
    nav.setAttribute('role','tablist');nav.setAttribute('aria-label','Documents');
    const sections=[['resumes','Résumés',renderResumes],['answers','Prompts & answers',renderAnswers]];
    const views=sections.map(([key,title,render],index)=>{
      const tab=button(nav,title,()=>select(key),null,'quiet');
      const panel=item(base,'section');
      tab.id=key+'Tab';panel.id=key+'Panel';
      tab.setAttribute('role','tab');tab.setAttribute('aria-controls',panel.id);
      panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby',tab.id);
      tab.onkeydown=e=>{
        const last=sections.length-1;
        const next={ArrowLeft:index?index-1:last,ArrowRight:index===last?0:index+1,Home:0,End:last}[e.key];
        if(next===undefined||e.altKey||e.metaKey||e.ctrlKey)return;
        e.preventDefault();e.stopPropagation();views[next].tab.click();views[next].tab.focus()
      };
      render(panel);
      return {key,tab,panel}
    });
    const end=item(base,'div','prefBottom');
    const info=item(end,'div');
    const notice=item(info,'div','prefNotice',message);notice.setAttribute('role','status');
    item(info,'div','muted',savedHere+'. Include in a queue only when you choose.');
    const exportBtn=button(end,'Export answers',()=>saveFile(new Blob([answerText(lib.answers)],{type:'text/markdown;charset=utf-8'}),'My answers.md'),'download','quiet');
    exportBtn.disabled=!lib.answers.length
    function select(key){
      if(active!==key)notice.textContent='';
      active=key;
      for(const view of views){
        const selected=view.key===active;
        view.tab.setAttribute('aria-selected',String(selected));
        view.tab.tabIndex=selected?0:-1;
        view.panel.hidden=!selected
      }
      exportBtn.hidden=active!=='answers'
    }
    select(active)
  }
  function editResumeType(type){
    reset(type?'Edit résumé type':'Add résumé type');
    item(base,'p','muted','Each type has its own PDF for every location. General SWE covers all other roles.');
    const name=field('Type name',type?.name);
    name.id='resumeTypeName';name.placeholder='e.g. AI / ML, Backend or Quant';name.maxLength=40;
    const words=field('Job title keywords',type?.keywords.join(', '),3);
    words.id='resumeKeywords';words.placeholder='e.g. backend, back end, distributed systems';words.maxLength=600;
    item(base,'p','muted','Separate words or phrases with commas. The longest matching phrase wins. Leave blank to choose this type manually in Queue.');
    if(!type)button(base,'Use AI / ML preset',()=>{
      name.value='AI / ML';words.value=aiKeywords;name.focus()
    },'bolt','quiet').id='aiPreset';
    const initial=[name.value,words.value];
    canLeave=()=>name.value===initial[0]&&words.value===initial[1]||confirm('Discard unsaved résumé type changes?');
    const err=errorLine(),bar=item(base,'div','buttons prefActions');
    if(type)button(bar,'Remove type',()=>{
      if(!confirm('Remove '+type.name+' and its PDFs? Roles using this type will return to automatic matching.'))return;
      commit({resumeTypes:lib.resumeTypes.filter(t=>t.id!==type.id)},err,'Résumé type removed.',()=>{
        selectedType='general';
        for(const card of [...Object.values(state.cards),...undoStack.map(entry=>entry.prior)]){
          if(card.resumeOverride===type.id)delete card.resumeOverride
        }
        persist()
      })
    },null,'quiet removeAnswer').id='removeResumeType';
    button(bar,'Cancel',()=>{if(canLeave())home()},null,'pushEnd');
    button(bar,'Save type',()=>{
      const label=name.value.trim(),keywords=words.value.split(/[,\n]/).map(word=>word.trim()).filter(Boolean);
      if(!label){err.textContent='Choose a type name.';return}
      if(resumeTypes(lib).some(t=>t.id!==type?.id&&t.name.toLowerCase()===label.toLowerCase())){
        err.textContent='This type name is already in use.';return
      }
      if(keywords.some(k=>!titleWords(k))){err.textContent='Use a word or phrase for each keyword.';return}
      const entry={id:type?.id||startTaskId(),name:label,keywords,files:type?.files||{}};
      const types=type?lib.resumeTypes.map(t=>t.id===type.id?entry:t):[...(lib.resumeTypes||[]),entry];
      commit({resumeTypes:types},err,'Résumé type saved.',()=>{selectedType=entry.id})
    },'check','primary').id='saveResumeType';
    name.focus()
  }
  function renderResumes(panel){
    const types=resumeTypes(lib),selected=types.find(t=>t.id===selectedType);
    const header=item(panel,'div','prefHeading');
    item(header,'h3','','Résumé type');
    button(header,'Add type',()=>editResumeType(),'plus','solid addResumeType').id='addResumeType';
    const tabs=item(panel,'div','typeTabs');
    tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Résumé type');
    for(const type of types){
      const keys=lib.regions?regionKeys:['fallback'];
      const count=keys.filter(k=>resumeAt(lib,k,type.id)).length;
      const tab=button(tabs,type.name,()=>{
        if(selectedType===type.id)return;
        selectedType=type.id;home();
        $('resumesPanel').querySelector('.typeTabs [aria-pressed=true]').focus({preventScroll:true})
      });
      tab.setAttribute('aria-pressed',String(type.id===selectedType));
      item(tab,'span','typeCount',count+'/'+keys.length)
    }
    if(selected.keywords){
      const summary=item(panel,'div','typeSummary');
      const description=selected.keywords.length?'Matches job titles with '+selected.keywords.join(', '):'Choose this type manually in Queue.';
      const sample=selected.keywords.slice(0,3).join(', ');
      const text=item(summary,'span','muted',selected.keywords.length>3?
        'Job title matches · '+sample+' and '+(selected.keywords.length-3)+' more':description);
      text.title=description;
      button(summary,'Edit type',()=>editResumeType(selected),'edit','quiet').id='editResumeType'
    }

    const row=item(panel,'div','prefHeading');item(row,'h3','',lib.regions?'Location profiles':'Résumé PDF');
    button(row,'Autofill profile',openProfile,'person','quiet documentProfile');
    button(row,lib.regions?'Edit locations':'Link locations',()=>editRegions(base,lib,reset,commit,errorLine),'pin','quiet').id='editLocations';
    if(lib.regions){
      const {primary,fallback}=lib.regions;
      item(panel,'p','muted routeNote','Use '+primary.city+' for '+states[primary.state]+' jobs unless '+states[fallback.state]+' is also listed. Use '+fallback.city+' everywhere else.');
      const box=item(panel,'div','regionList');
      for(const key of regionKeys){
        const row=item(box,'section','regionEntry');
        const header=item(row,'div','routeHead');
        item(header,'strong','',cityLabel(lib.regions[key]));
        item(header,'span','muted',key==='primary'?states[primary.state]+' jobs':'Default');
        pdfBox(row,key)
      }
      button(panel,'Edit linked addresses',()=>openProfile('addresses'),'person','quiet editAddresses').id='editAddresses'
    }else pdfBox(panel,'fallback');
    const school=item(panel,'section','transcriptEntry');
    item(school,'h3','','Transcript');
    item(school,'p','muted routeNote','One PDF for every résumé type and location. Kept locally and excluded from backups. '+
      (mirror?(share.transcript?'Browser attachment is enabled for queued applications.':'Enable browser attachment in Settings → Board → Transcript PDF.'):'Download it here to attach it when requested.'));
    pdfBox(school,'transcript');
    function pdfBox(container,key){
      const academic=key==='transcript',title=academic?'Transcript':'Résumé',noun=title.toLowerCase();
      const pdf=academic?transcript.file:resumeAt(lib,key,selectedType);
      const change=attachment=>{
        if(academic)return {transcript:attachment};
        if(selectedType==='general')return {[key==='primary'?'regionalResume':'resume']:attachment};
        return {resumeTypes:lib.resumeTypes.map(t=>t.id===selectedType?{...t,files:{...t.files,[key]:attachment}}:t)}
      };
      const file=item(container,'div','resumeBox');file.id=academic?'transcriptPDF':'resume-'+key;file.append(icon('document'));
      const desc=item(file,'div','fileDesc');
      item(desc,'strong','',pdf?pdf.name:'Drop your '+noun+' here');
      item(desc,'span','muted',pdf?Math.max(1,Math.round(pdf.size/1024))+' KB · '+savedHere:'PDF up to 10 MB');
      const fileInput=item(file,'input');fileInput.type='file';fileInput.accept='.pdf,application/pdf';fileInput.hidden=true;fileInput.setAttribute('aria-label',academic?'Transcript PDF':lib.regions?cityLabel(lib.regions[key])+' résumé':'Résumé PDF');
      if(!academic&&selectedType!=='general')fileInput.setAttribute('aria-label',selected.name+' · '+fileInput.getAttribute('aria-label'));
      if(pdf){
        button(file,'',()=>saveFile(new Blob([fromBase64(pdf.pdf)],{type:'application/pdf'}),pdf.name),'download','quiet','Download '+noun);
        button(file,'',()=>{if(confirm(academic?'Remove your saved transcript from Documents?':'Remove this résumé from Documents? Earlier queue downloads stay unchanged.'))commit(change(null),err,title+' removed.')},'x','quiet','Remove '+noun)
      }
      const caption=pdf?'Replace':'Choose PDF';
      const choose=button(file,caption,()=>{
        const picker=macApp&&window.webkit?.messageHandlers?.resumePicker;
        if(picker)return addFile(()=>picker.postMessage('choose'));
        fileInput.click()
      },null,'solid');
      const err=errorLine(container);
      async function addFile(read){
        if(choose.disabled||saving)return;
        err.textContent='';
        choose.disabled=true;choose.textContent='Copying…';
        try{
          const attachment=await read();
          if(!attachment||!base.contains(file)||!modal.open)return;
          choose.textContent='Saving…';
          await commit(change(attachment),err,title+' saved.')
        }catch(error){err.textContent=error?.message||String(error||'Could not copy the PDF. Try a local file.')}
        finally{fileInput.value='';choose.disabled=false;choose.textContent=caption}
      }
      fileInput.onchange=()=>{
        const selected=fileInput.files[0];
        if(selected)return addFile(()=>browserAttachment(selected))
      };
      file.ondragover=e=>{e.preventDefault();file.classList.add('over')};
      file.ondragleave=()=>file.classList.remove('over');
      file.ondrop=e=>{
        e.preventDefault();file.classList.remove('over');
        if(e.dataTransfer.files.length!==1){err.textContent='Drop one '+noun+' PDF at a time.';return}
        const dropped=e.dataTransfer.files[0];
        return addFile(()=>browserAttachment(dropped))
      };
    }
  }
  function renderAnswers(panel){
    const heading=item(panel,'div','prefHeading');
    item(heading,'h3','','Saved answers');item(heading,'span','prefNumber',String(lib.answers.length));
    button(heading,'Paste set',()=>importSet());
    button(heading,'Add answer',()=>edit(), 'plus','primary');
    const search=item(panel,'label','prefSearch');search.append(icon('search'));
    const input=item(search,'input');input.type='search';input.value=query;
    input.placeholder='Search questions, answers or companies';input.spellcheck=false;input.setAttribute('aria-label','Search saved answers');
    const list=item(panel,'div','answerList');
    function draw(){
      list.replaceChildren();
      const words=query.toLowerCase().trim().split(/\s+/);
      lib.answers.forEach((entry,i)=>{
        const text=[entry.source,entry.question,entry.answer].join(' ').toLowerCase();
        if(!words.every(w=>text.includes(w)))return;
        const row=button(list,'',()=>{scroll=list.scrollTop;edit(i)},null,'answerRow');
        const label=item(row,'span','answerTitle');
        item(label,'span','answerQuestion',entry.question);
        item(label,'small','muted',(entry.source||'General')+' · '+countText(wordCount(entry.answer),'word'));
        row.append(icon('edit'))
      });
      if(!list.childElementCount)item(list,'div','prefEmpty',lib.answers.length?'No matching answers.':'Add one response or paste a set of questions and answers.')
    }
    input.oninput=()=>{query=input.value;scroll=0;draw()};draw();list.scrollTop=scroll;
  }
  function edit(index){
    const entry=lib.answers[index]||{question:'',answer:'',source:''},existing=index!==undefined;
    reset(existing?'Edit answer':'Add answer');
    const source=field('Company (optional)',entry.source);source.placeholder='e.g. Meta';
    const question=field('Question',entry.question,3);question.placeholder='Paste the application question here.';
    const answer=field('Your answer',entry.answer,10);answer.placeholder='Use your own words. Keep examples and paragraph breaks.';
    const tally=item(base,'div','prefTally muted');
    function count(){tally.textContent=countText(wordCount(answer.value),'word')+' · '+countText([...answer.value].length,'character')}
    answer.oninput=count;count();
    canLeave=()=>[question.value,answer.value,source.value].every((v,i)=>v===[entry.question,entry.answer,entry.source][i])||confirm('Discard your unsaved edits?');
    const err=errorLine(),bar=item(base,'div','buttons prefActions');
    if(existing)button(bar,'Delete',()=>{
      if(confirm('Delete this saved answer from the local library?'))commit({answers:lib.answers.filter((_,i)=>i!==index)},err,'Answer deleted.')
    },null,'quiet removeAnswer');
    if(existing)button(bar,'Copy answer',async()=>{
      try{await navigator.clipboard.writeText(answer.value);tally.textContent='Answer copied.'}
      catch{answer.focus();answer.select();tally.textContent='Press ⌘C to copy the selection.'}
    },'copy','quiet');
    button(bar,'Cancel',()=>{if(canLeave())home()},null,'pushEnd');
    button(bar,'Save answer',()=>{
      const row={source:source.value.trim(),question:question.value.trim().replace(/\s*\n\s*/g,' '),answer:answer.value.trim()};
      if(!row.question||!row.answer){err.textContent='Enter a question and an answer.';return}
      if(lib.answers.some((v,i)=>i!==index&&identical(v,row))){err.textContent='You already saved this answer.';return}
      const answers=lib.answers.slice();
      if(existing)answers[index]=row;else{answers.unshift(row);query='';scroll=0}
      commit({answers},err,'Answer saved.')
    },null,'primary');
    if(!existing)question.focus()
  }
  function identical(a,b){
    return a.question.toLowerCase()===b.question.toLowerCase()&&a.answer===b.answer&&a.source.toLowerCase()===b.source.toLowerCase()
  }
  function importSet(){
    reset('Paste a set');
    item(base,'p','','Start each question with ### or Q: on its own line. Paste your full answer underneath. Numbered Markdown headings work too.');
    const source=field('Company (optional)');source.placeholder='e.g. Meta';
    const raw=field('Questions and answers','',10);raw.placeholder='### 1. What did you build?\n\nI built…\n\n### 2. How did you test it?\n\nI used…';
    const note=item(base,'div','prefTally muted');note.setAttribute('aria-live','polite');
    const err=errorLine();
    const bar=item(base,'div','buttons prefActions');
    canLeave=()=>!raw.value.trim()||confirm('Discard this unsaved set?');
    button(bar,'Cancel',()=>{if(canLeave())home()},null,'pushEnd');
    let unique=[];
    const save=button(bar,'Import answers',()=>{
      if(!unique.length)return;
      query='';scroll=0;commit({answers:unique.concat(lib.answers)},err,countText(unique.length,'answer')+' added.')
    },null,'primary');
    function check(){
      save.disabled=true;unique=[];err.textContent='';note.textContent='';
      if(!raw.value.trim())return;
      try{
        const rows=parseAnswers(raw.value,source.value);
        for(const row of rows)if(!unique.some(v=>identical(v,row))&&!lib.answers.some(v=>identical(v,row)))unique.push(row);
        note.textContent=countText(unique.length,'new answer')+' · '+(rows.length-unique.length)+' duplicates skipped';
        save.disabled=!unique.length
      }catch(e){err.textContent=e.message}
    }
    raw.oninput=source.oninput=check;check();raw.focus()
  }
  home()
}
$('documents').onclick=()=>documents();
