'use strict'
const {isHome} = require('./windows.cjs')
const {inspectSidebar} = require('./compatibility.js')
const fs = require('node:fs')
const path = require('node:path')
const code = fs.readFileSync(path.join(__dirname,'..','dist','sidebar.js'),'utf8')
const world = 'orca.bot-groups.windows'
const pulse = 'window.__orcaBotGroups?.pulse?.()'
const dispose = 'window.__orcaBotGroups?.dispose()'
const probe = '(' + inspectSidebar.toString() + ')(document).state'
// Check again inside the installation call in case the workbench changed
// between the read-only probe and evaluating the bundle.
const install = '(()=>{const state='+probe+';if(state!=="ready" || window.__orcaBotGroups)return state==="ready"?"occupied":state;return ('+code.trim().replace(/;$/,'')+'\n)})()'
const paused = ['old','occupied','incompatible','layout','render','missing']

// Only keep targets of the installed main workbench. A failed operation on one
// window must never block another window or turn a pending transition into success.
function sidebar(client, log, onUpdate) {
  const views = new Map()
  let enabled=false, meta=null, nextScan=0, scanning=false
  function invalidate(view) {
    view.revision++
    view.context=null
    view.sent=null
    view.state='waiting'
    view.failures=0
    view.next=0
  }
  function drop(view) {
    if (views.get(view.id)!==view) return
    invalidate(view)
    views.delete(view.id)
  }
  const bySession=id=>Array.from(views.values()).find(v=>id && v.session===id)
  client.on('Target.targetDestroyed',({targetId})=>{const v=views.get(targetId); if(v)drop(v)})
  client.on('Target.detachedFromTarget',({sessionId})=>{const v=bySession(sessionId); if(v)drop(v)})
  client.on('Target.targetInfoChanged',({targetInfo:t})=>{
    const v=views.get(t.targetId)
    if(v&&!isHome(t.url))drop(v)
    nextScan=0
  })
  client.on('Page.loadEventFired',(_,session)=>{
    const v=bySession(session)
    if(v){invalidate(v); schedule(v)}
  })
  client.on('Page.frameNavigated',({frame},session)=>{
    const v=bySession(session)
    if(!v||frame.parentId)return
    if(!isHome(frame.url))drop(v)
    else invalidate(v)
  })
  async function sync(view) {
    const revision=view.revision
    const current=()=>!client.closed && views.get(view.id)===view && view.revision===revision
    const send=(method,params)=>client.send(method,params,view.session)
    if (!view.session) {
      if(!enabled){drop(view);return}
      const {sessionId}=await client.send('Target.attachToTarget',{targetId:view.id,flatten:true})
      if(views.get(view.id)!==view) return
      view.session=sessionId
    }
    if(!view.listening){
      await send('Page.enable',{})
      view.listening=true
    }
    if(!current())return
    if(!enabled && view.context==null){view.state='off';view.next=Infinity;return}
    if (view.context==null) {
      const {frameTree:{frame}}=await send('Page.getFrameTree',{})
      if (!current()) return
      if (!isHome(frame.url) || frame.parentId) {drop(view);return}
      const {executionContextId}=await send('Page.createIsolatedWorld',{frameId:frame.id,worldName:world})
      if (!current())return
      view.context=executionContextId
    }
    const contextId=view.context
    const read=async expression=>{
      if (!current()) return
      const reply=await send('Runtime.evaluate',{expression,contextId,returnByValue:true,allowUnsafeEvalBlockedByCSP:false})
      if(reply.exceptionDetails || !reply.result)throw Error('工作台已重载')
      return reply.result.value
    }
    if (!enabled) {
      await read(dispose)
      if (current()) {view.state='off';view.next=Infinity}
      return
    }
    let status=await read(pulse)
    if (!current())return
    if (!status) {
      const state=await read(probe)
      if(!current())return
      if(state!=='ready'){view.state=state||'waiting';return}
      const refused=await read(install)
      if(!current())return
      if(refused){
        view.state=refused
        if(refused==='layout')view.next=Date.now()+5000
        return
      }
      view.sent=null
      status=await read(pulse)
      if(!current())return
    }
    if(status?.reason && paused.includes(status.reason)){
      await read(dispose)
      if(!current())return
      view.state=status.reason
      // A failed paint must not repeatedly take over the same page.
      if(view.state==='render' || view.state==='old')view.next=Infinity
      if(view.state==='incompatible')view.next=Date.now()+2500
      return
    }
    if (enabled && status?.updateRequest && status.updateRequest===meta?.update?.version) {
      onUpdate?.(status.updateRequest)
    }
    if(meta && view.sent!==meta && status){
      const sent=meta
      await read('window.__orcaBotGroups?.setRuntime('+JSON.stringify(sent)+')')
      if(!current())return
      view.sent=sent
    }
    const before=view.state
    view.state=status?.searching?'searching':status?.active?'active':'waiting'
    view.failures=0
    if(view.state==='active' && before!=='active' && before!=='searching')log('检查通过，左栏工具已启用')
  }
  function schedule(view){
    if(view.busy||view.next>Date.now()||client.closed)return
    view.busy=true
    const revision=view.revision
    void sync(view).catch(()=>{
      if(views.get(view.id)!==view||view.revision!==revision)return
      view.context=null
      view.failures++
      view.state=view.failures>=3?'missing':'waiting'
      view.next=Date.now()+Math.min(5000,view.failures*400)
      if(view.failures===1)log('工作台暂不可用，将重新检查')
    }).finally(()=>{
      view.busy=false
      if(views.get(view.id)===view && revision!==view.revision) schedule(view)
    })
  }
  async function scan(){
    scanning=true
    try{
      const {targetInfos}=await client.send('Target.getTargets',{filter:[{type:'page'}]})
      if(!enabled||client.closed)return
      const pages=targetInfos.filter(t=>t.type==='page'&&isHome(t.url))
      for (const view of views.values()) if(!pages.some(t=>t.targetId===view.id))drop(view)
      for(const t of pages){
        if(views.has(t.targetId))continue
        const v={id:t.targetId,revision:0}
        invalidate(v)
        views.set(v.id,v)
        schedule(v)
      }
      nextScan=Date.now()+3000
    }catch{ nextScan=Date.now()+1000 }
    finally{scanning=false}
  }
  function update(want, info){
    meta=info
    if(enabled!==want){
      enabled=want
      nextScan=0
      // Grant changes do not navigate the page. Dispose in the same world,
      // even on Chromium builds that allocate a new world on each call.
      for(const v of views.values()){
        v.revision++
        v.next=0
        v.failures=0
        v.state='waiting'
        v.sent=null
      }
    }
    if(enabled&&!scanning&&Date.now()>=nextScan)void scan()
    for(const v of views.values())schedule(v)
    const states=Array.from(views.values(),v=>v.state)
    if(!enabled)return 'waiting'
    return ['active','searching',...paused].find(s=>states.includes(s)) || 'waiting'
  }
  return {update}
}
module.exports={sidebar}
