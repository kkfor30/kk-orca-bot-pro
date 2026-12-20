'use strict'
const fs = require('node:fs')
const path = require('node:path')
const {createHash} = require('node:crypto')
const {gzipSync, gunzipSync} = require('node:zlib')
const {execFile, spawnSync} = require('node:child_process')

const repo = 'kkfor30/kk-orca-bot-pro'
const releases = 'https://api.github.com/repos/' + repo + '/releases?per_page=30'
const cache = '.sidebar-updates'
const limit = 4 * 1024 * 1024
const sources = [
  'launch.cjs', 'src/windows.cjs', 'src/sidebar.cjs', 'src/runtime-info.cjs', 'src/updates.cjs',
  'src/compatibility.js', 'plugin/session-gate.cjs', 'LICENSE', 'THIRD_PARTY_NOTICES.md'
]
const payload = ['OrcaGroups.exe', 'package.json', 'dist/sidebar.js', ...sources]
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const assetName = version => 'kk-orca-bot-pro-' + version + '-update.json.gz'
const valid = version => typeof version === 'string' &&
  /^(?:0|[1-9]\d{0,7})\.(?:0|[1-9]\d{0,7})\.(?:0|[1-9]\d{0,7})(?:-beta\.(?:0|[1-9]\d{0,7}))?$/.test(version)

function compare(a, b) {
  const parts = value => value.split(/\.|-beta\./).map(Number)
  const x = parts(a), y = parts(b)
  for (let i = 0; i < 4; i++) {
    const delta = (x[i] ?? 1e9) - (y[i] ?? 1e9)
    if (delta) return delta
  }
  return 0
}

function candidate(items, current) {
  if (!Array.isArray(items) || !valid(current)) return null
  let best = null
  for (const release of items) {
    const tag = release?.tag_name
    if (release?.draft !== false || typeof tag !== 'string' || !tag.startsWith('v')) continue
    const version = tag.slice(1)
    if (!valid(version) || compare(version, best?.version || current) <= 0) continue
    if (!current.includes('-') && (release.prerelease || version.includes('-'))) continue
    const name = assetName(version)
    const url = 'https://github.com/' + repo + '/releases/download/' + tag + '/' + name
    const asset = Array.isArray(release.assets) && release.assets.find(a => a?.name === name)
    if (!asset || asset.state !== 'uploaded' || asset.browser_download_url !== url ||
        !/^sha256:[0-9a-f]{64}$/.test(asset.digest) || !Number.isSafeInteger(asset.size) ||
        asset.size < 1 || asset.size > limit) continue
    best = {version, url, size: asset.size, digest: asset.digest.slice(7)}
  }
  return best
}

// Only fetch public metadata or the selected repository's exact asset. Never
// forward tokens, URLs, requests or executable paths supplied by the UI.
async function readGitHub(url, max, metadata = false) {
  const signal = AbortSignal.timeout(metadata ? 15000 : 60000)
  for (let i = 0; i < 3; i++) {
    const res = await fetch(url, {signal, redirect: 'manual', credentials:'omit',
      headers: {'User-Agent':'kk-orca-bot-pro', Accept:metadata ? 'application/vnd.github+json' : 'application/octet-stream'}})
    if (res.status === 200 && res.body) {
      const chunks = []
      let size = 0
      for await (const chunk of res.body) {
        size += chunk.length
        if (size > max) throw Error('size')
        chunks.push(chunk)
      }
      return Buffer.concat(chunks)
    }
    await res.body?.cancel()
    const next = res.headers.get('location')
    if (metadata || ![301,302,303,307,308].includes(res.status) || !next) break
    const dest = new URL(next, url)
    if (!['https://release-assets.githubusercontent.com','https://objects.githubusercontent.com'].includes(dest.origin) ||
        dest.username || dest.password) break
    url = dest.href
  }
  throw Error('http')
}

