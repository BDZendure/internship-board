const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
const url='https://example.wd5.myworkdayjobs.com/JobSite/job/Location/Engineering-Intern_1/apply/applyManually';
const scripts=process.env.IDENTITY_BUNDLE||'macos/';
const shared=!process.env.IDENTITY_BUNDLE&&fs.existsSync('macos/DisabilityIdentity.js')?fs.readFileSync('macos/DisabilityIdentity.js','utf8'):'';
const source=file=>shared+'\n'+fs.readFileSync(scripts+file+'.js','utf8');
const heading='<h3>Voluntary Self-Identification of Disability</h3><p>Form CC-305</p>';
const name='<label>Name *<input id="person" required></label>';
const date='<label>Today’s Date<input id="today" type="date"></label>';
const split='<div data-automation-id="formField-date"><label>Date *</label>'+
  ['Month','Day','Year'].map(part=>'<input type="tel" data-automation-id="dateSection'+part+'-input" aria-label="'+part+'">').join('')+'</div>';
const saved='Sample Middle Applicant';
function fixture(body,profile={personal:{firstName:'Sample',middleName:'Middle',lastName:'Applicant'},disabilityName:saved}){
  const dom=new JSDOM('<h1>Example Engineering Intern</h1><h2>Self Identify</h2><form>'+body+
    '<label>Employee ID<input id="employee"></label><label>Decline<input type="radio"></label>'+
    '<button data-automation-id="pageFooterNextButton">Save and Continue</button></form>',{url,runScripts:'outside-only'});
  const w=dom.window,d=w.document;
  w.HTMLElement.prototype.getClientRects=()=>[{}];
  Object.defineProperty(w.HTMLElement.prototype,'innerText',{get(){return this.textContent}});
  w.Date=class extends Date{
    constructor(){super(2027,0,7,23,59)}
    toISOString(){throw Error('The date must be local')}
  };
  const args={expectedOrigin:w.location.origin,expectedPath:w.location.pathname,expectedHref:url,company:'Example',
    role:'Engineering Intern',generalPortal:false,verified:true,workday:true,profile,termsSession:'claim',identitySession:'claim'};
  const call=(file,command={},extra={})=>{
    const params={...args,command,...extra};
    return w.Function(...Object.keys(params),source(file))(...Object.values(params))
  };
  const inputs=()=>[...d.querySelectorAll('input:not(#employee):not([type=radio])')].map(i=>i.value);
  let clicks=0;
  d.addEventListener('click',()=>clicks++);
  return {call,inputs,d,close(){
    assert.equal(clicks,0);
    assert.equal(d.querySelector('#employee').value,'');
    assert.equal(d.querySelector('[type=radio]').checked,false);
    w.close()
  }}
}
{
  const f=fixture(heading+name+date);
  assert.equal(f.call('WorkdayProfile'),2);
  assert.deepEqual(f.inputs(),[saved,'2027-01-07']);
  assert.equal(f.call('WorkdayProfile'),0);
  f.close()
}
{
  const f=fixture(heading+name+split);
  assert.equal(f.call('PortalStep',{}, {profile:null}),'profile');
  assert.equal(f.call('PortalStep'),'input');
  assert.deepEqual(f.inputs(),[saved,'01','07','2027']);
  f.close()
}
{
  const f=fixture(heading+name+'<label>Date<input placeholder="MM/DD/YYYY"></label>');
  const act={action:'fill_disability_identity',identityName:saved};
  assert.equal(f.call('PortalAgent',act).status,'input');
  assert.equal(f.call('PortalAgent',{action:'inspect'}).disabilityIdentity,true);
  assert.equal(f.call('PortalAgent',act,{identitySession:'other'}).status,'input');
  assert.equal(f.call('PortalAgent',{action:'inspect'}).disabilityIdentity,true);
  const result=f.call('PortalAgent',act);
  assert.equal(result.status,'ok');
  assert.deepEqual(f.inputs(),[saved,'01/07/2027']);
  assert(!JSON.stringify(result).includes(saved));
  assert(!f.call('PortalAgent',{action:'inspect'}).disabilityIdentity);
  f.close()
}
for(const body of [name+date, heading+name+'<label>Date of Birth<input type="date"></label>',
    heading+name+split.replace('>Date *<','>Date of Birth *<'),
    heading+name+date.replace('id="today"','id="dob"'),
    heading+name+date.replace('id="today"','aria-label="Date"').replace('Today’s Date','Employment start date'),
    heading+name+date.replace('id="today"','id="today" aria-describedby="note"')+'<span id="note">Electronic signature</span>',
    heading+name+date.replace('id="today"','id="today" form="unrelated"'),
    heading+'<section><h3>References</h3>'+name+date+'</section>',
    heading+name+date+date,heading+'<label>Electronic Signature<input></label>'+date,
    heading+name+date+'<p>By typing your name, you certify this information.</p>',
    heading+name+date+'<input type="password">',heading+name.replace('id="person"','id="signature"')+date]){
  const f=fixture(body);
  assert.equal(f.call('WorkdayProfile'),0);
  assert(!f.call('PortalAgent',{action:'inspect'}).disabilityIdentity);
  assert(f.inputs().every(v=>!v));
  f.close()
}
{
  const f=fixture(heading+name+split);
  f.d.querySelector('[aria-label="Month"]').value='11';
  f.call('WorkdayProfile');
  assert.deepEqual(f.inputs(),[saved,'11','','']);
  f.close()
}
{
  const f=fixture(heading+name+date);
  f.d.querySelector('form').action='https://elsewhere.example/';
  assert.equal(f.call('WorkdayProfile'),0);
  assert.deepEqual(f.inputs(),['','']);
  f.close()
}
{
  const f=fixture(heading+name+date,{personal:{firstName:'Sample',lastName:'Applicant'}});
  f.call('PortalStep');
  assert.deepEqual(f.inputs(),['','']);
  f.close()
}
{
  const f=fixture(heading+name+date);
  f.d.getElementById('today').value='2026-12-20';
  assert.equal(f.call('WorkdayProfile'),1);
  assert.deepEqual(f.inputs(),[saved,'2026-12-20']);
  f.close()
}
{
  const f=fixture(heading+name+date);
  f.call('PortalAgent',{action:'inspect'});
  const person=f.d.getElementById('person');
  person.replaceWith(person.cloneNode());
  assert.equal(f.call('PortalAgent',{action:'fill_disability_identity',identityName:saved}).status,'input');
  assert.deepEqual(f.inputs(),['','']);
  f.close()
}
console.log('Voluntary disability name and date checks passed');
