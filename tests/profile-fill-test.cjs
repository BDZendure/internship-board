const {JSDOM}=require('jsdom'), fs=require('node:fs'),assert=require('node:assert/strict');
const script=fs.readFileSync([__dirname+'/mac/WorkdayProfile.js',__dirname+'/../macos/WorkdayProfile.js',__dirname+'/../../macos/WorkdayProfile.js'].find(fs.existsSync),'utf8');
const url='https://example.wd5.myworkdayjobs.com/en-US/Jobs/job/City/Role_123/apply/applyManually';
const profile={personal:{firstName:'Sam',lastName:'Keep',phone:'(555) 555-5555',state:'NY',city:'Albany',postalCode:'12201'},experience:[{employer:'Employer A',title:'Engineer',start:'2025-03',end:'2026-06',description:'Testing'},{employer:'Employer B',title:'Peer mentor'}],education:[{school:'College',graduation:'2028-05',gpa:'3.5'}]};
function fixture(content,check){
 const dom=new JSDOM(content,{url,runScripts:'outside-only'}),w=dom.window;
 try{
  w.HTMLElement.prototype.getClientRects=function(){return this.hidden?[]:[{}]};
  const $=s=>w.document.querySelector(s);
  const run=w.Function('expectedOrigin','expectedPath','profile',script);
  let clicks=0;w.document.addEventListener('click',()=>clicks++);
  const apply=(path=new URL(url).pathname,origin=new URL(url).origin)=>run(origin,path,profile);
  assert.equal(apply('/changed'),0);assert.equal(apply(undefined,'https://another.example'),0);
  check($,apply);
  assert.equal(clicks,0)
 }finally{w.close()}
}
fixture(`<h2>My Information</h2><input data-automation-id="legalNameSection_firstName"><input data-automation-id="legalNameSection_lastName" value="Keep"><input aria-label="Phone Number" type="tel"><input aria-label="Gender"><input aria-label="State" role="combobox"><input type="checkbox"><button>Continue</button>`,($,apply)=>{
 assert.equal(apply(),2);assert.equal($('input').value,'Sam');assert.equal($('input[type=tel]').value,'5555555555');
 assert.equal($('input[value=Keep]').value,'Keep');assert.equal($('input[aria-label=Gender]').value,'');assert.equal($('input[role=combobox]').value,'');
 assert.equal(apply(),0)
});
fixture(`<h2>My Information</h2><input aria-label="City"><input aria-label="State"><input aria-label="Postal Code">`,($,apply)=>{
 assert.equal(apply(),3);assert.equal($('input[aria-label=City]').value,'Albany');assert.equal($('input[aria-label=State]').value,'NY')
});
fixture(`<h2>My Information</h2><input aria-label="City" value="Seattle"><input aria-label="State"><input aria-label="Postal Code">`,($,apply)=>{
 assert.equal(apply(),0);assert.equal($('input[aria-label=State]').value,'')
});
fixture(`<h2>My Experience</h2><section data-automation-id="workExperience-1"><input data-automation-id="company"><input data-automation-id="jobTitle"><textarea data-automation-id="description"></textarea><input type="month" aria-label="From"></section><section data-automation-id="workExperience-2"><input data-automation-id="company"><input data-automation-id="jobTitle"></section><div data-automation-id="education-1"><input aria-label="School or University"><input aria-label="To (Actual or Expected)" type="number"><input data-automation-id="gpa"></div><button>Submit</button>`,($,apply)=>{
 assert.equal(apply(),9);assert.equal($('textarea').value,'Testing');assert.equal($('input[type=month]').value,'2025-03');
 assert.equal($('input[type=number]').value,'2028');assert.equal($('div input').value,'College');assert.equal($('section:nth-of-type(2) input').value,'Employer B');assert.equal(apply(),0)
});
for (const content of ['<h2>My Information</h2><input aria-label="First Name" value="Different"><input aria-label="Last Name">','<h2>My Experience</h2><div data-automation-id="workExperience-1"><input data-automation-id="company" value="different"><input data-automation-id="jobTitle"></div>','<h2>Review</h2><input aria-label="First Name">','<h2>My Information</h2><input type="password"><input aria-label="First Name">','<h2>My Information</h2><input aria-label="First Name"><input aria-label="First Name">','<h2>Self Identify</h2><input data-automation-id="legalNameSection_firstName">']){
 fixture(content,($,apply)=>assert.equal(apply(),0))
}
console.log('PASS Workday profile fills only recognized empty fields, isolates roles, respects existing data, never clicks or submits.');
