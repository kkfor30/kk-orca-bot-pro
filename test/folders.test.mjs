import {test} from 'node:test'
import assert from 'node:assert/strict'
import F from '../src/folders.js'
import M from '../src/model.js'

const L = {folders:[
  {id:'a1', name:'工作', icon:{type:'emoji', emoji:'💼'}, color:'#3786ea', folded:true, keys:['local/1','runtime:x/2','local/3'], later:'kept'},
  {id:'b2', name:'图片', icon:{type:'image', src:'data:image/png;base64,AA', source:'upload'}, folded:false, keys:['local/4','runtime:y/5']}], loose:['local/6','local/7'], more:1}
const start = (layout = L, home = F.readHome(null)) => F.open(layout, home)
// One change made in the sidebar or the manager, read back from what was stored.
function change(state, edit) {
  const after = edit(state.cfg), layout = F.toLayout(state.layout, state.cfg, after)
  const home = F.readHome(JSON.stringify(F.learn(state.home, after, layout)))
  return F.open(F.read(F.write(layout)), home)
}
const ids = s => s.layout.folders.map(f => f.id)
const keys = (s, id) => F.keysOf(s.layout, id)

test('没有改动时原样写回，图标、颜色、未知字段都不变', () => {
  const s = start()
  assert.deepEqual(F.toLayout(s.layout, s.cfg, s.cfg), L)
  assert.equal(s.cfg.groups[0].name, '💼 工作')
})
test('隐藏和置顶各用一个官方文件夹，恢复后回到原文件夹的原位置', () => {
  let s = change(start(), c => ['runtime:x/2','local/3','local/6'].reduce((v, k) => M.setHidden(v, k, true), c))
  assert.deepEqual(ids(s), ['a1','b2',F.HIDE])
  assert.deepEqual(keys(s, F.HIDE), ['runtime:x/2','local/3','local/6'])
  assert.equal(s.layout.folders[2].folded, true)
  assert.deepEqual(keys(s, 'a1'), ['local/1'])
  assert.deepEqual(s.layout.loose, ['local/7'])
  s = change(s, c => M.setPinned(c, 'local/4', true))
  assert.deepEqual(ids(s), [F.PIN,'a1','b2',F.HIDE])
  s = change(s, c => M.setPinned(c, 'local/4', false))
  assert.deepEqual(keys(s, 'b2'), ['local/4','runtime:y/5'])
  s = change(s, c => Object.keys(c.hidden).reduce((v, k) => M.setHidden(v, k, false), c))
  assert.deepEqual(ids(s), ['a1','b2'])
  assert.deepEqual(keys(s, 'a1'), ['local/1','runtime:x/2','local/3'])
  assert.deepEqual(s.layout.loose, ['local/6','local/7'])
})
test('置顶的条目隐藏后再恢复，仍然置顶', () => {
  let s = change(start(), c => M.setPinned(c, 'local/1', true))
  s = change(s, c => M.setHidden(c, 'local/1', true))
  assert.deepEqual(ids(s), ['a1','b2',F.HIDE])
  s = change(s, c => M.setHidden(c, 'local/1', false))
  assert.deepEqual(keys(s, F.PIN), ['local/1'])
  s = change(s, c => M.setPinned(c, 'local/1', false))
  assert.deepEqual(keys(s, 'a1'), ['local/1','runtime:x/2','local/3'])
})
test('恢复备份时，手动排过的未归档条目按备份里的顺序排', () => {
  const s = change(start(), c => ({...c, order:{...c.order, [M.UNGROUPED]:['local/7','local/6']}}))
  assert.deepEqual(s.layout.loose, ['local/7','local/6'])
})
test('用官方菜单批量移进「已隐藏」，也记得原来的文件夹', () => {
  let s = change(start(), c => M.setHidden(c, 'local/1', true))
  const native = structuredClone(s.layout)
  native.folders.find(f => f.id === 'b2').keys = []
  native.folders.find(f => f.id === F.HIDE).keys.push('local/4','runtime:y/5')
  s = F.open(native, s.home, s.cfg)
  s = change(s, c => ['local/4','local/1'].reduce((v, k) => M.setHidden(v, k, false), c))
  assert.deepEqual(keys(s, 'b2'), ['local/4'])
  assert.deepEqual(keys(s, 'a1')[0], 'local/1')
})
test('原文件夹已删除时恢复到未分组，条目不丢', () => {
  let s = change(start(), c => M.setHidden(c, 'local/1', true))
  const native = {...s.layout, folders:s.layout.folders.filter(f => f.id !== 'a1')}
  s = change(F.open(native, s.home, s.cfg), c => M.setHidden(c, 'local/1', false))
  assert.deepEqual(ids(s), ['b2'])
  assert.ok(s.layout.loose.includes('local/1'))
})
test('恢复备份可改名、换色、增删和重排文件夹，未涉及的内容不变', () => {
  const restore = (s, groups) => change(s, c => ({...c, groups, assign:Object.fromEntries(Object.entries(c.assign).filter(([, id]) => groups.some(g => g.id === id)))}))
  let s = start()
  const [a, b] = s.cfg.groups
  s = restore(s, [{...a, name:'🛠 交付'}, {...b, color:'#112233'}])
  assert.deepEqual(s.layout.folders[0].icon, {type:'emoji', emoji:'🛠'})
  assert.equal(s.layout.folders[0].name, '交付')
  assert.equal(s.layout.folders[0].later, 'kept')
  assert.equal(s.layout.folders[1].icon.type, 'image')
  assert.equal(s.layout.folders[1].color, '#112233')
  s = change(s, c => M.setHidden(c, 'local/7', true))
  s = change(s, c => M.addGroup(c, '新的', 'g-n3'))
  assert.deepEqual(ids(s), ['a1','b2','n3',F.HIDE])
  s = restore(s, [s.cfg.groups[2], s.cfg.groups[1]])
  assert.deepEqual(ids(s), ['n3','b2',F.HIDE])
  assert.ok(['local/1','runtime:x/2','local/3'].every(k => s.layout.loose.includes(k)))
})
test('按设备显示时文件夹另存，期间的置顶和隐藏切回后仍有效', () => {
  let s = change(start(), c => M.setHidden(c, 'local/3', true))
  const before = structuredClone(s.layout)
  const home = {...s.home, view:'device', saved:s.layout, labels:{local:'desk', 'runtime:x':'studio', 'runtime:y':'studio'}}
  let live = F.byDevice(s.layout, home, ['local/new'])
  assert.deepEqual(live.folders.map(f => f.name), ['desk','studio','studio · 2','已隐藏'])
  assert.ok(live.folders[0].keys.includes('local/new'))
  const again = F.open(live, F.readHome(JSON.stringify(home)))
  assert.deepEqual(again.layout, before)
  assert.deepEqual(F.byDevice(again.layout, again.home, live.folders.flatMap(f => f.keys)), live)
  // Hide one more with Orca's menu, restore the other, fold a device and add a folder.
  live = structuredClone(live)
  live.folders[0].folded = true
  live.folders[1].keys = []
  live.folders[3].keys = ['runtime:x/2']
  live.folders.push({id:'u9', name:'新建', icon:'Layers', folded:false, keys:['local/7']})
  const back = F.open(live, F.readHome(JSON.stringify(home)), s.cfg)
  assert.deepEqual(back.home.folds, ['local'])
  assert.deepEqual(back.layout.folders.map(f => [f.id, f.keys]), [['a1',['local/1','local/3']], ['b2',['local/4','runtime:y/5']], ['u9',['local/7']], [F.HIDE,['runtime:x/2']]])
})
test('旧分组整体转入，已有官方文件夹不受影响', () => {
  const old = M.normalizeConfig({groups:[{id:'g-preset-1', name:'💬 群聊', color:'#f18b32'}], assign:{'local/8':'g-preset-1','local/9':'g-preset-1','local/1':'g-preset-1'},
    order:{'g-preset-1':['local/9','local/8']}, hidden:{'local/8':true}, pinned:['local/7'], collapsed:{}})
  let s = change(start(), c => F.fromLegacy(c, old))
  assert.deepEqual(ids(s), [F.PIN,'a1','b2','preset-1',F.HIDE])
  assert.deepEqual(keys(s, 'a1'), L.folders[0].keys)
  assert.deepEqual(s.layout.folders[3], {id:'preset-1', name:'群聊', icon:{type:'emoji', emoji:'💬'}, color:'#f18b32', folded:false, keys:['local/9']})
  s = change(s, c => M.setHidden(c, 'local/8', false))
  assert.deepEqual(keys(s, 'preset-1'), ['local/9','local/8'])
})
test('认不出的文件夹数据不读也不改', () => {
  for (const bad of ['{', '[]', '{"folders":{}}', '{"folders":[{"id":"a","name":"x","keys":[1]}]}', '{"folders":[{"id":"a","name":"x","keys":[]},{"id":"a","name":"y","keys":[]}]}']) assert.throws(() => F.read(bad))
  assert.equal(F.write(F.read(null)), null)
  assert.equal(F.readHome('broken').view, 'folder')
})

