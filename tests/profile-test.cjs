const {JSDOM}=require('jsdom'), fs=require('node:fs'),assert=require('node:assert/strict');
const {indexedDB}=require('fake-indexeddb');
const html=fs.readFileSync(__dirname+'/preview/Internships.html','utf8');
const wait=()=>new Promise(r=>setTimeout(r,12));
let copied='',outbox=[];
function board(){
 const w=new JSDOM(html,{url:'https://tracker.example',runScripts:'dangerously',beforeParse(w){
   w.structuredClone=structuredClone; w.indexedDB=indexedDB;w.internshipsMac=true;
   w.webkit={messageHandlers:{queueMirror:{postMessage:async s=>outbox.push(s)}}};
   w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
   w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'))};
   w.navigator.clipboard={writeText:async t=>copied=t};w.confirm=()=>true;
 }}).window;
 const el=s=>w.document.querySelector(s),click=s=>{assert(el(s),s);el(s).click()};
 const set=(s,v)=>{const f=el(s);assert(f,s);f.value=v;f.dispatchEvent(new w.Event(f.tagName==='SELECT'?'change':'input',{bubbles:true}))};
 return {w,el,click,set};
}
const resume=`CASEY TEST
Sample, NY | demo@example.org | (555) 555-5555
EDUCATION
Sample University, Sample, NY                   Expected May 2029
Bachelor of Science, Computer Science       GPA: 3.5/4.0
PROFESSIONAL EXPERIENCE
Demo Labs | Engineering Intern                June - August 2026
● Built a small system
  to handle updates.
● Added tests.
Test News, School | Developer                November 2025 - May 2026
• Maintained an app.
PROJECTS
Another Lab | Widget | Vue      January 2024 - Present`;
(async()=>{
 const b=board(),{el,click,set,w}=b;
 let second;
 try{
  const snapshot=w.boardSnapshot(null);
  click('#profile'); await wait();
  assert(el('#profile-firstName'));assert.equal(el('#profile-firstName').value,'');
  set('#profile-city','Keep me');click('#importProfile');
  set('#resumeText',resume); click('#previewResume'); click('#applyResume');
  assert.equal(el('#profile-city').value,'Keep me');
  assert.equal(el('#profile-firstName').value,'Casey');
  assert.equal(el('#profile-email').value,'demo@example.org');
  click('[data-copy="email"]');await wait();assert.equal(copied,'demo@example.org');
  click('#profile-employment');
  for(const name of ['authorization','sponsorship','gender','disability','race','veteran']){
    assert.equal(el('#profile-'+name).value,'');assert(el('#profile-'+name+'Button'));
  }
  assert(!el('#profile-raceDetail')&&!el('#profile-currentDisability'));
  const voluntary={race:'Southeast Asian',sexualOrientation:'Prefer not to answer',
    transgender:'No',activeMilitary:'Yes'};
  for(const [key,value] of Object.entries(voluntary)){
    const id='#profile-'+key;
    assert(el(id+'Button'),'Missing profile dropdown '+key);
    assert.equal(el(id).value,'');
    assert([...el(id).options].some(o=>o.value==='Prefer not to answer'));
    set(id,value);
  }
  const options=[...el('#profile-race').options].map(o=>o.value);
  assert.deepEqual(options.slice(options.indexOf('Asian'),options.indexOf('Asian')+4),
    ['Asian','East Asian','South Asian','Southeast Asian']);
  for(const key of ['gender','disability','veteran'])assert.equal(el('#profile-'+key).value,'');
  set('#profile-disability','Yes, now or in the past');
  set('#profile-veteran','Not a protected veteran');
  set('#profile-authorization','Yes');set('#profile-gender','Prefer not to answer');
  click('#profile-experience');
  assert.equal(el('#profile-experience-0-employer').value,'Demo Labs');
  assert.equal(el('#profile-experience-0-start').value,'2026-06');
  assert.equal(el('#profile-experience-0-end').value,'2026-08');
  assert.match(el('#profile-experience-0-description').value,/system to handle updates/);
  assert.equal(el('#profile-experience-1-start').value,'2025-11');
  assert.equal(el('#profile-experience-1-end').value,'2026-05');
  assert(!el('#profile-experience-2-employer'));
  click('#add-experience');set('#profile-experience-2-employer','Extra Company');
  set('#profile-experience-2-start','2025-11');set('#profile-experience-2-end','2025-02');
  click('#saveProfile');await wait();assert.match(el('#profileFeedback').textContent,/before|earlier/);
  click('#remove-experience-2');
  click('#profile-education');
  assert.equal(el('#profile-education-0-school').value,'Sample University');
  assert.equal(el('#profile-education-0-graduation').value,'2029-05');
  assert.equal(el('#profile-education-0-major').value,'Computer Science');
  assert.equal(el('#profile-education-0-gpa').value,'3.5');
  click('#saveProfile');await wait();assert(el('#saveProfile').disabled);
  click('#close');click('#profile');await wait();
  assert.equal(el('#profile-city').value,'Keep me');
  click('#profile-employment');assert.equal(el('#profile-authorization').value,'Yes');
  for(const [key,value] of Object.entries(voluntary))assert.equal(el('#profile-'+key).value,value);
  assert.equal(el('#profile-disability').value,'Yes, now or in the past');
  assert.equal(el('#profile-veteran').value,'Not a protected veteran');
  click('#importProfile');set('#resumeText',resume);click('#previewResume');click('#applyResume');
  click('#profile-experience');assert(!el('#profile-experience-2-employer'));
  const portal=await w.profileForWorkday();
  assert(!portal.employment&&!JSON.stringify(portal).includes('Prefer not to answer'));
  assert.equal(portal.experience[0].employer,'Demo Labs');
  assert.equal(portal.education[0].graduation,'2029-05');
  assert.equal(w.boardSnapshot(null),snapshot);
  assert(!JSON.stringify(await w.libraryTransaction()).includes('Demo Labs'));
  for(const t of [JSON.stringify(w.localStorage),JSON.stringify(outbox),w.boardSnapshot(null)]){
    assert(!t.includes('Demo Labs')&&!t.includes('Prefer not to answer')&&!t.includes('Keep me'));
    assert(!t.includes('Southeast Asian')&&!t.includes('activeMilitary'));
  }
  second=board();second.click('#profile');await wait();second.set('#profile-city','Old change');
  click('#profile-personal');set('#profile-city','New city');w.confirm=()=>false;click('#close');assert(el('#modal').open);
  w.confirm=()=>true;click('#saveProfile');await wait();second.click('#saveProfile');await wait();
  assert.match(second.el('#profileFeedback').textContent,/changed/i);
  click('#clearProfile');await wait();assert.equal(el('#profile-firstName').value,'');click('#close');
  click('#profile');await wait();assert.equal(el('#profile-city').value,'');
  click('#close');
  for(const [race,raceDetail,expected] of [
    ['Asian','East Asian','East Asian'],['','South Asian','South Asian'],
    ['Asian','Prefer not to answer','Asian'],['Prefer not to answer','South Asian','Prefer not to answer'],
    ['White','White or European','White'],['','White or European','White or European']
  ]){
    const {revision,data}=await w.profileRecord();
    data.employment={race,raceDetail,disability:'No, never',currentDisability:'No'};
    await w.profileRecord({revision,data});
    click('#profile');await wait();click('#profile-employment');
    assert.equal(el('#profile-race').value,expected);
    assert.equal(el('#profile-disability').value,'No, never');
    assert(el('#saveProfile').disabled);
    set('#profile-race',expected==='Asian'?'South Asian':'Asian');
    click('#saveProfile');await wait();click('#close');
    const saved=(await w.profileRecord()).data.employment;
    assert.equal(saved.race,expected==='Asian'?'South Asian':'Asian');
    assert(!('raceDetail' in saved||'currentDisability' in saved));
  }
  console.log('PASS local autofill profile, résumé extraction and deduplication, privacy, edit safety, stale windows and clearing.');
 }finally{w.close();second?.w.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