// Format 1 contains only the standalone application's fixed file set. Never
// accept archive paths, shortcuts, a Node runtime or a profile from a release.
function pack(root) {
  const {version, name} = JSON.parse(fs.readFileSync(path.join(root, 'package.json')))
  if (!valid(version) || name !== 'kk-orca-bot-pro') throw Error('version')
  const files = {}
  for (const key of payload) {
    const data = key === 'package.json' ? Buffer.from(JSON.stringify({name, version, private:true, type:'commonjs'})) :
      fs.readFileSync(path.join(root, key))
    files[key] = data.toString('base64')
  }
  const bytes = gzipSync(JSON.stringify({format:1, version, files}))
  unpack(bytes, version)
  return {name:assetName(version), bytes}
}

function unpack(bytes, version) {
  if (!valid(version) || bytes.length > limit) throw Error('size')
  const data = JSON.parse(gunzipSync(bytes, {maxOutputLength:limit * 2}))
  if (data.format !== 1 || data.version !== version || Object.keys(data.files).length !== payload.length) throw Error('format')
  const files = new Map()
  for (const key of payload) {
    const value = data.files[key]
    if (typeof value !== 'string' || !value) throw Error('missing')
    files.set(key, Buffer.from(value, 'base64'))
  }
  const pkg = JSON.parse(files.get('package.json'))
  if (pkg.name !== 'kk-orca-bot-pro' || pkg.version !== version || pkg.type !== 'commonjs') throw Error('package')
  return files
}

function preflight(dir) {
  const result = spawnSync(path.join(dir, 'OrcaGroups.exe'), ['--check'],
    {cwd:dir, windowsHide:true, timeout:20000, stdio:'ignore'})
  return !result.error && result.status === 0
}

const directory = dir => fs.lstatSync(dir, {throwIfNoEntry:false})?.isDirectory()
function versions(root) {
  const dir = path.join(root, cache)
  if (!directory(dir)) return []
  return fs.readdirSync(dir, {withFileTypes:true}).filter(d => d.isDirectory() &&
    d.name.startsWith('v') && valid(d.name.slice(1))).map(d => d.name.slice(1)).sort((a,b) => compare(b,a))
}

function intact(dir, version) {
  try {
    if (!directory(dir) || !['src','plugin','dist'].every(sub => directory(path.join(dir,sub)))) return false
    const receipt = JSON.parse(fs.readFileSync(path.join(dir, 'receipt.json')))
    return receipt.version === version && payload.every(key => {
      const file = path.join(dir,key)
      return fs.lstatSync(file).isFile() && hash(fs.readFileSync(file)) === receipt.hashes[key]
    })
  } catch { return false }
}

// Remove only files we installed, never recurse through an unknown directory.
function discard(dir) {
  if (!directory(dir)) return
  for (const file of [...payload,'receipt.json','last-start.log']) {
    const target = path.join(dir, file)
    if (directory(path.dirname(target)) && fs.lstatSync(target, {throwIfNoEntry:false})?.isFile()) fs.unlinkSync(target)
  }
  for (const sub of ['src','plugin','dist','']) {
    try { fs.rmdirSync(path.join(dir, sub)) } catch {}
  }
}

function clean(root, keep = []) {
  for (const version of versions(root)) {
    if (!keep.includes(version)) {
      const dir = path.join(root,cache,'v'+version)
      try { if (intact(dir,version)) discard(dir) } catch {}
    }
  }
  try { fs.rmdirSync(path.join(root,cache)) } catch {}
}

// During a live session keep the controller responsive while Windows checks
// the new launcher. A slow self-test must not expire the renderer lease.
function checkAsync(dir) {
  return new Promise(resolve => execFile(path.join(dir,'OrcaGroups.exe'), ['--check'],
    {cwd:dir, windowsHide:true, timeout:20000}, err => resolve(!err)))
}

