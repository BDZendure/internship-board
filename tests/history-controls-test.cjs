const assert=require('node:assert/strict'),{JSDOM}=require('jsdom');
const script=require('./portal-source.cjs')('PortalAgent');
const url='https://example.fa.ocs.oraclecloud.com/hcmUI/CandidateExperience/en/sites/Students/job/6606/apply';
const education='<section><h2>Education</h2><p>Please provide details about your education.</p>'+
  '<button type="button" id="school">ADD EDUCATION</button></section>';
const experience='<section><h2>Experience</h2><button type="button" id="work">Add Experience</button></section>';
const shell=html=>'<form><label>Source<input aria-invalid="true" required></label>'+html+
  '<button type=submit>SUBMIT</button></form>';
function fixture(html,fn){
  const w=new JSDOM('<h1>Internship</h1>'+html,{url,runScripts:'outside-only'}).window;
  w.HTMLElement.prototype.getClientRects=function(){return this.closest('[hidden]')?[]:[1]};
  const d=w.document,clicks=[];
  const config={expectedOrigin:w.location.origin,expectedPath:w.location.pathname,expectedHref:url,
    generalPortal:true,company:'Example',role:'Internship'};
  const run=w.Function(...Object.keys(config),'command',script);
  const act=(action,params={})=>run(...Object.values(config),{action,...params});
  d.addEventListener('click',e=>clicks.push(e.target.id));
  d.addEventListener('submit',()=>assert.fail('should never submit the application'));
  try{fn(act,clicks,d)}finally{w.close()}
}
fixture(shell(education+experience),(act,clicks,d)=>{
  const a=act('inspect');
  assert.equal(a.submitVisible,true);
  assert.equal(a.advance,undefined);
  assert.deepEqual(Array.from(a.controls||[],c=>c.kind).sort(),['add_education','add_experience']);
  const field=a.controls.find(c=>c.kind==='add_education').id;
  assert.equal(act('interact',{field}).performed,'add_education');
  assert.equal(act('interact',{field}).status,'input');
  const work=act('inspect').controls.find(c=>c.kind==='add_experience').id;
  d.querySelector('#work').textContent='Submit';
  assert.equal(act('interact',{field:work}).status,'input');
  assert.deepEqual(clicks,['school']);
});
for(const html of [
  education.replace('type="button"','type="submit"'),education.replace('type="button"',''),
  education.replace('id="school"','aria-label="Submit"'),education.replace('id="school"','formaction="/end"'),
  education.replace('id="school"','disabled'),education.replace('id="school"','onclick="x()"'),
  education.replace('ADD EDUCATION','ADD EDUCATION AND APPLY'),education+education,
  education.replace('Education</h2>','Referrals</h2>'),'<dialog open>Privacy consent</dialog>'+education,
  '<button type="button">Add Education</button>',education.replace('id="school"','aria-describedby="note"')+'<p id=note>Submit the application</p>'
])fixture(shell(html),(act,clicks)=>{
  assert.equal(act('inspect').controls,undefined,html);
  assert.deepEqual(clicks,[]);
});
// Oracle removes the native file control after upload. An import picker, a
// cover letter, and an unexplained PDF link must never count as its receipt.
const importer='<input type="file" aria-label="Import your profile from resume">';
const card='<div><span>Resume.pdf</span><button type="button" aria-label="Remove file">Remove</button></div>';
for(const [caption,html,expected] of [
  ['Supporting Documents and URLs',card,true],
  ['Supporting Documents and URLs',card.replace('Resume.pdf','Cover.pdf'),false],
  ['Supporting Documents and URLs',card.replace('Resume.pdf','Resume.pdf upload failed'),false],
  ['Supporting Documents and URLs','<span>Resume.pdf</span>',false],
  ['Supporting Documents and URLs',card+card,false],
  ['Supporting Documents and URLs',card+'<input type=file required aria-label="Upload Resume">',false],
  ['Miscellaneous Documents',card,false]
])fixture(shell(importer+'<section><h2>'+caption+'</h2>'+html+'</section>'),act=>{
  const fields=act('inspect').fields;
  const receipt=fields.filter(f=>f.type==='file'&&f.filled);
  assert.equal(receipt.length,Number(expected),caption+html);
  if(expected){
    assert(!receipt[0].editable);
    assert(!JSON.stringify(fields).includes('Resume.pdf'))
  }
});
const documents=html=>'<section><h2>Supporting Documents and URLs</h2>'+html+'</section>';
for(const [name,html,expected] of [
  ['filename in title',documents(card.replace('<span>Resume.pdf','<span title="Resume.pdf">Res...')),true],
  ['filename in removal label',documents('<div><button aria-label="Remove Resume.pdf"></button></div>'),true],
  ['wrapped heading','<div><div><h2>Supporting Documents</h2></div><div>'+card+'</div></div>',true],
  ['sibling upload in a shared wrapper','<div><div><h2>Supporting Documents and URLs</h2></div><div>'+
    card.replace('Remove file','Remove resume')+'<div>Upload Cover Letter</div></div></div>',true],
  ['separate cover letter picker',documents(card+'<div><label>Cover letter<input type=file></label></div>'),true],
  ['outside supporting documents',documents('')+'<div>'+card+'</div>',false],
  ['unrelated URL action',documents(card.replace('Remove file','Remove URL')),false],
  ['wrong filename',documents(card.replace('Resume.pdf','Old Resume.pdf')),false],
  ['other document removal',documents('<div><span>Resume.pdf</span>'+card.replace('Resume.pdf','Other.pdf')+'</div>'),false],
  ['hidden filename',documents(card.replace('<span>','<span hidden>')),false],
  ['cover letter wrapper',documents('<div>Cover letter'+card+'</div>'),false],
  ['import wrapper',documents('<div aria-label="Import from résumé">'+card+'</div>'),false],
  ['busy wrapper',documents('<div aria-busy="true">'+card+'</div>'),false],
  ['rejected wrapper',documents('<div>'+card+'<p role="alert">Upload rejected</p></div>'),false]
])fixture(shell(importer+html),act=>{
  const fields=act('inspect').fields;
  assert.equal(fields.filter(f=>f.type==='file'&&f.filled).length,Number(expected),name);
  assert(!JSON.stringify(fields).includes('Resume.pdf'))
});
fixture(shell(education.replace('id="school"','aria-labelledby="unexpected"')+'<span id="unexpected">Submit application</span>'),act=>{
  assert.equal(act('inspect').controls,undefined)
});
fixture(shell(experience),(act,clicks,d)=>{
  let submissions=0;
  const form=d.querySelector('form');
  form.addEventListener('submit',()=>{submissions++});
  d.querySelector('#work').onclick=()=>form.requestSubmit();
  const field=act('inspect').controls[0].id;
  assert.equal(act('interact',{field}).performed,'add_experience');
  assert.equal(submissions,0);
});
const schoolFields='<label>Degree<input required></label><label>Major<input required></label><label>School<input required></label>';
const blankEntry=education.replace('<button',schoolFields+'<button');
fixture(shell(blankEntry),act=>{
  const a=act('inspect');
  assert.equal(a.history?.[0].state,'editing');
  assert.equal(a.controls,undefined)
});
const entryForm='<section><h2>Education</h2><form>'+schoolFields+
  '<button type="button">Cancel</button><button id="add" type="submit">Add Education</button></form></section>';
