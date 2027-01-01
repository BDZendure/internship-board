// Location and job title independently select a résumé. The address only follows location.
const presetRegions=null;
const states=Object.fromEntries('AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|DC District of Columbia|FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|WV West Virginia|WI Wisconsin|WY Wyoming'.split('|').map(s=>[s.slice(0,2),s.slice(3)]));
const regionKeys=['primary','fallback'];
const cityLabel=r=>r.city+', '+r.state;
function validRegions(pair){
  return regionKeys.every(k=>typeof pair?.[k]?.city==='string'&&pair[k].city.trim()&&pair[k].city.length<=80&&
    typeof pair[k].state==='string'&&Object.hasOwn(states,pair[k].state))&&pair.primary.state!==pair.fallback.state
}
// Some feeds only give a city. Match complete, unqualified place names so a
// posting like "Austin, MN" never counts as a Texas office.
const metroNames={
  TX:['austin','dallas','fort worth','houston','plano','irving','san antonio','round rock','richardson','frisco','dallas-fort worth'],
  CA:['los angeles','san francisco','san jose','san diego','santa monica','palo alto','sunnyvale','santa clara','menlo park','mountain view','irvine','san francisco bay area']
};
function routeKey(pair,location){
  if(!pair)return 'fallback';
  const text=String(location||'').replace(/\s+/g,' ').trim();
  const places=text.toLowerCase().split(/\s*(?:[;|/•]|\s+or\s+)\s*/).map(place=>place.replace(/,\s*(?:us|usa|united states)$/,''));
  const has=code=>Object.hasOwn(states,code)&&(
    places.some(place=>metroNames[code]?.includes(place))||
    new RegExp('\\b'+states[code]+'\\b','i').test(text)||
    new RegExp('(?:^|[^a-zA-Z])'+code+'(?![a-zA-Z])',['IN','OR','ME','OK','HI','ID','LA','MA','PA'].includes(code)?'':'i').test(text));
  return has(pair.primary.state)&&!has(pair.fallback.state)?'primary':'fallback'
}
function selectedRegion(pair,location,override){
  return pair&&regionKeys.includes(override)?override:routeKey(pair,location)
}
function jobRegion(lib,job){
  return selectedRegion(lib.regions,job.location,cardFor(job.id).profileOverride)
}
const generalResume={id:'general',name:'General SWE'};
const aiKeywords='AI, ML, machine learning, artificial intelligence, deep learning, LLM, LLMs, large language model, large language models, NLP, natural language processing, computer vision, generative AI, GenAI, agentic AI, MLOps, AI infrastructure, reinforcement learning';
const resumeTypes=lib=>[generalResume,...(lib.resumeTypes||[])];
const typeLabel=(lib,id)=>resumeTypes(lib).find(t=>t.id===id)?.name||'Missing type';
const titleWords=text=>String(text||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu,' ').trim();
function matchResumeType(lib,title){
  const words=' '+titleWords(title)+' ';
  let best=generalResume.id,length=0;
  for(const type of lib.resumeTypes||[]){
    for(const keyword of type.keywords){
      const phrase=titleWords(keyword);
      if(phrase.length>length&&words.includes(' '+phrase+' ')){
        best=type.id;length=phrase.length
      }
    }
  }
  return best
}
function resumeAt(lib,key,type='general'){
  if(type==='general')return key==='primary'?lib.regionalResume:lib.resume;
  return lib.resumeTypes?.find(t=>t.id===type)?.files[key]
}
function resumeCount(lib){
  return resumeTypes(lib).reduce((n,t)=>n+regionKeys.filter(k=>resumeAt(lib,k,t.id)).length,0)
}
function resumeRoute(lib,row){
  const region=selectedRegion(lib.regions,row.location,row.profileOverride);
  const type=row.resumeOverride||matchResumeType(lib,row.role);
  const slot=type==='general'?region:region+'-'+type;
  return {region,type,slot,pdf:resumeAt(lib,region,type)}
}
function jobRoute(lib,job){
  const {profileOverride,resumeOverride}=cardFor(job.id);
  return resumeRoute(lib,{location:job.location,role:job.role,profileOverride,resumeOverride})
}
function regionalAddress(data,region){
  const label=cityLabel(region),p=data.personal;
  const same=p.city?.trim().toLowerCase()===region.city.toLowerCase()&&
    [region.state,states[region.state].toUpperCase()].includes(p.state?.trim().toUpperCase());
  const source=data.addresses?.[label]||(same?p:{});
  return {city:region.city,state:region.state,country:'United States',street:source.street||'',unit:source.unit||'',postalCode:source.postalCode||''}
}
function routedPersonal(data,lib,job){
  if(!lib.regions)return data.personal;
  return {...data.personal,...regionalAddress(data,lib.regions[jobRegion(lib,job)])}
}
function routeCaption(lib,job){
  const {region,type,pdf}=jobRoute(lib,job);
  return [lib.regions&&cityLabel(lib.regions[region]),lib.resumeTypes?.length&&typeLabel(lib,type),
    pdf?.name||'Résumé needed'].filter(Boolean).join(' · ')
}
function needsResumeRoutes(lib,roles){
  return lib.regions||lib.resumeTypes?.length||roles.some(r=>r.resumeOverride&&r.resumeOverride!=='general')
}
function regionalFiles(lib,roles){
  const resumes={},routes={},labels={},regions=new Set();
  for(const row of roles){
    const {slot,pdf,region,type}=resumeRoute(lib,row);
    routes[row.task_id]=slot;
    resumes[slot]=pdf?.pdf||null;
    labels[slot]=typeLabel(lib,type);
    regions.add(region)
  }
  return {routes,resumes,labels,regions}
}
function portalJob(url){
  const matches=all().filter(j=>j.lane===QUEUE&&directLink(j)===url);
  if(!url||matches.length!==1)throw Error('Open this portal from one queued role.');
  return matches[0]
}
function profileSelector(container,job,lib){
  const pair=lib.regions,card=cardFor(job.id);
  function selector(id,title,automatic,choices,property){
    const label=item(container,'label','formLabel',title);
    const select=item(container,'select');
    select.id=id;select.dataset.profile='true';
    select.setAttribute('aria-label',title);
    label.htmlFor=id+'Button';
    select.add(new Option('Automatic · '+automatic,''));
    for(const [key,name] of choices)select.add(new Option(name,key));
    if(card[property])select.value=card[property];
    dropdown(select);
    select.addEventListener('change',()=>{
      if(select.value)card[property]=select.value;
      else delete card[property];
      describe();persist()
    })
  }
  if(pair)selector('applicationProfile','Application profile',cityLabel(pair[routeKey(pair,job.location)]),
    regionKeys.map(key=>[key,cityLabel(pair[key])]),'profileOverride');
  if(lib.resumeTypes?.length||card.resumeOverride){
    const types=resumeTypes(lib).map(t=>[t.id,t.name]);
    if(card.resumeOverride&&!types.some(([id])=>id===card.resumeOverride))types.push([card.resumeOverride,'Missing type']);
    selector('applicationResume','Résumé type',typeLabel(lib,matchResumeType(lib,job.role)),types,'resumeOverride')
  }
  const note=item(container,'div','profileFile');
  note.setAttribute('aria-live','polite');
  function describe(){
    const {pdf,type}=jobRoute(lib,job);
    note.replaceChildren(icon('document'));
    item(note,'span','',pdf?pdf.name:'Résumé needed');
    if(!pdf)button(note,'Documents',()=>documents(type),null,'quiet')
  }
  describe()
}
async function showJobProfile(container,job){
  try{
    const lib=await libraryTransaction();
    if(!container.isConnected)return;
    container.replaceChildren();
    if(lib.regions||lib.resumeTypes?.length||cardFor(job.id).resumeOverride)profileSelector(container,job,lib)
  }catch{if(container.isConnected)container.textContent='Documents unavailable'}
}
function editRegions(base,lib,reset,commit,errorLine){
  reset('Résumé locations');
  const pair=lib.regions;
  item(base,'p','muted','Choose the city to use for jobs in one state and a default for everywhere else. Each PDF stays in its current slot.');
  const inputs={};
  for(const key of regionKeys){
    const line=item(base,'div','routeFields');
    const city=item(line,'label','field'),state=item(line,'div','field');
    item(city,'span','formLabel',key==='primary'?'City for in-state roles':'Default city');
    item(state,'span','formLabel','State');
    const c=item(city,'input'),s=item(state,'select');
    c.maxLength=80;c.value=pair?.[key].city||'';c.id='route-city-'+key;
    s.id='route-state-'+key;s.setAttribute('aria-label',key==='primary'?'Matching state':'Default state');
    s.add(new Option('Choose state',''));
    for(const [abbr,name] of Object.entries(states))s.add(new Option(name,abbr));
    s.value=pair?.[key].state||'';s.dataset.profile='true';dropdown(s);
    inputs[key]={c,s}
  }
  item(base,'p','muted','If both states appear, the default city wins. Jobs without a listed location also use the default.');
  const err=errorLine(),bar=item(base,'div','buttons alignEnd');
  button(bar,'Cancel',documents,null,'quiet');
  button(bar,'Save locations',()=>{
    const regions=Object.fromEntries(regionKeys.map(k=>[k,{city:inputs[k].c.value.trim(),state:inputs[k].s.value}]));
    if(!validRegions(regions)){err.textContent='Enter both cities and choose two different states.';return}
    if(pair&&regionKeys.some(k=>resumeTypes(lib).some(t=>resumeAt(lib,k,t.id))&&cityLabel(pair[k])!==cityLabel(regions[k]))&&!confirm('Keep the current PDFs assigned to the new cities? Check every résumé type after saving.'))return;
    commit({regions},err,'Locations saved.')
  },'check','primary').id='saveLocations'
}
