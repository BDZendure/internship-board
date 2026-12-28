const assert=require('node:assert/strict'),fs=require('node:fs'),{JSDOM}=require('jsdom');
const js=fs.readFileSync('macos/PortalAgent.js','utf8');
const path='/example/57d9ccc3-a611-4b92-b132-c62c85173598';
function page(body,form=false){
  const url='https://jobs.ashbyhq.com'+path+(form?'/application':'');
  const w=new JSDOM('<h1>Software Engineer Intern</h1>'+body,{url,runScripts:'outside-only'}).window;
  w.HTMLElement.prototype.getClientRects=function(){return this.hidden?[]:[1]};
  const d=w.document,actions=[];
  const args={expectedOrigin:w.location.origin,expectedPath:w.location.pathname,expectedHref:url,company:'Example',role:'Software Engineer Intern',generalPortal:false};
  const f=w.Function(...Object.keys(args),'command',js);
  d.addEventListener('click',e=>{actions.push(e.target.id);if(e.target.tagName!=='INPUT')e.preventDefault()});
  d.addEventListener('submit',()=>assert.fail('submission'));
  return {w,d,actions,run:(action,args2={})=>f(...Object.values(args),{action,...args2})}
}
const link='<a id="tab" href="'+path+'/application">Application</a>';
const radios='<div><label>Available for the internship? *</label><div><label><input type="radio" name="abc-001" id="yes">Yes</label><label><input type="radio" name="abc-001" id="no">No</label></div></div>';
(async()=>{
  const a=page(link+'<a href="'+path+'/application">Apply for this job</a>');
  assert.equal(a.run('inspect').advance,'Application');
  assert.equal(a.run('advance').advanced,true);
  assert(!a.run('advance').advanced);
  assert.deepEqual(a.actions,['tab']);
  a.w.close();
  for(const bad of [link.replace(path,'/example/1234'),link.replace(path,'https://other.test'+path),
    link.replace('/application','/application?submit=1'),link.replace('id="tab"','aria-label="Submit"'),link+'<button>Submit</button>']){
    const t=page(bad);
    assert(!t.run('inspect').advance);
    assert(!t.run('advance').advanced);
    assert.deepEqual(t.actions,[]);t.w.close()
  }
  const f=page('<form>'+radios+'<button type="submit">Submit application</button></form>',true);
  const field=f.run('inspect').fields[0];
  assert.equal(field.label,'Available for the internship? *');
  assert(field.required&&field.editable);
  assert.deepEqual(Array.from(field.options),['Yes','No']);
  assert.equal((await f.run('fill',{field:field.id,value:'Yes'})).status,'ok');
  assert(f.run('inspect').fields[0].filled);
  assert.deepEqual(f.actions,['yes']);
  f.w.close();
  for(const issue of ['','consent','mixed','disabled','plain','backed','foreign','extra']){
    const t=page('<div>'+(issue==='plain'?'<div><span>Can you start in June?</span></div>':
      '<label>'+(issue==='consent'?'Do you agree to terms?':'Can you start in June?')+'</label>')+
      '<div role="group"><button type="button" aria-pressed="false" id="yes">Yes</button>'+
      '<button type="button" aria-pressed="false" id="no" '+(issue==='disabled'?'disabled':'')+'>No</button>'+
      (issue==='backed'?'<input type="text" hidden>':issue==='foreign'?'<input>':issue==='extra'?'<input hidden><input hidden>':'')+'</div>'+
      (issue==='mixed'?'<input>':'')+'</div>',true);
    try{
      const item=t.run('inspect').fields.find(x=>x.type==='radio');
      const allowed=!issue||issue==='plain'||issue==='backed';
      assert.equal(item.editable,allowed,issue);
      if(allowed){
        assert.equal(item.label,'Can you start in June?');
        t.d.querySelector('#yes').onclick=e=>e.target.setAttribute('aria-pressed','true');
        assert.equal((await t.run('fill',{field:item.id,value:'Yes'})).status,'ok');
        assert(t.run('inspect').fields[0].filled)
      }
    }finally{t.w.close()}
  }
  for(const mark of [radios.replace('Available for the internship?','Agree to these terms?'),radios.replace(' *</label>',' *</label><input type=text>'),
     radios.replace(' name="abc-001"',' name="other"'),radios.replace('id="yes"','disabled')]){
    const t=page(mark,true);assert(!t.run('inspect').fields.some(x=>x.type==='radio'&&x.editable));
    assert(!t.actions.length);t.w.close()
  }
  console.log('PASS Ashby job-specific application link and scoped choices, changed destinations and consent guards.');
})().catch(e=>{console.error(e);process.exitCode=1});
