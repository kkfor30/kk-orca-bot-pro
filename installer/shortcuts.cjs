'use strict'
const path = require('node:path')
const {spawnSync} = require('node:child_process')

// Only fixed commands go to PowerShell. Paths and arguments travel as UTF-8 JSON.
function shell(script, data = {}) {
  const exe = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const command = [
    "$ErrorActionPreference='Stop'",
    '[Console]::InputEncoding=[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)',
    '$data=[Console]::In.ReadToEnd() | ConvertFrom-Json',
    script
  ].join('\n')
  const result = spawnSync(exe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command], {
    input: JSON.stringify(data), encoding: 'utf8', windowsHide: true, timeout: 20000
  })
  if (result.error) throw result.error
  if (result.status !== 0) throw Error(result.stderr.trim() || 'Windows 无法处理快捷方式。')
  return result.stdout.trim() ? JSON.parse(result.stdout.trim()) : null
}

function userFolders() {
  const dirs = shell([
    '@{ desktop=[Environment]::GetFolderPath("DesktopDirectory")',
    '   programs=[Environment]::GetFolderPath("Programs")',
    '   local=[Environment]::GetFolderPath("LocalApplicationData")',
    '   roaming=[Environment]::GetFolderPath("ApplicationData") } | ConvertTo-Json -Compress'
  ].join('\n'))
  if (!Object.values(dirs).every(d => d && path.isAbsolute(d))) throw Error('无法定位当前用户的 Windows 文件夹。')
  return {
    desktop: dirs.desktop, programs: dirs.programs,
    pins: path.join(dirs.roaming, 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar'),
    root: path.join(dirs.local, 'kk-orca-bot-sidebar'),
    orca: path.join(dirs.local, 'Programs', 'orca', 'Orca.exe')
  }
}

function inspect(files) {
  if (!files.length) return {}
  return shell([
    '$ws=New-Object -ComObject WScript.Shell',
    '$result=@{}',
    'foreach ($f in $data.files) {',
    '  $link=$ws.CreateShortcut($f)',
    '  $result[$f]=@{target=$link.TargetPath; args=$link.Arguments}',
    '}',
    '$result | ConvertTo-Json -Depth 3 -Compress'
  ].join('\n'), {files})
}

// Write staged copies only. Node commits the shortcuts after saving the originals.
function prepare(files) {
  if (!files.length) return
  shell([
    '$ws=New-Object -ComObject WScript.Shell',
    'foreach ($f in $data.files) {',
    '  $link=$ws.CreateShortcut($f.file)',
    '  $link.TargetPath=$f.target',
    '  $link.Arguments=[string]$f.args',
    '  $link.WorkingDirectory=[IO.Path]::GetDirectoryName($f.target)',
    '  $link.IconLocation=$f.icon+ ",0"',
    '  $link.Save()',
    '  $saved=$ws.CreateShortcut($f.file)',
    '  if ($saved.TargetPath -ne $f.target -or $saved.Arguments -ne [string]$f.args) { throw "Shortcut verification failed" }',
    '}'
  ].join('\n'), {files})
}

module.exports = {userFolders, inspect, prepare}
