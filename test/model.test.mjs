import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const M = createRequire(import.meta.url)('../src/model.js')

test('Bot 和群聊共用置顶区，切换视图、排序、折叠和取消都保留原分类与位置', () => {
  const entries=['local/a','runtime:other/group:x','local/b'].map((key,index)=>
    ({key,rawKey:key,host:key.startsWith('local/')?'desk':'studio',index}))
  const base=M.normalizeConfig({groups:[{id:'g-a',name:'工作'}],assign:{'local/b':'g-a','local/a':'g-a'},
    order:{'g-a':['local/b','local/a']},collapsed:{'g-a':true}})
  const two=M.setPinned(M.setPinned(base,'local/a',true),'runtime:other/group:x',true)
  const sorted=M.setPinned(two,'local/a',true,'runtime:other/group:x')
  for(const folds of [null,new Set(['device:local'])]){
    const groups=M.sidebarLayout(sorted,entries,folds)
    assert.deepEqual(groups.map(g=>g.bots.map(b=>b.key)),[['local/a','runtime:other/group:x'],['local/b']])
    assert.equal(groups[0].id,M.PINNED)
    assert.equal(M.neighbour(groups,'local/a','down').target,'runtime:other/group:x')
    assert.equal(M.sidebarLayout(M.setCollapsed(sorted,M.PINNED,true),entries,folds)[0].collapsed,true)
  }
  const hidden=M.setHidden(sorted,'local/a',true)
  assert.equal(M.sidebarLayout(hidden,entries.slice(2),null).some(g=>g.pinned),false)
  assert.deepEqual(M.sidebarLayout(hidden,entries,null)[0].bots.map(b=>b.key),['runtime:other/group:x'])
  assert.deepEqual(M.layout(sorted,entries,true),M.layout(base,entries,true))
  assert.deepEqual(M.setPinned(M.setPinned(sorted,'local/a',false),'runtime:other/group:x',false),base)
})

test('置顶备份跨设备匹配，兼容无置顶字段的旧备份并拒绝损坏的顺序', () => {
  const {pack,unpack}=createRequire(import.meta.url)('../src/transfer.js')
  const {readStoredLayout}=createRequire(import.meta.url)('../src/compatibility.js')
  const id='12345678-1234-1234-1234-123456789012'
  const legacy=M.emptyConfig()
  delete legacy.pinned
  assert.deepEqual(unpack(pack(legacy),M,[]).config.pinned,[])
  const pins=M.setCollapsed(M.setPinned(M.emptyConfig(),'local/'+id,true),M.PINNED,true)
  const {config,matched}=unpack(pack(pins),M,[{key:'runtime:other/'+id}])
  assert.equal(matched,1)
  assert.deepEqual(config.pinned,['runtime:other/'+id])
  assert.equal(config.collapsed[M.PINNED],true)
  const broken={...pins,pinned:['dup','dup']}
  assert.throws(()=>unpack(pack(broken),M,[]))
  assert.throws(()=>readStoredLayout(JSON.stringify(broken),M))
})

test('设备视图跨分类收集 Bot 和群聊，保留组内顺序及隐藏项，折叠和导航独立', () => {
  const items = ['local/b','runtime:other/x','local/a','runtime:other/group:y','local/h'].map((key,index) =>
    ({key,rawKey:key,host:key.startsWith('local/')?'desk':'studio',index}))
  const config = M.normalizeConfig({
    groups:[{id:'g-a',name:'A'},{id:'g-b',name:'B'}],
    assign:{'local/a':'g-a','local/b':'g-a','runtime:other/x':'g-a','runtime:other/group:y':'g-b'},
    order:{'g-a':['local/a','runtime:other/x','local/b']}, hidden:{'local/h':true}, collapsed:{'g-a':true}
  })
  const before = JSON.stringify(config)
  const categories = M.layout(config,items)
  const byHost = M.deviceLayout(categories,new Set(['device:local']))
  assert.deepEqual(byHost.map(g=>[g.name,g.collapsed,g.bots.map(b=>b.key)]),[
    ['desk',true,['local/a','local/b']],['studio',false,['runtime:other/x','runtime:other/group:y']]
  ])
  assert.equal(M.neighbour(byHost,null,'down').target,'runtime:other/x')
  assert.equal(M.neighbour(categories,null,'down').target,'runtime:other/group:y')
  assert.equal(JSON.stringify(config),before)
})

test('设备重名时分别折叠，设备别名变更后保持原折叠状态', () => {
  const bots=[{rawKey:'runtime:b/1',host:'远程设备'},{rawKey:'runtime:a/2',host:'远程设备'}]
  const folded=new Set(['device:runtime:b'])
  const groups=M.deviceLayout([{bots}],folded)
  assert.equal(groups.length,2)
  assert.notEqual(groups[0].name,groups[1].name)
  bots[0].host='lab'
  assert.equal(M.deviceLayout([{bots}],folded).find(g=>g.name==='lab').collapsed,true)
  assert.deepEqual(M.deviceLayout([],folded),[])
})

test('面板按设备自然排序，同设备保留手动顺序，未识别设备排最后', () => {
  const members = [
    {key:'x', host:''}, {key:'a', host:'PC10'}, {key:'b', host:'pc2'},
    {key:'c', host:'PC2'}, {key:'d', host:'pc10'}
  ]
  const keys = mode => M.managerOrder(members, mode).map(row => row.key)
  assert.deepEqual(keys('device'), ['b', 'c', 'a', 'd', 'x'])
  assert.deepEqual(keys('category'), ['x', 'a', 'b', 'c', 'd'])
})

