import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {gzipSync, gunzipSync} from 'node:zlib'
const require = createRequire(import.meta.url)
const {candidate, updater, cache, stage, choose, pack, clean, payload} = require('../src/updates.cjs')
const beta = '0.5.0-beta.9'
const next = '0.5.0-beta.10'
function release(version, bytes = Buffer.from('test')) {
  const name = 'kk-orca-bot-pro-'+version+'-update.json.gz'
  return {draft:false,prerelease:version.includes('-'),tag_name:'v'+version,assets:[{
    name, size:bytes.length, state:'uploaded', digest:'sha256:'+createHash('sha256').update(bytes).digest('hex'),
    browser_download_url:'https://github.com/kkfor30/kk-orca-bot-pro/releases/download/v'+version+'/'+name
  }]}
}
function rootOf(t) {
  const base = fs.realpathSync.native(process.env.ORCA_GROUPS_TEST_TMP || os.tmpdir())
  const root = fs.mkdtempSync(path.join(base,'obg-update-'))
  t.after(()=>{ if (path.dirname(root) === base && path.basename(root).startsWith('obg-update-'))
    fs.rmSync(root,{recursive:true,force:true}) })
  return root
}
function artifact(root, version) {
  for (const file of payload) {
    const target = path.join(root,file)
    fs.mkdirSync(path.dirname(target),{recursive:true})
    fs.writeFileSync(target,file === 'package.json' ? JSON.stringify({name:'kk-orca-bot-pro',version}) : 'fixture '+version)
  }
  return pack(root).bytes
}
test('只给测试版推送 beta，按数字排序，忽略草稿、其他来源、未知格式及缺摘要的附件',()=>{
  const a = release(next), b = release('0.5.0-beta.11'), c = release('0.6.0')
  b.assets[0].digest = null
  c.assets[0].browser_download_url = 'https://example.org/file'
  const list = [c, b, {...release('0.8.0'),draft:true}, release('0.9.0-rc.9'),release(beta),a]
  assert.equal(candidate(list,beta).version,next)
  assert.equal(candidate(list,'0.4.0'),null)
  assert.equal(candidate(list,next),null)
  assert.equal(candidate([a,release('0.5.0')],beta).version,'0.5.0')
  assert.equal(candidate([{...release('0.6.0'),prerelease:true}],'0.5.0'),null)
  assert.equal(candidate([a,release('1.0.0-beta.1')],next).version,'1.0.0-beta.1')
  assert.equal(candidate([release('1.0.0'),release('1.0.0-beta.2')],'1.0.0-beta.1').version,'1.0.0')
})
test('自动检查只取清单，点击一次才下载，重入和版本不符无效，失败后可以手动重试',async t=>{
  const root=rootOf(t), bytes=artifact(root,next)
  const calls=[], states=[]
  let bad=true
  const service=updater({root,current:beta,notify:x=>states.push(x.state),log:()=>{},
    read:async (url,max,meta)=>{
      calls.push(url)
      return meta? Buffer.from(JSON.stringify([release(next,bytes)])) : bad? Buffer.alloc(bytes.length) : bytes
    }, install:(...args)=>stage(...args,()=>true)})
  await service.poll(0)
  await service.poll(10000)
  await service.download('0.9.0')
  assert.equal(calls.length,1)
  assert.match(calls[0],/^https:\/\/api\.github\.com\//)
  assert.equal(fs.existsSync(path.join(root,cache)),false)
  await Promise.all([service.download(next),service.download(next)])
  assert.equal(calls.length,2)
  assert.equal(fs.existsSync(path.join(root,cache)),false)
  bad=false
  await service.download(next)
  await service.poll(99999999)
  await service.download(next)
  assert.deepEqual(states,['available','downloading','error','downloading','ready'])
  assert.equal(calls.length,3)
  assert.equal(choose(root,beta,()=>true),next)
})
test('断网后静默退避，重查时的旧响应不覆盖正在下载的版本',async t=>{
  let count=0,finishCheck,finishDownload
  const states=[]
  const service=updater({root:rootOf(t),current:beta,notify:x=>states.push(x?.state),log:()=>{},
    read:async (url,max,meta)=>{
      if (!meta) return new Promise(ok=>{finishDownload=ok})
      count++
      if (count===1) throw Error('offline')
      if (count===2) return JSON.stringify([release(next)])
      return new Promise(ok=>{finishCheck=ok})
    },install:()=>{}})
  await service.poll(0)
  await service.poll(5000)
  assert.equal(count,1)
  await service.poll(3600000)
  const polling=service.poll(13*3600000)
  const clicking=service.download(next)
  finishCheck('[]')
  await polling
  finishDownload(Buffer.from('test'))
  await clicking
  assert.deepEqual(states,['available','downloading','ready'])
})
test('损坏、篡改路径或自检失败不切换，后续启动优先最近通过自检的版本，保留原文件',async t=>{
  const root=rootOf(t), bytes=artifact(root,next), later='0.5.0-beta.11'
  const install=(data,version,check=()=>true)=>stage(root,candidate([release(version,data)],beta),data,check)
  const obj=JSON.parse(gunzipSync(bytes))
  obj.files['../escape']='YmFk'
  delete obj.files['launch.cjs']
  await assert.rejects(install(gzipSync(JSON.stringify(obj)),next),/missing/)
  await assert.rejects(install(bytes,later),/format/)
  await assert.rejects(install(bytes,next,()=>false),/preflight/)
  assert.equal(choose(root,beta,()=>true),'')
  await install(bytes,next)
  const fresh=artifact(root,later)
  await install(fresh,later)
  assert.equal(choose(root,beta,()=>true),later)
  assert.equal(choose(root,beta,dir=>!dir.endsWith(later)),next)
  assert.equal(choose(root,later,()=>true),'')
  const changed=path.join(root,cache,'v'+later,'launch.cjs')
  fs.writeFileSync(changed,'broken')
  assert.equal(choose(root,beta,()=>true),next)
  await install(fresh,later)
  assert.equal(choose(root,beta,()=>true),later)
  fs.writeFileSync(path.join(root,cache,'user.txt'),'keep')
  clean(root)
  assert.equal(choose(root,beta,()=>true),'')
  assert.equal(fs.readFileSync(path.join(root,cache,'user.txt'),'utf8'),'keep')
  assert.equal(fs.readFileSync(path.join(root,'launch.cjs'),'utf8'),'fixture '+later)
})
test('自检后的程序被短暂占用时稍后再试，其他错误立即停止，都不留残余文件',async t=>{
  const root=rootOf(t), source=rootOf(t), rename=fs.renameSync
  artifact(source,next)
  const data=pack(source).bytes
  let code='EPERM', tries=0
  t.mock.method(fs,'renameSync',(from,to)=>{
    if(to.endsWith('v'+next) && (code!=='EPERM' || ++tries<3))throw Object.assign(Error(code),{code})
    return rename(from,to)
  })
  const install=()=>stage(root,candidate([release(next,data)],beta),data,()=>true)
  code='ENOSPC'
  await assert.rejects(install,{code})
  assert.deepEqual(fs.readdirSync(path.join(root,cache)),[])
  code='EPERM'
  await install()
  assert.equal(tries,3)
  assert.deepEqual(fs.readdirSync(path.join(root,cache)),['v'+next])
})
