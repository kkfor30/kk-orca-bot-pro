'use strict'
const fs = require('node:fs')
const path = require('node:path')
const {randomUUID, createHash} = require('node:crypto')
const {spawnSync} = require('node:child_process')
const shortcuts = require('./shortcuts.cjs')

const {buildApp, payload} = require('./build.cjs')
const {cache, choose, clean} = require('../src/updates.cjs')
const sha = data => createHash('sha256').update(data).digest('hex')
const same = (a, b) => !!a && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
const regular = file => fs.lstatSync(file, {throwIfNoEntry: false})?.isFile()
const digest = file => regular(file) ? sha(fs.readFileSync(file)) : null
// Cleanup runs once the outcome is settled. A scanner holding a temporary file must not
// turn a finished step into a failure or hide the original error.
// Some Windows Node.js builds silently leave non-ASCII paths behind with rmSync.
function discardTemp(file) {
  try { fs.unlinkSync(file) } catch {}
}
function removeEmptyFolders(root) {
  for (const sub of ['plugin', 'src', 'dist', 'runtime', '']) {
    try { fs.rmdirSync(path.join(root, sub)) } catch {}
  }
}

function locations(dirs) {
  return {
    desktop: path.join(dirs.desktop, 'Orca.lnk'),
    start: path.join(dirs.programs, 'Orca.lnk'),
    folder: path.join(dirs.programs, 'Orca', 'Orca.lnk'),
    taskbar: path.join(dirs.pins, 'Orca.lnk'),
    alternate: path.join(dirs.desktop, 'Orca Sidebar.lnk')
  }
}
function readState(file, paths) {
  if (!fs.existsSync(file)) return null
  const state = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (state.format !== 1 || !state.version || !state.links ||
      Object.entries(state.links).some(([id, entry]) => !Object.hasOwn(paths, id) ||
        !entry || !/^[a-f0-9]{64}$/.test(entry.hash) ||
        (entry.original !== null && typeof entry.original !== 'string'))) {
    throw Error('无法识别安装记录，已保留现有文件。')
  }
  return state
}

function planLinks(dirs, paths, state, action, launcher, log) {
  const links = state?.links || {}
  const found = shortcuts.inspect(Object.values(paths).filter(regular))
  const todo = []
  for (const [id, file] of Object.entries(paths)) {
    const saved = links[id]
    const info = found[file]
    const hash = digest(file)
    const ours = saved && saved.hash === hash && same(info?.target, launcher)
    const standard = same(info?.target, dirs.orca) && !info.args
    if (action === 'status') {
      if (saved || info) log((ours ? '已接入' : standard ? '官方入口' : info ? '自定义入口' : '已移除') + '  ' + file)
      continue
    }
    if (action === 'uninstall') {
      if (ours) todo.push({id, file, hash, after: saved.original === null ? null : Buffer.from(saved.original, 'base64')})
      else if (same(info?.target, launcher)) throw Error('这个入口仍使用启动器且已被修改，请先另选目标再卸载\n' + file)
      else if (saved) log('保留外部变更  ' + file)
      continue
    }
    if (ours) continue
    if (action === 'update') {
      if (saved) log('保留外部变更  ' + file)
      continue
    }
    // Never replace a shortcut belonging to a different tool or carrying arguments.
    if (id === 'alternate' || (!standard && fs.existsSync(file))) {
      if (info) log('保留其他入口  ' + file)
      continue
    }
    if (!standard && (id === 'taskbar' || id === 'folder' || (id === 'start' && fs.existsSync(paths.folder)))) continue
    todo.push({id, file, hash})
  }
  if (action === 'install' && !todo.length && !Object.values(found).some(i => same(i.target, launcher))) {
    if (fs.existsSync(paths.alternate)) throw Error('现有入口均为自定义快捷方式，已保留。请先移走桌面的 Orca Sidebar.lnk。')
    todo.push({id: 'alternate', file: paths.alternate, hash: null})
  }
  return todo
}

