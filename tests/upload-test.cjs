const {JSDOM}=require('jsdom'),{indexedDB}=require('fake-indexeddb');
const fs=require('node:fs'),assert=require('node:assert/strict');
const html=fs.readFileSync(__dirname+'/preview/Internships.html','utf8');
const {window:w}=new JSDOM(html,{url:'https://test.invalid/',runScripts:'dangerously',beforeParse(win){
  win.indexedDB=indexedDB;win.structuredClone=structuredClone;
  win.internshipsMac=true;win.webkit={messageHandlers:{}};
  win.HTMLDialogElement.prototype.showModal=function(){this.open=true};
  win.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new win.Event('close'))}
}});
const pdf=name=>{
  const bytes=Buffer.from('%PDF-1.4\n'+name+'\n%%EOF');
  return {name:name+'.pdf',size:bytes.length,pdf:bytes.toString('base64')}
};
const regions={primary:{city:'Austin',state:'TX'},fallback:{city:'Los Angeles',state:'CA'}};
const box=()=>w.document.getElementById('resume-primary');
const button=()=>box().querySelector('button.solid');
const error=()=>box().parentElement.querySelector('[role=alert]').textContent;
const wait=async f=>{
  for(let i=0;i<80;i++){if(f())return;await new Promise(resolve=>setTimeout(resolve,8))}
  assert.fail('Timed out waiting for '+String(f))
};
(async()=>{
  try{
    await w.libraryTransaction({revision:0,answers:[],regions,resume:pdf('west')});
    await w.documents();
    const normal=w.FileReader,delay=w.setTimeout;
    let stalled;
    w.FileReader=class {readAsArrayBuffer(){stalled=this}abort(){this.onabort?.()}};
    w.setTimeout=(fn,ms,...args)=>delay(fn,ms>=10000?20:ms,...args);
    const input=box().querySelector('input');
    Object.defineProperty(input,'files',{value:[new w.File(['%PDF-1.4\nold'],'old.pdf')]});
    input.dispatchEvent(new w.Event('change'));
    assert(button().disabled);assert.match(button().textContent,/Copying/);
    await new Promise(r=>setTimeout(r,80));
    assert(!button().disabled,'Reading stayed disabled after the file provider stopped responding');
    assert.match(error(),/local|iCloud/i);
    w.FileReader=normal;w.setTimeout=delay;
    const picker=w.webkit.messageHandlers.resumePicker={postMessage:async()=>null};
    button().click();await wait(()=>!button().disabled);
    assert.equal(error(),'');assert(!(await w.libraryTransaction()).regionalResume);
    picker.postMessage=async()=>{throw Error('File unavailable. Try a local copy.')};
    button().click();await wait(()=>!button().disabled);
    assert.match(error(),/local copy/);
    picker.postMessage=async request=>{assert.equal(request,'choose');return pdf('south')};
    button().click();await wait(()=>box()?.textContent.includes('south.pdf'));
    stalled.result=Uint8Array.from(Buffer.from('%PDF-1.4\nold')).buffer;
    stalled.onload?.();
    await w.documents();
    assert.equal(box().querySelector('strong').textContent,'south.pdf');
    const result=await w.libraryTransaction();
    assert.equal(result.regionalResume.pdf,pdf('south').pdf);
    assert.equal(result.resume.pdf,pdf('west').pdf);
    const transcript=()=>w.document.getElementById('transcriptPDF');
    assert(transcript(),'missing transcript attachment next to the résumés');
    const pickTranscript=()=>transcript().querySelector('button.solid').click();
    picker.postMessage=async()=>pdf('private-transcript');
    pickTranscript();await wait(()=>transcript().textContent.includes('private-transcript.pdf'));
    await w.documents();
    assert(transcript().textContent.includes('private-transcript.pdf'));
    assert.deepEqual(await w.libraryTransaction(),result);
    assert(!w.boardSnapshot(await w.libraryTransaction()).includes('private-transcript'));
    const old=await w.transcriptTransaction();
    picker.postMessage=async()=>pdf('replacement');
    pickTranscript();await wait(()=>transcript().textContent.includes('replacement.pdf'));
    await assert.rejects(w.transcriptTransaction({...old,file:null}),/another tab/);
    await w.libraryTransaction({...result,answers:[]});
    assert.equal((await w.transcriptTransaction()).file.pdf,pdf('replacement').pdf);
    const inputPDF=transcript().querySelector('input');
    Object.defineProperty(inputPDF,'files',{value:[new w.File(['not-pdf'],'bad.pdf')]});
    inputPDF.dispatchEvent(new w.Event('change'));
    await wait(()=>transcript().parentElement.querySelector('[role=alert]').textContent.includes('PDF'));
    assert.equal((await w.transcriptTransaction()).file.name,'replacement.pdf');
    w.confirm=()=>true;
    transcript().querySelector('[aria-label="Remove transcript"]').click();
    await wait(()=>transcript().textContent.includes('Drop your transcript'));
    assert.equal((await w.transcriptTransaction()).file,null);
    assert.equal((await w.libraryTransaction()).regionalResume.pdf,pdf('south').pdf);
    console.log('PASS transcript save, replace, isolation, stale update, invalid file and removal.');
    console.log('PASS stalled file recovery, picker cancellation, native retry, stale read isolation and paired PDF persistence.')
  }finally{w.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
