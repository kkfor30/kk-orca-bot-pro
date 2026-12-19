import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {setImmediate as settle} from 'node:timers/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import helpers from '../src/compatibility.js'
import model from '../src/model.js'

const {inspectSidebar, checkSidebarLayout, readStoredLayout}=helpers
function row(key,i,clickable=true) {
  const card={getAttribute:()=>key,querySelector:()=>clickable?{}:null}
  return {hasAttribute:k=>k==='data-index',getAttribute:()=>String(i),querySelectorAll:()=>[card]}
}
function fixture() {
  const body={children:[row('local/bot',0),row('remote/group/chat',1)],hasAttribute:()=>false}
  const list={children:[body],closest:()=>true,hasAttribute:()=>false,querySelectorAll:()=>body.children}
  const doc={head:{},body:{},documentElement:{classList:{contains:()=>true}},
    querySelector:()=>null,querySelectorAll:()=>[list]}
  return {doc,list,body}
}
test('只读检测不依赖旧样式类名、条目名称或头像，虚拟滚动可跳行',()=>{
  const {doc,body}=fixture()
  body.children.push(row('new-entry',15))
  const result=inspectSidebar(doc)
  assert.equal(result.state,'ready')
  assert.equal(result.body,body)
  assert.equal(inspectSidebar({...doc,querySelectorAll:()=>[]}).state,'waiting')
  assert.equal(inspectSidebar({...doc,querySelector:s=>s.includes('search')?{value:'abc'}:null}).state,'searching')
})
test('原生文件夹、其他实例、聊天列表、重复条目、半匹配和歧义列表全部让位',()=>{
  const {doc,list,body}=fixture()
  assert.equal(inspectSidebar({...doc,querySelector:s=>s.includes('folder')}).state,'native')
  assert.equal(inspectSidebar({...doc,querySelector:s=>s.includes('data-obg-c')}).state,'occupied')
  assert.equal(inspectSidebar({...doc,querySelectorAll:()=>[list,list]}).state,'incompatible')
  assert.equal(inspectSidebar({...doc,querySelectorAll:()=>[{...list,hasAttribute:()=>true,getAttribute:()=>''}]}).state,'waiting')
  for(const bad of [row('other',2,false),row('local/bot',3),row('  ',4),row('test',1),row('a\nb',5)]){
    body.children.push(bad)
    assert.equal(inspectSidebar(doc).state,'incompatible')
    body.children.pop()
  }
  list.closest=()=>null
  assert.equal(inspectSidebar(doc).state,'incompatible')
})
test('还没有 Bot 时的新建按钮和引导卡只算等待，不提示分组已暂停',()=>{
  const {doc,list,body}=fixture()
  body.children=[{hasAttribute:()=>false}]
  list.querySelectorAll=()=>[]
  assert.equal(inspectSidebar(doc).state,'waiting')
  list.querySelectorAll=()=>[{}]
  assert.equal(inspectSidebar(doc).state,'incompatible')
})
test('列表上方有 Bot 分享请求时，仍能找到条目所在的容器',()=>{
  const {doc,list,body}=fixture()
  list.children.unshift({children:[{hasAttribute:()=>false}]})
  const result=inspectSidebar(doc)
  assert.equal(result.state,'ready')
  assert.equal(result.body,body)
})
test('真实 CSS 排序和单个工具栏缺一不可，不因全部隐藏误报',()=>{
  const bar={display:'flex'}, entry={order:'1001'}
  const body={display:'flex',flexDirection:'column',querySelectorAll:s=>s.includes('tools')?[bar]:[{}]}
  const ok=()=>checkSidebarLayout(body,[{bots:[{wrapper:entry}]}],x=>x)
  assert.equal(ok(),true)
  entry.order='0'
  assert.equal(ok(),false)
  assert.equal(checkSidebarLayout(body,[{bots:[]}],x=>x),true)
  bar.display='none'
  assert.equal(ok(),false)
})
test('现有分组可完整读取，未来格式和会丢失离线条目的配置拒绝降级',()=>{
  const data=model.addGroup(model.emptyConfig(),'研发','g-eng')
  data.order['g-eng']=['offline/a']
  assert.deepEqual(readStoredLayout(JSON.stringify(data),model),model.normalizeConfig(data))
  for(const other of [{version:99},{order:{lost:['offline/a']}},{groups:[]},{hidden:[]}]){
    assert.throws(()=>readStoredLayout(JSON.stringify({...data,...other}),model))
  }
})

// Drive the packaged controller's actual admission logic without starting an app.
test('版本变化与 CLI 不可用不阻止结构检测，PID 及插件开关始终优先', async()=>{
  const main=readFileSync(new URL('../launch.cjs',import.meta.url),'utf8')
  for (const mode of ['standalone','plugin']) {
    for (const version of ['1.4.313','1.4.999','2.0.0-beta.1','']) {
      let scoped=true, ticket=false, tick, allowed
      const gate={scoped:()=>scoped,granted:()=>ticket,publish:()=>true}
      const modules={
        'node:fs':{appendFileSync(){},fstatSync:()=>({mode:0x1000}),writeSync(fd,marker){assert.equal(fd,2);assert.equal(marker,'OBG_READY\n')}},'node:path':path,'node:crypto':crypto,
        './package.json':{version:'test'},'./src/windows.cjs':{OrcaWindow:class {once(){}}},
        './plugin/session-gate.cjs':{sessionGate:()=>gate,running:()=>true},
        './src/runtime-info.cjs':{runtimeInfo:async()=>{if(!version)throw Error('CLI missing');return {version,labels:{}}}},
        './src/sidebar.cjs':{sidebar:()=>({update(want){allowed=want;return 'active'}})}
      }
      const process={env:{ORCA_USER_DATA_PATH:path.resolve('.')},argv:['node','test','--managed',mode,'500'],pid:999,stdin:{},stdout:{},stderr:{write(){}},once(){}}
      runInNewContext(main,{__dirname:'.',process,require:id=>modules[id],setInterval:fn=>{tick=fn}})
      await settle()
      tick()
      assert.equal(allowed,mode==='standalone')
      ticket=true
      tick()
      assert.equal(allowed,true)
      scoped=false
      tick()
      assert.equal(allowed,false)
    }
  }
})
