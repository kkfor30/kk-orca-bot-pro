import {test} from 'node:test'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createRequire} from 'node:module'
const require = createRequire(import.meta.url)
const {EXE, isHome} = require('../src/windows.cjs')
const {hostLabels} = require('../src/runtime-info.cjs')
const {profileGate} = require('../plugin/session-gate.cjs')

test('只允许匹配本机 Orca 的界面入口', () => {
  const page = pathToFileURL(path.join(path.dirname(EXE),'resources','app.asar','out','renderer','index.html')).href
  assert.ok(isHome(page+'?window=main#sidebar'))
  assert.ok(isHome(page.replace('app.asar','app.asar.unpacked')))
  for (const url of [page+'.fake','about:blank','https://example.org/?target='+page, page.replace('renderer','preview'), 'file://other-host/index.html']) assert.equal(isHome(url),false)
})

test('设备名来自 Orca 的设备记录', () => {
  const labels = hostLabels([{kind:'local',id:'local',machineName:'desk'},{kind:'environment',id:'wsl:lab',name:'studio'},{kind:'ssh',id:'example',name:'station'}])
  assert.deepEqual({...labels},{local:'desk','runtime:wsl%3Alab':'studio','ssh:example':'station'})
})

test('运行记录短暂被占用时不撤下，记录换人、消失、占用过久或进程结束时立即失效', t => {
  const root = fs.mkdtempSync(path.join(process.env.ORCA_GROUPS_TEST_TMP || os.tmpdir(), 'obg-'))
  t.after(() => fs.rmSync(root, {recursive:true, force:true}))
  const file = path.join(root, 'orca-runtime.json'), read = fs.readFileSync
  let now = 1e6, locked = false, alive = true
  t.mock.method(Date, 'now', () => now)
  t.mock.method(fs, 'readFileSync', (name, ...args) => {
    if (locked && name === file) throw Object.assign(Error(), {code:'EBUSY'})
    return read(name, ...args)
  })
  const owned = profileGate(root, 42, () => alive)
  locked = true
  assert.equal(owned(), false)
  locked = false
  fs.writeFileSync(file, '{"pid":42}')
  assert.equal(owned(), true)
  locked = true
  now += 850
  assert.equal(owned(), true)
  alive = false
  assert.equal(owned(), false)
  alive = true
  now += 2500
  assert.equal(owned(), false)
  locked = false
  assert.equal(owned(), true)
  fs.writeFileSync(file, '{"pid":43}')
  assert.equal(owned(), false)
  fs.writeFileSync(file, '{')
  assert.equal(owned(), false)
  fs.unlinkSync(file)
  assert.equal(owned(), false)
})
