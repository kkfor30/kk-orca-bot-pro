// The manager edits the user's folders, whichever view the sidebar shows.
var dialog = null
function closeManager() {
  if (!dialog) return
  const d=dialog
  document.removeEventListener('keydown',d.keys,true)
  window.removeEventListener('resize',d.dismiss)
  d.node.remove()
  dialog=null
  if(d.origin?.isConnected) d.origin.focus({preventScroll:true})
}
disposers.push(closeManager)

async function openManager(scope='visible') {
  closeManager()
  const origin=document.activeElement
  const rows=await readRows()
  if(!rows || disposed || pausedReason || dialog) return
  load()
  const label=(t,cls='')=>el('span',{class:cls,text:t})
  const div=(cls,...children)=>el('div',{class:cls},children)
  const button=(name,cls,fn,...children)=>el('button',{class:cls,type:'button','aria-label':name,onclick:fn},children)
  const iconButton=(name,icon,fn,cls='')=>{
    const b=button(name,'obg-action '+cls,fn,managerIcon(icon))
    b.title=name
    return b
  }
  const overlay=div('obg-overlay')
  const box=el('div',{class:'obg-dialog',role:'dialog','aria-modal':'true','aria-label':'管理 Bot 和群聊'})
  const rail=el('nav',{class:'obg-rail','aria-label':'筛选文件夹'})
  const main=div('obg-main'), nav=div('obg-categories')
  const stats=div('obg-scopes')
  const add=button('新建文件夹','obg-new',newFolder,managerIcon('add'),label('新建文件夹'))
  const status=el('div',{class:'obg-status',role:'status','aria-live':'polite'})
  const done=button('完成','obg-finish',()=>{
    if(editor?.field.value.trim()) editor.accept()
    if(!editor || !editor.field.value.trim()) closeManager()
  },label('完成'))
  const title=el('h2',{text:'管理 Bot 和群聊'})
  const backup=button('备份与版本信息','obg-backup',backupMenu,label('备份'),managerIcon('down'))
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
      data=OBG_TRANSFER.unpack(await chosen.text(),M,rows)
    }catch{
      if(dialog!==d)return
      dismiss()
      const msg=popup(backup,true)
      msg.setAttribute('aria-label','无法导入')
      msg.append(el('strong',{text:'无法导入'}),el('p',{text:'请选择本工具导出的 JSON 文件，大小不超过 2 MB。当前文件夹未改动。'}),
        div('obg-confirm',button('知道了','',()=>dismiss(true),label('知道了'))))
      return
    }
    if(dialog!==d)return
    dismiss()
    const pop=popup(backup,true)
    pop.setAttribute('aria-label','恢复文件夹备份')
    const summary=data.config.groups.length+' 个文件夹，已匹配 '+data.matched+' 项。'+(data.missing?data.missing+' 项暂未匹配，保留其原有位置。':'')
    pop.append(el('strong',{text:'恢复文件夹备份？'}),el('p',{text:summary+'将替换本机的文件夹、排序、置顶和隐藏设置，可撤销本次恢复。'}),
      div('obg-confirm',button('取消','',()=>dismiss(true),label('取消')),
        button('恢复备份','obg-finish',()=>{
          if(commit(data.config,'已恢复备份',false,'visible'))store(layout,{...home,moved:true},[])
          renderBar()
        },label('恢复备份'))))
  })
  function backupMenu(){
    const menu=popup(backup)
    if(!menu)return
    const exportButton=button('导出文件夹','',()=>{
      dismiss(true)
      const blob=new Blob([OBG_TRANSFER.pack(cfg)],{type:'application/json'})
      const url=URL.createObjectURL(blob)
      const link=el('a',{href:url,download:'orca-sidebar-'+new Date().toISOString().slice(0,10)+'.json',hidden:''})
      box.append(link)
      link.click()
      link.remove()
      setTimeout(()=>URL.revokeObjectURL(url),15000)
    },managerIcon('export'),label('导出文件夹'))
    const importButton=button('导入文件夹','',()=>{dismiss();file.click()},managerIcon('import'),label('导入文件夹'))
    for(const b of [exportButton,importButton]) b.setAttribute('role','menuitem')
    const v=runtime.version
    menu.append(exportButton,importButton,div('obg-version',label(v?'Orca '+v:'Orca 版本暂不可用'),label('侧栏工具 '+VERSION)))
  }
  const query=el('input',{type:'text',class:'obg-query',placeholder:'搜索名称或设备',autocomplete:'off','aria-label':'搜索名称或设备'})
  const clear=iconButton('清空搜索','clear',()=>{query.value='';filterChanged();query.focus()},'obg-clear')
  const search=div('obg-find',managerIcon('search'),query,clear)
  const sortKey='orcaBotGroups.windows.v1.managerSort'
  const modes={category:'按文件夹',device:'按设备',name:'按名称'}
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
  const section=div('obg-section',label('文件夹'))
  const scroller=div('obg-navscroll',section,nav,add)
  rail.append(stats,scroller)
  main.append(div('obg-searchbar',search,order),head,list)
  box.append(top,panel,file)
  overlay.append(box)
  const selected=new Set()
  let undo=null, notice='', menuBox=null, editor=null, menuOwner=null
  let entries=[],groups=[],filtered=[]
  const d=dialog={node:overlay,keys,origin,dismiss,refresh:render,changedElsewhere(){
    dismiss()
    editor=null
    undo=null
    selected.clear()
    notice='左栏刚有改动，已同步，请核对后继续'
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
    if(e.isComposing || e.keyCode===229)return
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
    const text=storageFailed?'存储已满，这次没有保存':notice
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
    const previous={layout,from:home.from,moved:home.moved,scope,query:query.value,scroll:list.scrollTop}
    if(!saveConfig(next)){if(storageFailed)render();return false}
    undo=previous
    if(!keepSelection)selected.clear()
    if(scope!==afterScope){scope=afterScope;query.value='';list.scrollTop=0}
    notice=message
    render()
    return true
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
    if(load())return d.changedElsewhere()
    if(!store(previous.layout,{...home,from:previous.from,moved:previous.moved},[]))return render()
    notice='已撤销'
    render()
    list.scrollTop=previous.scroll
  }
  function readMembers(){
    entries=rows.map(b=>({...b,host:hostLabel(b.key)}))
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
  function groupName(g) {
    const parts=g.name.match(/^(\p{Extended_Pictographic}[\uFE0F\u200D\p{Emoji_Modifier}\p{Extended_Pictographic}]*)\s*(.+)$/u)
    if(parts)return [label(parts[1],'obg-symbol'),label(parts[2],'obg-clip')]
    const mark=g.color?label('','obg-color-mark'):managerIcon('folder')
    if(g.color)mark.style.backgroundColor=g.color
    return [mark,label(g.name,'obg-clip')]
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
      if(g.builtin && cfg.groups.length && !collection(g.id).length)continue
      const row=div('obg-cat',navItem(g.id,g.name,...groupName(g)))
      row.classList.toggle('is-current',scope===g.id)
      nav.append(row)
    }
    if(editor)nav.append(editor.node)
    add.hidden=!!editor
    scroller.scrollTop=previous
    nav.scrollLeft=x
  }
  function endEdit(){
    editor=null
    renderNav()
    add.focus({preventScroll:true})
  }
  function newFolder(){
    dismiss()
    const field=el('input',{class:'obg-edit-field',type:'text',maxlength:'40','aria-label':'文件夹名称',placeholder:'名称，开头可加 emoji'})
    const node=div('obg-edit',field,iconButton('保存文件夹','check',accept,'obg-save'),iconButton('取消','clear',endEdit))
    editor={node,field,accept}
    renderNav()
    field.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing && e.keyCode!==229){e.preventDefault();accept()}})
    field.addEventListener('input',()=>field.setCustomValidity(''))
    node.scrollIntoView({block:'nearest',inline:'nearest'})
    field.focus()
    function accept(){
      const name=field.value.trim()
      const problem=!name?'请输入文件夹名称':cfg.groups.some(g=>g.name===name)?'已有同名文件夹':''
      if(problem){field.setCustomValidity(problem);field.reportValidity();return}
      const next=M.addGroup(cfg,name), id=next.groups.at(-1).id
      if(selected.size)commit(moveItems(next,[...selected],id),'已新建并移入 '+selected.size+' 项')
      else commit(next,'已新建「'+name+'」')
      nav.querySelector('[data-scope='+cssKey(id)+']')?.scrollIntoView({block:'nearest',inline:'nearest'})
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
  function moveItems(base,keys,id){
    let next=base
    const all=M.includeOffline(base,entries)
    for(const key of keys) {
      if(M.groupOf(next,key)!==id) next=M.moveBot(next,all,key,id)
    }
    if(scope!=='hidden') next=M.setCollapsed(next,id,false)
    return next
  }
  function move(keys,id){
    if(!id||!keys.length)return
    const changed=keys.filter(k=>M.groupOf(cfg,k)!==id)
    if(!changed.length){selected.clear();renderList();return}
    const name=cfg.groups.find(g=>g.id===id)?.name
    commit(moveItems(cfg,changed,id),name?'已移入「'+name+'」':'已移出文件夹')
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
    const select=el('select',{'aria-label':member?'移动 '+member.name:'批量移动到文件夹'})
    if(!member) select.append(el('option',{value:'',disabled:'',selected:'',text:'移动到…'}))
    for(const item of cfg.groups.concat([{id:M.UNGROUPED,name:M.LOOSE}])){
      const o=el('option',{text:item.name,value:item.id})
      o.selected=item.id===g?.id
      select.append(o)
    }
    select.addEventListener('change',()=>move(member?[member.key]:[...selected],select.value))
    const wrap=div('obg-pick'+(member?'':' obg-bulk-pick'),...(member?groupName(g):[managerIcon('move'),label('移动到')]),managerIcon('down'),select)
    if(member)wrap.title=g.name+' · 更改文件夹'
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
    const images=b.images
    const isGroup=images.length>1 || /(^|[/:])group[/:]/.test(b.key)
    a.classList.toggle('is-group',isGroup)
    if(images.length) {
      if(images.length>1)a.classList.add('obg-mosaic')
      for(const src of images){
        const copy=el('img',{alt:'',draggable:'false',src})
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
    add.lastChild.textContent=has?'新建并移入':'新建文件夹'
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
      head.replaceChildren(all,label('Bot 和群聊'),label('设备','obg-col-host'),label('文件夹','obg-col-group'),label('','obg-col-action'))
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
        label(term?'没有匹配的成员':scope==='hidden'?'没有隐藏的成员':scope==='visible'?'左栏暂无成员':'这个文件夹还是空的'))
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
      if(b.unread)title.append(el('span',{class:'obg-unread',role:'img','aria-label':'有未读',title:'有未读'}))
      const text=div('obg-details',title)
      if(b.host)text.append(label(b.host,'obg-under'))
      const name=div('obg-who',face(b),text)
      name.title=b.name
      const host=div('obg-device',...(b.host?[managerIcon('device'),label(b.host,'obg-clip')]:[label('—')]))
      host.title=b.host || '未识别设备'
      const hide=scope!=='hidden'
      const change=iconButton((hide?'从左栏隐藏 ':'恢复到左栏 ')+b.name,hide?'hide':'show',()=>visibility([b.key]),'obg-visibility')
      const actions=div('obg-member-actions')
      if(hide){
        const pinned=cfg.pinned.includes(b.key)
        const pin=iconButton((pinned?'取消置顶 ':'置顶 ')+b.name,'pin',()=>{
          commit(M.setPinned(cfg,b.key,!pinned),pinned?'已取消置顶':'已移到「置顶」文件夹',true)
        },'obg-pin-action')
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
  box.setAttribute('tabindex','-1')
  box.focus({preventScroll:true})
}
