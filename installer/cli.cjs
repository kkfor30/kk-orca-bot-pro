#!/usr/bin/env node
'use strict'
const {manage} = require('./manage.cjs')
const {userFolders} = require('./shortcuts.cjs')
const {version} = require('../package.json')
const [action, ...options] = process.argv.slice(2)
const help = [
  'kk-orca-bot-sidebar ' + version + ' · Windows · Node.js 22+',
  'npx.cmd --yes github:kkfor30/kk-orca-bot-sidebar <命令> [--dry-run]',
  '  install     安装并备份当前用户的 Orca 快捷方式',
  '  update      更新分组组件，保留自定义入口',
  '  status      查看版本、安装位置与快捷方式',
  '  uninstall   恢复未被改动的原入口，保留分组布局',
  '  --dry-run   仅预览将要进行的操作',
  '安装和卸载不会自动关闭或打开 Orca。'
].join('\n')
try {
  if (!action || ['--help', '-h', 'help'].includes(action)) console.log(help)
  else if (['--version', '-v'].includes(action)) console.log(version)
  else {
    if (!['install', 'update', 'uninstall', 'status'].includes(action) ||
        options.some(arg => arg !== '--dry-run')) throw Error(help)
    if (process.platform !== 'win32' || Number(process.versions.node.split('.')[0]) < 22) {
      throw Error('需要 Windows 和 Node.js 22 或更高版本。')
    }
    manage(action, {dirs: userFolders(), dryRun: options.includes('--dry-run')})
  }
} catch (error) {
  console.error(error.message)
  if (['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) {
    console.error('文件被占用或不可写。请保存任务、从托盘退出 Orca 后重试。')
  }
  process.exitCode = 1
}
