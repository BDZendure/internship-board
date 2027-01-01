const assert=require('node:assert/strict'),{JSDOM}=require('jsdom');
const program=require('./portal-source.cjs')('PortalStep');
const url=new URL('https://careers.example.com/posting?jobId=42');
const form='<label>Email*<input type=email required></label><button>Submit Application</button>';
function fixture({markup=form,role='Software Intern',expectedHref=url.href}={}){
 const {window:w}=new JSDOM('<h1>'+role+'</h1>'+markup,{url:url.href,runScripts:'outside-only'});
 try{
   w.HTMLElement.prototype.getClientRects=()=>[{}];
   Object.defineProperty(w.HTMLElement.prototype,'innerText',{get(){return this.textContent}});
   const config={generalPortal:true,workday:false,expectedOrigin:url.origin,expectedPath:url.pathname,expectedHref,
    company:'Example',role:'Software Intern',manualClicked:false,applyClicked:false,verified:true,settled:false,profile:{personal:{email:'test@example.com'}}};
   let clicks=0;
   w.document.addEventListener('click',e=>{clicks++;e.preventDefault()});
   const run=w.Function(...Object.keys(config),program);
   let status=run(...Object.values(config));
   if(status==='filled'){
     config.settled=true;
     status=run(...Object.values(config));
   }
   assert.equal(clicks,0);
   return [status,w.document.querySelector('input[type=email]')?.value||'']
 }finally{w.close()}
}
assert.deepEqual(fixture({expectedHref:url.href+'1'}),['outside','']);
assert.deepEqual(fixture({role:'Candidate information'}),['review','test@example.com']);
assert.deepEqual(fixture({markup:'<form action="https://other.example.com">'+form+'</form>'}),['outside','']);
assert.deepEqual(fixture({markup:'<a href="/posting/apply">Apply</a>'}),['input','']);
assert.deepEqual(fixture({role:'Step two'}),['review','test@example.com']);
assert.deepEqual(fixture({markup:'<input type=file hidden aria-label="Autofill from resume">'+form}),['review','test@example.com']);
assert.deepEqual(fixture({markup:'<input type=file hidden aria-label="Import your profile from resume">'+form}),['review','test@example.com']);
assert.deepEqual(fixture({markup:'<input type=file hidden required aria-label="Import your profile from resume">'+form}),['input','test@example.com']);
assert.deepEqual(fixture({markup:'<input type=file required hidden aria-label="Resume">'+form}),['input','test@example.com']);
assert.deepEqual(fixture({markup:'<input type=radio name=question required checked><input type=radio name=question required>'+form}),['review','test@example.com']);
console.log('PASS platform-independent autofill, optional résumé parser, exact page and no automatic navigation.');
