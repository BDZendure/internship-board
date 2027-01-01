const assert=require('node:assert/strict'),fs=require('node:fs'),{JSDOM}=require('jsdom');
const code=fs.readFileSync('macos/Jobright.js','utf8');
const url='https://jobright.ai/jobs/info/abcdef0123456789';
const apply='https://vendor.example/careers/job/1234';
const link=(url,label='Apply now')=>'<a href="'+url+'">'+label+'</a>';
async function lookup(markup,expectedHref=url){
  const w=new JSDOM('<input name=email>'+markup,{url,runScripts:'outside-only'}).window;
  try{
    w.HTMLElement.prototype.getClientRects=()=>[1];
    Object.defineProperty(w.HTMLElement.prototype,'innerText',{get(){return this.textContent}});
    w.setTimeout=f=>f();
    let actions=0;
    for(const type of ['input','change','submit','click'])w.document.addEventListener(type,()=>actions++);
    const run=w.Function('expectedHref','return (async()=>{'+code+'})()');
    const result=await run(expectedHref);
    assert.equal(actions,0);
    assert.equal(w.document.querySelector('input').value,'');
    return result
  }finally{w.close()}
}
(async()=>{
  assert.equal(await lookup(link(apply)),apply);
  assert.equal(await lookup(link(apply)+link(apply,'Apply on company site')),apply);
  assert.equal(await lookup(link(apply),url+'2'),null);
  for(const markup of [link(apply)+link(apply+'2'),link(url),link(apply,'Quick Apply'),link('http://example.com/apply'),
    link(apply+'/submit'),link(apply,'Apply and submit'),'<form>'+link(apply)+'</form>',link(apply)+'<input type=password>',
    '<button>Apply now</button>',link(apply)+'<dialog open>Sign in</dialog>'])
    assert.equal(await lookup(markup),null,markup);
  console.log('PASS Jobright resolves only a single unambiguous external application URL without interacting with forms.')
})().catch(error=>{console.error(error);process.exitCode=1});
