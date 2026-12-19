import { test } from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {pathToFileURL} from 'node:url'
import path from 'node:path'
const require = createRequire(import.meta.url)
const {EXE, isHome} = require('../src/windows.cjs')
const M = require('../src/model.js')
const entries = ['local/bot','remote/group/chat','remote/bot'].map((key,index)=>({key,index,name:'同名'}))

test('只允许匹配本机 Orca 的界面入口', () => {
  const page = pathToFileURL(path.join(path.dirname(EXE),'resources','app.asar','out','renderer','index.html')).href
  assert.ok(isHome(page+'?window=main#sidebar'))
  assert.ok(isHome(page.replace('app.asar','app.asar.unpacked')))
  for (const url of [page+'.fake','about:blank','https://example.org/?target='+page, page.replace('renderer','preview'), 'file://other-host/index.html']) assert.equal(isHome(url),false)
})

test('群聊和 Bot 同名也能混排，隐藏不影响其他主机的位置', () => {
  let cfg = M.addGroup(M.emptyConfig(),'办公','g-work')
  for (const e of entries) cfg = M.moveBot(cfg,entries,e.key,'g-work',null)
  cfg = M.setHidden(cfg,entries[1].key,true)
  cfg = M.moveBot(cfg,M.includeOffline(cfg,entries.slice(0,1)),entries[0].key,'g-work',null)
  cfg = M.normalizeConfig(JSON.parse(JSON.stringify(cfg)))
  assert.deepEqual(M.layout(cfg,entries)[0].bots.map(e=>e.key),[entries[2].key,entries[0].key])
  cfg = M.setHidden(cfg,entries[1].key,false)
  assert.equal(M.layout(cfg,entries)[0].bots[0].key,entries[1].key)
  assert.equal(M.layout(M.deleteGroup(cfg,'g-work'),entries)[0].bots.length,3)
})

test('颜色设置可持久化，空分类可以保留', () => {
  const cfg=M.setColor(M.addGroup(M.emptyConfig(),'设计','g-design'),'g-design','#117755')
  const g=M.layout(M.normalizeConfig(cfg),entries)[0]
  assert.equal(g.color,'#117755')
  assert.equal(g.bots.length,0)
  assert.deepEqual(M.setColor(cfg,'g-design','invalid'),cfg)
})

test('新建分类可指定颜色，未选或无效时按顺序分配', () => {
  let cfg=M.addGroup(M.emptyConfig(),'🎬 视频','g-1','#12ab34')
  cfg=M.addGroup(cfg,'写作','g-2')
  cfg=M.addGroup(cfg,'归档','g-3','red')
  cfg=M.normalizeConfig(JSON.parse(JSON.stringify(cfg)))
  assert.deepEqual(cfg.groups.map(g=>g.color),['#12ab34',M.PALETTE[1],M.PALETTE[2]])
  assert.equal(cfg.groups[0].name,'🎬 视频')
})
