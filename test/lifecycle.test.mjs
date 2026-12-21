import {test} from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {setImmediate as settled} from 'node:timers/promises'
import path from 'node:path'
import fs from 'node:fs'
import {pathToFileURL} from 'node:url'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const {sidebar}=require('../src/sidebar.cjs')
const {EXE}=require('../src/windows.cjs')
const home=pathToFileURL(path.join(path.dirname(EXE),'resources','app.asar','out','renderer','index.html')).href
const info={version:'1.4.315',labels:{}}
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
    else if(exp.includes('/* kk OrcaBot Pro for Windows'))win.active=true
    else if(exp.includes('?.pulse'))value=win.active?{active:!win.search,searching:!!win.search,reason:win.reason,updateRequest:win.request}:undefined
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
test('新版本也先检查界面，未展开、已有实例和异常列表不注入，结构恢复后自动加载',async()=>{
  const d=desktop(), future={version:'9.99.0',labels:{}}
  d.add('a')
  const w=d.windows.get('a')
  for(const state of ['waiting','searching','occupied','incompatible']){
    w.probe=state
    await d.tick(true,future)
    assert.equal(await d.tick(true,future),state)
    assert.equal(w.active,false)
  }
  w.probe='ready'
  await d.tick(true,future)
  assert.equal(await d.tick(true,future),'active')
  w.search=true
  await d.tick(true,future)
  assert.equal(await d.tick(true,future),'searching')
  w.reason='incompatible'
  w.probe='incompatible'
  await d.tick(true,future)
  assert.equal(w.active,false)
  assert.equal(await d.tick(true,future),'incompatible')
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
test('Orca 版本过旧时撤下并说明原因，不反复加载', async()=>{
  const d=desktop()
  d.add('a')
  await d.tick(true)
  const w=d.windows.get('a')
  w.reason='old'
  await d.tick(true)
  w.reason=''
  assert.equal(await d.tick(true),'old')
  assert.equal(await d.tick(true),'old')
  assert.equal(w.active,false)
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
// Runs the built bundle in a window that has storage and events but no Bots list yet.
async function headless(data={}, clock={now:Date.now()}) {
  const {runInNewContext}=await import('node:vm')
  const styles=new Set(), events=new Map()
  const handlers={addEventListener:(name,f)=>events.set(name,f),removeEventListener:name=>events.delete(name)}
  const node=()=>({dataset:{},style:{},setAttribute(){},addEventListener(){},appendChild(){},remove(){styles.delete(this)}})
  const document={...handlers,documentElement:{classList:{contains:()=>true}},head:{appendChild:s=>styles.add(s)},body:{},
    querySelector:()=>null,querySelectorAll:()=>[],createElement:node}
  const localStorage={getItem:k=>data[k]??null,setItem:(k,v)=>{data[k]=v},removeItem:k=>{delete data[k]}}
  // Like a browser: this window hears its own storage events too.
  const window={...handlers,localStorage,dispatchEvent:e=>events.get(e.type)?.(e)}
  const timer={}
  const source=fs.readFileSync(new URL('../dist/sidebar.js',import.meta.url),'utf8')
    .replace('window.__orcaBotGroups = {','window.__orcaBotGroups = { saveConfig, store, M, read:()=>({cfg,home,layout}),')
  const refused=runInNewContext(source.trim().replace(/;$/,''),{document,window,Date:{now:()=>clock.now},
    StorageEvent:class{constructor(type,o){this.type=type;this.key=o.key}},setTimeout,clearTimeout,setInterval:f=>{timer.tick=f;return f},clearInterval:()=>{timer.tick=null}})
  return {api:window.__orcaBotGroups,window,styles,events,timer,refused}
}
const FOLDERS='orca.botSidebarFolders.v1', HOME='orcaBotGroups.home.v1'
const stored=()=>JSON.stringify({folders:[{id:'w',name:'工作',icon:'Code',color:'#3786ea',folded:false,keys:['local/1','runtime:x/2']}],loose:['local/3']})

test('控制器失联后自动移除视图、计时器和样式，正常心跳会续期', async()=>{
  const clock={now:1000}, w=await headless({},clock)
  assert.equal(w.styles.size,1)
  clock.now+=10000
  w.api.pulse()
  clock.now+=6500
  w.timer.tick()
  assert.ok(w.window.__orcaBotGroups)
  clock.now+=10000
  w.timer.tick()
  assert.equal(w.window.__orcaBotGroups,undefined)
  assert.equal(w.timer.tick,null)
  assert.equal(w.styles.size,0)
  assert.equal(w.events.size,0)
})
test('只读取时不改动 Orca 的文件夹，数据读不懂时不加载也不写入', async()=>{
  const data={[FOLDERS]:stored()}
  const w=await headless(data)
  w.api.pulse()
  w.api.dispose()
  assert.deepEqual(data,{[FOLDERS]:stored()})
  const odd={[FOLDERS]:'{"folders":{}}'}
  assert.equal((await headless(odd)).refused,'layout')
  assert.deepEqual(odd,{[FOLDERS]:'{"folders":{}}'})
})
test('两个窗口先后操作时保留对方的改动，面板里的旧配置不会覆盖新布局', async()=>{
  const data={[FOLDERS]:stored()}
  const a=await headless(data), b=await headless(data), {M}=a.api
  const old=a.api.read().cfg
  assert.equal(b.api.saveConfig(c=>M.setHidden(c,'local/1',true)),true)
  assert.equal(a.api.saveConfig(c=>M.setPinned(c,'runtime:x/2',true)),true)
  assert.deepEqual(JSON.parse(data[FOLDERS]).folders.map(f=>[f.id,f.keys]),
    [['kk-hidden',['local/1']],['kk-pinned',['runtime:x/2']],['w',[]]])
  b.api.saveConfig(c=>M.setPinned(c,'runtime:x/2',false))
  assert.equal(a.api.saveConfig(old),false)
  assert.deepEqual(JSON.parse(data[FOLDERS]).folders.map(f=>f.id),['kk-hidden','w'])
  a.api.saveConfig(c=>M.setHidden(c,'local/1',false))
  assert.deepEqual(JSON.parse(data[FOLDERS]),JSON.parse(stored()))
})
test('设备视图停用或关闭窗口时还原用户的文件夹，下次加载再恢复设备视图', async()=>{
  const data={[FOLDERS]:stored()}
  let w=await headless(data)
  const {layout,home}=w.api.read()
  w.api.store(layout,{...home,view:'device'},['local/4'])
  const ids=()=>JSON.parse(data[FOLDERS]).folders.map(f=>f.id)
  assert.deepEqual(ids(),['kk-device:local','kk-device:runtime:x'])
  w.events.get('pagehide')()
  assert.deepEqual(JSON.parse(data[FOLDERS]),JSON.parse(stored()))
  w=await headless(data)
  assert.deepEqual(ids(),['kk-device:local','kk-device:runtime:x'])
  w.api.dispose()
  assert.deepEqual(JSON.parse(data[FOLDERS]),JSON.parse(stored()))
  assert.equal(JSON.parse(data[HOME]).view,'device')
})
test('「已隐藏」运行时收起并放在最前，被 Orca 展开后重新收起，停用后回到最后', async()=>{
  const data={[FOLDERS]:stored()}
  const a=await headless(data), {M}=a.api
  const shown=()=>JSON.parse(data[FOLDERS]).folders.map(f=>[f.id,f.folded])
  a.api.saveConfig(c=>M.setHidden(c,'local/1',true))
  assert.deepEqual(shown(),[['kk-hidden',true],['w',false]])
  const opened=JSON.parse(data[FOLDERS])
  opened.folders[0].folded=false
  data[FOLDERS]=JSON.stringify(opened)
  a.events.get('storage')({key:FOLDERS})
  assert.deepEqual(shown(),[['kk-hidden',true],['w',false]])
  a.api.dispose()
  assert.deepEqual(shown(),[['w',false],['kk-hidden',true]])
  const b=await headless(data)
  assert.deepEqual(shown(),[['kk-hidden',true],['w',false]])
  b.api.saveConfig(c=>M.setHidden(c,'local/1',false))
  assert.deepEqual(JSON.parse(data[FOLDERS]),JSON.parse(stored()))
})
test('另一个窗口改过归属的隐藏条目，恢复时回到新位置', async()=>{
  const data={[FOLDERS]:stored()}
  const a=await headless(data), b=await headless(data), {M}=a.api
  a.api.saveConfig(c=>M.setHidden(c,'local/1',true))
  b.api.pulse()
  a.api.saveConfig(c=>({...c,assign:{...c.assign,'local/1':undefined},order:{...c.order,'g-w':['runtime:x/2'],[M.UNGROUPED]:['local/3','local/1']}}))
  b.api.saveConfig(c=>M.setHidden(c,'local/1',false))
  const {folders,loose}=JSON.parse(data[FOLDERS])
  assert.deepEqual([folders[0].keys,loose],[['runtime:x/2'],['local/3','local/1']])
})
test('设备视图里稍后查到的设备名会替换「远程设备」，并留给下次启动', async()=>{
  const data={[FOLDERS]:stored()}
  const w=await headless(data), {layout,home}=w.api.read()
  w.api.store(layout,{...home,view:'device'},[])
  const names=()=>JSON.parse(data[FOLDERS]).folders.map(f=>f.name)
  assert.deepEqual(names(),['本机','远程设备'])
  w.api.setRuntime({version:'1.4.315',labels:{local:'desk','runtime:x':'studio'}})
  assert.deepEqual(names(),['desk','studio'])
  w.api.setRuntime({version:'1.4.315',labels:{}})
  assert.deepEqual(names(),['desk','studio'])
  assert.equal(JSON.parse(data[HOME]).labels['runtime:x'],'studio')
})
test('存储已满时保留原布局，不当作已保存', async()=>{
  const data={[FOLDERS]:stored()}
  const w=await headless(data), {M}=w.api
  w.window.localStorage.setItem=(k,v)=>{if(k===FOLDERS)throw Error('QuotaExceededError');data[k]=v}
  assert.equal(w.api.saveConfig(c=>M.setHidden(c,'local/1',true)),false)
  assert.equal(data[FOLDERS],stored())
  assert.equal(w.api.read().cfg.hidden['local/1'],undefined)
  const {layout,home}=w.api.read()
  assert.equal(w.api.store(layout,{...home,view:'device'},[]),false)
  assert.deepEqual(data,{[FOLDERS]:stored()})
})
for(const quit of [true,false])test('从设备视图'+(quit?'退出':'切回文件夹')+'时写入失败，用户的文件夹仍可找回', async()=>{
  const data={[FOLDERS]:stored()}
  let w=await headless(data)
  const {layout,home}=w.api.read()
  w.api.store(layout,{...home,view:'device'},[])
  w.window.localStorage.setItem=(k,v)=>{if(k===FOLDERS)throw Error('QuotaExceededError');data[k]=v}
  if(quit)w.api.dispose()
  else assert.equal(w.api.store(layout,{...home,view:'folder'},[]),false)
  w=await headless(data)
  w.api.dispose()
  assert.deepEqual(JSON.parse(data[FOLDERS]),JSON.parse(stored()))
})

test('1.4.315 停用工具时恢复未分组列表和已隐藏文件夹', async()=>{
  const data={[FOLDERS]:stored()}, w=await headless(data)
  w.api.setRuntime(info)
  w.api.saveConfig(c=>w.api.M.setPinned(c,'local/1',true))
  w.api.saveConfig(c=>w.api.M.setHidden(c,'runtime:x/2',true))
  const shown=()=>JSON.parse(data[FOLDERS]).folders.map(f=>f.id)
  assert.deepEqual(shown(),['kk-hidden','kk-pinned','w','kk-loose'])
  w.api.dispose()
  assert.deepEqual(shown(),['kk-pinned','w','kk-hidden'])
  assert.deepEqual(JSON.parse(data[FOLDERS]).loose,['local/3'])
})