test('1.4.315 置顶在未分组条目前，新增条目和手动顺序可还原', () => {
  const state = change(start(), c => M.setPinned(c, 'local/1', true))
  const shown = F.display(state.layout, true, ['local/new','local/1'])
  assert.deepEqual(shown.folders.map(f => f.id), [F.PIN,'a1','b2',F.LOOSE])
  assert.deepEqual(shown.loose, [])
  const restored = start(shown, state.home)
  assert.deepEqual(restored.layout.loose, ['local/new','local/6','local/7'])
  assert.deepEqual(ids(restored), [F.PIN,'a1','b2'])
  const unpinned = change(restored, c => M.setPinned(c, 'local/1', false))
  assert.deepEqual(F.display(unpinned.layout, true, []), unpinned.layout)
})

test('1.4.316 手动混排保留普通文件夹位置，特殊文件夹不占混排位置', () => {
  const mixed = {...L, folders:[...L.folders,{id:F.PIN,name:'置顶',keys:['local/p']},
    {id:F.HIDE,name:'已隐藏',keys:['local/h']}],
    loose:['local/6','folder:b2','local/7','folder:'+F.PIN,'folder:'+F.HIDE]}
  const state = start(mixed)
  const shown = F.display(state.layout, false, [])
  assert.deepEqual(shown.folders.map(f => f.id), [F.HIDE,F.PIN,'a1','b2'])
  assert.equal(shown.folders[0].folded, true)
  assert.deepEqual(shown.loose, ['local/6','folder:b2','local/7'])
  assert.deepEqual(state.cfg.order[M.UNGROUPED].filter(k => k.startsWith('folder:')), [])
  assert.ok(!F.byDevice(state.layout,state.home,[]).folders.some(f => f.id.includes('folder:')))
})
