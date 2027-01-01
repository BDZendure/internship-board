// The Mac app mirrors only Queue. Other browser stores never overwrite the Mac selection.
const mirror=macApp&&window.webkit?.messageHandlers?.queueMirror;
const mirrorKey='internship-mcp-'+feed.boardId;
let localQueue=false,lastMirror,retryMirror,mirrorWarning='';
if(mirror){
  try{localQueue=localStorage.getItem(mirrorKey)!=='off'}catch{}
}
// A few portals route entirely through a public job ID after the hash.
// Never copy arbitrary fragments, which can contain OAuth callback values.
function jobFragment(hash){
  if(!universalBrowser)return '';
  return hash.match(/^#!?\/?(?:jobs?|apply|postings?|positions?|requisitions?)\/(?:[0-9]{1,24}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\/?(?=\?|$)/i)?.[0]||''
}
function listingKey(raw){
  const [base,hash='']=cleanUrl(raw).split('#');
  return base+jobFragment('#'+hash)
}
// Mirror the Mac window's public DNS and HTTPS checks before sharing a
// posting. Reject ambiguous input before URL can normalize it.
function applicationURL(raw){
  if(universalBrowser&&(typeof raw!=='string'||!/^https:\/\/[^/?#]+/i.test(raw)||
     /^https:\/\/[^/?#]*@/i.test(raw)||/[\\\s\x00-\x1f\x7f]/.test(raw)))return null;
  const link=cleanUrl(raw);
  if(!link)return null;
  const url=new URL(link);
  if(universalBrowser){
    const dns=/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;
    if(url.port||link.length>8192||url.hostname.length>253||!dns.test(url.hostname)||
       /(^|\.)(localhost|local|internal|home\.arpa)$/.test(url.hostname))return null
  }
  return url
}
function publicLink(raw){
  const url=applicationURL(raw);
  if(!url)return '';
  // Drop tracking parameters and private query data. Keep public posting IDs.
  url.hash=jobFragment(url.hash);
  for(const k of [...url.searchParams.keys()]){
    if(url.origin==='https://careers.point72.com'&&url.pathname==='/CSJobDetail'&&k==='jobCode'&&
       url.searchParams.getAll(k).length===1&&/^CSS-\d+$/.test(url.searchParams.get(k)))continue;
    if(!/^(gh_jid|job_?id|job|req_?id|requisition_?id|id|posting_?id|vacancy_?id)$/i.test(k))url.searchParams.delete(k)
  }
  return url.href
}
const portalKey=job=>'workday-link-'+feed.boardId+'-'+job.id;
function directLink(j){
  try{return portalLink(localStorage.getItem(portalKey(j)))||portalLink(j.url)}
  catch{return portalLink(j.url)}
}
function queueData(){
  if(!localQueue)return '';
  const jobs=all(),prior=jobs.filter(j=>j.lane===2);
  const normal=s=>s.trim().toLowerCase().replace(/\s+/g,' ');
  const roles=sorted(jobs,QUEUE).map(j=>{
    const st=cardFor(j.id);
    if(!st.task&&!/^[a-f0-9]{32}$/.test(st.queueId))st.queueId=startTaskId();
    const direct=directLink(j),url=publicLink(j.url);
    const employer=prior.filter(p=>normal(j.company)===normal(p.company));
    const sameLink=prior.some(p=>(url&&publicLink(p.url)===url)||(direct&&direct===directLink(p)));
    const history={same_link:!!sameLink,same_title:employer.some(p=>normal(p.role)===normal(j.role)),employer_count:employer.length};
    return {history,profileOverride:st.profileOverride,resumeOverride:st.resumeOverride,application_url:publicLink(direct),task_id:st.task?.id||st.queueId,company:j.company,role:j.role,location:j.location||'',
      priority:tiers[j.tier]||'Maybe',url,status:st.task?.state||'draft',sequence:st.task?.sequence||0}
  });
  return JSON.stringify({version:1,board:feed.boardId,roles})
}

// Only Mac queue sync can publish the explicitly selected, saved profile sections.
const sharingKey='profile-mcp-'+feed.boardId;
let share={profile:false,employment:false,demographics:false},mirrorGeneration=0;
if(mirror&&localQueue)try{
  const saved=JSON.parse(localStorage.getItem(sharingKey));
  if(saved)share={profile:saved.profile===true,employment:saved.profile===true&&saved.employment===true,
    demographics:saved.profile===true&&saved.demographics===true,answers:saved.answers===true,resume:saved.resume===true,
    transcript:saved.transcript===true}
}catch{}
const sharingEnabled=()=>share.profile||share.answers||share.resume;
function publishSettings(next){
  try{localStorage.setItem(sharingKey,JSON.stringify(next))}
  catch{flash('Could not save the sharing settings.');return false}
  share=next;
  syncProfileMirror();
  return true
}
function syncProfileMirror(){
  if(!mirror)return;
  lastMirror=undefined;persist()
}
async function sharedDetails(snapshot){
  const {data,revision}=share.profile?await profileRecord():{data:emptyProfile(),revision:0};
  const docs=sharingEnabled()?await libraryTransaction():null;
  const nonempty=entry=>Object.values(entry).some(v=>typeof v==='string'&&v.trim());
  const hasProfile=share.profile&&(!!docs?.regions||nonempty(data.personal)||nonempty(data.employment)||data.experience.some(nonempty)||data.education.some(nonempty));
  const pick=(row,keys)=>Object.fromEntries(keys.split(' ').filter(k=>typeof row[k]==='string'&&row[k].trim()||
    k==='current'&&typeof row[k]==='boolean').map(k=>[k,row[k]]));
  const details=hasProfile?{
    personal:pick(data.personal,'firstName lastName middleName preferredName email phone phoneType country street unit city state postalCode linkedin github website'),
    experience:data.experience.filter(nonempty).map(r=>pick(r,'employer title location start end current description')),
    education:data.education.filter(nonempty).map(r=>pick(r,'school degree major start graduation gpa scale location'))
  }:{};
  if(hasProfile&&share.employment)details.employment=pick(data.employment,'authorization sponsorship sponsorshipNow sponsorshipFuture');
  if(hasProfile&&share.demographics)details.demographics=pick(data.employment,'gender pronouns race hispanic sexualOrientation transgender disability veteran activeMilitary identity');
  const envelope={version:2,files:true,purpose:'autofill',board:snapshot.board,
    task_ids:snapshot.roles.map(r=>r.task_id),sections:Object.keys(details),revision,synced_at:new Date().toISOString()};
  if(share.answers&&docs?.answers?.length){
    details.answers=docs.answers.map(r=>pick(r,'question answer source'));envelope.answers=true
  }
  if((share.profile&&docs?.regions)||(share.resume&&needsResumeRoutes(docs,snapshot.roles))){
    const {routes,resumes,regions,labels}=regionalFiles(docs,snapshot.roles);
    details.routes=routes;
    if(share.resume){
      details.resumes=resumes;
      if(docs.resumeTypes?.length){details.resumeTypes=labels;envelope.typed_resumes=true}
      envelope.resume_tasks=Object.keys(routes).filter(id=>!!resumes[routes[id]]);
      envelope.resume=envelope.resume_tasks.length>0
    }
    if(share.profile&&docs.regions){
      envelope.linked_profiles=true;
      details.addresses=Object.fromEntries([...regions].map(k=>[k,regionalAddress(data,docs.regions[k])]));
      for(const field of ['street','unit','postalCode','city','state','country'])delete details.personal[field]
    }
  }else if(share.resume&&docs?.resume?.pdf){details.resume=docs.resume.pdf;envelope.resume=true}
  if(!Object.keys(details).length)return null;
  const materials=await protectSnapshot(envelope,details);
  return {...envelope,materials}
}
function syncMirror(payload){
  if(!mirror||lastMirror===payload)return;
  clearTimeout(retryMirror);
  lastMirror=payload;
  const current=++mirrorGeneration,warning=$('warning');
  const status=text=>{if($('mcpSync'))$('mcpSync').textContent=text};
  const sharing=sharingEnabled()||share.transcript;
  if(localQueue&&sharing)status('Updating shared details…');
  // Revoke stale data immediately, including while encryption is pending.
  let writing=true;
  mirror.postMessage(payload).then(async()=>{
    if(current!==mirrorGeneration||!window.document)return;
    const snapshot=payload&&JSON.parse(payload);
    if(snapshot?.roles?.length&&sharing){
      writing=false;
      // Only the native browser retrieves the PDF, directly from Documents at upload time.
      const [details,transcript]=await Promise.all([
        sharingEnabled()?sharedDetails(snapshot):null,
        share.transcript?transcriptTransaction():null
      ]);
      if(current!==mirrorGeneration||!window.document)return;
      if(details||transcript?.file?.pdf){
        writing=true;
        if(details)snapshot.details=details;
        if(transcript?.file?.pdf)snapshot.transcript_available=true;
        await mirror.postMessage(JSON.stringify(snapshot));
        if(current!==mirrorGeneration||!window.document)return;
        status('Details synced for queued roles.')
      }else status('No saved details available for the selected options.')
    }else if(sharing&&localQueue)status('Waiting for a queued role.');
    else status('');
    if(mirrorWarning&&warning.textContent===mirrorWarning)warning.hidden=true;
    mirrorWarning=''
  }).catch(()=>{
    if(current!==mirrorGeneration||!window.document)return;
    lastMirror=undefined;
    const message=writing?'Local queue sync failed. MCP may still see the previous selection. Retrying…':
      'Could not share the profile. Check the Application materials folder and refresh the board.';
    if(warning.hidden||warning.textContent===mirrorWarning){
      mirrorWarning=message;warning.textContent=message;warning.hidden=false
    }
    status(message);
    if(writing)retryMirror=setTimeout(()=>persist(),1500)
  })
}
function mirrorSettings(base){
  if(!mirror)return;
  function choice(parent,id,title,description,checked){
    const label=item(parent,'label','mode');
    const input=item(label,'input');input.type='checkbox';input.checked=checked;input.id=id;
    const caption=item(label,'span');
    item(caption,'strong','',title);item(caption,'span','muted',description);
    return input
  }
  const input=choice(base,'localQueue','Local queue (MCP)','Share queued postings and update progress. Turn off to remove the local queue file.',localQueue);
  const options=item(base,'div','mcpOptions');
  const basic=choice(options,'shareProfile','Share autofill profile','Let connected assistants fetch saved contact details, experience and education for queued roles. Excludes passwords, files, notes and essays.',share.profile);
  const optional=item(options,'div','mcpOptional');
  const eligibility=choice(optional,'shareEmployment','Work authorization & sponsorship','Available only when explicitly requested.',share.employment);
  const voluntary=choice(optional,'shareDemographics','Voluntary disclosures','Lets the assistant read saved demographic answers for queued roles. Set automatic use in Screening defaults.',share.demographics);
  const answers=choice(options,'shareAnswers','Saved answers','Search your answer library for a queued application.',share.answers);
  const files=item(options,'div','mcpOptional');
  const resume=choice(files,'shareResume','Résumé PDF','Use the PDF matched to each queued role and location. Attach résumé can upload it directly on supported forms.',share.resume);
  const transcript=choice(files,'shareTranscript','Transcript PDF','Let the Mac browser attach your saved transcript to queued applications. Assistants can see whether it’s available.',!!share.transcript);
  const sync=item(options,'div','muted');sync.id='mcpSync';sync.setAttribute('role','status');
  function paint(){
    input.checked=localQueue;options.hidden=!localQueue;optional.hidden=!share.profile;
    basic.checked=share.profile;eligibility.checked=share.employment;voluntary.checked=share.demographics;
    answers.checked=!!share.answers;resume.checked=!!share.resume;transcript.checked=!!share.transcript
  }
  paint();
  input.onchange=()=>{
    try{
      if(!input.checked)localStorage.setItem(sharingKey,'{}');
      localStorage.setItem(mirrorKey,input.checked?'on':'off')
    }catch{paint();flash('Could not save the queue preference.');return}
    localQueue=input.checked;
    if(!localQueue){
      share={profile:false,employment:false,demographics:false};
      for(const st of Object.values(state.cards))delete st.queueId
    }
    paint();refresh()
  };
  answers.onchange=resume.onchange=transcript.onchange=basic.onchange=eligibility.onchange=voluntary.onchange=()=>{
    publishSettings({profile:basic.checked,answers:answers.checked,resume:resume.checked,transcript:transcript.checked,
      employment:basic.checked&&eligibility.checked,demographics:basic.checked&&voluntary.checked});
    paint()
  }
}
