const assert=require('node:assert/strict'),{JSDOM}=require('jsdom'),fs=require('node:fs'),path=require('node:path');
const script=fs.readFileSync(path.join(process.cwd(),'macos/AttachResume.js'),'utf8');
const pdf=Buffer.from('%PDF-1.4\nFixture only').toString('base64');
function run(html,route,desired,existing=false){
 const w=new JSDOM(html,{url:'https://jobs.lever.co/acme/abc/apply',runScripts:'outside-only'}).window;
 try{
  w.HTMLElement.prototype.getClientRects=()=>[{}];
  w.DataTransfer=class{files=[];items={add:file=>this.files.push(file)}};
  let events=[];
  for(const field of w.document.querySelectorAll('input[type=file]')){
   Object.defineProperty(field,'files',{value:existing?['old']:[],writable:true});
   field.onchange=()=>events.push(field.files[0].name)
  }
  const invoke=w.Function('expectedOrigin','expectedPath','encoded',script);
  const args=['https://jobs.lever.co',route];
  assert.equal(invoke(...args,null),desired?'ready':'skip');
  assert.equal(invoke(...args,pdf),desired?'attached':'skip');
  assert.deepEqual(events,desired?['Resume.pdf']:[]);
  if(desired)assert.equal(invoke(...args,pdf),'skip')
 }finally{w.close()}
}
const route='/acme/abc/apply';
const resume='<label>Résumé/CV<input type=file accept=".pdf,.doc"></label>';
run(resume,route,true);
run('<section><h3>Resume/CV</h3><input hidden type=file><button>Select files</button></section>',route,true);
run('<input type=file name="resume"><input type=file name="cover_letter">',route,true);
run('<input type=file name="resume" accept="image/*">',route,false);
run(resume,route,false,true);run(resume,'/acme/other/apply',false);
run(resume+resume,route,false);run('<label>Cover letter<input type=file></label>',route,false);
run('<form><input type=password>'+resume+'</form>',route,false);
run('<div hidden>'+resume+'</div>',route,false);
console.log('PASS resume-only attachment on synthetic forms, stale path, ambiguous fields, hidden panels and duplicate protection.');
