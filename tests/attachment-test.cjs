const assert=require('node:assert/strict'),{JSDOM}=require('jsdom');
const script=require('./portal-source.cjs')('AttachResume');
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
run('<form action="https://other.example/upload">'+resume+'</form>',route,false);
run('<section><h3>Autofill from resume</h3><input type=file></section><label>Resume<input type=file></label>',route,true);

run('<section><h3>Resume/CV</h3><input hidden type=file><button>Select files</button></section>',route,true);
run('<input type=file name="resume"><input type=file name="cover_letter">',route,true);
run('<input type=file name="resume" accept="image/*">',route,false);
run(resume,route,false,true);run(resume,'/acme/other/apply',false);
run(resume+resume,route,false);run('<label>Cover letter<input type=file></label>',route,false);
run('<form><input type=password>'+resume+'</form>',route,false);
run('<div hidden>'+resume+'</div>',route,false);

// Greenhouse's individual file controls all say "Attach". The question
// belongs to the enclosing upload block and can change while a PDF loads.
const upload=(id,title)=>`<div class="file-upload" aria-labelledby="upload-label-${id}" aria-required="true">
 <span id="upload-label-${id}">${title}</span>
 <div class="file-upload__wrapper"><div class="button-container"><div class="secondary-button"><div>
  <label for="${id}">Attach</label>
  <input type="file" id="${id}" class="visually-hidden" accept=".pdf,.doc,.docx,.txt,.rtf">
 </div></div><span>Accepted file types: pdf, doc, docx, txt, rtf</span></div></div>
</div>`;
const transcript=upload('question_1','Please upload a copy of an unofficial undergraduate transcript.*');
const writing=upload('question_2','Please share a recent writing sample from the past calendar year.*');
const appian=upload('resume','Resume/CV*')+transcript+writing;
function attach({html=appian,kind='transcript',target,prepare,mutate,secondKind=kind,origin='https://job-boards.greenhouse.io'}){
 const w=new JSDOM('<form>'+html+'<button>Submit application</button></form>',{
   url:'https://job-boards.greenhouse.io/appian/jobs/8041237',runScripts:'outside-only'
 }).window;
 try{
  const d=w.document,events=[],files=new WeakMap();
  w.HTMLElement.prototype.getClientRects=()=>[{}];
  w.DataTransfer=class{files=[];items={add:file=>this.files.push(file)}};
  Object.defineProperty(w.HTMLInputElement.prototype,'files',{
   get(){return files.get(this)||[]},set(value){files.set(this,value)}
  });
  for(const type of ['input','change','click','submit'])d.addEventListener(type,e=>{
   e.preventDefault();events.push([type,e.target.id])
  });
  const invoke=w.Function('expectedOrigin','expectedPath','encoded','kind',script);
  const pass=(encoded,documentKind)=>invoke(origin,'/appian/jobs/8041237',encoded,documentKind);
  prepare?.(d);
  assert.equal(pass(null,kind),target||mutate||kind!==secondKind?'ready':'skip');
  assert.deepEqual(events,[],'The probe should not change the form');
  mutate?.(d);
  assert.equal(pass(pdf,secondKind),target?'attached':'skip');
  assert.deepEqual(events,target?[['input',target],['change',target]]:[]);
  for(const field of d.querySelectorAll('input[type=file]')){
   if(field.id!==target){
    assert(!field.files.length||field.files[0].name==='existing.pdf','Unexpected file selection in '+field.id);
    continue
   }
   assert.equal(field.files.length,1);
   assert.equal(field.files[0].name,kind==='transcript'?'Transcript.pdf':'Resume.pdf');
   assert.equal(field.files[0].type,'application/pdf')
  }
  if(target)assert.equal(pass(pdf,kind),'skip','Do not replace an existing file')
 }finally{w.close()}
}
const existing=d=>{d.getElementById('question_1').files=[{name:'existing.pdf'}]};
attach({target:'question_1'});
attach({kind:'resume',target:'resume'});
attach({kind:'portfolio'});
attach({origin:'https://jobs.lever.co'});
attach({secondKind:'resume'});
attach({kind:'resume',secondKind:'transcript'});
attach({html:writing+resume});
attach({html:transcript,kind:'resume'});
attach({html:upload('other','Attach a file')});
attach({html:upload('mixed','Upload your résumé or transcript')});
attach({html:upload('question','Upload transcript (.pdf only)'),target:'question'});
attach({html:upload('question','Do not upload a transcript here')});
attach({html:'<section><p>We request transcripts during interviews.</p><label>Upload additional materials<input type=file></label></section>'});
attach({html:'<label>Academic transcript<input id="grades" type=file></label>',target:'grades'});
attach({html:'<section><h3>Academic transcript</h3><input id="grades" type=file hidden></section>',target:'grades'});
attach({html:upload('question','Academic transcript').replace('Accepted file types','already-saved.pdf Accepted file types')});
attach({html:appian+upload('question_3','Undergraduate transcript')});
attach({prepare:existing});
attach({prepare:d=>{d.getElementById('question_1').accept='image/*'}});
attach({prepare:d=>{d.getElementById('question_1').disabled=true}});
attach({prepare:d=>{d.getElementById('question_1').closest('.file-upload').hidden=true}});
for(const mutate of [
 existing,
 d=>{d.getElementById('upload-label-question_1').textContent='Writing sample'},
 d=>{d.defaultView.history.replaceState({},'','/appian/jobs/999')},
 d=>{const old=d.getElementById('question_1');old.replaceWith(old.cloneNode())}
])attach({mutate});
// Oracle offers a profile import in addition to the actual upload fields.
const importer='<div><input id="file1" type=file aria-label="Import your profile from resume"></div>';
const requiredResume='<div><input id="file2" type=file aria-label="Upload Resume" required></div>';
const optional='<div><input id="file3" type=file aria-label="Upload Cover Letter"></div>'+
 '<div><input id="file4" type=file aria-label="Upload Attachment"></div>';
const oracle={kind:'resume',html:importer+requiredResume+optional};
attach({...oracle,target:'file2'});
attach({...oracle,html:oracle.html.replaceAll('type=file','type=file hidden'),target:'file2'});
attach({...oracle,html:importer+optional});
attach({...oracle,html:optional.replace('file4','resume_attachment')});
attach({...oracle,html:requiredResume.replace('Upload Resume','Upload Attachment (Resume)'),target:'file2'});
attach({...oracle,html:importer.replace('Import your profile','Autofill')});
attach({...oracle,html:upload('parser','Import your profile from résumé')+requiredResume,target:'file2'});
attach({...oracle,html:'<section><h3>Import your profile from CV</h3><input type=file></section>'});
attach({...oracle,html:oracle.html+requiredResume.replace('file2','file5').replace('required','')});
attach({...oracle,prepare:d=>{d.getElementById('file2').files=[{name:'existing.pdf'}]}});
attach({...oracle,prepare:d=>{d.getElementById('file2').parentElement.append('existing.pdf')}});
for(const mutate of [
 d=>d.getElementById('file2').setAttribute('aria-label','Import your profile from resume'),
 d=>d.getElementById('file4').setAttribute('aria-label','Upload Resume'),
 d=>{d.getElementById('file2').files=[{name:'existing.pdf'}]}
])attach({...oracle,mutate});
console.log('PASS separate résumé and transcript fields, existing files, ambiguous targets, navigation and changed controls.');
