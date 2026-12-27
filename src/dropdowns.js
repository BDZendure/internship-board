// The select owns the value. Buttons and listboxes provide the same menu in every browser.
function strength(level){
  const bars=item(null,'span','strength');
  bars.dataset.level=level;bars.setAttribute('aria-hidden','true');
  for(let i=0;i<3;i++)item(bars,'i',i<3-level?'on':'');
  return bars
}
let openMenu=null;
function dismissMenu(){openMenu?.close()}
document.addEventListener('pointerdown',e=>{
  if(openMenu&&!openMenu.trigger.contains(e.target)&&!openMenu.list.contains(e.target))dismissMenu()
},true);
window.addEventListener('resize',dismissMenu);
window.addEventListener('blur',dismissMenu);
function placeMenu(trigger,list,limit=310){
  const r=trigger.getBoundingClientRect(),below=innerHeight-r.bottom-18,above=r.top-18;
  const width=document.documentElement.clientWidth||innerWidth;
  list.style.minWidth=Math.min(width-20,r.width)+'px';
  list.style.maxWidth=width-20+'px';
  list.style.maxHeight=Math.min(limit,Math.max(below,above))+'px';
  list.hidden=false;
  list.style.left=Math.max(8,Math.min(r.left,width-list.offsetWidth-12))+'px';
  list.style.top=(list.offsetHeight>below&&above>below?r.top-list.offsetHeight-8:r.bottom+8)+'px';
}
function dropdown(select){
  const name=select.getAttribute('aria-label');
  const trigger=button(null,'',()=>list.hidden?show():close(),null,'dropdown');
  trigger.id=select.id+'Button';
  select.hidden=true;select.after(trigger);
  const list=item(select.closest('#content,.jobProfile')||document.body,'div','choiceList');
  list.id=select.id+'Options';list.hidden=true;
  list.setAttribute('role','listbox');list.setAttribute('aria-label',name);
  trigger.setAttribute('role','combobox');trigger.setAttribute('aria-label',name);
  trigger.setAttribute('aria-controls',list.id);trigger.setAttribute('aria-expanded','false');
  trigger.setAttribute('aria-haspopup','listbox');
  let active=-1,query='',lastTyped=0;
  function mark(value){
    if(select.dataset.profile)return document.createDocumentFragment();
    return value===''?icon('bars'):strength(Number(value))
  }
  function sync(){
    const opt=select.options[select.selectedIndex];if(!opt)return;
    const label=item(null,'span','choiceLabel',opt.text);
    if(select.id==='tier'&&opt.text.endsWith(' priority')){
      label.textContent=tiers[Number(opt.value)];item(label,'span','choiceSuffix',' priority')
    }
    trigger.replaceChildren(mark(opt.value),label,icon('down'));
    trigger.classList.toggle('filtered',opt.value!=='')
  }
  function close(){
    if(list.hidden)return;
    list.hidden=true;openMenu=null;query='';active=-1;
    trigger.setAttribute('aria-expanded','false');trigger.removeAttribute('aria-activedescendant')
  }
  function point(index,scroll=true){
    const row=list.children[index];if(!row)return;
    list.children[active]?.classList.remove('pointed');active=index;
    row.classList.add('pointed');trigger.setAttribute('aria-activedescendant',row.id);
    if(scroll)row.scrollIntoView?.({block:'nearest'})
  }
  function choose(index){
    close();trigger.focus({preventScroll:true});
    if(index===select.selectedIndex)return;
    select.selectedIndex=index;
    select.dispatchEvent(new Event('change',{bubbles:true}))
  }
  function show(){
    dismissMenu();unpreview();trigger.focus({preventScroll:true});
    list.replaceChildren();
    for(const opt of select.options){
      const index=opt.index;
      const row=item(list,'div','choice');
      row.id=list.id+'-'+index;row.setAttribute('role','option');
      row.setAttribute('aria-selected',String(opt.selected));
      row.append(mark(opt.value),item(null,'span','',opt.text));
      row.append(icon('check'));
      row.onpointermove=e=>{if(e.pointerType==='mouse'&&index!==active)point(index,false)};
      row.onclick=()=>choose(index)
    }
    openMenu={trigger,list,close};
    trigger.setAttribute('aria-expanded','true');
    placeMenu(trigger,list);
    point(select.selectedIndex)
  }
  list.onmousedown=e=>e.preventDefault();
  trigger.onblur=close;
  trigger.onkeydown=e=>{
    if(e.key==='Tab'){close();return}
    if(e.ctrlKey||e.metaKey||e.isComposing)return;
    if(e.key==='Escape'&&list.hidden)return;
    e.stopPropagation();
    const last=select.options.length-1;
    const steps={ArrowDown:1,ArrowUp:-1,PageDown:6,PageUp:-6};
    if(e.key==='Escape'){e.preventDefault();close();return}
    if(e.key===' '||e.key==='Enter'){
      e.preventDefault();
      if(!e.repeat){if(list.hidden)show();else choose(active)}
      return
    }
    if(Object.hasOwn(steps,e.key)||e.key==='Home'||e.key==='End'){
      e.preventDefault();
      if(list.hidden)show();
      if(e.key==='Home')point(0);
      else if(e.key==='End')point(last);
      else point(Math.max(0,Math.min(last,active+steps[e.key])));
      return
    }
    if(e.key.length===1&&!e.altKey){
      e.preventDefault();if(list.hidden)show();
      const now=performance.now(),letter=e.key.toLowerCase();
      query=now-lastTyped>650||query===letter?letter:query+letter;lastTyped=now;
      for(let i=0;i<=last;i++){
        const index=(active+i+(query.length===1?1:0))%(last+1);
        if(select.options[index].text.toLowerCase().startsWith(query)){point(index);break}
      }
    }
  };
  select.addEventListener('change',sync);sync();
  return sync
}
// Use local noon so crossing the daylight-saving boundary never changes the day.
function dayCalendar(select){
  const trigger=button(null,'',()=>list.hidden?show():close(),null,'dropdown');
  trigger.id='dayButton';
  select.hidden=true;select.after(trigger);
  const list=item(null,'div','choiceList monthPicker');
  list.id='dayOptions';list.hidden=true;trigger.after(list);
  list.setAttribute('role','dialog');list.setAttribute('aria-label','Filter by first seen date');
  trigger.setAttribute('aria-haspopup','dialog');trigger.setAttribute('aria-controls',list.id);
  trigger.setAttribute('aria-expanded','false');
  const head=item(list,'div','monthHead');
  const previous=button(head,'',()=>shift(-1),'down','quiet','Previous month');
  const caption=item(head,'strong');caption.id='dateMonth';caption.setAttribute('aria-live','polite');
  const next=button(head,'',()=>shift(1),'down','quiet','Next month');
  const table=item(list,'table','monthGrid');table.setAttribute('aria-labelledby',caption.id);
  const week=item(item(table,'thead'),'tr');
  for(const day of ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday']){
    const th=item(week,'th','',day.slice(0,2));th.scope='col';th.setAttribute('aria-label',day)
  }
  const grid=item(table,'tbody');
  const foot=item(list,'div','monthFoot');
  item(foot,'span','dateLegend','With listings');
  const clear=button(foot,'All days',()=>choose(''),'check','quiet');
  let month,dates;
  const local=value=>new Date(value+'T12:00:00');
  function sync(){
    const label=select.selectedOptions[0]?.text||'All days';
    trigger.replaceChildren(icon('calendar'),item(null,'span','choiceLabel',label),icon('down'));
    trigger.classList.toggle('filtered',!!select.value);
    trigger.setAttribute('aria-label','Filter by first seen date, '+(select.value?dateString(select.value,true):label));
    clear.setAttribute('aria-pressed',String(!select.value))
  }
  function close(){
    if(list.hidden)return;
    list.hidden=true;openMenu=null;trigger.setAttribute('aria-expanded','false')
  }
  function choose(value){
    if(value&&!dates.includes(value))return;
    close();trigger.focus({preventScroll:true});
    if(value===select.value)return;
    select.value=value;
    select.dispatchEvent(new Event('change',{bubbles:true}))
  }
  function render(focusDate){
    const year=month.getFullYear(),m=month.getMonth(),today=timestamp();
    caption.textContent=month.toLocaleDateString('en-US',{month:'long',year:'numeric'});
    const days=new Date(year,m+1,0,12).getDate(),offset=month.getDay();
    grid.replaceChildren();
    let row,tabStop;
    for(let slot=0;slot<Math.ceil((offset+days)/7)*7;slot++){
      if(slot%7===0)row=item(grid,'tr');
      const cell=item(row,'td'),n=slot-offset+1;
      if(n<1||n>days)continue;
      const date=new Date(year,m,n,12),value=timestamp(date);
      const day=button(cell,String(n),()=>choose(value),null,'monthDay');
      day.dataset.date=value;day.disabled=!dates.includes(value);
      day.tabIndex=-1;
      day.setAttribute('aria-label',dateString(value,true)+(day.disabled?', no listings':''));
      day.setAttribute('aria-pressed',String(value===select.value));
      if(value===today)day.setAttribute('aria-current','date');
      if(!day.disabled&&(!tabStop||value===(focusDate||select.value)))tabStop=day
    }
    if(tabStop)tabStop.tabIndex=0;
    placeMenu(trigger,list,400);
    return tabStop
  }
  function shift(delta,focus=false){
    month=new Date(month.getFullYear(),month.getMonth()+delta,1,12);
    const first=render();
    const nav=delta<0?previous:next;
    (focus&&first?first:nav).focus({preventScroll:true})
  }
  function show(){
    dismissMenu();unpreview();
    dates=Array.from(select.options,o=>o.value).filter(Boolean).sort();
    const start=select.value||dates.at(-1)||timestamp();
    month=local(start);month.setDate(1);
    openMenu={trigger,list,close};
    trigger.setAttribute('aria-expanded','true');
    (render(start)||clear).focus({preventScroll:true})
  }
  trigger.onkeydown=e=>{
    if(e.key==='Tab')return;
    e.stopPropagation();
    if(e.key==='Escape'){close();return}
    if(['ArrowDown','ArrowUp','Enter',' '].includes(e.key)){
      e.preventDefault();if(e.repeat)return;
      if(list.hidden)show();
      else if(e.key==='Enter'||e.key===' ')close();
      else (grid.querySelector('[tabindex="0"]')||clear).focus()
    }
  };
  list.onkeydown=e=>{
    e.stopPropagation();
    if(e.key==='Escape'){e.preventDefault();close();trigger.focus({preventScroll:true});return}
    if(e.key==='PageUp'||e.key==='PageDown'){e.preventDefault();shift(e.key==='PageUp'?-1:1,true);return}
    if(e.key==='Enter'||e.key===' '){
      e.preventDefault();if(!e.repeat)e.target.closest('button')?.click();return
    }
    const day=e.target.closest('.monthDay');
    if(!day)return;
    const value=day.dataset.date,idx=dates.indexOf(value);
    let target;
    if(e.key==='ArrowLeft')target=dates[idx-1];
    else if(e.key==='ArrowRight')target=dates[idx+1];
    else if(e.key==='Home'||e.key==='End'){
      const enabled=grid.querySelectorAll('button:enabled');
      target=enabled[e.key==='Home'?0:enabled.length-1]?.dataset.date
    }else if(e.key==='ArrowUp'||e.key==='ArrowDown'){
      const up=e.key==='ArrowUp',week=local(value);
      week.setDate(week.getDate()+(up?-7:7));
      target=up?[...dates].reverse().find(v=>v<=timestamp(week)):dates.find(v=>v>=timestamp(week))
    }else return;
    e.preventDefault();
    if(!target)return;
    month=local(target);month.setDate(1);
    render(target)?.focus()
  };
  document.addEventListener('focusin',e=>{
    if(!list.hidden&&e.target!==trigger&&!list.contains(e.target))close()
  });
  select.addEventListener('change',sync);sync();
  return sync
}
const syncDay=dayCalendar($('day')),syncTier=dropdown($('tier'));
