const assert=require('node:assert/strict'),fs=require('node:fs'),{JSDOM}=require('jsdom');
const script=fs.readFileSync('macos/PortalAgent.js','utf8');
const meta='https://www.metacareers.com/jobs/123456789';
const lockheed='https://lockheedmartin.eightfold.ai/careers/job/123456789';
const lazard='https://example.fa.ocs.oraclecloud.com/hcmUI/CandidateExperience/en/sites/LazardStudentCareers/job/6606';
function exercise(url,html,fn){
  const {window:w}=new JSDOM('<h1>Software Engineer Intern</h1>'+html,{url,runScripts:'outside-only'});
  w.HTMLElement.prototype.getClientRects=()=>[1];
  const args={expectedOrigin:w.location.origin,expectedPath:w.location.pathname,expectedHref:url,
    company:'Example',role:'Software Engineer Intern',generalPortal:true};
  const run=w.Function(...Object.keys(args),'command',script);
  const act=(action,extra={})=>run(...Object.values(args),{action,...extra});
  let clicks=0;
  w.document.addEventListener('click',e=>{e.preventDefault();clicks++});
  try{fn(act,()=>clicks,w.document)}finally{w.close()}
}
const email='<label>Email Address<input type=email required value="test@example.org"></label>';
for(const [url,html,label] of [
  [meta,'<div role=button tabindex=0>Apply now</div>','Apply now'],
  [meta,'<span role=button aria-label="Apply for this position"></span>','Apply for this position'],
  [meta,'<a href="/jobs/apply/123456789">Apply</a>'.repeat(2),'Apply'],
  [lockheed,'<button type=button>Apply Now</button>','Apply Now'],
  [lazard,email+'<button type=button>Continue</button>','Continue'],
  [lazard,email+'<div role=button>Proceed</div>','Proceed']
]){
  exercise(url,html,(act,clicks)=>{
    const result=act('inspect');
    assert.equal(result.advance,label,html);
    assert(!JSON.stringify(result.navigation).includes('example.org'));
    assert.equal(act('advance').advanced,true);
    assert(!act('advance').advanced);
    assert.equal(clicks(),1);
  });
}
for(const [html,why] of [
  ['<div role=button aria-disabled=true>Apply now</div>','disabled'],
  ['<button type=submit>Continue</button>','submit_capable'],
  ['<form><button>Continue</button></form>','submit_capable'],
  ['<div role=button aria-label="Submit application">Apply</div>','final_action'],
  ['<button type=button>Submit Application</button><button type=button>Next</button>','final_action'],
  ['<button type=button>Proceed to payment</button>','unsupported_label'],
  ['<button type=button>Next</button>'.repeat(2),'ambiguous'],
  ['<a href="/one">Apply</a><a href="/two">Apply</a>','ambiguous'],
  ['<h2>Review your application</h2><button type=button>Continue</button>','review'],
  ['<p>By continuing you consent to a background check.</p><button type=button>Continue</button>','consent'],
  ['<input required aria-label="University"><button type=button>Continue</button>','incomplete'],
  ['<button type=button onclick="submit()">Continue</button>','unsafe_control'],
  ['<div role=button><input type=submit value="Apply"></div>','unsafe_control'],
  ['<button type=button>Unrelated option</button>','no_navigation'],
  ['<a href="/submit">Apply</a>','unsafe_destination']
]){
  exercise(meta,html,(act,clicks)=>{
    const result=act('inspect');
    assert(!result.advance,html);
    assert.equal(result.navigation.reason,why,html);
    assert(!act('advance').advanced);
    assert.equal(clicks(),0)
  });
}
exercise(meta,'<div role=button>Apply now</div>'.repeat(2),(act,clicks,d)=>{
  let result=act('inspect');
  assert.equal(result.advance,undefined);
  assert.equal(result.navigation.choices.length,2);
  assert(!act('advance').advanced);
  const target=act('inspect').navigation.choices[1];
  d.querySelectorAll('div')[1].textContent='Submit application';
  assert(!act('advance',{field:target.id}).advanced);
  d.querySelectorAll('div')[1].textContent='Apply now';
  result=act('inspect');
  assert(!act('advance',{field:'arbitrary'}).advanced);
  const choice=act('inspect').navigation.choices[1];
  let chosen=false;
  d.querySelectorAll('div')[1].addEventListener('click',()=>{chosen=true});
  assert(act('advance',{field:choice.id}).advanced);
  assert(chosen);
  assert(!act('advance',{field:choice.id}).advanced);
  assert.equal(clicks(),1);
});
exercise(meta,'<div role=button>Apply now</div>',(act,clicks,d)=>{
  assert(act('inspect').advance);
  d.querySelector('div').textContent='Submit application';
  assert(!act('advance').advanced);assert.equal(clicks(),0)
});
exercise(lazard,email+'<button type=button>Continue</button>',(act,clicks,d)=>{
  assert(act('inspect').advance);
  d.querySelector('input').getBoundingClientRect=()=>({top:12,left:8,bottom:40,right:300});
  const screenshot=act('snapshot');
  assert.equal(screenshot.status,'ok');
  assert.equal(screenshot.masks.length,1);
  assert(!JSON.stringify(screenshot).includes('example.org'));
  assert(!act('advance').advanced);
  d.body.insertAdjacentHTML('beforeend','<input type=password>');
  assert.notEqual(act('snapshot').status,'ok');
  assert.equal(clicks(),0);
});
for(const html of ['<iframe></iframe>','<input autocomplete="one-time-code">','<input name="password" type="text">',
                   '<p>Verify your email</p>','<input autocomplete="cc-number">','<div role="dialog">Authentication</div>']){
  exercise(meta,html,act=>assert.notEqual(act('snapshot').status,'ok',html));
}
console.log('PASS navigation diagnostics, custom controls, application handoff and private snapshot guards.');
