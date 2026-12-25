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
function dropdown(select){
  const isDay=select.id==='day',name=select.getAttribute('aria-label');
  const trigger=button(null,'',()=>list.hidden?show():close(),null,'dropdown');
  trigger.id=select.id+'Button';
  select.hidden=true;select.after(trigger);
  const list=item(select.closest('#content')||document.body,'div','choiceList');
  list.id=select.id+'Options';list.hidden=true;
  list.setAttribute('role','listbox');list.setAttribute('aria-label',name);
  trigger.setAttribute('role','combobox');trigger.setAttribute('aria-label',name);
  trigger.setAttribute('aria-controls',list.id);trigger.setAttribute('aria-expanded','false');
  trigger.setAttribute('aria-haspopup','listbox');
  let active=-1,query='',lastTyped=0;
  function mark(value){
    return isDay?icon('calendar'):value===''?icon('bars'):strength(Number(value))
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
      if(isDay&&opt.value){
        item(row,'span','',opt.text);
        item(row,'span','weekday',dayTitle(opt.value).split(' · ')[0])
      }else row.append(mark(opt.value),item(null,'span','',opt.text));
      row.append(icon('check'));
      row.onpointermove=e=>{if(e.pointerType==='mouse'&&index!==active)point(index,false)};
      row.onclick=()=>choose(index)
    }
    openMenu={trigger,list,close};
    trigger.setAttribute('aria-expanded','true');
    const r=trigger.getBoundingClientRect(),below=innerHeight-r.bottom-18,above=r.top-18;
    const width=document.documentElement.clientWidth||innerWidth;
    list.style.minWidth=Math.min(width-20,r.width)+'px';
    list.style.maxWidth=width-20+'px';
    list.style.maxHeight=Math.min(310,Math.max(below,above))+'px';
    list.hidden=false;
    list.style.left=Math.max(8,Math.min(r.left,width-list.offsetWidth-12))+'px';
    list.style.top=(list.offsetHeight>below&&above>below?r.top-list.offsetHeight-8:r.bottom+8)+'px';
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
const syncDay=dropdown($('day')),syncTier=dropdown($('tier'));
