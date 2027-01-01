// Drive the rendered board against the Mac app's task-scoped browser protocol.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require('jsdom'),{indexedDB}=require('fake-indexeddb');
const html=fs.readFileSync(__dirname+'/preview/Internships.html','utf8');
const feed=JSON.parse(html.split('id="listings" type="application/json">')[1].split('</script>')[0]);
const key='internship-board-v2';
const [one,two,three,four]=feed.jobs.map(j=>j.id);
const [a,b,c,d]=['a','b','c','d'].map(id=>id.repeat(32));
const cards={[one]:{lane:4,queueId:a},[two]:{lane:4,queueId:b},
  [three]:{lane:4,task:{id:c,state:'review'}},[four]:{lane:4,queueId:d}};
const active={[a]:'manual',[b]:'parked',[c]:'review',[d]:'agent'};
const closed=[],blocked=new Set();
let holdPoll,failWrite=false;
const {window:w}=new JSDOM(html,{url:'https://board.example/',runScripts:'dangerously',pretendToBeVisual:true,beforeParse(win){
  win.internshipsMac=win.internshipsUniversal=true;
  win.structuredClone=structuredClone;win.indexedDB=indexedDB;
  win.localStorage.setItem(key,JSON.stringify({selected:one,cards,custom:[]}));
  const store=win.Storage.prototype.setItem;
  win.Storage.prototype.setItem=function(k,v){
    if(k===key&&failWrite)throw Error('No storage');
    return store.call(this,k,v)
  };
  win.confirm=()=>assert.fail('Automatic cleanup must not request another confirmation');
  win.HTMLElement.prototype.getBoundingClientRect=()=>({top:100,bottom:580,width:480,height:480,left:250,right:730});
  win.HTMLDialogElement.prototype.showModal=function(){this.open=true};
  win.HTMLDialogElement.prototype.close=function(){this.open=false};
  win.webkit={messageHandlers:{queueMirror:{postMessage:async()=>true},localBrowser:{postMessage:async raw=>{
    const m=JSON.parse(raw);
    if(m.action==='poll'){
      for(const task of Object.keys(active))if(!m.active[task])active[task]='stale';
      const result={sessions:{...active},requests:[]};
      if(holdPoll)await new Promise(resolve=>holdPoll=resolve);
      return result
    }
    if(m.action==='preview')return {};
    assert.equal(m.action,'end');
    if(blocked.has(m.task))throw Error('Finish the open dialog first.');
    assert(Object.hasOwn(active,m.task));
    closed.push(m.task);delete active[m.task];return true
  }}}}
}});
const doc=w.document,stored=()=>JSON.parse(w.localStorage.getItem(key)).cards;
const press=key=>doc.body.dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
const click=label=>[...doc.querySelectorAll('#content button')].find(el=>el.textContent.trim()===label).click();
(async()=>{try{
  await w.browserPulse();
  doc.getElementById('queueTab').click();
  w.selectJob(one);
  press('ArrowRight');await w.browserPulse();
  assert.equal(stored()[one].lane,4);assert.deepEqual(closed,[]);
  press('ArrowRight');await w.browserPulse();
  assert.equal(stored()[one].lane,3);
  assert.deepEqual(closed,[a],'Dismissing the posting should close only its visible window');
  w.browserPanel();
  assert.equal(doc.querySelectorAll('.browserGrid .browserRow').length,3);
  assert(!doc.querySelector('[data-task="'+a+'"]'));
  w.closeDialog();

  doc.getElementById('queue').click();
  const box=[...doc.querySelectorAll('.queueItem')].find(row=>row.textContent.includes(feed.jobs[1].company)).querySelector('input');
  box.click();await w.browserPulse();assert.deepEqual(closed,[a]);
  click('Update queue');await w.browserPulse();
  assert.equal(stored()[two].lane,1);
  assert.deepEqual(closed,[a,b],'Saving the bulk edit closes a parked draft');

  w.move(three,3);click('Keep in Queue');await w.browserPulse();
  assert.deepEqual(closed,[a,b],'Canceling removal preserves the draft');
  const report=(state,sequence)=>w.internshipProgress(feed.boardId,{[c]:{state,sequence,date:'2026-12-20'}});
  report('blocked',1);await w.browserPulse();
  assert.equal(stored()[three].task.state,'blocked');assert.deepEqual(closed,[a,b]);
  blocked.add(c);report('confirmed',2);await w.browserPulse();
  assert.equal(stored()[three].lane,2);assert.deepEqual(closed,[a,b]);
  blocked.delete(c);await w.browserPulse();
  assert.deepEqual(closed,[a,b,c],'Retry after a dialog on a confirmed application closes');
  assert.equal(doc.getElementById('queue').dataset.attention,undefined);

  active[d]='stale';await w.browserPulse();
  assert.deepEqual(closed,[a,b,c],'A changed binding with the same task is still queued');
  failWrite=true;w.move(four,0);await w.browserPulse();
  assert.deepEqual(closed,[a,b,c],'Failed local persistence cannot authorize closing a draft');
  failWrite=false;w.undo();
  w.internshipProgress(feed.boardId,{[d]:{state:'review',sequence:1,date:'2026-12-20'}});
  w.move(four,2);
  holdPoll=true;
  const pending=w.browserPulse();
  w.undo();holdPoll();holdPoll=null;await pending;
  assert.deepEqual(closed,[a,b,c],'An old poll cannot close a restored queue task');
  w.selectJob(four);press('ArrowDown');press('ArrowDown');await w.browserPulse();
  assert.equal(stored()[four].lane,2);
  assert.deepEqual(closed,[a,b,c,d],'Marking the last role applied closes the last draft');
  assert.deepEqual(active,{});
  w.move(one,4);
  const fresh=stored()[one].queueId;
  assert.notEqual(fresh,a);
  active[fresh]='parked';await w.browserPulse();
  w.settings('board');doc.getElementById('localQueue').click();await w.browserPulse();
  assert.deepEqual(closed,[a,b,c,d],'Turning off sharing is not removal from Queue');
  console.log('PASS automatic local window cleanup on dismissal, bulk save, confirmation and keyboard moves.');
}finally{w.close()}})().catch(e=>{console.error(e);process.exitCode=1});
