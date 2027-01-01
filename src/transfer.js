// The web page and macOS app have separate local stores. Copy them only on request.
function boardSnapshot(materials){
  const layout={order:order.map(a=>a.id),splits:preferred.slice()};
  const data={format:'internships-backup-v1',board:feed.boardId,state,layout};
  if(materials)data.materials={answers:materials.answers,resume:materials.resume};
  if(materials?.regions)Object.assign(data.materials,{regions:materials.regions,regionalResume:materials.regionalResume||null});
  if(materials?.resumeTypes?.length)data.materials.resumeTypes=materials.resumeTypes;
  return JSON.stringify(data)
}
function readSnapshot(raw){
  const d=JSON.parse(raw),s=d?.state;
  function requireValue(ok){if(!ok)throw Error('Choose an unmodified backup exported from this board.')}
  const record=x=>x&&typeof x==='object'&&!Array.isArray(x);
  const text=x=>typeof x==='string';
  const idOK=x=>text(x)&&/^[\w.-]+$/.test(x)&&!Object.hasOwn(Object.prototype,x);
  const roleOK=x=>record(x)&&text(x.company)&&text(x.role)&&text(x.url)&&cleanUrl(x.url)&&
    text(x.seen)&&/^\d{4}-\d{2}-\d{2}$/.test(x.seen)&&[0,1,2].includes(x.tier);
  requireValue(d?.format==='internships-backup-v1'&&d.board===feed.boardId&&record(s?.cards)&&Array.isArray(s.custom));
  const ids=new Set(feed.jobs.map(j=>j.id));
  for(const entry of s.custom){
    requireValue(roleOK(entry)&&idOK(entry.id)&&!ids.has(entry.id));ids.add(entry.id)
  }
  for(const [id,card] of Object.entries(s.cards)){
    requireValue(idOK(id)&&record(card)&&[undefined,0,1,2,3,QUEUE].includes(card.lane));
    if(card.edit)requireValue(roleOK(card.edit)&&!('id' in card.edit));
    if(card.profileOverride!=null)requireValue(regionKeys.includes(card.profileOverride));
    if(card.resumeOverride!=null)requireValue(text(card.resumeOverride)&&/^(general|[a-f0-9]{32})$/.test(card.resumeOverride));
    if(card.notes!=null)requireValue(text(card.notes));
    if(card.task)requireValue(/^[a-f0-9]{32}$/.test(card.task.id)&&Object.hasOwn(taskNames,card.task.state))
  }
  const layout=d.layout;
  requireValue(Array.isArray(layout?.order)&&layout.order.length===3&&areas.every(a=>layout.order.includes(a.id)));
  const splits=layout.splits;
  requireValue(Array.isArray(splits)&&splits.length===2&&splits.every(Number.isFinite)&&0<splits[0]&&splits[0]<splits[1]&&splits[1]<1);
  if(d.materials){
    const {answers}=d.materials;
    requireValue(Array.isArray(answers)&&answers.every(x=>record(x)&&[x.source,x.question,x.answer].every(text))&&answerText(answers).length<=answerLimit);
    if('regions' in d.materials){
      requireValue(validRegions(d.materials.regions));
      for(const key of regionKeys)requireValue(Object.keys(d.materials.regions[key]).every(k=>['city','state'].includes(k)))
    }else requireValue(!('regionalResume' in d.materials));
    const files=[d.materials.resume,d.materials.regionalResume??null];
    const types=d.materials.resumeTypes??[];
    requireValue(Array.isArray(types));
    const ids=new Set(),names=new Set([generalResume.name.toLowerCase()]);
    for(const t of types){
      requireValue(record(t)&&text(t.id)&&/^[a-f0-9]{32}$/.test(t.id)&&!ids.has(t.id));
      requireValue(text(t.name)&&t.name.trim()&&t.name.length<=40&&!names.has(t.name.trim().toLowerCase()));
      ids.add(t.id);names.add(t.name.trim().toLowerCase());
      requireValue(Array.isArray(t.keywords)&&t.keywords.every(k=>text(k)&&titleWords(k))&&t.keywords.join(',').length<=600);
      requireValue(record(t.files)&&Object.keys(t.files).every(k=>regionKeys.includes(k)));
      files.push(...Object.values(t.files))
    }
    for(const resume of files){
      if(resume===null)continue;
      requireValue(text(resume?.name)&&/\.pdf$/i.test(resume.name)&&!/[\\/]/.test(resume.name)&&text(resume.pdf)&&resume.size<=pdfLimit);
      const bytes=fromBase64(resume.pdf);
      requireValue(bytes.length===resume.size&&String.fromCharCode(...bytes.subarray(0,5))==='%PDF-')
    }
  }
  return d
}
async function restoreSnapshot(data,revision){
  const old=localStorage.getItem(key),oldLayout=localStorage.getItem(layoutKey);
  const restore=(k,v)=>v==null?localStorage.removeItem(k):localStorage.setItem(k,v);
  try{
    localStorage.setItem(layoutKey,JSON.stringify(data.layout));
    localStorage.setItem(key,JSON.stringify(data.state));
    if(data.materials)await libraryTransaction({...data.materials,revision})
  }catch(error){
    restore(key,old);restore(layoutKey,oldLayout);throw error
  }
}
function transferScreen(base,library,back){
  item(base,'p','','The Mac app and browser save decisions separately. Export here, then import the file under Settings → Board on the other board.');
  item(base,'p','section','Export a copy');
  item(base,'p','muted','Includes statuses, queue tracking, notes, custom roles and column layout. Keep the JSON file private. It is unencrypted.');
  const option=item(base,'label','autoCheck'),include=item(option,'input');include.type='checkbox';
  item(option,'span','',library.regions?'Include saved answers, linked cities and résumés':library.resumeTypes?.length?'Include saved answers and résumés':library.resume?'Include saved answers and résumé':'Include saved answers');
  button(base,'Export board',()=>{
    const snapshot=boardSnapshot(include.checked?library:null);
    const blob=new Blob([snapshot],{type:'application/json'});
    if(blob.size>128*1024*1024){err.textContent='This backup is too large. Use smaller PDFs or exclude Documents.';return}
    saveFile(blob,'Internship board '+timestamp()+'.json')
  },'download');
  item(base,'p','section','Import a copy');
  item(base,'p','muted','Choose a backup to review before replacing local data. Your daily listings stay current.');
  const file=item(base,'input');file.type='file';file.accept='.json,application/json';file.hidden=true;
  const choose=button(base,'Choose backup…',()=>file.click());
  const summary=item(base,'p');summary.setAttribute('role','status');
  const err=item(base,'div','prefError');err.setAttribute('role','alert');
  const actions=item(base,'div','buttons alignEnd');
  button(actions,'Back',back);
  const apply=button(actions,'Replace local data',async()=>{
    if(!backup||apply.disabled)return;
    apply.disabled=choose.disabled=true;canLeave=()=>false;
    try{await restoreSnapshot(backup,library.revision);location.reload()}
    catch(e){err.textContent=e.message;apply.disabled=choose.disabled=false;canLeave=null}
  },null,'primary');
  let backup=null;apply.hidden=true;
  file.onchange=async()=>{
    const picked=file.files[0];file.value='';if(!picked)return;
    backup=null;summary.textContent=err.textContent='';apply.hidden=true;choose.disabled=true;
    try{
      if(picked.size>128*1024*1024)throw Error('This file is too large for a board backup.');
      backup=readSnapshot(await picked.text());
      const cards=Object.values(backup.state.cards),lib=backup.materials;
      const counts=[QUEUE,2,1,3].map(n=>cards.filter(c=>c.lane===n).length+' '+(n===QUEUE?'queued':lanes[n].toLowerCase())).join(' · ');
      summary.textContent=counts+'. This replaces decisions, notes, custom roles and layout here.'+
          (lib?' Also replaces your answer library, résumé files and location settings with '+countText(lib.answers.length,'answer')+' and '+countText(resumeCount(lib),'résumé')+'.':' Your answers and résumé will stay as they are.');
      apply.hidden=false
    }catch(e){err.textContent=e instanceof SyntaxError?'Choose a board backup in JSON format.':e.message}
    finally{choose.disabled=false}
  }
}
