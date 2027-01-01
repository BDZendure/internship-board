const assert=require('node:assert/strict'),{JSDOM}=require('jsdom');
const script=require('./portal-source.cjs')('PortalAgent');
const url='https://example.fa.ocs.oraclecloud.com/hcmUI/CandidateExperience/en/sites/Students/job/6606/apply';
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
for(const [caption,expected] of [['Resume.pdf 140 KB',true],['Resume.pdf (140 KB)',true],['Resume.pdf - Rejected',false],['Cover-Resume.pdf 140 KB',false]]){
  fixture(documents(card.replace('Resume.pdf',caption)),act=>{
    const result=act('inspect');
    assert.equal(result.fields.some(f=>f.type==='file'&&f.filled),expected,caption);
    assert(!JSON.stringify(result).includes(caption))
  })
}
fixture(documents(card.replace('<span>Resume.pdf</span>','<oj-file-name>Resume.pdf</oj-file-name>')),act=>{
  assert(act('inspect').fields.some(f=>f.type==='file'&&f.filled))
});