// Replace one file in its own directory. An absent original must stay absent until commit.
function replace(file, data, expected, temps) {
  const temp = file + '.' + randomUUID() + '.tmp'
  temps.push(temp)
  try {
    if (data !== null) fs.writeFileSync(temp, data, {flag: 'wx'})
    if (digest(file) !== expected || (!expected && fs.lstatSync(file, {throwIfNoEntry: false}))) {
      throw Error('文件已被其他程序更改，已停止操作\n' + file)
    }
    if (data === null) fs.unlinkSync(file)
    else if (expected === null) fs.copyFileSync(temp, file, fs.constants.COPYFILE_EXCL)
    else fs.renameSync(temp, file)
  } finally {
    discardTemp(temp)
  }
}

function checkApp(source, orca, node) {
  for (const name of payload) {
    if (!regular(path.join(source, name))) throw Error('安装包缺少 ' + name)
  }
  // The record that names this Node.js is only written after the check.
  const env = {...process.env, ORCA_GROUPS_EXE: orca}
  const key = Object.keys(env).find(name => name.toUpperCase() === 'PATH') || 'PATH'
  env[key] = path.dirname(node) + ';' + (env[key] || '')
  const result = spawnSync(path.join(source, 'OrcaGroups.exe'), ['--check'], {
    cwd: source, windowsHide: true, timeout: 20000, env
  })
  if (result.error) throw result.error
  if (result.status !== 0) throw Error('启动器自检失败。请确认 Windows 能从 PATH 找到 Node.js 22 或更高版本。')
}

