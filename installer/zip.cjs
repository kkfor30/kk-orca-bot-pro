'use strict'
const path = require('node:path')
const {manage} = require('./manage.cjs')
const {userFolders} = require('./shortcuts.cjs')

// The ZIP launcher already contains a compiled app. No npm, Git or download is needed.
function run(action, dirs, log) {
  if (action !== 'install' && action !== 'uninstall') throw Error('未知的快捷方式操作。')
  manage(action, {dirs, zip: path.resolve(__dirname, '..'), log})
}

if (require.main === module) {
  try {
    const messages = []
    run(process.argv[2], userFolders(), line => messages.push(line))
    console.log(messages.join('\n'))
  } catch (error) {
    console.log(error.message)
    if (['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) console.log('请先保存任务并从托盘退出 Orca，再重试。')
    process.exitCode = 1
  }
}
module.exports = {run}
