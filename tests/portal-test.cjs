const {JSDOM}=require('jsdom');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const html=fs.readFileSync(__dirname+'/preview/Internships.html','utf8');
async function test(mac){
  const requests=[],mirrors=[],portal=[];
  const win=new JSDOM(html,{url:'https://board.example/',runScripts:'dangerously',beforeParse(w){
    w.structuredClone=structuredClone;
    w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
    w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'))};
    w.internshipsMac=mac;
    w.webkit={messageHandlers:{
      workdayWindow:{postMessage:async url=>{portal.push(url);return true}},
      portalLogins:{postMessage:async request=>{requests.push(request);return 'mock-secret-never-render'}},
      queueMirror:{postMessage:async msg=>{mirrors.push(msg)}}
    }}
  }}).window;
  const d=win.document,$=s=>d.querySelector(s);
  try{
    assert($('#documents[aria-label="Documents"]'),'Separate Documents control is missing');
    assert($('#settings[aria-label="Settings"]'));
    const before=win.boardSnapshot(null);
    $('#settings').click();assert.equal($('#modalTitle').textContent,'Settings');
    assert.equal($('#accountTab').getAttribute('aria-pressed'),'true');
    if(mac){assert.match($('#content').textContent,/shared login/i);assert.doesNotMatch($('#content').textContent,/Keychain/);assert(!$('#openWorkday'));}
    assert(!d.querySelector('input[type=password]'));
    assert.deepEqual(requests,[]);
    if(mac){
      assert($('#manageLogins'));$('#manageLogins').click();await new Promise(r=>setImmediate(r));
      assert.deepEqual(requests,['open']);
      assert(!d.body.textContent.includes('mock-secret-never-render'));
      assert(!JSON.stringify(win.localStorage).includes('mock-secret-never-render'));
      assert(!JSON.stringify(mirrors).includes('mock-secret-never-render'));
    }else{
      assert(!$('#manageLogins'));assert.match($('#content').textContent,/Mac app/);
    }
    assert(!$('.settingsPanel').textContent.includes('Screening defaults'));
    assert(!$('#content').textContent.includes('Open Workday'));
    assert.equal($('#screeningTab').textContent.trim(),'Screening defaults');
    $('#screeningTab').click();
    assert.equal($('#modalTitle').textContent,'Settings');
    assert.equal($('#screeningTab').getAttribute('aria-pressed'),'true');
    assert.match($('.settingsPanel').textContent,/Mac app/);
    $('#shortcutsTab').click();assert($('.keyRow'));assert(!$('#manageLogins'));
    $('#boardTab').click();assert.equal(!!$('#localQueue'),mac);
    assert.match($('#content').textContent,/Transfer board/);
    assert.equal(win.boardSnapshot(null),before);
    $('#close').click();
    d.body.dispatchEvent(new win.KeyboardEvent('keydown',{key:'?',bubbles:true}));
    assert.equal($('#shortcutsTab').getAttribute('aria-pressed'),'true');
    assert($('.keyRow'));
    if(mac){
      $('#accountTab').click();assert(!$('#openWorkday'));win.openWorkday({id:'demo-0',company:'Example',role:'Intern'});
      const field=$('#workdayUrl'),launch=$('form button[type=submit]');
      field.value='https://tenant.wd5.myworkdayjobs.com.attacker.invalid/Jobs/job/City/role';
      field.dispatchEvent(new win.Event('input'));assert(launch.disabled);
      const job='https://tenant.wd5.myworkdayjobs.com/Jobs/job/City/role';
      field.value=job+'?secret=private#unsafe';field.dispatchEvent(new win.Event('input'));assert(!launch.disabled);
      launch.click();await new Promise(r=>setImmediate(r));
      assert.deepEqual(portal,[job]);assert.deepEqual(requests,['open']);assert.equal(win.boardSnapshot(null),before)
    }
  }finally{win.close()}
}
(async()=>{await test(true);await test(false);
 console.log('PASS Settings and shortcuts, native-only login handoff, no login data in DOM, backup, storage or queue.');
})().catch(e=>{console.error(e);process.exitCode=1});
