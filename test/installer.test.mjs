import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createRequire} from 'node:module'
const require = createRequire(import.meta.url)
const {manage, locations} = require('../installer/manage.cjs')
const {prepare, inspect} = require('../installer/shortcuts.cjs')

function fixture(t) {
  // Windows may pass a short 8.3 TEMP path. Shell links expand it when reading.
  const base = fs.realpathSync.native(os.tmpdir())
  const tmp = fs.mkdtempSync(path.join(base, 'orca-installer-'))
  t.after(() => {
    if (path.dirname(tmp) === base && path.basename(tmp).startsWith('orca-installer-')) {
      fs.rmSync(tmp, {recursive: true, force: true})
    }
  })
  const dirs = {
    desktop: path.join(tmp, '桌面 & 工作'), programs: path.join(tmp, '开始菜单'),
    pins: path.join(tmp, '任务栏'), root: path.join(tmp, '分组 组件'),
    orca: path.join(tmp, '假客户端', 'Orca.exe')
  }
  // The launcher can run --check, but cannot start this empty fixture.
  for (const folder of [dirs.desktop, dirs.programs, dirs.pins, path.join(path.dirname(dirs.orca), 'resources')]) {
    fs.mkdirSync(folder, {recursive: true})
  }
  fs.writeFileSync(dirs.orca, '')
  fs.writeFileSync(path.join(path.dirname(dirs.orca), 'resources', 'app.asar'), '')
  const run = (action, dryRun = false) => {
    const messages = []
    manage(action, {dirs, dryRun, log: message => messages.push(message)})
    return messages.join('\n')
  }
  const launcher = path.join(dirs.root, 'app', 'OrcaGroups.exe')
  const link = (file, target = dirs.orca, args = '') => ({file, target, args, icon: dirs.orca})
  return {dirs, paths: locations(dirs), run, launcher, link}
}

test('真实 Windows 快捷方式只在临时目录内接入，重复安装和更新后可逐字节恢复', {skip: process.platform !== 'win32'}, t => {
  const {dirs, paths, run, launcher, link} = fixture(t)
  prepare([link(paths.desktop), link(paths.taskbar)])
  const desktop = fs.readFileSync(paths.desktop)
  const taskbar = fs.readFileSync(paths.taskbar)
  assert.match(run('install', true), /备份并接入/)
  assert.equal(fs.existsSync(dirs.root), false)
  assert.deepEqual(fs.readFileSync(paths.desktop), desktop)
  run('install')
  const info = inspect([paths.desktop, paths.start, paths.taskbar])
  for (const entry of Object.values(info)) assert.equal(entry.target, launcher)
  assert.equal(Object.keys(info).length, 3)
  assert.match(run('status'), /已接入/)
  run('install')
  fs.unlinkSync(path.join(dirs.root, 'app', 'dist', 'sidebar.js'))
  run('update')
  assert.ok(fs.existsSync(path.join(dirs.root, 'app', 'dist', 'sidebar.js')))
  const userFile = path.join(dirs.root, 'app', 'notes.txt')
  fs.writeFileSync(userFile, '保留')
  run('uninstall')
  assert.deepEqual(fs.readFileSync(paths.desktop), desktop)
  assert.deepEqual(fs.readFileSync(paths.taskbar), taskbar)
  assert.equal(fs.existsSync(paths.start), false)
  assert.equal(fs.existsSync(launcher), false)
  assert.equal(fs.readFileSync(userFile, 'utf8'), '保留')
  assert.match(run('uninstall'), /无需卸载/)
})

test('保留私有版、带参数的快捷方式和用户后续修改，不创建任务栏固定项', {skip: process.platform !== 'win32'}, t => {
  const {dirs, paths, run, link} = fixture(t)
  const custom = path.join(path.dirname(dirs.orca), 'OrcaGroups.exe')
  fs.writeFileSync(custom, '')
  prepare([link(paths.desktop, custom), link(paths.start, dirs.orca, '--profile=personal')])
  const desktop = fs.readFileSync(paths.desktop)
  const start = fs.readFileSync(paths.start)
  run('install')
  assert.ok(fs.existsSync(paths.alternate))
  assert.equal(fs.existsSync(paths.taskbar), false)
  prepare([link(paths.alternate, custom)])
  const changed = fs.readFileSync(paths.alternate)
  run('update')
  fs.unlinkSync(dirs.orca)
  run('uninstall')
  assert.deepEqual(fs.readFileSync(paths.desktop), desktop)
  assert.deepEqual(fs.readFileSync(paths.start), start)
  assert.deepEqual(fs.readFileSync(paths.alternate), changed)
  assert.deepEqual(fs.readdirSync(dirs.desktop).sort(), ['Orca Sidebar.lnk', 'Orca.lnk'])
  if (fs.existsSync(dirs.root)) assert.fail('卸载后残留 ' + JSON.stringify(fs.readdirSync(dirs.root, {recursive: true})))
  assert.throws(() => run('install'), /找不到 Windows 版 Orca/)
})

test('第二个入口写入失败时，回滚已接入的桌面快捷方式和启动器', {skip: process.platform !== 'win32'}, t => {
  const {dirs, paths, run, link} = fixture(t)
  prepare([link(paths.desktop)])
  const desktop = fs.readFileSync(paths.desktop)
  fs.rmdirSync(dirs.programs)
  assert.throws(() => run('install'), {code: 'ENOENT'})
  assert.deepEqual(fs.readFileSync(paths.desktop), desktop)
  assert.equal(fs.existsSync(dirs.root), false)
})

test('ZIP 使用预编译启动器，原图标接入稳定路径，恢复后还原原始文件', {
  skip: process.platform !== 'win32' || !fs.existsSync(new URL('../OrcaGroups.exe', import.meta.url))
}, t => {
  const {run: zip} = require('../installer/zip.cjs')
  const {dirs, paths, link, launcher} = fixture(t)
  prepare([link(paths.desktop)])
  const original = fs.readFileSync(paths.desktop)
  zip('install', dirs, () => {})
  assert.equal(inspect([paths.desktop])[paths.desktop].target, launcher)
  assert.deepEqual(fs.readFileSync(launcher), fs.readFileSync(new URL('../OrcaGroups.exe', import.meta.url)))
  assert.equal(fs.existsSync(path.join(dirs.root, 'app', 'Setup-Shortcuts.cmd')), false)
  zip('uninstall', dirs, () => {})
  assert.deepEqual(fs.readFileSync(paths.desktop), original)
  assert.equal(fs.existsSync(launcher), false)
})
