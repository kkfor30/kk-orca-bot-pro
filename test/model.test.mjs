import {test} from 'node:test'
import assert from 'node:assert/strict'
import M from '../src/model.js'

const entries = ['local/bot','remote/group/chat','remote/bot'].map((key, index) => ({key, index, name:'同名'}))
const keys = group => group.bots.map(bot => bot.key)

test('面板可按设备或名称自然排序，同设备保留手动顺序，未识别设备排最后', () => {
  const members = [
    {key:'x', host:'', displayName:'项目10'}, {key:'a', host:'PC10', displayName:'项目2'}, {key:'b', host:'pc2', displayName:'项目1'},
    {key:'c', host:'PC2', displayName:'项目3'}, {key:'d', host:'pc10', displayName:'项目4'}
  ]
  const order = mode => M.managerOrder(members, mode).map(row => row.key).join('')
  assert.equal(order('device'), 'bcadx')
  assert.equal(order('name'), 'bacdx')
  assert.equal(order('category'), 'xabcd')
})

test('移动的条目排到文件夹末尾，之后新增的条目排在文件夹外', () => {
  let cfg = M.addGroup(M.emptyConfig(), '办公', 'g-work')
  for (const e of entries) cfg = M.moveBot(cfg, entries, e.key, 'g-work')
  cfg = M.moveBot(cfg, entries, 'local/bot', 'g-work')
  const [work, loose] = M.layout(cfg, [...entries, {key:'local/new', index:0, name:'新建'}])
  assert.deepEqual(keys(work), ['remote/group/chat','remote/bot','local/bot'])
  assert.deepEqual([loose.id, ...keys(loose)], [M.UNGROUPED, 'local/new'])
})

test('移动可见条目时，隐藏和暂时离线的条目保留原位置', () => {
  let cfg = M.addGroup(M.emptyConfig(), '办公', 'g-work')
  for (const e of entries) cfg = M.moveBot(cfg, entries, e.key, 'g-work')
  cfg = M.setHidden(cfg, 'remote/group/chat', true)
  cfg = M.moveBot(cfg, M.includeOffline(cfg, entries.slice(0, 1)), 'local/bot', 'g-work')
  assert.deepEqual(keys(M.layout(cfg, entries)[0]), ['remote/bot','local/bot'])
  assert.deepEqual(keys(M.layout(cfg, entries, true)[0]), ['remote/group/chat','remote/bot','local/bot'])
})

test('配置里有重复、缺失或类型不对的内容时，只留下有效部分', () => {
  for (const junk of [null, 42, 'x', [], {groups:'nope', assign:[]}]) assert.deepEqual(M.normalizeConfig(junk), M.emptyConfig())
  const cfg = M.normalizeConfig({groups:[{id:'g-a', name:'A'}, {id:'g-a', name:'dup'}, {id:M.UNGROUPED}], assign:{k:'g-a', j:'missing'}, collapsed:{'g-a':true, zz:true}})
  assert.deepEqual(cfg.groups.map(g => g.name), ['A'])
  assert.deepEqual(cfg.assign, {k:'g-a'})
  assert.deepEqual(cfg.collapsed, {'g-a':true})
})
