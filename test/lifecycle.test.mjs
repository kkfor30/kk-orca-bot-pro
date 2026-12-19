import {test} from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {setImmediate as settled} from 'node:timers/promises'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import {pathToFileURL} from 'node:url'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const {sidebar}=require('../src/sidebar.cjs')
const {EXE}=require('../src/windows.cjs')
const {sessionGate}=require('../plugin/session-gate.cjs')
const {version}=require('../package.json')
const home=pathToFileURL(path.join(path.dirname(EXE),'resources','app.asar','out','renderer','index.html')).href
const info={version:'1.4.313',labels:{}}
test('插件进程在删除登记前退出，新进程可在同一窗口内恢复，损坏的运行记录不放行', t=>{
  const root=fs.mkdtempSync(path.join(process.env.ORCA_GROUPS_TEST_TMP||os.tmpdir(),'obg-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const runtime=path.join(root,'orca-runtime.json')
  fs.writeFileSync(runtime,'{"pid":22}')
  const alive=new Set([22,23,24,25])
  const gate=sessionGate(root,22,x=>alive.has(x))
  const owner={pid:22,supervisor:23,mode:'plugin',version,session:'c'.repeat(48)}
  assert.ok(gate.publish(owner,'waiting'))
  gate.register(gate.owner(),24,version)
  assert.equal(gate.granted(owner,version),true)
  alive.delete(24)
  assert.equal(gate.granted(owner,version),false)
  const off=gate.register(gate.owner(),25,version)
  assert.equal(gate.granted(owner,version),true)
  assert.equal(gate.granted(owner,'0.0.1'),false)
  fs.writeFileSync(runtime,'{}')
  assert.equal(gate.granted(owner,version),false)
  fs.writeFileSync(runtime,'{"pid":22}')
  off()
  assert.equal(gate.granted(owner,version),false)
  gate.register(gate.owner(),25,version)
  alive.delete(23)
  assert.equal(gate.granted(owner,version),false)
  gate.close(owner)
})
function desktop(onUpdate) {
  const client=new EventEmitter(), windows=new Map()
  const add=id=>windows.set(id,{active:false,context:1,down:false})
  const reload=id=>{
    const w=windows.get(id)
    w.active=false
    w.context++
    client.emit('Page.loadEventFired',{},id)
  }
  client.send=async (name,p={},id)=>{
    if(name==='Target.getTargets')return {targetInfos:Array.from(windows.keys(),targetId=>({targetId,type:'page',url:home}))}
    if(name==='Target.attachToTarget') return {sessionId:p.targetId}
    const win=windows.get(id)
    if(!win||win.down)throw Error('gone')
    if(name==='Page.enable')return {}
    if(name==='Page.getFrameTree')return {frameTree:{frame:{url:home,id}}}
    if(name==='Page.createIsolatedWorld')return {executionContextId:win.context}
    if(name!=='Runtime.evaluate'||p.contextId!==win.context)throw Error('stale')
    const exp=p.expression
    let value
    if(exp.startsWith('(function inspectSidebar('))value=win.probe||'ready'
    else if(exp.includes('/* Orca Bot Groups for Windows'))win.active=true
    else if(exp.includes('?.pulse'))value=win.active?{active:!win.beforePaint&&!win.search,searching:!!win.search,reason:win.reason,updateRequest:win.request}:undefined
    else if(exp.includes('?.dispose'))win.active=false
    return {result:{value}}
  }
  const controller=sidebar(client,()=>{},onUpdate)
  const tick=async (enabled,meta=info)=>{const state=controller.update(enabled,meta);await settled();return state}
  return {add,windows,reload,tick,client}
}
test('侧栏只转发本次提示中的版本号，停用后不受理更新',async()=>{
  const calls=[], d=desktop(version=>calls.push(version))
  const meta={...info,update:{version:'0.5.0-beta.10',state:'available'}}
  d.add('a')
  await d.tick(true,meta)
  const w=d.windows.get('a')
  w.request='https://invalid.example'
  await d.tick(true,meta)
  assert.deepEqual(calls,[])
  w.request=meta.update.version
  await d.tick(true,meta)
  await d.tick(false,meta)
  assert.deepEqual(calls,[meta.update.version])
})
test('新版本也先检查界面，未展开、原生文件夹和异常列表不注入，结构恢复后自动加载',async()=>{
  const d=desktop(), future={version:'9.99.0',labels:{}}
  d.add('a')
  const w=d.windows.get('a')
  for(const state of ['waiting','searching','native','occupied','incompatible']){
    w.probe=state
    await d.tick(true,future)
    assert.equal(await d.tick(true,future),state)
    assert.equal(w.active,false)
  }
  w.probe='ready'
  await d.tick(true,future)
  assert.equal(await d.tick(true,future),'active')
  w.reason='native'
  w.probe='native'
  await d.tick(true,future)
  assert.equal(w.active,false)
  assert.equal(await d.tick(true,future),'native')
})
test('渲染失败只撤下当前窗口，重载前不循环注入', async()=>{
  const d=desktop()
  d.add('a');d.add('b')
  await d.tick(true)
  const w=d.windows.get('a')
  w.reason='render'
  await d.tick(true)
  assert.equal(w.active,false)
  w.reason=''
  await d.tick(true)
  assert.equal(w.active,false)
  assert.equal(d.windows.get('b').active,true)
  d.reload('a')
  await d.tick(true)
  assert.equal(w.active,true)
})
test('首次渲染前不显示列表缺失，下一次绘制后报告启用',async()=>{
  const d=desktop()
  d.add('a')
  d.windows.get('a').beforePaint=true
  await d.tick(true)
  d.windows.get('a').beforePaint=false
  assert.equal(await d.tick(true),'waiting')
  assert.equal(await d.tick(true),'active')
})
test('原生搜索期间不报列表缺失，清空搜索后恢复分组',async()=>{
  const d=desktop()
  d.add('a')
  await d.tick(true)
  d.windows.get('a').search=true
  assert.equal(await d.tick(true),'active')
  assert.equal(await d.tick(true),'searching')
  d.windows.get('a').search=false
  await d.tick(true)
  assert.equal(await d.tick(true),'active')
})
test('停用期间重载，再启用时使用新页面',async()=>{
  const d=desktop()
  d.add('a')
  await d.tick(true)
  assert.equal(d.windows.get('a').active,true)
  await d.tick(false)
  assert.equal(d.windows.get('a').active,false)
  d.reload('a')
  await d.tick(false)
  await d.tick(true)
  assert.equal(d.windows.get('a').active,true)
})
test('窗口失效不会妨碍另一个窗口停用或恢复',async()=>{
  const d=desktop()
  d.add('a');d.add('b')
  await d.tick(true)
  d.windows.get('a').down=true
  await d.tick(false)
  assert.equal(d.windows.get('b').active,false)
  d.client.emit('Target.detachedFromTarget',{sessionId:'a'})
  d.windows.delete('a')
  await d.tick(true)
  assert.equal(d.windows.get('b').active,true)
})
test('控制器失联后自动移除视图、计时器和样式，正常心跳会续期', async()=>{
  const {runInNewContext}=await import('node:vm')
  let now=1000, tick
  const styles=new Set()
  const events=new Set()
  const handlers={
    addEventListener:name=>events.add(name),removeEventListener:name=>events.delete(name)
  }
  const document={...handlers,head:{appendChild:s=>styles.add(s)},
    body:{classList:{contains:()=>false,remove:()=>{}}},
    querySelector:()=>null,
    createElement:()=>({setAttribute(){},remove(){styles.delete(this)}})}
  const win={...handlers,localStorage:{getItem:()=>null}}
  const source=fs.readFileSync(new URL('../dist/sidebar.js',import.meta.url),'utf8')
  runInNewContext(source,{
    document,window:win,navigator:{platform:'Win32'},Date:{now:()=>now},
    requestAnimationFrame:()=>{},setInterval:fn=>{tick=fn;return fn},
    clearInterval:()=>{tick=null}
  })
  assert.equal(styles.size,2)
  now+=10000
  win.__orcaBotGroups.pulse()
  now+=6500
  tick()
  assert.ok(win.__orcaBotGroups)
  now+=10000
  tick()
  assert.equal(win.__orcaBotGroups,undefined)
  assert.equal(tick,null)
  assert.equal(styles.size,0)
  assert.equal(events.size,0)
})

test('两个窗口按顺序操作时，折叠保留其他窗口的归类，旧撤销不会覆盖新布局', async()=>{
  const {runInNewContext}=await import('node:vm')
  const key='orcaBotGroups.windows.v1'
  let data=JSON.stringify({groups:[{id:'g-work',name:'工作'}]})
  const localStorage={getItem:()=>data,setItem:(_,s)=>{data=s}}
  const source=fs.readFileSync(new URL('../dist/sidebar.js',import.meta.url),'utf8')
  // Expose the same click handler to a headless window without adding a public command.
  const entry=source.replace('window.__orcaBotGroups = {','window.__orcaBotGroups = { toggleGroup, setAll,')
  function open(){
    const listeners=new Map()
    const handlers={addEventListener:(n,f)=>listeners.set(n,f),removeEventListener:n=>listeners.delete(n)}
    const document={...handlers,head:{appendChild(){}},body:{classList:{contains:()=>false,remove:()=>{}}},
      querySelector:()=>null,createElement:()=>({setAttribute(){},remove(){}})}
    const window={...handlers,localStorage}
    runInNewContext(entry,{document,window,navigator:{platform:'Win32'},requestAnimationFrame:()=>{},setInterval:f=>f,clearInterval(){}})
    return {app:window.__orcaBotGroups,storage:()=>listeners.get('storage')?.({key,storageArea:localStorage})}
  }
  const a=open(),b=open()
  const newer=b.app.exportConfig()
  newer.groups.push({id:'g-new',name:'研发'})
  newer.assign['local/123']='g-new'
  b.app.importConfig(newer)
  // A has not yet received its queued storage event.
  a.app.toggleGroup('g-work')
  assert.equal(JSON.parse(data).assign['local/123'],'g-new')
  assert.equal(JSON.parse(data).collapsed['g-work'],true)
  b.storage()
  assert.equal(b.app.exportConfig().collapsed['g-work'],true)
  const previous=a.app.exportConfig()
  const later=b.app.exportConfig()
  later.hidden['local/123']=true
  b.app.importConfig(later)
  a.app.importConfig(previous)
  assert.equal(JSON.parse(data).hidden['local/123'],true)
  a.storage()
  assert.equal(a.app.exportConfig().hidden['local/123'],true)
  const added=b.app.exportConfig()
  added.groups.push({id:'g-last',name:'最后新增'})
  b.app.importConfig(added)
  a.app.setAll(true)
  assert.equal(JSON.parse(data).collapsed['g-last'],true)
  b.app.setAll(false)
  assert.deepEqual(JSON.parse(data).collapsed,{})
  a.app.dispose()
  b.app.dispose()
})

test('短暂文件占用容忍一次轮询，过期、显式停用或进程结束立即失效', t=>{
  const root=fs.mkdtempSync(path.join(process.env.ORCA_GROUPS_TEST_TMP||os.tmpdir(),'obg-lock-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  let now=Date.now()
  t.mock.method(Date,'now',()=>now)
  const runtime=path.join(root,'orca-runtime.json')
  fs.writeFileSync(runtime,'{"pid":42}')
  const alive=new Set([42,43,44])
  const gate=sessionGate(root,42,p=>alive.has(p))
  const owner={pid:42,supervisor:43,session:'d'.repeat(48),mode:'plugin',version}
  gate.publish(owner,'active')
  const revoke=gate.register(gate.owner(),44,version)
  assert.equal(gate.granted(owner,version),true)
  const read=fs.readFileSync,rename=fs.renameSync
  let occupied=true
  t.mock.method(fs,'readFileSync',(name,...args)=>{
    if(occupied && name===runtime)throw Object.assign(Error(),{code:'EBUSY'})
    return read(name,...args)
  })
  t.mock.method(fs,'renameSync',(from,to)=>{
    if(occupied && to.endsWith('desktop-42.json'))throw Object.assign(Error(),{code:'EPERM'})
    return rename(from,to)
  })
  now+=850
  assert.equal(gate.publish(owner,'active'),false)
  assert.equal(gate.granted(owner,version),true)
  const cold=sessionGate(root,42,p=>alive.has(p))
  assert.equal(cold.scoped(),false)
  revoke()
  assert.equal(gate.granted(owner,version),false)
  now+=2500
  assert.equal(gate.scoped(),false)
  occupied=false
  assert.equal(gate.scoped(),true)
  gate.register(gate.owner(),44,version)
  occupied=true
  alive.delete(44)
  assert.equal(gate.granted(owner,version),false)
})

test('左栏连续切换遵循分组顺序，跳过折叠项，输入时不接管按键', async()=>{
  const {runInNewContext}=await import('node:vm')
  const source=fs.readFileSync(new URL('../dist/sidebar.js',import.meta.url),'utf8')
  const switches=[]
  let active=0, tab=null
  const composer={tagName:'DIV',closest:s=>s.includes('ProseMirror')||s.includes('contenteditable')?composer:null}
  const listeners={addEventListener(){},removeEventListener(){}}
  const document={...listeners,head:{appendChild(){}},body:{classList:{contains:()=>true,remove(){}}},
    querySelector:()=>null,createElement:()=>({setAttribute(){},remove(){}})}
  const list={isConnected:true,style:{},closest:()=>null,tagName:'DIV',
    getClientRects:()=>[{}],focus:()=>{document.activeElement=list},
    hasAttribute:()=>tab!==null,getAttribute:()=>tab,setAttribute:(_,v)=>{tab=v},removeAttribute:()=>{tab=null}}
  const rows=[0,1,2,3,4].map(i=>{
    const surface={tagName:'DIV',closest:()=>null,hasAttribute:()=>active===i,
      click(){active=i; switches.push(i);document.activeElement=composer}}
    return {surface,hasAttribute:n=>n==='data-index',getAttribute:()=>String(i),scrollIntoView(){},
      querySelector:s=>s.includes('sidebar-entry')?{getAttribute:()=>'local/'+i}:s.includes('card-surface')?surface:null}
  })
  const body={parentElement:list,isConnected:true,children:rows,contains:n=>rows.some(r=>r.surface===n),
    querySelectorAll:()=>[],removeAttribute(){}}
  const data={groups:[{id:'g-a',name:'A'},{id:'g-b',name:'B'}],assign:{'local/1':'g-b','local/3':'g-a','local/0':'g-a'},
    collapsed:{'g-b':true},order:{'g-a':['local/0','local/3']}}
  const window={...listeners,body,localStorage:{getItem:()=>JSON.stringify(data)}}
  const script=source.replace('window.__orcaBotGroups = {','container=window.body;window.__orcaBotGroups = {')
  runInNewContext(script,{window,document,navigator:{platform:'Win32'},setInterval:()=>1,clearInterval(){},requestAnimationFrame(){}})
  document.activeElement=rows[0].surface
  const api=window.__orcaBotGroups
  api.step('down'); api.step('down'); api.step('down')
  document.activeElement=composer
  api.step('up')
  assert.deepEqual(switches,[3,2,4])
  api.dispose()
  assert.equal(tab,null)
})