test('面板可按显示名、提醒和原生位置独立查看同一批条目', () => {
  const members = [
    {displayName:'项目10', index:4, attention:true},
    {displayName:'项目2', index:0, attention:false},
    {displayName:'项目1', index:2, attention:true}
  ]
  const order = mode => M.managerOrder(members, mode).map(row => row.index)
  assert.deepEqual(order('name'), [2, 0, 4])
  assert.deepEqual(order('attention'), [4, 2, 0])
  assert.deepEqual(order('native'), [0, 2, 4])
  assert.deepEqual(order('category'), [4, 0, 2])
})

const names = ['Assistant', 'Writer', 'Researcher', 'Reviewer', 'Designer', 'Ops', 'Tester', 'Translator']
const entries = names.map((name, index) => ({ key: `local/${index}`, name, index }))
const seeded = () => {
  let cfg=M.addGroup(M.addGroup(M.emptyConfig(),'常用','g-pinned'),'其他','g-other')
  for (const e of entries) cfg=M.moveBot(cfg,entries,e.key,'g-other',null)
  return cfg
}
const namesOf = (g) => g.bots.map((b) => b.name)

// Assistant + Writer pinned, the rest stays in 其他.
const pinned = () => {
  let cfg = M.moveBot(seeded(), entries, 'local/0', 'g-pinned', null)
  cfg = M.moveBot(cfg, entries, 'local/1', 'g-pinned', null)
  return cfg
}

test('a clean profile starts in native order with nothing hidden', () => {
  const groups = M.layout(M.emptyConfig(), entries)
  assert.deepEqual(groups.map(g=>g.name), ['未分组'])
  assert.deepEqual(namesOf(groups[0]), names)
})

test('a bot created later lands in 未分组 at the end', () => {
  const more = entries.concat([{ key: 'local/new', name: 'New Bot', index: 0 }])
  const groups = M.layout(seeded(), more)
  const last = groups[groups.length - 1]
  assert.equal(last.id, M.UNGROUPED)
  assert.deepEqual(namesOf(last), ['New Bot'])
})

test('moveBot changes group and position, deleteGroup sends bots to 未分组', () => {
  let cfg = M.moveBot(pinned(), entries, 'local/2', 'g-pinned', 'local/0')
  let groups = M.layout(cfg, entries)
  assert.deepEqual(namesOf(groups[0]), ['Researcher', 'Assistant', 'Writer'])
  cfg = M.moveBot(cfg, entries, 'local/2', 'g-other', null)
  assert.equal(M.layout(cfg, entries)[1].bots.at(-1).name, 'Researcher')
  cfg = M.deleteGroup(cfg, 'g-pinned')
  groups = M.layout(cfg, entries)
  assert.deepEqual(groups.map((g) => g.name), ['其他', '未分组'])
  assert.deepEqual(namesOf(groups[1]), ['Assistant', 'Writer'])
})

test('add, rename, reorder groups; empty custom groups stay visible', () => {
  let cfg = M.addGroup(seeded(), '  Ops  ', 'g-x')
  cfg = M.renameGroup(cfg, 'g-x', 'Operations')
  cfg = M.moveGroup(cfg, 'g-x', -2)
  const groups = M.layout(cfg, entries)
  assert.equal(groups[0].name, 'Operations')
  assert.equal(groups[0].bots.length, 0)
  assert.deepEqual(M.moveGroup(cfg, 'g-x', -1), cfg)
  assert.deepEqual(M.renameGroup(cfg, 'g-x', '   '), cfg)
})

test('neighbour follows display order and skips collapsed groups', () => {
  let cfg = pinned()
  let groups = M.layout(cfg, entries)
  assert.deepEqual(M.neighbour(groups, 'local/0', 'down'), { target: 'local/1' })
  assert.deepEqual(M.neighbour(groups, 'local/1', 'down'), { target: 'local/2' })
  assert.deepEqual(M.neighbour(groups, 'local/0', 'up'), { boundary: true })
  cfg = M.setCollapsed(cfg, 'g-pinned', true)
  groups = M.layout(cfg, entries)
  assert.deepEqual(M.neighbour(groups, 'local/2', 'up'), { boundary: true })
  // current bot inside a collapsed group still anchors the step
  assert.deepEqual(M.neighbour(groups, 'local/0', 'down'), { target: 'local/2' })
  assert.deepEqual(M.neighbour(groups, 'local/7', 'down'), { boundary: true })
  assert.deepEqual(M.neighbour(groups, null, 'down'), { target: 'local/2' })
})

test('normalizeConfig survives junk', () => {
  for (const junk of [null, 42, 'x', [], { groups: 'nope', assign: [] }]) {
    const cfg = M.normalizeConfig(junk)
    assert.deepEqual(cfg.hidden, {})
    assert.deepEqual(cfg.groups, [])
  }
  const cfg = M.normalizeConfig({ groups: [{ id: 'g-a', name: 'A' }, { id: 'g-a', name: 'dup' }, { id: M.UNGROUPED }], assign: { k: 'g-a', j: 'missing' }, collapsed: { 'g-a': true, zz: true } })
  assert.deepEqual(cfg.groups.map(g=>g.name), ['A'])
  assert.deepEqual(cfg.assign, { k: 'g-a' })
  assert.deepEqual(cfg.collapsed, { 'g-a': true })
})
