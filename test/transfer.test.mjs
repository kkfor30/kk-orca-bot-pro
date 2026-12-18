import test from 'node:test'
import assert from 'node:assert/strict'
import M from '../src/model.js'
import transfer from '../src/transfer.js'
import {hostLabels} from '../src/runtime-info.cjs'

const id='ad6b62aa-4502-49d4-8116-b4d7c01fd1b4'
const old='runtime:studio/'+id
const local='local/'+id
const sample=()=>{
  let c=M.addGroup(M.emptyConfig(),'研究','g-study')
  const rows=[{key:old,index:0,name:'private role'},{key:'local/offline',index:1}]
  c=M.moveBot(c,rows,old,'g-study',null)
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
test('旧版分类预设迁入公开版时保留排序和隐藏，不按别名绑定',()=>{
  const raw=transfer.pack({...sample(),seeded:true}).replaceAll('g-study','legacy-one').replaceAll(old,id)
  const {config}=transfer.unpack(raw,M,[{key:local,name:'任意名称'}])
  const gid=config.groups[0].id
  assert.equal(config.assign[local],gid)
  assert.equal(config.hidden[local],true)
  assert.equal(config.collapsed[gid],true)
  assert.deepEqual(config.order[gid],[local])
})
test('设备由 Orca 设备记录解析，无需截取 Bot 名字',()=>{
  const labels=hostLabels([{kind:'local',id:'local',machineName:'desk'},{kind:'environment',id:'wsl:lab',name:'studio'},{kind:'ssh',id:'example',name:'station'}])
  assert.deepEqual({...labels},{local:'desk','runtime:wsl%3Alab':'studio','ssh:example':'station'})
})