fixture(entryForm+shell(''),act=>{
  const entry=act('inspect').history[0];
  assert.equal(entry.state,'editing');
  assert.equal(entry.localForm,true);
  assert.equal(entry.cancel,true);
  assert.equal(entry.fields,3);
  assert(!act('inspect').controls)
});
const editor=blankEntry.replace('type="button" id="school"', 'type="submit" id="school"')
  .replaceAll('input required','input required value="completed"').replace('<button type="submit"','<button type="button">Cancel</button><button type="submit"');
const application=html=>'<form>'+html+'<button type="submit" id="final">Submit</button></form>';
fixture(application(editor),(act,clicks,d)=>{
  const a=act('inspect');
  assert.equal(a.controls?.[0].stage,'entry');
  assert.equal(a.submitVisible,false);
  assert(!a.advance);
  let saved=0,submitted=0;
  d.querySelector('#school').addEventListener('click',()=>saved++);
  d.querySelector('form').addEventListener('submit',e=>{e.preventDefault();submitted++});
  const field=a.controls[0].id;
  assert.equal(act('interact',{field}).performed,'add_education');
  assert.deepEqual([saved,submitted],[1,0]);
  assert.deepEqual(clicks,['school'])
});
for(const html of [editor.replace('Cancel','Confirm'),editor.replace('School','Referral'),editor.replace('value="completed"','aria-invalid="true"'),editor.replace('id="school"','formaction="/submit"'),editor.replace('id="school"','aria-label="Submit"'),editor.replace('id="school"','id="submit"'),editor.replace('Cancel','Cancel and Submit'),editor.replace('required value="completed"','required'),editor.replace('Major','Signature')]){
  fixture(application(html),act=>assert.equal(act('inspect').controls,undefined,html))
}
fixture(editor,act=>assert.equal(act('inspect').controls,undefined));
for(const [caption,expected] of [['Resume.pdf 140 KB',true],['Resume.pdf (140 KB)',true],['Resume.pdf - Rejected',false],['Cover-Resume.pdf 140 KB',false]]){
  fixture(documents(card.replace('Resume.pdf',caption)),act=>{
    const result=act('inspect');
    assert.equal(result.fields.some(f=>f.type==='file'&&f.filled),expected,caption);
    assert(!JSON.stringify(result).includes(caption))
  })
}
fixture('<div role="alert">Select a month for the date acquired</div>',act=>{
  const a=act('inspect');assert.equal(a.errors,1);assert.equal(a.alerts[0].category,'date');
  assert(!JSON.stringify(a).includes('Select a month'))
});
fixture(documents(card.replace('<span>Resume.pdf</span>','<oj-file-name>Resume.pdf</oj-file-name>')),act=>{
  assert(act('inspect').fields.some(f=>f.type==='file'&&f.filled))
});
for(const [message,count] of [
 ['Experience added.',0],['The experience was successfully added.',0],['Education saved successfully',0],
 ['Experience was not added.',1],['Education added, but a field is missing.',1],['An error was added',1],['Changes saved. Verify your email.',1]
])fixture('<div role="alert">'+message+'</div>',act=>{
  assert.equal(act('inspect').errors,count,message)
});
for(const [msg,extra,count] of [['Saved','',0],['Not saved','',1],['Saved','class="error-message"',1],['Saved','id="message"',1]]){
  fixture('<input aria-describedby="message" aria-label="City"><div role="alert" '+extra+'>'+msg+'</div>',act=>{
    assert.equal(act('inspect').errors,count,msg+extra)
  })
}
// Work entries can be added in sequence. A changed date or newly blank title
// invalidates the inspected action and neither action can submit the form.
const employer=editor.replaceAll('Education','Experience').replace('ADD EDUCATION','ADD EXPERIENCE')
  .replace('Degree','Employer Name').replace('Major','Job Title').replace('School','Start Date Month')
  .replace('id="school"','id="employer"');
fixture(application(employer),(act,clicks,d)=>{
  const add=act('inspect').controls.find(c=>c.kind==='add_experience');
  assert.equal(add.stage,'entry');
  d.querySelector('input').value='Different';
  assert.equal(act('interact',{field:add.id}).status,'input');
  assert.deepEqual(clicks,[]);
  const field=act('inspect').controls[0].id;
  assert.equal(act('interact',{field}).performed,'add_experience');
  assert.deepEqual(clicks,['employer']);
  assert.equal(act('interact',{field}).status,'input')
});
fixture(application(editor.replace('type="submit"','type="submit" form="other"'))+'<form id="other"></form>',act=>{
  assert(!act('inspect').controls)
});
fixture(application(editor.replace('id="school"','id="school" aria-description="Submit application"')),act=>{
  assert(!act('inspect').controls)
});
console.log('PASS application history, scoped local saves, Oracle receipts and alert classification.');
