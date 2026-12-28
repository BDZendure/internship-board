const assert=require('node:assert/strict'),fs=require('node:fs'),{JSDOM}=require('jsdom');
const script=fs.readFileSync('macos/PortalAgent.js','utf8');
const url='https://myhrhome.wd1.myworkdayjobs.com/en-US/OneMainCareers/job/Baltimore%2C-MD/Technology-Intern_R0001-10001/apply/applyManually';
async function scenario(issue){
  const {window:w}=new JSDOM(`
    <h2>Technology Intern</h2>
    <h3>Review</h3>
    <h3>My Information</h3>
    <h3>My Experience</h3>
    <section><h4>Resume/CV</h4>
      <div>Resume.pdf</div>
      <span>Resume.pdf: Successfully Uploaded!</span>
    </section>
    <h3>Application Questions</h3>
    <h3>Voluntary Disclosures</h3>
    <button type="submit">Submit</button>`,{url,runScripts:'outside-only'});
  try{
    const d=w.document;
    w.HTMLElement.prototype.getClientRects=()=>[1];
    if(issue==='missing')d.querySelector('section').replaceChildren(d.querySelector('h4'));
    if(issue==='adjacent')d.querySelector('section').innerHTML='<h4>Resume/CV</h4><span>Resume.pdf</span><span>125.50 KB</span><span>Successfully Uploaded!</span>';
    if(issue==='title')d.querySelector('section').innerHTML='<h4>Resume/CV</h4><span title="Resume.pdf: Successfully Uploaded!">Resume.pdf</span>';
    if(['size','failed','empty','busy'].includes(issue)){
      const status={size:'',failed:'Upload failed',busy:'Uploading',empty:''}[issue];
      d.querySelector('section').innerHTML='<h4>Resume/CV</h4><div>Resume.pdf</div><span>'+(issue==='empty'?'0.00':'125.50')+' KB</span><span>'+status+'</span>';
    }
    if(issue==='elsewhere'){
      d.querySelector('section').replaceChildren(d.querySelector('h4'));
      d.body.insertAdjacentHTML('beforeend','<div>Other.pdf: Successfully Uploaded!</div>');
    }
    if(issue==='pending')d.querySelector('span').textContent='Uploading';
    if(issue==='editable')d.body.insertAdjacentHTML('beforeend','<div contenteditable="true">Required</div>');
    if(issue==='noReview')d.querySelector('h3').remove();
    if(issue==='disabled')d.querySelector('button').disabled=true;
    const args={expectedOrigin:w.location.origin,expectedPath:w.location.pathname,expectedHref:w.location.href,
      company:issue==='employer'?'Other Company':'OneMain Financial',role:'Technology Intern',
      generalPortal:false,approvedPage:false,privacyEnabled:true};
    const run=w.Function(...Object.keys(args),'command',script);
    const invoke=cmd=>run(...Object.values(args),cmd);
    const events=[];
    for(const type of ['click','submit','input','change'])d.addEventListener(type,e=>{e.preventDefault();events.push(type)});
    const before=d.body.innerHTML;
    const result=invoke({action:'inspect'});
    assert(!JSON.stringify(result).includes('Resume.pdf'));
    assert.equal(result.advance,undefined);
    assert.equal(result.status,issue==='employer'?'outside':'ok');
    if(issue&&!['adjacent','title','size'].includes(issue)){
      assert.equal(result.fields?.length||0,0,issue);
    }else{
      assert.equal(result.submitVisible,true);
      assert.equal(result.errors,0);
      assert.equal(result.fields.length,1,'Read-only Workday review must report the uploaded résumé');
      const [resume]=result.fields;
      assert.equal(resume.type,'file');
      assert.match(resume.label,/^r[eé]sum[eé]$/i);
      assert.equal(resume.filled,true);
      assert.equal(resume.editable,false);
      assert(!resume.invalid);
      assert(resume.id);
      for(const command of [
        {action:'advance'},{action:'submit'},{action:'options',field:resume.id},
        {action:'fill',field:resume.id,value:'other.pdf'},{action:'acknowledge_privacy',field:resume.id}
      ])assert.equal((await invoke(command)).status,'input',command.action);
    }
    assert.deepEqual(events,[]);
    assert.equal(d.body.innerHTML,before);
  }finally{w.close()}
}
(async()=>{
  for(const issue of ['missing','noReview','disabled','employer','elsewhere','pending','editable','adjacent','title','empty','failed','busy','size',''])await scenario(issue);
  console.log('PASS Workday review reports a read-only uploaded résumé without a filename or actionable controls.');
})().catch(e=>{console.error(e);process.exitCode=1});
