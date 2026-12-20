import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {setImmediate as settle} from 'node:timers/promises'
import path from 'node:path'
import helpers from '../src/compatibility.js'
import model from '../src/model.js'

const {inspectSidebar, readStoredLayout}=helpers
function fixture() {
  const slot={hasAttribute:name=>name==='data-bot-sidebar-list-slot'}
  const list={rows:1,parentElement:slot,hasAttribute:()=>false,getAttribute:()=>null,querySelector(){return this.rows?{}:null}}
  const doc={head:{},body:{},documentElement:{classList:{contains:()=>true}},querySelector:()=>null,querySelectorAll:()=>[list]}
  return {doc,list}
}
test('列表有条目或文件夹即可启用，搜索、折叠和还没有 Bot 时等待',()=>{
  const {doc,list}=fixture()
  assert.equal(inspectSidebar(doc).state,'ready')
  assert.equal(inspectSidebar(doc).list,list)
  assert.equal(inspectSidebar({...doc,querySelectorAll:()=>[]}).state,'waiting')
  assert.equal(inspectSidebar({...doc,querySelector:s=>s.includes('search')?{value:'abc'}:null}).state,'searching')
  assert.equal(inspectSidebar({...doc,documentElement:{classList:{contains:()=>false}}}).state,'missing')
  list.rows=0
  assert.equal(inspectSidebar(doc).state,'waiting')
})
test('已有其他实例、列表有歧义或结构变化时不加载，独立聊天窗口的列表不算',()=>{
  const {doc,list}=fixture()
  const other={...doc,querySelector:s=>s.includes('data-obg-style')?{}:null}
  assert.equal(inspectSidebar(other).state,'occupied')
  assert.equal(inspectSidebar(other,true).state,'ready')
  assert.equal(inspectSidebar({...doc,querySelectorAll:()=>[list,list]}).state,'incompatible')
  const chat={...list,hasAttribute:()=>true,getAttribute:()=>''}
  assert.equal(inspectSidebar({...doc,querySelectorAll:()=>[chat]}).state,'waiting')
  assert.equal(inspectSidebar({...doc,querySelectorAll:()=>[chat,list]}).state,'ready')
  list.parentElement={hasAttribute:()=>false}
  assert.equal(inspectSidebar(doc).state,'incompatible')
})
test('现有分组可完整读取，未来格式和会丢失离线条目的配置拒绝降级',()=>{
  const data=model.addGroup(model.emptyConfig(),'研发','g-eng')
  data.order['g-eng']=['offline/a']
  assert.deepEqual(readStoredLayout(JSON.stringify(data),model),model.normalizeConfig(data))
  for(const other of [{version:99},{order:{lost:['offline/a']}},{groups:[]},{hidden:[]},{pinned:['dup','dup']}]){
    assert.throws(()=>readStoredLayout(JSON.stringify({...data,...other}),model))
  }
})

// Drives the real controller without starting Orca.
async function controller(runtimeInfo) {
  const main=readFileSync(new URL('../launch.cjs',import.meta.url),'utf8')
  const state={owned:true,now:1e6}
  let tick
  const modules={
    'node:fs':{appendFileSync(){},fstatSync:()=>({mode:0x1000}),writeSync(fd,marker){assert.equal(fd,2);assert.equal(marker,'OBG_READY\n')}},'node:path':path,
    './package.json':{version:'test'},'./src/windows.cjs':{OrcaWindow:class {once(){}}},
    './plugin/session-gate.cjs':{profileGate:()=>()=>state.owned,running:()=>true},
    './src/runtime-info.cjs':{runtimeInfo},
    './src/sidebar.cjs':{sidebar:()=>({update(want,info){state.shown=want;state.info=info;return 'active'}})}
  }
  const process={env:{ORCA_USER_DATA_PATH:path.resolve('.'),KK_SIDEBAR_NO_UPDATE:'1'},argv:['node','test','--managed','500'],stdin:{},stdout:{},stderr:{write(){}},exit(){throw Error('exit')}}
  runInNewContext(main,{__dirname:'.',process,require:id=>modules[id],setInterval:fn=>{tick=fn},Date:{now:()=>state.now}})
  state.step=async()=>{await settle();state.now+=5000;tick()}
  return state
}
test('查不到 Orca 版本也照常显示，资料改由其他进程使用时撤下', async()=>{
  const c=await controller(async()=>{throw Error('CLI missing')})
  await c.step()
  assert.equal(c.shown,true)
  c.owned=false
  await c.step()
  assert.equal(c.shown,false)
})
test('启动时没查到设备名会继续查，查到后不再查，也不会被空结果覆盖', async()=>{
  const replies=[{version:'1.4.315',labels:{}},{version:'',labels:{}},{version:'1.4.315',labels:{local:'desk','runtime:a':'studio'}}]
  let calls=0
  const c=await controller(async()=>replies[calls++])
  await c.step()
  assert.equal(c.info.version,'1.4.315')
  await c.step()
  assert.equal(c.info.version,'1.4.315')
  await c.step()
  assert.equal(c.info.labels['runtime:a'],'studio')
  await c.step();await c.step()
  assert.equal(calls,3)
})
