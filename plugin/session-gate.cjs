// The opt-in belongs to one child of this launcher. No prior run can authorize it.
function matchesLaunch(ticket, owner, runtimePid, alive) {
  if (!owner || !ticket || !Number.isSafeInteger(owner.pid) || owner.pid <= 1 ||
      runtimePid !== owner.pid || ticket.owner !== owner.pid ||
      typeof owner.session !== 'string' || !/^[0-9a-f]{48}$/.test(owner.session) ||
      ticket.session !== owner.session || !Number.isSafeInteger(ticket.worker) ||
      ticket.worker <= 1 || ticket.worker === owner.pid) return false
  try { return alive(ticket.worker) === true } catch { return false }
}

const fs = require('node:fs')
const path = require('node:path')
const TTL = 12000
const validSession = value => typeof value === 'string' && /^[0-9a-f]{48}$/.test(value)
const temporary = error => ['EPERM','EBUSY','EACCES'].includes(error?.code)
const running = pid => {
  if (!Number.isSafeInteger(pid) || pid <= 1) return false
  try { process.kill(pid, 0); return true } catch { return false }
}
function remove(file) {
  try { fs.unlinkSync(file) } catch {}
}
function write(file, value) {
  const tmp = file + '.' + process.pid + '.tmp'
  try {
    fs.writeFileSync(tmp, JSON.stringify(value), {mode:0o600})
    fs.renameSync(tmp, file)
  } finally { remove(tmp) }
}
function sessionGate(profile, pid, live = running) {
  if (!path.isAbsolute(profile) || !Number.isSafeInteger(pid) || pid <= 1) throw Error('无效的启动资料')
  const dir = path.join(profile, 'sidebar-groups-runtime')
  const runtime = path.join(profile,'orca-runtime.json')
  const record = path.join(dir,'desktop-'+pid+'.json')
  // A Windows file lock may last for one poll. Never turn a missing file, a
  // changed PID or a dead worker into permission to keep the view.
  const recent = new Map()
  function observed(file, readValue, fallback) {
    try {
      const value=readValue()
      recent.set(file,{value,time:Date.now()})
      return value
    } catch (error) {
      const prev=recent.get(file)
      if (prev && Math.abs(Date.now()-prev.time)<2700 &&
          (temporary(error) || error instanceof SyntaxError)) return prev.value
      recent.delete(file)
      return fallback
    }
  }
  const read = file => observed(file,()=>JSON.parse(fs.readFileSync(file,'utf8')),null)
  const scoped = () => observed(runtime,()=>JSON.parse(fs.readFileSync(runtime,'utf8'))?.pid,null) === pid && live(pid)
  function valid(owner) {
    return owner?.pid === pid && validSession(owner.session) &&
      Number.isSafeInteger(owner.time) && Math.abs(Date.now()-owner.time)<TTL &&
      live(owner.supervisor) && scoped()
  }
  const file = (session, worker) => path.join(dir,'ticket-'+session+'-'+worker+'.json')
  function tickets(session) {
    if (!validSession(session)) return []
    return observed(dir,()=>fs.readdirSync(dir),[]).filter(f=>f.startsWith('ticket-'+session+'-') && f.endsWith('.json')).map(f=>path.join(dir,f))
  }
  return {
    scoped,
    publish(owner, status) {
      if (owner.pid !== pid || !validSession(owner.session) || !scoped()) return false
      try {
        fs.mkdirSync(dir, {recursive:true})
        write(record, {...owner, status, time:Date.now()})
      } catch (error) {
        if (temporary(error)) return false
        throw error
      }
      return true
    },
    owner() {
      const r=read(record)
      return valid(r) ? r : null
    },
    register(owner, worker, version) {
      if (!valid(owner) || read(record)?.session !== owner.session || !live(worker)) return null
      const ticket = file(owner.session,worker)
      write(ticket, {owner:pid, worker, version, session:owner.session, time:Date.now()})
      return () => remove(ticket)
    },
    granted(owner, version) {
      const r=read(record)
      if (!valid(r) || r.session!==owner.session || r.supervisor!==owner.supervisor) return false
      let ok=false
      for (const ticket of tickets(owner.session)) {
        const t=read(ticket)
        if (!t || !Number.isSafeInteger(t.worker) || ticket!==file(owner.session,t.worker)) continue
        if (!live(t.worker)) { remove(ticket); continue }
        if (t.version===version && Number.isSafeInteger(t.time) && Math.abs(Date.now()-t.time)<TTL &&
            matchesLaunch(t, owner, pid, live)) ok=true
      }
      return ok
    },
    close(owner) {
      if (!validSession(owner.session)) return
      for (const t of tickets(owner.session)) remove(t)
      if (read(record)?.session === owner.session) remove(record)
    }
  }
}
module.exports = {matchesLaunch, sessionGate, running, temporary, TTL}
