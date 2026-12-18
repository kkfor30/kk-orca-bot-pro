// Category drag and manager. The dialog edits the same configuration as the sidebar.
var categoryDrag = null
var dialog = null
var managerIcons = {
  grid: 'M3 4h7v7H3z M14 4h7v7h-7z M3 15h7v6H3z M14 15h7v6h-7z',
  check: 'M4 12l5 5L20 6',
  down: 'M6 9l6 6 6-6',
  add: 'M12 5v14 M5 12h14',
  clear: 'M6 6l12 12M18 6 6 18',
  search: 'M18 10.5A7.5 7.5 0 1 1 3 10.5a7.5 7.5 0 0 1 15 0ZM16 16l5 5',
  hide: 'M3 3l18 18M10.5 5.2a11 11 0 0 1 11 6.8 16 16 0 0 1-3 4.1M6.3 6.3A14 14 0 0 0 2 12s3.4 7 10 7c1.9 0 3.5-.5 4.9-1.2M9.5 9.5a3.5 3.5 0 0 0 5 5',
  show: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  folder: 'M3 7V5a1 1 0 0 1 1-1h6l2 3h8a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7ZM3 9h18',
  device: 'M3 5h18v12H3ZM8 21h8M12 17v4',
  pin: 'M15 3l6 6-2 1-2.5-.5-4 5.5.5 3-1.5 1.5-7-7L6 11l3 .5 5.5-4L14 5Z M8 16l-5 5',
  sort: 'M3 5h12M3 10h8M3 15h4M17 9v11m-4-4 4 4 4-4',
  undo: 'M8 4 3 9l5 5M3 9h11a6 6 0 0 1 0 12h-2',
  up: 'M12 20V4M5 11l7-7 7 7',
  lower: 'M12 4v16M5 13l7 7 7-7',
  import: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  export: 'M12 16V3M7 8l5-5 5 5M4 15v5h16v-5',
  edit: 'M4 16 17 3l4 4-13 13-5 1ZM14 6l4 4',
  trash: 'M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3M10 10v7M14 10v7',
  rows: 'M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1',
  move: 'M2 9h12m-4-4 4 4-4 4M5 14v5h16V6h-4',
  people: 'M15 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM3 21a8 7 0 0 1 16 0M18 4a4 4 0 0 1 0 8M19 15a6 6 0 0 1 3 5'
}
function managerIcon(key, extra) {
  const dot = key === 'grip' || key === 'more'
  const circles = key === 'grip' ? [[9,5],[15,5],[9,12],[15,12],[9,19],[15,19]] : [[5,12],[12,12],[19,12]]
  const svg = dot
    ? circles.map(([x,y])=>'<circle fill="currentColor" stroke="none" cx="'+x+'" cy="'+y+'" r="1.65"/>').join('')
    : '<path d="' + managerIcons[key] + '"/>'
  return el('span',{ class:'obg-ic '+(extra||''), 'aria-hidden':'true',
    html:'<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">'+svg+'</svg>' })
}