// Antivirus software can briefly hold a program it just saw running.
async function publish(from, to) {
  for (let left = 20; ; left--) {
    try { return fs.renameSync(from, to) }
    catch (err) {
      if (!left || !['EPERM','EBUSY','EACCES'].includes(err.code)) throw err
      await new Promise(done => setTimeout(done, 250))
    }
  }
}

async function stage(root, selected, bytes, check = checkAsync) {
  if (bytes.length !== selected.size || hash(bytes) !== selected.digest) throw Error('digest')
  const files = unpack(bytes, selected.version)
  const dir = path.join(root,cache)
  fs.mkdirSync(dir, {recursive:true})
  if (!directory(dir)) throw Error('cache')
  const dest = path.join(dir,'v'+selected.version)
  const temp = fs.mkdtempSync(path.join(dir,'stage-'))
  try {
    const hashes = {}
    for (const [file, data] of files) {
      const target = path.join(temp,file)
      fs.mkdirSync(path.dirname(target), {recursive:true})
      fs.writeFileSync(target, data, {flag:'wx'})
      hashes[file] = hash(data)
    }
    fs.writeFileSync(path.join(temp,'receipt.json'), JSON.stringify({version:selected.version,hashes}), {flag:'wx'})
    if (!intact(temp,selected.version) || !(await check(temp))) throw Error('preflight')
    // Publish only a complete, tested directory. An interrupted download or
    // failed preflight leaves both the running and the previous copy intact.
    if (directory(dest)) {
      if (intact(dest,selected.version)) return
      fs.renameSync(dest, temp+'-damaged')
    }
    await publish(temp,dest)
  } finally {
    if (directory(temp)) discard(temp)
  }
}

function choose(root, base, check = preflight) {
  for (const version of versions(root)) {
    if (compare(version,base) <= 0 || (!base.includes('-') && version.includes('-'))) continue
    const dir = path.join(root,cache,'v'+version)
    if (intact(dir,version) && check(dir)) return version
  }
  return ''
}

function updater({root, current, notify, log, read = readGitHub, install = stage}) {
  let due = 0, checking = false, selected = null, state = ''
  function set(value) {
    state = value
    notify(selected ? {version:selected.version, state} : null)
  }
  async function poll(now = Date.now()) {
    if (checking || now < due || state === 'downloading' || state === 'ready') return
    checking = true
    due = now + 3600000
    try {
      const list = JSON.parse(await read(releases,limit,true))
      if (state === 'downloading' || state === 'ready') return
      const next = candidate(list,current)
      due = now + 12*3600000
      if (next?.version !== selected?.version || next?.digest !== selected?.digest) {
        selected = next
        set('available')
      }
    } catch { log('暂时无法检查侧栏更新，稍后重试。') }
    finally { checking = false }
  }
  async function download(version) {
    if (!selected || version !== selected.version || !['available','error'].includes(state)) return
    const offer = selected
    set('downloading')
    try {
      const bytes = await read(offer.url, offer.size)
      await install(root, offer, bytes)
      try { clean(root, [current,version]) } catch {}
      set('ready')
      log('侧栏更新 v'+version+' 已通过自检，重启 Orca 后生效。')
    } catch (err) {
      set('error')
      log('侧栏更新未完成，保留当前版本。'+(['digest','preflight','size'].includes(err.message)?err.message:''))
    }
  }
  return {poll, download}
}

module.exports = {sources, payload, candidate, pack, updater, stage, choose, clean, cache}

if (require.main === module) {
  const root = path.dirname(__dirname)
  if (process.argv[2] === '--pack') {
    const {name, bytes} = pack(root)
    const out = path.join(root,'release',name)
    fs.writeFileSync(out, bytes)
    fs.writeFileSync(out+'.sha256',hash(bytes)+'  '+name+'\n')
    console.log(name+'  '+hash(bytes))
  } else if (process.argv[2] === '--choose') {
    const version = choose(root,require('../package.json').version)
    if (version) process.stdout.write('v'+version)
  }
}