function manage(action, {dirs, dryRun = false, log = console.log, zip = null}) {
  const {root, orca} = dirs
  const paths = locations(dirs)
  const app = path.join(root, 'app')
  const launcher = path.join(app, 'OrcaGroups.exe')
  const manifest = path.join(root, 'install.json')
  const previous = digest(manifest)
  const state = readState(manifest, paths)
  const runtime = ['runtime/node.exe', 'runtime/LICENSE']
  const fullZip = zip && regular(path.join(zip, runtime[0]))
  const ready = regular(orca) && regular(path.join(path.dirname(orca), 'resources', 'app.asar'))
  if (action === 'status') {
    log((ready ? '找到 Orca  ' : '未找到 Orca  ') + orca)
    log(state ? '已安装 ' + state.version + '  ' + launcher : '尚未设置原图标')
    const update = state && choose(app, state.version, () => true)
    if (update) log('下次启动优先使用侧栏 v' + update + '，启动自检失败时沿用旧版。')
    const expected = state?.bundled ? [...payload, ...runtime] : payload
    if (state && !expected.every(f => regular(path.join(app, f)))) log('文件不完整，请重新运行安装程序。')
    planLinks(dirs, paths, state, action, launcher, log)
    return
  }
  const remove = action === 'uninstall'
  if (remove && !state) return log('没有找到本工具的安装记录，无需卸载。')
  if (action === 'update' && !state) throw Error('尚未安装，请先运行 install。')
  if (!remove && !ready) throw Error('找不到 Windows 版 Orca，请先安装到默认位置或使用仓库里的 ZIP 版。\n' + orca)
  // Uninstall keeps logs and unknown files, so the folder alone is no conflict. Never
  // replace an application that has no install record.
  const foreign = !state && [...payload, ...runtime].map(f => path.join(app, f))
    .find(f => fs.lstatSync(f, {throwIfNoEntry: false}))
  if (foreign) throw Error('安装目录已有其他文件，已保留。\n' + foreign)
  for (const dir of [root, app, ...['dist', 'src', 'plugin', 'runtime'].map(x => path.join(app, x))]) {
    const stat = fs.lstatSync(dir, {throwIfNoEntry: false})
    if (stat && !stat.isDirectory()) throw Error('目录不可用，已停止操作\n' + dir)
  }
  const changes = planLinks(dirs, paths, state, action, launcher, log)
  const version = remove ? state.version : require('../package.json').version
  log((dryRun ? '预览  ' : '') + (remove ? '卸载 ' : '安装 ') + version + '  ' + app)
  for (const change of changes) {
    log((remove ? change.after ? '还原' : '移除' : change.hash ? '备份并接入' : '新建') + '  ' + change.file)
  }
  if (dryRun) return
  const filesToManage = (remove ? state.bundled : fullZip) ? [...payload, ...runtime] : payload
  if (fullZip && !regular(path.join(zip, runtime[1]))) throw Error('请完整解压包含 Node.js 许可文件的 ZIP。')
  fs.mkdirSync(root, {recursive: true})
  const stage = fs.mkdtempSync(path.join(root, 'stage-'))
  const links = {...state?.links}
  const undo = []
  const temps = [stage]
  // Resolve links first. fnm puts a folder on PATH that only lives as long as its terminal.
  const node = fs.realpathSync(process.execPath)
  try {
    if (!remove) {
      if (!zip) buildApp(stage)
      checkApp(zip || stage, orca, node)
      const files = changes.map(({id, file, hash}) => {
        const staged = path.join(stage, id + '.lnk')
        if (hash) fs.copyFileSync(file, staged)
        return {file: staged, target: launcher, icon: orca}
      })
      shortcuts.prepare(files)
      for (const [i, change] of changes.entries()) {
        change.after = fs.readFileSync(files[i].file)
        links[change.id] = {
          original: change.hash ? fs.readFileSync(change.file).toString('base64') : null,
          hash: sha(change.after)
        }
      }
    }
    const apply = (file, data, expected) => {
      const before = expected ? fs.readFileSync(file) : null
      const next = data === null ? null : sha(data)
      if (next === expected) return
      replace(file, data, expected, temps)
      undo.push(() => replace(file, before, next, temps))
    }
    // Save original shortcut bytes before committing any change to the shell.
    const bundled = Boolean(fullZip || state?.bundled)
    // The launcher falls back to the recorded Node.js when Explorer's PATH has none. A full
    // ZIP brings its own, and the one running now leaves with the extracted folder.
    const record = {format: 1, version, bundled, links, ...(!fullZip && {node})}
    if (!remove) apply(manifest, Buffer.from(JSON.stringify(record)), previous)
    const applyLinks = () => {
      for (const change of changes) apply(change.file, change.after, change.hash)
    }
    if (remove) applyLinks()
    for (const name of filesToManage) {
      const file = path.join(app, name)
      if (!remove) fs.mkdirSync(path.dirname(file), {recursive: true})
      apply(file, remove ? null : fs.readFileSync(path.join(zip || stage, name)), digest(file))
    }
    if (remove) {
      apply(manifest, null, previous)
      clean(app)
      if (fs.existsSync(path.join(app, cache))) log('更新缓存未能全部删除，已保留  ' + path.join(app, cache))
    } else applyLinks()
  } catch (err) {
    let incomplete = false
    for (const rollback of undo.reverse()) {
      try { rollback() } catch { incomplete = true }
    }
    if (incomplete) throw Error('部分文件被占用，未能完整还原。请保留安装目录并检查快捷方式。\n' + err.message)
    throw err
  } finally {
    for (const name of payload) discardTemp(path.join(stage, name))
    for (const {id} of changes) discardTemp(path.join(stage, id + '.lnk'))
    removeEmptyFolders(stage)
    removeEmptyFolders(app)
    try { fs.rmdirSync(root) } catch {}
    for (const file of temps) if (fs.existsSync(file)) log('临时文件仍被占用，可稍后删除  ' + file)
  }
  if (remove) log('已卸载。保留 Orca、账号和分组布局。')
  else log('安装完成。保存任务并从托盘完全退出 Orca，再从已接入的快捷方式打开。\n启动器  ' + launcher)
}
module.exports = {manage, locations, payload}