function wireCategoryDrag(row, id, inDialog) {
  row.dataset.obgSort = id
  row.title = '拖动调整分类顺序，也可按 Alt + ↑ / ↓'
  row.addEventListener('keydown',e=>{
    if (!e.altKey || !['ArrowDown','ArrowUp'].includes(e.key) || e.target.closest('input,select')) return
    e.preventDefault();e.stopPropagation()
    const index = cfg.groups.findIndex(g=>g.id===id)
    submitCategoryOrder(id, index+(e.key==='ArrowDown'?1:-1), inDialog)
  })
  row.addEventListener('pointerdown', e=>{
    if (e.button !== 0 || !e.isPrimary || drag || categoryDrag || renaming ||
        e.target.closest('input,select,textarea,.obg-more,.obg-options,[contenteditable=true]')) return
    const scroller = row.closest(inDialog ? '.obg-categories' : '[data-bot-sidebar-list-slot]')
    if (!scroller || cfg.groups.length < 2) return
    e.stopPropagation()
    categoryDrag = {id,row,inDialog,scroller,pointer:e.pointerId,originX:e.clientX,originY:e.clientY,
      index:cfg.groups.findIndex(g=>g.id===id),target:-1}
    window.addEventListener('pointermove',moveCategoryDrag,true)
    window.addEventListener('pointerup',releaseCategoryDrag,true)
    window.addEventListener('pointercancel',cancelCategoryDrag,true)
    window.addEventListener('blur',cancelCategoryDrag)
    window.addEventListener('keydown',categoryEscape,true)
    window.addEventListener('dragstart',blockNativeDrag,true)
  })
}
function submitCategoryOrder(id, index, inDialog) {
  const prev = cfg.groups.findIndex(g=>g.id===id)
  if (prev < 0 || index < 0 || index >= cfg.groups.length || index === prev) return
  const next = M.moveGroup(cfg,id,index-prev)
  if (inDialog && dialog) {
    dialog.commit(next,'已调整分类顺序',true)
    dialog.node.querySelector('[data-obg-sort='+cssKey(id)+'] .obg-filter')?.focus({preventScroll:true})
  } else saveConfig(next)
}
function categoryEscape(e) {
  if (e.key !== 'Escape') return
  e.preventDefault();e.stopImmediatePropagation()
  cancelCategoryDrag()
}
function moveCategoryDrag(e) {
  const d = categoryDrag
  if (!d || d.pointer !== e.pointerId) return
  if (!d.ghost) {
    if (Math.hypot(e.clientX-d.originX,e.clientY-d.originY)<5) return
    if (!d.row.isConnected || d.index<0) return cancelCategoryDrag()
    d.row.setPointerCapture(d.pointer)
    d.ghost = el('div',{class:'obg-ghost obg-sort-ghost', text:cfg.groups[d.index].name})
    d.marker = el('div',{class:'obg-sort-line'})
    document.body.append(d.ghost,d.marker)
    d.row.classList.add('obg-sort-source')
    d.cursor = document.body.style.cursor
    document.body.style.cursor='grabbing'
  }
  e.preventDefault()
  d.x=e.clientX;d.y=e.clientY
  d.ghost.style.left=Math.min(d.x+14,innerWidth-d.ghost.offsetWidth-8)+'px'
  d.ghost.style.top=Math.min(d.y+9,innerHeight-d.ghost.offsetHeight-8)+'px'
  if (!d.frame) positionCategoryDrag()
}
function positionCategoryDrag(final=false) {
  const d=categoryDrag
  if (!d || !d.ghost) return
  if (!d.row.isConnected) return cancelCategoryDrag()
  d.frame=0
  d.target=-1
  d.marker.style.display='none'
  const r=d.scroller.getBoundingClientRect()
  const side=d.inDialog && getComputedStyle(d.scroller).flexDirection==='row'
  const start=side?'left':'top', end=side?'right':'bottom', scroll=side?'scrollLeft':'scrollTop'
  if (d.x<r.left-8 || d.x>r.right+8 || d.y<r.top-5 || d.y>r.bottom+5) return
  const axis=side?d.x:d.y
  if (!final) {
    const was=d.scroller[scroll]
    if(axis<r[start]+22) d.scroller[scroll]-=6
    else if(axis>r[end]-22) d.scroller[scroll]+=6
    if(d.scroller[scroll]!==was) d.frame=requestAnimationFrame(()=>positionCategoryDrag())
  }
  const headers=cfg.groups.map(g=>d.scroller.querySelector('[data-obg-sort='+cssKey(g.id)+']'))
  if (headers.some(h=>!h)) return
  const rects=headers.map(h=>h.getBoundingClientRect())
  let gap=rects.findIndex(a=>axis<(a[start]+a[end])/2)
  if(gap<0) gap=headers.length
  const target=gap-(gap>d.index?1:0)
  if(target===d.index) return
  d.target=target
  const last=rects[rects.length-1]
  const after = d.scroller.querySelector(d.inDialog?'.obg-unassigned':'[data-obg-header="__ungrouped"]')
  const bottom = after ? after.getBoundingClientRect()[start] : d.inDialog?last[end]:d.scroller.querySelector('[data-obg-c]').getBoundingClientRect().bottom
  const line=Math.max(r[start]+2, Math.min((rects[gap]?.[start]??bottom)-2,r[end]-3))
  const style=d.marker.style
  style.display='block'
  style.left=(side?line:r.left+9)+'px'; style.top=(side?r.top+4:line)+'px'
  style.width=(side?2:r.width-18)+'px'; style.height=(side?r.height-8:2)+'px'
}
function releaseCategoryDrag(e) {
  const d=categoryDrag
  if (!d || d.pointer!==e.pointerId) return
  if(d.ghost) {
    d.x=e.clientX; d.y=e.clientY
    if(d.frame) cancelAnimationFrame(d.frame)
    positionCategoryDrag(true)
  }
  if (d!==categoryDrag) return
  cancelCategoryDrag()
  if(d.ghost && d.target>=0) submitCategoryOrder(d.id,d.target,d.inDialog)
}
function cancelCategoryDrag(){
  const d=categoryDrag
  if(!d)return
  categoryDrag=null
  window.removeEventListener('pointermove',moveCategoryDrag,true)
  window.removeEventListener('pointerup',releaseCategoryDrag,true)
  window.removeEventListener('pointercancel',cancelCategoryDrag,true)
  window.removeEventListener('blur',cancelCategoryDrag)
  window.removeEventListener('keydown',categoryEscape,true)
  window.removeEventListener('dragstart',blockNativeDrag,true)
  if(!d.ghost)return
  if(d.frame)cancelAnimationFrame(d.frame)
  if(d.row.hasPointerCapture(d.pointer)) d.row.releasePointerCapture(d.pointer)
  d.row.classList.remove('obg-sort-source')
  d.ghost.remove();d.marker.remove()
  document.body.style.cursor=d.cursor
  const swallow=e=>{e.preventDefault();e.stopImmediatePropagation()}
  window.addEventListener('click',swallow,true)
  setTimeout(()=>window.removeEventListener('click',swallow,true),0)
}
disposers.push(cancelCategoryDrag)

