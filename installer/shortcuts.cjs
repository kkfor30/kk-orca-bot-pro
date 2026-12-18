'use strict'
const path = require('node:path')
const {spawnSync} = require('node:child_process')

// Only fixed commands go to PowerShell. Paths and arguments travel as UTF-8 JSON.
function shell(script, data = {}) {
  const exe = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const command = [
    "$ErrorActionPreference='Stop'",
    '[Console]::InputEncoding=[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)',
    '$bytes=[Convert]::FromBase64String([Console]::In.ReadToEnd())',
    '$data=[Text.Encoding]::UTF8.GetString($bytes) | ConvertFrom-Json',
    script
  ].join('\n')
  const result = spawnSync(exe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command], {
    input: Buffer.from(JSON.stringify(data)).toString('base64'), encoding: 'utf8', windowsHide: true, timeout: 20000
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

function links(script, files) {
  return shell('Add-Type -LiteralPath $data.source\n' + script.join('\n'), {
    files, source: path.join(__dirname, 'Shortcuts.cs')
  })
}

function inspect(files) {
  if (!files.length) return {}
  return links([
    '$result=@{}',
    'foreach ($f in $data.files) {',
    '  $link=[SidebarShortcuts]::Read($f)',
    '  $result[$f]=@{target=$link[0]; args=$link[1]}',
    '}',
    '$result | ConvertTo-Json -Depth 3 -Compress'
  ], files)
}

// Write staged copies only. Node commits the shortcuts after saving the originals.
function prepare(files) {
  if (!files.length) return
  links([
    'foreach ($f in $data.files) {',
    '  [SidebarShortcuts]::Write($f.file,$f.target,[string]$f.args,$f.icon)',
    '  $saved=[SidebarShortcuts]::Read($f.file)',
    '  if ($saved[0] -ne $f.target) { throw ("Shortcut target mismatch. Expected " + $f.target + ", read " + $saved[0]) }',
    '  if ($saved[1] -ne [string]$f.args) { throw "Shortcut argument mismatch" }',
    '}'
  ], files)
}

module.exports = {userFolders, inspect, prepare}
