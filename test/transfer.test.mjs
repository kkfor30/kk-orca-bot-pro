import test from 'node:test'
import assert from 'node:assert/strict'
import M from '../src/model.js'
import transfer from '../src/transfer.js'

const id='ad6b62aa-4502-49d4-8116-b4d7c01fd1b4'
const old='runtime:studio/'+id
const local='local/'+id
const sample=()=>{
  let c=M.addGroup(M.emptyConfig(),'研究','g-study')
  const rows=[{key:old,index:0,name:'private role'},{key:'local/offline',index:1}]
  c=M.moveBot(c,rows,old,'g-study')
  c=M.setHidden(c,old,true)
  return M.setCollapsed(c,'g-study',true)
}
test('换机后按唯一标识匹配，排序、隐藏和离线项一并保留',()=>{
  const raw=transfer.pack(sample())
  assert.ok(!raw.includes('private role'))
  const {config,matched,missing}=transfer.unpack(raw,M,[{key:local}])
  assert.deepEqual([matched,missing],[1,1])
  assert.deepEqual(config.order['g-study'],[local])
  assert.deepEqual(config.order[M.UNGROUPED],['local/offline'])
  assert.equal(config.hidden[local],true)
  assert.equal(config.collapsed['g-study'],true)
  assert.equal(config.assign[local],'g-study')
})
test('相同 ID 出现在多台主机时不跨设备猜测',()=>{
  const raw=transfer.pack(sample())
  const {config,matched}=transfer.unpack(raw,M,[{key:local},{key:'runtime:new/'+id}])
  assert.equal(matched,0)
  assert.ok(config.hidden[old])
  assert.ok(!config.hidden[local])
})
test('损坏、未知版本、自带无效键的备份不会覆盖分类',()=>{
  const raw=transfer.pack(sample())
  const unsafe=JSON.parse(raw)
  unsafe.config.hidden=JSON.parse('{"__proto__":true}')
  for(const bad of ['{}',raw.replace('"schema": 1','"schema": 3'),raw.replaceAll('g-study','constructor'),JSON.stringify(unsafe)]) {
    assert.throws(()=>transfer.unpack(bad,M,[]))
  }
})
test('置顶也能跨设备恢复，兼容没有置顶字段的旧备份，重复的置顶项视为损坏',()=>{
  const {pinned,...older}=M.emptyConfig()
  assert.deepEqual(transfer.unpack(transfer.pack(older),M,[]).config.pinned,[])
  const pins=M.setCollapsed(M.setPinned(M.emptyConfig(),old,true),M.PINNED,true)
  const {config,matched}=transfer.unpack(transfer.pack(pins),M,[{key:local}])
  assert.equal(matched,1)
  assert.deepEqual(config.pinned,[local])
  assert.equal(config.collapsed[M.PINNED],true)
  assert.throws(()=>transfer.unpack(transfer.pack({...pins,pinned:['dup','dup']}),M,[]))
})