function closeManager() {
  if (!dialog) return
  const d=dialog
  if(categoryDrag?.inDialog) cancelCategoryDrag()
  document.removeEventListener('keydown',d.keys,true)
  window.removeEventListener('resize',d.dismiss)
  d.node.remove()
  dialog=null
  if(d.origin?.isConnected) d.origin.focus({preventScroll:true})
}
disposers.push(closeManager)

function openManager(focusKey) {
  closeMenu()
  closeManager()
  if(!container) return
  const label=(t,cls='')=>el('span',{class:cls,text:t})
  const div=(cls,...children)=>el('div',{class:cls},children)
  const button=(name,cls,fn,...children)=>el('button',{class:cls,type:'button','aria-label':name,onclick:fn},children)
  const iconButton=(name,icon,fn,cls='')=>{
    const b=button(name,'obg-action '+cls,fn,managerIcon(icon))
    b.title=name
    return b
  }
  const overlay=div('obg-overlay')
  const box=el('div',{class:'obg-dialog',role:'dialog','aria-modal':'true','aria-label':'管理分类'})
  const rail=el('nav',{class:'obg-rail','aria-label':'筛选分类'})
  const main=div('obg-main'), nav=div('obg-categories')
  const stats=div('obg-scopes')
  const add=button('新建分类','obg-new',()=>editName(null),managerIcon('add'),label('新建分类'))
  const status=el('div',{class:'obg-status',role:'status','aria-live':'polite'})
  const done=button('完成','obg-finish',()=>{
    if(editor?.field.value.trim()) editor.accept()
    if(!editor || !editor.field.value.trim()) closeManager()
  },label('完成'))
  const title=el('h2',{text:'管理分类'})
  const backup=button('分类备份与版本信息','obg-backup',backupMenu,label('备份'),managerIcon('down'))
  backup.setAttribute('aria-haspopup','menu')
  const top=div('obg-top',title,status,backup,done)
  const file=el('input',{type:'file',accept:'.json,application/json',hidden:''})
  file.addEventListener('change',async()=>{
    const chosen=file.files[0]
    if(!chosen)return
    file.value=''
    let data
    try{
      if(chosen.size>2*1024*1024)throw Error()
      data=OBG_TRANSFER.unpack(await chosen.text(),M,readEntries(container))
    }catch{
      if(dialog!==d)return
      dismiss()
      const msg=popup(backup,true)
      msg.setAttribute('aria-label','无法导入')
      msg.append(el('strong',{text:'无法导入'}),el('p',{text:'请选择本工具导出的 JSON 文件，大小不超过 2 MB。当前分类未改动。'}),
        div('obg-confirm',button('知道了','',()=>dismiss(true),label('知道了'))))
      return
    }
    if(dialog!==d)return
    dismiss()
    const pop=popup(backup,true)
    pop.setAttribute('aria-label','恢复分类备份')
    const summary=data.config.groups.length+' 个分类，已匹配 '+data.matched+' 项。'+(data.missing?data.missing+' 项暂未匹配，保留其原有位置。':'')
    pop.append(el('strong',{text:'恢复分类备份？'}),el('p',{text:summary+'将替换本机的分类、排序、置顶和隐藏设置，可撤销本次恢复。'}),
      div('obg-confirm',button('取消','',()=>dismiss(true),label('取消')),
        button('恢复备份','obg-finish',()=>commit(data.config,'已恢复分类',false,'visible'),label('恢复备份'))))
  })
  function backupMenu(){
    const menu=popup(backup)
    if(!menu)return
    const exportButton=button('导出分类','',()=>{
      dismiss(true)
      const blob=new Blob([OBG_TRANSFER.pack(cfg)],{type:'application/json'})
      const url=URL.createObjectURL(blob)
      const link=el('a',{href:url,download:'orca-sidebar-'+new Date().toISOString().slice(0,10)+'.json',hidden:''})
      box.append(link)
      link.click()
      link.remove()
      setTimeout(()=>URL.revokeObjectURL(url),15000)
    },managerIcon('export'),label('导出分类'))
    const importButton=button('导入分类','',()=>{dismiss();file.click()},managerIcon('import'),label('导入分类'))
    for(const b of [exportButton,importButton]) b.setAttribute('role','menuitem')
    const v=runtime.version
    menu.append(exportButton,importButton,div('obg-version',label(v?'Orca '+v:'Orca 版本暂不可用'),label('分组 '+VERSION),label('左栏兼容检测通过')))
  }
  const query=el('input',{type:'text',class:'obg-query',placeholder:'搜索名称或设备',autocomplete:'off','aria-label':'搜索名称或设备'})
  const clear=iconButton('清空搜索','clear',()=>{query.value='';filterChanged();query.focus()},'obg-clear')
  const search=div('obg-find',managerIcon('search'),query,clear)
  const sortKey=STORE_KEY+'.managerSort'
  const modes={category:'按分类',device:'按设备',name:'按名称',attention:'提醒优先',native:'原生顺序'}
  const sort=el('select',{'aria-label':'面板排序方式'})
  for(const [value,text] of Object.entries(modes))sort.append(el('option',{value,text}))
  try{
    const saved=window.localStorage.getItem(sortKey)
    if(Object.hasOwn(modes,saved))sort.value=saved
  }catch{} // Keep the view usable even if this preference cannot be read.
  const sortLabel=label(modes[sort.value])
  const order=div('obg-pick obg-order',managerIcon('sort'),sortLabel,managerIcon('down'),sort)
  order.title='仅调整面板的显示顺序，保留左栏排列'
  const head=div('obg-columns')
  const list=div('obg-members')
  const panel=div('obg-panel',rail,main)
  const section=div('obg-section',label('分类'),label('拖动排序','obg-subtle'))
  const scroller=div('obg-navscroll',section,nav,add)
  rail.append(stats,scroller)
  main.append(div('obg-searchbar',search,order),head,list)
  box.append(top,panel,file)
  overlay.append(box)
  const selected=new Set()
  let scope='visible', undo=null, notice='', menuBox=null, editor=null, menuOwner=null
  let entries=[],groups=[],filtered=[]
  const origin=document.activeElement
  const d=dialog={node:overlay,keys,commit,origin,dismiss,refresh:render,changedElsewhere(){
    dismiss()
    editor=null
    undo=null
    selected.clear()
    notice='已同步其他窗口的分类，请核对后继续'
    render()
  }}
  document.body.appendChild(overlay)
  const rgb=getComputedStyle(box).backgroundColor.match(/[\d.]+/g)
  if (rgb && Number(rgb[0])+Number(rgb[1])+Number(rgb[2])<385) overlay.classList.add('obg-night')
  function dismiss(restore=false){
    menuBox?.remove()
    menuBox=null
    if(menuOwner) {
      menuOwner.setAttribute('aria-expanded','false')
      if(restore===true && menuOwner.isConnected)menuOwner.focus({preventScroll:true})
    }
    menuOwner=null
  }
  function keys(e) {
    if(e.isComposing || e.keyCode===229 || categoryDrag)return
    if(e.key==='Escape') {
      e.preventDefault();e.stopPropagation()
      if(menuBox) dismiss(true)
      else if(editor) endEdit()
      else if(query.value){query.value='';filterChanged()}
      else if(selected.size){selected.clear();renderList()}
      else closeManager()
      return
    }
    if(e.key==='Tab') {
      const fields=Array.from((menuBox||box).querySelectorAll('button:enabled,input:enabled,select:enabled,[tabindex="0"]')).filter(x=>x.getClientRects().length)
      const first=fields[0],last=fields.at(-1)
      if(fields.length && (!fields.includes(document.activeElement) || document.activeElement===(e.shiftKey?first:last))){
        e.preventDefault()
        ;(e.shiftKey?last:first).focus()
      }
    }
    if(e.key==='/' && !e.target.closest('input,select') && !menuBox) {e.preventDefault();e.stopPropagation();query.focus()}
    if((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='z' && !e.target.closest('input,select') && undo){
      e.preventDefault();e.stopPropagation();revert()
    }
  }
  document.addEventListener('keydown',keys,true)
  window.addEventListener('resize',dismiss)
  overlay.addEventListener('pointerdown',e=>{
    if(menuBox && !menuBox.contains(e.target) && !menuOwner?.contains(e.target))dismiss()
    if(e.target===overlay)closeManager()
    e.stopPropagation()
  })
  overlay.addEventListener('click',e=>e.stopPropagation())
  overlay.addEventListener('keydown',e=>e.stopPropagation())
  query.addEventListener('input',filterChanged)
  sort.addEventListener('change',()=>{
    dismiss()
    sortLabel.textContent=modes[sort.value]
    try{window.localStorage.setItem(sortKey,sort.value)}catch{}
    list.scrollTop=0
    readMembers()
    renderList()
  })
  list.addEventListener('scroll',()=>{if(menuBox && list.contains(menuOwner)) dismiss()})
  scroller.addEventListener('scroll',()=>{if(menuBox && nav.contains(menuOwner))dismiss()})
  function filterChanged(){
    dismiss()
    selected.clear()
    list.scrollTop=0
    renderList()
  }
  function setScope(s){
    dismiss()
    editor=null
    scope=s
    query.value=''
    selected.clear()
    list.scrollTop=0
    render()
  }
  function updateStatus(){
    const text=storageFailed?'未写入本机，仅本窗口有效':notice
    status.classList.toggle('obg-warning',storageFailed)
    status.replaceChildren()
    if(text) {
      if(!storageFailed)status.append(managerIcon('check'))
      const msg=label(text)
      msg.title=text
      status.append(msg)
    }
    if(undo) status.append(button('撤销上次操作','obg-undo',revert,managerIcon('undo'),label('撤销')))
  }
  function commit(next,message,keepSelection=false,afterScope=scope) {
    dismiss()
    editor=null
    undo={config:cfg,scope,query:query.value,scroll:list.scrollTop}
    if(!keepSelection)selected.clear()
    if(scope!==afterScope){scope=afterScope;query.value='';list.scrollTop=0}
    if(!saveConfig(next))return
    notice=message
    render()
  }
  function revert(){
    if(!undo)return
    const previous=undo
    undo=null
    dismiss()
    editor=null
    scope=previous.scope
    query.value=previous.query
    selected.clear()
    if(!saveConfig(previous.config))return
    notice='已撤销'
    render()
    list.scrollTop=previous.scroll
  }
  function readMembers(){
    entries=readEntries(container)
    groups=M.layout(cfg,entries,true)
    for(const g of groups) for(const b of g.bots){
      const {host,parts}=identify(b)
      Object.assign(b,{category:g,host,parts,displayName:parts.join(' · ')})
    }
  }
  function collection(s) {
    if(s==='hidden')return groups.flatMap(g=>g.bots).filter(b=>cfg.hidden[b.key])
    return groups.filter(g=>s==='visible'||s===g.id).flatMap(g=>g.bots).filter(b=>!cfg.hidden[b.key])
  }
  function render(){
    readMembers()
    if(scope!=='visible' && scope!=='hidden' && !groups.some(g=>g.id===scope))scope='visible'
    updateStatus()
    renderNav()
    renderList()
  }
  function categoryMark(g){
    if(g.color){
      const mark=label('','obg-color-mark')
      mark.style.backgroundColor=g.color
      return mark
    }
    return null
  }
  function groupName(g) {
    const parts=g.name.match(/^(\p{Extended_Pictographic}[\uFE0F\u200D\p{Emoji_Modifier}\p{Extended_Pictographic}]*)\s*(.+)$/u)
    const mark=categoryMark(g)
    return [mark || (parts?label(parts[1],'obg-symbol'):managerIcon('folder')),label(!mark && parts?parts[2]:g.name,'obg-clip')]
  }
  function renderNav(){
    const previous=scroller.scrollTop
    const x=nav.scrollLeft
    function navItem(id,name,...children){
      const count=collection(id).length
      const b=button(name,'obg-filter',()=>setScope(id),...children,label(count,'obg-num'))
      b.dataset.scope=id
      b.setAttribute('aria-pressed',String(scope===id))
      b.title=name+' · '+count
      return b
    }
    stats.replaceChildren(navItem('visible','已显示',managerIcon('rows'),label('已显示')),navItem('hidden','已隐藏',managerIcon('hide'),label('已隐藏')))
    nav.replaceChildren()
    for(const g of groups){
      if(editor && editor.id===g.id){nav.append(editor.node);continue}
      if(g.builtin && !g.bots.length && cfg.groups.length)continue
      const filter=navItem(g.id,g.name,...groupName(g))
      const row=div('obg-cat',filter)
      row.classList.toggle('is-current',scope===g.id)
      if(!g.builtin) {
        const more=iconButton(g.name+' 的操作','more',()=>categoryMenu(more,g),'obg-options')
        more.setAttribute('aria-haspopup','menu')
        row.prepend(managerIcon('grip','obg-cat-grip'))
        row.append(more)
        wireCategoryDrag(row,g.id,true)
        row.addEventListener('contextmenu',e=>{e.preventDefault();e.stopPropagation();categoryMenu(more,g)})
      }else row.classList.add('obg-unassigned')
      nav.append(row)
    }
    if(editor && editor.id===null)nav.append(editor.node)
    add.hidden=!!editor
    scroller.scrollTop=previous
    nav.scrollLeft=x
  }
  function endEdit(){
    editor=null
    renderNav()
    add.focus({preventScroll:true})
  }
  function editName(group){
    dismiss()
    const field=el('input',{class:'obg-edit-field',type:'text',value:group?.name||'',maxlength:'40','aria-label':'分类名称',placeholder:'分类名称'})
    const save=iconButton('保存分类','check',accept,'obg-save')
    const cancel=iconButton('取消','clear',endEdit)
    const node=div('obg-edit',field,save,cancel)
    editor={id:group?.id??null,node,field,accept}
    renderNav()
    field.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing && e.keyCode!==229){e.preventDefault();accept()}})
    field.addEventListener('input',()=>field.setCustomValidity(''))
    node.scrollIntoView({block:'nearest',inline:'nearest'})
    field.focus()
    field.select()
    function accept(){
      const name=field.value.trim()
      if(!name){field.setCustomValidity('请输入分类名称');field.reportValidity();return}
      if(cfg.groups.some(g=>g.id!==group?.id && g.name===name)){field.setCustomValidity('已有同名分类');field.reportValidity();return}
      if(group){
        if(name===group.name)return endEdit()
        commit(M.renameGroup(cfg,group.id,name),'已修改分类名称',true)
      }else{
        let next=M.addGroup(cfg,name)
        const id=next.groups.at(-1).id
        if(selected.size) {
          next=moveItems(next,[...selected],id)
          commit(next,'已新建并移入 '+selected.size+' 项')
        } else commit(next,'已新建「'+name+'」')
        nav.querySelector('[data-obg-sort='+cssKey(id)+']')?.scrollIntoView({block:'nearest',inline:'nearest'})
      }
    }
  }
  function popup(owner,wide=false){
    if(owner===menuOwner){dismiss(true);return null}
    dismiss()
    const pop=div('obg-pop'+(wide?' obg-wide':''))
    pop.setAttribute('role',wide?'alertdialog':'menu')
    owner.setAttribute('aria-expanded','true')
    menuBox=pop;menuOwner=owner
    box.append(pop)
    queueMicrotask(()=>{
      if(menuBox!==pop)return
      const r=owner.getBoundingClientRect()
      const width=pop.offsetWidth,height=pop.offsetHeight
      pop.style.left=Math.max(8,Math.min(innerWidth-width-8,r.left+(wide?0:r.width-width)))+'px'
      pop.style.top=Math.max(8,Math.min(innerHeight-height-8,r.bottom+height+6<=innerHeight?r.bottom+5:r.top-height-5))+'px'
      pop.querySelector('button:enabled')?.focus({preventScroll:true})
    })
    return pop
  }
  function categoryMenu(owner,g){
    const menu=popup(owner)
    if(!menu)return
    const item=(name,icon,fn,disabled=false,danger=false)=>{
      const b=button(name,danger?'obg-danger':'',fn,managerIcon(icon),label(name))
      b.disabled=disabled
      b.setAttribute('role','menuitem')
      menu.append(b)
    }
    const i=cfg.groups.findIndex(a=>a.id===g.id)
    item('重命名','edit',()=>editName(g))
    if(g.color && M.setColor){
      const color=el('input',{type:'color',value:g.color,'aria-label':'分类颜色',class:'obg-color'})
      const colorLine=el('label',{class:'obg-color-line'},[categoryMark(g),label('分类颜色'),color])
      color.onchange=()=>commit(M.setColor(cfg,g.id,color.value),'已更新分类颜色',true)
      menu.append(colorLine)
    }
    item('上移','up',()=>submitCategoryOrder(g.id,i-1,true),i===0)
    item('下移','lower',()=>submitCategoryOrder(g.id,i+1,true),i===cfg.groups.length-1)
    item('删除分类','trash',()=>{
      dismiss()
      const pop=popup(owner,true)
      const name='删除「'+g.name+'」？'
      pop.setAttribute('aria-label',name)
      pop.append(el('strong',{text:name}),el('p',{text:'此分类中的条目将移至「未分组」，Bot 和群聊都会保留。'}),
        div('obg-confirm',button('取消','',()=>dismiss(true),label('取消')),
          button('确认删除分类','obg-danger',()=>commit(M.deleteGroup(cfg,g.id),'已删除分类',false,scope===g.id?'visible':scope),label('删除分类'))))
    },false,true)
  }

  function moveItems(base,keys,id){
    let next=base
    const all=includeOffline(base,entries)
    for(const key of keys) {
      if(M.groupOf(next,key)!==id) next=M.moveBot(next,all,key,id,null)
    }
    if(scope!=='hidden') next=M.setCollapsed(next,id,false)
    return next
  }
  function move(keys,id){
    if(!id||!keys.length)return
    const changed=keys.filter(k=>M.groupOf(cfg,k)!==id)
    if(!changed.length){selected.clear();renderList();return}
    const name=cfg.groups.find(g=>g.id===id)?.name || '未分组'
    commit(moveItems(cfg,changed,id),'已移入「'+name+'」')
  }
  function visibility(keys){
    const hide=scope!=='hidden'
    let next=cfg
    for(const key of keys){
      next=M.setHidden(next,key,hide)
      if(!hide)next=M.setCollapsed(next,next.pinned.includes(key)?M.PINNED:M.groupOf(next,key),false)
    }
    commit(next,(hide?'已隐藏 ':'已恢复 ')+keys.length+' 项')
  }
  function picker(member){
    const g=member?.category
    const select=el('select',{'aria-label':member?'移动 '+member.name:'批量移动到分类'})
    if(member) select.dataset.obgF='bot-'+member.key
    if(!member) select.append(el('option',{value:'',disabled:'',selected:'',text:'移动到…'}))
    for(const item of cfg.groups.concat([{id:M.UNGROUPED,name:'未分组'}])){
      const o=el('option',{text:item.name,value:item.id})
      o.selected=item.id===g?.id
      select.append(o)
    }
    select.addEventListener('change',()=>move(member?[member.key]:[...selected],select.value))
    const wrap=div('obg-pick'+(member?'':' obg-bulk-pick'),...(member?groupName(g):[managerIcon('move'),label('移动到')]),managerIcon('down'),select)
    if(member)wrap.title=g.name+' · 更改分类'
    return wrap
  }
  function identify(b) {
    const parts=b.name.split(/\s+·\s+/)
    const host=b.host || (parts.length===3 && /^[a-z][a-z0-9._-]{0,31}$/i.test(parts[1])?parts[1]:'')
    if(host && parts.length>1){
      const i=parts.findIndex(part=>part.toLowerCase()===host.toLowerCase())
      if(i>=0)parts.splice(i,1)
    }
    return {host,parts}
  }
  function face(b){
    const a=div('obg-avatar')
    a.setAttribute('aria-hidden','true')
    const node=b.surface?.querySelector('.size-8:not(button):not(svg)')
    const images=Array.from(node?.querySelectorAll('img')||[]).filter(i=>i.src && i.complete && i.naturalWidth>0).slice(0,4)
    const isGroup=images.length>1 || /(^|[/:])group[/:]/.test(b.rawKey)
    a.classList.toggle('is-group',isGroup)
    if(images.length) {
      if(images.length>1)a.classList.add('obg-mosaic')
      for(const img of images){
        const copy=el('img',{alt:'',draggable:'false'})
        copy.src=img.currentSrc||img.src
        copy.onerror=()=>{copy.remove();if(!a.children.length)a.append(managerIcon('people'))}
        a.append(copy)
      }
    }else if(isGroup) a.append(managerIcon('people'))
    else{
      const name=b.parts.at(-1)
      a.textContent=Array.from(name)[0]?.toUpperCase()||'·'
      a.style.setProperty('--avatar-hue',String(Array.from(name).reduce((v,c)=>(v*31+c.codePointAt(0))%360,201)))
    }
    return a
  }
  function check(name,checked,fn){
    const input=el('input',{type:'checkbox',class:'obg-check','aria-label':name})
    input.checked=checked
    input.addEventListener('change',()=>fn(input.checked))
    return input
  }
  function updateSelection(){
    const has=selected.size>0
    add.lastChild.textContent=has?'新建并移入':'新建分类'
    add.setAttribute('aria-label',add.lastChild.textContent)
    head.classList.toggle('has-selection',has)
    const all=check('全选当前列表',has && selected.size===filtered.length,on=>{
      selected.clear()
      if(on)for(const b of filtered)selected.add(b.key)
      updateSelection()
    })
    all.indeterminate=has && selected.size!==filtered.length
    all.disabled=!filtered.length
    if(has){
      const hide=scope!=='hidden'
      const caption=(hide?'隐藏 ':'恢复 ')+selected.size+' 项'
      const action=button(caption,'obg-bulk-action',()=>visibility([...selected]),managerIcon(hide?'hide':'show'),label(caption))
      head.replaceChildren(all,label('已选 '+selected.size+' 项','obg-total'),picker(null),action,iconButton('取消选择','clear',()=>{selected.clear();updateSelection()}))
    }else{
      head.replaceChildren(all,label('Bot 和群聊'),label('设备','obg-col-host'),label('所属分类','obg-col-group'),label('','obg-col-action'))
    }
    for(const row of list.querySelectorAll('.obg-member')){
      const on=selected.has(row.dataset.key)
      row.classList.toggle('is-selected',on)
      row.querySelector('input').checked=on
    }
  }
  function renderList(){
    const scroll=list.scrollTop
    const term=query.value.trim().toLowerCase()
    const matches=b=>!term || (b.name+' '+(b.host||'')+' '+b.category.name).toLowerCase().includes(term)
    const members=collection(scope).filter(matches)
    if(sort.value==='attention')for(const b of members)b.attention=needsAttention(b)
    filtered=M.managerOrder(members,sort.value)
    list.classList.toggle('by-device',sort.value==='device')
    for(const key of selected) if(!filtered.some(b=>b.key===key))selected.delete(key)
    clear.hidden=!query.value
    const items=document.createDocumentFragment()
    if(!filtered.length) {
      const hiddenCount=collection('hidden').filter(matches).length
      const otherScope=scope!=='visible' && collection('visible').some(matches)
      const hiddenMatch=scope!=='hidden' && hiddenCount && term
      const empty=div('obg-blank',managerIcon(term?'search':scope==='hidden'?'hide':'folder'),
        label(term?'没有匹配的成员':scope==='hidden'?'没有隐藏的成员':scope==='visible'?'左栏暂无成员':'这个分类还是空的'))
      if(hiddenMatch || otherScope){
        const text=hiddenMatch?'查看隐藏的 '+hiddenCount+' 项':term?'在已显示列表中查找':'查看已显示的成员'
        empty.append(button(text,'obg-text-btn',()=>{
          scope=hiddenMatch?'hidden':'visible';render()
        },label(text)))
      }
      items.append(empty)
    }
    let previousHost
    for(const b of filtered){
      const toggle=check('选择 '+b.name,selected.has(b.key),checked=>{
        if(checked) selected.add(b.key);else selected.delete(b.key)
        updateSelection()
      })
      const title=div('obg-id',label(b.parts[0],'obg-name-main'))
      if(b.parts.length>1)title.append(label(b.parts.slice(1).join(' · '),'obg-alias'))
      if(sort.value==='attention' && b.attention){
        const dot=label('','obg-reminder')
        dot.title='有未读或待处理的提醒'
        dot.setAttribute('role','img')
        dot.setAttribute('aria-label',dot.title)
        title.append(dot)
      }
      const text=div('obg-details',title)
      if(b.host)text.append(label(b.host,'obg-under'))
      const name=div('obg-who',face(b),text)
      name.title=b.name
      const host=div('obg-device',...(b.host?[managerIcon('device'),label(b.host,'obg-clip')]:[label('—')]))
      host.title=b.host || '未识别设备'
      const hide=scope!=='hidden'
      const change=iconButton((hide?'从左栏隐藏 ':'恢复到左栏 ')+b.name,hide?'hide':'show',()=>visibility([b.key]),'obg-visibility')
      change.dataset.obgF='vis-'+b.key
      const actions=div('obg-member-actions')
      if(hide){
        const pinned=cfg.pinned.includes(b.key)
        const pin=iconButton((pinned?'取消置顶 ':'置顶 ')+b.name,'pin',()=>{
          commit(M.setPinned(cfg,b.key,!pinned),pinned?'已取消置顶':'已置顶到 Bots 顶部',true)
        },'obg-pin-action')
        pin.dataset.obgF='pin-'+b.key
        pin.setAttribute('aria-pressed',String(pinned))
        actions.append(pin)
      }
      actions.append(change)
      const row=div('obg-member',toggle,name,host,picker(b),actions)
      if(sort.value==='device'){
        const current=b.host.toLowerCase()
        if(previousHost!==undefined && current!==previousHost)row.classList.add('obg-host-break')
        previousHost=current
      }
      row.dataset.key=b.key
      row.addEventListener('click',e=>{if(!e.target.closest('select,input,button,.obg-pick'))toggle.click()})
      items.append(row)
    }
    list.replaceChildren(items)
    updateSelection()
    list.scrollTop=scroll
  }
  render()
  if(typeof focusKey==='string'){
    const target=list.querySelector('[data-obg-f='+cssKey('bot-'+focusKey)+']')
    if(target){
      target.closest('.obg-member').scrollIntoView({block:'nearest'})
      target.focus({preventScroll:true})
    }
  } else {
    box.setAttribute('tabindex','-1')
    box.focus({preventScroll:true})
  }
}
disposers.push(closeManager)
