'use strict'
const path = require('node:path')
const fs = require('node:fs')
const {execFileSync} = require('node:child_process')
const {version, name} = require('../package.json')

const sources = [
  'launch.cjs', 'src/windows.cjs', 'src/sidebar.cjs', 'src/runtime-info.cjs',
  'src/compatibility.js', 'plugin/session-gate.cjs', 'LICENSE', 'THIRD_PARTY_NOTICES.md'
]
const payload = ['OrcaGroups.exe', 'package.json', 'dist/sidebar.js', ...sources]

// Build only on an explicit install/update. npx's cache can disappear at any time.
function buildApp(stage) {
  const compiler = ['Framework64', 'Framework']
    .map(folder => path.join(process.env.SystemRoot, 'Microsoft.NET', folder, 'v4.0.30319', 'csc.exe'))
    .find(file => fs.existsSync(file))
  if (!compiler) throw Error('缺少 Windows .NET Framework 编译器，请改用 GitHub 的独立版 ZIP。')
  for (const file of sources) {
    const to = path.join(stage, file)
    fs.mkdirSync(path.dirname(to), {recursive: true})
    fs.copyFileSync(path.join(__dirname, '..', file), to)
  }
  fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify({name, version, private: true, type: 'commonjs'}))
  require('../build.cjs')(stage)
  execFileSync(compiler, [
    '/nologo', '/target:winexe', '/optimize+', '/codepage:65001', '/define:STANDALONE',
    '/reference:System.Windows.Forms.dll', '/reference:System.Web.Extensions.dll',
    '/out:OrcaGroups.exe', path.join(__dirname, '..', 'src', 'StartOrca.cs')
  ], {cwd: stage, windowsHide: true, timeout: 30000})
}
module.exports = {buildApp, payload}
