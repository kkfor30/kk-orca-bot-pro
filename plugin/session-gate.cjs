'use strict'
// Installed launchers check updates against a fixed file list (format 1), so this path stays.
const fs = require('node:fs')
const path = require('node:path')
const running = pid => {
  if (!Number.isSafeInteger(pid) || pid <= 1) return false
  try { process.kill(pid, 0); return true } catch { return false }
}
// Tells whether the Orca started here is still the one recorded in its profile.
function profileGate(profile, pid, live = running) {
  const file = path.join(profile, 'orca-runtime.json')
  let confirmed = 0
  return () => {
    try {
      if (JSON.parse(fs.readFileSync(file, 'utf8'))?.pid === pid) confirmed = Date.now()
      else confirmed = 0
    } catch (error) {
      // Windows may lock the file, or it may be half written, for one poll.
      const brief = ['EPERM','EBUSY','EACCES'].includes(error.code) || error instanceof SyntaxError
      if (!brief || Date.now() - confirmed >= 2700) confirmed = 0
    }
    return confirmed > 0 && live(pid)
  }
}
module.exports = {profileGate, running}
